import { auth } from '../firebase';
import { apiFetch } from './apiClient';
import type {
  MarketplaceAccountRole,
  MarketplaceAddress,
  MarketplaceAdminCommissionOverview,
  MarketplaceAffiliateAccount,
  MarketplaceAffiliateConversion,
  MarketplaceAffiliateWithdrawal,
  MarketplaceBootstrapResponse,
  MarketplaceBuyerProfile,
  MarketplaceCampaign,
  MarketplaceCartItem,
  MarketplaceCategory,
  MarketplaceCoinTransaction,
  MarketplaceCommissionRecord,
  MarketplaceCommissionStatus,
  MarketplaceCommissionType,
  MarketplaceConfig,
  MarketplaceCoupon,
  MarketplaceCourierProviderStatus,
  MarketplaceCurrency,
  MarketplaceCustomerRescheduleRequest,
  MarketplaceDeliveryAttemptReasonCategory,
  MarketplaceDeliveryAttemptRecord,
  MarketplaceDeliveryConfirmation,
  MarketplaceDeliveryPartner,
  MarketplaceDispute,
  MarketplaceFraudAlert,
  MarketplaceFulfillmentGroup,
  MarketplaceGatewayStatus,
  MarketplaceInvoice,
  MarketplaceLedgerEntry,
  MarketplaceLiveSession,
  MarketplaceOrder,
  MarketplaceOrderItem,
  MarketplaceOrderStatus,
  MarketplaceOrderStatusHistoryEntry,
  MarketplacePayment,
  MarketplacePaymentMethod,
  MarketplaceProduct,
  MarketplaceProductQuestion,
  MarketplaceProtectionConfig,
  MarketplaceRefundRecord,
  MarketplaceReturnRequest,
  MarketplaceReview,
  MarketplaceReviewBreakdown,
  MarketplaceReviewSortFilter,
  MarketplaceSeller,
  MarketplaceSellerApplication,
  MarketplaceSellerEarningsResponse,
  MarketplaceSellerPublicContact,
  MarketplaceSellerSettlement,
  MarketplaceSellerWithdrawalRequest,
  MarketplaceSocialLinkItem,
  MarketplaceBuyerRestrictionRecord,
  MarketplaceCancellationAppeal,
  MarketplaceCancellationReasonCategory,
  MarketplaceCancellationRecord,
  MarketplaceTrackingEvent,
  MarketplaceTrackingSource,
  MarketplaceVerificationDoc,
  MarketplaceWithdrawalMethod,
} from '../types/marketplace';
import { getFirebaseBearerToken, resolveApiUrl } from './apiClient';
import {
  fetchActiveMarketplaceProductsFromFirestore,
  fetchAdminMarketplaceProductsFromFirestore,
  fetchMarketplaceProductByIdFromFirestore,
  fetchSellerMarketplaceProductsFromFirestore,
  mergeProductsById,
  saveMarketplaceProductToFirestore,
  softDeleteMarketplaceProductInFirestore,
} from './marketplaceFirestoreService';

import { getMarketplaceIdToken } from './marketplaceFirebase';

async function mktRequest<T>(path: string, init?: RequestInit & { requireAuth?: boolean }): Promise<T> {
  const { requireAuth = true, headers: initHeaders, ...restInit } = init || {};
  const useAuth = requireAuth !== false;
  const isAdminRoute = path.startsWith('/api/marketplace/admin/');
  const res = await apiFetch(path, {
    ...restInit,
    withAuth: useAuth,
    bearerTokenProvider: useAuth && !isAdminRoute ? getMarketplaceIdToken : undefined,
    retryOnUnauthorized: useAuth,
    headers: initHeaders,
  });
  const rawText = await res.text().catch(() => '');
  let data: (T & {
    ok?: boolean;
    error?: string;
    message?: string;
    code?: string;
    restrictedUntilMs?: number | null;
    canAppeal?: boolean;
    eligibleCancellationCount?: number;
    threshold?: number;
    credentialRequired?: boolean;
    requiredEnvVars?: string[];
  }) | null = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText) as T & {
        ok?: boolean;
        error?: string;
        message?: string;
        code?: string;
        restrictedUntilMs?: number | null;
        canAppeal?: boolean;
        eligibleCancellationCount?: number;
        threshold?: number;
        credentialRequired?: boolean;
        requiredEnvVars?: string[];
      };
    } catch {
      data = null;
    }
  }
  if (!res.ok || !data || data.ok === false) {
    const message =
      (data && typeof data.error === 'string' && data.error.trim()) ||
      (data && typeof data.message === 'string' && data.message.trim()) ||
      (!data && rawText.trim() && !rawText.trim().startsWith('<')
        ? rawText.trim().slice(0, 220)
        : !data
          ? `Invalid JSON response from server (HTTP ${res.status || 'unknown'}).`
          : `Request failed (HTTP ${res.status || 'unknown'}).`);
    const err = new Error(message) as Error & {
      status?: number;
      code?: string;
      restrictedUntilMs?: number | null;
      canAppeal?: boolean;
      eligibleCancellationCount?: number;
      threshold?: number;
      credentialRequired?: boolean;
      requiredEnvVars?: string[];
    };
    err.status = res.status;
    err.code = data?.code;
    err.restrictedUntilMs = data?.restrictedUntilMs;
    err.canAppeal = data?.canAppeal;
    err.eligibleCancellationCount = data?.eligibleCancellationCount;
    err.threshold = data?.threshold;
    err.credentialRequired = Boolean(data?.credentialRequired);
    err.requiredEnvVars = data?.requiredEnvVars;
    throw err;
  }
  return data;
}

export function formatMarketplacePrice(
  amountBdt: number,
  currency: MarketplaceCurrency = 'BDT',
  exchangeRateUsdToBdt = 120
): string {
  const safe = Number.isFinite(amountBdt) ? amountBdt : 0;
  if (currency === 'USD') {
    const usd = safe / Math.max(1, exchangeRateUsdToBdt);
    return `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `৳${Math.round(safe).toLocaleString('en-US')}`;
}

export function calcDiscountPreview(originalPrice: number, sellingPrice: number): number {
  if (!Number.isFinite(originalPrice) || !Number.isFinite(sellingPrice)) return 0;
  if (originalPrice <= sellingPrice || sellingPrice <= 0) return 0;
  return Math.max(0, Math.min(99, Math.round(((originalPrice - sellingPrice) / originalPrice) * 100)));
}

export async function compressMarketplaceImage(
  file: File,
  maxWidth = 1000,
  quality = 0.78
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image compression unavailable on this device.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/webp', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// ─── Public Welcome Info (No Products / No Stores) ─────────────────────────
export interface MarketplacePublicInfo {
  ok: boolean;
  name: string;
  tagline: string;
  sellerRegistrationEnabled?: boolean;
  sellerRegistrationOpenedEpoch?: number;
  sellerRegistrationOpenedAtMs?: number | null;
  nexusCourierEnabled?: boolean;
  sellersOwnCourierEnabled?: boolean;
  showDeliveryAgentContactToBuyer?: boolean;
  requireVipForSeller: boolean;
  requireVerifiedEmailForSeller: boolean;
  allowRejectedSellerResubmit: boolean;
}

export async function fetchMarketplacePublicInfo(): Promise<MarketplacePublicInfo | null> {
  try {
    const res = await apiFetch('/api/marketplace/public-info', { withAuth: false, silent: true });
    if (!res.ok) return null;
    const data = (await res.json()) as MarketplacePublicInfo;
    return data.ok ? data : null;
  } catch {
    return null;
  }
}

// ─── Authenticated Catalog API ────────────────────────────────────────────
export function fetchMarketplaceBootstrap() {
  return mktRequest<MarketplaceBootstrapResponse>('/api/marketplace/bootstrap');
}

export async function fetchMarketplaceProducts(params: {
  q?: string;
  category?: string;
  sellerId?: string;
  brand?: string;
  section?: string;
  sort?: string;
  minPrice?: number;
  maxPrice?: number;
  page?: number;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v) !== '') qs.set(k, String(v));
  });
  const [apiRes, firestoreItems] = await Promise.all([
    mktRequest<{
      ok: boolean;
      items: MarketplaceProduct[];
      total: number;
      page: number;
      limit: number;
      hasMore: boolean;
      suggestions: string[];
    }>(`/api/marketplace/products?${qs.toString()}`),
    fetchActiveMarketplaceProductsFromFirestore(200).catch(() => [] as MarketplaceProduct[]),
  ]);

  let filteredFs = firestoreItems.filter((p) => p.status === 'active' || p.status === 'out_of_stock');
  const q = (params.q || '').trim().toLowerCase();
  if (q) {
    filteredFs = filteredFs.filter((p) =>
      [p.name, p.shortDescription, p.brand, p.sellerStoreName, p.categoryId, p.subcategory || '', ...(p.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }
  if (params.category && params.category !== 'all') {
    filteredFs = filteredFs.filter((p) => p.categoryId === params.category);
  }
  if (params.sellerId) {
    filteredFs = filteredFs.filter((p) => p.sellerId === params.sellerId);
  }
  if (params.brand) {
    const bLower = params.brand.toLowerCase();
    filteredFs = filteredFs.filter((p) => (p.brand || '').toLowerCase() === bLower);
  }
  if (params.minPrice && params.minPrice > 0) {
    filteredFs = filteredFs.filter((p) => p.sellingPriceBdt >= params.minPrice!);
  }
  if (params.maxPrice && params.maxPrice > 0) {
    filteredFs = filteredFs.filter((p) => p.sellingPriceBdt <= params.maxPrice!);
  }
  if (params.section === 'flash_sale') filteredFs = filteredFs.filter((p) => p.isFlashSale);
  else if (params.section === 'daily_deals') filteredFs = filteredFs.filter((p) => p.isDailyDeal);
  else if (params.section === 'mega_sale') filteredFs = filteredFs.filter((p) => p.isMegaSale);
  else if (params.section === 'trending') filteredFs = filteredFs.filter((p) => p.isTrending || p.soldCount > 0);
  else if (params.section === 'deals') filteredFs = filteredFs.filter((p) => p.hasValidDiscount && p.discountPercent > 0);

  const merged = mergeProductsById(apiRes.items || [], filteredFs);
  if (params.sort === 'price_asc') merged.sort((a, b) => a.sellingPriceBdt - b.sellingPriceBdt);
  else if (params.sort === 'price_desc') merged.sort((a, b) => b.sellingPriceBdt - a.sellingPriceBdt);
  else if (params.sort === 'rating') merged.sort((a, b) => b.ratingAvg - a.ratingAvg);
  else if (params.sort === 'popular') merged.sort((a, b) => b.soldCount - a.soldCount);
  else if (params.sort === 'discount') merged.sort((a, b) => b.discountPercent - a.discountPercent);
  else merged.sort((a, b) => b.createdAtMs - a.createdAtMs);

  const limitNum = Math.min(200, Math.max(1, Number(params.limit || 60)));
  const pageNum = Math.max(1, Number(params.page || 1));
  const start = (pageNum - 1) * limitNum;
  const pageItems = merged.slice(start, start + limitNum);

  return {
    ...apiRes,
    items: pageItems,
    total: merged.length,
    hasMore: start + pageItems.length < merged.length,
  };
}

export async function fetchProductDetail(productId: string, reviewSort: MarketplaceReviewSortFilter = 'relevant') {
  try {
    const res = await mktRequest<{
      ok: boolean;
      product: MarketplaceProduct;
      seller: MarketplaceSeller | null;
      effectiveContact?: MarketplaceSellerPublicContact | null;
      ratingBreakdown?: MarketplaceReviewBreakdown;
      reviews: MarketplaceReview[];
      related: MarketplaceProduct[];
      frequentlyBought: MarketplaceProduct[];
    }>(`/api/marketplace/products/${encodeURIComponent(productId)}?reviewSort=${encodeURIComponent(reviewSort)}`);
    const fsProd = await fetchMarketplaceProductByIdFromFirestore(productId).catch(() => null);
    if (fsProd && (fsProd.updatedAtMs || 0) > (res.product?.updatedAtMs || 0)) {
      res.product = { ...res.product, ...fsProd };
    }
    return res;
  } catch (apiErr) {
    const fsProd = await fetchMarketplaceProductByIdFromFirestore(productId).catch(() => null);
    if (fsProd) {
      return {
        ok: true,
        product: fsProd,
        seller: null,
        effectiveContact: fsProd.contactOverride || null,
        ratingBreakdown: {
          total: fsProd.reviewCount || 0,
          average: fsProd.ratingAvg || 0,
          counts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
          subRatings: { qualityAvg: 0, packagingAvg: 0, deliveryAvg: 0, count: 0 },
        },
        reviews: [],
        related: [],
        frequentlyBought: [],
      };
    }
    throw apiErr;
  }
}

export function fetchMarketplaceStores() {
  return mktRequest<{ ok: boolean; stores: MarketplaceSeller[] }>('/api/marketplace/stores');
}

export async function fetchStoreDetail(sellerId: string) {
  const [res, fsProducts] = await Promise.all([
    mktRequest<{
      ok: boolean;
      seller: MarketplaceSeller;
      products: MarketplaceProduct[];
      reviews: MarketplaceReview[];
      coupons: MarketplaceCoupon[];
    }>(`/api/marketplace/stores/${encodeURIComponent(sellerId)}`),
    fetchActiveMarketplaceProductsFromFirestore(200).catch(() => [] as MarketplaceProduct[]),
  ]);
  const storeFsProducts = fsProducts.filter(
    (p) => p.sellerId === sellerId && (p.status === 'active' || p.status === 'out_of_stock')
  );
  return {
    ...res,
    products: mergeProductsById(res.products || [], storeFsProducts),
  };
}

// ─── Buyer API ────────────────────────────────────────────────────────────
export function fetchBuyerProfile() {
  return mktRequest<{
    ok: boolean;
    buyer: MarketplaceBuyerProfile;
    wishlistProducts: MarketplaceProduct[];
    recentlyViewedProducts: MarketplaceProduct[];
    followedStores: MarketplaceSeller[];
    myReviews: MarketplaceReview[];
    myDisputes: MarketplaceDispute[];
    myPayments: MarketplacePayment[];
    availableCoupons: MarketplaceCoupon[];
    xpSummary: { xpAvailable: number; level: number } | null;
  }>('/api/marketplace/buyer/profile');
}

export function updateBuyerProfile(payload: {
  displayName?: string;
  email?: string;
  authProvider?: 'google' | 'facebook' | 'email' | 'phone';
  phone?: string;
  addresses?: MarketplaceAddress[];
}) {
  return mktRequest<{ ok: boolean; buyer: MarketplaceBuyerProfile }>('/api/marketplace/buyer/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function toggleWishlistProduct(productId: string) {
  return mktRequest<{ ok: boolean; wishlisted: boolean; wishlistProductIds: string[] }>(
    '/api/marketplace/buyer/wishlist/toggle',
    { method: 'POST', body: JSON.stringify({ productId }) }
  );
}

export function toggleFollowStore(sellerId: string) {
  return mktRequest<{ ok: boolean; following: boolean; followersCount: number }>(
    '/api/marketplace/buyer/follow/toggle',
    { method: 'POST', body: JSON.stringify({ sellerId }) }
  );
}

export function recordRecentlyViewed(productId: string) {
  return mktRequest<{ ok: boolean }>('/api/marketplace/buyer/recent', {
    method: 'POST',
    body: JSON.stringify({ productId }),
  }).catch(() => ({ ok: true }));
}

export function fetchCart() {
  return mktRequest<{ ok: boolean; items: MarketplaceCartItem[] }>('/api/marketplace/cart');
}

export function addToCartApi(productId: string, quantity = 1, selectedVariants: Record<string, string> = {}) {
  return mktRequest<{ ok: boolean; items: MarketplaceCartItem[] }>('/api/marketplace/cart', {
    method: 'POST',
    body: JSON.stringify({ productId, quantity, selectedVariants }),
  });
}

export function updateCartQtyApi(itemId: string, quantity: number) {
  return mktRequest<{ ok: boolean; items: MarketplaceCartItem[] }>(`/api/marketplace/cart/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
}

export function removeCartItemApi(itemId: string) {
  return mktRequest<{ ok: boolean; items: MarketplaceCartItem[] }>(`/api/marketplace/cart/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
}

export function validateCouponApi(code: string, items: Array<{ productId: string; quantity: number }>) {
  return mktRequest<{
    ok: boolean;
    coupon: {
      code: string;
      title: string;
      subtitle?: string;
      badgeText?: string;
      scope: MarketplaceCoupon['scope'];
      discountType: string;
      discountValue: number;
      categoryIds?: string[];
      sellerId?: string;
    };
    discountBdt: number;
    appliesToDelivery?: boolean;
  }>('/api/marketplace/coupons/validate', {
    method: 'POST',
    body: JSON.stringify({ code, items }),
  });
}

export function placeMarketplaceOrder(payload: {
  idempotencyKey: string;
  paymentMethod: MarketplacePaymentMethod;
  currencyDisplay: MarketplaceCurrency;
  shippingAddress: MarketplaceAddress;
  items: Array<{ productId: string; quantity: number; selectedVariants?: Record<string, string> }>;
  couponCode?: string;
  coinsToUse?: number;
  rewardPointsToUse?: number;
  isGift?: boolean;
  giftDetails?: {
    recipientName: string;
    recipientPhone: string;
    message?: string;
    giftWrapping?: boolean;
  };
  affiliateRefCode?: string;
  externalTxId?: string;
  senderAccount?: string;
  proofNote?: string;
  buyerAvatar?: string;
  buyerWhatsapp?: string;
  buyerMessenger?: string;
}) {
  return mktRequest<{
    ok: boolean;
    duplicate: boolean;
    order: MarketplaceOrder;
    payment: MarketplacePayment;
  }>('/api/marketplace/orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMyOrders() {
  return mktRequest<{ ok: boolean; orders: MarketplaceOrder[] }>('/api/marketplace/orders/my');
}

export function cancelMyOrder(
  orderId: string,
  reason: string,
  reasonCategory?: MarketplaceCancellationReasonCategory
) {
  return mktRequest<{
    ok: boolean;
    refundsQueued?: number;
    countedAgainstBuyer?: boolean;
    exemptReason?: string;
    autoRestricted?: boolean;
  }>(`/api/marketplace/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason, reasonCategory }),
  });
}

export function submitProductReview(payload: {
  productId: string;
  orderId: string;
  rating: number;
  qualityRating?: number;
  packagingRating?: number;
  deliveryRating?: number;
  title: string;
  comment: string;
  photos?: string[];
  videos?: string[];
  buyerAvatar?: string;
}) {
  return mktRequest<{ ok: boolean; review: MarketplaceReview }>('/api/marketplace/reviews', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateProductReview(
  reviewId: string,
  payload: Partial<{
    rating: number;
    qualityRating: number;
    packagingRating: number;
    deliveryRating: number;
    title: string;
    comment: string;
    photos: string[];
    videos: string[];
  }>
) {
  return mktRequest<{ ok: boolean; review: MarketplaceReview }>(
    `/api/marketplace/reviews/${encodeURIComponent(reviewId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function deleteProductReview(reviewId: string) {
  return mktRequest<{ ok: boolean }>(`/api/marketplace/reviews/${encodeURIComponent(reviewId)}`, {
    method: 'DELETE',
  });
}

export function markReviewHelpful(reviewId: string) {
  return mktRequest<{ ok: boolean; helpfulCount: number }>(
    `/api/marketplace/reviews/${encodeURIComponent(reviewId)}/helpful`,
    { method: 'POST' }
  );
}

export function reportReviewFake(reviewId: string, reason?: string) {
  return mktRequest<{ ok: boolean; reportedCount?: number }>(
    `/api/marketplace/reviews/${encodeURIComponent(reviewId)}/report`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: reason || '' }),
    }
  );
}

export function openMarketplaceDispute(payload: {
  orderId: string;
  groupId: string;
  productId: string;
  type: MarketplaceDispute['type'];
  reason: string;
  evidenceImages?: string[];
}) {
  return mktRequest<{ ok: boolean; dispute: MarketplaceDispute }>('/api/marketplace/disputes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ─── Separate Buyer & Seller Account Summary + Applications ──────────────
export function isSafeVerificationDocUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:application/pdf')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface MarketplaceAccountSummaryResponse {
  ok: boolean;
  uid: string;
  email: string;
  emailVerified: boolean;
  planId: string;
  isVip: boolean;
  isAdmin: boolean;
  roles: MarketplaceAccountRole[];
  buyer: {
    uid: string;
    phone?: string;
    authProvider?: 'google' | 'facebook' | 'email' | 'phone';
    phoneVerifiedOtp?: boolean;
    ordersCount: number;
    rewardPoints: number;
    wishlistCount: number;
    followedStoresCount: number;
  };
  seller: MarketplaceSeller | null;
  application: MarketplaceSellerApplication | null;
  policies: {
    sellerRegistrationEnabled?: boolean;
    nexusCourierEnabled?: boolean;
    sellersOwnCourierEnabled?: boolean;
    showDeliveryAgentContactToBuyer?: boolean;
    hideDeliveryContactAfterCompletion?: boolean;
    requireVipForSeller: boolean;
    requireVerifiedEmailForSeller: boolean;
    allowRejectedSellerResubmit: boolean;
  };
  emailService: {
    configured: boolean;
    provider: string;
  };
}

export function fetchMarketplaceAccountSummary() {
  return mktRequest<MarketplaceAccountSummaryResponse>('/api/marketplace/account/summary');
}

export function fetchMySellerApplications() {
  return mktRequest<{
    ok: boolean;
    application: MarketplaceSellerApplication | null;
    history: MarketplaceSellerApplication[];
  }>('/api/marketplace/seller/applications/my');
}

export function submitSellerApplication(payload: {
  action?: 'draft' | 'submit';
  saveAsDraft?: boolean;
  ownerName: string;
  phone: string;
  storeName: string;
  storeCategory: string;
  storeDescription: string;
  storeAddress: string;
  city?: string;
  logoUrl?: string;
  coverUrl?: string;
  verificationDocs?: Array<Pick<MarketplaceVerificationDoc, 'label' | 'fileName' | 'mimeType' | 'dataOrUrl'>>;
}) {
  return mktRequest<{
    ok: boolean;
    application: MarketplaceSellerApplication;
    roles: MarketplaceAccountRole[];
  }>('/api/marketplace/seller/applications', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ─── Seller API ───────────────────────────────────────────────────────────
export function fetchSellerEligibility() {
  return mktRequest<{
    ok: boolean;
    planId: string;
    isVip: boolean;
    email: string;
    emailVerified: boolean;
    eligibleToApply: boolean;
    requireVipForSeller: boolean;
    requireVerifiedEmailForSeller: boolean;
    allowRejectedSellerResubmit: boolean;
    roles: MarketplaceAccountRole[];
    seller: MarketplaceSeller | null;
    application: MarketplaceSellerApplication | null;
    graceDays: number;
    restrictExpiredNewProducts: boolean;
  }>('/api/marketplace/seller/eligibility');
}

export function applyAsSeller(payload: {
  storeName: string;
  description: string;
  logoUrl?: string;
  coverUrl?: string;
  phone?: string;
  city?: string;
  categories?: string[];
}) {
  return mktRequest<{ ok: boolean; seller: MarketplaceSeller; applicationId?: string }>('/api/marketplace/seller/apply', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface SellerOrderRow extends MarketplaceFulfillmentGroup {
  buyerUid?: string;
  buyerName: string;
  buyerEmail?: string;
  buyerAvatar?: string;
  buyerPhone?: string;
  buyerWhatsapp?: string;
  buyerMessenger?: string;
  buyerSocialLinks?: Array<{ label: string; url: string }>;
  shippingAddress: MarketplaceAddress;
  paymentMethod: string;
  paymentStatus: string;
  couponCode?: string | null;
  couponDiscountBdt?: number;
  grandTotalBdt?: number;
  orderCreatedAtMs: number;
  isGift?: boolean;
  giftDetails?: MarketplaceOrder['giftDetails'];
}

export interface SellerCustomerRow {
  uid: string;
  name: string;
  ordersCount: number;
  totalSpentBdt: number;
  lastOrderMs: number;
}

export async function fetchSellerDashboard() {
  const ownerUid = auth.currentUser?.uid || '';
  const [res, fsProducts] = await Promise.all([
    mktRequest<{
      ok: boolean;
      roles: MarketplaceAccountRole[];
      seller: MarketplaceSeller;
      application: MarketplaceSellerApplication | null;
      products: MarketplaceProduct[];
      orders: SellerOrderRow[];
      customers: SellerCustomerRow[];
      ledger: MarketplaceLedgerEntry[];
      coupons: MarketplaceCoupon[];
      disputes: MarketplaceDispute[];
      returns?: MarketplaceReturnRequest[];
      reviews: MarketplaceReview[];
      analytics: {
        totalProducts: number;
        activeProducts: number;
        totalOrders: number;
        pendingOrders: number;
        deliveredOrders: number;
        grossRevenueBdt: number;
        totalCommissionBdt: number;
        netEarningsBdt: number;
        pendingBalanceBdt: number;
      };
    }>('/api/marketplace/seller/dashboard'),
    ownerUid ? fetchSellerMarketplaceProductsFromFirestore(ownerUid, 200).catch(() => [] as MarketplaceProduct[]) : Promise.resolve([] as MarketplaceProduct[]),
  ]);
  const sellerFsProducts = fsProducts.filter((p) => !res.seller?.sellerId || p.sellerId === res.seller.sellerId);
  const mergedProducts = mergeProductsById(res.products || [], sellerFsProducts);
  return {
    ...res,
    products: mergedProducts,
    analytics: {
      ...res.analytics,
      totalProducts: mergedProducts.length,
      activeProducts: mergedProducts.filter((p) => p.status === 'active').length,
    },
  };
}

export function updateSellerStore(payload: Partial<Pick<MarketplaceSeller, 'storeName' | 'description' | 'phone' | 'city' | 'logoUrl' | 'coverUrl' | 'categories'>>) {
  return mktRequest<{ ok: boolean; seller: MarketplaceSeller }>('/api/marketplace/seller/store', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function createSellerProduct(payload: Record<string, unknown>) {
  const stableId =
    typeof payload.id === 'string' && /^[a-zA-Z0-9_-]{6,80}$/.test(payload.id)
      ? payload.id
      : `mprod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const res = await mktRequest<{ ok: boolean; product: MarketplaceProduct }>('/api/marketplace/seller/products', {
    method: 'POST',
    body: JSON.stringify({ ...payload, id: stableId }),
  });
  if (res.product) {
    await saveMarketplaceProductToFirestore(res.product, 'create');
  }
  return res;
}

export async function updateSellerProduct(productId: string, payload: Record<string, unknown>) {
  const res = await mktRequest<{ ok: boolean; product: MarketplaceProduct }>(
    `/api/marketplace/seller/products/${encodeURIComponent(productId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  );
  if (res.product) {
    await saveMarketplaceProductToFirestore(res.product, 'update');
  }
  return res;
}

export async function deleteSellerProduct(productId: string) {
  const res = await mktRequest<{ ok: boolean }>(`/api/marketplace/seller/products/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
  });
  await softDeleteMarketplaceProductInFirestore(productId).catch(() => {});
  return res;
}

export function updateSellerOrderStatus(
  groupId: string,
  payload: {
    status: MarketplaceOrderStatus;
    note?: string;
    trackingNumber?: string;
    courierName?: string;
    courierCode?: string;
    trackingUrl?: string;
    locationName?: string;
    pickupLocationName?: string;
    estimatedDeliveryMs?: number;
    deliveryMethod?: string;
  }
) {
  return mktRequest<{ ok: boolean; group: MarketplaceFulfillmentGroup }>(
    `/api/marketplace/seller/orders/${encodeURIComponent(groupId)}/status`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  );
}

export function createSellerCoupon(payload: Record<string, unknown>) {
  return mktRequest<{ ok: boolean; coupon: MarketplaceCoupon }>('/api/marketplace/seller/coupons', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function respondSellerDispute(disputeId: string, response: string) {
  return mktRequest<{ ok: boolean; dispute: MarketplaceDispute }>(
    `/api/marketplace/seller/disputes/${encodeURIComponent(disputeId)}/respond`,
    { method: 'POST', body: JSON.stringify({ response }) }
  );
}

// ─── Delivery Partner API ─────────────────────────────────────────────────
export function applyDeliveryPartner(payload: {
  name: string;
  phone: string;
  email?: string;
  profilePhotoUrl?: string;
  nidNumber?: string;
  nidDocUrl?: string;
  presentAddress?: string;
  permanentAddress?: string;
  district?: string;
  upazila?: string;
  deliveryZone?: string;
  emergencyContact?: string;
  vehicleType: MarketplaceDeliveryPartner['vehicleType'];
  vehicleRegNumber?: string;
  payoutMethod?: 'bkash' | 'nagad' | 'rocket' | 'bank_transfer';
  payoutAccount?: string;
  serviceAreas: string[];
  feePerParcelBdt?: number;
}) {
  return mktRequest<{ ok: boolean; partner: MarketplaceDeliveryPartner }>('/api/marketplace/delivery/apply', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function respondDeliveryAssignment(
  groupId: string,
  decision: 'accept' | 'reject',
  reason?: string
) {
  return mktRequest<{ ok: boolean; group: MarketplaceFulfillmentGroup }>(
    `/api/marketplace/delivery/orders/${encodeURIComponent(groupId)}/respond`,
    {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }
  );
}

export function fetchDeliveryMy() {
  return mktRequest<{
    ok: boolean;
    partner: MarketplaceDeliveryPartner | null;
    assignments: Array<
      MarketplaceFulfillmentGroup & {
        shippingAddress: MarketplaceAddress;
        buyerName: string;
        paymentMethod: string;
        grandCollectBdt: number;
      }
    >;
  }>('/api/marketplace/delivery/my');
}

export function updateDeliveryOrderStatus(
  groupId: string,
  payload: {
    status: MarketplaceOrderStatus;
    codCollected?: boolean;
    note?: string;
    locationName?: string;
    lat?: number;
    lng?: number;
    accuracyMeters?: number;
    confirmation?: {
      customerConfirmed: boolean;
      codAmountBdt?: number;
      deliveryNotes?: string;
      proofPhotoUrl?: string;
      otpCode?: string;
    };
  }
) {
  return mktRequest<{ ok: boolean; group?: MarketplaceFulfillmentGroup }>(
    `/api/marketplace/delivery/orders/${encodeURIComponent(groupId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function pushDeliveryLiveLocation(
  groupId: string,
  payload: { lat: number; lng: number; accuracyMeters?: number; locationName?: string }
) {
  return mktRequest<{
    ok: boolean;
    latestLat: number;
    latestLng: number;
    latestAccuracyMeters?: number;
    latestLocationAtMs: number;
    liveLocationSharingActive: boolean;
  }>(`/api/marketplace/delivery/orders/${encodeURIComponent(groupId)}/location`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function stopDeliveryLiveLocation(groupId: string) {
  return mktRequest<{ ok: boolean; liveLocationSharingActive: boolean }>(
    `/api/marketplace/delivery/orders/${encodeURIComponent(groupId)}/location/stop`,
    { method: 'POST' }
  );
}

// ─── Admin API ────────────────────────────────────────────────────────────
export interface AdminBuyerSummary {
  uid: string;
  displayName: string;
  email: string;
  ordersCount: number;
  totalSpentBdt: number;
  rewardPoints: number;
  wishlistCount: number;
  followedStoresCount: number;
  isSeller: boolean;
  sellerStatus: string | null;
  updatedAtMs: number;
}

export interface MarketplaceAdminOverview {
  ok: boolean;
  config: MarketplaceConfig;
  gateways: MarketplaceGatewayStatus[];
  kpis: {
    gmvBdt: number;
    platformRevenueBdt: number;
    totalOrders: number;
    totalBuyers?: number;
    pendingPayments: number;
    pendingSellers: number;
    pendingProducts: number;
    flaggedPrices: number;
    openDisputes: number;
    pendingDeliveryPartners: number;
    flaggedReviews: number;
  };
  buyers?: AdminBuyerSummary[];
  sellers: MarketplaceSeller[];
  products: MarketplaceProduct[];
  orders: MarketplaceOrder[];
  payments: MarketplacePayment[];
  disputes: MarketplaceDispute[];
  campaigns: MarketplaceCampaign[];
  coupons: MarketplaceCoupon[];
  deliveryPartners: MarketplaceDeliveryPartner[];
  reviews: MarketplaceReview[];
  ledger: MarketplaceLedgerEntry[];
  auditLogs: Array<{
    id: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    details: string;
    createdAtMs: number;
  }>;
}

export async function fetchAdminMarketplaceOverview() {
  const [res, fsProducts] = await Promise.all([
    mktRequest<MarketplaceAdminOverview>('/api/marketplace/admin/overview'),
    fetchAdminMarketplaceProductsFromFirestore(200).catch(() => [] as MarketplaceProduct[]),
  ]);
  return {
    ...res,
    products: mergeProductsById(res.products || [], fsProducts),
  };
}

export function updateAdminMarketplaceConfig(payload: Partial<MarketplaceConfig>) {
  return mktRequest<{ ok: boolean; config: MarketplaceConfig; gateways: MarketplaceGatewayStatus[] }>(
    '/api/marketplace/admin/config',
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export function resetAllMarketplaceAccounts() {
  return mktRequest<{ ok: boolean; message: string }>(
    '/api/marketplace/admin/reset-all-accounts',
    { method: 'POST' }
  );
}

export function updateAdminSeller(sellerId: string, payload: Record<string, unknown>) {
  return mktRequest<{ ok: boolean; seller: MarketplaceSeller }>(
    `/api/marketplace/admin/sellers/${encodeURIComponent(sellerId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  );
}

export async function updateAdminProduct(productId: string, payload: Record<string, unknown>) {
  const res = await mktRequest<{ ok: boolean; product: MarketplaceProduct }>(
    `/api/marketplace/admin/products/${encodeURIComponent(productId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  );
  if (res.product) {
    await saveMarketplaceProductToFirestore(res.product, 'update').catch(() => {});
  }
  return res;
}

export function verifyAdminPayment(paymentId: string, approve: boolean, note?: string) {
  return mktRequest<{ ok: boolean; payment: MarketplacePayment }>(
    `/api/marketplace/admin/payments/${encodeURIComponent(paymentId)}/verify`,
    { method: 'POST', body: JSON.stringify({ approve, note }) }
  );
}

export function resolveAdminDispute(
  disputeId: string,
  payload: { resolution: MarketplaceDispute['status']; note?: string; refundAmountBdt?: number }
) {
  return mktRequest<{ ok: boolean }>(`/api/marketplace/admin/disputes/${encodeURIComponent(disputeId)}/resolve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateAdminDeliveryPartner(
  partnerId: string,
  payload: { status?: MarketplaceDeliveryPartner['status']; settleCod?: boolean }
) {
  return mktRequest<{ ok: boolean }>(`/api/marketplace/admin/delivery-partners/${encodeURIComponent(partnerId)}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function assignAdminDeliveryPartner(groupId: string, partnerId: string) {
  return mktRequest<{ ok: boolean }>(`/api/marketplace/admin/orders/${encodeURIComponent(groupId)}/assign-delivery`, {
    method: 'POST',
    body: JSON.stringify({ partnerId }),
  });
}

export function assignAdminDeliveryManual(
  groupId: string,
  payload: {
    deliveryManName: string;
    deliveryManPhone: string;
    courierName: string;
    trackingNumber?: string;
    deliveryAssignmentId?: string;
    expectedDeliveryDate?: string;
    deliveryNotes?: string;
    markOutForDelivery?: boolean;
  }
) {
  return mktRequest<{ ok: boolean; group: MarketplaceFulfillmentGroup }>(
    `/api/marketplace/admin/orders/${encodeURIComponent(groupId)}/assign-delivery`,
    {
      method: 'POST',
      body: JSON.stringify({ manual: true, ...payload }),
    }
  );
}

export function saveAdminCampaign(payload: Partial<MarketplaceCampaign>) {
  return mktRequest<{ ok: boolean; campaign: MarketplaceCampaign }>('/api/marketplace/admin/campaigns', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteAdminCampaign(id: string) {
  return mktRequest<{ ok: boolean }>(`/api/marketplace/admin/campaigns/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function createAdminCoupon(payload: Record<string, unknown>) {
  return mktRequest<{ ok: boolean; coupon: MarketplaceCoupon }>('/api/marketplace/admin/coupons', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateAdminCoupon(id: string, payload: Record<string, unknown>) {
  return mktRequest<{ ok: boolean; coupon: MarketplaceCoupon }>(`/api/marketplace/admin/coupons/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteAdminCoupon(id: string) {
  return mktRequest<{ ok: boolean }>(`/api/marketplace/admin/coupons/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function moderateAdminReview(id: string, payload: { status?: string; flaggedFake?: boolean }) {
  return mktRequest<{ ok: boolean }>(`/api/marketplace/admin/reviews/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export interface AdminSellerApplicationsResponse {
  ok: boolean;
  applications: MarketplaceSellerApplication[];
  counts: {
    total: number;
    draft?: number;
    pending: number;
    infoRequested: number;
    approved: number;
    rejected: number;
    suspended: number;
  };
  emailService: {
    configured: boolean;
    provider: string;
    fromAddressMasked: string | null;
  };
}

export function fetchAdminSellerApplications(params?: { q?: string; status?: string }) {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  return mktRequest<AdminSellerApplicationsResponse>(
    `/api/marketplace/admin/seller-applications${query ? `?${query}` : ''}`
  );
}

export function reviewAdminSellerApplication(
  applicationId: string,
  action: 'APPROVE' | 'REJECT' | 'REQUEST_INFO' | 'SUSPEND' | 'REACTIVATE',
  note?: string
) {
  return mktRequest<{
    ok: boolean;
    application: MarketplaceSellerApplication;
    seller: MarketplaceSeller | null;
  }>(`/api/marketplace/admin/seller-applications/${encodeURIComponent(applicationId)}/review`, {
    method: 'POST',
    body: JSON.stringify({ action, note: note || '' }),
  });
}

// ─── Phase 4: Order Lifecycle, Tracking, Invoices, Returns, Refunds & Settlements ───

export interface MarketplaceTrackedGroup {
  groupId: string;
  orderId: string;
  sellerId: string;
  sellerStoreName: string;
  status: MarketplaceOrderStatus;
  deliveryMethod: string;
  trackingNumber: string | null;
  courierName: string | null;
  courierCode: string | null;
  trackingUrl: string | null;
  estimatedDeliveryMs: number | null;
  pickupLocationName: string | null;
  latestLocationName: string | null;
  latestLat: number | null;
  latestLng: number | null;
  latestAccuracyMeters: number | null;
  latestLocationAtMs: number | null;
  latestLocationSource: MarketplaceTrackingSource | null;
  liveLocationSharingActive: boolean;
  assignedDeliveryPartnerName: string | null;
  assignedDeliveryPartnerPhone: string | null;
  assignedDeliveryAgentWhatsapp?: string | null;
  assignedDeliveryPartnerPhoto: string | null;
  agentContactVisibleNow?: boolean;
  agentContactHiddenReason?: string | null;
  courierMode?: 'api_live' | 'manual_scan_only' | string;
  courierLogoUrl?: string | null;
  courierSupportPhone?: string | null;
  courierSupportUrl?: string | null;
  deliveryConfirmation: MarketplaceDeliveryConfirmation | null;
  deliveryAssignmentId?: string | null;
  deliveryAssignmentNotes?: string | null;
  deliveryAttempts?: MarketplaceDeliveryAttemptRecord[];
  deliveryAttemptCount?: number;
  customerRescheduleRequests?: MarketplaceCustomerRescheduleRequest[];
  returnToSellerReason?: string | null;
  returnToSellerConfirmedAtMs?: number | null;
  deliveryInstructions?: string | null;
  assignedByEmail?: string | null;
  assignedAtMs?: number | null;
  hideContactAfterCompletion?: boolean;
  items: MarketplaceOrderItem[];
  statusHistory: MarketplaceOrderStatusHistoryEntry[];
  trackingEvents: MarketplaceTrackingEvent[];
  updatedAtMs: number;
}

export interface MarketplaceOrderTrackingResponse {
  ok: boolean;
  orderId: string;
  status: MarketplaceOrderStatus;
  paymentStatus: string;
  paymentMethod: string;
  createdAtMs: number;
  shippingSummary: {
    city: string;
    division: string;
    area: string;
    recipientName: string;
  };
  courierProviders: MarketplaceCourierProviderStatus[];
  groups: MarketplaceTrackedGroup[];
}

export function fetchOrderTracking(orderId: string) {
  return mktRequest<MarketplaceOrderTrackingResponse>(
    `/api/marketplace/orders/${encodeURIComponent(orderId)}/track`
  );
}

export function fetchOrderInvoice(orderId: string, groupId?: string) {
  const qs = groupId ? `?groupId=${encodeURIComponent(groupId)}` : '';
  return mktRequest<{ ok: boolean; scopedForSeller: boolean; invoice: MarketplaceInvoice }>(
    `/api/marketplace/orders/${encodeURIComponent(orderId)}/invoice${qs}`
  );
}

export function cancelOrderPackage(
  orderId: string,
  groupId: string,
  reason: string,
  reasonCategory?: MarketplaceCancellationReasonCategory
) {
  return mktRequest<{
    ok: boolean;
    group: MarketplaceFulfillmentGroup;
    orderStatus: MarketplaceOrderStatus;
    refund: MarketplaceRefundRecord | null;
    countedAgainstBuyer?: boolean;
    exemptReason?: string;
    autoRestricted?: boolean;
  }>(
    `/api/marketplace/orders/${encodeURIComponent(orderId)}/groups/${encodeURIComponent(groupId)}/cancel`,
    { method: 'POST', body: JSON.stringify({ reason, reasonCategory }) }
  );
}

export interface ReturnEligibilityResponse {
  ok: boolean;
  eligible: boolean;
  reason?: string;
  windowDays: number;
  deadlineAtMs: number;
  requiresVideoEvidence: boolean;
  estimatedPickupFeeBdt: number;
  hasOpenReturn: boolean;
  openReturnId?: string;
  groupSubtotalBdt: number;
  codCollected: boolean;
  items: Array<{
    productId: string;
    name: string;
    variantLabel?: string;
    imageUrl: string;
    orderedQty: number;
    unitPriceBdt: number;
  }>;
}

export function fetchReturnEligibility(orderId: string, groupId: string) {
  return mktRequest<ReturnEligibilityResponse>(
    `/api/marketplace/orders/${encodeURIComponent(orderId)}/groups/${encodeURIComponent(groupId)}/return-eligibility`
  );
}

export function fetchMyReturns() {
  return mktRequest<{
    ok: boolean;
    returns: MarketplaceReturnRequest[];
    refunds: MarketplaceRefundRecord[];
  }>('/api/marketplace/returns/my');
}

export function requestOrderReturn(
  orderId: string,
  groupId: string,
  payload: {
    reason: string;
    description: string;
    evidenceImages: string[];
    evidenceVideoUrl?: string;
    items?: Array<{ productId: string; variantLabel?: string; quantity: number }>;
    preferredRefundMethod?: string;
    preferredRefundAccount?: string;
    idempotencyKey?: string;
  }
) {
  return mktRequest<{
    ok: boolean;
    returnRequest: MarketplaceReturnRequest;
    deduplicated?: boolean;
  }>(
    `/api/marketplace/orders/${encodeURIComponent(orderId)}/groups/${encodeURIComponent(groupId)}/return`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function disputeReturnRequest(returnId: string, reason: string) {
  return mktRequest<{ ok: boolean; returnRequest: MarketplaceReturnRequest }>(
    `/api/marketplace/returns/${encodeURIComponent(returnId)}/dispute`,
    { method: 'POST', body: JSON.stringify({ reason }) }
  );
}

export function fetchReturnOtp(returnId: string, type: 'return_handover' | 'return_receipt') {
  return mktRequest<{
    ok: boolean;
    otp: {
      active: boolean;
      code?: string;
      channel?: string;
      expiresAtMs?: number;
      attemptsUsed?: number;
      maxAttempts?: number;
      verified?: boolean;
      locked?: boolean;
      resendAvailableAtMs?: number;
    };
  }>(`/api/marketplace/returns/${encodeURIComponent(returnId)}/otp?type=${encodeURIComponent(type)}`);
}

export function resendReturnOtp(returnId: string, type: 'return_handover' | 'return_receipt') {
  return mktRequest<{
    ok: boolean;
    otp: {
      active: boolean;
      code?: string;
      channel?: string;
      expiresAtMs?: number;
      resendAvailableAtMs?: number;
    };
  }>(`/api/marketplace/returns/${encodeURIComponent(returnId)}/otp/resend`, {
    method: 'POST',
    body: JSON.stringify({ type }),
  });
}

export function fetchSellerReturns() {
  return mktRequest<{
    ok: boolean;
    returns: Array<MarketplaceReturnRequest & { buyerPhoneMasked?: string }>;
    refunds: MarketplaceRefundRecord[];
    deliveryPartners: MarketplaceDeliveryPartner[];
    courierProviders: MarketplaceCourierProviderStatus[];
    allowSellerSelfPickup: boolean;
    counts: {
      requested: number;
      inTransit: number;
      awaitingInspection: number;
      disputed: number;
      completed: number;
    };
  }>('/api/marketplace/seller/returns');
}

export function decideSellerReturn(
  returnId: string,
  payload: { decision: 'under_review' | 'approve' | 'reject'; reason?: string }
) {
  return mktRequest<{ ok: boolean; returnRequest: MarketplaceReturnRequest }>(
    `/api/marketplace/seller/returns/${encodeURIComponent(returnId)}/decision`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function scheduleSellerReturnPickup(
  returnId: string,
  payload: {
    method: 'courier_partner' | 'seller_self';
    courierProvider?: string;
    partnerId?: string;
    riderName?: string;
    riderPhone?: string;
    note?: string;
  }
) {
  return mktRequest<{
    ok: boolean;
    returnRequest: MarketplaceReturnRequest;
    courierBooking?: { mode: string; trackingCode?: string; note?: string };
    handoverOtpIssued?: boolean;
    receiptOtpIssued?: boolean;
  }>(`/api/marketplace/seller/returns/${encodeURIComponent(returnId)}/pickup`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateSellerReturnPickupStatus(
  returnId: string,
  payload: {
    status: MarketplaceReturnRequest['status'];
    note?: string;
    otpCode?: string;
  }
) {
  return mktRequest<{ ok: boolean; returnRequest: MarketplaceReturnRequest }>(
    `/api/marketplace/seller/returns/${encodeURIComponent(returnId)}/pickup-status`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function submitSellerReturnInspection(
  returnId: string,
  payload: {
    parcelCondition: 'intact' | 'opened' | 'damaged' | 'missing_items';
    productCondition: 'unused_original' | 'used_resellable' | 'defective_verified' | 'damaged_by_buyer' | 'wrong_item_returned';
    missingAccessories: boolean;
    missingAccessoriesNote?: string;
    inspectionPhotos: string[];
    notes: string;
    decision: 'approve_refund' | 'partial_refund' | 'reject_escalate';
    approvedItems?: Array<{ productId: string; quantity: number }>;
  }
) {
  return mktRequest<{
    ok: boolean;
    returnRequest: MarketplaceReturnRequest;
    refund: MarketplaceRefundRecord | null;
    warning?: string;
  }>(`/api/marketplace/seller/returns/${encodeURIComponent(returnId)}/inspect`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchDeliveryReturns() {
  return mktRequest<{
    ok: boolean;
    returns: Array<
      MarketplaceReturnRequest & {
        buyerPhone?: string;
        pickupAddressSummary?: string;
        sellerDropAddress?: string;
      }
    >;
  }>('/api/marketplace/delivery/returns');
}

export function updateDeliveryReturnStatus(
  returnId: string,
  payload: {
    status: MarketplaceReturnRequest['status'];
    note?: string;
    otpCode?: string;
  }
) {
  return mktRequest<{ ok: boolean; returnRequest: MarketplaceReturnRequest }>(
    `/api/marketplace/delivery/returns/${encodeURIComponent(returnId)}/status`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function syncOrderCourier(orderId: string, groupId: string) {
  return mktRequest<{
    ok: boolean;
    synced: boolean;
    mode: 'api_live' | 'manual_scan_only';
    message: string;
    providers: MarketplaceCourierProviderStatus[];
  }>(
    `/api/marketplace/orders/${encodeURIComponent(orderId)}/groups/${encodeURIComponent(groupId)}/sync-courier`,
    { method: 'POST' }
  );
}

export interface AdminOrderControlResponse {
  ok: boolean;
  orders: MarketplaceOrder[];
  subOrders: Array<
    MarketplaceFulfillmentGroup & {
      buyerUid: string;
      buyerName: string;
      buyerEmail: string;
      paymentMethod: string;
      paymentStatus: string;
      orderCreatedAtMs: number;
      shippingDivision: string;
      shippingCity: string;
    }
  >;
  activeDeliveries: Array<
    MarketplaceFulfillmentGroup & {
      buyerUid: string;
      buyerName: string;
      paymentMethod: string;
      paymentStatus: string;
      shippingDivision: string;
      shippingCity: string;
    }
  >;
  delayedOrders: MarketplaceFulfillmentGroup[];
  failedDeliveries: MarketplaceFulfillmentGroup[];
  returns: MarketplaceReturnRequest[];
  refunds: MarketplaceRefundRecord[];
  settlements: MarketplaceSellerSettlement[];
  invoicesCount: number;
  courierProviders: MarketplaceCourierProviderStatus[];
  analytics: {
    totalOrders: number;
    activeShipments: number;
    delayedCount: number;
    failedCount: number;
    liveGpsActiveCount: number;
    pendingReturns: number;
    pendingRefunds: number;
    totalRefundedBdt: number;
    totalSettledBdt: number;
    totalCommissionBdt: number;
  };
}

export function fetchAdminOrderControl(params?: { q?: string; status?: string }) {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  return mktRequest<AdminOrderControlResponse>(
    `/api/marketplace/admin/order-control${query ? `?${query}` : ''}`
  );
}

export interface AdminReturnsOverviewResponse {
  ok: boolean;
  returns: MarketplaceReturnRequest[];
  refunds: MarketplaceRefundRecord[];
  penalties: Array<{
    penaltyId: string;
    sellerId: string;
    sellerStoreName: string;
    returnId?: string | null;
    amountBdt: number;
    reason: string;
    policyClause: string;
    status: 'applied' | 'waived';
    createdByUid: string;
    createdAtMs: number;
  }>;
  fraudSignals: Array<{ buyerUid: string; buyerName: string; returns30d: number; disputes: number }>;
  policy: {
    returnsEnabled: boolean;
    returnWindowDays: number;
    allowSellerSelfPickup: boolean;
    refundDeliveryFeeRule: 'never' | 'full_return_only' | 'seller_fault_only' | 'always';
    refundTaxEnabled: boolean;
    deductReturnPickupFee: boolean;
    returnPickupFeeBdt: number;
    categoryReturnPolicies: Record<
      string,
      { returnable: boolean; windowDays: number; requiresVideoEvidence?: boolean; restockingFeeBdt?: number; note?: string }
    >;
    productReturnOverrides: Record<string, { returnable: boolean; windowDays?: number; reason?: string }>;
  };
  courierProviders: MarketplaceCourierProviderStatus[];
  kpis: {
    totalReturns: number;
    openDisputes: number;
    exceptions: number;
    pendingRefunds: number;
    failedRefunds: number;
    completedRefundsBdt: number;
  };
}

export function fetchAdminReturnsOverview() {
  return mktRequest<AdminReturnsOverviewResponse>('/api/marketplace/admin/returns/overview');
}

export function updateAdminReturnPolicy(payload: Partial<AdminReturnsOverviewResponse['policy']>) {
  return mktRequest<{ ok: boolean; policy: MarketplaceConfig }>(
    '/api/marketplace/admin/returns/policy',
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export function decideAdminReturn(
  returnId: string,
  decision:
    | 'approve'
    | 'reject'
    | 'mark_in_transit'
    | 'mark_returned'
    | 'mark_lost'
    | 'mark_damaged'
    | 'close'
    | 'open_dispute'
    | 'otp_override',
  note?: string
) {
  return mktRequest<{
    ok: boolean;
    returnRequest: MarketplaceReturnRequest;
    refund: MarketplaceRefundRecord | null;
  }>(`/api/marketplace/admin/returns/${encodeURIComponent(returnId)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, note: note || '' }),
  });
}

export function issueAdminExceptionalRefund(
  returnId: string,
  payload: { amountBdt: number; reason: string }
) {
  return mktRequest<{ ok: boolean; refund: MarketplaceRefundRecord }>(
    `/api/marketplace/admin/returns/${encodeURIComponent(returnId)}/exceptional-refund`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function processAdminRefund(
  refundId: string,
  payload: {
    action: 'approve' | 'processing' | 'refund' | 'complete' | 'fail' | 'reject';
    note?: string;
    refundReference?: string;
  }
) {
  return mktRequest<{ ok: boolean; refund: MarketplaceRefundRecord; payoutMode?: string }>(
    `/api/marketplace/admin/refunds/${encodeURIComponent(refundId)}/process`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function createAdminSellerPenalty(payload: {
  sellerId: string;
  returnId?: string;
  amountBdt: number;
  reason: string;
  policyClause?: string;
}) {
  return mktRequest<{ ok: boolean; penalty: AdminReturnsOverviewResponse['penalties'][number] }>(
    '/api/marketplace/admin/returns/penalties',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function waiveAdminSellerPenalty(penaltyId: string) {
  return mktRequest<{ ok: boolean; penalty: AdminReturnsOverviewResponse['penalties'][number] }>(
    `/api/marketplace/admin/returns/penalties/${encodeURIComponent(penaltyId)}`,
    { method: 'PATCH' }
  );
}

export function createAdminSettlement(payload: {
  sellerId: string;
  amountBdt: number;
  method: MarketplaceSellerSettlement['method'];
  referenceNote?: string;
}) {
  return mktRequest<{ ok: boolean; settlement: MarketplaceSellerSettlement; seller: MarketplaceSeller }>(
    '/api/marketplace/admin/settlements',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

// ─── NEXUS MARKETPLACE PRO MAX APIs ─────────────────────────────────────────

export interface CoinsSummaryResponse {
  ok: boolean;
  coinsEnabled: boolean;
  allowCoinCheckout: boolean;
  coinValueBdt: number;
  coinsPer100Bdt: number;
  maxCoinCheckoutPercent: number;
  balance: number;
  streakDays: number;
  checkedInToday: boolean;
  transactions: MarketplaceCoinTransaction[];
}

export function fetchCoinsSummary() {
  return mktRequest<CoinsSummaryResponse>('/api/marketplace/pro/coins');
}

export function claimDailyCoins() {
  return mktRequest<{
    ok: boolean;
    balance: number;
    streakDays: number;
    awarded: number;
    transaction: MarketplaceCoinTransaction | null;
  }>('/api/marketplace/pro/coins/checkin', { method: 'POST' });
}

export interface VoucherCenterItem extends MarketplaceCoupon {
  claimed: boolean;
  sellerStoreName: string;
  categoryNames?: string[];
  usageRemaining?: number;
  userUsedCount?: number;
  isUsedUpByMe?: boolean;
  status?: 'active' | 'ending_soon' | 'upcoming' | 'expired' | 'paused' | 'depleted';
}

export function fetchVoucherCenter() {
  return mktRequest<{
    ok: boolean;
    serverTimeMs?: number;
    vouchers: VoucherCenterItem[];
    expiredVouchers?: VoucherCenterItem[];
    claimedCodes: string[];
  }>('/api/marketplace/pro/vouchers');
}

export function claimVoucherApi(code: string) {
  return mktRequest<{ ok: boolean; serverTimeMs?: number; claimedCodes: string[]; voucher: MarketplaceCoupon }>(
    '/api/marketplace/pro/vouchers/claim',
    { method: 'POST', body: JSON.stringify({ code }) }
  );
}

export function fetchOfficialMall() {
  return mktRequest<{
    ok: boolean;
    officialStores: MarketplaceSeller[];
    officialProducts: MarketplaceProduct[];
    brands: string[];
  }>('/api/marketplace/pro/mall');
}

export function fetchGiftCenter(params?: { maxPrice?: number; category?: string }) {
  const qs = new URLSearchParams();
  if (params?.maxPrice && params.maxPrice > 0) qs.set('maxPrice', String(params.maxPrice));
  if (params?.category && params.category !== 'all') qs.set('category', params.category);
  const query = qs.toString();
  return mktRequest<{
    ok: boolean;
    giftCenterEnabled: boolean;
    giftWrapFeeBdt: number;
    products: MarketplaceProduct[];
  }>(`/api/marketplace/pro/gifts${query ? `?${query}` : ''}`);
}

export interface AffiliateMeResponse {
  ok: boolean;
  affiliateEnabled: boolean;
  commissionPercent: number;
  minWithdrawBdt: number;
  account: MarketplaceAffiliateAccount | null;
  conversions: MarketplaceAffiliateConversion[];
  withdrawals: MarketplaceAffiliateWithdrawal[];
}

export function fetchAffiliateMe() {
  return mktRequest<AffiliateMeResponse>('/api/marketplace/pro/affiliate/me');
}

export function joinAffiliateProgram() {
  return mktRequest<{ ok: boolean; account: MarketplaceAffiliateAccount }>('/api/marketplace/pro/affiliate/join', {
    method: 'POST',
  });
}

export function trackAffiliateClick(referralCode: string) {
  return mktRequest<{ ok: boolean; recorded: boolean }>('/api/marketplace/pro/affiliate/click', {
    method: 'POST',
    body: JSON.stringify({ referralCode }),
  }).catch(() => ({ ok: true, recorded: false }));
}

export function requestAffiliateWithdrawal(payload: {
  amountBdt: number;
  method: 'bkash' | 'nagad' | 'rocket' | 'bank_transfer';
  accountDetails: string;
}) {
  return mktRequest<{ ok: boolean; withdrawal: MarketplaceAffiliateWithdrawal }>(
    '/api/marketplace/pro/affiliate/withdraw',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function updateBuyerPreferences(
  payload: Partial<{
    language: 'en' | 'bn';
    notifyOrders: boolean;
    notifyPromos: boolean;
    notifyLive: boolean;
    notifyMessages: boolean;
    twoStepAlerts: boolean;
  }>
) {
  return mktRequest<{
    ok: boolean;
    preferences: NonNullable<MarketplaceBuyerProfile['preferences']>;
  }>('/api/marketplace/pro/buyer/preferences', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function updateSellerSettings(
  payload: Partial<{
    storeName: string;
    description: string;
    phone: string;
    city: string;
    payoutBkashNumber: string;
    payoutNagadNumber: string;
    payoutBankDetails: string;
    returnPolicySummary: string;
    deliveryZonesText: string;
    notificationPrefs: NonNullable<MarketplaceSeller['notificationPrefs']>;
  }>
) {
  return mktRequest<{ ok: boolean; seller: MarketplaceSeller }>('/api/marketplace/pro/seller/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function requestSellerWithdrawal(payload: {
  amountBdt: number;
  method: MarketplaceWithdrawalMethod;
  accountDetails: string;
  idempotencyKey?: string;
}) {
  return mktRequest<{ ok: boolean; withdrawal: MarketplaceSellerWithdrawalRequest }>(
    '/api/marketplace/seller/withdrawals',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function fetchSellerWithdrawals() {
  return mktRequest<{ ok: boolean; withdrawals: MarketplaceSellerWithdrawalRequest[] }>(
    '/api/marketplace/pro/seller/withdrawals'
  );
}

export function fetchSellerEarnings() {
  return mktRequest<MarketplaceSellerEarningsResponse>('/api/marketplace/seller/earnings');
}

export type LiveSessionWithProducts = MarketplaceLiveSession & {
  pinnedProducts?: MarketplaceProduct[];
};

export function fetchLiveShoppingSessions() {
  return mktRequest<{ ok: boolean; liveShoppingEnabled: boolean; sessions: LiveSessionWithProducts[] }>(
    '/api/marketplace/pro/live'
  );
}

export function startLiveShopping(payload: {
  title: string;
  description?: string;
  pinnedProductIds: string[];
}) {
  return mktRequest<{ ok: boolean; session: MarketplaceLiveSession }>('/api/marketplace/pro/live/start', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function pinLiveProduct(sessionId: string, productId: string) {
  return mktRequest<{ ok: boolean; session: MarketplaceLiveSession }>(
    `/api/marketplace/pro/live/${encodeURIComponent(sessionId)}/pin`,
    { method: 'POST', body: JSON.stringify({ productId }) }
  );
}

export function likeLiveSession(sessionId: string) {
  return mktRequest<{ ok: boolean; likesCount: number }>(
    `/api/marketplace/pro/live/${encodeURIComponent(sessionId)}/like`,
    { method: 'POST' }
  );
}

export function endLiveSession(sessionId: string) {
  return mktRequest<{ ok: boolean; session: MarketplaceLiveSession }>(
    `/api/marketplace/pro/live/${encodeURIComponent(sessionId)}/end`,
    { method: 'POST' }
  );
}

export function reportMarketplaceProduct(productId: string, reason: string) {
  return mktRequest<{ ok: boolean; alertId: string }>('/api/marketplace/pro/report-product', {
    method: 'POST',
    body: JSON.stringify({ productId, reason }),
  });
}

export function askAiShoppingAssistant(payload: { prompt: string; maxBudgetBdt?: number }) {
  return mktRequest<{
    ok: boolean;
    aiPowered: boolean;
    reply: string;
    suggestedFilters: string;
    recommendedProducts: MarketplaceProduct[];
  }>('/api/marketplace/pro/ai/assistant', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function visualImageSearch(imageDataUrl: string) {
  return mktRequest<{
    ok: boolean;
    aiPowered: boolean;
    summary: string;
    detectedCategory: string;
    keywords: string[];
    matches: MarketplaceProduct[];
  }>('/api/marketplace/pro/ai/image-search', {
    method: 'POST',
    body: JSON.stringify({ imageDataUrl }),
  });
}

export interface AdminProOverviewResponse {
  ok: boolean;
  affiliates: MarketplaceAffiliateAccount[];
  affiliateWithdrawals: MarketplaceAffiliateWithdrawal[];
  sellerWithdrawals: MarketplaceSellerWithdrawalRequest[];
  liveSessions: MarketplaceLiveSession[];
  fraudAlerts: MarketplaceFraudAlert[];
  coinTransactions: MarketplaceCoinTransaction[];
  coinHolders: Array<{ uid: string; balance: number; streakDays: number; ordersCount: number }>;
}

export function fetchAdminProOverview() {
  return mktRequest<AdminProOverviewResponse>('/api/marketplace/admin/pro-overview');
}

export function adjustAdminUserCoins(payload: { uid: string; amount: number; reason?: string }) {
  return mktRequest<{ ok: boolean; transaction: MarketplaceCoinTransaction | null }>(
    '/api/marketplace/admin/coins/adjust',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function decideAdminAffiliateWithdrawal(id: string, action: 'approve' | 'reject', note?: string) {
  return mktRequest<{ ok: boolean; withdrawal: MarketplaceAffiliateWithdrawal }>(
    `/api/marketplace/admin/affiliates/withdrawals/${encodeURIComponent(id)}`,
    { method: 'POST', body: JSON.stringify({ action, note }) }
  );
}

export function decideAdminSellerWithdrawal(
  id: string,
  action: 'approve' | 'reject',
  note?: string,
  transactionReference?: string
) {
  return mktRequest<{ ok: boolean; withdrawal: MarketplaceSellerWithdrawalRequest }>(
    `/api/marketplace/admin/seller-withdrawals/${encodeURIComponent(id)}`,
    { method: 'POST', body: JSON.stringify({ action, note, transactionReference }) }
  );
}

export function fetchAdminCommissions(params?: {
  q?: string;
  status?: MarketplaceCommissionStatus | 'all';
  sellerId?: string;
  categoryId?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.sellerId) qs.set('sellerId', params.sellerId);
  if (params?.categoryId) qs.set('categoryId', params.categoryId);
  const query = qs.toString();
  return mktRequest<MarketplaceAdminCommissionOverview>(
    `/api/marketplace/admin/commissions${query ? `?${query}` : ''}`
  );
}

export function settleAdminCommissions(payload: {
  groupId?: string;
  groupIds?: string[];
  confirmCodSettled?: boolean;
  note?: string;
}) {
  return mktRequest<{
    ok: boolean;
    settledCount: number;
    settledGroupIds: string[];
    skipped: Array<{ groupId: string; reason: string }>;
  }>('/api/marketplace/admin/commissions/settle', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function downloadAdminCommissionsCsv(params?: {
  q?: string;
  status?: MarketplaceCommissionStatus | 'all';
  sellerId?: string;
  categoryId?: string;
}): Promise<{ filename: string; rowCount: number }> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.sellerId) qs.set('sellerId', params.sellerId);
  if (params?.categoryId) qs.set('categoryId', params.categoryId);
  const query = qs.toString();
  const targetUrl = resolveApiUrl(`/api/marketplace/admin/commissions/export${query ? `?${query}` : ''}`);
  const token = await getFirebaseBearerToken();
  const res = await fetch(targetUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to export commission report (HTTP ${res.status}).`);
  }
  const csvText = await res.text();
  const filename = `nexus-commissions-${new Date().toISOString().slice(0, 10)}.csv`;
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  const lines = csvText.trim().split('\n');
  return { filename, rowCount: Math.max(0, lines.length - 1) };
}

export function updateAdminFraudAlert(id: string, status: MarketplaceFraudAlert['status'], note?: string) {
  return mktRequest<{ ok: boolean; alert: MarketplaceFraudAlert }>(
    `/api/marketplace/admin/fraud-alerts/${encodeURIComponent(id)}`,
    { method: 'POST', body: JSON.stringify({ status, note }) }
  );
}

export function fetchProductQuestions(productId: string) {
  return mktRequest<{ ok: boolean; questions: MarketplaceProductQuestion[] }>(
    `/api/marketplace/products/${encodeURIComponent(productId)}/questions`
  );
}

export function askProductQuestion(productId: string, question: string) {
  return mktRequest<{ ok: boolean; question: MarketplaceProductQuestion }>(
    `/api/marketplace/products/${encodeURIComponent(productId)}/questions`,
    { method: 'POST', body: JSON.stringify({ question }) }
  );
}

export function answerProductQuestion(productId: string, questionId: string, answer: string) {
  return mktRequest<{ ok: boolean; question: MarketplaceProductQuestion }>(
    `/api/marketplace/products/${encodeURIComponent(productId)}/questions/${encodeURIComponent(questionId)}/answer`,
    { method: 'POST', body: JSON.stringify({ answer }) }
  );
}

export function saveAdminMarketplaceCategory(category: {
  id?: string;
  name: string;
  iconName?: string;
  imageUrl?: string;
  description?: string;
  aiKeywords?: string[];
  subcategories?: string[];
  commissionPercent?: number;
  commissionType?: MarketplaceCommissionType;
  commissionFixedBdt?: number | null;
  sortOrder?: number;
  active?: boolean;
}) {
  return mktRequest<{ ok: boolean; category: MarketplaceCategory; categories: MarketplaceCategory[] }>(
    '/api/marketplace/admin/categories',
    { method: 'POST', body: JSON.stringify(category) }
  );
}

export function deleteAdminMarketplaceCategory(categoryId: string) {
  return mktRequest<{ ok: boolean; categories: MarketplaceCategory[] }>(
    `/api/marketplace/admin/categories/${encodeURIComponent(categoryId)}`,
    { method: 'DELETE' }
  );
}

export function replyToStoreReview(reviewId: string, replyText: string) {
  return mktRequest<{ ok: boolean; review: MarketplaceReview }>(
    `/api/marketplace/seller/reviews/${encodeURIComponent(reviewId)}/reply`,
    { method: 'POST', body: JSON.stringify({ replyText }) }
  );
}

export interface AdminFinancialsData {
  totalSalesGmv: number;
  completedOrderValue: number;
  totalCommission: number;
  sellerEarningsTotal: number;
  pendingPaymentsTotal: number;
  refundedAmount: number;
  pendingRefundsTotal: number;
  totalOrdersCount: number;
  completedOrdersCount: number;
  pendingOrdersCount: number;
  cancelledOrdersCount: number;
  sellerBreakdown: Array<{ sellerId: string; storeName: string; ordersCount: number; totalSales: number; commission: number; earnings: number }>;
  dailyReport: Array<{ date: string; gmv: number; commission: number; sellerEarnings: number; ordersCount: number }>;
}

export function fetchAdminFinancials() {
  return mktRequest<{
    ok: boolean;
    financials: AdminFinancialsData;
  }>('/api/marketplace/admin/financials');
}

export type { MarketplaceCommissionRecord };

export interface AiCategorySuggestionResponse {
  ok: boolean;
  categoryId: string;
  subcategory: string;
  subcategoryId: string;
  confidence: number;
  reason: string;
  suggestedTags: string[];
  needsReview: boolean;
  usedAi: boolean;
  error?: string;
}

export function categorizeProductWithAi(payload: {
  name: string;
  shortDescription?: string;
  fullDescription?: string;
  brand?: string;
  specifications?: Record<string, string>;
  tags?: string[];
  imageDataUrl?: string;
}) {
  return mktRequest<AiCategorySuggestionResponse>('/api/marketplace/pro/ai/categorize', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function saveSellerContactInfo(payload: {
  sellerName: string;
  storeName: string;
  businessEmail: string;
  whatsappNumber?: string;
  messengerLink?: string;
  businessPhone?: string;
  storeAddress?: string;
  showEmail: boolean;
  showWhatsapp: boolean;
  showMessenger: boolean;
  showPhone: boolean;
  showAddress: boolean;
}) {
  return mktRequest<{
    ok: boolean;
    seller: MarketplaceSeller;
    canPublish: { ok: boolean; reason?: string };
    publicContact: import('../types/marketplace').MarketplaceSellerPublicContact;
  }>('/api/marketplace/pro/seller/contact', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function verifySellerContactEmail() {
  return mktRequest<{
    ok: boolean;
    seller: MarketplaceSeller;
    canPublish: { ok: boolean; reason?: string };
  }>('/api/marketplace/pro/seller/contact/verify-email', {
    method: 'POST',
  });
}

export function adminUpdateSellerContact(
  sellerId: string,
  payload: {
    action: 'verify' | 'reject' | 'hide_unverified' | 'suspend';
    reason?: string;
  }
) {
  return mktRequest<{ ok: boolean; seller: MarketplaceSeller }>(
    `/api/marketplace/admin/sellers/${encodeURIComponent(sellerId)}/contact`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function reportSuspiciousSeller(sellerId: string, reason: string) {
  return mktRequest<{ ok: boolean; alertId: string }>(
    `/api/marketplace/pro/sellers/${encodeURIComponent(sellerId)}/report`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
}

export interface MarketplaceOrderVerifyResponse {
  ok: boolean;
  verified: boolean;
  authorizedRole: 'public' | 'buyer' | 'seller' | 'courier' | 'admin';
  orderId?: string;
  orderCode: string;
  status: MarketplaceOrderStatus;
  issuedAtMs: number;
  parcelCount?: number;
  itemCount?: number;
  paymentMethod?: MarketplacePaymentMethod;
  paymentStatus: string;
  grandTotalBdt?: number;
  recipientName?: string;
  recipientPhone?: string;
  deliveryArea?: string;
  deliveryStreet?: string;
  message?: string;
  parcels?: Array<{
    groupId: string;
    sellerStoreName: string;
    status: MarketplaceOrderStatus;
    courierName?: string;
    trackingNumber?: string;
    itemCount: number;
    codCollectBdt: number;
  }>;
}

export async function verifyMarketplaceOrder(params: { token?: string; code?: string }): Promise<MarketplaceOrderVerifyResponse> {
  const qs = new URLSearchParams();
  if (params.token) qs.set('token', params.token.trim());
  if (params.code) qs.set('code', params.code.trim().toUpperCase());
  const useAuth = Boolean(auth.currentUser);
  const res = await apiFetch(`/api/marketplace/verify-order?${qs.toString()}`, {
    withAuth: useAuth,
    retryOnUnauthorized: false,
    silent: true,
  });
  const data = (await res.json().catch(() => null)) as (MarketplaceOrderVerifyResponse & { error?: string }) | null;
  if (!res.ok || !data || !data.ok) {
    throw new Error(data?.error || 'Order code could not be verified.');
  }
  return data;
}

export interface AdminInvoiceListRow {
  orderId: string;
  orderCode: string;
  invoiceNumber: string;
  buyerName: string;
  grandTotalBdt: number;
  paymentMethod: MarketplacePaymentMethod;
  paymentStatus: string;
  status: MarketplaceOrderStatus;
  parcelCount: number;
  createdAtMs: number;
}

export function fetchAdminInvoices(q?: string) {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return mktRequest<{
    ok: boolean;
    branding: {
      title: string;
      subtitle: string;
      supportContact: string;
      footerNote: string;
      layout: 'official_a4' | 'compact_thermal';
    };
    invoices: AdminInvoiceListRow[];
  }>(`/api/marketplace/admin/invoices${qs}`);
}

export function recordMarketplaceAdImpressions(adIds: string[]) {
  if (!adIds.length) return Promise.resolve();
  return apiFetch('/api/marketplace/ads/impression', {
    method: 'POST',
    withAuth: Boolean(auth.currentUser),
    retryOnUnauthorized: false,
    silent: true,
    body: JSON.stringify({ adIds: adIds.slice(0, 20) }),
  }).catch(() => {});
}

export function recordMarketplaceAdClick(adId: string) {
  if (!adId) return Promise.resolve();
  return apiFetch(`/api/marketplace/ads/${encodeURIComponent(adId)}/click`, {
    method: 'POST',
    withAuth: Boolean(auth.currentUser),
    retryOnUnauthorized: false,
    silent: true,
  }).catch(() => {});
}

// ─── Marketplace Pro Protection, Blocklist & Seller Social Profile APIs ──────

export interface MyProtectionStatusResponse {
  ok: boolean;
  restricted: boolean;
  status: 'active' | 'restricted' | 'blocked';
  reason?: string;
  restrictedAtMs?: number | null;
  restrictedUntilMs?: number | null;
  eligibleCancellationCount: number;
  exemptCancellationCount: number;
  threshold: number;
  autoRestrictEnabled: boolean;
  appeals: MarketplaceCancellationAppeal[];
  canAppeal: boolean;
  totalOrders: number;
  completedOrders: number;
  totalCancelledOrders: number;
  cancellationLogs: MarketplaceCancellationRecord[];
}

export function fetchMyProtectionStatus() {
  return mktRequest<MyProtectionStatusResponse>('/api/marketplace/protection/my-status');
}

export function submitProtectionAppeal(reason: string, details: string) {
  return mktRequest<{ ok: boolean; appeal: MarketplaceCancellationAppeal }>(
    '/api/marketplace/protection/appeal',
    { method: 'POST', body: JSON.stringify({ reason, details }) }
  );
}

export function fetchAdminBlocklist(params?: { search?: string; status?: string }) {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  return mktRequest<{
    ok: boolean;
    config: MarketplaceProtectionConfig;
    records: MarketplaceBuyerRestrictionRecord[];
    summary: {
      totalTracked: number;
      restrictedCount: number;
      blockedCount: number;
      pendingAppealsCount: number;
    };
  }>(`/api/marketplace/admin/blocklist${query ? `?${query}` : ''}`);
}

export function updateAdminBlocklistConfig(payload: Partial<MarketplaceProtectionConfig>) {
  return mktRequest<{ ok: boolean; config: MarketplaceProtectionConfig }>(
    '/api/marketplace/admin/blocklist/config',
    { method: 'PUT', body: JSON.stringify(payload) }
  );
}

export function performAdminBlocklistAction(
  uid: string,
  payload: {
    action: 'block' | 'restrict' | 'unblock' | 'set_duration' | 'approve_appeal' | 'reject_appeal';
    reason?: string;
    durationDays?: number;
    resetCancelCount?: boolean;
    appealId?: string;
  }
) {
  return mktRequest<{ ok: boolean; record: MarketplaceBuyerRestrictionRecord }>(
    `/api/marketplace/admin/blocklist/${encodeURIComponent(uid)}/action`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function fetchAdminBuyerProtectionHistory(uid: string) {
  return mktRequest<{
    ok: boolean;
    record: MarketplaceBuyerRestrictionRecord | null;
    orders: MarketplaceOrder[];
  }>(`/api/marketplace/admin/blocklist/${encodeURIComponent(uid)}/history`);
}

export function saveSellerSocialProfile(payload: {
  productId?: string;
  clearOverride?: boolean;
  sellerName?: string;
  storeName?: string;
  businessEmail?: string;
  whatsappNumber?: string;
  messengerLink?: string;
  businessPhone?: string;
  phone?: string;
  email?: string;
  storeAddress?: string;
  facebookPageUrl?: string;
  facebookProfileUrl?: string;
  instagramUrl?: string;
  telegramUrl?: string;
  youtubeUrl?: string;
  websiteUrl?: string;
  additionalSocialLinks?: MarketplaceSocialLinkItem[];
  showEmail?: boolean;
  showWhatsapp?: boolean;
  showMessenger?: boolean;
  showPhone?: boolean;
  showAddress?: boolean;
  showFacebookPage?: boolean;
  showFacebookProfile?: boolean;
  showInstagram?: boolean;
  showTelegram?: boolean;
  showYoutube?: boolean;
  showWebsite?: boolean;
  nexusChatEnabled?: boolean;
}) {
  return mktRequest<{
    ok: boolean;
    seller?: MarketplaceSeller;
    product?: MarketplaceProduct;
    canPublish?: { ok: boolean; reason?: string };
    publicContact?: MarketplaceSellerPublicContact;
  }>('/api/marketplace/seller/social-profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

// ─── Hybrid Courier, Tracking Privacy, Delivery Attempts & Admin Delivery Control ───

export function fetchEnabledCouriers() {
  return mktRequest<{
    ok: boolean;
    nexusCourierEnabled: boolean;
    sellersOwnCourierEnabled: boolean;
    couriers: MarketplaceCourierProviderStatus[];
  }>('/api/marketplace/couriers/enabled');
}

export function createCustomCourier(payload: {
  label: string;
  code?: string;
  logoUrl?: string;
  apiBaseUrl?: string;
  bookingPath?: string;
  trackingPath?: string;
  supportPhone?: string;
  supportUrl?: string;
  baseDeliveryFeeBdt?: number;
  codChargePercent?: number;
  remittanceCycleDays?: number;
  enabled?: boolean;
  environment?: 'sandbox' | 'production';
  credentials?: {
    customApiKey?: string;
    customApiSecret?: string;
    customBearerToken?: string;
    customWebhookSecret?: string;
  };
}) {
  return mktRequest<{ ok: boolean; courierId: string; couriers: unknown[] }>('/api/marketplace/admin/couriers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteCustomCourier(provider: string) {
  return mktRequest<{ ok: boolean; couriers: unknown[] }>(
    `/api/marketplace/admin/couriers/${encodeURIComponent(provider)}`,
    { method: 'DELETE' }
  );
}

export function requestCourierPickup(
  groupId: string,
  payload: {
    providerId: string;
    pickupLocationName?: string;
    note?: string;
    weightKg?: number;
    expectedDeliveryDate?: string;
  }
) {
  return mktRequest<{
    ok: boolean;
    booking: {
      ok: boolean;
      mode: 'api_live' | 'manual_scan_only';
      consignmentId: string | null;
      trackingNumber: string;
      trackingUrl?: string;
      courierName: string;
      courierCode?: string;
      message: string;
    };
    group: MarketplaceFulfillmentGroup;
  }>(`/api/marketplace/seller/orders/${encodeURIComponent(groupId)}/pickup-request`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateSellerOwnCourier(
  groupId: string,
  payload: {
    courierName: string;
    trackingNumber: string;
    trackingUrl?: string;
    agentName?: string;
    agentPhone?: string;
    agentWhatsapp?: string;
    status: MarketplaceOrderStatus;
    note?: string;
    locationName?: string;
    evidencePhotoUrl?: string;
    expectedDeliveryDate?: string;
    codCollected?: boolean;
    customerConfirmed?: boolean;
  }
) {
  return mktRequest<{ ok: boolean; group: MarketplaceFulfillmentGroup }>(
    `/api/marketplace/seller/orders/${encodeURIComponent(groupId)}/own-courier`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function confirmSellerReturnReceipt(
  groupId: string,
  payload: { notes?: string; proofPhotos?: string[] }
) {
  return mktRequest<{ ok: boolean; group: MarketplaceFulfillmentGroup }>(
    `/api/marketplace/seller/orders/${encodeURIComponent(groupId)}/confirm-return-receipt`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function recordDeliveryAttempt(
  groupId: string,
  payload: {
    reasonCategory: MarketplaceDeliveryAttemptReasonCategory;
    notes?: string;
    locationName?: string;
    action: 'attempt' | 'reschedule' | 'final_failed' | 'return_to_seller';
  }
) {
  return mktRequest<{
    ok: boolean;
    attempt: MarketplaceDeliveryAttemptRecord;
    group: MarketplaceFulfillmentGroup;
  }>(`/api/marketplace/delivery/orders/${encodeURIComponent(groupId)}/attempt`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function requestBuyerReschedule(
  orderId: string,
  groupId: string,
  payload: {
    preferredDateText?: string;
    note?: string;
    deliveryInstructions?: string;
  }
) {
  return mktRequest<{
    ok: boolean;
    rescheduleRequest: MarketplaceCustomerRescheduleRequest;
    group: MarketplaceFulfillmentGroup;
  }>(
    `/api/marketplace/orders/${encodeURIComponent(orderId)}/groups/${encodeURIComponent(groupId)}/buyer-reschedule`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export interface AdminDeliveryControlShipment {
  orderId: string;
  orderCode?: string;
  groupId: string;
  buyerUid: string;
  buyerName: string;
  buyerPhone?: string;
  shippingCity: string;
  shippingDivision: string;
  shippingAddressText: string;
  sellerId: string;
  sellerStoreName: string;
  paymentMethod: string;
  paymentStatus: string;
  status: MarketplaceOrderStatus;
  deliveryMethod: string;
  courierName?: string;
  courierProvider?: string;
  courierMode?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  assignedDeliveryPartnerName?: string | null;
  assignedDeliveryPartnerPhone?: string | null;
  deliveryAttemptCount: number;
  deliveryAttempts: MarketplaceDeliveryAttemptRecord[];
  customerRescheduleRequests: MarketplaceCustomerRescheduleRequest[];
  subtotalBdt: number;
  deliveryFeeBdt: number;
  codAmountBdt: number;
  codCollected: boolean;
  codSettled: boolean;
  courierSettlementStatus?: string;
  courierRemittanceRef?: string;
  courierRemittedBdt?: number;
  returnToSellerReason?: string;
  returnToSellerConfirmedAtMs?: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminDeliveryControlResponse {
  ok: boolean;
  kpis: {
    totalShipments: number;
    pendingPickup: number;
    pickedUp: number;
    inTransit: number;
    outForDelivery: number;
    delivered: number;
    deliveryFailed: number;
    returnInTransit: number;
    returnedToSeller: number;
    cancelled: number;
    codPendingCollectionBdt: number;
    codCollectedBdt: number;
    courierSettledBdt: number;
    courierUnsettledBdt: number;
  };
  shipments: AdminDeliveryControlShipment[];
  couriers: MarketplaceCourierProviderStatus[];
  config: {
    nexusCourierEnabled: boolean;
    sellersOwnCourierEnabled: boolean;
    showDeliveryAgentContactToBuyer: boolean;
    hideDeliveryContactAfterCompletion: boolean;
  };
}

export function fetchAdminDeliveryControl(params?: {
  status?: string;
  courier?: string;
  q?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.courier) qs.set('courier', params.courier);
  if (params?.q) qs.set('q', params.q);
  const query = qs.toString();
  return mktRequest<AdminDeliveryControlResponse>(
    `/api/marketplace/admin/delivery-control${query ? `?${query}` : ''}`
  );
}

export function settleCourierCodAdmin(
  groupId: string,
  payload?: { referenceNumber?: string; remittedBdt?: number }
) {
  return mktRequest<{ ok: boolean; group: MarketplaceFulfillmentGroup }>(
    `/api/marketplace/admin/delivery-control/${encodeURIComponent(groupId)}/settle-cod`,
    {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }
  );
}


