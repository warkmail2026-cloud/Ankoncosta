import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getServerDataFilePath,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin, resolveUserPlanId } from './serverBilling.ts';
import { getAccountXpSummaryServer, spendAccountXpAtomicServer } from './serverBank.ts';
import { dispatchGlobalNotificationEvent } from './serverGlobalNotifications.ts';
import { getAuthMailStatus, sendTransactionalSystemEmail } from './serverAuthMail.ts';
import {
  approveAffiliateConversionIfAny,
  buildPublicSellerContact,
  classifyProductWithGemini,
  computeBuyMoreDiscountBdt,
  createFraudAlert,
  creditPurchaseCoinsIfEligible,
  maskPhone,
  recordCoinTransaction,
  registerMarketplaceProMaxRoutes,
  revokeAffiliateConversionIfAny,
  slugifyCategory,
  validateSellerCanPublishProducts,
} from './serverMarketplaceProMax.ts';
import {
  fetchCourierTrackingStatus,
  getMarketplaceCourierProviderStatuses,
  registerCourierRoutes,
  type CourierProviderId,
} from './serverCouriers.ts';
import {
  deleteMarketplaceEntityFromFirestoreRest,
  hydrateCommissionAndWithdrawalFromFirestore,
  hydrateProductsIntoStoreFromFirestore,
  syncMarketplaceEntityToFirestoreRest,
  syncProductToFirestoreRest,
} from './serverMarketplaceFirestore.ts';
import { registerMarketplaceReturnRoutes } from './serverMarketplaceReturns.ts';
import { registerMarketplaceDeliveryProRoutes } from './serverMarketplaceDeliveryPro.ts';
import {
  assertBuyerNotRestricted,
  buildReviewBreakdown,
  filterAndSortReviews,
  normalizePhoneSafe,
  recordOrderCancellationEvent,
  recordOrderCompletedEvent,
  recordOrderPlacedEvent,
  registerMarketplaceProProtectionRoutes,
  sanitizePublicContactInput,
} from './serverMarketplaceProProtection.ts';
import type { MarketplaceOtpRecord } from './serverMarketplaceOtp.ts';
import type {
  MarketplaceAccountRole,
  MarketplaceAddress,
  MarketplaceAffiliateAccount,
  MarketplaceAffiliateConversion,
  MarketplaceAffiliateWithdrawal,
  MarketplaceAuditLog,
  MarketplaceAd,
  MarketplaceBanner,
  MarketplaceBuyerProfile,
  MarketplaceCampaign,
  MarketplaceCartItem,
  MarketplaceCategory,
  MarketplaceCoinTransaction,
  MarketplaceCommissionCategoryReportRow,
  MarketplaceCommissionRecord,
  MarketplaceCommissionSellerReportRow,
  MarketplaceCommissionSource,
  MarketplaceCommissionStatus,
  MarketplaceCommissionType,
  MarketplaceConfig,
  MarketplaceContactMethodId,
  MarketplaceCoupon,
  MarketplaceCourierProviderStatus,
  MarketplaceCurrency,
  MarketplaceDeliveryMethod,
  MarketplaceDeliveryPartner,
  MarketplaceDispute,
  MarketplaceFraudAlert,
  MarketplaceFulfillmentGroup,
  MarketplaceGatewayStatus,
  MarketplaceInvoice,
  MarketplaceInvoiceLineItem,
  MarketplaceLedgerEntry,
  MarketplaceLiveSession,
  MarketplaceOrder,
  MarketplaceOrderItem,
  MarketplaceOrderStatus,
  MarketplacePayment,
  MarketplacePaymentMethod,
  MarketplaceProduct,
  MarketplaceProductQuestion,
  MarketplaceProfileVisibility,
  MarketplacePublicBuyerProfile,
  MarketplacePublicIdentity,
  MarketplaceRefundCommissionRule,
  MarketplaceRefundRecord,
  MarketplaceReturnRequest,
  MarketplaceReview,
  MarketplaceSeller,
  MarketplaceSellerApplication,
  MarketplaceSellerApplicationStatus,
  MarketplaceCategoryReturnPolicy,
  MarketplaceSellerPenalty,
  MarketplaceSellerSettlement,
  MarketplaceSellerWithdrawalRequest,
  MarketplaceSettlementScheduleMode,
  MarketplaceShoppingCollection,
  MarketplaceTrackingSource,
  MarketplaceVariantOption,
  MarketplaceVerificationDoc,
  MarketplaceWithdrawalMethod,
} from './src/types/marketplace.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const STORE_FILE = process.env.MARKETPLACE_STORE_FILE?.trim() || getServerDataFilePath('.marketplace-store.json', __dirname);

// Simple async mutex to prevent concurrent stock / ledger races
let storeLockPromise: Promise<void> = Promise.resolve();
async function withMarketplaceLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = storeLockPromise;
  let release!: () => void;
  storeLockPromise = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function safeStr(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function slugify(s: string): string {
  return safeStr(s, 80)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'store';
}

export function computeDiscountMetrics(
  originalPriceBdt: number,
  sellingPriceBdt: number
): { originalPriceBdt: number; sellingPriceBdt: number; discountPercent: number; hasValidDiscount: boolean } {
  const orig = roundMoney(originalPriceBdt);
  const curr = roundMoney(sellingPriceBdt);
  if (!Number.isFinite(orig) || !Number.isFinite(curr) || orig < 0 || curr < 0) {
    throw new Error('Prices cannot be negative or invalid.');
  }
  if (curr === 0) {
    throw new Error('Selling price must be greater than zero.');
  }
  const normalizedOrig = orig > 0 ? orig : curr;
  if (normalizedOrig <= curr) {
    return {
      originalPriceBdt: normalizedOrig,
      sellingPriceBdt: curr,
      discountPercent: 0,
      hasValidDiscount: false,
    };
  }
  const pct = Math.round(((normalizedOrig - curr) / normalizedOrig) * 100);
  return {
    originalPriceBdt: normalizedOrig,
    sellingPriceBdt: curr,
    discountPercent: Math.max(0, Math.min(99, pct)),
    hasValidDiscount: pct > 0,
  };
}

function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed.length <= 2048;
  if (trimmed.startsWith('data:image/')) return trimmed.length <= 800_000;
  return false;
}

const DEFAULT_CATEGORIES: MarketplaceCategory[] = [
  { id: 'mobiles', name: 'Mobiles & Accessories', slug: 'mobiles', iconName: 'Smartphone', subcategories: ['Smartphones', 'Chargers', 'Cases & Covers', 'Power Banks', 'Earbuds'], aiKeywords: ['phone', 'smartphone', 'iphone', 'samsung', 'redmi', 'xiaomi', 'charger', 'powerbank', 'earbuds', 'mobile'], commissionPercent: 8, sortOrder: 1, active: true },
  { id: 'electronics', name: 'Electronics', slug: 'electronics', iconName: 'Laptop', subcategories: ['Laptops', 'Audio', 'Wearables', 'Cameras', 'Gaming Gear'], aiKeywords: ['laptop', 'computer', 'tv', 'speaker', 'headphone', 'smartwatch', 'camera', 'tablet', 'keyboard', 'mouse', 'router'], commissionPercent: 8, sortOrder: 2, active: true },
  { id: 'fashion', name: 'Fashion', slug: 'fashion', iconName: 'Shirt', subcategories: ["Men's Clothing", "Women's Clothing", 'Footwear', 'Bags', 'Watches'], aiKeywords: ['shirt', 't-shirt', 'panjabi', 'saree', 'dress', 'jeans', 'shoe', 'sneaker', 'bag', 'watch', 'jacket', 'hoodie'], commissionPercent: 12, sortOrder: 3, active: true },
  { id: 'home', name: 'Home & Living', slug: 'home', iconName: 'Sofa', subcategories: ['Furniture', 'Decor', 'Lighting', 'Bedding', 'Storage'], aiKeywords: ['sofa', 'chair', 'table', 'bed', 'lamp', 'curtain', 'pillow', 'blanket', 'furniture', 'shelf', 'organizer'], commissionPercent: 10, sortOrder: 4, active: true },
  { id: 'beauty', name: 'Beauty & Personal Care', slug: 'beauty', iconName: 'Sparkles', subcategories: ['Skincare', 'Hair Care', 'Makeup', 'Fragrance', 'Grooming'], aiKeywords: ['shampoo', 'conditioner', 'serum', 'cream', 'lotion', 'perfume', 'lipstick', 'facewash', 'soap', 'trimmer', 'cosmetic'], commissionPercent: 12, sortOrder: 5, active: true },
  { id: 'kitchen', name: 'Kitchen & Dining', slug: 'kitchen', iconName: 'UtensilsCrossed', subcategories: ['Cookware', 'Appliances', 'Tableware', 'Storage Jars', 'Cutlery'], aiKeywords: ['blender', 'rice cooker', 'pan', 'pot', 'kettle', 'plate', 'mug', 'knife', 'flask', 'bottle', 'kitchen', 'oven'], commissionPercent: 10, sortOrder: 6, active: true },
  { id: 'sports', name: 'Sports & Outdoor', slug: 'sports', iconName: 'Dumbbell', subcategories: ['Fitness', 'Cycling', 'Activewear', 'Camping', 'Team Sports'], aiKeywords: ['dumbbell', 'yoga', 'bicycle', 'football', 'cricket', 'bat', 'jersey', 'tent', 'gym', 'fitness', 'running'], commissionPercent: 10, sortOrder: 7, active: true },
  { id: 'grocery', name: 'Grocery', slug: 'grocery', iconName: 'ShoppingBasket', subcategories: ['Food & Staples', 'Beverages', 'Snacks', 'Organic', 'Baby Food'], aiKeywords: ['rice', 'oil', 'tea', 'coffee', 'honey', 'spices', 'flour', 'biscuit', 'snack', 'chocolate', 'milk', 'grocery'], commissionPercent: 6, sortOrder: 8, active: true },
  { id: 'automotive', name: 'Automotive', slug: 'automotive', iconName: 'Car', subcategories: ['Helmets', 'Car Care', 'Bike Accessories', 'Tools', 'Oils & Fluids'], aiKeywords: ['helmet', 'car', 'bike', 'motorcycle', 'engine oil', 'dashcam', 'tire', 'automotive', 'seat cover', 'wiper'], commissionPercent: 8, sortOrder: 9, active: true },
  { id: 'books', name: 'Books & Stationery', slug: 'books', iconName: 'BookOpen', subcategories: ['Books', 'Notebooks', 'Pens & Markers', 'Office Supplies', 'Art Supplies'], aiKeywords: ['book', 'novel', 'notebook', 'diary', 'pen', 'pencil', 'marker', 'paper', 'stationery', 'backpack', 'calculator'], commissionPercent: 10, sortOrder: 10, active: true },
];

const DEFAULT_BANNERS: MarketplaceBanner[] = [
  {
    id: 'bn_hero_main',
    title: 'NEXUS MARKETPLACE PRO',
    subtitle: 'Verified multi-vendor shopping with bKash, Nagad, Rocket, Bank Transfer & Cash on Delivery.',
    ctaLabel: 'Explore Catalog',
    targetType: 'search',
    targetValue: '',
    accentGradient: 'from-[#064E3B] via-[#0B141A] to-[#111B21]',
    sortOrder: 1,
    active: true,
  },
  {
    id: 'bn_vip_seller',
    title: 'Open Your Verified Store',
    subtitle: 'Active VIP subscribers can apply to launch an independent storefront with real analytics & instant chat.',
    ctaLabel: 'Become a Seller',
    targetType: 'campaign',
    targetValue: 'seller_onboarding',
    accentGradient: 'from-[#14532D] via-[#0F172A] to-[#065F46]',
    sortOrder: 2,
    active: true,
  },
];

const DEFAULT_CONFIG: MarketplaceConfig = {
  enabled: true,
  sellerRegistrationEnabled: true,
  sellerRegistrationOpenedEpoch: Date.now(),
  sellerRegistrationOpenedAtMs: Date.now(),
  notifyOnSellerRegistrationClosed: false,
  nexusCourierEnabled: true,
  sellersOwnCourierEnabled: true,
  showDeliveryAgentContactToBuyer: true,
  maintenanceMessage: '',
  defaultCurrency: 'BDT',
  exchangeRateUsdToBdt: Math.max(50, Number(process.env.MARKETPLACE_EXCHANGE_RATE_USD_BDT || 120)),
  commissionEnabled: true,
  globalCommissionType: 'percent',
  globalCommissionPercent: 10,
  globalCommissionFixedBdt: 0,
  settlementScheduleMode: 'hold_hours',
  settlementHoldHours: 24,
  minSellerWithdrawalBdt: 500,
  enabledSellerPayoutMethods: ['bkash', 'nagad', 'rocket', 'bank_transfer'],
  refundCommissionRule: 'reverse_full',
  vipExpiryGraceDays: 7,
  restrictExpiredVipNewProducts: false,
  restrictExpiredVipPayouts: false,
  allowXpAsRealDiscount: false, // Safety default: XP is never real money unless Admin explicitly enables it
  xpPerBdtDiscount: 10,
  rewardPointsPer100Bdt: 5,
  coinsEnabled: true,
  allowCoinCheckout: true,
  coinValueBdt: 0.5,
  coinsPer100Bdt: 10,
  maxCoinCheckoutPercent: 20,
  dailyCheckinBaseCoins: 10,
  affiliateEnabled: true,
  affiliateCommissionPercent: 5,
  affiliateMinWithdrawBdt: 500,
  giftCenterEnabled: true,
  giftWrapFeeBdt: 50,
  liveShoppingEnabled: true,
  aiShoppingEnabled: true,
  codEnabled: true,
  codMinOrderBdt: 100,
  codMaxOrderBdt: 25000,
  codAllowedAreas: ['Dhaka', 'Chattogram', 'Sylhet', 'Rajshahi', 'Khulna', 'Barishal', 'Rangpur', 'Mymensingh'],
  defaultDeliveryFeeBdt: 70,
  freeDeliveryMinOrderBdt: 2500,
  enabledPaymentMethods: ['cod', 'bkash', 'nagad', 'rocket', 'debit_card', 'credit_card', 'internet_banking', 'bank_transfer'],
  bkashMerchantNumber: '',
  nagadMerchantNumber: '',
  rocketMerchantNumber: '',
  bankMerchantDetails: '',
  manualPaymentInstructions: 'Send exact order total in BDT (Real Money) to the official merchant number shown above and submit your Transaction ID (TrxID) for Admin verification.',
  requireProductApproval: false,
  requireVipForSeller: false,
  requireVerifiedEmailForSeller: false,
  allowRejectedSellerResubmit: true,
  cancellationWindowHours: 24,
  returnWindowDays: 7,
  returnsEnabled: true,
  allowSellerSelfPickup: true,
  refundDeliveryFeeRule: 'full_return_only',
  refundTaxEnabled: true,
  deductReturnPickupFee: false,
  returnPickupFeeBdt: 0,
  categoryReturnPolicies: {},
  productReturnOverrides: {},
  taxRatePercent: 0,
  defaultCourierName: 'NEXUS Delivery',
  hideDeliveryContactAfterCompletion: true,
  priceDropInvestigationThresholdPercent: 75,
  categories: DEFAULT_CATEGORIES,
  banners: DEFAULT_BANNERS,
  ads: [],
  homepageSectionOrder: [
    'banners',
    'categories',
    'flash_sale',
    'daily_deals',
    'mega_sale',
    'featured_stores',
    'trending',
    'best_sellers',
    'recommended',
    'new_arrivals',
    'recently_viewed',
    'brands',
  ],
  entryIntroEnabled: true,
  deliveryStoryEnabled: true,
  invoiceBrandingTitle: 'NEXUS MARKETPLACE',
  invoiceBrandingSubtitle: 'Official Parcel Waybill & Tax Invoice',
  invoiceSupportContact: 'support@nexuschatx.app',
  invoiceFooterNote: 'Scan the QR code to verify order authenticity without exposing personal details.',
  invoiceLayout: 'official_a4',
  updatedAtMs: Date.now(),
};

interface PersistedMarketplaceStore {
  config: MarketplaceConfig;
  sellers: Record<string, MarketplaceSeller>;
  sellerApplications: Record<string, MarketplaceSellerApplication>;
  products: Record<string, MarketplaceProduct>;
  buyers: Record<string, MarketplaceBuyerProfile>;
  carts: Record<string, MarketplaceCartItem[]>;
  orders: Record<string, MarketplaceOrder>;
  payments: Record<string, MarketplacePayment>;
  reviews: Record<string, MarketplaceReview>;
  coupons: Record<string, MarketplaceCoupon>;
  campaigns: Record<string, MarketplaceCampaign>;
  disputes: Record<string, MarketplaceDispute>;
  deliveryPartners: Record<string, MarketplaceDeliveryPartner>;
  invoices: Record<string, MarketplaceInvoice>;
  returns: Record<string, MarketplaceReturnRequest>;
  refunds: Record<string, MarketplaceRefundRecord>;
  settlements: Record<string, MarketplaceSellerSettlement>;
  ledger: MarketplaceLedgerEntry[];
  auditLogs: MarketplaceAuditLog[];
  idempotencyIndex: Record<string, string>; // key -> orderId
  coinTransactions: MarketplaceCoinTransaction[];
  affiliates: Record<string, MarketplaceAffiliateAccount>;
  affiliateConversions: Record<string, MarketplaceAffiliateConversion>;
  affiliateWithdrawals: Record<string, MarketplaceAffiliateWithdrawal>;
  sellerWithdrawals: Record<string, MarketplaceSellerWithdrawalRequest>;
  commissionRecords: Record<string, MarketplaceCommissionRecord>;
  liveSessions: Record<string, MarketplaceLiveSession>;
  fraudAlerts: Record<string, MarketplaceFraudAlert>;
  questions?: Record<string, MarketplaceProductQuestion[]>;
  deliveryOtps?: Record<string, MarketplaceOtpRecord>;
  sellerPenalties?: Record<string, MarketplaceSellerPenalty>;
  orderCodeSeqByDate?: Record<string, number>;
}

let cachedStore: PersistedMarketplaceStore | null = null;

function createEmptyStore(): PersistedMarketplaceStore {
  return {
    config: structuredClone(DEFAULT_CONFIG),
    sellers: {},
    sellerApplications: {},
    products: {},
    buyers: {},
    carts: {},
    orders: {},
    payments: {},
    reviews: {},
    coupons: {},
    campaigns: {},
    disputes: {},
    deliveryPartners: {},
    invoices: {},
    returns: {},
    refunds: {},
    settlements: {},
    ledger: [],
    auditLogs: [],
    idempotencyIndex: {},
    coinTransactions: [],
    affiliates: {},
    affiliateConversions: {},
    affiliateWithdrawals: {},
    sellerWithdrawals: {},
    commissionRecords: {},
    liveSessions: {},
    fraudAlerts: {},
    questions: {},
    deliveryOtps: {},
    sellerPenalties: {},
  };
}

function loadStore(): PersistedMarketplaceStore {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedMarketplaceStore>;
      const mergedConfig: MarketplaceConfig = {
        ...structuredClone(DEFAULT_CONFIG),
        ...(parsed.config || {}),
      };
      if ((parsed as any).accountsResetV3 !== true) {
        parsed.sellers = {};
        parsed.sellerApplications = {};
        parsed.products = {};
        parsed.buyers = {};
        parsed.carts = {};
        parsed.orders = {};
        parsed.payments = {};
        parsed.reviews = {};
        parsed.invoices = {};
        parsed.returns = {};
        parsed.refunds = {};
        parsed.settlements = {};
        parsed.commissionRecords = {};
        parsed.ledger = [];
        parsed.auditLogs = [];
        parsed.idempotencyIndex = {};
        parsed.coinTransactions = [];
        parsed.affiliates = {};
        parsed.affiliateConversions = {};
        parsed.affiliateWithdrawals = {};
        parsed.sellerWithdrawals = {};
        parsed.liveSessions = {};
        parsed.fraudAlerts = {};
        parsed.questions = {};
        parsed.deliveryOtps = {};
        parsed.sellerPenalties = {};
        (parsed as any).accountsResetV3 = true;
      }
      mergedConfig.sellerRegistrationEnabled = true;
      mergedConfig.requireVipForSeller = false;
      mergedConfig.requireVerifiedEmailForSeller = false;
      if (mergedConfig.nexusCourierEnabled === undefined) mergedConfig.nexusCourierEnabled = true;
      if (mergedConfig.sellersOwnCourierEnabled === undefined) mergedConfig.sellersOwnCourierEnabled = true;
      if (mergedConfig.showDeliveryAgentContactToBuyer === undefined) mergedConfig.showDeliveryAgentContactToBuyer = true;
      if (mergedConfig.commissionEnabled === undefined) mergedConfig.commissionEnabled = true;
      if (mergedConfig.globalCommissionType !== 'fixed_bdt') mergedConfig.globalCommissionType = 'percent';
      if (mergedConfig.globalCommissionFixedBdt === undefined) mergedConfig.globalCommissionFixedBdt = 0;
      if (!['instant', 'hold_hours', 'manual'].includes(String(mergedConfig.settlementScheduleMode))) {
        mergedConfig.settlementScheduleMode = 'hold_hours';
      }
      if (mergedConfig.settlementHoldHours === undefined) mergedConfig.settlementHoldHours = 24;
      if (mergedConfig.minSellerWithdrawalBdt === undefined) mergedConfig.minSellerWithdrawalBdt = 500;
      if (!Array.isArray(mergedConfig.enabledSellerPayoutMethods) || mergedConfig.enabledSellerPayoutMethods.length === 0) {
        mergedConfig.enabledSellerPayoutMethods = ['bkash', 'nagad', 'rocket', 'bank_transfer'];
      }
      if (!['reverse_full', 'retain_commission', 'proportional'].includes(String(mergedConfig.refundCommissionRule))) {
        mergedConfig.refundCommissionRule = 'reverse_full';
      }
      // Strictly ensure NEXUS Bank Card is never enabled in Marketplace
      mergedConfig.enabledPaymentMethods = (mergedConfig.enabledPaymentMethods || [])
        .filter((m) => (m as string) !== 'nexus_bank_card') as MarketplacePaymentMethod[];
      if (mergedConfig.enabledPaymentMethods.length === 0) {
        mergedConfig.enabledPaymentMethods = ['bkash', 'nagad', 'rocket', 'cod'];
      }
      cachedStore = {
        ...createEmptyStore(),
        ...parsed,
        sellerApplications: parsed.sellerApplications || {},
        invoices: parsed.invoices || {},
        returns: parsed.returns || {},
        refunds: parsed.refunds || {},
        settlements: parsed.settlements || {},
        coinTransactions: Array.isArray(parsed.coinTransactions) ? parsed.coinTransactions : [],
        affiliates: parsed.affiliates || {},
        affiliateConversions: parsed.affiliateConversions || {},
        affiliateWithdrawals: parsed.affiliateWithdrawals || {},
        sellerWithdrawals: parsed.sellerWithdrawals || {},
        commissionRecords: parsed.commissionRecords || {},
        liveSessions: parsed.liveSessions || {},
        fraudAlerts: parsed.fraudAlerts || {},
        questions: parsed.questions || {},
        deliveryOtps: parsed.deliveryOtps || {},
        sellerPenalties: parsed.sellerPenalties || {},
        config: mergedConfig,
      };
      ensureMarketplaceStoreIntegrity(cachedStore);
      if (!mergedConfig.requireProductApproval) {
        let promoted = false;
        for (const p of Object.values(cachedStore.products)) {
          if (p && p.status === 'pending_approval') {
            p.status = p.stockQty > 0 ? 'active' : 'out_of_stock';
            promoted = true;
          }
        }
        if (promoted) {
          saveStore(cachedStore);
        }
      }
      if ((parsed as any).accountsResetV3 === true) {
        saveStore(cachedStore);
      }
      return cachedStore;
    }
  } catch (err) {
    console.warn('[Marketplace] Failed reading store, starting fresh:', err instanceof Error ? err.message : String(err));
  }
  cachedStore = createEmptyStore();
  return cachedStore;
}

function saveStore(store: PersistedMarketplaceStore): void {
  cachedStore = store;
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(store), 'utf8');
  } catch (err) {
    console.warn('[Marketplace] Failed persisting store:', err instanceof Error ? err.message : String(err));
  }
}

function pushAudit(
  store: PersistedMarketplaceStore,
  entry: Omit<MarketplaceAuditLog, 'id' | 'createdAtMs'>
): void {
  store.auditLogs.unshift({
    id: genId('maudit'),
    createdAtMs: Date.now(),
    ...entry,
  });
  if (store.auditLogs.length > 1000) store.auditLogs.length = 1000;
}

function pushLedger(
  store: PersistedMarketplaceStore,
  entry: Omit<MarketplaceLedgerEntry, 'id' | 'createdAtMs'>
): void {
  store.ledger.unshift({
    id: genId('mled'),
    createdAtMs: Date.now(),
    ...entry,
  });
  if (store.ledger.length > 5000) store.ledger.length = 5000;
}

function getOrCreateBuyer(store: PersistedMarketplaceStore, uid: string): MarketplaceBuyerProfile {
  if (!store.buyers[uid]) {
    store.buyers[uid] = {
      uid,
      publicBio: '',
      shoppingInterests: [],
      followerUids: [],
      collections: [],
      visibility: { ...DEFAULT_VISIBILITY },
      addresses: [],
      wishlistProductIds: [],
      followedSellerIds: [],
      recentlyViewedProductIds: [],
      rewardPoints: 0,
      totalSpentBdt: 0,
      ordersCount: 0,
      updatedAtMs: Date.now(),
    };
  }
  return store.buyers[uid];
}

const DEFAULT_VISIBILITY: MarketplaceProfileVisibility = {
  showBuyerBadge: true,
  showSellerBadge: true,
  showStoreOnPublicProfile: true,
  showProductsOnPublicProfile: true,
  showPublicReviews: true,
  showStoreFollowers: true,
  showShoppingCollections: true,
};

function normalizeVisibility(raw?: Partial<MarketplaceProfileVisibility> | null): MarketplaceProfileVisibility {
  return {
    showBuyerBadge: raw?.showBuyerBadge !== false,
    showSellerBadge: raw?.showSellerBadge !== false,
    showStoreOnPublicProfile: raw?.showStoreOnPublicProfile !== false,
    showProductsOnPublicProfile: raw?.showProductsOnPublicProfile !== false,
    showPublicReviews: raw?.showPublicReviews !== false,
    showStoreFollowers: raw?.showStoreFollowers !== false,
    showShoppingCollections: raw?.showShoppingCollections !== false,
  };
}

function isSellerCurrentlyVerified(seller?: MarketplaceSeller | null): boolean {
  if (!seller) return false;
  return Boolean(
    seller.verifiedBadge &&
      (seller.status === 'approved' || seller.status === 'vip_grace')
  );
}

function findLatestApplicationByUid(
  store: PersistedMarketplaceStore,
  uid: string
): MarketplaceSellerApplication | null {
  const apps = Object.values(store.sellerApplications || {})
    .filter((a) => a.applicantUid === uid)
    .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
  return apps[0] || null;
}

function computeUserRoles(
  store: PersistedMarketplaceStore,
  uid: string,
  isAdmin = false
): MarketplaceAccountRole[] {
  const roles = new Set<MarketplaceAccountRole>(['BUYER']);
  const seller = findSellerByOwnerUid(store, uid);
  const latestApp = findLatestApplicationByUid(store, uid);
  if (isAdmin) roles.add('ADMIN');
  if (seller) {
    if (seller.status === 'approved' || seller.status === 'vip_grace') {
      roles.add('VERIFIED_SELLER');
    } else if (seller.status === 'suspended' || seller.status === 'banned' || seller.status === 'deactivated') {
      roles.add('SELLER_SUSPENDED');
    } else if (seller.status === 'rejected') {
      roles.add('SELLER_REJECTED');
    } else if (seller.status === 'pending' || seller.status === 'info_requested') {
      roles.add('SELLER_PENDING');
    }
  } else if (latestApp) {
    if (latestApp.status === 'PENDING' || latestApp.status === 'INFO_REQUESTED') {
      roles.add('SELLER_PENDING');
    } else if (latestApp.status === 'REJECTED') {
      roles.add('SELLER_REJECTED');
    } else if (latestApp.status === 'SUSPENDED') {
      roles.add('SELLER_SUSPENDED');
    } else if (latestApp.status === 'APPROVED' || latestApp.status === 'REACTIVATED') {
      roles.add('VERIFIED_SELLER');
    }
  }
  return Array.from(roles);
}

function escapeMailHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sendMarketplaceEmailSafe(params: {
  to: string;
  subject: string;
  heading: string;
  bodyLines: string[];
  badge?: string;
}): void {
  const recipient = safeStr(params.to, 180);
  if (!recipient || !recipient.includes('@')) return;
  const mailStatus = getAuthMailStatus();
  if (!mailStatus.emailTransportConfigured) return;

  const text = [
    'NEXUS MARKETPLACE PRO',
    '',
    params.heading,
    '',
    ...params.bodyLines,
    '',
    '— NEXUS CHAT PRO Marketplace Team',
  ].join('\n');

  const safeBadge = escapeMailHtml(params.badge || 'MARKETPLACE UPDATE');
  const safeHeading = escapeMailHtml(params.heading);
  const safeParagraphs = params.bodyLines
    .map((line) => `<p style="margin:0 0 10px;font-size:13px;line-height:1.55;color:#d1d7db;">${escapeMailHtml(line)}</p>`)
    .join('');

  const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#090f15;font-family:Arial,Helvetica,sans-serif;color:#e9edef;"><div style="max-width:540px;margin:0 auto;background:#111b21;border:1px solid #24323b;border-radius:18px;overflow:hidden;"><div style="padding:20px 24px;background:linear-gradient(135deg,#062e22 0%,#111b21 100%);border-bottom:1px solid #202c33;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(37,211,102,0.16);color:#25d366;font-size:10px;font-weight:700;letter-spacing:0.06em;">${safeBadge}</span><h1 style="margin:12px 0 0;font-size:19px;color:#ffffff;">${safeHeading}</h1></div><div style="padding:22px 24px;">${safeParagraphs}<hr style="border:none;border-top:1px solid #202c33;margin:18px 0;"/><p style="margin:0;font-size:11px;color:#8696a0;">Automated notification from NEXUS CHAT PRO · Marketplace Pro</p></div></div></body></html>`;

  void sendTransactionalSystemEmail({
    to: recipient,
    senderName: 'NEXUS MARKETPLACE PRO',
    subject: params.subject,
    text,
    html,
  }).catch(() => {});
}

const MARKETPLACE_ADMIN_EMAIL = (process.env.PRIMARY_ADMIN_EMAIL || 'ankoncosta65@gmail.com').trim();

function isProductPubliclyVisible(
  store: PersistedMarketplaceStore,
  p: MarketplaceProduct | undefined | null
): p is MarketplaceProduct {
  if (!p) return false;
  if (p.status === 'active' || p.status === 'out_of_stock') return true;
  if (p.status === 'pending_approval' && !store.config.requireProductApproval) return true;
  return false;
}

function buildPublicIdentity(store: PersistedMarketplaceStore, uid: string): MarketplacePublicIdentity {
  const buyer = store.buyers[uid];
  const seller = findSellerByOwnerUid(store, uid);
  const vis = normalizeVisibility(buyer?.visibility);
  const isVerifiedSeller = isSellerCurrentlyVerified(seller);
  const buyerReviewsCount = Object.values(store.reviews).filter(
    (r) => r.buyerUid === uid && r.status === 'published'
  ).length;
  const publicCollectionsCount = (buyer?.collections || []).filter((c) => c.isPublic).length;
  const activeProductsCount = seller
    ? Object.values(store.products).filter(
        (p) => p.sellerId === seller.sellerId && isProductPubliclyVisible(store, p)
      ).length
    : 0;

  return {
    uid,
    isBuyer: true,
    isVerifiedSeller,
    sellerStatus: seller ? seller.status : 'none',
    sellerId: seller ? seller.sellerId : null,
    storeName: seller ? seller.storeName : null,
    storeLogoUrl: seller?.logoUrl || null,
    storeRatingAvg: seller ? seller.ratingAvg : 0,
    storeFollowersCount: seller && vis.showStoreFollowers ? seller.followersCount : 0,
    storeProductsCount: seller ? activeProductsCount : 0,
    isOfficialStore: Boolean(isVerifiedSeller && seller?.isOfficialStore),
    showBuyerBadge: vis.showBuyerBadge,
    showSellerBadge: vis.showSellerBadge,
    showStoreOnPublicProfile: vis.showStoreOnPublicProfile,
    showProductsOnPublicProfile: vis.showProductsOnPublicProfile,
    showPublicReviews: vis.showPublicReviews,
    showStoreFollowers: vis.showStoreFollowers,
    showShoppingCollections: vis.showShoppingCollections,
    buyerReviewsCount,
    publicCollectionsCount,
    roles: computeUserRoles(store, uid, false),
    updatedAtMs: Math.max(buyer?.updatedAtMs || 0, seller?.updatedAtMs || 0, Date.now()),
  };
}

async function resolveOptionalViewer(req: express.Request): Promise<{ uid: string; email: string; isAdmin: boolean } | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  try {
    const decoded = await verifyFirebaseBearerToken(authHeader);
    const idToken = authHeader.slice(7).trim();
    const email = decoded.email || '';
    const adminOk = await isAuthorizedAdmin(decoded.uid, email, idToken).catch(() => false);
    return { uid: decoded.uid, email, isAdmin: adminOk };
  } catch {
    return null;
  }
}

function computeGatewayStatuses(config: MarketplaceConfig): MarketplaceGatewayStatus[] {
  const hasBkashApi = Boolean(
    process.env.BKASH_APP_KEY &&
      process.env.BKASH_APP_SECRET &&
      process.env.BKASH_USERNAME &&
      process.env.BKASH_PASSWORD
  );
  const hasNagadApi = Boolean(
    process.env.NAGAD_MERCHANT_ID &&
      process.env.NAGAD_MERCHANT_PRIVATE_KEY &&
      process.env.NAGAD_PG_PUBLIC_KEY
  );
  const hasRocketApi = Boolean(process.env.ROCKET_MERCHANT_ID && process.env.ROCKET_API_SECRET);
  const hasSslCommerz = Boolean(process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASSWD);
  const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY);
  const hasPaypal = Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
  const enabled = new Set(config.enabledPaymentMethods);

  return [
    {
      id: 'bkash',
      label: 'bKash',
      region: 'BD',
      mode: hasBkashApi ? 'api_live' : 'manual_trx_review',
      configured: hasBkashApi || Boolean(config.bkashMerchantNumber),
      enabledByAdmin: enabled.has('bkash'),
      requiredEnvVars: hasBkashApi ? [] : ['BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD'],
      note: hasBkashApi
        ? 'Live bKash merchant API credentials active.'
        : config.bkashMerchantNumber
          ? 'Real BDT payment: send money & submit TrxID for Admin verification.'
          : 'Configure bKash merchant number in Admin or API env vars to activate.',
    },
    {
      id: 'nagad',
      label: 'Nagad',
      region: 'BD',
      mode: hasNagadApi ? 'api_live' : 'manual_trx_review',
      configured: hasNagadApi || Boolean(config.nagadMerchantNumber),
      enabledByAdmin: enabled.has('nagad'),
      requiredEnvVars: hasNagadApi ? [] : ['NAGAD_MERCHANT_ID', 'NAGAD_MERCHANT_PRIVATE_KEY', 'NAGAD_PG_PUBLIC_KEY'],
      note: hasNagadApi
        ? 'Live Nagad merchant API credentials active.'
        : config.nagadMerchantNumber
          ? 'Real BDT payment: send money & submit TrxID for Admin verification.'
          : 'Configure Nagad merchant number in Admin or API env vars to activate.',
    },
    {
      id: 'rocket',
      label: 'Rocket (DBBL)',
      region: 'BD',
      mode: hasRocketApi ? 'api_live' : 'manual_trx_review',
      configured: hasRocketApi || Boolean(config.rocketMerchantNumber),
      enabledByAdmin: enabled.has('rocket'),
      requiredEnvVars: hasRocketApi ? [] : ['ROCKET_MERCHANT_ID', 'ROCKET_API_SECRET'],
      note: hasRocketApi
        ? 'Live Rocket merchant API active.'
        : config.rocketMerchantNumber
          ? 'Real BDT payment: send money & submit Rocket TrxID for Admin review.'
          : 'Configure Rocket merchant number in Admin or Rocket API env vars.',
    },
    {
      id: 'sslcommerz',
      label: 'SSLCommerz (Cards / MFS / Banking)',
      region: 'BD',
      mode: hasSslCommerz ? 'api_live' : 'api_ready_missing_creds',
      configured: hasSslCommerz,
      enabledByAdmin: enabled.has('sslcommerz'),
      requiredEnvVars: ['SSLCOMMERZ_STORE_ID', 'SSLCOMMERZ_STORE_PASSWD'],
      note: hasSslCommerz
        ? 'SSLCommerz Bangladesh live merchant gateway active.'
        : 'Requires SSLCOMMERZ_STORE_ID & SSLCOMMERZ_STORE_PASSWD on server.',
    },
    {
      id: 'debit_credit_card',
      label: 'Debit / Credit Card',
      region: 'BD',
      mode: hasStripe || hasSslCommerz ? 'api_live' : 'api_ready_missing_creds',
      configured: hasStripe || hasSslCommerz,
      enabledByAdmin: enabled.has('debit_credit_card'),
      requiredEnvVars: ['STRIPE_SECRET_KEY', 'SSLCOMMERZ_STORE_ID'],
      note: hasStripe || hasSslCommerz
        ? 'Card checkout configured via real payment gateway.'
        : 'Requires Stripe or SSLCommerz gateway credentials on server.',
    },
    {
      id: 'debit_card',
      label: 'Debit Card (Visa / Mastercard)',
      region: 'BD',
      mode: hasStripe || hasSslCommerz ? 'api_live' : 'api_ready_missing_creds',
      configured: hasStripe || hasSslCommerz,
      enabledByAdmin: enabled.has('debit_card'),
      requiredEnvVars: ['SSLCOMMERZ_STORE_ID', 'STRIPE_SECRET_KEY'],
      note: hasStripe || hasSslCommerz
        ? 'Real-time Debit Card processing enabled via secure gateway adapter.'
        : 'Requires SSLCommerz or Stripe server credentials.',
    },
    {
      id: 'credit_card',
      label: 'Credit Card (Visa / Mastercard)',
      region: 'BD',
      mode: hasStripe || hasSslCommerz ? 'api_live' : 'api_ready_missing_creds',
      configured: hasStripe || hasSslCommerz,
      enabledByAdmin: enabled.has('credit_card'),
      requiredEnvVars: ['SSLCOMMERZ_STORE_ID', 'STRIPE_SECRET_KEY'],
      note: hasStripe || hasSslCommerz
        ? 'Real-time Credit Card processing enabled via secure gateway adapter.'
        : 'Requires SSLCommerz or Stripe server credentials.',
    },
    {
      id: 'internet_banking',
      label: 'Internet Banking (All Banks)',
      region: 'BD',
      mode: hasSslCommerz ? 'api_live' : config.bankMerchantDetails ? 'manual_trx_review' : 'api_ready_missing_creds',
      configured: hasSslCommerz || Boolean(config.bankMerchantDetails),
      enabledByAdmin: enabled.has('internet_banking'),
      requiredEnvVars: hasSslCommerz ? [] : ['SSLCOMMERZ_STORE_ID', 'SSLCOMMERZ_STORE_PASSWD'],
      note: hasSslCommerz
        ? 'Direct Internet Banking enabled via SSLCommerz gateway.'
        : config.bankMerchantDetails
          ? 'Transfer via your bank app & submit reference ID for Admin verification.'
          : 'Configure SSLCommerz API keys or Bank Account details in Admin.',
    },
    {
      id: 'bank_transfer',
      label: 'Bank Transfer (BDT)',
      region: 'BD',
      mode: 'manual_trx_review',
      configured: Boolean(config.bankMerchantDetails),
      enabledByAdmin: enabled.has('bank_transfer'),
      requiredEnvVars: [],
      note: config.bankMerchantDetails
        ? 'Transfer real BDT to official bank account & upload Trx reference for verification.'
        : 'Set Bank Account details in Admin Payment Settings.',
    },
    {
      id: 'cod',
      label: 'Cash on Delivery (COD)',
      region: 'BD',
      mode: 'cod',
      configured: true,
      enabledByAdmin: config.codEnabled && enabled.has('cod'),
      requiredEnvVars: [],
      note: `Pay cash in Taka on delivery (${config.codMinOrderBdt}–${config.codMaxOrderBdt} BDT across ${config.codAllowedAreas.length} areas).`,
    },
    {
      id: 'visa',
      label: 'Visa Card',
      region: 'GLOBAL',
      mode: hasStripe ? 'api_live' : 'api_ready_missing_creds',
      configured: hasStripe,
      enabledByAdmin: enabled.has('visa'),
      requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET'],
      note: hasStripe
        ? 'Card gateway server credentials configured.'
        : 'Requires Stripe merchant credentials on server. Payments are blocked until configured.',
    },
    {
      id: 'mastercard',
      label: 'Mastercard',
      region: 'GLOBAL',
      mode: hasStripe ? 'api_live' : 'api_ready_missing_creds',
      configured: hasStripe,
      enabledByAdmin: enabled.has('mastercard'),
      requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET'],
      note: hasStripe
        ? 'Card gateway server credentials configured.'
        : 'Requires Stripe merchant credentials on server. Payments are blocked until configured.',
    },
    {
      id: 'amex',
      label: 'American Express',
      region: 'GLOBAL',
      mode: hasStripe ? 'api_live' : 'api_ready_missing_creds',
      configured: hasStripe,
      enabledByAdmin: enabled.has('amex'),
      requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET'],
      note: hasStripe
        ? 'Card gateway server credentials configured.'
        : 'Requires Stripe merchant credentials and Amex merchant eligibility.',
    },
    {
      id: 'paypal',
      label: 'PayPal',
      region: 'GLOBAL',
      mode: hasPaypal ? 'api_live' : 'api_ready_missing_creds',
      configured: hasPaypal,
      enabledByAdmin: enabled.has('paypal'),
      requiredEnvVars: ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_WEBHOOK_ID'],
      note: hasPaypal
        ? 'PayPal server credentials configured.'
        : 'Requires PayPal merchant credentials on server. Payments are blocked until configured.',
    },
  ];
}

interface ResolvedCommissionRule {
  type: MarketplaceCommissionType;
  rateValue: number;
  source: MarketplaceCommissionSource;
}

function resolveCommissionRule(
  store: PersistedMarketplaceStore,
  seller: MarketplaceSeller | undefined,
  product: MarketplaceProduct,
  activeCampaigns: MarketplaceCampaign[]
): ResolvedCommissionRule {
  if (store.config.commissionEnabled === false) {
    return { type: 'percent', rateValue: 0, source: 'disabled' };
  }
  // Precedence: Product > Campaign > Seller > Category > Global
  if (
    product.customCommissionType === 'fixed_bdt' &&
    typeof product.customCommissionFixedBdt === 'number' &&
    product.customCommissionFixedBdt >= 0
  ) {
    return { type: 'fixed_bdt', rateValue: roundMoney(product.customCommissionFixedBdt), source: 'product' };
  }
  if (typeof product.customCommissionPercent === 'number' && product.customCommissionPercent >= 0) {
    return { type: 'percent', rateValue: roundMoney(product.customCommissionPercent), source: 'product' };
  }

  const matchingCampaign = activeCampaigns.find(
    (c) =>
      typeof c.commissionOverridePercent === 'number' &&
      c.commissionOverridePercent >= 0 &&
      c.productIds.includes(product.id)
  );
  if (matchingCampaign && typeof matchingCampaign.commissionOverridePercent === 'number') {
    return { type: 'percent', rateValue: roundMoney(matchingCampaign.commissionOverridePercent), source: 'campaign' };
  }

  if (
    seller &&
    seller.customCommissionType === 'fixed_bdt' &&
    typeof seller.customCommissionFixedBdt === 'number' &&
    seller.customCommissionFixedBdt >= 0
  ) {
    return { type: 'fixed_bdt', rateValue: roundMoney(seller.customCommissionFixedBdt), source: 'seller' };
  }
  if (seller && typeof seller.customCommissionPercent === 'number' && seller.customCommissionPercent >= 0) {
    return { type: 'percent', rateValue: roundMoney(seller.customCommissionPercent), source: 'seller' };
  }

  const cat = store.config.categories.find((c) => c.id === product.categoryId);
  if (
    cat &&
    cat.commissionType === 'fixed_bdt' &&
    typeof cat.commissionFixedBdt === 'number' &&
    cat.commissionFixedBdt >= 0
  ) {
    return { type: 'fixed_bdt', rateValue: roundMoney(cat.commissionFixedBdt), source: 'category' };
  }
  if (cat && typeof cat.commissionPercent === 'number' && cat.commissionPercent >= 0) {
    return { type: 'percent', rateValue: roundMoney(cat.commissionPercent), source: 'category' };
  }

  if (
    store.config.globalCommissionType === 'fixed_bdt' &&
    typeof store.config.globalCommissionFixedBdt === 'number' &&
    store.config.globalCommissionFixedBdt >= 0
  ) {
    return { type: 'fixed_bdt', rateValue: roundMoney(store.config.globalCommissionFixedBdt), source: 'global' };
  }
  return { type: 'percent', rateValue: roundMoney(Number(store.config.globalCommissionPercent ?? 10)), source: 'global' };
}

function computeLineCommission(
  lineSub: number,
  qty: number,
  rule: ResolvedCommissionRule
): { commissionPercent: number; commissionAmountBdt: number } {
  if (rule.source === 'disabled' || lineSub <= 0) {
    return { commissionPercent: 0, commissionAmountBdt: 0 };
  }
  if (rule.type === 'fixed_bdt') {
    const commAmt = Math.min(lineSub, roundMoney(Math.max(0, rule.rateValue) * Math.max(1, qty)));
    const effPct = lineSub > 0 ? roundMoney((commAmt / lineSub) * 100) : 0;
    return { commissionPercent: effPct, commissionAmountBdt: commAmt };
  }
  const pct = Math.max(0, Math.min(60, rule.rateValue));
  const commAmt = Math.min(lineSub, roundMoney((lineSub * pct) / 100));
  return { commissionPercent: pct, commissionAmountBdt: commAmt };
}

function formatRuleLabel(type: MarketplaceCommissionType, rateValue: number, enabled = true): string {
  if (!enabled) return 'Paused (0%)';
  return type === 'fixed_bdt' ? `৳${roundMoney(rateValue)} / unit` : `${roundMoney(rateValue)}%`;
}

function findSellerByOwnerUid(store: PersistedMarketplaceStore, uid: string): MarketplaceSeller | undefined {
  return Object.values(store.sellers).find((s) => s.ownerUid === uid);
}

function isSellerActiveForNewProducts(
  store: PersistedMarketplaceStore,
  seller: MarketplaceSeller,
  nowMs: number
): { allowed: boolean; reason?: string } {
  if (seller.status === 'banned' || seller.status === 'rejected' || seller.status === 'pending' || seller.status === 'deactivated') {
    return { allowed: false, reason: `Store status is "${seller.status}".` };
  }
  if (seller.status === 'suspended') {
    return { allowed: false, reason: seller.statusReason || 'Your store is currently suspended by Admin.' };
  }
  if (seller.status === 'vip_grace' && store.config.restrictExpiredVipNewProducts) {
    if (!seller.vipGraceUntilMs || seller.vipGraceUntilMs < nowMs) {
      return { allowed: false, reason: 'VIP subscription expired. Renew VIP to publish or edit products.' };
    }
  }
  if (!seller.vipActiveCached && store.config.restrictExpiredVipNewProducts) {
    if (seller.vipGraceUntilMs && seller.vipGraceUntilMs >= nowMs) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Active VIP subscription required for new product listings.' };
  }
  return { allowed: true };
}

function validateAndComputeCouponDiscount(
  store: PersistedMarketplaceStore,
  codeRaw: string,
  uid: string,
  itemsBySeller: Map<string, number>,
  totalSubtotal: number,
  itemsByCategory?: Map<string, number>,
  deliveryFeeTotalBdt = 0
): { coupon: MarketplaceCoupon; discountBdt: number; eligibleBaseBdt: number; appliesToDelivery: boolean } {
  const code = safeStr(codeRaw, 40).toUpperCase();
  const coupon = Object.values(store.coupons).find((c) => c.code.toUpperCase() === code);
  if (!coupon || !coupon.active) {
    throw new Error('Invalid or inactive voucher code.');
  }
  const now = Date.now();
  if (now < coupon.startsAtMs) throw new Error('This voucher campaign has not started yet.');
  if (now > coupon.endsAtMs) throw new Error('This voucher has expired.');
  if (coupon.usageLimitTotal > 0 && coupon.usedCount >= coupon.usageLimitTotal) {
    throw new Error('This voucher has reached its maximum usage limit.');
  }
  const userUsed = (coupon.usedByMap && coupon.usedByMap[uid]) || 0;
  if (coupon.usageLimitPerUser > 0 && userUsed >= coupon.usageLimitPerUser) {
    throw new Error('You have already used this voucher the maximum number of times.');
  }

  let eligibleBase = 0;
  let appliesToDelivery = false;

  if (coupon.scope === 'seller') {
    eligibleBase = coupon.sellerId ? itemsBySeller.get(coupon.sellerId) || 0 : 0;
    if (eligibleBase <= 0) {
      throw new Error('This store voucher does not apply to any items in your cart.');
    }
  } else if (coupon.scope === 'category') {
    const allowedCats = Array.isArray(coupon.categoryIds) ? coupon.categoryIds : [];
    if (itemsByCategory && allowedCats.length > 0) {
      for (const cid of allowedCats) {
        eligibleBase = roundMoney(eligibleBase + (itemsByCategory.get(cid) || 0));
      }
    }
    if (eligibleBase <= 0) {
      throw new Error('This category voucher does not match any products in your cart.');
    }
  } else if (coupon.scope === 'free_delivery') {
    appliesToDelivery = true;
    if (totalSubtotal < coupon.minOrderAmountBdt) {
      throw new Error(`Minimum purchase of ৳${coupon.minOrderAmountBdt} required for free delivery voucher ${coupon.code}.`);
    }
    if (deliveryFeeTotalBdt <= 0) {
      throw new Error('Your order already qualifies for free delivery.');
    }
    eligibleBase = roundMoney(deliveryFeeTotalBdt);
  } else {
    eligibleBase = totalSubtotal;
    if (eligibleBase <= 0) {
      throw new Error('Voucher does not apply to any items in your cart.');
    }
  }

  if (coupon.scope !== 'free_delivery' && eligibleBase < coupon.minOrderAmountBdt) {
    throw new Error(`Minimum purchase of ৳${coupon.minOrderAmountBdt} required for voucher ${coupon.code}.`);
  }

  let discount =
    coupon.discountType === 'percent'
      ? (eligibleBase * Math.min(100, Math.max(1, coupon.discountValue))) / 100
      : Math.max(0, coupon.discountValue);
  if (typeof coupon.maxDiscountBdt === 'number' && coupon.maxDiscountBdt > 0) {
    discount = Math.min(discount, coupon.maxDiscountBdt);
  }
  discount = Math.min(roundMoney(discount), roundMoney(eligibleBase));
  return { coupon, discountBdt: discount, eligibleBaseBdt: eligibleBase, appliesToDelivery };
}

const TERMINAL_TRACKING_STATUSES: MarketplaceOrderStatus[] = [
  'delivered',
  'cancelled',
  'returned',
  'refunded',
  'failed_delivery',
];

const ALLOWED_ORDER_TRANSITIONS: Record<MarketplaceOrderStatus, MarketplaceOrderStatus[]> = {
  pending_payment: ['payment_verification', 'pending', 'confirmed', 'cancelled'],
  payment_verification: ['pending', 'confirmed', 'cancelled'],
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['processing', 'packaging', 'ready_to_ship', 'pickup_scheduled', 'shipped', 'cancelled'],
  processing: ['packaging', 'ready_to_ship', 'pickup_scheduled', 'shipped', 'cancelled'],
  packaging: ['ready_to_ship', 'pickup_scheduled', 'shipped', 'cancelled'],
  ready_to_ship: ['pickup_scheduled', 'picked_up', 'shipped', 'out_for_delivery', 'cancelled'],
  pickup_scheduled: ['picked_up', 'in_transit', 'shipped', 'out_for_delivery', 'cancelled'],
  picked_up: ['in_transit', 'arrived_sorting_center', 'shipped', 'out_for_delivery', 'failed_delivery', 'customer_unavailable', 'rescheduled'],
  in_transit: ['arrived_sorting_center', 'departed_sorting_center', 'arrived_destination_hub', 'arrived_at_local_hub', 'out_for_delivery', 'failed_delivery', 'customer_unavailable', 'rescheduled'],
  arrived_sorting_center: ['departed_sorting_center', 'arrived_destination_hub', 'arrived_at_local_hub', 'in_transit', 'out_for_delivery'],
  departed_sorting_center: ['arrived_destination_hub', 'arrived_at_local_hub', 'in_transit', 'out_for_delivery'],
  arrived_destination_hub: ['arrived_at_local_hub', 'out_for_delivery', 'rescheduled', 'customer_unavailable', 'failed_delivery'],
  arrived_at_local_hub: ['out_for_delivery', 'address_issue', 'rescheduled', 'customer_unavailable'],
  shipped: ['in_transit', 'arrived_sorting_center', 'departed_sorting_center', 'arrived_destination_hub', 'arrived_at_local_hub', 'out_for_delivery', 'delivered', 'failed_delivery', 'customer_unavailable', 'rescheduled', 'return_requested'],
  out_for_delivery: ['delivered', 'payment_collected', 'address_issue', 'failed_delivery', 'customer_unavailable', 'rescheduled', 'return_requested'],
  payment_collected: ['settlement_completed', 'delivered'],
  settlement_completed: ['delivered'],
  address_issue: ['out_for_delivery', 'rescheduled', 'customer_unavailable', 'cancelled'],
  customer_unavailable: ['rescheduled', 'out_for_delivery', 'address_issue', 'failed_delivery', 'return_in_transit', 'returned', 'returned_to_seller'],
  rescheduled: ['out_for_delivery', 'arrived_destination_hub', 'failed_delivery', 'customer_unavailable'],
  delivered: ['return_requested', 'disputed', 'refund_pending', 'refunded'],
  cancelled: ['refund_pending', 'refunded'],
  return_requested: ['return_approved', 'delivered', 'disputed', 'cancelled'],
  return_approved: ['return_in_transit', 'returned', 'returned_to_seller', 'refund_pending', 'refunded'],
  return_in_transit: ['returned', 'returned_to_seller', 'refund_pending', 'refunded'],
  returned: ['returned_to_seller', 'refund_pending', 'refunded'],
  returned_to_seller: ['refund_pending', 'refunded'],
  return_to_seller: ['refund_pending', 'refunded'],
  refund_pending: ['refunded'],
  refunded: [],
  disputed: ['return_approved', 'refund_pending', 'refunded', 'delivered'],
  failed_delivery: ['rescheduled', 'ready_to_ship', 'pickup_scheduled', 'shipped', 'out_for_delivery', 'return_in_transit', 'returned', 'returned_to_seller', 'cancelled', 'refund_pending'],
};

function isValidOrderTransition(
  current: MarketplaceOrderStatus,
  next: MarketplaceOrderStatus,
  actorRole: 'seller' | 'delivery' | 'admin' | 'buyer'
): boolean {
  if (current === next) return true;
  if (actorRole === 'admin') return true;
  const allowed = ALLOWED_ORDER_TRANSITIONS[current] || [];
  return allowed.includes(next);
}

function isSafeHttpUrl(url: string): boolean {
  const t = url.trim();
  if (!t) return false;
  return (t.startsWith('https://') || t.startsWith('http://')) && t.length <= 2048;
}

function isValidCoordinate(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function computeCourierStatuses(): MarketplaceCourierProviderStatus[] {
  return getMarketplaceCourierProviderStatuses();
}

function appendGroupLifecycleEvent(
  grp: MarketplaceFulfillmentGroup,
  params: {
    status: MarketplaceOrderStatus;
    note: string;
    actorRole: 'buyer' | 'seller' | 'delivery' | 'admin' | 'system';
    actorUid: string;
    locationName?: string;
    lat?: number;
    lng?: number;
    accuracyMeters?: number;
    source?: MarketplaceTrackingSource;
    courierName?: string;
    atMs?: number;
  }
): void {
  const now = params.atMs || Date.now();
  const prevStatus = grp.status;
  grp.status = params.status;
  grp.statusHistory = grp.statusHistory || [];
  grp.statusHistory.push({
    fromStatus: prevStatus,
    toStatus: params.status,
    note: params.note,
    actorRole: params.actorRole,
    actorUid: params.actorUid,
    atMs: now,
  });
  grp.trackingEvents.push({
    status: params.status,
    note: params.note,
    actorRole: params.actorRole,
    actorUid: params.actorUid,
    location: params.locationName,
    locationName: params.locationName,
    lat: params.lat,
    lng: params.lng,
    accuracyMeters: params.accuracyMeters,
    source: params.source || (params.lat !== undefined ? 'gps' : 'manual_scan'),
    courierName: params.courierName || grp.courierName,
    timestampMs: now,
  });
  if (params.locationName) grp.latestLocationName = params.locationName;
  if (params.lat !== undefined && params.lng !== undefined) {
    grp.latestLat = params.lat;
    grp.latestLng = params.lng;
    grp.latestAccuracyMeters = params.accuracyMeters;
    grp.latestLocationAtMs = now;
    grp.latestLocationSource = params.source || 'gps';
  }
  if (params.status === 'delivered') {
    grp.deliveredAtMs = grp.deliveredAtMs || now;
  }
  if (params.status === 'cancelled') {
    grp.cancelledAtMs = grp.cancelledAtMs || now;
  }
  if (TERMINAL_TRACKING_STATUSES.includes(params.status)) {
    grp.liveLocationSharingActive = false;
  }
  grp.updatedAtMs = now;
}

function formatDateStampUtc(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function generateNextOrderCode(store: PersistedMarketplaceStore, atMs = Date.now()): string {
  if (!store.orderCodeSeqByDate) store.orderCodeSeqByDate = {};
  const stamp = formatDateStampUtc(atMs);
  const existingCodes = new Set(
    Object.values(store.orders)
      .map((o) => o.orderCode)
      .filter((c): c is string => Boolean(c))
  );
  let seq = Number(store.orderCodeSeqByDate[stamp] || 0);
  let candidate = '';
  do {
    seq += 1;
    candidate = `NX-${stamp}-${String(seq).padStart(6, '0')}`;
  } while (existingCodes.has(candidate));
  store.orderCodeSeqByDate[stamp] = seq;
  return candidate;
}

function ensureOrderVerificationMetadata(
  store: PersistedMarketplaceStore,
  order: MarketplaceOrder
): { orderCode: string; verificationToken: string; mutated: boolean } {
  let mutated = false;
  if (!order.orderCode || !/^NX-\d{8}-\d{6}$/.test(order.orderCode)) {
    order.orderCode = generateNextOrderCode(store, order.createdAtMs || Date.now());
    mutated = true;
  }
  if (!order.verificationToken || order.verificationToken.length < 24) {
    order.verificationToken = crypto.randomBytes(18).toString('hex');
    mutated = true;
  }
  return {
    orderCode: order.orderCode,
    verificationToken: order.verificationToken,
    mutated,
  };
}

function buildWaybillBranding(store: PersistedMarketplaceStore) {
  return {
    title: safeStr(store.config.invoiceBrandingTitle, 80) || 'NEXUS MARKETPLACE',
    subtitle: safeStr(store.config.invoiceBrandingSubtitle, 120) || 'Official Parcel Waybill & Tax Invoice',
    supportContact: safeStr(store.config.invoiceSupportContact, 120) || 'support@nexuschatx.app',
    footerNote:
      safeStr(store.config.invoiceFooterNote, 240) ||
      'Scan the QR code to verify order authenticity without exposing personal details.',
    layout: (store.config.invoiceLayout === 'compact_thermal' ? 'compact_thermal' : 'official_a4') as
      | 'official_a4'
      | 'compact_thermal',
  };
}

function buildInvoiceParcels(store: PersistedMarketplaceStore, order: MarketplaceOrder, sellerFilterId?: string) {
  return order.fulfillmentGroups
    .filter((g) => !sellerFilterId || g.sellerId === sellerFilterId)
    .map((grp) => {
      const seller = store.sellers[grp.sellerId];
      const pubContact = seller ? buildPublicSellerContact(seller, store.config) : null;
      const contactBits = [
        pubContact?.phone,
        pubContact?.email,
        pubContact?.whatsappNumber,
      ].filter(Boolean);
      return {
        groupId: grp.groupId,
        sellerId: grp.sellerId,
        sellerStoreName: grp.sellerStoreName,
        sellerContactPublic: contactBits.join(' · ') || undefined,
        courierName: grp.courierName || store.config.defaultCourierName || 'NEXUS Delivery',
        trackingNumber: grp.trackingNumber || grp.shippingLabelCode || undefined,
        shippingLabelCode: grp.shippingLabelCode || `LBL-${grp.groupId.slice(-8).toUpperCase()}`,
        status: grp.status,
        deliveryFeeBdt: grp.deliveryFeeBdt || 0,
        subtotalBdt: grp.subtotalBdt || 0,
        codCollectBdt:
          order.paymentMethod === 'cod' && !grp.codCollected
            ? roundMoney((grp.subtotalBdt || 0) + (grp.deliveryFeeBdt || 0))
            : 0,
      };
    });
}

function buildImmutableInvoice(
  store: PersistedMarketplaceStore,
  order: MarketplaceOrder
): MarketplaceInvoice {
  const meta = ensureOrderVerificationMetadata(store, order);
  const existing = Object.values(store.invoices).find((inv) => inv.orderId === order.orderId);
  if (existing) {
    existing.orderCode = existing.orderCode || meta.orderCode;
    existing.verificationToken = existing.verificationToken || meta.verificationToken;
    return existing;
  }

  const year = new Date(order.createdAtMs).getUTCFullYear();
  const seq = String(Object.keys(store.invoices).length + 1).padStart(6, '0');
  const invoiceId = genId('minv');
  const invoiceNumber = `INV-${year}-${seq}`;

  const items: MarketplaceInvoiceLineItem[] = [];
  let totalDiscountBdt = 0;
  for (const grp of order.fulfillmentGroups) {
    grp.invoiceId = invoiceId;
    for (const item of grp.items) {
      const unitOrig = item.unitOriginalPriceBdt || item.unitPriceBdt;
      const lineDisc = Math.max(0, roundMoney((unitOrig - item.unitPriceBdt) * item.quantity));
      totalDiscountBdt = roundMoney(totalDiscountBdt + lineDisc);
      items.push({
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        image: item.image || undefined,
        quantity: item.quantity,
        selectedVariants: { ...(item.selectedVariants || {}) },
        unitOriginalPriceBdt: unitOrig,
        unitPriceBdt: item.unitPriceBdt,
        discountPercent: item.discountPercent,
        lineSubtotalBdt: item.lineSubtotalBdt,
        sellerId: grp.sellerId,
        sellerStoreName: grp.sellerStoreName,
        groupId: grp.groupId,
      });
    }
  }

  const taxRatePercent = Math.max(0, Math.min(35, Number(store.config.taxRatePercent || 0)));
  const taxAmountBdt = roundMoney((order.itemsSubtotalBdt * taxRatePercent) / 100);

  const invoice: MarketplaceInvoice = {
    invoiceId,
    invoiceNumber,
    orderCode: meta.orderCode,
    verificationToken: meta.verificationToken,
    orderId: order.orderId,
    buyerUid: order.buyerUid,
    buyerName: order.buyerName,
    buyerEmail: order.buyerEmail,
    shippingAddress: structuredClone(order.shippingAddress),
    deliveryInstructions: order.shippingAddress.deliveryInstructions || undefined,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paymentReference: order.paymentReference,
    currencyDisplay: order.currencyDisplay,
    exchangeRateUsdToBdt: order.exchangeRateUsdToBdt,
    items,
    parcels: buildInvoiceParcels(store, order),
    branding: buildWaybillBranding(store),
    itemsSubtotalBdt: order.itemsSubtotalBdt,
    totalDiscountBdt,
    couponCode: order.couponCode,
    couponDiscountBdt: order.couponDiscountBdt,
    rewardDiscountBdt: order.rewardDiscountBdt,
    deliveryFeeTotalBdt: order.deliveryFeeTotalBdt,
    taxRatePercent,
    taxAmountBdt,
    grandTotalBdt: order.grandTotalBdt,
    issuedAtMs: order.createdAtMs || Date.now(),
    immutable: true,
  };
  store.invoices[invoiceId] = invoice;
  return invoice;
}

function restoreGroupStock(store: PersistedMarketplaceStore, grp: MarketplaceFulfillmentGroup): void {
  for (const item of grp.items) {
    const p = store.products[item.productId];
    if (p) {
      p.stockQty += item.quantity;
      p.soldCount = Math.max(0, p.soldCount - item.quantity);
      if (p.status === 'out_of_stock' && p.stockQty > 0) p.status = 'active';
      p.updatedAtMs = Date.now();
    }
  }
}

function recomputeParentOrderStatus(order: MarketplaceOrder): MarketplaceOrderStatus {
  const statuses = order.fulfillmentGroups.map((g) => g.status);
  if (statuses.length === 0) return order.status;
  if (statuses.every((s) => s === 'delivered')) return 'delivered';
  if (statuses.every((s) => s === 'cancelled')) return 'cancelled';
  if (statuses.every((s) => s === 'refunded')) return 'refunded';
  if (statuses.every((s) => s === 'returned' || s === 'returned_to_seller')) return statuses.includes('returned_to_seller') ? 'returned_to_seller' : 'returned';
  if (statuses.some((s) => s === 'disputed')) return 'disputed';
  if (statuses.some((s) => s === 'refund_pending')) return 'refund_pending';
  if (statuses.some((s) => s === 'return_requested')) return 'return_requested';
  if (statuses.some((s) => s === 'return_in_transit')) return 'return_in_transit';
  if (statuses.some((s) => s === 'return_approved')) return 'return_approved';
  if (statuses.some((s) => s === 'out_for_delivery')) return 'out_for_delivery';
  if (statuses.some((s) => s === 'arrived_destination_hub')) return 'arrived_destination_hub';
  if (statuses.some((s) => s === 'departed_sorting_center')) return 'departed_sorting_center';
  if (statuses.some((s) => s === 'arrived_sorting_center')) return 'arrived_sorting_center';
  if (statuses.some((s) => s === 'in_transit')) return 'in_transit';
  if (statuses.some((s) => s === 'picked_up')) return 'picked_up';
  if (statuses.some((s) => s === 'shipped')) return 'shipped';
  if (statuses.some((s) => s === 'pickup_scheduled')) return 'pickup_scheduled';
  if (statuses.some((s) => s === 'ready_to_ship')) return 'ready_to_ship';
  if (statuses.some((s) => s === 'packaging')) return 'packaging';
  if (statuses.some((s) => s === 'processing')) return 'processing';
  if (statuses.some((s) => s === 'confirmed')) return 'confirmed';
  if (statuses.some((s) => s === 'rescheduled')) return 'rescheduled';
  if (statuses.some((s) => s === 'customer_unavailable')) return 'customer_unavailable';
  if (statuses.some((s) => s === 'failed_delivery')) return 'failed_delivery';
  if (statuses.some((s) => s === 'payment_verification')) return 'payment_verification';
  if (statuses.some((s) => s === 'pending_payment')) return 'pending_payment';
  return 'pending';
}

const PROCESSING_LIFECYCLE_STATUSES = new Set<MarketplaceOrderStatus>([
  'confirmed',
  'processing',
  'packaging',
  'ready_to_ship',
  'pickup_scheduled',
  'picked_up',
  'in_transit',
  'arrived_sorting_center',
  'departed_sorting_center',
  'arrived_destination_hub',
  'shipped',
  'out_for_delivery',
  'customer_unavailable',
  'rescheduled',
  'failed_delivery',
  'return_requested',
  'return_approved',
  'return_in_transit',
  'disputed',
]);

function recomputeSellerPendingBalance(store: PersistedMarketplaceStore, sellerId: string): void {
  const seller = store.sellers[sellerId];
  if (!seller) return;
  const pendingSum = Object.values(store.commissionRecords || {})
    .filter((r) => r.sellerId === sellerId && (r.status === 'delivered' || r.status === 'settlement_pending'))
    .reduce((acc, r) => acc + r.netSellerEarningsBdt, 0);
  seller.pendingBalanceBdt = roundMoney(pendingSum);
}

function buildInitialCommissionRecord(
  store: PersistedMarketplaceStore,
  order: MarketplaceOrder,
  group: MarketplaceFulfillmentGroup,
  ruleSummary?: ResolvedCommissionRule
): MarketplaceCommissionRecord {
  const now = Date.now();
  const catIdsSet = new Set<string>();
  const catNamesSet = new Set<string>();
  const itemNames: string[] = [];
  let itemCount = 0;

  for (const item of group.items) {
    const prod = store.products[item.productId];
    const cid = prod?.categoryId || 'electronics';
    catIdsSet.add(cid);
    const catObj = store.config.categories.find((c) => c.id === cid);
    catNamesSet.add(catObj?.name || cid);
    itemNames.push(item.name);
    itemCount += item.quantity;
  }

  const seller = store.sellers[group.sellerId];
  const firstProd = group.items[0] ? store.products[group.items[0].productId] : undefined;
  const rule =
    ruleSummary ||
    (firstProd
      ? resolveCommissionRule(store, seller, firstProd, [])
      : {
          type: (store.config.globalCommissionType || 'percent') as MarketplaceCommissionType,
          rateValue: Number(store.config.globalCommissionPercent ?? 10),
          source: 'global' as MarketplaceCommissionSource,
        });

  const grossSubtotal = roundMoney(group.subtotalBdt);
  const commissionAmt = roundMoney(group.commissionTotalBdt);
  const sellerNet = roundMoney(group.sellerNetEarningsBdt);

  return {
    id: `comm_${group.groupId}`,
    orderId: order.orderId,
    groupId: group.groupId,
    sellerId: group.sellerId,
    sellerOwnerUid: group.sellerOwnerUid,
    sellerStoreName: group.sellerStoreName,
    buyerUid: order.buyerUid,
    buyerName: order.buyerName,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderStatus: group.status,
    status: group.earningsCredited ? 'completed' : 'pending',
    commissionSource: rule.source,
    commissionType: rule.type,
    commissionRateValue: rule.rateValue,
    eligibleSubtotalBdt: grossSubtotal,
    deliveryFeeExcludedBdt: roundMoney(group.deliveryFeeBdt),
    giftWrapExcludedBdt: 0,
    commissionAmountBdt: commissionAmt,
    netSellerEarningsBdt: sellerNet,
    reversedCommissionBdt: 0,
    reversedNetEarningsBdt: 0,
    categoryIds: Array.from(catIdsSet),
    categoryNames: Array.from(catNamesSet),
    itemNames: itemNames.slice(0, 10),
    itemCount,
    codCollected: Boolean(group.codCollected),
    codSettled: Boolean(group.codSettled),
    releaseAtMs: null,
    deliveredAtMs: group.deliveredAtMs || null,
    settledAtMs: group.earningsCreditedAtMs || null,
    reversedAtMs: null,
    settledByUid: null,
    settlementNote: undefined,
    idempotencyKey: `comm:${order.orderId}:${group.groupId}`,
    createdAtMs: order.createdAtMs || now,
    updatedAtMs: now,
  };
}

function syncOrderCommissionLifecycle(
  store: PersistedMarketplaceStore,
  order: MarketplaceOrder,
  group: MarketplaceFulfillmentGroup,
  actorUid: string,
  opts?: {
    forceRelease?: boolean;
    refundAmountBdt?: number;
    ruleOverride?: ResolvedCommissionRule;
    skipFirestoreSync?: boolean;
  }
): MarketplaceCommissionRecord {
  if (!store.commissionRecords) store.commissionRecords = {};
  const now = Date.now();
  let rec = store.commissionRecords[group.groupId];
  if (!rec) {
    rec = buildInitialCommissionRecord(store, order, group, opts?.ruleOverride);
    store.commissionRecords[group.groupId] = rec;
  }

  const seller = store.sellers[group.sellerId];
  rec.orderStatus = group.status;
  rec.paymentStatus = order.paymentStatus;
  rec.codCollected = Boolean(group.codCollected);
  rec.codSettled = Boolean(group.codSettled);

  if (group.status === 'cancelled') {
    if (rec.status !== 'cancelled') {
      if (group.earningsCredited && seller) {
        const debitSeller = Math.min(seller.walletBalanceBdt, rec.netSellerEarningsBdt);
        seller.walletBalanceBdt = roundMoney(seller.walletBalanceBdt - debitSeller);
        seller.updatedAtMs = now;
        pushLedger(store, {
          sellerId: seller.sellerId,
          orderId: order.orderId,
          groupId: group.groupId,
          paymentId: order.paymentId,
          type: 'commission_reversal',
          amountBdt: rec.commissionAmountBdt,
          netEffectBdt: -debitSeller,
          description: `Commission reversed on cancelled order ${order.orderId} (${group.groupId})`,
          actorUid,
        });
      }
      rec.reversedCommissionBdt = rec.commissionAmountBdt;
      rec.reversedNetEarningsBdt = rec.netSellerEarningsBdt;
      rec.reversedAtMs = now;
      rec.status = 'cancelled';
    }
  } else if (
    group.status === 'refunded' ||
    group.status === 'returned' ||
    group.status === 'returned_to_seller' ||
    order.paymentStatus === 'refunded'
  ) {
    if (rec.status !== 'refunded') {
      const ruleMode: MarketplaceRefundCommissionRule = store.config.refundCommissionRule || 'reverse_full';
      const refundAmt = opts?.refundAmountBdt && opts.refundAmountBdt > 0 ? opts.refundAmountBdt : group.subtotalBdt;
      const ratio = group.subtotalBdt > 0 ? Math.min(1, Math.max(0, refundAmt / group.subtotalBdt)) : 1;

      let revComm = rec.commissionAmountBdt;
      let revSeller = rec.netSellerEarningsBdt;
      if (ruleMode === 'retain_commission') {
        revComm = 0;
        revSeller = roundMoney(rec.netSellerEarningsBdt * ratio);
      } else if (ruleMode === 'proportional') {
        revComm = roundMoney(rec.commissionAmountBdt * ratio);
        revSeller = roundMoney(rec.netSellerEarningsBdt * ratio);
      }

      if (group.earningsCredited && seller && revSeller > 0) {
        seller.walletBalanceBdt = roundMoney(seller.walletBalanceBdt - Math.min(revSeller, Math.max(0, seller.walletBalanceBdt)));
        seller.updatedAtMs = now;
        pushLedger(store, {
          sellerId: seller.sellerId,
          orderId: order.orderId,
          groupId: group.groupId,
          paymentId: order.paymentId,
          type: 'refund_debit',
          amountBdt: refundAmt,
          netEffectBdt: -revSeller,
          description: `Seller earnings debited for refund on ${order.orderId} (${group.groupId})`,
          actorUid,
        });
      }
      if (revComm > 0) {
        pushLedger(store, {
          sellerId: group.sellerId,
          orderId: order.orderId,
          groupId: group.groupId,
          paymentId: order.paymentId,
          type: 'commission_reversal',
          amountBdt: revComm,
          netEffectBdt: 0,
          description: `Admin commission reversed (${ruleMode}) for ${order.orderId} (${group.groupId})`,
          actorUid,
        });
      }

      rec.reversedCommissionBdt = revComm;
      rec.reversedNetEarningsBdt = revSeller;
      rec.reversedAtMs = now;
      rec.status = 'refunded';
    }
  } else if (group.status === 'delivered') {
    const deliveredAt = group.deliveredAtMs || rec.deliveredAtMs || now;
    rec.deliveredAtMs = deliveredAt;

    const scheduleMode: MarketplaceSettlementScheduleMode = store.config.settlementScheduleMode || 'hold_hours';
    const holdHours = Math.max(0, Number(store.config.settlementHoldHours ?? 24));
    if (rec.releaseAtMs === undefined || rec.releaseAtMs === null) {
      if (scheduleMode === 'instant') rec.releaseAtMs = deliveredAt;
      else if (scheduleMode === 'hold_hours') rec.releaseAtMs = deliveredAt + holdHours * 3600_000;
      else rec.releaseAtMs = null;
    }

    const isCod = order.paymentMethod === 'cod';
    const paymentReady = isCod
      ? Boolean((group.codCollected && group.codSettled) || (opts?.forceRelease && group.codCollected))
      : order.paymentStatus === 'paid';

    if (opts?.forceRelease && isCod && group.codCollected && !group.codSettled) {
      group.codSettled = true;
      rec.codSettled = true;
    }

    const holdSatisfied =
      Boolean(opts?.forceRelease) ||
      scheduleMode === 'instant' ||
      (scheduleMode === 'hold_hours' && rec.releaseAtMs !== null && now >= rec.releaseAtMs);

    if (group.earningsCredited) {
      rec.status = 'completed';
      rec.settledAtMs = rec.settledAtMs || group.earningsCreditedAtMs || now;
    } else if (paymentReady && holdSatisfied && seller) {
      seller.walletBalanceBdt = roundMoney(seller.walletBalanceBdt + group.sellerNetEarningsBdt);
      seller.totalEarnedBdt = roundMoney(seller.totalEarnedBdt + group.sellerNetEarningsBdt);
      seller.totalSalesCount += group.items.reduce((sum, i) => sum + i.quantity, 0);
      seller.updatedAtMs = now;

      group.earningsCredited = true;
      group.earningsCreditedAtMs = now;

      rec.status = 'completed';
      rec.settledAtMs = now;
      rec.settledByUid = actorUid;
      rec.settlementNote = opts?.forceRelease ? `Released by Admin (${actorUid})` : `Auto-settled (${scheduleMode})`;

      pushLedger(store, {
        sellerId: seller.sellerId,
        orderId: order.orderId,
        groupId: group.groupId,
        paymentId: order.paymentId,
        type: 'sale_credit',
        amountBdt: group.subtotalBdt,
        netEffectBdt: group.sellerNetEarningsBdt,
        description: `Net earnings settled to wallet for ${order.orderId} (${group.groupId}) after ৳${group.commissionTotalBdt} commission`,
        actorUid,
      });
      pushLedger(store, {
        sellerId: seller.sellerId,
        orderId: order.orderId,
        groupId: group.groupId,
        paymentId: order.paymentId,
        type: 'commission_fee',
        amountBdt: group.commissionTotalBdt,
        netEffectBdt: group.commissionTotalBdt,
        description: `Platform commission finalized on ${order.orderId} (${group.groupId})`,
        actorUid,
      });
      pushLedger(store, {
        sellerId: seller.sellerId,
        orderId: order.orderId,
        groupId: group.groupId,
        paymentId: order.paymentId,
        type: 'commission_settlement',
        amountBdt: group.sellerNetEarningsBdt,
        netEffectBdt: group.sellerNetEarningsBdt,
        description: `Settlement released (${rec.settlementNote})`,
        actorUid,
      });
    } else {
      rec.status = 'settlement_pending';
    }
  } else if (PROCESSING_LIFECYCLE_STATUSES.has(group.status)) {
    rec.status = 'processing';
  } else {
    rec.status = 'pending';
  }

  rec.updatedAtMs = now;
  recomputeSellerPendingBalance(store, group.sellerId);
  if (!opts?.skipFirestoreSync) {
    void syncMarketplaceEntityToFirestoreRest('marketplace_commission_records', rec.groupId, rec as unknown as Record<string, unknown>);
  }
  return rec;
}

function sweepDueCommissionSettlements(store: PersistedMarketplaceStore, actorUid = 'system_auto_settle'): boolean {
  let changed = false;
  for (const order of Object.values(store.orders)) {
    for (const grp of order.fulfillmentGroups) {
      if (grp.status === 'delivered' && !grp.earningsCredited) {
        const before = grp.earningsCredited;
        syncOrderCommissionLifecycle(store, order, grp, actorUid);
        if (grp.earningsCredited && !before) changed = true;
      }
    }
  }
  return changed;
}

function ensureMarketplaceStoreIntegrity(store: PersistedMarketplaceStore): void {
  if (!store.commissionRecords) store.commissionRecords = {};
  let changed = false;
  for (const order of Object.values(store.orders)) {
    for (const grp of order.fulfillmentGroups) {
      if (!store.commissionRecords[grp.groupId]) {
        syncOrderCommissionLifecycle(store, order, grp, 'system_init', { skipFirestoreSync: true });
        changed = true;
      }
    }
  }
  for (const seller of Object.values(store.sellers)) {
    recomputeSellerPendingBalance(store, seller.sellerId);
  }
  if (changed) {
    saveStore(store);
  }
}

function creditSellerEarningsIfEligible(
  store: PersistedMarketplaceStore,
  order: MarketplaceOrder,
  group: MarketplaceFulfillmentGroup,
  actorUid: string
): void {
  syncOrderCommissionLifecycle(store, order, group, actorUid);
}

function getMarketplaceAllowedFirebaseProjects(): string[] {
  const secondaryEnv = (process.env.SECONDARY_FIREBASE_PROJECT_ID || '').trim();
  const projects = ['nexus-chat-2-backup'];
  if (secondaryEnv) projects.push(secondaryEnv);
  try {
    const cfgPath = getServerDataFilePath('firebase-applet-config.json', resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined));
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) projects.push(parsed.projectId.trim());
    }
  } catch {
    // Ignore optional primary config read failure
  }
  const primaryEnv = (process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || '').trim();
  if (primaryEnv) projects.push(primaryEnv);
  return Array.from(new Set(projects.filter(Boolean)));
}

async function requireAuth(req: express.Request, res: express.Response) {
  try {
    const authHeader = String(req.headers.authorization || '');
    const decoded = await verifyFirebaseBearerToken(authHeader, {
      allowedProjectIds: getMarketplaceAllowedFirebaseProjects(),
    });
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const email = decoded.email || '';
    return {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.emailVerified),
      displayName: email ? email.split('@')[0] : 'Nexus User',
      idToken,
    };
  } catch {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return null;
  }
}

async function requireAdmin(req: express.Request, res: express.Response) {
  const auth = await requireAuth(req, res);
  if (!auth) return null;
  const adminOk = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
  if (!adminOk) {
    res.status(403).json({ ok: false, error: 'Admin authorization required.' });
    return null;
  }
  return auth;
}

function getBearerIdTokenOptional(req: express.Request): string {
  const h = String(req.headers.authorization || '');
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

function safeNotify(params: {
  targetUid: string;
  eventType: string;
  title: string;
  message: string;
  priority?: 'normal' | 'high';
  idToken?: string;
  dedupeKey: string;
}): void {
  void dispatchGlobalNotificationEvent({
    targetUid: params.targetUid,
    category: 'payments',
    eventType: params.eventType,
    title: params.title,
    message: params.message,
    priority: params.priority || 'normal',
    destination: { kind: 'notifications_center' },
    dedupeKey: params.dedupeKey,
    idToken: params.idToken,
  }).catch(() => {});
}

export function registerMarketplaceRoutes(app: express.Application): void {
  // ─── PUBLIC MARKETPLACE HEALTH CHECK (NO SECRETS / NO PRIVATE DATA) ───────
  app.get('/api/marketplace/health', (_req, res) => {
    const store = loadStore();
    const categoriesCount = (store.config.categories || []).filter((c) => c.active !== false).length;
    const productsCount = Object.values(store.products || {}).filter((p) => isProductPubliclyVisible(store, p)).length;
    const approvedSellersCount = Object.values(store.sellers || {}).filter((s) => s.status === 'approved').length;
    const isServerless = Boolean(
      process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT || process.env.VERCEL
    );
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      ok: true,
      status: store.config.enabled === false ? 'maintenance' : 'online',
      service: 'marketplace',
      runtime: process.env.NETLIFY ? 'netlify-functions' : 'express-server',
      storageMode: isServerless ? 'ephemeral-tmp' : 'persistent-disk',
      enabled: store.config.enabled !== false,
      categoriesCount,
      productsCount,
      approvedSellersCount,
      timestampMs: Date.now(),
    });
  });

  // ─── PUBLIC WELCOME INFO (ZERO PRODUCTS / STORES / CATEGORIES) ────────────
  app.get('/api/marketplace/public-info', (_req, res) => {
    const store = loadStore();
    res.json({
      ok: true,
      name: 'NEXUS MARKET',
      tagline: 'Multi-vendor shopping with verified sellers, protected payments, and tracked delivery.',
      sellerRegistrationEnabled: store.config.sellerRegistrationEnabled === true,
      sellerRegistrationOpenedEpoch: store.config.sellerRegistrationOpenedEpoch || 0,
      sellerRegistrationOpenedAtMs: store.config.sellerRegistrationOpenedAtMs || null,
      nexusCourierEnabled: store.config.nexusCourierEnabled !== false,
      sellersOwnCourierEnabled: store.config.sellersOwnCourierEnabled !== false,
      requireVipForSeller: store.config.requireVipForSeller === true,
      requireVerifiedEmailForSeller: store.config.requireVerifiedEmailForSeller === true,
      allowRejectedSellerResubmit: store.config.allowRejectedSellerResubmit !== false,
    });
  });

  // ─── AUTHENTICATED CATALOG & BOOTSTRAP ────────────────────────────────────
  app.get('/api/marketplace/bootstrap', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken).catch(() => false);
    const store = loadStore();
    if (await hydrateProductsIntoStoreFromFirestore(store, { callerIdToken: auth.idToken, includeAllForAdmin: isAdmin })) {
      saveStore(store);
    }
    if (store.config.enabled === false && !isAdmin) {
      res.status(503).json({ ok: false, maintenance: true, error: store.config.maintenanceMessage });
      return;
    }
    const now = Date.now();
    const activeCampaigns = Object.values(store.campaigns)
      .filter((c) => c.active && c.startsAtMs <= now && c.endsAtMs >= now)
      .sort((a, b) => a.startsAtMs - b.startsAtMs);
    const approvedSellers = Object.values(store.sellers).filter((s) => s.status === 'approved');
    const activeProducts = Object.values(store.products).filter((p) => isProductPubliclyVisible(store, p));
    const liveSessions = Object.values(store.liveSessions || {}).filter((s) => s.status === 'live');
    const brandSet = new Set<string>();
    for (const p of activeProducts) {
      if (p.brand) brandSet.add(p.brand);
    }

    const categoryProductCounts: Record<string, number> = {};
    for (const p of activeProducts) {
      categoryProductCounts[p.categoryId] = (categoryProductCounts[p.categoryId] || 0) + 1;
    }

    res.json({
      ok: true,
      serverTimeMs: now,
      config: {
        ...store.config,
        categories: [...store.config.categories]
          .filter((c) => c.active)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((c) => ({ ...c, productCount: categoryProductCounts[c.id] || 0 })),
        banners: [...store.config.banners]
          .filter((b) => b.active && (!b.startsAtMs || b.startsAtMs <= now) && (!b.endsAtMs || b.endsAtMs >= now))
          .sort((a, b) => a.sortOrder - b.sortOrder),
        ads: Array.isArray(store.config.ads)
          ? [...store.config.ads]
              .filter((ad) => ad.active && (!ad.startsAtMs || ad.startsAtMs <= now) && (!ad.endsAtMs || ad.endsAtMs >= now))
              .sort((a, b) => (b.priority || 0) - (a.priority || 0) || (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
          : [],
      },
      campaigns: activeCampaigns,
      gateways: computeGatewayStatuses(store.config),
      featuredStores: approvedSellers.filter((s) => s.isFeatured).slice(0, 12),
      officialStores: approvedSellers.filter((s) => s.isOfficialStore).slice(0, 12),
      liveSessions,
      popularBrands: Array.from(brandSet).slice(0, 20),
      stats: {
        activeProductsCount: activeProducts.length,
        approvedStoresCount: approvedSellers.length,
        activeCampaignsCount: activeCampaigns.length,
        officialStoresCount: approvedSellers.filter((s) => s.isOfficialStore).length,
        liveStreamsCount: liveSessions.length,
      },
    });
  });

  app.get('/api/marketplace/products', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    if (await hydrateProductsIntoStoreFromFirestore(store, { callerIdToken: auth.idToken })) {
      saveStore(store);
    }
    if (store.config.enabled === false) {
      const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken).catch(() => false);
      if (!isAdmin) {
        res.status(503).json({
          ok: false,
          maintenance: true,
          error: store.config.maintenanceMessage || 'NEXUS Marketplace is currently under maintenance.',
        });
        return;
      }
    }
    const q = safeStr(req.query.q, 120).toLowerCase();
    const categoryId = safeStr(req.query.category, 60);
    const sellerId = safeStr(req.query.sellerId, 80);
    const brand = safeStr(req.query.brand, 80).toLowerCase();
    const section = safeStr(req.query.section, 40);
    const sort = safeStr(req.query.sort, 40) || 'newest';
    const minPrice = Number(req.query.minPrice || 0);
    const maxPrice = Number(req.query.maxPrice || 0);
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 60)));

    let list = Object.values(store.products).filter((p) => isProductPubliclyVisible(store, p));

    if (q) {
      list = list.filter((p) =>
        [p.name, p.shortDescription, p.brand, p.sellerStoreName, p.categoryId, p.subcategory || '', ...p.tags]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }
    if (categoryId && categoryId !== 'all') list = list.filter((p) => p.categoryId === categoryId);
    if (sellerId) list = list.filter((p) => p.sellerId === sellerId);
    if (brand) list = list.filter((p) => p.brand.toLowerCase() === brand);
    if (Number.isFinite(minPrice) && minPrice > 0) list = list.filter((p) => p.sellingPriceBdt >= minPrice);
    if (Number.isFinite(maxPrice) && maxPrice > 0) list = list.filter((p) => p.sellingPriceBdt <= maxPrice);

    if (section === 'flash_sale') list = list.filter((p) => p.isFlashSale);
    else if (section === 'daily_deals') list = list.filter((p) => p.isDailyDeal);
    else if (section === 'mega_sale') list = list.filter((p) => p.isMegaSale);
    else if (section === 'trending') list = list.filter((p) => p.isTrending || p.soldCount > 0);
    else if (section === 'best_sellers') list = [...list].sort((a, b) => b.soldCount - a.soldCount);
    else if (section === 'new_arrivals') list = list.filter((p) => p.isNewArrival || Date.now() - p.createdAtMs < 30 * 86400_000);
    else if (section === 'deals') list = list.filter((p) => p.hasValidDiscount && p.discountPercent > 0);

    if (sort === 'price_asc') list.sort((a, b) => a.sellingPriceBdt - b.sellingPriceBdt);
    else if (sort === 'price_desc') list.sort((a, b) => b.sellingPriceBdt - a.sellingPriceBdt);
    else if (sort === 'rating') list.sort((a, b) => b.ratingAvg - a.ratingAvg);
    else if (sort === 'popular') list.sort((a, b) => b.soldCount - a.soldCount);
    else if (sort === 'discount') list.sort((a, b) => b.discountPercent - a.discountPercent);
    else list.sort((a, b) => b.createdAtMs - a.createdAtMs);

    const total = list.length;
    const start = (page - 1) * limit;
    const items = list.slice(start, start + limit);

    res.json({
      ok: true,
      items,
      total,
      page,
      limit,
      hasMore: start + items.length < total,
      suggestions: q
        ? Array.from(new Set(items.slice(0, 8).map((p) => p.name)))
        : [],
    });
  });

  app.get('/api/marketplace/products/:id', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const forceHydrate = !store.products[req.params.id];
    if (await hydrateProductsIntoStoreFromFirestore(store, { callerIdToken: auth.idToken, force: forceHydrate })) {
      saveStore(store);
    }
    if (store.config.enabled === false) {
      const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken).catch(() => false);
      if (!isAdmin) {
        res.status(503).json({
          ok: false,
          maintenance: true,
          error: store.config.maintenanceMessage || 'NEXUS Marketplace is currently under maintenance.',
        });
        return;
      }
    }
    const product = store.products[req.params.id];
    if (!product || product.status === 'removed') {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }
    const rawSeller = store.sellers[product.sellerId] || null;
    const sellerVerifiedNow = isSellerCurrentlyVerified(rawSeller);
    const seller = rawSeller
      ? {
          sellerId: rawSeller.sellerId,
          ownerUid: rawSeller.ownerUid,
          ownerName: rawSeller.ownerName,
          storeName: rawSeller.storeName,
          storeSlug: rawSeller.storeSlug,
          logoUrl: rawSeller.logoUrl,
          coverUrl: rawSeller.coverUrl,
          description: rawSeller.description,
          categories: rawSeller.categories,
          city: rawSeller.city,
          verifiedBadge: sellerVerifiedNow,
          isOfficialStore: sellerVerifiedNow && rawSeller.isOfficialStore,
          isFeatured: rawSeller.isFeatured,
          status: rawSeller.status,
          ratingAvg: rawSeller.ratingAvg,
          ratingCount: rawSeller.ratingCount,
          totalSalesCount: rawSeller.totalSalesCount,
          totalProductsCount: rawSeller.totalProductsCount,
          followersCount: rawSeller.followersCount,
          responseRatePercent: rawSeller.responseRatePercent,
          appliedAtMs: rawSeller.appliedAtMs,
          approvedAtMs: rawSeller.approvedAtMs,
          updatedAtMs: rawSeller.updatedAtMs,
          officialBrandCategory: rawSeller.officialBrandCategory,
          officialTagline: rawSeller.officialTagline,
          liveShoppingApproved: rawSeller.liveShoppingApproved,
          publicContact: buildPublicSellerContact(rawSeller, store.config),
        }
      : null;
    const hydratedProduct: MarketplaceProduct = {
      ...product,
      sellerVerified: sellerVerifiedNow,
      sellerIsOfficial: Boolean(sellerVerifiedNow && rawSeller?.isOfficialStore),
      sellerStoreName: rawSeller?.storeName || product.sellerStoreName,
    };
    const allPublishedReviews = Object.values(store.reviews).filter(
      (r) => r.productId === product.id && r.status === 'published'
    );
    const ratingBreakdown = buildReviewBreakdown(allPublishedReviews);
    const reviewSort = safeStr(req.query?.reviewSort, 32) || 'newest';
    const reviews = filterAndSortReviews(allPublishedReviews, reviewSort);
    const effectiveContact = product.contactOverride || seller?.publicContact || null;
    const related = Object.values(store.products)
      .filter((p) => isProductPubliclyVisible(store, p) && p.id !== product.id && p.categoryId === product.categoryId)
      .slice(0, 8);
    const frequentlyBought = Object.values(store.products)
      .filter((p) => isProductPubliclyVisible(store, p) && p.id !== product.id && (p.sellerId === product.sellerId || p.categoryId === product.categoryId))
      .sort((a, b) => b.soldCount - a.soldCount)
      .slice(0, 4);

    res.json({
      ok: true,
      product: hydratedProduct,
      seller,
      effectiveContact,
      ratingBreakdown,
      reviews,
      related,
      frequentlyBought,
    });
  });

  app.get('/api/marketplace/stores', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    if (store.config.enabled === false) {
      const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken).catch(() => false);
      if (!isAdmin) {
        res.status(503).json({
          ok: false,
          maintenance: true,
          error: store.config.maintenanceMessage || 'NEXUS Marketplace is currently under maintenance.',
        });
        return;
      }
    }
    const stores = Object.values(store.sellers)
      .filter((s) => s.status === 'approved')
      .sort((a, b) => Number(b.isOfficialStore) - Number(a.isOfficialStore) || b.ratingAvg - a.ratingAvg);
    res.json({ ok: true, stores });
  });

  app.get('/api/marketplace/stores/:sellerId', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    if (await hydrateProductsIntoStoreFromFirestore(store, { callerIdToken: auth.idToken })) {
      saveStore(store);
    }
    if (store.config.enabled === false) {
      const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken).catch(() => false);
      if (!isAdmin) {
        res.status(503).json({
          ok: false,
          maintenance: true,
          error: store.config.maintenanceMessage || 'NEXUS Marketplace is currently under maintenance.',
        });
        return;
      }
    }
    const seller = store.sellers[req.params.sellerId];
    if (!seller) {
      res.status(404).json({ ok: false, error: 'Store not found.' });
      return;
    }
    const viewer = await resolveOptionalViewer(req);
    const isOwner = Boolean(viewer && viewer.uid === seller.ownerUid);
    const isAdmin = Boolean(viewer?.isAdmin);
    const canSeeUnpublished = isOwner || isAdmin;
    if (!canSeeUnpublished && seller.status !== 'approved' && seller.status !== 'vip_grace') {
      res.status(404).json({
        ok: false,
        error:
          seller.status === 'suspended'
            ? 'This store is temporarily suspended.'
            : seller.status === 'deactivated'
            ? 'This store is currently deactivated.'
            : 'Store not found.',
      });
      return;
    }
    const ownerBuyer = store.buyers[seller.ownerUid];
    const vis = normalizeVisibility(ownerBuyer?.visibility);
    const allActiveProducts = Object.values(store.products)
      .filter((p) => p.sellerId === seller.sellerId && isProductPubliclyVisible(store, p))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const products = allActiveProducts;
    const reviews =
      canSeeUnpublished || vis.showPublicReviews
        ? Object.values(store.reviews)
            .filter((r) => r.sellerId === seller.sellerId && r.status === 'published')
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
            .slice(0, 30)
        : [];
    const coupons = Object.values(store.coupons).filter(
      (c) => c.active && c.scope === 'seller' && c.sellerId === seller.sellerId && c.endsAtMs >= Date.now()
    );
    const publicSeller: MarketplaceSeller = {
      ...seller,
      verifiedBadge: isSellerCurrentlyVerified(seller),
      isOfficialStore: isSellerCurrentlyVerified(seller) && seller.isOfficialStore,
      followersCount:
        canSeeUnpublished || vis.showStoreFollowers ? seller.followersCount : 0,
      totalProductsCount: allActiveProducts.length,
    };
    res.json({
      ok: true,
      seller: publicSeller,
      products,
      reviews,
      coupons,
      visibility: vis,
      isOwner,
    });
  });

  // ─── PUBLIC BUYER / SELLER IDENTITIES & PRIVACY VISIBILITY ────────────────
  app.get('/api/marketplace/identities/batch', (req, res) => {
    const raw = typeof req.query.uids === 'string' ? req.query.uids : '';
    const uids = Array.from(
      new Set(
        raw
          .split(',')
          .map((u) => safeStr(u, 128))
          .filter(Boolean)
      )
    ).slice(0, 60);
    const store = loadStore();
    const identities: Record<string, MarketplacePublicIdentity> = {};
    for (const uid of uids) {
      identities[uid] = buildPublicIdentity(store, uid);
    }
    res.json({ ok: true, identities });
  });

  app.get('/api/marketplace/identity/:uid', (req, res) => {
    const uid = safeStr(req.params.uid, 128);
    if (!uid) {
      res.status(400).json({ ok: false, error: 'Missing user id.' });
      return;
    }
    const store = loadStore();
    res.json({ ok: true, identity: buildPublicIdentity(store, uid) });
  });

  app.get('/api/marketplace/public/buyer/:uid', async (req, res) => {
    const uid = safeStr(req.params.uid, 128);
    if (!uid) {
      res.status(400).json({ ok: false, error: 'Missing user id.' });
      return;
    }
    const viewer = await resolveOptionalViewer(req);
    const store = loadStore();
    const buyer = store.buyers[uid];
    const vis = normalizeVisibility(buyer?.visibility);
    const isSelfOrAdmin = Boolean(viewer && (viewer.uid === uid || viewer.isAdmin));
    const seller = findSellerByOwnerUid(store, uid);
    const isVerifiedSeller = isSellerCurrentlyVerified(seller);

    const allPublishedReviews = Object.values(store.reviews)
      .filter((r) => r.buyerUid === uid && r.status === 'published')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const ratingAvg =
      allPublishedReviews.length > 0
        ? roundMoney(
            allPublishedReviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) /
              allPublishedReviews.length
          )
        : 0;
    const publicReviews: MarketplaceReview[] =
      isSelfOrAdmin || vis.showPublicReviews ? allPublishedReviews.slice(0, 30) : [];

    const publicCollections =
      isSelfOrAdmin || vis.showShoppingCollections
        ? (buyer?.collections || [])
            .filter((c) => isSelfOrAdmin || c.isPublic)
            .slice(0, 12)
            .map((c) => ({
              ...c,
              products: c.productIds
                .map((pid) => store.products[pid])
                .filter((p): p is MarketplaceProduct => isProductPubliclyVisible(store, p))
                .slice(0, 12),
            }))
        : [];

    const followers = buyer?.followerUids || [];
    const profile: MarketplacePublicBuyerProfile = {
      uid,
      isBuyer: true,
      isVerifiedSeller,
      sellerId: seller && (isSelfOrAdmin || isVerifiedSeller) ? seller.sellerId : null,
      storeName: seller && (isSelfOrAdmin || isVerifiedSeller) ? seller.storeName : null,
      publicBio: safeStr(buyer?.publicBio, 320),
      shoppingInterests: Array.isArray(buyer?.shoppingInterests)
        ? buyer!.shoppingInterests.slice(0, 12).map((s) => safeStr(s, 40)).filter(Boolean)
        : [],
      followersCount: followers.length,
      isFollowing: Boolean(viewer && followers.includes(viewer.uid)),
      ratingAvg,
      reviewsCount: allPublishedReviews.length,
      publicReviews,
      publicCollections,
      visibility: vis,
    };

    // Strictly zero-PII: never returns addresses, orders, payments, wishlist, phone, or email.
    res.json({ ok: true, profile });
  });

  app.post('/api/marketplace/public/buyer/:uid/follow', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const targetUid = safeStr(req.params.uid, 128);
    if (!targetUid || targetUid === auth.uid) {
      res.status(400).json({ ok: false, error: 'Cannot follow this profile.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const target = getOrCreateBuyer(store, targetUid);
      const list = Array.isArray(target.followerUids) ? [...target.followerUids] : [];
      const idx = list.indexOf(auth.uid);
      let following = false;
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push(auth.uid);
        following = true;
      }
      target.followerUids = list;
      target.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, following, followersCount: list.length });
    });
  });

  app.get('/api/marketplace/visibility', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const buyer = getOrCreateBuyer(store, auth.uid);
    res.json({
      ok: true,
      visibility: normalizeVisibility(buyer.visibility),
      publicBio: safeStr(buyer.publicBio, 320),
      shoppingInterests: Array.isArray(buyer.shoppingInterests) ? buyer.shoppingInterests : [],
      collections: Array.isArray(buyer.collections) ? buyer.collections : [],
      identity: buildPublicIdentity(store, auth.uid),
    });
  });

  app.put('/api/marketplace/visibility', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const buyer = getOrCreateBuyer(store, auth.uid);
      const b = req.body || {};
      if (b.visibility && typeof b.visibility === 'object') {
        const cur = normalizeVisibility(buyer.visibility);
        buyer.visibility = {
          showBuyerBadge: typeof b.visibility.showBuyerBadge === 'boolean' ? b.visibility.showBuyerBadge : cur.showBuyerBadge,
          showSellerBadge: typeof b.visibility.showSellerBadge === 'boolean' ? b.visibility.showSellerBadge : cur.showSellerBadge,
          showStoreOnPublicProfile: typeof b.visibility.showStoreOnPublicProfile === 'boolean' ? b.visibility.showStoreOnPublicProfile : cur.showStoreOnPublicProfile,
          showProductsOnPublicProfile: typeof b.visibility.showProductsOnPublicProfile === 'boolean' ? b.visibility.showProductsOnPublicProfile : cur.showProductsOnPublicProfile,
          showPublicReviews: typeof b.visibility.showPublicReviews === 'boolean' ? b.visibility.showPublicReviews : cur.showPublicReviews,
          showStoreFollowers: typeof b.visibility.showStoreFollowers === 'boolean' ? b.visibility.showStoreFollowers : cur.showStoreFollowers,
          showShoppingCollections: typeof b.visibility.showShoppingCollections === 'boolean' ? b.visibility.showShoppingCollections : cur.showShoppingCollections,
        };
      }
      if (typeof b.publicBio === 'string') {
        buyer.publicBio = safeStr(b.publicBio, 320);
      }
      if (Array.isArray(b.shoppingInterests)) {
        const cleaned: string[] = b.shoppingInterests
          .map((s: unknown) => safeStr(s, 40))
          .filter((s: string): s is string => Boolean(s));
        buyer.shoppingInterests = Array.from(new Set<string>(cleaned)).slice(0, 12);
      }
      if (Array.isArray(b.collections)) {
        const sanitized: MarketplaceShoppingCollection[] = b.collections
          .slice(0, 12)
          .map((c: any) => ({
            id: safeStr(c?.id, 64) || genId('mcol'),
            title: safeStr(c?.title, 60) || 'Shopping List',
            description: safeStr(c?.description, 180),
            productIds: Array.isArray(c?.productIds)
              ? Array.from(
                  new Set(
                    c.productIds
                      .map((id: unknown) => safeStr(id, 80))
                      .filter((id: string) => Boolean(id && store.products[id]))
                  )
                ).slice(0, 24)
              : [],
            isPublic: c?.isPublic !== false,
            createdAtMs: Number(c?.createdAtMs) > 0 ? Number(c.createdAtMs) : Date.now(),
          }));
        buyer.collections = sanitized;
      }
      buyer.updatedAtMs = Date.now();
      saveStore(store);
      res.json({
        ok: true,
        visibility: normalizeVisibility(buyer.visibility),
        publicBio: buyer.publicBio || '',
        shoppingInterests: buyer.shoppingInterests || [],
        collections: buyer.collections || [],
        identity: buildPublicIdentity(store, auth.uid),
      });
    });
  });

  // ─── BUYER PROFILE, WISHLIST, CART, COUPONS, ORDERS ───────────────────────
  app.get('/api/marketplace/buyer/profile', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const buyer = getOrCreateBuyer(store, auth.uid);
    const wishlistProducts = buyer.wishlistProductIds.map((id) => store.products[id]).filter(Boolean);
    const recentlyViewedProducts = buyer.recentlyViewedProductIds.map((id) => store.products[id]).filter(Boolean);
    const followedStores = buyer.followedSellerIds.map((id) => store.sellers[id]).filter(Boolean);
    const myReviews = Object.values(store.reviews).filter((r) => r.buyerUid === auth.uid);
    const myDisputes = Object.values(store.disputes)
      .filter((d) => d.buyerUid === auth.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const myPayments = Object.values(store.payments)
      .filter((p) => p.buyerUid === auth.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const availableCoupons = Object.values(store.coupons).filter(
      (c) => c.active && c.startsAtMs <= Date.now() && c.endsAtMs >= Date.now()
    );
    const xpSummary = await getAccountXpSummaryServer({
      uid: auth.uid,
      email: auth.email,
      displayName: auth.displayName,
      idToken: auth.idToken,
    }).catch(() => null);

    res.json({
      ok: true,
      buyer,
      wishlistProducts,
      recentlyViewedProducts,
      followedStores,
      myReviews,
      myDisputes,
      myPayments,
      availableCoupons,
      xpSummary,
    });
  });

  app.put('/api/marketplace/buyer/profile', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const buyer = getOrCreateBuyer(store, auth.uid);
      if (auth.email && !buyer.email) buyer.email = auth.email;
      if (auth.displayName && !buyer.displayName) buyer.displayName = auth.displayName;
      if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
        buyer.displayName = safeStr(req.body.displayName, 80);
      }
      if (typeof req.body?.email === 'string' && req.body.email.trim()) {
        buyer.email = safeStr(req.body.email, 140).toLowerCase();
      }
      if (
        req.body?.authProvider === 'google' ||
        req.body?.authProvider === 'facebook' ||
        req.body?.authProvider === 'email' ||
        req.body?.authProvider === 'phone'
      ) {
        buyer.authProvider = req.body.authProvider;
      }
      if (typeof req.body?.phone === 'string') {
        const rawPhone = req.body.phone.trim();
        if (!rawPhone) {
          res.status(400).json({ ok: false, error: 'A valid mobile number (7–15 digits) is required.' });
          return;
        }
        const cleanPhone = normalizePhoneSafe(rawPhone);
        if (!cleanPhone) {
          res.status(400).json({
            ok: false,
            error: 'Please enter a valid mobile number with 7–15 digits (no OTP required).',
          });
          return;
        }
        buyer.phone = cleanPhone;
        buyer.mobileUpdatedAtMs = Date.now();
        buyer.phoneVerifiedOtp = false;
      }
      if (Array.isArray(req.body?.addresses)) {
        buyer.addresses = req.body.addresses.slice(0, 10).map((a: any) => ({
          id: safeStr(a.id, 60) || genId('addr'),
          label: safeStr(a.label, 30) || 'Home',
          recipientName: safeStr(a.recipientName, 80) || auth.displayName,
          phone: normalizePhoneSafe(a.phone) || safeStr(a.phone, 24),
          email: safeStr(a.email, 120) || auth.email,
          division: safeStr(a.division, 40) || 'Dhaka',
          city: safeStr(a.city, 60),
          area: safeStr(a.area, 80),
          streetAddress: safeStr(a.streetAddress, 240),
          postalCode: safeStr(a.postalCode, 16),
          country: safeStr(a.country, 60) || 'Bangladesh',
          isDefault: Boolean(a.isDefault),
        }));
      }
      buyer.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, buyer });
    });
  });

  app.post('/api/marketplace/buyer/wishlist/toggle', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const productId = safeStr(req.body?.productId, 80);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const buyer = getOrCreateBuyer(store, auth.uid);
      if (!store.products[productId]) {
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }
      const exists = buyer.wishlistProductIds.includes(productId);
      buyer.wishlistProductIds = exists
        ? buyer.wishlistProductIds.filter((id) => id !== productId)
        : [productId, ...buyer.wishlistProductIds].slice(0, 200);
      buyer.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, wishlisted: !exists, wishlistProductIds: buyer.wishlistProductIds });
    });
  });

  app.post('/api/marketplace/buyer/follow/toggle', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const sellerId = safeStr(req.body?.sellerId, 80);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = store.sellers[sellerId];
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Store not found.' });
        return;
      }
      const buyer = getOrCreateBuyer(store, auth.uid);
      const exists = buyer.followedSellerIds.includes(sellerId);
      if (exists) {
        buyer.followedSellerIds = buyer.followedSellerIds.filter((id) => id !== sellerId);
        seller.followersCount = Math.max(0, seller.followersCount - 1);
      } else {
        buyer.followedSellerIds = [sellerId, ...buyer.followedSellerIds].slice(0, 200);
        seller.followersCount += 1;
      }
      buyer.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, following: !exists, followersCount: seller.followersCount });
    });
  });

  app.post('/api/marketplace/buyer/recent', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const productId = safeStr(req.body?.productId, 80);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      if (!store.products[productId]) {
        res.json({ ok: true });
        return;
      }
      const buyer = getOrCreateBuyer(store, auth.uid);
      buyer.recentlyViewedProductIds = [
        productId,
        ...buyer.recentlyViewedProductIds.filter((id) => id !== productId),
      ].slice(0, 24);
      buyer.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true });
    });
  });

  function computeVariantDelta(product: MarketplaceProduct, selectedVariants?: Record<string, string>): number {
    if (!selectedVariants || !product.variants?.length) return 0;
    let delta = 0;
    for (const [k, v] of Object.entries(selectedVariants)) {
      const match = product.variants.find((opt) => opt.type === k && opt.value === v);
      if (match && typeof match.priceDeltaBdt === 'number' && match.priceDeltaBdt > 0) {
        delta += match.priceDeltaBdt;
      }
    }
    return roundMoney(delta);
  }

  function makeCartVariantKey(selectedVariants?: Record<string, string>): string {
    if (!selectedVariants) return '[]';
    return JSON.stringify(Object.entries(selectedVariants).sort());
  }

  // Cart endpoints
  function enrichCartItems(store: PersistedMarketplaceStore, raw: MarketplaceCartItem[]): MarketplaceCartItem[] {
    return raw
      .map((item) => {
        const p = store.products[item.productId];
        if (!p || p.status !== 'active') return null;
        const delta = computeVariantDelta(p, item.selectedVariants);
        const unitSelling = roundMoney(p.sellingPriceBdt + delta);
        const unitOriginal = Math.max(unitSelling, roundMoney(p.originalPriceBdt + delta));
        const discountPercent =
          unitOriginal > unitSelling ? Math.round(((unitOriginal - unitSelling) / unitOriginal) * 100) : 0;
        return {
          ...item,
          unitPriceBdt: unitSelling,
          productSnapshot: {
            name: p.name,
            image: p.images[0] || '',
            originalPriceBdt: unitOriginal,
            sellingPriceBdt: unitSelling,
            discountPercent,
            stockQty: p.stockQty,
            sellerStoreName: p.sellerStoreName,
            codEligible: p.codEligible,
            deliveryFeeBdt: p.deliveryFeeBdt,
            freeDeliveryEligible: p.freeDeliveryEligible,
            estimatedDeliveryDays: p.estimatedDeliveryDays,
          },
        };
      })
      .filter(Boolean) as MarketplaceCartItem[];
  }

  app.get('/api/marketplace/cart', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    if (await hydrateProductsIntoStoreFromFirestore(store, { callerIdToken: auth.idToken })) {
      saveStore(store);
    }
    const items = enrichCartItems(store, store.carts[auth.uid] || []);
    res.json({ ok: true, items });
  });

  app.post('/api/marketplace/cart', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const productId = safeStr(req.body?.productId, 80);
    const quantity = Math.max(1, Math.min(50, Math.floor(Number(req.body?.quantity || 1))));
    const selectedVariants: Record<string, string> = {};
    if (req.body?.selectedVariants && typeof req.body.selectedVariants === 'object') {
      for (const [k, v] of Object.entries(req.body.selectedVariants)) {
        selectedVariants[safeStr(k, 32)] = safeStr(v, 48);
      }
    }

    const preStore = loadStore();
    if (!preStore.products[productId]) {
      if (await hydrateProductsIntoStoreFromFirestore(preStore, { callerIdToken: auth.idToken, force: true })) {
        saveStore(preStore);
      }
    }

    await withMarketplaceLock(async () => {
      const store = loadStore();
      const product = store.products[productId];
      if (!product || product.status !== 'active') {
        res.status(404).json({ ok: false, error: 'Product is not available.' });
        return;
      }
      if (product.stockQty < 1) {
        res.status(400).json({ ok: false, error: 'This product is currently out of stock.' });
        return;
      }
      const list = store.carts[auth.uid] || [];
      const variantKey = makeCartVariantKey(selectedVariants);
      const unitSelling = roundMoney(product.sellingPriceBdt + computeVariantDelta(product, selectedVariants));
      const existing = list.find(
        (i) => i.productId === productId && makeCartVariantKey(i.selectedVariants) === variantKey
      );
      if (existing) {
        const nextQty = Math.min(product.stockQty, existing.quantity + quantity);
        existing.quantity = nextQty;
        existing.unitPriceBdt = unitSelling;
      } else {
        list.unshift({
          id: genId('ci'),
          productId,
          sellerId: product.sellerId,
          quantity: Math.min(product.stockQty, quantity),
          selectedVariants,
          unitPriceBdt: unitSelling,
          addedAtMs: Date.now(),
        });
      }
      store.carts[auth.uid] = list;
      saveStore(store);
      res.json({ ok: true, items: enrichCartItems(store, list) });
    });
  });

  app.patch('/api/marketplace/cart/:itemId', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const qty = Math.floor(Number(req.body?.quantity || 0));
    await withMarketplaceLock(async () => {
      const store = loadStore();
      let list = store.carts[auth.uid] || [];
      const idx = list.findIndex((i) => i.id === req.params.itemId);
      if (idx === -1) {
        res.status(404).json({ ok: false, error: 'Cart item not found.' });
        return;
      }
      if (qty <= 0) {
        list = list.filter((i) => i.id !== req.params.itemId);
      } else {
        const p = store.products[list[idx].productId];
        if (!p || p.status !== 'active') {
          list = list.filter((i) => i.id !== req.params.itemId);
        } else {
          list[idx].quantity = Math.min(Math.max(1, qty), p.stockQty);
        }
      }
      store.carts[auth.uid] = list;
      saveStore(store);
      res.json({ ok: true, items: enrichCartItems(store, list) });
    });
  });

  app.delete('/api/marketplace/cart/:itemId', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      store.carts[auth.uid] = (store.carts[auth.uid] || []).filter((i) => i.id !== req.params.itemId);
      saveStore(store);
      res.json({ ok: true, items: enrichCartItems(store, store.carts[auth.uid]) });
    });
  });

  app.post('/api/marketplace/coupons/validate', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const code = safeStr(req.body?.code, 40);
    const itemsRaw: Array<{ productId: string; quantity: number }> = Array.isArray(req.body?.items) ? req.body.items : [];
    const store = loadStore();
    try {
      const itemsBySeller = new Map<string, number>();
      const itemsByCategory = new Map<string, number>();
      const deliveryBySeller = new Map<string, { fee: number; freeAll: boolean }>();
      let total = 0;
      for (const row of itemsRaw) {
        const p = store.products[safeStr(row.productId, 80)];
        if (!p || p.status !== 'active') continue;
        const qty = Math.max(1, Math.min(50, Math.floor(Number(row.quantity || 1))));
        const sub = roundMoney(p.sellingPriceBdt * qty);
        itemsBySeller.set(p.sellerId, roundMoney((itemsBySeller.get(p.sellerId) || 0) + sub));
        itemsByCategory.set(p.categoryId, roundMoney((itemsByCategory.get(p.categoryId) || 0) + sub));
        const curDel = deliveryBySeller.get(p.sellerId) || { fee: 0, freeAll: true };
        curDel.fee = Math.max(curDel.fee, p.deliveryFeeBdt || store.config.defaultDeliveryFeeBdt);
        if (!p.freeDeliveryEligible) curDel.freeAll = false;
        deliveryBySeller.set(p.sellerId, curDel);
        total = roundMoney(total + sub);
      }
      let deliveryFeeTotal = 0;
      for (const [sid, d] of deliveryBySeller.entries()) {
        const sSub = itemsBySeller.get(sid) || 0;
        const waived = d.freeAll || (store.config.freeDeliveryMinOrderBdt > 0 && sSub >= store.config.freeDeliveryMinOrderBdt);
        deliveryFeeTotal = roundMoney(deliveryFeeTotal + (waived ? 0 : d.fee || store.config.defaultDeliveryFeeBdt));
      }
      const { coupon, discountBdt, appliesToDelivery } = validateAndComputeCouponDiscount(
        store,
        code,
        auth.uid,
        itemsBySeller,
        total,
        itemsByCategory,
        deliveryFeeTotal
      );
      res.json({
        ok: true,
        coupon: {
          code: coupon.code,
          title: coupon.title,
          subtitle: coupon.subtitle,
          scope: coupon.scope,
          categoryIds: coupon.categoryIds || [],
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          maxDiscountBdt: coupon.maxDiscountBdt ?? null,
        },
        discountBdt,
        appliesToDelivery,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid voucher.' });
    }
  });

  // ─── CHECKOUT & ORDER CREATION (SERVER-AUTHORITATIVE) ─────────────────────
  app.post('/api/marketplace/orders', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;

    const idempotencyKey = safeStr(req.body?.idempotencyKey, 120) || genId('idem');
    const paymentMethodRaw = safeStr(req.body?.paymentMethod, 32);
    if (paymentMethodRaw === 'nexus_bank_card') {
      res.status(400).json({
        ok: false,
        error: 'NEXUS Bank Card is not accepted in Marketplace. Please use real money gateways (bKash, Nagad, Rocket, SSLCommerz, Card, Bank Transfer, or Cash on Delivery).',
      });
      return;
    }
    const paymentMethod = paymentMethodRaw as MarketplacePaymentMethod;
    const currencyDisplay: MarketplaceCurrency = req.body?.currencyDisplay === 'USD' ? 'USD' : 'BDT';
    const couponCode = safeStr(req.body?.couponCode, 40);
    const rewardPointsToUse = Math.max(0, Math.floor(Number(req.body?.rewardPointsToUse || 0)));
    const coinsToUse = Math.max(0, Math.floor(Number(req.body?.coinsToUse || 0)));
    const affiliateRefCode = safeStr(req.body?.affiliateRefCode, 40).toUpperCase();
    const isGift = Boolean(req.body?.isGift);
    const giftRaw = req.body?.giftDetails || {};
    const externalTxId = safeStr(req.body?.externalTxId, 80);
    const senderAccount = safeStr(req.body?.senderAccount, 40);
    const proofNote = safeStr(req.body?.proofNote, 300);
    const rawItems: Array<{ productId: string; quantity: number; selectedVariants?: Record<string, string> }> =
      Array.isArray(req.body?.items) ? req.body.items : [];
    const addrRaw = req.body?.shippingAddress || {};

    if (rawItems.length === 0) {
      res.status(400).json({ ok: false, error: 'Your order contains no items.' });
      return;
    }

    const cleanBuyerSocialLinks = Array.isArray(addrRaw.socialLinks)
      ? addrRaw.socialLinks
          .slice(0, 5)
          .map((s: any) => ({
            label: safeStr(s?.label, 40),
            url: isSafeHttpUrl(safeStr(s?.url, 300)) ? safeStr(s?.url, 300) : '',
          }))
          .filter((s: { label: string; url: string }) => s.label && s.url)
      : undefined;

    const rawMessengerCandidate = safeStr(addrRaw.messengerLink || req.body?.buyerMessenger, 300);
    const safeBuyerMessenger =
      rawMessengerCandidate && isSafeHttpUrl(rawMessengerCandidate) ? rawMessengerCandidate : undefined;

    const shippingAddress: MarketplaceAddress = {
      id: safeStr(addrRaw.id, 60) || genId('addr'),
      label: safeStr(addrRaw.label, 30) || 'Home',
      recipientName: safeStr(addrRaw.recipientName, 80),
      phone: safeStr(addrRaw.phone, 24),
      alternativePhone: safeStr(addrRaw.alternativePhone, 24) || undefined,
      email: safeStr(addrRaw.email, 120) || auth.email,
      division: safeStr(addrRaw.division, 40) || 'Dhaka',
      district: safeStr(addrRaw.district, 60) || undefined,
      upazilaThana: safeStr(addrRaw.upazilaThana, 60) || undefined,
      city: safeStr(addrRaw.city, 60),
      area: safeStr(addrRaw.area, 80),
      streetAddress: safeStr(addrRaw.streetAddress, 240),
      postalCode: safeStr(addrRaw.postalCode, 16),
      deliveryInstructions: safeStr(addrRaw.deliveryInstructions, 300) || undefined,
      whatsappNumber: safeStr(addrRaw.whatsappNumber || req.body?.buyerWhatsapp, 24) || undefined,
      messengerLink: safeBuyerMessenger,
      socialLinks: cleanBuyerSocialLinks,
      country: safeStr(addrRaw.country, 60) || 'Bangladesh',
      isDefault: Boolean(addrRaw.isDefault),
    };

    const buyerAvatarRaw = safeStr(req.body?.buyerAvatar, 800_000);
    const buyerAvatarSafe = buyerAvatarRaw && isSafeMediaUrl(buyerAvatarRaw) ? buyerAvatarRaw : '';

    if (!shippingAddress.recipientName || !shippingAddress.phone || !shippingAddress.streetAddress) {
      res.status(400).json({ ok: false, error: 'Recipient name, phone number, and delivery address are required.' });
      return;
    }

    try {
      const preOrderStore = loadStore();
      const missingAnyItem = rawItems.some((item) => !preOrderStore.products[safeStr(item.productId, 80)]);
      if (missingAnyItem) {
        if (await hydrateProductsIntoStoreFromFirestore(preOrderStore, { callerIdToken: auth.idToken, force: true })) {
          saveStore(preOrderStore);
        }
      }
      const outcome = await withMarketplaceLock(async () => {
        assertBuyerNotRestricted(auth.uid);
        const store = loadStore();
        if (!store.config.enabled) {
          throw new Error(store.config.maintenanceMessage);
        }

        // Duplicate order protection
        const existingOrderId = store.idempotencyIndex[`${auth.uid}:${idempotencyKey}`];
        if (existingOrderId && store.orders[existingOrderId]) {
          return {
            duplicate: true,
            order: store.orders[existingOrderId],
            payment: store.payments[store.orders[existingOrderId].paymentId],
          };
        }

        // Verify payment gateway availability & credentials — real taka gateways only
        const gateways = computeGatewayStatuses(store.config);
        const gateway = gateways.find((g) => g.id === paymentMethod);
        if (!gateway || !gateway.enabledByAdmin) {
          throw new Error(`Payment method "${paymentMethod}" is currently disabled by Admin.`);
        }
        if (gateway.mode === 'api_ready_missing_creds') {
          const err = new Error(
            `${gateway.label} merchant credentials are not configured on the server yet. Missing: ${gateway.requiredEnvVars.join(', ')}. Please choose bKash, Nagad, Rocket, Bank Transfer, or Cash on Delivery.`
          ) as Error & { statusCode?: number; requiredEnvVars?: string[]; credentialRequired?: boolean };
          err.statusCode = 400;
          err.credentialRequired = true;
          err.requiredEnvVars = gateway.requiredEnvVars;
          throw err;
        }
        if (['bkash', 'nagad', 'rocket', 'bank_transfer', 'internet_banking'].includes(paymentMethod) && gateway.mode === 'manual_trx_review') {
          const merchantNum =
            paymentMethod === 'bkash'
              ? store.config.bkashMerchantNumber
              : paymentMethod === 'nagad'
                ? store.config.nagadMerchantNumber
                : paymentMethod === 'rocket'
                  ? store.config.rocketMerchantNumber || ''
                  : store.config.bankMerchantDetails || '';
          if (!merchantNum) {
            throw new Error(`${gateway.label} merchant details are not yet configured by Admin.`);
          }
          if (!externalTxId || externalTxId.length < 5) {
            throw new Error(`Please provide your valid ${gateway.label} Transaction Reference / TrxID to submit for Admin verification.`);
          }
          const dupTrx = Object.values(store.payments).find(
            (p) => p.method === paymentMethod && p.externalTxId?.toLowerCase() === externalTxId.toLowerCase() && p.status !== 'failed' && p.status !== 'cancelled'
          );
          if (dupTrx) {
            createFraudAlert(store, {
              severity: 'high',
              category: 'duplicate_trx',
              targetType: 'payment',
              targetId: dupTrx.paymentId,
              reportedByUid: auth.uid,
              title: `Duplicate TrxID Attempt (${gateway.label})`,
              details: `User ${auth.displayName} attempted to reuse TrxID "${externalTxId}" already linked to order ${dupTrx.orderId}.`,
            });
            saveStore(store);
            throw new Error('This Transaction ID has already been submitted for another order.');
          }
        }

        const now = Date.now();
        const activeCampaigns = Object.values(store.campaigns).filter(
          (c) => c.active && c.startsAtMs <= now && c.endsAtMs >= now
        );

        // Validate every product & stock server-side
        const groupedItems = new Map<string, { seller: MarketplaceSeller; items: MarketplaceOrderItem[]; deliveryFee: number; freeDeliveryAll: boolean; rule?: ResolvedCommissionRule }>();
        const subtotalBySeller = new Map<string, number>();
        const subtotalByCategory = new Map<string, number>();
        let itemsSubtotalBdt = 0;
        let bundleDiscountBdt = 0;

        for (const row of rawItems) {
          const product = store.products[safeStr(row.productId, 80)];
          if (!product || product.status !== 'active') {
            throw new Error('One or more items in your cart are no longer available.');
          }
          const qty = Math.max(1, Math.min(50, Math.floor(Number(row.quantity || 1))));
          if (product.stockQty < qty) {
            throw new Error(`Insufficient stock for "${product.name}". Available: ${product.stockQty}.`);
          }
          if (paymentMethod === 'cod' && !product.codEligible) {
            throw new Error(`"${product.name}" is not eligible for Cash on Delivery.`);
          }
          const seller = store.sellers[product.sellerId];
          if (!seller || (seller.status !== 'approved' && seller.status !== 'vip_grace')) {
            throw new Error(`Store "${product.sellerStoreName}" is currently unavailable.`);
          }

          for (const camp of activeCampaigns) {
            if (camp.productIds.includes(product.id) && camp.maxQuantityPerOrder > 0 && qty > camp.maxQuantityPerOrder) {
              throw new Error(`Campaign "${camp.title}" limits "${product.name}" to ${camp.maxQuantityPerOrder} per order.`);
            }
          }

          let variantDelta = 0;
          const selectedVariants: Record<string, string> = {};
          if (row.selectedVariants && typeof row.selectedVariants === 'object') {
            for (const [k, v] of Object.entries(row.selectedVariants)) {
              const sk = safeStr(k, 32);
              const sv = safeStr(v, 48);
              selectedVariants[sk] = sv;
              const match = product.variants.find((opt) => opt.type === sk && opt.value === sv);
              if (match && typeof match.priceDeltaBdt === 'number' && match.priceDeltaBdt >= 0) {
                variantDelta += match.priceDeltaBdt;
              }
            }
          }

          const unitPrice = roundMoney(product.sellingPriceBdt + variantDelta);
          const unitOrig = Math.max(unitPrice, roundMoney(product.originalPriceBdt + variantDelta));
          const discountPct = unitOrig > unitPrice ? Math.round(((unitOrig - unitPrice) / unitOrig) * 100) : 0;
          const rawLineSub = roundMoney(unitPrice * qty);
          const tierDiscount = computeBuyMoreDiscountBdt(product, unitPrice, qty);
          bundleDiscountBdt = roundMoney(bundleDiscountBdt + tierDiscount);
          const lineSub = Math.max(1, roundMoney(rawLineSub - tierDiscount));
          const commRule = resolveCommissionRule(store, seller, product, activeCampaigns);
          const { commissionPercent: commPct, commissionAmountBdt: commAmt } = computeLineCommission(lineSub, qty, commRule);
          const sellerNet = Math.max(0, roundMoney(lineSub - commAmt));

          const orderItem: MarketplaceOrderItem = {
            productId: product.id,
            name: product.name,
            categoryId: product.categoryId,
            image: product.images[0] || '',
            sku: product.sku,
            quantity: qty,
            selectedVariants,
            unitOriginalPriceBdt: unitOrig,
            unitPriceBdt: unitPrice,
            discountPercent: discountPct,
            lineSubtotalBdt: lineSub,
            commissionPercent: commPct,
            commissionAmountBdt: commAmt,
            sellerNetBdt: sellerNet,
            warrantyInfo: product.warrantyInfo,
            returnPolicyDays: product.returnPolicyDays,
          };

          const existing = groupedItems.get(seller.sellerId) || {
            seller,
            items: [],
            deliveryFee: 0,
            freeDeliveryAll: true,
            rule: commRule,
          };
          existing.items.push(orderItem);
          existing.deliveryFee = Math.max(existing.deliveryFee, product.deliveryFeeBdt || store.config.defaultDeliveryFeeBdt);
          if (!product.freeDeliveryEligible) existing.freeDeliveryAll = false;
          groupedItems.set(seller.sellerId, existing);

          subtotalBySeller.set(seller.sellerId, roundMoney((subtotalBySeller.get(seller.sellerId) || 0) + lineSub));
          subtotalByCategory.set(product.categoryId, roundMoney((subtotalByCategory.get(product.categoryId) || 0) + lineSub));
          itemsSubtotalBdt = roundMoney(itemsSubtotalBdt + lineSub);
        }

        // Delivery fee total per seller fulfillment group
        let deliveryFeeTotalBdt = 0;
        const deliveryFeeBySeller = new Map<string, number>();
        for (const [sid, grp] of groupedItems.entries()) {
          const sellerSub = subtotalBySeller.get(sid) || 0;
          const waived = grp.freeDeliveryAll || (store.config.freeDeliveryMinOrderBdt > 0 && sellerSub >= store.config.freeDeliveryMinOrderBdt);
          const fee = waived ? 0 : roundMoney(grp.deliveryFee || store.config.defaultDeliveryFeeBdt);
          deliveryFeeBySeller.set(sid, fee);
          deliveryFeeTotalBdt = roundMoney(deliveryFeeTotalBdt + fee);
        }

        // Coupon validation (supports platform, category, seller & free_delivery scopes)
        let appliedCoupon: MarketplaceCoupon | null = null;
        let couponDiscountBdt = 0;
        if (couponCode) {
          const resCoupon = validateAndComputeCouponDiscount(
            store,
            couponCode,
            auth.uid,
            subtotalBySeller,
            itemsSubtotalBdt,
            subtotalByCategory,
            deliveryFeeTotalBdt
          );
          appliedCoupon = resCoupon.coupon;
          couponDiscountBdt = resCoupon.discountBdt;
        }

        // Reward points validation
        const buyer = getOrCreateBuyer(store, auth.uid);
        let rewardDiscountBdt = 0;
        let usedRewards = 0;
        if (rewardPointsToUse > 0 && store.config.allowXpAsRealDiscount) {
          const maxPts = Math.min(rewardPointsToUse, buyer.rewardPoints);
          const maxDiscount = roundMoney(itemsSubtotalBdt * 0.25);
          const rawDiscount = roundMoney(maxPts / Math.max(1, store.config.xpPerBdtDiscount));
          rewardDiscountBdt = Math.min(rawDiscount, maxDiscount);
          usedRewards = Math.ceil(rewardDiscountBdt * Math.max(1, store.config.xpPerBdtDiscount));
        }

        // NEXUS Coins checkout discount validation
        let coinsUsed = 0;
        let coinDiscountBdt = 0;
        if (
          coinsToUse > 0 &&
          store.config.coinsEnabled !== false &&
          store.config.allowCoinCheckout !== false
        ) {
          const availableCoins = Math.max(0, Math.floor(Number(buyer.coinsBalance || 0)));
          const coinVal = Math.max(0.05, Number(store.config.coinValueBdt ?? 0.5));
          const maxPct = Math.max(1, Math.min(50, Number(store.config.maxCoinCheckoutPercent ?? 20)));
          const maxDiscBdt = roundMoney((itemsSubtotalBdt * maxPct) / 100);
          const requestedCoins = Math.min(coinsToUse, availableCoins);
          const rawDisc = roundMoney(requestedCoins * coinVal);
          coinDiscountBdt = Math.min(rawDisc, maxDiscBdt);
          coinsUsed = Math.min(availableCoins, Math.floor(coinDiscountBdt / coinVal));
          coinDiscountBdt = roundMoney(coinsUsed * coinVal);
        }

        // Gift wrapping & recipient details
        let giftWrapFeeBdt = 0;
        let giftDetails: MarketplaceOrder['giftDetails'] = null;
        if (isGift && store.config.giftCenterEnabled !== false) {
          const wrapSelected = Boolean(giftRaw.giftWrapping);
          giftWrapFeeBdt = wrapSelected ? Math.max(0, Number(store.config.giftWrapFeeBdt ?? 50)) : 0;
          giftDetails = {
            recipientName: safeStr(giftRaw.recipientName, 80) || shippingAddress.recipientName,
            recipientPhoneMasked: maskPhone(safeStr(giftRaw.recipientPhone, 24) || shippingAddress.phone),
            giftMessage: safeStr(giftRaw.giftMessage, 280),
            giftWrapping: wrapSelected,
            notifyRecipient: Boolean(giftRaw.notifyRecipient),
          };
        }

        const grandTotalBdt = Math.max(
          1,
          roundMoney(itemsSubtotalBdt + deliveryFeeTotalBdt + giftWrapFeeBdt - couponDiscountBdt - rewardDiscountBdt - coinDiscountBdt)
        );

        // COD checks
        if (paymentMethod === 'cod') {
          if (!store.config.codEnabled) throw new Error('Cash on Delivery is disabled by Admin.');
          if (grandTotalBdt < store.config.codMinOrderBdt || grandTotalBdt > store.config.codMaxOrderBdt) {
            throw new Error(`Cash on Delivery is only available for orders between ৳${store.config.codMinOrderBdt} and ৳${store.config.codMaxOrderBdt}.`);
          }
          const areaAllowed = store.config.codAllowedAreas.some(
            (a) =>
              a.toLowerCase() === shippingAddress.division.toLowerCase() ||
              a.toLowerCase() === shippingAddress.city.toLowerCase()
          );
          if (store.config.codAllowedAreas.length > 0 && !areaAllowed) {
            throw new Error(`Cash on Delivery is not yet available in ${shippingAddress.division || shippingAddress.city}.`);
          }
        }

        const orderId = `NXM-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const paymentId = genId('mpay');

        let paymentStatus: MarketplacePayment['status'] = 'pending';
        let verificationMode: MarketplacePayment['verificationMode'] = 'external_gateway';

        if (paymentMethod === 'cod') {
          paymentStatus = 'awaiting_cod_collection';
          verificationMode = 'cod_delivery_confirm';
        } else if (['bkash', 'nagad', 'rocket', 'bank_transfer', 'internet_banking'].includes(paymentMethod)) {
          paymentStatus = 'awaiting_verification';
          verificationMode = 'manual_admin_review';
        }

        // Deduct inventory atomically inside lock
        for (const grp of groupedItems.values()) {
          for (const item of grp.items) {
            const p = store.products[item.productId];
            if (p) {
              p.stockQty = Math.max(0, p.stockQty - item.quantity);
              p.soldCount += item.quantity;
              if (p.stockQty === 0) p.status = 'out_of_stock';
              p.updatedAtMs = now;
            }
          }
        }

        // Build separate seller fulfillment groups
        let commissionTotalBdt = 0;
        const fulfillmentGroups: MarketplaceFulfillmentGroup[] = [];
        for (const [sid, grp] of groupedItems.entries()) {
          const sub = subtotalBySeller.get(sid) || 0;
          const delFee = deliveryFeeBySeller.get(sid) || 0;
          const commTotal = roundMoney(grp.items.reduce((s, i) => s + i.commissionAmountBdt, 0));
          const sellerCouponDisc =
            appliedCoupon && appliedCoupon.scope === 'seller' && appliedCoupon.sellerId === sid
              ? couponDiscountBdt
              : 0;
          const platformShare =
            appliedCoupon && appliedCoupon.scope !== 'seller' && itemsSubtotalBdt > 0
              ? roundMoney((couponDiscountBdt * sub) / itemsSubtotalBdt)
              : 0;
          const sellerNet = Math.max(0, roundMoney(sub - commTotal - sellerCouponDisc));
          commissionTotalBdt = roundMoney(commissionTotalBdt + commTotal);

          const groupId = `${orderId}-${sid.slice(-4).toUpperCase()}`;
          fulfillmentGroups.push({
            groupId,
            orderId,
            sellerId: sid,
            sellerOwnerUid: grp.seller.ownerUid,
            sellerStoreName: grp.seller.storeName,
            items: grp.items,
            subtotalBdt: sub,
            deliveryFeeBdt: delFee,
            sellerCouponDiscountBdt: sellerCouponDisc,
            platformCouponShareBdt: platformShare,
            commissionTotalBdt: commTotal,
            sellerNetEarningsBdt: sellerNet,
            status: 'pending',
            deliveryMethod: 'nexus_delivery',
            trackingNumber: `NXTRK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
            codCollected: false,
            codSettled: false,
            earningsCredited: false,
            trackingEvents: [
              {
                status: 'pending',
                note:
                  paymentMethod === 'cod'
                    ? `Order placed — Cash on Delivery awaiting dispatch.${giftDetails?.giftWrapping ? ' [Gift Wrapped]' : ''}`
                    : `Order placed — ${gateway.label} TrxID submitted for Admin verification.${giftDetails?.giftWrapping ? ' [Gift Wrapped]' : ''}`,
                actorRole: 'system',
                actorUid: 'system',
                timestampMs: now,
              },
            ],
            buyerAvatar: buyerAvatarSafe || buyer.publicAvatar || undefined,
            buyerPhone: shippingAddress.phone,
            buyerEmail: shippingAddress.email || auth.email,
            buyerWhatsapp: shippingAddress.whatsappNumber || undefined,
            buyerMessenger: shippingAddress.messengerLink || undefined,
            buyerSocialLinks: shippingAddress.socialLinks || undefined,
            updatedAtMs: now,
          });
        }

        const payment: MarketplacePayment = {
          paymentId,
          orderId,
          buyerUid: auth.uid,
          buyerName: auth.displayName,
          method: paymentMethod,
          providerLabel: gateway.label,
          amountBdt: grandTotalBdt,
          amountUsd: roundMoney(grandTotalBdt / Math.max(1, store.config.exchangeRateUsdToBdt)),
          exchangeRateUsdToBdt: store.config.exchangeRateUsdToBdt,
          status: paymentStatus,
          externalTxId: externalTxId || undefined,
          senderAccount: senderAccount || undefined,
          proofNote: proofNote || undefined,
          refundedAmountBdt: 0,
          verificationMode,
          verifiedByUid: undefined,
          verifiedAtMs: null,
          createdAtMs: now,
          updatedAtMs: now,
        };

        const orderCode = generateNextOrderCode(store, now);
        const verificationToken = crypto.randomBytes(18).toString('hex');

        const order: MarketplaceOrder = {
          orderId,
          orderCode,
          verificationToken,
          buyerUid: auth.uid,
          buyerName: auth.displayName,
          buyerEmail: shippingAddress.email || auth.email,
          buyerAvatar: buyerAvatarSafe || buyer.publicAvatar || undefined,
          buyerPhone: shippingAddress.phone,
          buyerWhatsapp: shippingAddress.whatsappNumber || undefined,
          buyerMessenger: shippingAddress.messengerLink || undefined,
          buyerSocialLinks: shippingAddress.socialLinks || undefined,
          idempotencyKey,
          shippingAddress,
          currencyDisplay,
          exchangeRateUsdToBdt: store.config.exchangeRateUsdToBdt,
          itemsSubtotalBdt,
          deliveryFeeTotalBdt,
          couponCode: appliedCoupon?.code || null,
          couponDiscountBdt,
          platformDiscountBdt: appliedCoupon && appliedCoupon.scope !== 'seller' ? couponDiscountBdt : 0,
          rewardPointsUsed: usedRewards,
          rewardDiscountBdt,
          coinsUsed,
          coinDiscountBdt,
          bundleDiscountBdt,
          giftWrapFeeBdt,
          isGift: Boolean(giftDetails),
          giftDetails,
          affiliateRefCode: affiliateRefCode || null,
          grandTotalBdt,
          commissionTotalBdt,
          platformRevenueBdt: Math.max(0, roundMoney(commissionTotalBdt - (appliedCoupon && appliedCoupon.scope !== 'seller' ? couponDiscountBdt : 0))),
          paymentMethod,
          paymentStatus,
          paymentId,
          paymentReference: externalTxId || orderId,
          codCollectedAmountBdt: 0,
          status: 'pending',
          fulfillmentGroups,
          createdAtMs: now,
          updatedAtMs: now,
        };

        if (appliedCoupon) {
          appliedCoupon.usedCount += 1;
          appliedCoupon.usedByMap = appliedCoupon.usedByMap || {};
          appliedCoupon.usedByMap[auth.uid] = (appliedCoupon.usedByMap[auth.uid] || 0) + 1;
        }

        // Deduct redeemed NEXUS Coins atomically
        if (coinsUsed > 0) {
          recordCoinTransaction(store as any, getOrCreateBuyer, {
            uid: auth.uid,
            userName: auth.displayName,
            type: 'checkout_spend',
            amount: -coinsUsed,
            description: `Redeemed ${coinsUsed} Coins for ৳${coinDiscountBdt} off on ${orderId}`,
            refId: orderId,
            idempotencyKey: `spend_coins:${orderId}`,
          });
        }

        // Record Affiliate Attribution (pending until delivered & verified!)
        if (affiliateRefCode && store.config.affiliateEnabled !== false) {
          const aff = Object.values(store.affiliates).find(
            (a) => a.referralCode.toUpperCase() === affiliateRefCode && a.status === 'active'
          );
          if (aff && aff.uid !== auth.uid) {
            const pct = Math.max(1, Math.min(30, Number(store.config.affiliateCommissionPercent ?? 5)));
            const commBdt = roundMoney((itemsSubtotalBdt * pct) / 100);
            if (commBdt > 0) {
              const convId = genId('mafc');
              store.affiliateConversions[convId] = {
                id: convId,
                affiliateUid: aff.uid,
                referralCode: aff.referralCode,
                orderId,
                buyerUid: auth.uid,
                orderAmountBdt: itemsSubtotalBdt,
                commissionPercent: pct,
                commissionBdt: commBdt,
                status: 'pending',
                createdAtMs: now,
                updatedAtMs: now,
              };
              aff.totalConversions += 1;
              aff.pendingEarningsBdt = roundMoney(aff.pendingEarningsBdt + commBdt);
              aff.updatedAtMs = now;
            }
          }
        }

        // Auto-save new shipping address for faster Daraz-style repeat checkout
        if (!Array.isArray(buyer.addresses)) buyer.addresses = [];
        const existingAddrMatch = buyer.addresses.some(
          (a) =>
            a.phone.trim() === shippingAddress.phone.trim() &&
            a.streetAddress.trim().toLowerCase() === shippingAddress.streetAddress.trim().toLowerCase()
        );
        if (!existingAddrMatch && buyer.addresses.length < 10) {
          buyer.addresses.unshift({
            ...shippingAddress,
            id: shippingAddress.id === 'new' ? genId('addr') : shippingAddress.id,
            isDefault: buyer.addresses.length === 0,
          });
        }
        buyer.ordersCount += 1;
        buyer.totalSpentBdt = roundMoney(buyer.totalSpentBdt + grandTotalBdt);
        buyer.rewardPoints = Math.max(0, buyer.rewardPoints - usedRewards);
        buyer.updatedAtMs = now;

        // Variant-aware cart cleanup: keep unselected items & unselected variants safely in cart
        const orderedKeys = new Set(
          rawItems.map((i) => `${safeStr(i.productId, 80)}::${makeCartVariantKey(i.selectedVariants)}`)
        );
        store.carts[auth.uid] = (store.carts[auth.uid] || []).filter(
          (c) => !orderedKeys.has(`${c.productId}::${makeCartVariantKey(c.selectedVariants)}`)
        );

        for (const grp of fulfillmentGroups) {
          grp.courierName = grp.courierName || store.config.defaultCourierName || 'NEXUS Delivery';
          grp.shippingLabelCode = grp.shippingLabelCode || `LBL-${grp.groupId.slice(-8).toUpperCase()}`;
          grp.packingSlipCode = grp.packingSlipCode || `PK-${grp.groupId.slice(-8).toUpperCase()}`;
          grp.estimatedDeliveryMs = grp.estimatedDeliveryMs || now + 4 * 86400_000;
          grp.statusHistory = grp.statusHistory || [
            {
              toStatus: grp.status,
              note: 'Order placed.',
              actorRole: 'buyer',
              actorUid: auth.uid,
              atMs: now,
            },
          ];
        }

        store.orders[orderId] = order;
        store.payments[paymentId] = payment;
        store.idempotencyIndex[`${auth.uid}:${idempotencyKey}`] = orderId;
        buildImmutableInvoice(store, order);
        for (const grp of fulfillmentGroups) {
          const rule = groupedItems.get(grp.sellerId)?.rule;
          syncOrderCommissionLifecycle(store, order, grp, auth.uid, { ruleOverride: rule });
        }

        pushAudit(store, {
          actorUid: auth.uid,
          actorEmail: auth.email,
          actorRole: 'buyer',
          action: 'order_created',
          targetType: 'order',
          targetId: orderId,
          details: `Order ৳${grandTotalBdt} via ${paymentMethod} (${paymentStatus}) across ${fulfillmentGroups.length} seller group(s).`,
        });

        saveStore(store);
        recordOrderPlacedEvent({
          uid: auth.uid,
          displayName: auth.displayName,
          email: shippingAddress.email || auth.email,
          avatarUrl: order.buyerAvatar,
        });

        safeNotify({
          targetUid: auth.uid,
          eventType: 'marketplace_order_placed',
          title: `Order Placed · ${orderId}`,
          message: `Total ৳${grandTotalBdt} via ${gateway.label}. Status: ${paymentStatus.replace(/_/g, ' ')}.`,
          idToken: auth.idToken,
          dedupeKey: `mkt_order_${orderId}_buyer`,
        });
        for (const grp of fulfillmentGroups) {
          safeNotify({
            targetUid: grp.sellerOwnerUid,
            eventType: 'marketplace_new_seller_order',
            title: `New Store Order · ${grp.groupId}`,
            message: `Received ${grp.items.length} item(s) totaling ৳${grp.subtotalBdt} for ${grp.sellerStoreName}.`,
            priority: 'high',
            dedupeKey: `mkt_order_${grp.groupId}_seller`,
          });
        }

        return { duplicate: false, order, payment };
      });

      res.json({ ok: true, ...outcome });
    } catch (err: any) {
      res.status(err?.statusCode || 400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to place order.',
        code: err?.code,
        restrictedUntilMs: err?.restrictedUntilMs ?? null,
        canAppeal: Boolean(err?.canAppeal),
        eligibleCancellationCount: err?.eligibleCancellationCount,
        threshold: err?.threshold,
        credentialRequired: Boolean(err?.credentialRequired),
        requiredEnvVars: err?.requiredEnvVars || [],
      });
    }
  });

  app.get('/api/marketplace/orders/my', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const orders = Object.values(store.orders)
      .filter((o) => o.buyerUid === auth.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ ok: true, orders });
  });

  app.post('/api/marketplace/orders/:orderId/cancel', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const reason = safeStr(req.body?.reason, 300);
    const reasonCategory = safeStr(req.body?.reasonCategory, 48);
    if (!reason || reason.trim().length < 3) {
      res.status(400).json({ ok: false, error: 'A cancellation reason is required.' });
      return;
    }
    try {
      let notifyTargets: Array<{ uid: string; groupId: string; orderId: string; buyerName: string }> = [];
      let refundCount = 0;
      await withMarketplaceLock(async () => {
        const store = loadStore();
        const order = store.orders[req.params.orderId];
        if (!order || order.buyerUid !== auth.uid) throw new Error('Order not found.');
        if (!['pending', 'confirmed', 'pending_payment', 'payment_verification', 'processing', 'packaging'].includes(order.status)) {
          throw new Error('Only pending or unshipped orders can be cancelled directly. Please submit a return request for shipped orders.');
        }
        const windowHours = Math.max(1, Number(store.config.cancellationWindowHours || 24));
        if (Date.now() - order.createdAtMs > windowHours * 3600_000) {
          throw new Error(`Cancellation window (${windowHours}h) has expired. Please request a return or contact support.`);
        }
        const now = Date.now();
        for (const grp of order.fulfillmentGroups) {
          if (['shipped', 'out_for_delivery', 'delivered', 'returned'].includes(grp.status)) {
            throw new Error('One or more packages have already shipped. Cancel eligible packages individually or request a return.');
          }
          if (grp.status === 'cancelled') continue;
          grp.status = 'cancelled';
          grp.cancelReason = reason;
          grp.cancelledAtMs = now;
          grp.trackingEvents.push({
            status: 'cancelled',
            note: reason,
            actorRole: 'buyer',
            actorUid: auth.uid,
            timestampMs: now,
          });
          grp.updatedAtMs = now;
          for (const item of grp.items) {
            const p = store.products[item.productId];
            if (p) {
              p.stockQty += item.quantity;
              p.soldCount = Math.max(0, p.soldCount - item.quantity);
              if (p.status === 'out_of_stock' && p.stockQty > 0) p.status = 'active';
              p.updatedAtMs = now;
            }
          }
          if (order.paymentStatus === 'paid' || order.paymentStatus === 'partially_refunded') {
            const existingRef = Object.values(store.refunds).find(
              (r) => r.groupId === grp.groupId && ['pending', 'processing', 'refunded'].includes(r.status)
            );
            if (!existingRef) {
              const refId = genId('mref');
              store.refunds[refId] = {
                refundId: refId,
                orderId: order.orderId,
                groupId: grp.groupId,
                paymentId: order.paymentId,
                buyerUid: order.buyerUid,
                buyerName: order.buyerName,
                sellerId: grp.sellerId,
                paymentMethod: order.paymentMethod,
                amountBdt: roundMoney(grp.subtotalBdt + grp.deliveryFeeBdt),
                status: 'pending',
                reason,
                source: 'cancellation',
                createdAtMs: now,
                updatedAtMs: now,
              };
              refundCount += 1;
            }
          }
          notifyTargets.push({
            uid: grp.sellerOwnerUid,
            groupId: grp.groupId,
            orderId: order.orderId,
            buyerName: order.buyerName,
          });
        }
        order.status = 'cancelled';
        order.cancelReason = reason;
        order.updatedAtMs = now;

        const payment = store.payments[order.paymentId];
        if (payment && payment.status === 'awaiting_cod_collection') {
          payment.status = 'cancelled';
          order.paymentStatus = 'cancelled';
        }
        for (const grp of order.fulfillmentGroups) {
          syncOrderCommissionLifecycle(store, order, grp, auth.uid);
        }
        revokeAffiliateConversionIfAny(store as any, order.orderId, reason);

        pushAudit(store, {
          actorUid: auth.uid,
          actorEmail: auth.email,
          actorRole: 'buyer',
          action: 'order_cancelled',
          targetType: 'order',
          targetId: order.orderId,
          details: reason,
        });
        saveStore(store);
      });
      const cancelTrack = recordOrderCancellationEvent({
        uid: auth.uid,
        displayName: auth.displayName,
        email: auth.email,
        orderId: req.params.orderId,
        reason,
        reasonCategory: reasonCategory || undefined,
        actorRole: 'buyer',
        onRestrictNotify: (info) => {
          safeNotify({
            targetUid: info.uid,
            eventType: 'marketplace_account_protection_update',
            title: 'Ordering Temporarily Restricted',
            message: `Your account was automatically restricted from new orders after ${info.eligibleCount} cancellations (limit: ${info.threshold}). You can still browse or appeal in Marketplace.`,
            priority: 'high',
            dedupeKey: `mkt_restrict_${info.uid}_${info.eligibleCount}`,
          });
        },
      });
      for (const t of notifyTargets) {
        safeNotify({
          targetUid: t.uid,
          eventType: 'marketplace_order_cancelled',
          title: `Order Cancelled · ${t.orderId}`,
          message: `${t.buyerName} cancelled package ${t.groupId}: ${reason}`,
          dedupeKey: `mkt_cancel_${t.groupId}`,
        });
      }
      safeNotify({
        targetUid: auth.uid,
        eventType: 'marketplace_order_cancelled',
        title: `Order Cancelled · ${req.params.orderId}`,
        message: refundCount > 0
          ? `Your order was cancelled (${reason}). A refund has been queued for processing.`
          : `Your order was cancelled (${reason}).`,
        dedupeKey: `mkt_cancel_buyer_${req.params.orderId}`,
      });
      res.json({
        ok: true,
        refundsQueued: refundCount,
        countedAgainstBuyer: cancelTrack.countsAgainstBuyer,
        exemptReason: cancelTrack.exemptReason,
        autoRestricted: cancelTrack.autoRestrictedNow,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to cancel order.' });
    }
  });

  // ─── VERIFIED PURCHASE REVIEWS ────────────────────────────────────────────
  function recomputeProductAndSellerRatings(store: PersistedMarketplaceStore, productId: string): void {
    const product = store.products[productId];
    if (!product) return;
    const prodRevs = Object.values(store.reviews).filter(
      (r) => r.productId === productId && r.status === 'published'
    );
    product.reviewCount = prodRevs.length;
    product.ratingAvg =
      prodRevs.length > 0
        ? roundMoney(prodRevs.reduce((s, r) => s + r.rating, 0) / prodRevs.length)
        : 0;
    const seller = store.sellers[product.sellerId];
    if (seller) {
      const sRevs = Object.values(store.reviews).filter(
        (r) => r.sellerId === seller.sellerId && r.status === 'published'
      );
      seller.ratingCount = sRevs.length;
      seller.ratingAvg =
        sRevs.length > 0
          ? roundMoney(sRevs.reduce((s, r) => s + r.rating, 0) / sRevs.length)
          : 0;
    }
  }

  app.post('/api/marketplace/reviews', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const productId = safeStr(req.body?.productId, 80);
    const orderId = safeStr(req.body?.orderId, 80);
    const rating = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating || 0))));
    const qualityRating = req.body?.qualityRating !== undefined
      ? Math.max(1, Math.min(5, Math.round(Number(req.body.qualityRating))))
      : undefined;
    const packagingRating = req.body?.packagingRating !== undefined
      ? Math.max(1, Math.min(5, Math.round(Number(req.body.packagingRating))))
      : undefined;
    const deliveryRating = req.body?.deliveryRating !== undefined
      ? Math.max(1, Math.min(5, Math.round(Number(req.body.deliveryRating))))
      : undefined;
    const title = safeStr(req.body?.title, 100);
    const comment = safeStr(req.body?.comment, 1000);
    const photos = (Array.isArray(req.body?.photos) ? req.body.photos : [])
      .map((u: unknown) => safeStr(u, 800_000))
      .filter(isSafeMediaUrl)
      .slice(0, 6);
    const videos = (Array.isArray(req.body?.videos) ? req.body.videos : [])
      .map((u: unknown) => safeStr(u, 1024))
      .filter(isSafeMediaUrl)
      .slice(0, 2);
    const buyerAvatarRaw = safeStr(req.body?.buyerAvatar, 800_000);
    const buyerAvatar = buyerAvatarRaw && isSafeMediaUrl(buyerAvatarRaw) ? buyerAvatarRaw : undefined;

    if (!comment || rating < 1) {
      res.status(400).json({ ok: false, error: 'Rating and review text are required.' });
      return;
    }

    await withMarketplaceLock(async () => {
      const store = loadStore();
      const order = store.orders[orderId];
      if (!order || order.buyerUid !== auth.uid) {
        res.status(403).json({ ok: false, error: 'Verified purchase required: order not found.' });
        return;
      }
      const boughtItem = order.fulfillmentGroups.some(
        (g) => g.status === 'delivered' && g.items.some((i) => i.productId === productId)
      );
      if (!boughtItem) {
        res.status(403).json({
          ok: false,
          error: 'Only customers with a delivered order containing this product can submit a review.',
        });
        return;
      }
      const dup = Object.values(store.reviews).find(
        (r) =>
          r.buyerUid === auth.uid &&
          r.productId === productId &&
          r.orderId === orderId &&
          r.status !== 'removed'
      );
      if (dup) {
        res.status(400).json({ ok: false, error: 'You already reviewed this product for this order.' });
        return;
      }
      const product = store.products[productId];
      if (!product) {
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }

      const review: MarketplaceReview = {
        id: genId('mrev'),
        productId,
        sellerId: product.sellerId,
        orderId,
        buyerUid: auth.uid,
        buyerName: auth.displayName,
        buyerAvatar: buyerAvatar || order.buyerAvatar || store.buyers[auth.uid]?.publicAvatar,
        rating,
        qualityRating,
        packagingRating,
        deliveryRating,
        title,
        comment,
        photos,
        videos,
        verifiedPurchase: true,
        helpfulCount: 0,
        helpfulUids: [],
        reportedCount: 0,
        reportedByUids: [],
        reportedReasons: [],
        flaggedFake: false,
        edited: false,
        status: 'published',
        createdAtMs: Date.now(),
      };
      store.reviews[review.id] = review;

      // Award verified review NEXUS Coins (idempotent per orderId+productId)
      if (store.config.coinsEnabled !== false) {
        recordCoinTransaction(store as any, getOrCreateBuyer, {
          uid: auth.uid,
          userName: auth.displayName,
          type: 'review_reward',
          amount: 5,
          description: `Verified review bonus for ${product.name}`,
          refId: review.id,
          idempotencyKey: `review_coins:${orderId}:${productId}`,
        });
      }

      recomputeProductAndSellerRatings(store, productId);
      saveStore(store);
      res.json({ ok: true, review });
    });
  });

  app.patch('/api/marketplace/reviews/:id', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const review = store.reviews[req.params.id];
      if (!review || review.status === 'removed') {
        res.status(404).json({ ok: false, error: 'Review not found.' });
        return;
      }
      if (review.buyerUid !== auth.uid) {
        res.status(403).json({ ok: false, error: 'Only the reviewing buyer can edit this review.' });
        return;
      }
      if (req.body?.rating !== undefined) {
        review.rating = Math.max(1, Math.min(5, Math.round(Number(req.body.rating))));
      }
      if (req.body?.qualityRating !== undefined) {
        review.qualityRating = Math.max(1, Math.min(5, Math.round(Number(req.body.qualityRating))));
      }
      if (req.body?.packagingRating !== undefined) {
        review.packagingRating = Math.max(1, Math.min(5, Math.round(Number(req.body.packagingRating))));
      }
      if (req.body?.deliveryRating !== undefined) {
        review.deliveryRating = Math.max(1, Math.min(5, Math.round(Number(req.body.deliveryRating))));
      }
      if (typeof req.body?.title === 'string') {
        review.title = safeStr(req.body.title, 100);
      }
      if (typeof req.body?.comment === 'string') {
        const cleanComment = safeStr(req.body.comment, 1000);
        if (!cleanComment) {
          res.status(400).json({ ok: false, error: 'Review comment cannot be empty.' });
          return;
        }
        review.comment = cleanComment;
      }
      if (Array.isArray(req.body?.photos)) {
        review.photos = req.body.photos.map((u: unknown) => safeStr(u, 800_000)).filter(isSafeMediaUrl).slice(0, 6);
      }
      if (Array.isArray(req.body?.videos)) {
        review.videos = req.body.videos.map((u: unknown) => safeStr(u, 1024)).filter(isSafeMediaUrl).slice(0, 2);
      }
      review.edited = true;
      review.updatedAtMs = Date.now();
      recomputeProductAndSellerRatings(store, review.productId);
      saveStore(store);
      res.json({ ok: true, review });
    });
  });

  app.delete('/api/marketplace/reviews/:id', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const review = store.reviews[req.params.id];
      if (!review || review.status === 'removed') {
        res.status(404).json({ ok: false, error: 'Review not found.' });
        return;
      }
      if (review.buyerUid !== auth.uid && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Sellers cannot delete customer reviews. Only the author or Admin can remove a review.' });
        return;
      }
      const prodId = review.productId;
      delete store.reviews[req.params.id];
      recomputeProductAndSellerRatings(store, prodId);
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: isAdmin && review.buyerUid !== auth.uid ? 'admin' : 'buyer',
        action: 'review_deleted',
        targetType: 'review',
        targetId: req.params.id,
        details: `Deleted review on product ${prodId}.`,
      });
      saveStore(store);
      res.json({ ok: true });
    });
  });

  app.post('/api/marketplace/reviews/:id/helpful', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const r = store.reviews[req.params.id];
      if (!r) {
        res.status(404).json({ ok: false, error: 'Review not found.' });
        return;
      }
      if (!r.helpfulUids.includes(auth.uid)) {
        r.helpfulUids.push(auth.uid);
        r.helpfulCount = r.helpfulUids.length;
        saveStore(store);
      }
      res.json({ ok: true, helpfulCount: r.helpfulCount });
    });
  });

  app.post('/api/marketplace/reviews/:id/report', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const reason = safeStr(req.body?.reason, 240);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const r = store.reviews[req.params.id];
      if (!r) {
        res.status(404).json({ ok: false, error: 'Review not found.' });
        return;
      }
      r.reportedByUids = r.reportedByUids || [];
      if (!r.reportedByUids.includes(auth.uid)) {
        r.reportedByUids.push(auth.uid);
        r.reportedCount = r.reportedByUids.length;
      }
      if (reason) {
        r.reportedReasons = r.reportedReasons || [];
        if (r.reportedReasons.length < 15) r.reportedReasons.push(reason);
      }
      if (r.reportedCount >= 1) r.flaggedFake = true;
      saveStore(store);
      res.json({ ok: true, reportedCount: r.reportedCount });
    });
  });

  app.post('/api/marketplace/seller/reviews/:id/reply', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const replyText = safeStr(req.body?.replyText, 1000);
    if (!replyText) {
      res.status(400).json({ ok: false, error: 'Reply text is required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = Object.values(store.sellers).find((s) => s.ownerUid === auth.uid && (s.status === 'approved' || (s.status as string) === 'active'));
      if (!seller) {
        res.status(403).json({ ok: false, error: 'Active seller account required.' });
        return;
      }
      const review = store.reviews[req.params.id];
      if (!review || review.sellerId !== seller.sellerId) {
        res.status(403).json({ ok: false, error: 'Review not found or does not belong to your store.' });
        return;
      }
      review.sellerReply = replyText;
      review.sellerRepliedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, review });
    });
  });

  // ─── RETURNS, REFUNDS & DISPUTES ──────────────────────────────────────────
  app.post('/api/marketplace/disputes', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const orderId = safeStr(req.body?.orderId, 80);
    const groupId = safeStr(req.body?.groupId, 80);
    const productId = safeStr(req.body?.productId, 80);
    const type = safeStr(req.body?.type, 32) as MarketplaceDispute['type'];
    const reason = safeStr(req.body?.reason, 1000);
    const evidenceImages = (Array.isArray(req.body?.evidenceImages) ? req.body.evidenceImages : [])
      .map((u: unknown) => safeStr(u, 800_000))
      .filter(isSafeMediaUrl)
      .slice(0, 5);

    if (!orderId || !reason) {
      res.status(400).json({ ok: false, error: 'Order ID and detailed reason are required.' });
      return;
    }

    await withMarketplaceLock(async () => {
      const store = loadStore();
      const order = store.orders[orderId];
      if (!order || order.buyerUid !== auth.uid) {
        res.status(404).json({ ok: false, error: 'Order not found.' });
        return;
      }
      const group = order.fulfillmentGroups.find((g) => g.groupId === groupId) || order.fulfillmentGroups[0];
      const item = group?.items.find((i) => i.productId === productId) || group?.items[0];
      if (!group || !item) {
        res.status(404).json({ ok: false, error: 'Order item not found.' });
        return;
      }
      const now = Date.now();
      const dispute: MarketplaceDispute = {
        id: genId('mdisp'),
        orderId: order.orderId,
        groupId: group.groupId,
        productId: item.productId,
        productName: item.name,
        buyerUid: auth.uid,
        buyerName: auth.displayName,
        sellerId: group.sellerId,
        sellerStoreName: group.sellerStoreName,
        type: ['return', 'refund', 'damaged', 'wrong_item', 'missing_item', 'cod_issue'].includes(type) ? type : 'return',
        reason,
        evidenceImages,
        requestedAmountBdt: item.lineSubtotalBdt,
        status: 'open',
        auditHistory: [
          {
            action: 'dispute_opened',
            actorUid: auth.uid,
            actorRole: 'buyer',
            note: reason,
            atMs: now,
          },
        ],
        createdAtMs: now,
        updatedAtMs: now,
      };
      group.status = 'return_requested';
      group.updatedAtMs = now;
      order.status = recomputeParentOrderStatus(order);
      order.updatedAtMs = now;
      store.disputes[dispute.id] = dispute;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'buyer',
        action: 'dispute_opened',
        targetType: 'dispute',
        targetId: dispute.id,
        details: `${dispute.type} on ${order.orderId}: ${reason.slice(0, 120)}`,
      });
      saveStore(store);
      safeNotify({
        targetUid: group.sellerOwnerUid,
        eventType: 'marketplace_dispute_opened',
        title: `Return/Refund Request · ${order.orderId}`,
        message: `${auth.displayName} requested ${dispute.type} for "${item.name}".`,
        priority: 'high',
        dedupeKey: `mkt_disp_${dispute.id}`,
      });
      res.json({ ok: true, dispute });
    });
  });

  // ─── SEPARATE BUYER & SELLER ACCOUNT SYSTEM + APPLICATIONS ────────────────
  app.get('/api/marketplace/account/summary', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const planId = await resolveUserPlanId(auth.uid, auth.email, auth.idToken);
    const isVip = isAdmin || planId === 'vip';
    const store = loadStore();
    const buyer = getOrCreateBuyer(store, auth.uid);
    if (auth.email && !buyer.email) buyer.email = auth.email;
    if (auth.displayName && !buyer.displayName) buyer.displayName = auth.displayName;
    const seller = findSellerByOwnerUid(store, auth.uid) || null;
    if (!buyer.phone && seller?.phone) buyer.phone = seller.phone;
    const application = findLatestApplicationByUid(store, auth.uid);
    const mailStatus = getAuthMailStatus();
    saveStore(store);

    res.json({
      ok: true,
      uid: auth.uid,
      email: auth.email,
      emailVerified: auth.emailVerified,
      planId,
      isVip,
      isAdmin,
      roles: computeUserRoles(store, auth.uid, isAdmin),
      buyer: {
        uid: buyer.uid,
        displayName: buyer.displayName || auth.displayName,
        email: buyer.email || auth.email,
        phone: buyer.phone || '',
        authProvider: buyer.authProvider || 'email',
        ordersCount: buyer.ordersCount,
        rewardPoints: buyer.rewardPoints,
        wishlistCount: buyer.wishlistProductIds.length,
        followedStoresCount: buyer.followedSellerIds.length,
      },
      seller,
      application,
      policies: {
        sellerRegistrationEnabled: store.config.sellerRegistrationEnabled === true,
        sellerRegistrationOpenedEpoch: store.config.sellerRegistrationOpenedEpoch || 0,
        nexusCourierEnabled: store.config.nexusCourierEnabled !== false,
        sellersOwnCourierEnabled: store.config.sellersOwnCourierEnabled !== false,
        requireVipForSeller: store.config.requireVipForSeller === true,
        requireVerifiedEmailForSeller: store.config.requireVerifiedEmailForSeller !== false,
        allowRejectedSellerResubmit: store.config.allowRejectedSellerResubmit !== false,
      },
      emailService: {
        configured: mailStatus.emailTransportConfigured,
        provider: mailStatus.provider,
      },
    });
  });

  app.get('/api/marketplace/seller/applications/my', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const applications = Object.values(store.sellerApplications || {})
      .filter((a) => a.applicantUid === auth.uid)
      .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
    res.json({
      ok: true,
      application: applications[0] || null,
      history: applications,
    });
  });

  app.post('/api/marketplace/seller/applications', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const storeCheck = loadStore();
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const isDraft = req.body?.action === 'draft' || req.body?.saveAsDraft === true;

    if (storeCheck.config.sellerRegistrationEnabled !== true && !isAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Seller registration is currently closed by Administration. It will be opened soon.',
        sellerRegistrationClosed: true,
      });
      return;
    }

    const requireVerifiedEmail = storeCheck.config.requireVerifiedEmailForSeller !== false;
    const requireVip = storeCheck.config.requireVipForSeller === true;
    const allowResubmit = storeCheck.config.allowRejectedSellerResubmit !== false;

    if (!isDraft && requireVerifiedEmail && !auth.emailVerified && !isAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Please verify your Gmail/email address before submitting a seller application.',
        emailVerificationRequired: true,
      });
      return;
    }

    const planId = await resolveUserPlanId(auth.uid, auth.email, auth.idToken);
    const isVip = isAdmin || planId === 'vip';
    if (!isDraft && requireVip && !isVip) {
      res.status(403).json({
        ok: false,
        error: 'An active VIP subscription is required to apply as a seller (per Admin settings).',
        vipRequired: true,
        currentPlan: planId,
      });
      return;
    }

    const ownerName = safeStr(req.body?.ownerName, 80) || auth.displayName;
    const rawPhone = safeStr(req.body?.phone, 28);
    const phone = normalizePhoneSafe(rawPhone);
    const storeName = safeStr(req.body?.storeName, 80);
    const storeCategory = safeStr(req.body?.storeCategory, 60) || 'electronics';
    const storeDescription = safeStr(req.body?.storeDescription, 1200);
    const storeAddress = safeStr(req.body?.storeAddress, 240);
    const city = safeStr(req.body?.city, 60);
    const logoUrl = safeStr(req.body?.logoUrl, 800_000);
    const coverUrl = safeStr(req.body?.coverUrl, 800_000);

    if (
      !isDraft &&
      (ownerName.length < 2 || !phone || storeName.length < 3 || storeDescription.length < 10 || storeAddress.length < 5)
    ) {
      res.status(400).json({
        ok: false,
        error: 'Please complete owner name, valid mobile number (7–15 digits, no OTP needed), store name (min 3 chars), description (min 10 chars), and store address.',
      });
      return;
    }
    if (rawPhone && !phone) {
      res.status(400).json({
        ok: false,
        error: 'Mobile number must contain 7–15 valid digits.',
      });
      return;
    }

    const rawDocs = Array.isArray(req.body?.verificationDocs) ? req.body.verificationDocs : [];
    const verificationDocs: MarketplaceVerificationDoc[] = rawDocs
      .slice(0, 5)
      .map((d: any, idx: number) => {
        const dataOrUrl = safeStr(d?.dataOrUrl, 900_000);
        const safeMime = safeStr(d?.mimeType, 80) || 'application/octet-stream';
        const isAllowedData = dataOrUrl.startsWith('data:image/') || dataOrUrl.startsWith('data:application/pdf');
        if (!dataOrUrl || (!isSafeMediaUrl(dataOrUrl) && !isAllowedData)) return null;
        return {
          id: safeStr(d?.id, 60) || `doc_${idx}_${Date.now()}`,
          label: safeStr(d?.label, 60) || `Document ${idx + 1}`,
          fileName: safeStr(d?.fileName, 120) || 'verification_doc',
          mimeType: safeMime,
          dataOrUrl,
          uploadedAtMs: Date.now(),
        };
      })
      .filter((d: MarketplaceVerificationDoc | null): d is MarketplaceVerificationDoc => Boolean(d));

    await withMarketplaceLock(async () => {
      const store = loadStore();
      const buyer = getOrCreateBuyer(store, auth.uid);
      if (phone) {
        buyer.phone = phone;
        buyer.mobileUpdatedAtMs = Date.now();
        buyer.phoneVerifiedOtp = false;
      }
      if (ownerName) buyer.displayName = ownerName;
      if (auth.email) buyer.email = auth.email;

      const existingSeller = findSellerByOwnerUid(store, auth.uid);
      if (existingSeller && (existingSeller.status === 'approved' || existingSeller.status === 'vip_grace')) {
        res.status(400).json({ ok: false, error: 'Your Verified Seller Account is already active.' });
        return;
      }

      const existingApp = findLatestApplicationByUid(store, auth.uid);
      if (existingApp && existingApp.status === 'PENDING') {
        res.status(409).json({
          ok: false,
          error: `You already have a pending application (${existingApp.applicationId}). Please wait for Admin review.`,
          applicationId: existingApp.applicationId,
        });
        return;
      }
      if (!isDraft && existingApp && existingApp.status === 'REJECTED' && !allowResubmit && !isAdmin) {
        res.status(403).json({
          ok: false,
          error: 'Resubmission after rejection is currently disabled by Admin settings.',
        });
        return;
      }

      const now = Date.now();
      const isInfoUpdate = Boolean(existingApp && existingApp.status === 'INFO_REQUESTED');
      const isUpdatingDraft = Boolean(existingApp && existingApp.status === 'DRAFT');
      const applicationId =
        (isInfoUpdate || isUpdatingDraft) && existingApp
          ? existingApp.applicationId
          : `APP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const nextStatus: MarketplaceSellerApplication['status'] = isDraft ? 'DRAFT' : 'PENDING';
      const appRecord: MarketplaceSellerApplication = {
        applicationId,
        applicantUid: auth.uid,
        ownerName: ownerName || existingApp?.ownerName || auth.displayName,
        registeredEmail: auth.email,
        emailVerifiedAtApply: auth.emailVerified,
        phone: phone || existingApp?.phone || buyer.phone || '',
        storeName: storeName || existingApp?.storeName || '',
        storeCategory: storeCategory || existingApp?.storeCategory || 'electronics',
        storeDescription: storeDescription || existingApp?.storeDescription || '',
        storeAddress: storeAddress || existingApp?.storeAddress || '',
        city: city || existingApp?.city || 'Dhaka',
        logoUrl: isSafeMediaUrl(logoUrl) ? logoUrl : existingApp?.logoUrl || '',
        coverUrl: isSafeMediaUrl(coverUrl) ? coverUrl : existingApp?.coverUrl || '',
        verificationDocs: verificationDocs.length > 0 ? verificationDocs : existingApp?.verificationDocs || [],
        vipVerifiedAtApply: isVip,
        status: nextStatus,
        sellerId: existingSeller?.sellerId || null,
        submittedAtMs: (isInfoUpdate || isUpdatingDraft) && existingApp ? existingApp.submittedAtMs : now,
        reviewedAtMs: null,
        reviewedByUid: null,
        reviewedByEmail: null,
        auditHistory: [
          ...((isInfoUpdate || isUpdatingDraft) && existingApp ? existingApp.auditHistory : []),
          {
            action: isDraft ? 'application_draft_saved' : isInfoUpdate ? 'info_resubmitted' : 'application_submitted',
            statusAfter: nextStatus,
            note: isDraft
              ? 'Seller application draft saved.'
              : isInfoUpdate
                ? 'Applicant submitted requested additional information.'
                : `Seller application ${applicationId} submitted for "${storeName}".`,
            actorUid: auth.uid,
            actorEmail: auth.email,
            actorRole: 'applicant',
            atMs: now,
          },
        ],
        updatedAtMs: now,
      };

      store.sellerApplications[applicationId] = appRecord;
      if (!isDraft && existingSeller && (existingSeller.status === 'rejected' || existingSeller.status === 'info_requested')) {
        existingSeller.status = 'pending';
        existingSeller.storeName = storeName;
        existingSeller.description = storeDescription;
        existingSeller.phone = phone;
        existingSeller.city = city;
        existingSeller.categories = [storeCategory];
        if (appRecord.logoUrl) existingSeller.logoUrl = appRecord.logoUrl;
        if (appRecord.coverUrl) existingSeller.coverUrl = appRecord.coverUrl;
        existingSeller.updatedAtMs = now;
      }

      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'seller',
        action: isDraft ? 'seller_app_draft_saved' : isInfoUpdate ? 'seller_app_resubmitted' : 'seller_app_submitted',
        targetType: 'seller_application',
        targetId: applicationId,
        details: `${ownerName} (${auth.email}) ${isDraft ? 'saved draft' : 'submitted'} store "${storeName}" (${storeCategory}).`,
      });
      saveStore(store);

      if (!isDraft) {
        sendMarketplaceEmailSafe({
          to: auth.email,
          subject: `NEXUS Marketplace — Seller Application Received (${applicationId})`,
          badge: 'APPLICATION PENDING',
          heading: `We received your Seller Application`,
          bodyLines: [
            `Hello ${ownerName},`,
            `Your seller application (${applicationId}) for "${storeName}" has been submitted and is now PENDING Admin review.`,
            `Your Buyer Account stays active while we review your store details and documents.`,
          ],
        });
        sendMarketplaceEmailSafe({
          to: MARKETPLACE_ADMIN_EMAIL,
          subject: `[Admin] New Seller Application: ${storeName} (${applicationId})`,
          badge: 'ADMIN REVIEW REQUIRED',
          heading: `New Seller Application Submitted`,
          bodyLines: [
            `Application ID: ${applicationId}`,
            `Applicant: ${ownerName} (${auth.email})`,
            `Store Name: ${storeName} · Category: ${storeCategory}`,
            `Email Verified: ${auth.emailVerified ? 'YES' : 'NO'} · VIP: ${isVip ? 'YES' : 'NO'}`,
            `Review this application inside Admin Panel → NEXUS Marketplace Pro → Applications.`,
          ],
        });

        safeNotify({
          targetUid: auth.uid,
          eventType: 'marketplace_seller_app_submitted',
          title: `Application Submitted · ${applicationId}`,
          message: `Your seller application for "${storeName}" is PENDING Admin review.`,
          priority: 'normal',
          dedupeKey: `mkt_app_sub_${applicationId}_${now}`,
        });
      }

      res.json({
        ok: true,
        application: appRecord,
        roles: computeUserRoles(store, auth.uid, isAdmin),
      });
    });
  });

  app.get('/api/marketplace/seller/eligibility', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const planId = await resolveUserPlanId(auth.uid, auth.email, auth.idToken);
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const isVip = isAdmin || planId === 'vip';
    const store = loadStore();
    const existingSeller = findSellerByOwnerUid(store, auth.uid) || null;
    const latestApplication = findLatestApplicationByUid(store, auth.uid);
    const requireVipForSeller = store.config.requireVipForSeller === true;
    const requireVerifiedEmailForSeller = store.config.requireVerifiedEmailForSeller !== false;
    const allowRejectedSellerResubmit = store.config.allowRejectedSellerResubmit !== false;

    if (existingSeller) {
      existingSeller.vipActiveCached = isVip;
      saveStore(store);
    }

    const emailOk = !requireVerifiedEmailForSeller || auth.emailVerified || isAdmin;
    const vipOk = !requireVipForSeller || isVip;
    const noBlockingApp =
      !latestApplication ||
      latestApplication.status === 'INFO_REQUESTED' ||
      (latestApplication.status === 'REJECTED' && allowRejectedSellerResubmit);

    res.json({
      ok: true,
      planId,
      isVip,
      email: auth.email,
      emailVerified: auth.emailVerified,
      eligibleToApply: emailOk && vipOk && !existingSeller && noBlockingApp,
      requireVipForSeller,
      requireVerifiedEmailForSeller,
      allowRejectedSellerResubmit,
      roles: computeUserRoles(store, auth.uid, isAdmin),
      seller: existingSeller,
      application: latestApplication,
      graceDays: store.config.vipExpiryGraceDays,
      restrictExpiredNewProducts: store.config.restrictExpiredVipNewProducts,
    });
  });

  app.post('/api/marketplace/seller/apply', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const storeCfg = loadStore().config;
    const planId = await resolveUserPlanId(auth.uid, auth.email, auth.idToken);
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    if (storeCfg.requireVerifiedEmailForSeller !== false && !auth.emailVerified && !isAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Please verify your Gmail/email address before applying as a seller.',
        emailVerificationRequired: true,
      });
      return;
    }
    if (storeCfg.requireVipForSeller === true && !isAdmin && planId !== 'vip') {
      res.status(403).json({
        ok: false,
        error: 'An active VIP subscription is required to apply as a NEXUS Marketplace seller.',
        vipRequired: true,
        currentPlan: planId,
      });
      return;
    }

    const storeName = safeStr(req.body?.storeName, 80);
    const description = safeStr(req.body?.description, 1000);
    const logoUrl = safeStr(req.body?.logoUrl, 800_000);
    const coverUrl = safeStr(req.body?.coverUrl, 800_000);
    const phone = safeStr(req.body?.phone, 24);
    const city = safeStr(req.body?.city, 60);
    const categories = (Array.isArray(req.body?.categories) ? req.body.categories : []).map((c: unknown) => safeStr(c, 40)).filter(Boolean);

    if (storeName.length < 3 || description.length < 10) {
      res.status(400).json({ ok: false, error: 'Store name (min 3 chars) and description (min 10 chars) are required.' });
      return;
    }

    await withMarketplaceLock(async () => {
      const store = loadStore();
      if (findSellerByOwnerUid(store, auth.uid)) {
        res.status(400).json({ ok: false, error: 'You already have a seller application or store.' });
        return;
      }
      const now = Date.now();
      const sellerId = genId('seller');
      const applicationId = `APP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const seller: MarketplaceSeller = {
        sellerId,
        ownerUid: auth.uid,
        ownerEmail: auth.email,
        ownerName: auth.displayName,
        storeName,
        storeSlug: `${slugify(storeName)}-${sellerId.slice(-4)}`,
        logoUrl: isSafeMediaUrl(logoUrl) ? logoUrl : '',
        coverUrl: isSafeMediaUrl(coverUrl) ? coverUrl : '',
        description,
        categories: categories.length ? categories : ['electronics'],
        phone,
        city,
        verifiedBadge: false,
        isOfficialStore: false,
        isFeatured: false,
        status: isAdmin ? 'approved' : 'pending',
        vipVerifiedAtApply: planId === 'vip' || isAdmin,
        vipActiveCached: planId === 'vip' || isAdmin,
        vipGraceUntilMs: null,
        customCommissionPercent: null,
        ratingAvg: 0,
        ratingCount: 0,
        totalSalesCount: 0,
        totalProductsCount: 0,
        followersCount: 0,
        responseRatePercent: 100,
        walletBalanceBdt: 0,
        pendingBalanceBdt: 0,
        totalEarnedBdt: 0,
        totalWithdrawnBdt: 0,
        appliedAtMs: now,
        approvedAtMs: isAdmin ? now : null,
        updatedAtMs: now,
      };
      if (isAdmin) seller.verifiedBadge = true;
      store.sellers[sellerId] = seller;
      store.sellerApplications[applicationId] = {
        applicationId,
        applicantUid: auth.uid,
        ownerName: auth.displayName,
        registeredEmail: auth.email,
        emailVerifiedAtApply: auth.emailVerified,
        phone,
        storeName,
        storeCategory: categories[0] || 'electronics',
        storeDescription: description,
        storeAddress: city || 'Bangladesh',
        city,
        logoUrl: seller.logoUrl,
        coverUrl: seller.coverUrl,
        verificationDocs: [],
        vipVerifiedAtApply: seller.vipVerifiedAtApply,
        status: isAdmin ? 'APPROVED' : 'PENDING',
        sellerId,
        submittedAtMs: now,
        reviewedAtMs: isAdmin ? now : null,
        reviewedByUid: isAdmin ? auth.uid : null,
        reviewedByEmail: isAdmin ? auth.email : null,
        auditHistory: [
          {
            action: 'application_submitted',
            statusAfter: isAdmin ? 'APPROVED' : 'PENDING',
            note: `Store "${storeName}" submitted via Seller Studio.`,
            actorUid: auth.uid,
            actorEmail: auth.email,
            actorRole: isAdmin ? 'admin' : 'applicant',
            atMs: now,
          },
        ],
        updatedAtMs: now,
      };
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: isAdmin ? 'admin' : 'seller',
        action: 'seller_applied',
        targetType: 'seller',
        targetId: sellerId,
        details: `Store "${storeName}" submitted (status: ${seller.status}, appId: ${applicationId}).`,
      });
      saveStore(store);
      res.json({ ok: true, seller, applicationId });
    });
  });

  app.get('/api/marketplace/seller/dashboard', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const store = loadStore();
    if (
      await hydrateProductsIntoStoreFromFirestore(store, {
        callerIdToken: auth.idToken,
        sellerOwnerUid: auth.uid,
        includeAllForAdmin: isAdmin,
        force: Object.keys(store.products).length === 0,
      })
    ) {
      saveStore(store);
    }
    const seller = findSellerByOwnerUid(store, auth.uid);
    if (!seller) {
      res.status(404).json({ ok: false, error: 'Seller profile not found.' });
      return;
    }
    const products = Object.values(store.products)
      .filter((p) => p.sellerId === seller.sellerId && p.status !== 'removed')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const fulfillmentGroups: Array<MarketplaceFulfillmentGroup & { buyerUid: string; buyerName: string; buyerEmail?: string; buyerAvatar?: string; buyerPhone?: string; buyerWhatsapp?: string; buyerMessenger?: string; buyerSocialLinks?: Array<{ label: string; url: string }>; shippingAddress: MarketplaceAddress; paymentMethod: string; paymentStatus: string; couponCode?: string | null; couponDiscountBdt?: number; grandTotalBdt?: number; orderCreatedAtMs: number; isGift?: boolean; giftDetails?: MarketplaceOrder['giftDetails'] }> = [];
    const customerMap = new Map<string, { uid: string; name: string; ordersCount: number; totalSpentBdt: number; lastOrderMs: number }>();
    for (const o of Object.values(store.orders)) {
      for (const g of o.fulfillmentGroups) {
        if (g.sellerId === seller.sellerId) {
          fulfillmentGroups.push({
            ...g,
            buyerUid: o.buyerUid,
            buyerName: o.buyerName,
            buyerEmail: g.buyerEmail || o.shippingAddress?.email || o.buyerEmail,
            buyerAvatar: g.buyerAvatar || o.buyerAvatar || store.buyers[o.buyerUid]?.publicAvatar,
            buyerPhone: g.buyerPhone || o.buyerPhone || o.shippingAddress?.phone,
            buyerWhatsapp: g.buyerWhatsapp || o.buyerWhatsapp || o.shippingAddress?.whatsappNumber,
            buyerMessenger: g.buyerMessenger || o.buyerMessenger || o.shippingAddress?.messengerLink,
            buyerSocialLinks: g.buyerSocialLinks || o.buyerSocialLinks || o.shippingAddress?.socialLinks,
            shippingAddress: o.shippingAddress,
            paymentMethod: o.paymentMethod,
            paymentStatus: o.paymentStatus,
            couponCode: o.couponCode,
            couponDiscountBdt: o.couponDiscountBdt,
            grandTotalBdt: o.grandTotalBdt,
            orderCreatedAtMs: o.createdAtMs,
            isGift: o.isGift,
            giftDetails: o.giftDetails || null,
          });
          const cur = customerMap.get(o.buyerUid) || {
            uid: o.buyerUid,
            name: o.buyerName,
            ordersCount: 0,
            totalSpentBdt: 0,
            lastOrderMs: 0,
          };
          cur.ordersCount += 1;
          cur.totalSpentBdt = roundMoney(cur.totalSpentBdt + g.subtotalBdt);
          cur.lastOrderMs = Math.max(cur.lastOrderMs, o.createdAtMs);
          customerMap.set(o.buyerUid, cur);
        }
      }
    }
    fulfillmentGroups.sort((a, b) => b.orderCreatedAtMs - a.orderCreatedAtMs);
    const customers = Array.from(customerMap.values()).sort((a, b) => b.totalSpentBdt - a.totalSpentBdt);
    const ledger = store.ledger.filter((l) => l.sellerId === seller.sellerId).slice(0, 100);
    const coupons = Object.values(store.coupons).filter((c) => c.scope === 'seller' && c.sellerId === seller.sellerId);
    const disputes = Object.values(store.disputes)
      .filter((d) => d.sellerId === seller.sellerId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const reviews = Object.values(store.reviews)
      .filter((r) => r.sellerId === seller.sellerId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    const returns = Object.values(store.returns)
      .filter((r) => r.sellerId === seller.sellerId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const pendingRevenueBdt = fulfillmentGroups
      .filter((g) => !g.earningsCredited && !['cancelled', 'refunded', 'returned'].includes(g.status))
      .reduce((s, g) => s + g.sellerNetEarningsBdt, 0);
    const totalCommissionBdt = fulfillmentGroups
      .filter((g) => !['cancelled', 'refunded', 'returned'].includes(g.status))
      .reduce((s, g) => s + (g.commissionTotalBdt || 0), 0);

    res.json({
      ok: true,
      roles: computeUserRoles(store, auth.uid, isAdmin),
      seller: { ...seller, pendingBalanceBdt: roundMoney(pendingRevenueBdt) },
      application: findLatestApplicationByUid(store, auth.uid),
      products,
      orders: fulfillmentGroups,
      customers,
      ledger,
      coupons,
      disputes,
      returns,
      reviews,
      analytics: {
        totalProducts: products.length,
        activeProducts: products.filter((p) => p.status === 'active').length,
        totalOrders: fulfillmentGroups.length,
        pendingOrders: fulfillmentGroups.filter((g) => ['pending', 'confirmed', 'processing', 'packaging', 'ready_to_ship'].includes(g.status)).length,
        deliveredOrders: fulfillmentGroups.filter((g) => g.status === 'delivered').length,
        grossRevenueBdt: roundMoney(fulfillmentGroups.filter((g) => !['cancelled', 'refunded', 'returned'].includes(g.status)).reduce((s, g) => s + g.subtotalBdt, 0)),
        totalCommissionBdt: roundMoney(totalCommissionBdt),
        netEarningsBdt: seller.totalEarnedBdt,
        pendingBalanceBdt: roundMoney(pendingRevenueBdt),
      },
    });
  });

  app.patch('/api/marketplace/seller/store', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = findSellerByOwnerUid(store, auth.uid);
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Store not found.' });
        return;
      }
      if (!isAdmin && seller.status !== 'approved' && seller.status !== 'vip_grace') {
        res.status(403).json({
          ok: false,
          error: `Store updates are restricted while store status is "${seller.status}".`,
        });
        return;
      }
      if (typeof req.body?.storeName === 'string' && req.body.storeName.trim().length >= 3) {
        seller.storeName = safeStr(req.body.storeName, 80);
      }
      if (typeof req.body?.description === 'string') seller.description = safeStr(req.body.description, 1000);
      if (typeof req.body?.phone === 'string') seller.phone = safeStr(req.body.phone, 24);
      if (typeof req.body?.city === 'string') seller.city = safeStr(req.body.city, 60);
      if (typeof req.body?.logoUrl === 'string' && (!req.body.logoUrl || isSafeMediaUrl(req.body.logoUrl))) {
        seller.logoUrl = safeStr(req.body.logoUrl, 800_000);
      }
      if (typeof req.body?.coverUrl === 'string' && (!req.body.coverUrl || isSafeMediaUrl(req.body.coverUrl))) {
        seller.coverUrl = safeStr(req.body.coverUrl, 800_000);
      }
      if (Array.isArray(req.body?.categories)) {
        seller.categories = req.body.categories.map((c: unknown) => safeStr(c, 40)).filter(Boolean);
      }
      seller.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, seller });
    });
  });

  app.post('/api/marketplace/seller/products', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const planId = await resolveUserPlanId(auth.uid, auth.email, auth.idToken);
    try {
      const requestedCategoryId = safeStr(req.body?.categoryId, 80);
      const wantsAutoCategory = !requestedCategoryId || requestedCategoryId === 'auto';
      let aiCatResult: Awaited<ReturnType<typeof classifyProductWithGemini>> | null = null;
      if (wantsAutoCategory) {
        const preSnapshot = loadStore();
        const activeCategories = (preSnapshot.config.categories || []).filter((c) => c.active);
        const firstImg = Array.isArray(req.body?.images)
          ? req.body.images.find((u: unknown) => typeof u === 'string' && u.startsWith('data:image/'))
          : undefined;
        aiCatResult = await classifyProductWithGemini(
          {
            name: safeStr(req.body?.name, 140),
            shortDescription: safeStr(req.body?.shortDescription, 400),
            fullDescription: safeStr(req.body?.fullDescription, 2500),
            brand: safeStr(req.body?.brand, 80),
            specifications: req.body?.specifications && typeof req.body.specifications === 'object' ? req.body.specifications : {},
            tags: Array.isArray(req.body?.tags) ? req.body.tags.map((t: unknown) => safeStr(t, 32)).filter(Boolean).slice(0, 15) : [],
            imageDataUrl: firstImg,
          },
          activeCategories
        );
      }

      const product = await withMarketplaceLock(async () => {
        const store = loadStore();
        const seller = findSellerByOwnerUid(store, auth.uid);
        if (!seller) throw new Error('You must have an approved seller store first.');
        seller.vipActiveCached = isAdmin || planId === 'vip';
        const perm = isSellerActiveForNewProducts(store, seller, Date.now());
        if (!perm.allowed && !isAdmin) throw new Error(perm.reason || 'Listing restricted.');
        if (!isAdmin) {
          const contactCheck = validateSellerCanPublishProducts(seller);
          if (!contactCheck.ok) throw new Error(contactCheck.reason || 'Complete your Seller Contact Information before publishing products.');
        }

        const pricing = computeDiscountMetrics(
          Number(req.body?.originalPriceBdt || req.body?.sellingPriceBdt || 0),
          Number(req.body?.sellingPriceBdt || 0)
        );
        const name = safeStr(req.body?.name, 140);
        if (name.length < 3) throw new Error('Product name must be at least 3 characters.');
        const images = (Array.isArray(req.body?.images) ? req.body.images : [])
          .map((u: unknown) => safeStr(u, 800_000))
          .filter(isSafeMediaUrl)
          .slice(0, 12);
        const requestedId = safeStr(req.body?.id, 80);
        const validRequestedId = /^[a-zA-Z0-9_-]{6,80}$/.test(requestedId) ? requestedId : '';
        if (validRequestedId && store.products[validRequestedId]) {
          return store.products[validRequestedId];
        }
        const duplicateRecent = Object.values(store.products).find(
          (existing) =>
            existing.sellerId === seller.sellerId &&
            existing.status !== 'removed' &&
            existing.name.toLowerCase() === name.toLowerCase() &&
            Date.now() - existing.createdAtMs < 15_000
        );
        if (duplicateRecent) {
          return duplicateRecent;
        }
        const stockQty = Math.max(0, Math.floor(Number(req.body?.stockQty || 0)));
        const now = Date.now();
        const suspicious = pricing.discountPercent >= store.config.priceDropInvestigationThresholdPercent;
        const status: MarketplaceProduct['status'] =
          isAdmin || !store.config.requireProductApproval
            ? stockQty === 0
              ? 'out_of_stock'
              : 'active'
            : 'pending_approval';

        const variants: MarketplaceVariantOption[] = (Array.isArray(req.body?.variants) ? req.body.variants : [])
          .slice(0, 24)
          .map((v: any) => ({
            id: safeStr(v.id, 40) || genId('var'),
            type: ['color', 'size', 'model', 'storage'].includes(v.type) ? v.type : 'custom',
            label: safeStr(v.label, 40),
            value: safeStr(v.value, 48),
            priceDeltaBdt: Math.max(0, roundMoney(Number(v.priceDeltaBdt || 0))),
            stockQty: v.stockQty !== undefined ? Math.max(0, Math.floor(Number(v.stockQty))) : undefined,
            swatchHex: safeStr(v.swatchHex, 16) || undefined,
          }))
          .filter((v: MarketplaceVariantOption) => v.value.length > 0);

        const specs: Record<string, string> = {};
        if (req.body?.specifications && typeof req.body.specifications === 'object') {
          for (const [k, v] of Object.entries(req.body.specifications).slice(0, 25)) {
            const sk = safeStr(k, 60);
            const sv = safeStr(v, 200);
            if (sk && sv) specs[sk] = sv;
          }
        }

        const existingCatIds = new Set((store.config.categories || []).map((c) => c.id));
        const finalCategoryId = wantsAutoCategory
          ? aiCatResult && aiCatResult.categoryId !== 'uncategorized' && existingCatIds.has(aiCatResult.categoryId)
            ? aiCatResult.categoryId
            : 'uncategorized'
          : requestedCategoryId === 'uncategorized' || existingCatIds.has(requestedCategoryId)
            ? requestedCategoryId
            : 'uncategorized';
        const finalSubcategory = wantsAutoCategory
          ? safeStr(aiCatResult?.subcategory || req.body?.subcategory, 80)
          : safeStr(req.body?.subcategory, 80);
        const finalSubcategoryId = slugifyCategory(finalSubcategory);
        const inputTags = (Array.isArray(req.body?.tags) ? req.body.tags : [])
          .map((t: unknown) => safeStr(t, 32))
          .filter(Boolean);
        const mergedTags = Array.from(new Set([...inputTags, ...(aiCatResult?.suggestedTags || [])])).slice(0, 20);
        const needsCategoryReview =
          finalCategoryId === 'uncategorized' || Boolean(aiCatResult?.needsReview);

        const p: MarketplaceProduct = {
          id: validRequestedId || genId('mprod'),
          sellerId: seller.sellerId,
          sellerOwnerUid: auth.uid,
          sellerStoreName: seller.storeName,
          sellerVerified: seller.verifiedBadge,
          sellerIsOfficial: seller.isOfficialStore,
          name,
          shortDescription: safeStr(req.body?.shortDescription, 400),
          fullDescription: safeStr(req.body?.fullDescription, 8000),
          images,
          videoUrl: isSafeMediaUrl(safeStr(req.body?.videoUrl, 1024)) ? safeStr(req.body?.videoUrl, 1024) : '',
          originalPriceBdt: pricing.originalPriceBdt,
          sellingPriceBdt: pricing.sellingPriceBdt,
          discountPercent: pricing.discountPercent,
          hasValidDiscount: pricing.hasValidDiscount,
          categoryId: finalCategoryId,
          subcategory: finalSubcategory,
          subcategoryId: finalSubcategoryId,
          aiCategorized: Boolean(aiCatResult?.usedAi),
          aiCategoryConfidence: aiCatResult ? aiCatResult.confidence : undefined,
          aiCategoryReason: aiCatResult ? aiCatResult.reason : undefined,
          needsCategoryReview,
          brand: safeStr(req.body?.brand, 80) || seller.storeName,
          sku: safeStr(req.body?.sku, 64) || `SKU-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          stockQty,
          soldCount: 0,
          specifications: specs,
          variants,
          warrantyInfo: safeStr(req.body?.warrantyInfo, 240),
          deliveryInfo: safeStr(req.body?.deliveryInfo, 240),
          estimatedDeliveryDays: safeStr(req.body?.estimatedDeliveryDays, 60) || '2–5 days',
          deliveryFeeBdt: Math.max(0, roundMoney(Number(req.body?.deliveryFeeBdt ?? store.config.defaultDeliveryFeeBdt))),
          freeDeliveryEligible: Boolean(req.body?.freeDeliveryEligible),
          codEligible: req.body?.codEligible !== false,
          returnPolicyDays: Math.max(0, Math.min(60, Math.floor(Number(req.body?.returnPolicyDays ?? 7)))),
          returnPolicyText: safeStr(req.body?.returnPolicyText, 320),
          tags: mergedTags,
          isNewArrival: true,
          isFlashSale: Boolean(isAdmin && req.body?.isFlashSale),
          isDailyDeal: Boolean(isAdmin && req.body?.isDailyDeal),
          isMegaSale: Boolean(isAdmin && req.body?.isMegaSale),
          isTrending: Boolean(isAdmin && req.body?.isTrending),
          isBestSeller: Boolean(isAdmin && req.body?.isBestSeller),
          isFeatured: Boolean(isAdmin && req.body?.isFeatured),
          buyMoreTiers: Array.isArray(req.body?.buyMoreTiers)
            ? req.body.buyMoreTiers
                .slice(0, 8)
                .map((t: any) => ({
                  minQty: Math.max(2, Math.min(100, Math.floor(Number(t?.minQty || 0)))),
                  discountPercent: Math.max(1, Math.min(60, roundMoney(Number(t?.discountPercent || 0)))),
                }))
                .filter((t: { minQty: number; discountPercent: number }) => t.minQty >= 2 && t.discountPercent >= 1)
                .sort((a: { minQty: number }, b: { minQty: number }) => a.minQty - b.minQty)
            : [],
          isGiftEligible: Boolean(req.body?.isGiftEligible),
          contactOverride: (() => {
            if (!req.body?.contactOverride || typeof req.body.contactOverride !== 'object') return null;
            const parsed = sanitizePublicContactInput(req.body.contactOverride);
            return parsed.ok ? { ...parsed.contact, nexusChatEnabled: req.body.contactOverride.nexusChatEnabled !== false } : null;
          })(),
          customCommissionType:
            isAdmin && (req.body?.customCommissionType === 'percent' || req.body?.customCommissionType === 'fixed_bdt')
              ? req.body.customCommissionType
              : null,
          customCommissionPercent:
            isAdmin && typeof req.body?.customCommissionPercent === 'number'
              ? Math.max(0, Math.min(60, roundMoney(req.body.customCommissionPercent)))
              : null,
          customCommissionFixedBdt:
            isAdmin && typeof req.body?.customCommissionFixedBdt === 'number'
              ? Math.max(0, Math.min(50000, roundMoney(req.body.customCommissionFixedBdt)))
              : null,
          ratingAvg: 0,
          reviewCount: 0,
          status,
          suspiciousPriceFlag: suspicious,
          suspiciousPriceReason: suspicious ? `High discount (${pricing.discountPercent}%) flagged for Admin price review.` : undefined,
          priceHistory: [
            {
              originalPriceBdt: pricing.originalPriceBdt,
              sellingPriceBdt: pricing.sellingPriceBdt,
              discountPercent: pricing.discountPercent,
              changedByUid: auth.uid,
              reason: 'Initial listing',
              changedAtMs: now,
            },
          ],
          createdAtMs: now,
          updatedAtMs: now,
        };
        store.products[p.id] = p;
        seller.totalProductsCount = Object.values(store.products).filter(
          (x) => x.sellerId === seller.sellerId && x.status !== 'removed'
        ).length;
        saveStore(store);
        return p;
      });
      void syncProductToFirestoreRest(product, auth.idToken);
      res.json({ ok: true, product });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to create product.' });
    }
  });

  app.patch('/api/marketplace/seller/products/:id', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const preStore = loadStore();
    if (!preStore.products[req.params.id]) {
      if (
        await hydrateProductsIntoStoreFromFirestore(preStore, {
          callerIdToken: auth.idToken,
          sellerOwnerUid: auth.uid,
          includeAllForAdmin: isAdmin,
          force: true,
        })
      ) {
        saveStore(preStore);
      }
    }
    try {
      const updated = await withMarketplaceLock(async () => {
        const store = loadStore();
        const p = store.products[req.params.id];
        if (!p || (p.sellerOwnerUid !== auth.uid && !isAdmin)) throw new Error('Product not found or unauthorized.');
        if (!isAdmin) {
          const seller = findSellerByOwnerUid(store, auth.uid);
          if (!seller || (seller.status !== 'approved' && seller.status !== 'vip_grace')) {
            throw new Error(`Cannot modify products while store status is "${seller?.status || 'none'}".`);
          }
        }
        const now = Date.now();
        if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 3) p.name = safeStr(req.body.name, 160);
        if (typeof req.body?.shortDescription === 'string') p.shortDescription = safeStr(req.body.shortDescription, 400);
        if (typeof req.body?.fullDescription === 'string') p.fullDescription = safeStr(req.body.fullDescription, 8000);
        if (typeof req.body?.brand === 'string') p.brand = safeStr(req.body.brand, 80);
        if (typeof req.body?.categoryId === 'string' && req.body.categoryId.trim()) {
          p.categoryId = safeStr(req.body.categoryId, 80);
          if (p.categoryId !== 'uncategorized' && req.body?.needsCategoryReview === undefined) {
            p.needsCategoryReview = false;
          }
        }
        if (typeof req.body?.subcategory === 'string') {
          p.subcategory = safeStr(req.body.subcategory, 80);
          p.subcategoryId = slugifyCategory(p.subcategory);
        }
        if (typeof req.body?.needsCategoryReview === 'boolean' && (isAdmin || p.categoryId !== 'uncategorized')) {
          p.needsCategoryReview = req.body.needsCategoryReview;
        }
        if (typeof req.body?.sku === 'string' && req.body.sku.trim()) p.sku = safeStr(req.body.sku, 64);
        if (typeof req.body?.warrantyInfo === 'string') p.warrantyInfo = safeStr(req.body.warrantyInfo, 240);
        if (typeof req.body?.deliveryInfo === 'string') p.deliveryInfo = safeStr(req.body.deliveryInfo, 240);
        if (typeof req.body?.estimatedDeliveryDays === 'string') p.estimatedDeliveryDays = safeStr(req.body.estimatedDeliveryDays, 60);
        if (typeof req.body?.videoUrl === 'string') {
          const vUrl = safeStr(req.body.videoUrl, 1024);
          p.videoUrl = isSafeMediaUrl(vUrl) ? vUrl : '';
        }
        if (typeof req.body?.freeDeliveryEligible === 'boolean') p.freeDeliveryEligible = req.body.freeDeliveryEligible;
        if (typeof req.body?.codEligible === 'boolean') p.codEligible = req.body.codEligible;
        if (typeof req.body?.isGiftEligible === 'boolean') p.isGiftEligible = req.body.isGiftEligible;
        if (req.body?.contactOverride === null) {
          p.contactOverride = null;
        } else if (req.body?.contactOverride && typeof req.body.contactOverride === 'object') {
          const parsedContact = sanitizePublicContactInput(req.body.contactOverride);
          if (!parsedContact.ok) {
            throw new Error(parsedContact.error);
          }
          p.contactOverride = {
            ...parsedContact.contact,
            nexusChatEnabled: req.body.contactOverride.nexusChatEnabled !== false,
          };
        }
        if (typeof req.body?.returnPolicyDays === 'number') {
          p.returnPolicyDays = Math.max(0, Math.min(60, Math.floor(req.body.returnPolicyDays)));
        }
        if (typeof req.body?.returnPolicyText === 'string') p.returnPolicyText = safeStr(req.body.returnPolicyText, 320);
        if (Array.isArray(req.body?.tags)) {
          p.tags = req.body.tags.map((t: unknown) => safeStr(t, 32)).filter(Boolean).slice(0, 20);
        }
        if (Array.isArray(req.body?.variants)) {
          p.variants = req.body.variants
            .slice(0, 24)
            .map((v: any) => ({
              id: safeStr(v.id, 40) || genId('var'),
              type: ['color', 'size', 'model', 'storage', 'custom'].includes(v.type) ? v.type : 'custom',
              label: safeStr(v.label, 40),
              value: safeStr(v.value, 48),
              priceDeltaBdt: Math.max(0, roundMoney(Number(v.priceDeltaBdt || 0))),
              stockQty: v.stockQty !== undefined ? Math.max(0, Math.floor(Number(v.stockQty))) : undefined,
              swatchHex: safeStr(v.swatchHex, 16) || undefined,
            }))
            .filter((v: MarketplaceVariantOption) => v.value.length > 0);
        }
        if (req.body?.specifications && typeof req.body.specifications === 'object') {
          const specs: Record<string, string> = {};
          for (const [k, v] of Object.entries(req.body.specifications).slice(0, 25)) {
            const sk = safeStr(k, 60);
            const sv = safeStr(v, 200);
            if (sk && sv) specs[sk] = sv;
          }
          p.specifications = specs;
        }
        if (Array.isArray(req.body?.buyMoreTiers)) {
          p.buyMoreTiers = req.body.buyMoreTiers
            .slice(0, 8)
            .map((t: any) => ({
              minQty: Math.max(2, Math.min(100, Math.floor(Number(t?.minQty || 0)))),
              discountPercent: Math.max(1, Math.min(60, roundMoney(Number(t?.discountPercent || 0)))),
            }))
            .filter((t: { minQty: number; discountPercent: number }) => t.minQty >= 2 && t.discountPercent >= 1)
            .sort((a: { minQty: number }, b: { minQty: number }) => a.minQty - b.minQty);
        }
        if (typeof req.body?.stockQty === 'number') {
          p.stockQty = Math.max(0, Math.floor(req.body.stockQty));
          if (p.stockQty > 0 && p.status === 'out_of_stock') p.status = 'active';
          if (p.stockQty === 0 && p.status === 'active') p.status = 'out_of_stock';
        }
        if (Array.isArray(req.body?.images)) {
          p.images = req.body.images.map((u: unknown) => safeStr(u, 800_000)).filter(isSafeMediaUrl).slice(0, 12);
        }
        if (req.body?.originalPriceBdt !== undefined || req.body?.sellingPriceBdt !== undefined) {
          const pricing = computeDiscountMetrics(
            Number(req.body?.originalPriceBdt ?? p.originalPriceBdt),
            Number(req.body?.sellingPriceBdt ?? p.sellingPriceBdt)
          );
          if (pricing.originalPriceBdt !== p.originalPriceBdt || pricing.sellingPriceBdt !== p.sellingPriceBdt) {
            p.originalPriceBdt = pricing.originalPriceBdt;
            p.sellingPriceBdt = pricing.sellingPriceBdt;
            p.discountPercent = pricing.discountPercent;
            p.hasValidDiscount = pricing.hasValidDiscount;
            const suspicious = pricing.discountPercent >= store.config.priceDropInvestigationThresholdPercent;
            p.suspiciousPriceFlag = suspicious;
            p.suspiciousPriceReason = suspicious ? `High discount (${pricing.discountPercent}%) flagged for Admin price review.` : undefined;
            p.priceHistory.unshift({
              originalPriceBdt: pricing.originalPriceBdt,
              sellingPriceBdt: pricing.sellingPriceBdt,
              discountPercent: pricing.discountPercent,
              changedByUid: auth.uid,
              reason: safeStr(req.body?.priceChangeReason, 120) || 'Seller price update',
              changedAtMs: now,
            });
            p.priceHistory = p.priceHistory.slice(0, 30);
          }
        }
        if (isAdmin) {
          if (req.body?.customCommissionType === null) {
            p.customCommissionType = null;
            p.customCommissionPercent = null;
            p.customCommissionFixedBdt = null;
          } else if (req.body?.customCommissionType === 'percent' || req.body?.customCommissionType === 'fixed_bdt') {
            p.customCommissionType = req.body.customCommissionType;
            if (typeof req.body?.customCommissionPercent === 'number') {
              p.customCommissionPercent = Math.max(0, Math.min(60, roundMoney(req.body.customCommissionPercent)));
            }
            if (typeof req.body?.customCommissionFixedBdt === 'number') {
              p.customCommissionFixedBdt = Math.max(0, Math.min(50000, roundMoney(req.body.customCommissionFixedBdt)));
            }
          }
        }
        p.updatedAtMs = now;
        saveStore(store);
        return p;
      });
      void syncProductToFirestoreRest(updated, auth.idToken);
      res.json({ ok: true, product: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to update product.' });
    }
  });

  app.delete('/api/marketplace/seller/products/:id', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const preStore = loadStore();
    if (!preStore.products[req.params.id]) {
      if (
        await hydrateProductsIntoStoreFromFirestore(preStore, {
          callerIdToken: auth.idToken,
          sellerOwnerUid: auth.uid,
          includeAllForAdmin: isAdmin,
          force: true,
        })
      ) {
        saveStore(preStore);
      }
    }
    let removedProduct: MarketplaceProduct | null = null;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const p = store.products[req.params.id];
      if (!p || (p.sellerOwnerUid !== auth.uid && !isAdmin)) {
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }
      if (!isAdmin) {
        const seller = findSellerByOwnerUid(store, auth.uid);
        if (!seller || (seller.status !== 'approved' && seller.status !== 'vip_grace')) {
          res.status(403).json({
            ok: false,
            error: `Cannot delete products while store status is "${seller?.status || 'none'}".`,
          });
          return;
        }
      }
      p.status = 'removed';
      p.updatedAtMs = Date.now();
      removedProduct = p;
      saveStore(store);
      res.json({ ok: true });
    });
    if (removedProduct) {
      void syncProductToFirestoreRest(removedProduct, auth.idToken);
    }
  });

  app.patch('/api/marketplace/seller/orders/:groupId/status', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const nextStatus = safeStr(req.body?.status, 32) as MarketplaceOrderStatus;
    const note = safeStr(req.body?.note, 300);
    const trackingNumber = safeStr(req.body?.trackingNumber, 80);
    const courierName = safeStr(req.body?.courierName, 80);
    const courierCode = safeStr(req.body?.courierCode, 40);
    const trackingUrlRaw = safeStr(req.body?.trackingUrl, 400);
    const locationName = safeStr(req.body?.locationName, 140);
    const pickupLocationName = safeStr(req.body?.pickupLocationName, 140);
    const estimatedDeliveryMsRaw = Number(req.body?.estimatedDeliveryMs || 0);
    const deliveryMethod = safeStr(req.body?.deliveryMethod, 32) as MarketplaceDeliveryMethod;
    const validStatuses: MarketplaceOrderStatus[] = [
      'confirmed',
      'cancelled',
      'processing',
      'packaging',
      'ready_to_ship',
      'pickup_scheduled',
      'shipped',
      'out_for_delivery',
      'delivered',
      'failed_delivery',
      'return_approved',
      'return_in_transit',
      'returned',
      'returned_to_seller',
    ];
    if (!validStatuses.includes(nextStatus)) {
      res.status(400).json({ ok: false, error: 'Invalid fulfillment status.' });
      return;
    }

    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = findSellerByOwnerUid(store, auth.uid);
      if (!seller && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Seller account required.' });
        return;
      }
      if (!isAdmin && seller && seller.status !== 'approved' && seller.status !== 'vip_grace') {
        res.status(403).json({
          ok: false,
          error: `Order fulfillment is blocked while store status is "${seller.status}".`,
        });
        return;
      }
      for (const order of Object.values(store.orders)) {
        const grp = order.fulfillmentGroups.find(
          (g) => g.groupId === req.params.groupId && (isAdmin || (seller && g.sellerId === seller.sellerId))
        );
        if (grp) {
          if (!isValidOrderTransition(grp.status, nextStatus, 'seller')) {
            res.status(400).json({
              ok: false,
              error: `Cannot transition package from "${grp.status.replace(/_/g, ' ')}" to "${nextStatus.replace(/_/g, ' ')}".`,
            });
            return;
          }
          const now = Date.now();
          if (trackingNumber) grp.trackingNumber = trackingNumber;
          if (courierName) grp.courierName = courierName;
          if (courierCode) grp.courierCode = courierCode;
          if (trackingUrlRaw && isSafeHttpUrl(trackingUrlRaw)) grp.trackingUrl = trackingUrlRaw;
          if (pickupLocationName) grp.pickupLocationName = pickupLocationName;
          if (estimatedDeliveryMsRaw > 0 && Number.isFinite(estimatedDeliveryMsRaw)) {
            grp.estimatedDeliveryMs = estimatedDeliveryMsRaw;
          }
          if (deliveryMethod === 'seller_delivery' || deliveryMethod === 'nexus_delivery') {
            grp.deliveryMethod = deliveryMethod;
          }
          if (nextStatus === 'cancelled' && grp.status !== 'cancelled') {
            grp.cancelReason = note || 'Rejected/cancelled by seller.';
            grp.sellerRejectedReason = note || 'Rejected by seller.';
            restoreGroupStock(store, grp);
            if (order.paymentStatus === 'paid') {
              const existingRef = Object.values(store.refunds).find(
                (r) => r.groupId === grp.groupId && ['pending', 'processing', 'refunded'].includes(r.status)
              );
              if (!existingRef) {
                const refId = genId('mref');
                store.refunds[refId] = {
                  refundId: refId,
                  orderId: order.orderId,
                  groupId: grp.groupId,
                  paymentId: order.paymentId,
                  buyerUid: order.buyerUid,
                  buyerName: order.buyerName,
                  sellerId: grp.sellerId,
                  paymentMethod: order.paymentMethod,
                  amountBdt: roundMoney(grp.subtotalBdt + grp.deliveryFeeBdt),
                  status: 'pending',
                  reason: grp.cancelReason,
                  source: 'cancellation',
                  createdAtMs: now,
                  updatedAtMs: now,
                };
              }
            }
          }
          appendGroupLifecycleEvent(grp, {
            status: nextStatus,
            note: note || `Status updated to ${nextStatus.replace(/_/g, ' ')}${courierName ? ` via ${courierName}` : ''}`,
            actorRole: 'seller',
            actorUid: auth.uid,
            locationName: locationName || (nextStatus === 'shipped' ? grp.pickupLocationName : undefined),
            source: 'manual_scan',
            courierName: grp.courierName,
            atMs: now,
          });
          if (nextStatus === 'delivered' && order.paymentMethod === 'cod' && grp.deliveryMethod === 'seller_delivery' && !grp.codCollected) {
            grp.codCollected = true;
            grp.codCollectedAtMs = now;
            order.codCollectedAmountBdt = roundMoney(order.codCollectedAmountBdt + grp.subtotalBdt + grp.deliveryFeeBdt);
            if (order.fulfillmentGroups.every((x) => x.codCollected || x.status === 'cancelled')) {
              order.paymentStatus = 'collected';
              const pay = store.payments[order.paymentId];
              if (pay) {
                pay.status = 'collected';
                pay.verifiedByUid = auth.uid;
                pay.verifiedAtMs = now;
              }
            }
          }
          creditSellerEarningsIfEligible(store, order, grp, auth.uid);
          order.status = recomputeParentOrderStatus(order);
          if (nextStatus === 'delivered') {
            creditPurchaseCoinsIfEligible(store as any, getOrCreateBuyer, order);
            approveAffiliateConversionIfAny(store as any, order);
            recordOrderCompletedEvent(order.buyerUid, order.buyerName, order.buyerEmail);
          } else if (nextStatus === 'cancelled') {
            revokeAffiliateConversionIfAny(store as any, order.orderId, 'Cancelled by seller');
            recordOrderCancellationEvent({
              uid: order.buyerUid,
              displayName: order.buyerName,
              email: order.buyerEmail,
              orderId: order.orderId,
              groupId: grp.groupId,
              reason: note || 'Cancelled by seller',
              reasonCategory: safeStr(req.body?.reasonCategory, 48) || 'seller_mistake',
              actorRole: 'seller',
            });
          }
          order.updatedAtMs = now;
          pushAudit(store, {
            actorUid: auth.uid,
            actorEmail: auth.email,
            actorRole: 'seller',
            action: `order_group_${nextStatus}`,
            targetType: 'order',
            targetId: grp.groupId,
            details: `Order ${order.orderId} sub-order ${grp.groupId} -> ${nextStatus}${trackingNumber ? ` (${trackingNumber})` : ''}`,
          });
          saveStore(store);
          safeNotify({
            targetUid: order.buyerUid,
            eventType: 'marketplace_order_status',
            title: `Order ${nextStatus.replace(/_/g, ' ')} · ${order.orderId}`,
            message: `${grp.sellerStoreName}: ${note || `Your package is now ${nextStatus.replace(/_/g, ' ')}.`}`,
            dedupeKey: `mkt_grp_${grp.groupId}_${nextStatus}`,
          });
          sendMarketplaceEmailSafe({
            to: order.buyerEmail,
            subject: `NEXUS Order Update: ${order.orderId} (${nextStatus.replace(/_/g, ' ')})`,
            badge: 'Order Update',
            heading: `Your package is now ${nextStatus.replace(/_/g, ' ')}`,
            bodyLines: [
              `Store: ${grp.sellerStoreName}`,
              `Package ID: ${grp.groupId}`,
              grp.trackingNumber ? `Tracking Number: ${grp.trackingNumber}` : 'Tracking updates will appear in your Order Center.',
              note || 'Open NEXUS Marketplace → My Orders → Track Order for the latest verified timeline.',
            ],
          });
          res.json({ ok: true, group: grp });
          return;
        }
      }
      res.status(404).json({ ok: false, error: 'Fulfillment group not found.' });
    });
  });

  app.post('/api/marketplace/seller/coupons', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = findSellerByOwnerUid(store, auth.uid);
      if (!seller || seller.status !== 'approved') {
        res.status(403).json({ ok: false, error: 'Approved store required.' });
        return;
      }
      const code = safeStr(req.body?.code, 30).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (code.length < 3) {
        res.status(400).json({ ok: false, error: 'Coupon code must be at least 3 alphanumeric characters.' });
        return;
      }
      const now = Date.now();
      const coupon: MarketplaceCoupon = {
        id: genId('mcpn'),
        code,
        title: safeStr(req.body?.title, 80) || `${seller.storeName} Offer`,
        subtitle: safeStr(req.body?.subtitle, 120) || undefined,
        badgeText: safeStr(req.body?.badgeText, 30) || 'Store Voucher',
        scope: 'seller',
        sellerId: seller.sellerId,
        discountType: req.body?.discountType === 'fixed_bdt' ? 'fixed_bdt' : 'percent',
        discountValue: Math.max(1, Number(req.body?.discountValue || 5)),
        maxDiscountBdt: req.body?.maxDiscountBdt ? Number(req.body.maxDiscountBdt) : null,
        minOrderAmountBdt: Math.max(0, Number(req.body?.minOrderAmountBdt || 0)),
        usageLimitTotal: Math.max(1, Math.floor(Number(req.body?.usageLimitTotal || 100))),
        usageLimitPerUser: Math.max(1, Math.floor(Number(req.body?.usageLimitPerUser || 1))),
        usedCount: 0,
        usedByMap: {},
        startsAtMs: now,
        endsAtMs: now + Math.max(1, Number(req.body?.durationDays || 14)) * 86400_000,
        active: true,
        collectible: true,
        accentTheme: ['orange', 'emerald', 'dark', 'purple'].includes(req.body?.accentTheme || req.body?.accentColor)
          ? (req.body.accentTheme || req.body.accentColor)
          : 'orange',
        createdByUid: auth.uid,
        createdAtMs: now,
      };
      store.coupons[coupon.id] = coupon;
      saveStore(store);
      res.json({ ok: true, coupon });
    });
  });

  app.post('/api/marketplace/seller/disputes/:id/respond', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = findSellerByOwnerUid(store, auth.uid);
      const dispute = store.disputes[req.params.id];
      if (!seller || !dispute || dispute.sellerId !== seller.sellerId) {
        res.status(404).json({ ok: false, error: 'Dispute not found.' });
        return;
      }
      const response = safeStr(req.body?.response, 1000);
      if (!response) {
        res.status(400).json({ ok: false, error: 'Response text is required.' });
        return;
      }
      const now = Date.now();
      dispute.sellerResponse = response;
      dispute.sellerRespondedAtMs = now;
      dispute.status = 'seller_responded';
      dispute.auditHistory.push({
        action: 'seller_responded',
        actorUid: auth.uid,
        actorRole: 'seller',
        note: response,
        atMs: now,
      });
      dispute.updatedAtMs = now;
      saveStore(store);
      res.json({ ok: true, dispute });
    });
  });

  // ─── DELIVERY PARTNER MODULE ──────────────────────────────────────────────
  app.post('/api/marketplace/delivery/apply', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const phone = safeStr(req.body?.phone, 24);
    const fullName = safeStr(req.body?.name, 80) || auth.displayName;
    if (fullName.length < 2 || phone.length < 8) {
      res.status(400).json({ ok: false, error: 'Full name and a valid mobile number are required.' });
      return;
    }
    const profilePhotoRaw = safeStr(req.body?.profilePhotoUrl, 800_000);
    const nidDocRaw = safeStr(req.body?.nidDocUrl, 800_000);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const existing = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid);
      if (existing) {
        res.json({ ok: true, partner: existing });
        return;
      }
      const now = Date.now();
      const payoutMethodRaw = safeStr(req.body?.payoutMethod, 24);
      const payoutMethod = ['bkash', 'nagad', 'rocket', 'bank_transfer'].includes(payoutMethodRaw)
        ? (payoutMethodRaw as MarketplaceDeliveryPartner['payoutMethod'])
        : undefined;
      const partner: MarketplaceDeliveryPartner = {
        partnerId: genId('mdp'),
        uid: auth.uid,
        name: fullName,
        phone,
        email: safeStr(req.body?.email, 120) || auth.email,
        profilePhotoUrl: profilePhotoRaw && isSafeMediaUrl(profilePhotoRaw) ? profilePhotoRaw : undefined,
        nidNumber: safeStr(req.body?.nidNumber, 40) || undefined,
        nidDocUrl: nidDocRaw && isSafeMediaUrl(nidDocRaw) ? nidDocRaw : undefined,
        presentAddress: safeStr(req.body?.presentAddress, 240) || undefined,
        permanentAddress: safeStr(req.body?.permanentAddress, 240) || undefined,
        district: safeStr(req.body?.district, 60) || undefined,
        upazila: safeStr(req.body?.upazila, 60) || undefined,
        deliveryZone: safeStr(req.body?.deliveryZone, 80) || undefined,
        emergencyContact: safeStr(req.body?.emergencyContact, 40) || undefined,
        vehicleType: ['bike', 'bicycle', 'van', 'car', 'courier_hub'].includes(req.body?.vehicleType) ? req.body.vehicleType : 'bike',
        vehicleRegNumber: safeStr(req.body?.vehicleRegNumber, 60) || undefined,
        payoutMethod,
        payoutAccount: safeStr(req.body?.payoutAccount, 120) || undefined,
        serviceAreas: (Array.isArray(req.body?.serviceAreas) ? req.body.serviceAreas : ['Dhaka']).map((a: unknown) => safeStr(a, 40)).filter(Boolean),
        feePerParcelBdt: Math.max(0, Number(req.body?.feePerParcelBdt || 60)),
        status: 'pending',
        completedDeliveries: 0,
        failedDeliveries: 0,
        codCollectedPendingBdt: 0,
        codSettledTotalBdt: 0,
        appliedAtMs: now,
        approvedAtMs: null,
        updatedAtMs: now,
      };
      store.deliveryPartners[partner.partnerId] = partner;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'delivery',
        action: 'delivery_partner_apply',
        targetType: 'delivery_partner',
        targetId: partner.partnerId,
        details: `Delivery partner application submitted by ${partner.name} (${partner.district || 'N/A'}, ${partner.vehicleType}).`,
      });
      saveStore(store);
      res.status(201).json({ ok: true, partner });
    });
  });

  app.get('/api/marketplace/delivery/my', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const partner = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid) || null;
    const assignments: Array<MarketplaceFulfillmentGroup & { shippingAddress: MarketplaceAddress; buyerName: string; paymentMethod: string; grandCollectBdt: number }> = [];
    if (partner) {
      for (const o of Object.values(store.orders)) {
        for (const g of o.fulfillmentGroups) {
          if (g.assignedDeliveryPartnerId === partner.partnerId) {
            assignments.push({
              ...g,
              shippingAddress: o.shippingAddress,
              buyerName: o.buyerName,
              paymentMethod: o.paymentMethod,
              grandCollectBdt: o.paymentMethod === 'cod' && !g.codCollected ? roundMoney(g.subtotalBdt + g.deliveryFeeBdt) : 0,
            });
          }
        }
      }
    }
    res.json({ ok: true, partner, assignments });
  });

  app.post('/api/marketplace/delivery/orders/:groupId/respond', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const decision = safeStr(req.body?.decision, 16);
    const reason = safeStr(req.body?.reason, 220);
    if (decision !== 'accept' && decision !== 'reject') {
      res.status(400).json({ ok: false, error: 'Decision must be accept or reject.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const partner = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid && d.status === 'approved');
      if (!partner) {
        res.status(403).json({ ok: false, error: 'Approved delivery partner status required.' });
        return;
      }
      for (const o of Object.values(store.orders)) {
        const g = o.fulfillmentGroups.find((x) => x.groupId === req.params.groupId && x.assignedDeliveryPartnerId === partner.partnerId);
        if (g) {
          const now = Date.now();
          if (decision === 'accept') {
            g.deliveryAccepted = true;
            g.deliveryRejectedReason = null;
            g.trackingEvents.push({
              status: g.status,
              note: `Delivery partner ${partner.name} accepted the parcel assignment.`,
              actorRole: 'delivery',
              actorUid: auth.uid,
              source: 'manual_scan',
              courierName: partner.name,
              timestampMs: now,
            });
          } else {
            g.deliveryAccepted = false;
            g.deliveryRejectedReason = reason || 'Rejected by delivery partner';
            g.assignedDeliveryPartnerId = null;
            g.assignedDeliveryPartnerName = null;
            g.assignedDeliveryPartnerPhone = null;
            g.assignedDeliveryPartnerPhoto = null;
            g.trackingEvents.push({
              status: g.status,
              note: `Assignment rejected by ${partner.name}${reason ? `: ${reason}` : ''}. Awaiting reassignment.`,
              actorRole: 'delivery',
              actorUid: auth.uid,
              source: 'manual_scan',
              timestampMs: now,
            });
          }
          g.updatedAtMs = now;
          o.updatedAtMs = now;
          saveStore(store);
          res.json({ ok: true, group: g });
          return;
        }
      }
      res.status(404).json({ ok: false, error: 'Assigned parcel not found.' });
    });
  });

  app.patch('/api/marketplace/delivery/orders/:groupId/status', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const status = safeStr(req.body?.status, 32) as MarketplaceOrderStatus;
    const codConfirmed = Boolean(req.body?.codCollected);
    const note = safeStr(req.body?.note, 260);
    const locationName = safeStr(req.body?.locationName, 140);
    const lat = req.body?.lat;
    const lng = req.body?.lng;
    const accuracyMeters = typeof req.body?.accuracyMeters === 'number' && Number.isFinite(req.body.accuracyMeters)
      ? Math.max(0, Math.round(req.body.accuracyMeters))
      : undefined;
    const confirmationRaw = req.body?.confirmation as
      | {
          customerConfirmed?: boolean;
          codAmountBdt?: number;
          deliveryNotes?: string;
          proofPhotoUrl?: string;
          otpCode?: string;
        }
      | undefined;

    const validDeliveryStatuses: MarketplaceOrderStatus[] = [
      'pickup_scheduled',
      'picked_up',
      'in_transit',
      'arrived_sorting_center',
      'departed_sorting_center',
      'arrived_destination_hub',
      'shipped',
      'out_for_delivery',
      'delivered',
      'failed_delivery',
      'customer_unavailable',
      'rescheduled',
      'return_in_transit',
      'returned',
      'returned_to_seller',
    ];
    if (!validDeliveryStatuses.includes(status)) {
      res.status(400).json({ ok: false, error: 'Invalid delivery status update.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const partner = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid && d.status === 'approved');
      if (!partner) {
        res.status(403).json({ ok: false, error: 'Approved delivery partner status required.' });
        return;
      }
      for (const o of Object.values(store.orders)) {
        const g = o.fulfillmentGroups.find((x) => x.groupId === req.params.groupId && x.assignedDeliveryPartnerId === partner.partnerId);
        if (g) {
          if (status === 'delivered' && g.status === 'delivered') {
            res.status(409).json({ ok: false, error: 'This parcel has already been marked delivered.' });
            return;
          }
          // Enforce real Delivery Confirmation Form before marking DELIVERED
          if (status === 'delivered') {
            const customerConfirmed = Boolean(confirmationRaw?.customerConfirmed);
            const proofPhotoRaw = safeStr(confirmationRaw?.proofPhotoUrl, 800_000);
            const validPhoto = Boolean(proofPhotoRaw && isSafeMediaUrl(proofPhotoRaw));
            const otpClean = safeStr(confirmationRaw?.otpCode, 12).replace(/\D/g, '');
            const validOtp = otpClean.length >= 4 && otpClean.length <= 8;
            if (!customerConfirmed) {
              res.status(400).json({ ok: false, error: 'Please confirm that the customer received the parcel.' });
              return;
            }
            if (!validPhoto && !validOtp) {
              res.status(400).json({ ok: false, error: 'Delivery proof photo or valid customer delivery OTP (4–8 digits) is required.' });
              return;
            }
            const nowConfirm = Date.now();
            const collectExpected = o.paymentMethod === 'cod' && !g.codCollected ? roundMoney(g.subtotalBdt + g.deliveryFeeBdt) : 0;
            const collectedAmt = o.paymentMethod === 'cod' ? (codConfirmed ? collectExpected : 0) : 0;
            g.deliveryConfirmation = {
              orderId: o.orderId,
              groupId: g.groupId,
              customerName: o.shippingAddress.recipientName || o.buyerName,
              customerPhone: o.shippingAddress.phone,
              deliveryAddress: `${o.shippingAddress.streetAddress}, ${o.shippingAddress.area}, ${o.shippingAddress.city}, ${o.shippingAddress.division}`,
              deliveredByPartnerId: partner.partnerId,
              deliveredByName: partner.name,
              deliveredAtMs: nowConfirm,
              paymentCollectionStatus:
                o.paymentMethod !== 'cod' ? 'prepaid' : codConfirmed ? 'cod_collected' : 'cod_pending',
              codAmountBdt: collectedAmt,
              deliveryNotes: safeStr(confirmationRaw?.deliveryNotes || note, 300) || undefined,
              customerConfirmed: true,
              proofType: validPhoto && validOtp ? 'photo_and_otp' : validPhoto ? 'photo' : 'otp',
              proofPhotoUrl: validPhoto ? proofPhotoRaw : null,
              otpVerified: validOtp,
              otpCodeMasked: validOtp ? `****${otpClean.slice(-2)}` : null,
            };
          }

          const now = Date.now();
          const hasCoords = isValidCoordinate(lat, lng);
          appendGroupLifecycleEvent(g, {
            status,
            note: safeStr(confirmationRaw?.deliveryNotes || note, 260) || `Delivery partner update: ${status.replace(/_/g, ' ')}`,
            actorRole: 'delivery',
            actorUid: auth.uid,
            locationName: locationName || undefined,
            lat: hasCoords ? lat : undefined,
            lng: hasCoords ? lng : undefined,
            accuracyMeters: hasCoords ? accuracyMeters : undefined,
            source: hasCoords ? 'gps' : 'manual_scan',
            courierName: partner.name,
            atMs: now,
          });
          if (status === 'delivered') {
            partner.completedDeliveries += 1;
            if (o.paymentMethod === 'cod' && codConfirmed && !g.codCollected) {
              const collectAmt = roundMoney(g.subtotalBdt + g.deliveryFeeBdt);
              g.codCollected = true;
              g.codCollectedAtMs = now;
              partner.codCollectedPendingBdt = roundMoney(partner.codCollectedPendingBdt + collectAmt);
              o.codCollectedAmountBdt = roundMoney(o.codCollectedAmountBdt + collectAmt);
              pushLedger(store, {
                sellerId: g.sellerId,
                orderId: o.orderId,
                groupId: g.groupId,
                type: 'cod_collection',
                amountBdt: collectAmt,
                netEffectBdt: collectAmt,
                description: `COD cash collected by ${partner.name} for ${g.groupId}`,
                actorUid: auth.uid,
              });
              if (o.fulfillmentGroups.every((x) => x.codCollected || x.status === 'cancelled')) {
                o.paymentStatus = 'collected';
                const p = store.payments[o.paymentId];
                if (p) {
                  p.status = 'collected';
                  p.verifiedByUid = auth.uid;
                  p.verifiedAtMs = now;
                }
              }
            }
            creditSellerEarningsIfEligible(store, o, g, auth.uid);
          } else if (status === 'failed_delivery' || status === 'customer_unavailable') {
            partner.failedDeliveries += 1;
          }
          o.status = recomputeParentOrderStatus(o);
          if (status === 'delivered') {
            creditPurchaseCoinsIfEligible(store as any, getOrCreateBuyer, o);
            approveAffiliateConversionIfAny(store as any, o);
          }
          o.updatedAtMs = now;
          partner.updatedAtMs = now;
          pushAudit(store, {
            actorUid: auth.uid,
            actorEmail: auth.email,
            actorRole: 'delivery',
            action: `delivery_status_${status}`,
            targetType: 'order',
            targetId: g.groupId,
            details: `${partner.name} marked ${g.groupId} as ${status}${locationName ? ` at ${locationName}` : ''}.`,
          });
          saveStore(store);
          const riderContactSnippet =
            status === 'out_for_delivery' && partner.phone && store.config.showDeliveryAgentContactToBuyer !== false
              ? ` Contact Rider: ${partner.name} (${partner.phone}).`
              : '';
          safeNotify({
            targetUid: o.buyerUid,
            eventType: status === 'out_for_delivery' ? 'marketplace_out_for_delivery' : 'marketplace_delivery_update',
            title:
              status === 'out_for_delivery'
                ? `Out for Delivery · ${o.orderId}`
                : `Delivery ${status.replace(/_/g, ' ')} · ${o.orderId}`,
            message:
              status === 'out_for_delivery'
                ? `Your NEXUS parcel is out for delivery! Your delivery agent may contact you shortly.${riderContactSnippet}`
                : `${partner.name}: ${note || `Parcel is now ${status.replace(/_/g, ' ')}.`}`,
            priority: status === 'out_for_delivery' || status === 'delivered' || status === 'failed_delivery' ? 'high' : 'normal',
            dedupeKey: `mkt_del_${g.groupId}_${status}_${Math.floor(now / 60000)}`,
          });
          res.json({ ok: true, group: g });
          return;
        }
      }
      res.status(404).json({ ok: false, error: 'Assigned parcel not found.' });
    });
  });

  // ─── ADMIN MARKETPLACE CONTROL CENTER ─────────────────────────────────────
  app.get('/api/marketplace/admin/overview', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const store = loadStore();
    const prodHydrated = await hydrateProductsIntoStoreFromFirestore(store, { callerIdToken: auth.idToken, includeAllForAdmin: true });
    const commHydrated = await hydrateCommissionAndWithdrawalFromFirestore(store, { callerIdToken: auth.idToken });
    const swept = sweepDueCommissionSettlements(store);
    if (prodHydrated || commHydrated || swept) {
      saveStore(store);
    }
    const sellers = Object.values(store.sellers).sort((a, b) => b.appliedAtMs - a.appliedAtMs);
    const products = Object.values(store.products).filter((p) => p.status !== 'removed').sort((a, b) => b.createdAtMs - a.createdAtMs);
    const orders = Object.values(store.orders).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const payments = Object.values(store.payments).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const disputes = Object.values(store.disputes).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const campaigns = Object.values(store.campaigns).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const coupons = Object.values(store.coupons).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const deliveryPartners = Object.values(store.deliveryPartners).sort((a, b) => b.appliedAtMs - a.appliedAtMs);
    const reviews = Object.values(store.reviews).sort((a, b) => b.createdAtMs - a.createdAtMs);

    const sellerByUid = new Map<string, MarketplaceSeller>();
    for (const s of sellers) {
      if (!sellerByUid.has(s.ownerUid)) sellerByUid.set(s.ownerUid, s);
    }
    const latestOrderByBuyer = new Map<string, MarketplaceOrder>();
    for (const o of orders) {
      if (!latestOrderByBuyer.has(o.buyerUid)) latestOrderByBuyer.set(o.buyerUid, o);
    }
    const buyers = Object.values(store.buyers)
      .map((b) => {
        const s = sellerByUid.get(b.uid);
        const ord = latestOrderByBuyer.get(b.uid);
        return {
          uid: b.uid,
          displayName: s?.ownerName || ord?.shippingAddress?.recipientName || 'NEXUS Buyer',
          email: s?.ownerEmail || ord?.shippingAddress?.email || '',
          ordersCount: b.ordersCount || 0,
          totalSpentBdt: roundMoney(b.totalSpentBdt || 0),
          rewardPoints: b.rewardPoints || 0,
          wishlistCount: b.wishlistProductIds?.length || 0,
          followedStoresCount: b.followedSellerIds?.length || 0,
          isSeller: Boolean(s),
          sellerStatus: s?.status || null,
          updatedAtMs: b.updatedAtMs || 0,
        };
      })
      .sort((a, b) => b.totalSpentBdt - a.totalSpentBdt || b.updatedAtMs - a.updatedAtMs);

    const gmvBdt = roundMoney(orders.filter((o) => !['cancelled', 'refunded'].includes(o.status)).reduce((s, o) => s + o.grandTotalBdt, 0));
    const platformRevenueBdt = roundMoney(orders.filter((o) => ['paid', 'collected'].includes(o.paymentStatus)).reduce((s, o) => s + o.platformRevenueBdt, 0));

    res.json({
      ok: true,
      config: store.config,
      gateways: computeGatewayStatuses(store.config),
      kpis: {
        gmvBdt,
        platformRevenueBdt,
        totalOrders: orders.length,
        totalBuyers: buyers.length,
        pendingPayments: payments.filter((p) => p.status === 'awaiting_verification').length,
        pendingSellers: sellers.filter((s) => s.status === 'pending').length,
        pendingProducts: products.filter((p) => p.status === 'pending_approval').length,
        flaggedPrices: products.filter((p) => p.suspiciousPriceFlag).length,
        openDisputes: disputes.filter((d) => ['open', 'seller_responded', 'under_admin_review'].includes(d.status)).length,
        pendingDeliveryPartners: deliveryPartners.filter((d) => d.status === 'pending').length,
        flaggedReviews: reviews.filter((r) => r.flaggedFake).length,
      },
      buyers,
      sellers,
      products,
      orders,
      payments,
      disputes,
      campaigns,
      coupons,
      deliveryPartners,
      reviews,
      ledger: store.ledger.slice(0, 150),
      auditLogs: store.auditLogs.slice(0, 150),
    });
  });

  app.get('/api/marketplace/admin/financials', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const store = loadStore();
    const orders = Object.values(store.orders);
    const activeOrders = orders.filter((o) => !['cancelled', 'refunded'].includes(o.status));
    const totalSalesGmv = roundMoney(activeOrders.reduce((s, o) => s + o.grandTotalBdt, 0));
    const completedOrders = activeOrders.filter((o) => o.status === 'delivered');
    const completedOrderValue = roundMoney(completedOrders.reduce((s, o) => s + o.grandTotalBdt, 0));
    const pendingOrdersCount = orders.filter((o) => ['pending', 'pending_payment', 'payment_verification'].includes(o.status)).length;
    const cancelledOrdersCount = orders.filter((o) => o.status === 'cancelled').length;

    let totalCommission = 0;
    let sellerEarningsTotal = 0;
    const sellerMap: Record<string, { sellerId: string; storeName: string; ordersCount: number; totalSales: number; commission: number; earnings: number }> = {};

    for (const o of orders) {
      for (const g of o.fulfillmentGroups) {
        if (['cancelled', 'refunded', 'returned'].includes(g.status)) continue;
        const comm = roundMoney(Number(g.commissionTotalBdt || 0));
        const netEarn = roundMoney(
          typeof g.sellerNetEarningsBdt === 'number'
            ? g.sellerNetEarningsBdt
            : Math.max(0, g.subtotalBdt - comm)
        );
        totalCommission = roundMoney(totalCommission + comm);
        sellerEarningsTotal = roundMoney(sellerEarningsTotal + netEarn);
        if (!sellerMap[g.sellerId]) {
          sellerMap[g.sellerId] = { sellerId: g.sellerId, storeName: g.sellerStoreName, ordersCount: 0, totalSales: 0, commission: 0, earnings: 0 };
        }
        sellerMap[g.sellerId].ordersCount += 1;
        sellerMap[g.sellerId].totalSales = roundMoney(sellerMap[g.sellerId].totalSales + g.subtotalBdt);
        sellerMap[g.sellerId].commission = roundMoney(sellerMap[g.sellerId].commission + comm);
        sellerMap[g.sellerId].earnings = roundMoney(sellerMap[g.sellerId].earnings + netEarn);
      }
    }

    const refundedOrdersSum = orders.filter((o) => o.status === 'refunded').reduce((s, o) => s + o.grandTotalBdt, 0);
    const refundRecordsSum = Object.values(store.refunds || {})
      .filter((r) => r.status === 'refunded')
      .reduce((s, r) => s + Number(r.amountBdt || 0), 0);
    const refundedAmount = roundMoney(Math.max(refundedOrdersSum, refundRecordsSum));
    const pendingRefundsTotal = roundMoney(
      Object.values(store.refunds || {})
        .filter((r) => ['pending', 'processing'].includes(r.status))
        .reduce((s, r) => s + Number(r.amountBdt || 0), 0)
    );
    const pendingPayments = roundMoney(
      Object.values(store.payments)
        .filter((p) => ['awaiting_verification', 'awaiting_cod_collection'].includes(p.status))
        .reduce((s, p) => s + p.amountBdt, 0)
    );

    const dateMap: Record<string, { date: string; gmv: number; commission: number; sellerEarnings: number; ordersCount: number }> = {};
    for (const o of activeOrders) {
      const d = new Date(o.createdAtMs).toISOString().slice(0, 10);
      if (!dateMap[d]) {
        dateMap[d] = { date: d, gmv: 0, commission: 0, sellerEarnings: 0, ordersCount: 0 };
      }
      const orderComm = o.fulfillmentGroups
        .filter((g) => !['cancelled', 'refunded', 'returned'].includes(g.status))
        .reduce((s, g) => s + Number(g.commissionTotalBdt || 0), 0);
      const orderNet = o.fulfillmentGroups
        .filter((g) => !['cancelled', 'refunded', 'returned'].includes(g.status))
        .reduce((s, g) => s + Number(g.sellerNetEarningsBdt || 0), 0);
      dateMap[d].gmv = roundMoney(dateMap[d].gmv + o.grandTotalBdt);
      dateMap[d].commission = roundMoney(dateMap[d].commission + orderComm);
      dateMap[d].sellerEarnings = roundMoney(dateMap[d].sellerEarnings + orderNet);
      dateMap[d].ordersCount += 1;
    }

    res.json({
      ok: true,
      financials: {
        totalSalesGmv,
        completedOrderValue,
        totalCommission,
        sellerEarningsTotal,
        pendingPaymentsTotal: pendingPayments,
        refundedAmount,
        pendingRefundsTotal,
        totalOrdersCount: orders.length,
        completedOrdersCount: completedOrders.length,
        pendingOrdersCount,
        cancelledOrdersCount,
        sellerBreakdown: Object.values(sellerMap).sort((a, b) => b.totalSales - a.totalSales),
        dailyReport: Object.values(dateMap).sort((a, b) => b.date.localeCompare(a.date)),
      },
    });
  });

  app.put('/api/marketplace/admin/config', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const b = req.body || {};
      const prevSellerRegEnabled = store.config.sellerRegistrationEnabled === true;
      if (typeof b.enabled === 'boolean') store.config.enabled = b.enabled;
      if (typeof b.sellerRegistrationEnabled === 'boolean') {
        store.config.sellerRegistrationEnabled = b.sellerRegistrationEnabled;
        (store.config as any).sellerRegistrationPolicyMigratedV2 = true;
      }
      if (typeof b.notifyOnSellerRegistrationClosed === 'boolean') {
        store.config.notifyOnSellerRegistrationClosed = b.notifyOnSellerRegistrationClosed;
      }
      if (typeof b.nexusCourierEnabled === 'boolean') {
        store.config.nexusCourierEnabled = b.nexusCourierEnabled;
      }
      if (typeof b.sellersOwnCourierEnabled === 'boolean') {
        store.config.sellersOwnCourierEnabled = b.sellersOwnCourierEnabled;
      }
      if (typeof b.showDeliveryAgentContactToBuyer === 'boolean') {
        store.config.showDeliveryAgentContactToBuyer = b.showDeliveryAgentContactToBuyer;
      }
      if (typeof b.maintenanceMessage === 'string') store.config.maintenanceMessage = safeStr(b.maintenanceMessage, 300);
      if (b.defaultCurrency === 'BDT' || b.defaultCurrency === 'USD') store.config.defaultCurrency = b.defaultCurrency;
      if (typeof b.exchangeRateUsdToBdt === 'number' && b.exchangeRateUsdToBdt >= 50) store.config.exchangeRateUsdToBdt = roundMoney(b.exchangeRateUsdToBdt);
      if (typeof b.commissionEnabled === 'boolean') store.config.commissionEnabled = b.commissionEnabled;
      if (b.globalCommissionType === 'percent' || b.globalCommissionType === 'fixed_bdt') {
        store.config.globalCommissionType = b.globalCommissionType;
      }
      if (typeof b.globalCommissionPercent === 'number') store.config.globalCommissionPercent = Math.max(0, Math.min(60, roundMoney(b.globalCommissionPercent)));
      if (typeof b.globalCommissionFixedBdt === 'number') store.config.globalCommissionFixedBdt = Math.max(0, Math.min(50000, roundMoney(b.globalCommissionFixedBdt)));
      if (b.settlementScheduleMode === 'instant' || b.settlementScheduleMode === 'hold_hours' || b.settlementScheduleMode === 'manual') {
        store.config.settlementScheduleMode = b.settlementScheduleMode;
      }
      if (typeof b.settlementHoldHours === 'number') store.config.settlementHoldHours = Math.max(0, Math.min(720, Math.floor(b.settlementHoldHours)));
      if (typeof b.minSellerWithdrawalBdt === 'number') store.config.minSellerWithdrawalBdt = Math.max(50, Math.min(100000, roundMoney(b.minSellerWithdrawalBdt)));
      if (Array.isArray(b.enabledSellerPayoutMethods)) {
        const filtered = b.enabledSellerPayoutMethods
          .map((m: unknown) => safeStr(m, 24))
          .filter((m: string) => ['bkash', 'nagad', 'rocket', 'bank_transfer'].includes(m)) as MarketplaceWithdrawalMethod[];
        if (filtered.length > 0) store.config.enabledSellerPayoutMethods = filtered;
      }
      if (b.refundCommissionRule === 'reverse_full' || b.refundCommissionRule === 'retain_commission' || b.refundCommissionRule === 'proportional') {
        store.config.refundCommissionRule = b.refundCommissionRule;
      }
      if (typeof b.vipExpiryGraceDays === 'number') store.config.vipExpiryGraceDays = Math.max(0, Math.min(90, Math.floor(b.vipExpiryGraceDays)));
      if (typeof b.restrictExpiredVipNewProducts === 'boolean') store.config.restrictExpiredVipNewProducts = b.restrictExpiredVipNewProducts;
      if (typeof b.restrictExpiredVipPayouts === 'boolean') store.config.restrictExpiredVipPayouts = b.restrictExpiredVipPayouts;
      if (typeof b.allowXpAsRealDiscount === 'boolean') store.config.allowXpAsRealDiscount = b.allowXpAsRealDiscount;
      if (typeof b.codEnabled === 'boolean') store.config.codEnabled = b.codEnabled;
      if (typeof b.codMinOrderBdt === 'number') store.config.codMinOrderBdt = Math.max(0, roundMoney(b.codMinOrderBdt));
      if (typeof b.codMaxOrderBdt === 'number') store.config.codMaxOrderBdt = Math.max(0, roundMoney(b.codMaxOrderBdt));
      if (Array.isArray(b.codAllowedAreas)) store.config.codAllowedAreas = b.codAllowedAreas.map((a: unknown) => safeStr(a, 50)).filter(Boolean);
      if (typeof b.defaultDeliveryFeeBdt === 'number') store.config.defaultDeliveryFeeBdt = Math.max(0, roundMoney(b.defaultDeliveryFeeBdt));
      if (typeof b.freeDeliveryMinOrderBdt === 'number') store.config.freeDeliveryMinOrderBdt = Math.max(0, roundMoney(b.freeDeliveryMinOrderBdt));
      if (Array.isArray(b.enabledPaymentMethods)) {
        store.config.enabledPaymentMethods = b.enabledPaymentMethods
          .map((m: unknown) => safeStr(m, 32))
          .filter((m: string) => m !== 'nexus_bank_card') as MarketplacePaymentMethod[];
      }
      if (typeof b.bkashMerchantNumber === 'string') store.config.bkashMerchantNumber = safeStr(b.bkashMerchantNumber, 24);
      if (typeof b.nagadMerchantNumber === 'string') store.config.nagadMerchantNumber = safeStr(b.nagadMerchantNumber, 24);
      if (typeof b.rocketMerchantNumber === 'string') store.config.rocketMerchantNumber = safeStr(b.rocketMerchantNumber, 24);
      if (typeof b.bankMerchantDetails === 'string') store.config.bankMerchantDetails = safeStr(b.bankMerchantDetails, 300);
      if (typeof b.manualPaymentInstructions === 'string') store.config.manualPaymentInstructions = safeStr(b.manualPaymentInstructions, 500);
      if (typeof b.requireProductApproval === 'boolean') store.config.requireProductApproval = b.requireProductApproval;
      if (typeof b.requireVipForSeller === 'boolean') store.config.requireVipForSeller = b.requireVipForSeller;
      if (typeof b.requireVerifiedEmailForSeller === 'boolean') store.config.requireVerifiedEmailForSeller = b.requireVerifiedEmailForSeller;
      if (typeof b.allowRejectedSellerResubmit === 'boolean') store.config.allowRejectedSellerResubmit = b.allowRejectedSellerResubmit;
      if (typeof b.hideDeliveryContactAfterCompletion === 'boolean') store.config.hideDeliveryContactAfterCompletion = b.hideDeliveryContactAfterCompletion;

      const nextSellerRegEnabled = store.config.sellerRegistrationEnabled === true;
      if (!prevSellerRegEnabled && nextSellerRegEnabled) {
        const nextEpoch = Number(store.config.sellerRegistrationOpenedEpoch || 0) + 1;
        store.config.sellerRegistrationOpenedEpoch = nextEpoch;
        store.config.sellerRegistrationOpenedAtMs = Date.now();
        for (const buyer of Object.values(store.buyers)) {
          if (!buyer?.uid) continue;
          const s = findSellerByOwnerUid(store, buyer.uid);
          if (s && (s.status === 'approved' || s.status === 'vip_grace')) continue;
          if (buyer.sellerRegistrationNotifiedEpoch === nextEpoch) continue;
          buyer.sellerRegistrationNotifiedEpoch = nextEpoch;
          safeNotify({
            targetUid: buyer.uid,
            eventType: 'marketplace_seller_registration_open',
            title: 'Become a NEXUS Seller!',
            message: 'Seller Registration is now OPEN! Create your seller account and start selling on NEXUS Marketplace.',
            priority: 'high',
            dedupeKey: `mkt_seller_reg_open_${buyer.uid}_${nextEpoch}`,
          });
        }
      } else if (prevSellerRegEnabled && !nextSellerRegEnabled && store.config.notifyOnSellerRegistrationClosed) {
        const closeEpoch = Number(store.config.sellerRegistrationOpenedEpoch || 0);
        for (const buyer of Object.values(store.buyers)) {
          if (!buyer?.uid) continue;
          const s = findSellerByOwnerUid(store, buyer.uid);
          if (s && (s.status === 'approved' || s.status === 'vip_grace')) continue;
          safeNotify({
            targetUid: buyer.uid,
            eventType: 'marketplace_seller_registration_closed',
            title: 'Seller Registration Closed',
            message: 'Public Seller Registration is now closed by Marketplace Administration.',
            priority: 'normal',
            dedupeKey: `mkt_seller_reg_closed_${buyer.uid}_${closeEpoch}`,
          });
        }
      }
      if (typeof b.coinsEnabled === 'boolean') store.config.coinsEnabled = b.coinsEnabled;
      if (typeof b.allowCoinCheckout === 'boolean') store.config.allowCoinCheckout = b.allowCoinCheckout;
      if (typeof b.coinValueBdt === 'number') store.config.coinValueBdt = Math.max(0.05, Math.min(20, roundMoney(b.coinValueBdt)));
      if (typeof b.coinsPer100Bdt === 'number') store.config.coinsPer100Bdt = Math.max(0, Math.min(500, Math.floor(b.coinsPer100Bdt)));
      if (typeof b.maxCoinCheckoutPercent === 'number') store.config.maxCoinCheckoutPercent = Math.max(1, Math.min(50, Math.floor(b.maxCoinCheckoutPercent)));
      if (typeof b.dailyCheckinBaseCoins === 'number') store.config.dailyCheckinBaseCoins = Math.max(1, Math.min(200, Math.floor(b.dailyCheckinBaseCoins)));
      if (typeof b.affiliateEnabled === 'boolean') store.config.affiliateEnabled = b.affiliateEnabled;
      if (typeof b.affiliateCommissionPercent === 'number') store.config.affiliateCommissionPercent = Math.max(1, Math.min(30, roundMoney(b.affiliateCommissionPercent)));
      if (typeof b.affiliateMinWithdrawBdt === 'number') store.config.affiliateMinWithdrawBdt = Math.max(100, Math.min(50000, roundMoney(b.affiliateMinWithdrawBdt)));
      if (typeof b.giftCenterEnabled === 'boolean') store.config.giftCenterEnabled = b.giftCenterEnabled;
      if (typeof b.giftWrapFeeBdt === 'number') store.config.giftWrapFeeBdt = Math.max(0, Math.min(1000, roundMoney(b.giftWrapFeeBdt)));
      if (typeof b.liveShoppingEnabled === 'boolean') store.config.liveShoppingEnabled = b.liveShoppingEnabled;
      if (typeof b.aiShoppingEnabled === 'boolean') store.config.aiShoppingEnabled = b.aiShoppingEnabled;
      if (typeof b.cancellationWindowHours === 'number') {
        store.config.cancellationWindowHours = Math.max(1, Math.min(720, Math.floor(b.cancellationWindowHours)));
      }
      if (typeof b.returnWindowDays === 'number') {
        store.config.returnWindowDays = Math.max(1, Math.min(90, Math.floor(b.returnWindowDays)));
      }
      if (typeof b.returnsEnabled === 'boolean') store.config.returnsEnabled = b.returnsEnabled;
      if (typeof b.allowSellerSelfPickup === 'boolean') store.config.allowSellerSelfPickup = b.allowSellerSelfPickup;
      if (['always', 'never', 'full_return_only', 'seller_fault_only'].includes(String(b.refundDeliveryFeeRule))) {
        store.config.refundDeliveryFeeRule = b.refundDeliveryFeeRule;
      }
      if (typeof b.refundTaxEnabled === 'boolean') store.config.refundTaxEnabled = b.refundTaxEnabled;
      if (typeof b.deductReturnPickupFee === 'boolean') store.config.deductReturnPickupFee = b.deductReturnPickupFee;
      if (typeof b.returnPickupFeeBdt === 'number') {
        store.config.returnPickupFeeBdt = Math.max(0, Math.min(5000, roundMoney(b.returnPickupFeeBdt)));
      }
      if (b.categoryReturnPolicies && typeof b.categoryReturnPolicies === 'object' && !Array.isArray(b.categoryReturnPolicies)) {
        const cleanedCat: Record<string, MarketplaceCategoryReturnPolicy> = {};
        for (const [k, raw] of Object.entries(b.categoryReturnPolicies as Record<string, any>)) {
          const catKey = safeStr(k, 80);
          if (!catKey || !raw || typeof raw !== 'object') continue;
          cleanedCat[catKey] = {
            categoryId: catKey,
            returnable: typeof raw.returnable === 'boolean' ? raw.returnable : true,
            windowDays: Math.max(0, Math.min(90, Math.floor(Number(raw.windowDays ?? store.config.returnWindowDays ?? 7)))),
            requiresVideoEvidence: Boolean(raw.requiresVideoEvidence),
            pickupFeeBdt: Math.max(0, Math.min(5000, roundMoney(Number(raw.pickupFeeBdt || 0)))),
          };
        }
        store.config.categoryReturnPolicies = cleanedCat;
      }
      if (b.productReturnOverrides && typeof b.productReturnOverrides === 'object' && !Array.isArray(b.productReturnOverrides)) {
        const cleanedProd: Record<string, { returnable: boolean; windowDays?: number; reason?: string }> = {};
        for (const [k, raw] of Object.entries(b.productReturnOverrides as Record<string, any>)) {
          const prodKey = safeStr(k, 80);
          if (!prodKey || !raw || typeof raw !== 'object') continue;
          cleanedProd[prodKey] = {
            returnable: typeof raw.returnable === 'boolean' ? raw.returnable : true,
            windowDays: raw.windowDays !== undefined ? Math.max(0, Math.min(90, Math.floor(Number(raw.windowDays)))) : undefined,
            reason: safeStr(raw.reason, 200) || undefined,
          };
        }
        store.config.productReturnOverrides = cleanedProd;
      }
      if (typeof b.taxRatePercent === 'number') {
        store.config.taxRatePercent = Math.max(0, Math.min(35, roundMoney(b.taxRatePercent)));
      }
      if (typeof b.defaultCourierName === 'string') {
        store.config.defaultCourierName = safeStr(b.defaultCourierName, 60) || 'NEXUS Delivery';
      }
      if (typeof b.priceDropInvestigationThresholdPercent === 'number') {
        store.config.priceDropInvestigationThresholdPercent = Math.max(20, Math.min(99, Math.floor(b.priceDropInvestigationThresholdPercent)));
      }
      if (Array.isArray(b.banners)) store.config.banners = b.banners;
      if (Array.isArray(b.ads)) {
        const existingById = new Map<string, MarketplaceAd>(
          (Array.isArray(store.config.ads) ? store.config.ads : []).map((x) => [x.id, x])
        );
        const validPlacements = new Set(['home_top', 'home_mid', 'inline_feed', 'home_bottom']);
        const validTargets = new Set(['deals', 'vouchers', 'mall', 'category', 'store', 'product', 'external_url']);
        const validThemes = new Set(['emerald_gold', 'sunset', 'midnight', 'crimson']);
        const isSafeImgUrl = (val: unknown): string | undefined => {
          const s = typeof val === 'string' ? val.trim() : '';
          if (!s) return undefined;
          if (s.startsWith('data:image/')) return s.slice(0, 2_000_000);
          try {
            const u = new URL(s);
            return u.protocol === 'https:' || u.protocol === 'http:' ? s.slice(0, 600) : undefined;
          } catch {
            return undefined;
          }
        };
        const isSafeTargetVal = (type: string, val: unknown): string => {
          const s = safeStr(val, 500);
          if (type !== 'external_url') return s;
          try {
            const u = new URL(s);
            return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
          } catch {
            return '';
          }
        };
        const nowMs = Date.now();
        store.config.ads = b.ads
          .slice(0, 60)
          .map((raw: unknown): MarketplaceAd | null => {
            if (!raw || typeof raw !== 'object') return null;
            const item = raw as Partial<MarketplaceAd>;
            const title = safeStr(item.title, 100);
            if (!title) return null;
            const id = safeStr(item.id, 80) || genId('mad');
            const prev = existingById.get(id);
            const placement = validPlacements.has(String(item.placement))
              ? (item.placement as MarketplaceAd['placement'])
              : 'home_top';
            const targetType = validTargets.has(String(item.targetType))
              ? (item.targetType as MarketplaceAd['targetType'])
              : 'deals';
            const accentTheme = validThemes.has(String(item.accentTheme))
              ? (item.accentTheme as MarketplaceAd['accentTheme'])
              : 'emerald_gold';
            const targetValue = isSafeTargetVal(targetType, item.targetValue);
            return {
              id,
              title,
              subtitle: safeStr(item.subtitle, 180),
              badgeLabel: safeStr(item.badgeLabel, 32) || 'Sponsored',
              ctaLabel: safeStr(item.ctaLabel, 32) || 'Shop Now',
              imageUrl: isSafeImgUrl(item.imageUrl),
              placement,
              targetType,
              targetValue,
              accentTheme,
              priority: Math.max(0, Math.min(999, Math.round(Number(item.priority || 10)))),
              active: item.active !== false,
              startsAtMs: typeof item.startsAtMs === 'number' && Number.isFinite(item.startsAtMs) ? item.startsAtMs : undefined,
              endsAtMs: typeof item.endsAtMs === 'number' && Number.isFinite(item.endsAtMs) ? item.endsAtMs : undefined,
              impressionsCount: prev?.impressionsCount ?? 0,
              clicksCount: prev?.clicksCount ?? 0,
              createdByUid: prev?.createdByUid || auth.uid,
              createdAtMs: prev?.createdAtMs || nowMs,
              updatedAtMs: nowMs,
            };
          })
          .filter((x: MarketplaceAd | null): x is MarketplaceAd => Boolean(x));
      }
      if (Array.isArray(b.categories)) store.config.categories = b.categories;
      if (Array.isArray(b.homepageSectionOrder)) {
        store.config.homepageSectionOrder = b.homepageSectionOrder
          .map((x: unknown) => safeStr(x, 40))
          .filter(Boolean)
          .slice(0, 20);
      }
      if (b.enabledHomeSections && typeof b.enabledHomeSections === 'object') {
        const cleaned: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(b.enabledHomeSections)) {
          if (typeof v === 'boolean') cleaned[safeStr(k, 40)] = v;
        }
        store.config.enabledHomeSections = cleaned;
      }
      if (typeof b.entryIntroEnabled === 'boolean') store.config.entryIntroEnabled = b.entryIntroEnabled;
      if (typeof b.deliveryStoryEnabled === 'boolean') store.config.deliveryStoryEnabled = b.deliveryStoryEnabled;
      if (typeof b.invoiceBrandingTitle === 'string') {
        store.config.invoiceBrandingTitle = safeStr(b.invoiceBrandingTitle, 80) || 'NEXUS MARKETPLACE';
      }
      if (typeof b.invoiceBrandingSubtitle === 'string') {
        store.config.invoiceBrandingSubtitle = safeStr(b.invoiceBrandingSubtitle, 120) || 'Official Parcel Waybill & Tax Invoice';
      }
      if (typeof b.invoiceSupportContact === 'string') {
        store.config.invoiceSupportContact = safeStr(b.invoiceSupportContact, 120);
      }
      if (typeof b.invoiceFooterNote === 'string') {
        store.config.invoiceFooterNote = safeStr(b.invoiceFooterNote, 240);
      }
      if (b.invoiceLayout === 'official_a4' || b.invoiceLayout === 'compact_thermal') {
        store.config.invoiceLayout = b.invoiceLayout;
      }
      if (Array.isArray(b.allowedSellerContactMethods)) {
        const validMethods = new Set<MarketplaceContactMethodId>(['email', 'whatsapp', 'messenger', 'phone', 'nexus_chat']);
        const filtered = b.allowedSellerContactMethods.filter(
          (m: unknown): m is MarketplaceContactMethodId => typeof m === 'string' && validMethods.has(m as MarketplaceContactMethodId)
        );
        store.config.allowedSellerContactMethods = Array.from(new Set(filtered));
      }
      if (typeof b.hideUnverifiedSellerContacts === 'boolean') {
        store.config.hideUnverifiedSellerContacts = b.hideUnverifiedSellerContacts;
      }
      store.config.updatedAtMs = Date.now();
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'config_updated',
        targetType: 'config',
        targetId: 'marketplace',
        details: 'Updated marketplace configuration settings.',
      });
      saveStore(store);
      res.json({ ok: true, config: store.config, gateways: computeGatewayStatuses(store.config) });
    });
  });

  app.patch('/api/marketplace/admin/sellers/:sellerId', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const s = store.sellers[req.params.sellerId];
      if (!s) {
        res.status(404).json({ ok: false, error: 'Seller not found.' });
        return;
      }
      const b = req.body || {};
      const now = Date.now();
      if (typeof b.status === 'string') {
        const allowed: MarketplaceSeller['status'][] = [
          'pending',
          'approved',
          'rejected',
          'suspended',
          'banned',
          'deactivated',
          'vip_grace',
        ];
        if (!allowed.includes(b.status as MarketplaceSeller['status'])) {
          res.status(400).json({ ok: false, error: 'Invalid seller status.' });
          return;
        }
        s.status = b.status as MarketplaceSeller['status'];
        if (s.status === 'approved') {
          if (!s.approvedAtMs) s.approvedAtMs = now;
          if (typeof b.verifiedBadge !== 'boolean') s.verifiedBadge = true;
        }
        if (s.status === 'vip_grace') {
          s.vipGraceUntilMs = now + store.config.vipExpiryGraceDays * 86400_000;
        }
        if (s.status === 'suspended' || s.status === 'banned' || s.status === 'rejected' || s.status === 'deactivated') {
          if (typeof b.verifiedBadge !== 'boolean') s.verifiedBadge = false;
        }
      }
      if (typeof b.statusReason === 'string') s.statusReason = safeStr(b.statusReason, 240);
      if (typeof b.verifiedBadge === 'boolean') s.verifiedBadge = b.verifiedBadge;
      if (typeof b.isOfficialStore === 'boolean') s.isOfficialStore = b.isOfficialStore;
      if (typeof b.isFeatured === 'boolean') s.isFeatured = b.isFeatured;
      if (typeof b.liveShoppingApproved === 'boolean') s.liveShoppingApproved = b.liveShoppingApproved;
      if (typeof b.officialBrandCategory === 'string') s.officialBrandCategory = safeStr(b.officialBrandCategory, 60);
      if (typeof b.officialTagline === 'string') s.officialTagline = safeStr(b.officialTagline, 120);
      if (b.customCommissionType === null) {
        s.customCommissionType = null;
        s.customCommissionPercent = null;
        s.customCommissionFixedBdt = null;
      } else if (b.customCommissionType === 'percent' || b.customCommissionType === 'fixed_bdt') {
        s.customCommissionType = b.customCommissionType;
      }
      if (b.customCommissionPercent === null || typeof b.customCommissionPercent === 'number') {
        s.customCommissionPercent = b.customCommissionPercent === null ? null : Math.max(0, Math.min(60, roundMoney(b.customCommissionPercent)));
        if (b.customCommissionPercent !== null && !b.customCommissionType) s.customCommissionType = 'percent';
      }
      if (b.customCommissionFixedBdt === null || typeof b.customCommissionFixedBdt === 'number') {
        s.customCommissionFixedBdt = b.customCommissionFixedBdt === null ? null : Math.max(0, Math.min(50000, roundMoney(b.customCommissionFixedBdt)));
        if (b.customCommissionFixedBdt !== null && !b.customCommissionType) s.customCommissionType = 'fixed_bdt';
      }
      s.updatedAtMs = now;
      // Propagate verified status to seller's products while preserving all product & order records
      const verifiedNow = isSellerCurrentlyVerified(s);
      for (const p of Object.values(store.products)) {
        if (p.sellerId === s.sellerId) {
          p.sellerVerified = verifiedNow;
          p.sellerIsOfficial = Boolean(verifiedNow && s.isOfficialStore);
          p.sellerStoreName = s.storeName;
        }
      }
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `seller_${s.status}`,
        targetType: 'seller',
        targetId: s.sellerId,
        details: `Updated seller "${s.storeName}" (status=${s.status}, verified=${s.verifiedBadge}, official=${s.isOfficialStore}, comm=${s.customCommissionPercent ?? 'default'}). Historical products & orders preserved.`,
      });
      saveStore(store);
      safeNotify({
        targetUid: s.ownerUid,
        eventType: 'marketplace_seller_status',
        title: `Store Update · ${s.storeName}`,
        message: `Your seller store status is now "${s.status}". ${s.statusReason || ''}`.trim(),
        priority: 'high',
        dedupeKey: `mkt_seller_${s.sellerId}_${s.status}_${now}`,
      });
      res.json({ ok: true, seller: s, identity: buildPublicIdentity(store, s.ownerUid) });
    });
  });

  app.patch('/api/marketplace/admin/products/:productId', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const preStore = loadStore();
    if (!preStore.products[req.params.productId]) {
      if (await hydrateProductsIntoStoreFromFirestore(preStore, { callerIdToken: auth.idToken, includeAllForAdmin: true, force: true })) {
        saveStore(preStore);
      }
    }
    let updatedProduct: MarketplaceProduct | null = null;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const p = store.products[req.params.productId];
      if (!p) {
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }
      const b = req.body || {};
      if (typeof b.status === 'string') p.status = b.status as MarketplaceProduct['status'];
      if (typeof b.adminNote === 'string') p.adminNote = safeStr(b.adminNote, 320);
      if (typeof b.suspiciousPriceFlag === 'boolean') p.suspiciousPriceFlag = b.suspiciousPriceFlag;
      if (typeof b.name === 'string' && b.name.trim().length >= 3) p.name = safeStr(b.name, 160);
      if (typeof b.brand === 'string') p.brand = safeStr(b.brand, 80);
      if (typeof b.categoryId === 'string' && b.categoryId.trim()) {
        p.categoryId = safeStr(b.categoryId, 80);
        if (p.categoryId !== 'uncategorized' && b.needsCategoryReview === undefined) {
          p.needsCategoryReview = false;
        }
      }
      if (typeof b.subcategory === 'string') {
        p.subcategory = safeStr(b.subcategory, 80);
        p.subcategoryId = slugifyCategory(p.subcategory);
      }
      if (typeof b.needsCategoryReview === 'boolean') {
        p.needsCategoryReview = b.needsCategoryReview;
      }
      if (typeof b.stockQty === 'number') p.stockQty = Math.max(0, Math.floor(b.stockQty));
      if (Array.isArray(b.images)) {
        p.images = b.images.map((u: unknown) => safeStr(u, 800_000)).filter(isSafeMediaUrl).slice(0, 12);
      }
      for (const flag of ['isFeatured', 'isTrending', 'isBestSeller', 'isFlashSale', 'isDailyDeal', 'isMegaSale', 'isNewArrival'] as const) {
        if (typeof b[flag] === 'boolean') p[flag] = b[flag];
      }
      if (b.customCommissionType === null) {
        p.customCommissionType = null;
        p.customCommissionPercent = null;
        p.customCommissionFixedBdt = null;
      } else if (b.customCommissionType === 'percent' || b.customCommissionType === 'fixed_bdt') {
        p.customCommissionType = b.customCommissionType;
      }
      if (b.customCommissionPercent === null || typeof b.customCommissionPercent === 'number') {
        p.customCommissionPercent = b.customCommissionPercent === null ? null : Math.max(0, Math.min(60, roundMoney(b.customCommissionPercent)));
        if (b.customCommissionPercent !== null && !b.customCommissionType) p.customCommissionType = 'percent';
      }
      if (b.customCommissionFixedBdt === null || typeof b.customCommissionFixedBdt === 'number') {
        p.customCommissionFixedBdt = b.customCommissionFixedBdt === null ? null : Math.max(0, Math.min(50000, roundMoney(b.customCommissionFixedBdt)));
        if (b.customCommissionFixedBdt !== null && !b.customCommissionType) p.customCommissionType = 'fixed_bdt';
      }
      p.updatedAtMs = Date.now();
      updatedProduct = p;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `product_${p.status}`,
        targetType: 'product',
        targetId: p.id,
        details: `Moderated "${p.name}" -> ${p.status}.`,
      });
      saveStore(store);
      res.json({ ok: true, product: p });
    });
    if (updatedProduct) {
      void syncProductToFirestoreRest(updatedProduct, auth.idToken);
    }
  });

  app.post('/api/marketplace/admin/payments/:paymentId/verify', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const approve = Boolean(req.body?.approve);
    const note = safeStr(req.body?.note, 240);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const pay = store.payments[req.params.paymentId];
      if (!pay) {
        res.status(404).json({ ok: false, error: 'Payment not found.' });
        return;
      }
      const order = store.orders[pay.orderId];
      const now = Date.now();
      pay.status = approve ? 'paid' : 'failed';
      pay.verifiedByUid = auth.uid;
      pay.verifiedAtMs = now;
      pay.failureReason = approve ? undefined : note || 'Rejected by Admin during TrxID verification.';
      pay.updatedAtMs = now;
      if (order) {
        order.paymentStatus = pay.status;
        if (approve) {
          for (const g of order.fulfillmentGroups) {
            if (g.status === 'pending') g.status = 'confirmed';
            g.trackingEvents.push({
              status: 'confirmed',
              note: `Payment verified by Admin (${pay.providerLabel} TrxID: ${pay.externalTxId || 'N/A'})`,
              actorRole: 'admin',
              actorUid: auth.uid,
              timestampMs: now,
            });
            creditSellerEarningsIfEligible(store, order, g, auth.uid);
          }
          const buyer = getOrCreateBuyer(store, order.buyerUid);
          buyer.rewardPoints += Math.floor((order.itemsSubtotalBdt / 100) * store.config.rewardPointsPer100Bdt);
        }
        order.status = recomputeParentOrderStatus(order);
        order.updatedAtMs = now;
        safeNotify({
          targetUid: order.buyerUid,
          eventType: approve ? 'marketplace_payment_verified' : 'marketplace_payment_rejected',
          title: approve ? `Payment Verified · ${order.orderId}` : `Payment Rejected · ${order.orderId}`,
          message: approve ? `Your ${pay.providerLabel} payment of ৳${pay.amountBdt} was approved.` : pay.failureReason || 'Please check your TrxID.',
          priority: 'high',
          dedupeKey: `mkt_pay_${pay.paymentId}_${approve ? 'ok' : 'fail'}`,
        });
      }
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: approve ? 'payment_verified' : 'payment_rejected',
        targetType: 'payment',
        targetId: pay.paymentId,
        details: `${pay.providerLabel} ৳${pay.amountBdt} (TrxID: ${pay.externalTxId || 'none'}) -> ${pay.status}. ${note}`,
      });
      saveStore(store);
      res.json({ ok: true, payment: pay });
    });
  });

  app.post('/api/marketplace/admin/disputes/:id/resolve', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const resolution = safeStr(req.body?.resolution, 32) as MarketplaceDispute['status'];
    const note = safeStr(req.body?.note, 400);
    const refundAmountBdt = Math.max(0, roundMoney(Number(req.body?.refundAmountBdt || 0)));
    try {
      await withMarketplaceLock(async () => {
        const store = loadStore();
        const dispute = store.disputes[req.params.id];
        if (!dispute) throw new Error('Dispute not found.');
        const order = store.orders[dispute.orderId];
        const payment = order ? store.payments[order.paymentId] : undefined;
        const now = Date.now();

        if (resolution === 'approved_refund' && order && payment) {
          const refundAmt = Math.min(refundAmountBdt || dispute.requestedAmountBdt, payment.amountBdt - payment.refundedAmountBdt);
          revokeAffiliateConversionIfAny(store as any, order.orderId, `Dispute ${dispute.id} approved refund`);
          payment.refundedAmountBdt = roundMoney(payment.refundedAmountBdt + refundAmt);
          payment.status = payment.refundedAmountBdt >= payment.amountBdt ? 'refunded' : 'partially_refunded';
          payment.updatedAtMs = now;
          order.paymentStatus = payment.status;
          const grp = order.fulfillmentGroups.find((g) => g.groupId === dispute.groupId);
          if (grp) {
            grp.status = 'refunded';
            syncOrderCommissionLifecycle(store, order, grp, auth.uid, { refundAmountBdt: refundAmt });
          }
          order.status = recomputeParentOrderStatus(order);
          order.updatedAtMs = now;
          dispute.refundAmountBdt = refundAmt;
        }

        dispute.status = resolution;
        dispute.adminResolutionNote = note;
        dispute.resolvedByUid = auth.uid;
        dispute.resolvedAtMs = now;
        dispute.auditHistory.push({
          action: `admin_${resolution}`,
          actorUid: auth.uid,
          actorRole: 'admin',
          note: note || `Resolved as ${resolution}`,
          atMs: now,
        });
        dispute.updatedAtMs = now;
        pushAudit(store, {
          actorUid: auth.uid,
          actorEmail: auth.email,
          actorRole: 'admin',
          action: 'dispute_resolved',
          targetType: 'dispute',
          targetId: dispute.id,
          details: `Dispute ${dispute.id} -> ${resolution} (refund: ৳${dispute.refundAmountBdt || 0}).`,
        });
        saveStore(store);
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to resolve dispute.' });
    }
  });

  app.post('/api/marketplace/admin/delivery-partners/:partnerId', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const dp = store.deliveryPartners[req.params.partnerId];
      if (!dp) {
        res.status(404).json({ ok: false, error: 'Partner not found.' });
        return;
      }
      if (typeof req.body?.status === 'string') {
        dp.status = req.body.status as MarketplaceDeliveryPartner['status'];
        if (dp.status === 'approved' && !dp.approvedAtMs) dp.approvedAtMs = Date.now();
      }
      if (req.body?.settleCod === true && dp.codCollectedPendingBdt > 0) {
        const amt = dp.codCollectedPendingBdt;
        dp.codSettledTotalBdt = roundMoney(dp.codSettledTotalBdt + amt);
        dp.codCollectedPendingBdt = 0;
        pushLedger(store, {
          type: 'cod_settlement',
          amountBdt: amt,
          netEffectBdt: amt,
          description: `Admin settled ৳${amt} COD from partner ${dp.name}`,
          actorUid: auth.uid,
        });
        for (const o of Object.values(store.orders)) {
          for (const g of o.fulfillmentGroups) {
            if (g.assignedDeliveryPartnerId === dp.partnerId && g.codCollected && !g.codSettled) {
              g.codSettled = true;
              syncOrderCommissionLifecycle(store, o, g, auth.uid);
            }
          }
        }
      }
      dp.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, partner: dp });
    });
  });

  app.post('/api/marketplace/admin/orders/:groupId/assign-delivery', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const isManual = Boolean(req.body?.manual);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const now = Date.now();
      if (isManual) {
        const deliveryManName = safeStr(req.body?.deliveryManName, 80);
        const deliveryManPhone = safeStr(req.body?.deliveryManPhone, 24);
        const courierName = safeStr(req.body?.courierName, 60);
        const trackingNumber = safeStr(req.body?.trackingNumber, 80);
        const deliveryAssignmentId = safeStr(req.body?.deliveryAssignmentId, 60) || `DAS-${now.toString(36).toUpperCase()}`;
        const expectedDateRaw = safeStr(req.body?.expectedDeliveryDate, 32);
        const deliveryNotes = safeStr(req.body?.deliveryNotes, 260);
        const markOutForDelivery = Boolean(req.body?.markOutForDelivery);
        if (!deliveryManName || deliveryManName.length < 2) {
          res.status(400).json({ ok: false, error: 'Delivery man name is required.' });
          return;
        }
        if (!deliveryManPhone || deliveryManPhone.replace(/[^0-9+]/g, '').length < 8) {
          res.status(400).json({ ok: false, error: 'A valid verified delivery phone number is required.' });
          return;
        }
        if (!courierName) {
          res.status(400).json({ ok: false, error: 'Courier company name is required.' });
          return;
        }
        for (const o of Object.values(store.orders)) {
          const g = o.fulfillmentGroups.find((x) => x.groupId === req.params.groupId);
          if (g) {
            g.assignedDeliveryPartnerId = g.assignedDeliveryPartnerId || `manual_${deliveryAssignmentId}`;
            g.assignedDeliveryPartnerName = deliveryManName;
            g.assignedDeliveryPartnerPhone = deliveryManPhone;
            g.courierName = courierName;
            if (trackingNumber) g.trackingNumber = trackingNumber;
            g.deliveryAssignmentId = deliveryAssignmentId;
            g.deliveryAssignmentNotes = deliveryNotes || null;
            g.assignedByUid = auth.uid;
            g.assignedByEmail = auth.email;
            g.assignedAtMs = now;
            if (expectedDateRaw) {
              const parsedMs = Date.parse(expectedDateRaw);
              if (Number.isFinite(parsedMs) && parsedMs > 0) {
                g.estimatedDeliveryMs = parsedMs;
              }
            }
            if (markOutForDelivery && g.status !== 'delivered' && g.status !== 'cancelled') {
              appendGroupLifecycleEvent(g, {
                status: 'out_for_delivery',
                note: deliveryNotes || `Out for delivery with ${deliveryManName} (${courierName}) · Assignment #${deliveryAssignmentId}`,
                actorRole: 'admin',
                actorUid: auth.uid,
                source: 'manual_scan',
                courierName,
                atMs: now,
              });
              syncOrderCommissionLifecycle(store, o, g, auth.uid);
              o.status = recomputeParentOrderStatus(o);
              o.updatedAtMs = now;
            } else {
              g.trackingEvents.push({
                status: g.status,
                note: deliveryNotes || `Courier assigned: ${courierName} · Rider: ${deliveryManName} (ID: ${deliveryAssignmentId})`,
                actorRole: 'admin',
                actorUid: auth.uid,
                source: 'system',
                courierName,
                timestampMs: now,
              });
            }
            g.updatedAtMs = now;
            pushAudit(store, {
              actorUid: auth.uid,
              actorEmail: auth.email,
              actorRole: 'admin',
              action: 'admin_manual_delivery_assignment',
              targetType: 'order',
              targetId: g.groupId,
              details: `Assigned ${deliveryManName} (${courierName}, Assignment ${deliveryAssignmentId}) to ${g.groupId}${markOutForDelivery ? ' [Out for Delivery]' : ''}.`,
            });
            saveStore(store);
            const phoneHint = markOutForDelivery ? ` Contact Rider: ${deliveryManName} (${deliveryManPhone}).` : ' Their phone number will be shown when Out for Delivery.';
            safeNotify({
              targetUid: o.buyerUid,
              eventType: 'marketplace_delivery_assigned',
              title: markOutForDelivery ? `Out for Delivery · ${o.orderId}` : `Courier Assigned · ${o.orderId}`,
              message: `${courierName} (${deliveryManName}) assigned to your parcel #${trackingNumber || g.groupId}.${phoneHint}`,
              priority: 'high',
              dedupeKey: `mkt_manual_assign_${g.groupId}_${deliveryAssignmentId}`,
            });
            res.json({ ok: true, group: g });
            return;
          }
        }
        res.status(404).json({ ok: false, error: 'Fulfillment group not found.' });
        return;
      }

      const partnerId = safeStr(req.body?.partnerId, 80);
      const dp = store.deliveryPartners[partnerId];
      if (!dp || dp.status !== 'approved') {
        res.status(400).json({ ok: false, error: 'Select an approved delivery partner.' });
        return;
      }
      for (const o of Object.values(store.orders)) {
        const g = o.fulfillmentGroups.find((x) => x.groupId === req.params.groupId);
        if (g) {
          g.assignedDeliveryPartnerId = dp.partnerId;
          g.assignedDeliveryPartnerName = dp.name;
          g.assignedDeliveryPartnerPhone = dp.phone || null;
          g.assignedDeliveryPartnerPhoto = dp.profilePhotoUrl || null;
          g.deliveryAssignmentId = g.deliveryAssignmentId || `DAS-${now.toString(36).toUpperCase()}`;
          g.assignedByUid = auth.uid;
          g.assignedByEmail = auth.email;
          g.assignedAtMs = now;
          g.deliveryAccepted = null;
          g.deliveryRejectedReason = null;
          g.deliveryMethod = 'nexus_delivery';
          g.courierName = dp.name;
          g.trackingEvents.push({
            status: g.status,
            note: `Assigned to delivery partner ${dp.name} (ID: ${g.deliveryAssignmentId})`,
            actorRole: 'admin',
            actorUid: auth.uid,
            source: 'system',
            courierName: dp.name,
            timestampMs: now,
          });
          g.updatedAtMs = now;
          saveStore(store);
          safeNotify({
            targetUid: dp.uid,
            eventType: 'marketplace_delivery_assigned',
            title: `New Parcel Assigned · ${g.groupId}`,
            message: `Order ${o.orderId} assigned to you for delivery in ${o.shippingAddress.division}.`,
            priority: 'high',
            dedupeKey: `mkt_assign_${g.groupId}_${dp.partnerId}`,
          });
          safeNotify({
            targetUid: o.buyerUid,
            eventType: 'marketplace_delivery_assigned',
            title: `Courier Assigned · ${o.orderId}`,
            message: `A verified delivery partner (${dp.name}) has been assigned to your parcel. Their phone number will be shown when Out for Delivery.`,
            priority: 'normal',
            dedupeKey: `mkt_buyer_assign_${g.groupId}_${dp.partnerId}`,
          });
          res.json({ ok: true, group: g });
          return;
        }
      }
      res.status(404).json({ ok: false, error: 'Fulfillment group not found.' });
    });
  });

  app.post('/api/marketplace/admin/campaigns', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const now = Date.now();
      const c: MarketplaceCampaign = {
        id: safeStr(req.body?.id, 60) || genId('mcamp'),
        title: safeStr(req.body?.title, 100) || 'Campaign',
        slug: slugify(safeStr(req.body?.title, 60) || 'campaign'),
        type: safeStr(req.body?.type, 32) as MarketplaceCampaign['type'] || 'flash_sale',
        description: safeStr(req.body?.description, 400),
        bannerUrl: safeStr(req.body?.bannerUrl, 800_000),
        accentColor: safeStr(req.body?.accentColor, 20) || '#25D366',
        discountBoostPercent: Math.max(0, Math.min(80, Number(req.body?.discountBoostPercent || 0))),
        commissionOverridePercent: req.body?.commissionOverridePercent === null || req.body?.commissionOverridePercent === undefined || req.body?.commissionOverridePercent === ''
          ? null
          : Math.max(0, Math.min(60, Number(req.body.commissionOverridePercent))),
        productIds: Array.isArray(req.body?.productIds) ? req.body.productIds : [],
        maxQuantityPerOrder: Math.max(0, Math.floor(Number(req.body?.maxQuantityPerOrder || 0))),
        startsAtMs: Number(req.body?.startsAtMs || now),
        endsAtMs: Number(req.body?.endsAtMs || now + 7 * 86400_000),
        active: req.body?.active !== false,
        createdAtMs: now,
      };
      store.campaigns[c.id] = c;
      saveStore(store);
      res.json({ ok: true, campaign: c });
    });
  });

  app.delete('/api/marketplace/admin/campaigns/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      delete store.campaigns[req.params.id];
      saveStore(store);
      res.json({ ok: true });
    });
  });

  app.post('/api/marketplace/admin/coupons', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const code = safeStr(req.body?.code, 30).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (code.length < 3) {
        res.status(400).json({ ok: false, error: 'Code must be at least 3 chars.' });
        return;
      }
      const dup = Object.values(store.coupons).find((c) => c.code.toUpperCase() === code);
      if (dup) {
        res.status(409).json({ ok: false, error: `Voucher code "${code}" already exists.` });
        return;
      }
      const rawScope = safeStr(req.body?.scope, 24);
      const scope: MarketplaceCoupon['scope'] =
        rawScope === 'category' || rawScope === 'seller' || rawScope === 'free_delivery' ? rawScope : 'platform';
      const categoryIds = Array.isArray(req.body?.categoryIds)
        ? req.body.categoryIds.map((x: unknown) => safeStr(x, 60)).filter(Boolean).slice(0, 20)
        : [];
      const sellerId = scope === 'seller' ? safeStr(req.body?.sellerId, 80) || null : null;
      const accentRaw = safeStr(req.body?.accentTheme, 20);
      const accentTheme: MarketplaceCoupon['accentTheme'] =
        accentRaw === 'emerald' || accentRaw === 'dark' || accentRaw === 'purple' ? accentRaw : 'orange';
      const now = Date.now();
      const startsAtMs = Number(req.body?.startsAtMs) > 0 ? Number(req.body.startsAtMs) : now;
      const endsAtMs =
        Number(req.body?.endsAtMs) > startsAtMs
          ? Number(req.body.endsAtMs)
          : startsAtMs + Math.max(1, Number(req.body?.durationDays || 30)) * 86400_000;

      const coupon: MarketplaceCoupon = {
        id: genId('mcpn'),
        code,
        title: safeStr(req.body?.title, 80) || 'NEXUS Daraz Voucher',
        subtitle: safeStr(req.body?.subtitle, 140) || undefined,
        badgeText: safeStr(req.body?.badgeText, 30) || undefined,
        scope,
        categoryIds: scope === 'category' ? categoryIds : undefined,
        sellerId,
        discountType: req.body?.discountType === 'fixed_bdt' ? 'fixed_bdt' : 'percent',
        discountValue: Math.max(1, Number(req.body?.discountValue || 10)),
        maxDiscountBdt: req.body?.maxDiscountBdt ? Number(req.body.maxDiscountBdt) : null,
        minOrderAmountBdt: Math.max(0, Number(req.body?.minOrderAmountBdt || 0)),
        usageLimitTotal: Math.max(1, Math.floor(Number(req.body?.usageLimitTotal || 500))),
        usageLimitPerUser: Math.max(1, Math.floor(Number(req.body?.usageLimitPerUser || 1))),
        usedCount: 0,
        usedByMap: {},
        collectible: req.body?.collectible !== false,
        accentTheme,
        startsAtMs,
        endsAtMs,
        active: req.body?.active !== false,
        createdByUid: auth.uid,
        createdAtMs: now,
      };
      store.coupons[coupon.id] = coupon;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'coupon_create',
        targetType: 'coupon',
        targetId: coupon.id,
        details: `Created ${scope} voucher "${coupon.code}" (${coupon.discountType === 'percent' ? `${coupon.discountValue}%` : `৳${coupon.discountValue}`}).`,
      });
      saveStore(store);
      void syncMarketplaceEntityToFirestoreRest('marketplace_coupons', coupon.id, coupon as unknown as Record<string, unknown>, auth.idToken);
      res.json({ ok: true, coupon });
    });
  });

  app.patch('/api/marketplace/admin/coupons/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const c = store.coupons[req.params.id];
      if (!c) {
        res.status(404).json({ ok: false, error: 'Voucher not found.' });
        return;
      }
      const b = req.body || {};
      if (typeof b.title === 'string' && b.title.trim()) c.title = safeStr(b.title, 80);
      if (typeof b.subtitle === 'string') c.subtitle = safeStr(b.subtitle, 140) || undefined;
      if (typeof b.badgeText === 'string') c.badgeText = safeStr(b.badgeText, 30) || undefined;
      if (b.scope === 'platform' || b.scope === 'category' || b.scope === 'seller' || b.scope === 'free_delivery') {
        c.scope = b.scope;
      }
      if (Array.isArray(b.categoryIds)) {
        c.categoryIds = b.categoryIds.map((x: unknown) => safeStr(x, 60)).filter(Boolean).slice(0, 20);
      }
      if (b.sellerId === null || typeof b.sellerId === 'string') {
        c.sellerId = c.scope === 'seller' ? safeStr(b.sellerId, 80) || null : null;
      }
      if (b.discountType === 'fixed_bdt' || b.discountType === 'percent') c.discountType = b.discountType;
      if (typeof b.discountValue === 'number') c.discountValue = Math.max(1, roundMoney(b.discountValue));
      if (b.maxDiscountBdt === null || typeof b.maxDiscountBdt === 'number') {
        c.maxDiscountBdt = b.maxDiscountBdt === null ? null : Math.max(0, roundMoney(b.maxDiscountBdt));
      }
      if (typeof b.minOrderAmountBdt === 'number') c.minOrderAmountBdt = Math.max(0, roundMoney(b.minOrderAmountBdt));
      if (typeof b.usageLimitTotal === 'number') c.usageLimitTotal = Math.max(1, Math.floor(b.usageLimitTotal));
      if (typeof b.usageLimitPerUser === 'number') c.usageLimitPerUser = Math.max(1, Math.floor(b.usageLimitPerUser));
      if (typeof b.collectible === 'boolean') c.collectible = b.collectible;
      if (b.accentTheme === 'orange' || b.accentTheme === 'emerald' || b.accentTheme === 'dark' || b.accentTheme === 'purple') {
        c.accentTheme = b.accentTheme;
      }
      if (typeof b.active === 'boolean') c.active = b.active;
      if (typeof b.durationDays === 'number' && b.durationDays > 0) {
        c.endsAtMs = Date.now() + Math.max(1, Math.floor(b.durationDays)) * 86400_000;
      } else {
        if (typeof b.startsAtMs === 'number' && b.startsAtMs > 0) c.startsAtMs = b.startsAtMs;
        if (typeof b.endsAtMs === 'number' && b.endsAtMs > c.startsAtMs) c.endsAtMs = b.endsAtMs;
      }
      saveStore(store);
      void syncMarketplaceEntityToFirestoreRest('marketplace_coupons', c.id, c as unknown as Record<string, unknown>, auth.idToken);
      res.json({ ok: true, coupon: c });
    });
  });

  app.delete('/api/marketplace/admin/coupons/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      delete store.coupons[req.params.id];
      saveStore(store);
      void deleteMarketplaceEntityFromFirestoreRest('marketplace_coupons', req.params.id, auth.idToken);
      res.json({ ok: true });
    });
  });

  app.patch('/api/marketplace/admin/reviews/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const r = store.reviews[req.params.id];
      if (!r) {
        res.status(404).json({ ok: false, error: 'Review not found.' });
        return;
      }
      if (req.body?.status === 'published' || req.body?.status === 'hidden' || req.body?.status === 'removed') {
        r.status = req.body.status;
      }
      if (typeof req.body?.flaggedFake === 'boolean') r.flaggedFake = req.body.flaggedFake;
      saveStore(store);
      res.json({ ok: true, review: r });
    });
  });

  // ─── PRODUCT Q&A (BUYER QUESTION + SELLER/ADMIN ANSWER) ──────────────────
  app.get('/api/marketplace/products/:id/questions', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    if (!store.products[req.params.id]) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }
    const questions = (store.questions?.[req.params.id] || [])
      .slice()
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ ok: true, questions });
  });

  app.post('/api/marketplace/products/:id/questions', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const text = safeStr(req.body?.question, 500);
    if (text.length < 5) {
      res.status(400).json({ ok: false, error: 'Question must be at least 5 characters.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const product = store.products[req.params.id];
      if (!product || product.status !== 'active') {
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }
      if (!store.questions) store.questions = {};
      if (!Array.isArray(store.questions[product.id])) store.questions[product.id] = [];
      const q: MarketplaceProductQuestion = {
        id: genId('pq'),
        productId: product.id,
        askerUid: auth.uid,
        askerName: auth.displayName || auth.email?.split('@')[0] || 'Buyer',
        question: text,
        createdAtMs: Date.now(),
      };
      store.questions[product.id].unshift(q);
      if (store.questions[product.id].length > 200) store.questions[product.id].length = 200;
      saveStore(store);
      const seller = store.sellers[product.sellerId];
      if (seller && seller.ownerUid !== auth.uid) {
        safeNotify({
          targetUid: seller.ownerUid,
          eventType: 'marketplace_question',
          title: `New question on ${product.name}`,
          message: text.slice(0, 120),
          dedupeKey: `pq_${q.id}`,
        });
      }
      res.status(201).json({ ok: true, question: q });
    });
  });

  app.post('/api/marketplace/products/:id/questions/:qId/answer', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const answerText = safeStr(req.body?.answer, 800);
    if (answerText.length < 2) {
      res.status(400).json({ ok: false, error: 'Please write a valid answer.' });
      return;
    }
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const product = store.products[req.params.id];
      if (!product) {
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }
      const seller = findSellerByOwnerUid(store, auth.uid);
      const isProductSeller = Boolean(seller && seller.sellerId === product.sellerId);
      if (!isAdmin && !isProductSeller) {
        res.status(403).json({ ok: false, error: 'Only the product seller or an Admin can answer questions.' });
        return;
      }
      const list = store.questions?.[product.id] || [];
      const target = list.find((item) => item.id === req.params.qId);
      if (!target) {
        res.status(404).json({ ok: false, error: 'Question not found.' });
        return;
      }
      target.answer = answerText;
      target.answeredByUid = auth.uid;
      target.answeredByName = isProductSeller && seller ? seller.storeName : 'NEXUS Admin';
      target.answeredAtMs = Date.now();
      saveStore(store);
      if (target.askerUid !== auth.uid) {
        safeNotify({
          targetUid: target.askerUid,
          eventType: 'marketplace_question_answer',
          title: `Seller answered your question on ${product.name}`,
          message: answerText.slice(0, 120),
          dedupeKey: `pqa_${target.id}`,
        });
      }
      res.json({ ok: true, question: target });
    });
  });

  // ─── ADMIN DYNAMIC CATEGORY CRUD ─────────────────────────────────────────
  app.post('/api/marketplace/admin/categories', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const rawName = safeStr(req.body?.name, 60);
    if (rawName.length < 2) {
      res.status(400).json({ ok: false, error: 'Category name is required (min 2 characters).' });
      return;
    }
    const idInput = safeStr(req.body?.id, 40) || slugify(rawName);
    const id = slugify(idInput);
    const iconName = safeStr(req.body?.iconName, 40) || 'Package';
    const rawImageUrl = safeStr(req.body?.imageUrl, 800_000);
    const imageUrl = rawImageUrl && isSafeMediaUrl(rawImageUrl) ? rawImageUrl : undefined;
    const description = safeStr(req.body?.description, 240) || undefined;
    const aiKeywords = Array.isArray(req.body?.aiKeywords)
      ? req.body.aiKeywords.map((k: unknown) => safeStr(k, 40).toLowerCase()).filter(Boolean).slice(0, 30)
      : undefined;
    const subcategories = Array.isArray(req.body?.subcategories)
      ? req.body.subcategories.map((s: unknown) => safeStr(s, 40)).filter(Boolean).slice(0, 20)
      : [];
    const commissionType: MarketplaceCommissionType = req.body?.commissionType === 'fixed_bdt' ? 'fixed_bdt' : 'percent';
    const commissionPercent = Math.max(0, Math.min(60, roundMoney(Number(req.body?.commissionPercent ?? 10))));
    const commissionFixedBdt =
      req.body?.commissionFixedBdt !== undefined && req.body?.commissionFixedBdt !== null
        ? Math.max(0, Math.min(50000, roundMoney(Number(req.body.commissionFixedBdt))))
        : null;
    const sortOrder = Math.max(1, Math.min(999, Math.round(Number(req.body?.sortOrder ?? 50))));
    const active = req.body?.active !== false;

    await withMarketplaceLock(async () => {
      const store = loadStore();
      if (!Array.isArray(store.config.categories)) store.config.categories = structuredClone(DEFAULT_CATEGORIES);
      const idx = store.config.categories.findIndex((c) => c.id === id);
      const record: MarketplaceCategory = {
        id,
        name: rawName,
        slug: id,
        iconName,
        ...(imageUrl !== undefined ? { imageUrl } : idx >= 0 && req.body?.imageUrl === '' ? { imageUrl: '' } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(aiKeywords !== undefined ? { aiKeywords } : {}),
        subcategories,
        commissionType,
        commissionPercent,
        commissionFixedBdt,
        sortOrder,
        active,
      };
      if (idx >= 0) {
        store.config.categories[idx] = { ...store.config.categories[idx], ...record };
      } else {
        store.config.categories.push(record);
      }
      store.config.categories.sort((a, b) => a.sortOrder - b.sortOrder);
      store.config.updatedAtMs = Date.now();
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: idx >= 0 ? 'category_update' : 'category_create',
        targetType: 'config',
        targetId: id,
        details: `${idx >= 0 ? 'Updated' : 'Created'} category "${rawName}" (${commissionType === 'fixed_bdt' ? `৳${commissionFixedBdt || 0}/unit` : `${commissionPercent}%`} commission, active=${active}).`,
      });
      saveStore(store);
      res.json({ ok: true, category: record, categories: store.config.categories });
    });
  });

  app.delete('/api/marketplace/admin/categories/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const before = (store.config.categories || []).length;
      store.config.categories = (store.config.categories || []).filter((c) => c.id !== req.params.id);
      if (store.config.categories.length === before) {
        res.status(404).json({ ok: false, error: 'Category not found.' });
        return;
      }
      store.config.updatedAtMs = Date.now();
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'category_delete',
        targetType: 'config',
        targetId: req.params.id,
        details: `Deleted category "${req.params.id}".`,
      });
      saveStore(store);
      res.json({ ok: true, categories: store.config.categories });
    });
  });

  app.get('/api/marketplace/admin/identities', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const q = safeStr(req.query.q, 80).toLowerCase();
    const accountTypeFilter = safeStr(req.query.accountType, 24).toLowerCase();
    const store = loadStore();
    const orderInfoByUid = new Map<string, { name: string; email: string; phone: string }>();
    for (const o of Object.values(store.orders || {})) {
      if (!o?.buyerUid) continue;
      const cur = orderInfoByUid.get(o.buyerUid);
      orderInfoByUid.set(o.buyerUid, {
        name: o.buyerName || cur?.name || '',
        email: o.buyerEmail || cur?.email || '',
        phone: o.buyerPhone || o.shippingAddress?.phone || cur?.phone || '',
      });
    }
    const uidSet = new Set<string>([
      ...Object.keys(store.buyers),
      ...Object.values(store.sellers).map((s) => s.ownerUid),
      ...Object.values(store.sellerApplications || {}).map((a) => a.applicantUid),
      ...Array.from(orderInfoByUid.keys()),
    ]);
    const allIdentities = Array.from(uidSet).map((uid) => {
      const buyer = store.buyers[uid];
      const seller = findSellerByOwnerUid(store, uid);
      const appRec = findLatestApplicationByUid(store, uid);
      const ordMeta = orderInfoByUid.get(uid);
      const displayName =
        buyer?.displayName || seller?.ownerName || appRec?.ownerName || ordMeta?.name || 'NEXUS Member';
      const email = buyer?.email || seller?.ownerEmail || appRec?.registeredEmail || ordMeta?.email || '';
      const phone = buyer?.phone || seller?.phone || appRec?.phone || ordMeta?.phone || '';
      const authProvider = buyer?.authProvider || 'email';
      const hasSellerRole = Boolean(seller || (appRec && appRec.status !== 'DRAFT'));
      const accountType: 'Buyer' | 'Seller' | 'Buyer + Seller' =
        hasSellerRole && buyer ? 'Buyer + Seller' : hasSellerRole ? 'Seller' : 'Buyer';
      return {
        identity: buildPublicIdentity(store, uid),
        displayName,
        email,
        phone,
        authProvider,
        accountType,
        buyerOrdersCount: buyer?.ordersCount || 0,
        buyerFollowersCount: buyer?.followerUids?.length || 0,
        seller,
        application: appRec || null,
        publicBio: safeStr(buyer?.publicBio, 180),
        shoppingInterests: Array.isArray(buyer?.shoppingInterests) ? buyer.shoppingInterests : [],
        updatedAtMs: Math.max(buyer?.updatedAtMs || 0, seller?.updatedAtMs || 0, appRec?.updatedAtMs || 0),
      };
    });

    const filteredIdentities = allIdentities
      .filter((row) => {
        if (accountTypeFilter && accountTypeFilter !== 'all') {
          if (accountTypeFilter === 'buyer' && row.accountType === 'Seller') return false;
          if (accountTypeFilter === 'seller' && row.accountType === 'Buyer') return false;
          if (accountTypeFilter === 'both' && row.accountType !== 'Buyer + Seller') return false;
        }
        if (q) {
          const hay = `${row.identity.uid} ${row.displayName} ${row.email} ${row.phone} ${row.accountType} ${row.seller?.storeName || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

    const reviews = Object.values(store.reviews)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 60);
    res.json({
      ok: true,
      identities: filteredIdentities,
      reviews,
      counts: {
        totalBuyers: Object.keys(store.buyers).length,
        totalSellers: Object.keys(store.sellers).length,
        verifiedSellers: Object.values(store.sellers).filter((s) => isSellerCurrentlyVerified(s)).length,
        pendingSellers: Object.values(store.sellers).filter((s) => s.status === 'pending').length,
        suspendedOrDeactivated: Object.values(store.sellers).filter(
          (s) => s.status === 'suspended' || s.status === 'deactivated' || s.status === 'banned'
        ).length,
      },
    });
  });

  app.patch('/api/marketplace/admin/users/:uid/mobile', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const targetUid = safeStr(req.params.uid, 128);
    const cleanPhone = normalizePhoneSafe(req.body?.phone);
    if (!targetUid || !cleanPhone) {
      res.status(400).json({ ok: false, error: 'Valid UID and mobile number (7–15 digits) are required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const now = Date.now();
      const buyer = getOrCreateBuyer(store, targetUid);
      buyer.phone = cleanPhone;
      buyer.mobileUpdatedAtMs = now;
      buyer.phoneVerifiedOtp = false;
      buyer.updatedAtMs = now;

      const seller = findSellerByOwnerUid(store, targetUid);
      if (seller) {
        seller.phone = cleanPhone;
        seller.updatedAtMs = now;
      }
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'admin_user_mobile_updated',
        targetType: 'config',
        targetId: targetUid,
        details: `Admin updated mobile number for user ${targetUid} (no OTP required).`,
      });
      saveStore(store);
      res.json({ ok: true, uid: targetUid, phone: cleanPhone });
    });
  });

  // ─── ADMIN SELLER APPLICATION REVIEW & ROLE SYNC ──────────────────────────
  app.get('/api/marketplace/admin/seller-applications', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const store = loadStore();
    const q = safeStr(req.query.q, 80).toLowerCase();
    const statusFilter = safeStr(req.query.status, 30).toUpperCase();
    const allApps = Object.values(store.sellerApplications || {}).sort(
      (a, b) => b.updatedAtMs - a.updatedAtMs
    );
    const filtered = allApps.filter((a) => {
      if (statusFilter && statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (q) {
        const hay = `${a.applicationId} ${a.ownerName} ${a.registeredEmail} ${a.storeName} ${a.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const mailStatus = getAuthMailStatus();
    res.json({
      ok: true,
      applications: filtered,
      counts: {
        total: allApps.length,
        pending: allApps.filter((a) => a.status === 'PENDING').length,
        infoRequested: allApps.filter((a) => a.status === 'INFO_REQUESTED').length,
        approved: allApps.filter((a) => a.status === 'APPROVED' || a.status === 'REACTIVATED').length,
        rejected: allApps.filter((a) => a.status === 'REJECTED').length,
        suspended: allApps.filter((a) => a.status === 'SUSPENDED').length,
      },
      emailService: {
        configured: mailStatus.emailTransportConfigured,
        provider: mailStatus.provider,
        fromAddressMasked: mailStatus.fromAddressMasked,
      },
    });
  });

  app.post('/api/marketplace/admin/seller-applications/:applicationId/review', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const actionRaw = safeStr(req.body?.action, 30).toUpperCase();
    const note = safeStr(req.body?.note, 400);
    const validActions = ['APPROVE', 'REJECT', 'REQUEST_INFO', 'SUSPEND', 'REACTIVATE'] as const;
    if (!validActions.includes(actionRaw as (typeof validActions)[number])) {
      res.status(400).json({ ok: false, error: 'Invalid review action.' });
      return;
    }

    await withMarketplaceLock(async () => {
      const store = loadStore();
      const appRecord = store.sellerApplications[req.params.applicationId];
      if (!appRecord) {
        res.status(404).json({ ok: false, error: 'Seller application not found.' });
        return;
      }
      const now = Date.now();
      let seller = appRecord.sellerId ? store.sellers[appRecord.sellerId] : findSellerByOwnerUid(store, appRecord.applicantUid);
      let nextStatus: MarketplaceSellerApplicationStatus = appRecord.status;
      let emailSubject = '';
      let emailHeading = '';
      let emailBadge = 'SELLER UPDATE';
      let emailLines: string[] = [];

      if (actionRaw === 'APPROVE' || actionRaw === 'REACTIVATE') {
        nextStatus = actionRaw === 'REACTIVATE' ? 'REACTIVATED' : 'APPROVED';
        if (!seller) {
          const sellerId = genId('seller');
          seller = {
            sellerId,
            ownerUid: appRecord.applicantUid,
            ownerEmail: appRecord.registeredEmail,
            ownerName: appRecord.ownerName,
            storeName: appRecord.storeName,
            storeSlug: `${slugify(appRecord.storeName)}-${sellerId.slice(-4)}`,
            logoUrl: appRecord.logoUrl || '',
            coverUrl: appRecord.coverUrl || '',
            description: appRecord.storeDescription,
            categories: [appRecord.storeCategory || 'electronics'],
            phone: appRecord.phone,
            city: appRecord.city || '',
            verifiedBadge: true,
            isOfficialStore: false,
            isFeatured: false,
            status: 'approved',
            vipVerifiedAtApply: appRecord.vipVerifiedAtApply,
            vipActiveCached: appRecord.vipVerifiedAtApply,
            vipGraceUntilMs: null,
            customCommissionPercent: null,
            ratingAvg: 0,
            ratingCount: 0,
            totalSalesCount: 0,
            totalProductsCount: 0,
            followersCount: 0,
            responseRatePercent: 100,
            walletBalanceBdt: 0,
            pendingBalanceBdt: 0,
            totalEarnedBdt: 0,
            totalWithdrawnBdt: 0,
            appliedAtMs: appRecord.submittedAtMs,
            approvedAtMs: now,
            updatedAtMs: now,
          };
          store.sellers[sellerId] = seller;
        } else {
          seller.status = 'approved';
          seller.verifiedBadge = true;
          seller.statusReason = note || '';
          if (!seller.approvedAtMs) seller.approvedAtMs = now;
          seller.updatedAtMs = now;
        }
        appRecord.sellerId = seller.sellerId;
        appRecord.rejectionReason = '';
        appRecord.infoRequestMessage = '';
        emailBadge = 'VERIFIED SELLER ACTIVATED';
        emailSubject = actionRaw === 'REACTIVATE'
          ? `NEXUS Marketplace — Seller Account Reactivated (${appRecord.storeName})`
          : `NEXUS Marketplace — Seller Application Approved (${appRecord.storeName})`;
        emailHeading = actionRaw === 'REACTIVATE' ? 'Your Seller Account is Active Again' : 'Congratulations! You are now a Verified Seller';
        emailLines = [
          `Hello ${appRecord.ownerName},`,
          `Your seller store "${appRecord.storeName}" (Application ${appRecord.applicationId}) has been ${actionRaw === 'REACTIVATE' ? 'reactivated' : 'approved'} by an authorized NEXUS Admin.`,
          `Your Seller Dashboard, store customization, product uploads, and order management are now enabled.`,
          ...(note ? [`Admin Note: ${note}`] : []),
        ];
      } else if (actionRaw === 'REJECT') {
        nextStatus = 'REJECTED';
        appRecord.rejectionReason = note || 'Application did not meet verification requirements.';
        if (seller) {
          seller.status = 'rejected';
          seller.verifiedBadge = false;
          seller.statusReason = appRecord.rejectionReason;
          seller.updatedAtMs = now;
        }
        emailBadge = 'APPLICATION REJECTED';
        emailSubject = `NEXUS Marketplace — Seller Application Update (${appRecord.applicationId})`;
        emailHeading = 'Update on Your Seller Application';
        emailLines = [
          `Hello ${appRecord.ownerName},`,
          `We could not approve your seller application (${appRecord.applicationId}) for "${appRecord.storeName}".`,
          `Reason: ${appRecord.rejectionReason}`,
          `Your NEXUS Buyer Account remains active. You may update your details and resubmit if allowed by Marketplace settings.`,
        ];
      } else if (actionRaw === 'REQUEST_INFO') {
        nextStatus = 'INFO_REQUESTED';
        appRecord.infoRequestMessage = note || 'Please provide clearer store details and verification documents.';
        if (seller) {
          seller.status = 'info_requested';
          seller.statusReason = appRecord.infoRequestMessage;
          seller.updatedAtMs = now;
        }
        emailBadge = 'ACTION REQUIRED';
        emailSubject = `NEXUS Marketplace — More Information Needed (${appRecord.applicationId})`;
        emailHeading = 'Additional Information Requested';
        emailLines = [
          `Hello ${appRecord.ownerName},`,
          `An Admin reviewed your seller application (${appRecord.applicationId}) for "${appRecord.storeName}" and requested additional details:`,
          `Message: ${appRecord.infoRequestMessage}`,
          `Open Marketplace → Seller Studio to update and resubmit your application.`,
        ];
      } else if (actionRaw === 'SUSPEND') {
        nextStatus = 'SUSPENDED';
        if (seller) {
          seller.status = 'suspended';
          seller.verifiedBadge = false;
          seller.statusReason = note || 'Temporarily suspended by Admin.';
          seller.updatedAtMs = now;
        }
        emailBadge = 'SELLER SUSPENDED';
        emailSubject = `NEXUS Marketplace — Seller Account Suspended (${appRecord.storeName})`;
        emailHeading = 'Important Notice About Your Seller Store';
        emailLines = [
          `Hello ${appRecord.ownerName},`,
          `Your seller store "${appRecord.storeName}" has been temporarily suspended by an authorized Admin.`,
          `Reason: ${note || 'Policy review required.'}`,
          `Your Buyer Account, historical orders, products, and financial records remain preserved.`,
        ];
      }

      // Sync verified badge across seller's products without deleting historical data
      if (seller) {
        const verifiedNow = isSellerCurrentlyVerified(seller);
        for (const p of Object.values(store.products)) {
          if (p.sellerId === seller.sellerId) {
            p.sellerVerified = verifiedNow;
            p.sellerIsOfficial = Boolean(verifiedNow && seller.isOfficialStore);
          }
        }
      }

      appRecord.status = nextStatus;
      appRecord.adminNote = note;
      appRecord.reviewedAtMs = now;
      appRecord.reviewedByUid = auth.uid;
      appRecord.reviewedByEmail = auth.email;
      appRecord.updatedAtMs = now;
      appRecord.auditHistory.push({
        action: `admin_${actionRaw.toLowerCase()}`,
        statusAfter: nextStatus,
        note: note || `Admin executed ${actionRaw}.`,
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        atMs: now,
      });

      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `seller_app_${actionRaw.toLowerCase()}`,
        targetType: 'seller_application',
        targetId: appRecord.applicationId,
        details: `${actionRaw} on "${appRecord.storeName}" (${appRecord.registeredEmail}). Note: ${note || 'none'}.`,
      });
      saveStore(store);

      sendMarketplaceEmailSafe({
        to: appRecord.registeredEmail,
        subject: emailSubject,
        badge: emailBadge,
        heading: emailHeading,
        bodyLines: emailLines,
      });
      safeNotify({
        targetUid: appRecord.applicantUid,
        eventType: `marketplace_seller_app_${actionRaw.toLowerCase()}`,
        title: emailHeading,
        message: note ? `${appRecord.storeName}: ${note}` : `Application ${appRecord.applicationId} is now ${nextStatus}.`,
        priority: 'high',
        dedupeKey: `mkt_app_rev_${appRecord.applicationId}_${actionRaw}_${now}`,
      });

      res.json({
        ok: true,
        application: appRecord,
        seller: seller || null,
        identity: buildPublicIdentity(store, appRecord.applicantUid),
      });
    });
  });

  // ─── PHASE 4: DARAZ/AMAZON ORDER LIFECYCLE, LIVE GPS, INVOICES, RETURNS, REFUNDS & SETTLEMENTS ──

  app.get('/api/marketplace/orders/:orderId/track', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const store = loadStore();
    const order = store.orders[req.params.orderId];
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order not found.' });
      return;
    }
    const isBuyer = order.buyerUid === auth.uid;
    const seller = findSellerByOwnerUid(store, auth.uid);
    const dp = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid);
    const authorizedGroups = order.fulfillmentGroups.filter(
      (g) =>
        isAdmin ||
        isBuyer ||
        (seller && g.sellerId === seller.sellerId) ||
        (dp && g.assignedDeliveryPartnerId === dp.partnerId)
    );
    if (authorizedGroups.length === 0) {
      res.status(403).json({ ok: false, error: 'Not authorized to track this order.' });
      return;
    }
    res.json({
      ok: true,
      orderId: order.orderId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      createdAtMs: order.createdAtMs,
      shippingSummary: {
        city: order.shippingAddress.city,
        division: order.shippingAddress.division,
        area: order.shippingAddress.area,
        recipientName: order.shippingAddress.recipientName,
      },
      courierProviders: computeCourierStatuses(),
      groups: authorizedGroups.map((g) => {
        const hasAssigned = Boolean(g.assignedDeliveryPartnerId || g.assignedDeliveryPartnerName);
        const isCompletedOrFailed = [
          'delivered',
          'failed_delivery',
          'cancelled',
          'returned',
          'returned_to_seller',
          'return_in_transit',
          'refunded',
        ].includes(g.status);
        const allowBuyerContact = store.config.showDeliveryAgentContactToBuyer !== false;
        const canBuyerSeePhone =
          isBuyer && g.status === 'out_for_delivery' && allowBuyerContact;
        const canSeeAgentPhone =
          Boolean(isAdmin || (dp && g.assignedDeliveryPartnerId === dp.partnerId) || canBuyerSeePhone);
        const canSeeRiderIdentity =
          hasAssigned && (isBuyer || isAdmin || (dp && g.assignedDeliveryPartnerId === dp.partnerId));
        const contactHiddenReason =
          isBuyer && g.status !== 'out_for_delivery'
            ? isCompletedOrFailed
              ? 'Delivery agent phone number is hidden after delivery completion or cancellation for privacy.'
              : !allowBuyerContact
                ? 'Delivery agent direct contact sharing is currently disabled by Administration.'
                : 'Delivery agent phone number unlocks automatically when your parcel is Out for Delivery.'
            : null;
        return {
          groupId: g.groupId,
          orderId: g.orderId,
          sellerId: g.sellerId,
          sellerStoreName: g.sellerStoreName,
          status: g.status,
          deliveryMethod: g.deliveryMethod,
          trackingNumber: g.trackingNumber || null,
          courierName: g.courierName || null,
          courierCode: g.courierCode || null,
          courierLogoUrl: g.courierLogoUrl || null,
          courierSupportPhone: g.courierSupportPhone || null,
          courierSupportUrl: g.courierSupportUrl || null,
          courierMode: g.courierMode || null,
          trackingUrl: g.trackingUrl || null,
          estimatedDeliveryMs: g.estimatedDeliveryMs || null,
          pickupLocationName: g.pickupLocationName || null,
          latestLocationName: g.latestLocationName || null,
          latestLat: typeof g.latestLat === 'number' ? g.latestLat : null,
          latestLng: typeof g.latestLng === 'number' ? g.latestLng : null,
          latestAccuracyMeters: typeof g.latestAccuracyMeters === 'number' ? g.latestAccuracyMeters : null,
          latestLocationAtMs: g.latestLocationAtMs || null,
          latestLocationSource: g.latestLocationSource || null,
          liveLocationSharingActive: Boolean(g.liveLocationSharingActive),
          assignedDeliveryPartnerName: canSeeRiderIdentity ? g.assignedDeliveryPartnerName || null : null,
          assignedDeliveryPartnerPhoto: canSeeRiderIdentity ? g.assignedDeliveryPartnerPhoto || null : null,
          assignedDeliveryPartnerPhone:
            hasAssigned && canSeeAgentPhone ? g.assignedDeliveryPartnerPhone || null : null,
          assignedDeliveryAgentWhatsapp:
            hasAssigned && canSeeAgentPhone ? g.assignedDeliveryAgentWhatsapp || null : null,
          deliveryAssignmentId: canSeeRiderIdentity ? g.deliveryAssignmentId || null : null,
          deliveryAssignmentNotes: canSeeRiderIdentity ? g.deliveryAssignmentNotes || null : null,
          assignedByEmail: isAdmin ? g.assignedByEmail || null : null,
          assignedAtMs: isAdmin || canSeeRiderIdentity ? g.assignedAtMs || null : null,
          hideContactAfterCompletion: store.config.hideDeliveryContactAfterCompletion !== false,
          agentContactVisibleNow: Boolean(canSeeAgentPhone),
          agentContactHiddenReason: contactHiddenReason,
          deliveryAttempts: g.deliveryAttempts || [],
          deliveryAttemptCount: g.deliveryAttempts?.length || g.deliveryAttemptCount || 0,
          customerRescheduleRequests: g.customerRescheduleRequests || [],
          returnToSellerReason: g.returnToSellerReason || null,
          returnToSellerConfirmedAtMs: g.returnToSellerConfirmedAtMs || null,
          deliveryInstructions: order.shippingAddress?.deliveryInstructions || '',
          deliveryConfirmation:
            isBuyer || isAdmin || (dp && g.assignedDeliveryPartnerId === dp.partnerId)
              ? g.deliveryConfirmation || null
              : null,
          items: g.items,
          statusHistory: g.statusHistory || [],
          trackingEvents: g.trackingEvents || [],
          updatedAtMs: g.updatedAtMs,
        };
      }),
    });
  });

  app.get('/api/marketplace/orders/:orderId/invoice', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const groupIdFilter = safeStr(req.query?.groupId, 80);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const order = store.orders[req.params.orderId] ||
        Object.values(store.orders).find((o) => o.orderCode === req.params.orderId);
      if (!order) {
        res.status(404).json({ ok: false, error: 'Order not found.' });
        return;
      }
      const isBuyer = order.buyerUid === auth.uid;
      const seller = findSellerByOwnerUid(store, auth.uid);
      const isOrderSeller = Boolean(seller && order.fulfillmentGroups.some((g) => g.sellerId === seller.sellerId));
      const partner = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid && d.status === 'approved');
      const isAssignedCourier = Boolean(
        partner && order.fulfillmentGroups.some((g) => g.assignedDeliveryPartnerId === partner.partnerId)
      );
      if (!isAdmin && !isBuyer && !isOrderSeller && !isAssignedCourier) {
        res.status(403).json({ ok: false, error: 'Not authorized to view this invoice.' });
        return;
      }
      const invoice = buildImmutableInvoice(store, order);
      const branding = buildWaybillBranding(store);
      saveStore(store);

      const scopedSellerId = !isAdmin && !isBuyer && seller ? seller.sellerId : undefined;
      const courierGroupFilter = !isAdmin && !isBuyer && !seller && partner
        ? order.fulfillmentGroups.find((g) => g.assignedDeliveryPartnerId === partner.partnerId)?.groupId
        : undefined;
      const effectiveGroupFilter = groupIdFilter || courierGroupFilter;
      const liveParcels = buildInvoiceParcels(store, order, scopedSellerId).filter(
        (p) => !effectiveGroupFilter || p.groupId === effectiveGroupFilter
      );
      const enrichedItems = invoice.items
        .filter((i) => (!scopedSellerId || i.sellerId === scopedSellerId) && (!effectiveGroupFilter || i.groupId === effectiveGroupFilter))
        .map((i) => {
          const liveItem = order.fulfillmentGroups
            .find((g) => g.groupId === i.groupId)
            ?.items.find((li) => li.productId === i.productId);
          return { ...i, image: i.image || liveItem?.image || undefined };
        });

      if (scopedSellerId || courierGroupFilter) {
        const scopedSubtotal = roundMoney(enrichedItems.reduce((s, i) => s + i.lineSubtotalBdt, 0));
        const scopedDelFee = roundMoney(liveParcels.reduce((s, p) => s + p.deliveryFeeBdt, 0));
        res.json({
          ok: true,
          scopedForSeller: Boolean(scopedSellerId),
          invoice: {
            ...invoice,
            items: enrichedItems,
            parcels: liveParcels,
            branding,
            deliveryInstructions: order.shippingAddress.deliveryInstructions || invoice.deliveryInstructions,
            itemsSubtotalBdt: scopedSubtotal,
            deliveryFeeTotalBdt: scopedDelFee,
            grandTotalBdt: roundMoney(scopedSubtotal + scopedDelFee),
          },
        });
        return;
      }
      res.json({
        ok: true,
        scopedForSeller: false,
        invoice: {
          ...invoice,
          items: enrichedItems,
          parcels: liveParcels,
          branding,
          deliveryInstructions: order.shippingAddress.deliveryInstructions || invoice.deliveryInstructions,
        },
      });
    });
  });

  // Safe QR & Order Code Verification endpoint (ZERO PII for public scans; role-scoped for authenticated owners)
  app.get('/api/marketplace/verify-order', async (req, res) => {
    const token = safeStr(req.query?.token, 120);
    const code = safeStr(req.query?.code, 64).toUpperCase();
    if (!token && !code) {
      res.status(400).json({ ok: false, error: 'Provide an order code (NX-...) or opaque QR verification token.' });
      return;
    }
    const store = loadStore();
    const order = Object.values(store.orders).find(
      (o) =>
        (token && o.verificationToken && o.verificationToken === token) ||
        (code && ((o.orderCode && o.orderCode.toUpperCase() === code) || o.orderId.toUpperCase() === code))
    );
    if (!order) {
      res.status(404).json({ ok: false, verified: false, error: 'Order code could not be verified.' });
      return;
    }
    const meta = ensureOrderVerificationMetadata(store, order);
    if (meta.mutated) saveStore(store);

    const optionalToken = getBearerIdTokenOptional(req);
    let viewerUid = '';
    let viewerEmail = '';
    let viewerRole: 'public' | 'buyer' | 'seller' | 'courier' | 'admin' = 'public';
    let sellerIdScope: string | undefined;
    let courierPartnerId: string | undefined;

    if (optionalToken) {
      try {
        const verified = await verifyFirebaseBearerToken(optionalToken);
        viewerUid = verified.uid;
        viewerEmail = verified.email || '';
        const isAdm = await isAuthorizedAdmin(verified.uid, viewerEmail, optionalToken);
        if (isAdm) {
          viewerRole = 'admin';
        } else if (order.buyerUid === viewerUid) {
          viewerRole = 'buyer';
        } else {
          const seller = findSellerByOwnerUid(store, viewerUid);
          if (seller && order.fulfillmentGroups.some((g) => g.sellerId === seller.sellerId)) {
            viewerRole = 'seller';
            sellerIdScope = seller.sellerId;
          } else {
            const partner = Object.values(store.deliveryPartners).find(
              (d) => d.uid === viewerUid && d.status === 'approved'
            );
            if (partner && order.fulfillmentGroups.some((g) => g.assignedDeliveryPartnerId === partner.partnerId)) {
              viewerRole = 'courier';
              courierPartnerId = partner.partnerId;
            }
          }
        }
      } catch {
        viewerRole = 'public';
      }
    }

    const totalItems = order.fulfillmentGroups.reduce(
      (sum, g) => sum + g.items.reduce((s, it) => s + it.quantity, 0),
      0
    );

    if (viewerRole === 'public') {
      res.json({
        ok: true,
        verified: true,
        authorizedRole: 'public',
        orderCode: meta.orderCode,
        status: order.status,
        issuedAtMs: order.createdAtMs,
        parcelCount: order.fulfillmentGroups.length,
        itemCount: totalItems,
        paymentStatus: order.paymentStatus,
        message: 'Authentic NEXUS Marketplace order verified. Sign in as the buyer, seller, assigned courier, or admin to view private delivery details.',
      });
      return;
    }

    const visibleGroups = order.fulfillmentGroups.filter((g) => {
      if (viewerRole === 'admin' || viewerRole === 'buyer') return true;
      if (viewerRole === 'seller') return g.sellerId === sellerIdScope;
      if (viewerRole === 'courier') return g.assignedDeliveryPartnerId === courierPartnerId;
      return false;
    });

    res.json({
      ok: true,
      verified: true,
      authorizedRole: viewerRole,
      orderId: order.orderId,
      orderCode: meta.orderCode,
      status: order.status,
      issuedAtMs: order.createdAtMs,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      grandTotalBdt:
        viewerRole === 'admin' || viewerRole === 'buyer'
          ? order.grandTotalBdt
          : roundMoney(visibleGroups.reduce((s, g) => s + g.subtotalBdt + g.deliveryFeeBdt, 0)),
      recipientName: order.shippingAddress.recipientName,
      recipientPhone: order.shippingAddress.phone,
      deliveryArea: `${order.shippingAddress.area}, ${order.shippingAddress.city}, ${order.shippingAddress.division}`,
      deliveryStreet:
        viewerRole === 'admin' || viewerRole === 'buyer' || viewerRole === 'courier'
          ? order.shippingAddress.streetAddress
          : undefined,
      parcels: visibleGroups.map((g) => ({
        groupId: g.groupId,
        sellerStoreName: g.sellerStoreName,
        status: g.status,
        courierName: g.courierName,
        trackingNumber: g.trackingNumber || g.shippingLabelCode,
        itemCount: g.items.reduce((s, it) => s + it.quantity, 0),
        codCollectBdt: order.paymentMethod === 'cod' && !g.codCollected ? roundMoney(g.subtotalBdt + g.deliveryFeeBdt) : 0,
      })),
    });
  });

  app.get('/api/marketplace/admin/invoices', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const q = safeStr(req.query?.q, 100).toLowerCase();
    const store = loadStore();
    const rows = Object.values(store.orders)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((order) => {
        const meta = ensureOrderVerificationMetadata(store, order);
        const existingInv = Object.values(store.invoices).find((inv) => inv.orderId === order.orderId);
        return {
          orderId: order.orderId,
          orderCode: meta.orderCode,
          invoiceNumber: existingInv?.invoiceNumber || 'NOT_ISSUED',
          buyerName: order.buyerName,
          grandTotalBdt: order.grandTotalBdt,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          status: order.status,
          parcelCount: order.fulfillmentGroups.length,
          createdAtMs: order.createdAtMs,
        };
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.orderCode.toLowerCase().includes(q) ||
          r.orderId.toLowerCase().includes(q) ||
          r.invoiceNumber.toLowerCase().includes(q) ||
          r.buyerName.toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
    res.json({
      ok: true,
      branding: buildWaybillBranding(store),
      invoices: rows,
    });
  });

  // Real Marketplace Ad Impression & Click counters (zero fake metrics)
  app.post('/api/marketplace/ads/impression', async (req, res) => {
    const rawIds = Array.isArray(req.body?.adIds) ? req.body.adIds : [];
    const ids = new Set(rawIds.map((x: unknown) => safeStr(x, 80)).filter(Boolean).slice(0, 20));
    if (ids.size === 0) {
      res.json({ ok: true, updated: 0 });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const ads = Array.isArray(store.config.ads) ? store.config.ads : [];
      let updated = 0;
      for (const ad of ads) {
        if (ids.has(ad.id)) {
          ad.impressionsCount = (ad.impressionsCount || 0) + 1;
          updated += 1;
        }
      }
      if (updated > 0) saveStore(store);
      res.json({ ok: true, updated });
    });
  });

  app.post('/api/marketplace/ads/:adId/click', async (req, res) => {
    const adId = safeStr(req.params.adId, 80);
    if (!adId) {
      res.status(400).json({ ok: false, error: 'Invalid ad ID.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const ads = Array.isArray(store.config.ads) ? store.config.ads : [];
      const ad = ads.find((a) => a.id === adId);
      if (!ad) {
        res.status(404).json({ ok: false, error: 'Ad not found.' });
        return;
      }
      ad.clicksCount = (ad.clicksCount || 0) + 1;
      saveStore(store);
      res.json({ ok: true, clicksCount: ad.clicksCount });
    });
  });

  app.post('/api/marketplace/orders/:orderId/groups/:groupId/cancel', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const reason = safeStr(req.body?.reason, 300) || 'Cancelled by buyer';
    const reasonCategory = safeStr(req.body?.reasonCategory, 48);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const order = store.orders[req.params.orderId];
      if (!order || order.buyerUid !== auth.uid) {
        res.status(404).json({ ok: false, error: 'Order not found.' });
        return;
      }
      const grp = order.fulfillmentGroups.find((g) => g.groupId === req.params.groupId);
      if (!grp) {
        res.status(404).json({ ok: false, error: 'Package not found.' });
        return;
      }
      if (!['pending_payment', 'payment_verification', 'pending', 'confirmed', 'processing', 'packaging'].includes(grp.status)) {
        res.status(400).json({ ok: false, error: 'This package has already shipped or closed and cannot be cancelled directly.' });
        return;
      }
      const windowHours = Math.max(1, Number(store.config.cancellationWindowHours || 24));
      if (Date.now() - order.createdAtMs > windowHours * 3600_000) {
        res.status(400).json({ ok: false, error: `Cancellation window (${windowHours}h) has expired. Please request a return or contact support.` });
        return;
      }
      const now = Date.now();
      grp.cancelReason = reason;
      restoreGroupStock(store, grp);
      appendGroupLifecycleEvent(grp, {
        status: 'cancelled',
        note: reason,
        actorRole: 'buyer',
        actorUid: auth.uid,
        source: 'system',
        atMs: now,
      });

      // Queue refund if buyer already paid
      let refundCreated: MarketplaceRefundRecord | null = null;
      if (order.paymentStatus === 'paid' || order.paymentStatus === 'partially_refunded') {
        const existingRef = Object.values(store.refunds).find(
          (r) => r.groupId === grp.groupId && ['pending', 'processing', 'refunded'].includes(r.status)
        );
        if (!existingRef) {
          const refId = genId('mref');
          refundCreated = {
            refundId: refId,
            orderId: order.orderId,
            groupId: grp.groupId,
            paymentId: order.paymentId,
            buyerUid: order.buyerUid,
            buyerName: order.buyerName,
            sellerId: grp.sellerId,
            paymentMethod: order.paymentMethod,
            amountBdt: roundMoney(grp.subtotalBdt + grp.deliveryFeeBdt),
            status: 'pending',
            reason,
            source: 'cancellation',
            createdAtMs: now,
            updatedAtMs: now,
          };
          store.refunds[refId] = refundCreated;
        }
      }
      syncOrderCommissionLifecycle(store, order, grp, auth.uid);
      order.status = recomputeParentOrderStatus(order);
      order.updatedAtMs = now;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'buyer',
        action: 'order_group_cancelled',
        targetType: 'order',
        targetId: grp.groupId,
        details: `Buyer cancelled package ${grp.groupId}: ${reason}`,
      });
      saveStore(store);
      const cancelTrack = recordOrderCancellationEvent({
        uid: auth.uid,
        displayName: auth.displayName,
        email: auth.email,
        orderId: order.orderId,
        groupId: grp.groupId,
        reason,
        reasonCategory: reasonCategory || undefined,
        actorRole: 'buyer',
        onRestrictNotify: (info) => {
          safeNotify({
            targetUid: info.uid,
            eventType: 'marketplace_account_protection_update',
            title: 'Ordering Temporarily Restricted',
            message: `Your account was automatically restricted from new orders after ${info.eligibleCount} cancellations (limit: ${info.threshold}). You can still browse or appeal in Marketplace.`,
            priority: 'high',
            dedupeKey: `mkt_restrict_${info.uid}_${info.eligibleCount}`,
          });
        },
      });
      safeNotify({
        targetUid: grp.sellerOwnerUid,
        eventType: 'marketplace_order_cancelled',
        title: `Package Cancelled · ${grp.groupId}`,
        message: `${order.buyerName} cancelled this package: ${reason}`,
        dedupeKey: `mkt_cancel_${grp.groupId}`,
      });
      res.json({
        ok: true,
        group: grp,
        orderStatus: order.status,
        refund: refundCreated,
        countedAgainstBuyer: cancelTrack.countsAgainstBuyer,
        exemptReason: cancelTrack.exemptReason,
        autoRestricted: cancelTrack.autoRestrictedNow,
      });
    });
  });

  // Return Request route moved to serverMarketplaceReturns.ts (registerMarketplaceReturnRoutes)

  app.post('/api/marketplace/delivery/orders/:groupId/location', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const lat = req.body?.lat;
    const lng = req.body?.lng;
    const accuracyMeters = typeof req.body?.accuracyMeters === 'number' && Number.isFinite(req.body.accuracyMeters)
      ? Math.max(0, Math.round(req.body.accuracyMeters))
      : undefined;
    const locationName = safeStr(req.body?.locationName, 140);
    if (!isValidCoordinate(lat, lng)) {
      res.status(400).json({ ok: false, error: 'Valid GPS latitude and longitude coordinates are required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const partner = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid && d.status === 'approved');
      if (!partner) {
        res.status(403).json({ ok: false, error: 'Approved delivery partner status required to share live GPS.' });
        return;
      }
      for (const o of Object.values(store.orders)) {
        const g = o.fulfillmentGroups.find((x) => x.groupId === req.params.groupId && x.assignedDeliveryPartnerId === partner.partnerId);
        if (g) {
          if (TERMINAL_TRACKING_STATUSES.includes(g.status)) {
            g.liveLocationSharingActive = false;
            saveStore(store);
            res.status(400).json({ ok: false, error: 'Delivery is closed. Live GPS sharing has been stopped.' });
            return;
          }
          const now = Date.now();
          g.latestLat = lat;
          g.latestLng = lng;
          g.latestAccuracyMeters = accuracyMeters;
          g.latestLocationAtMs = now;
          g.latestLocationSource = 'gps';
          if (locationName) g.latestLocationName = locationName;
          g.liveLocationSharingActive = true;
          g.updatedAtMs = now;
          // Record a tracking event only if >2 minutes since last GPS scan to keep timeline clean
          const lastEv = g.trackingEvents[g.trackingEvents.length - 1];
          if (!lastEv || lastEv.source !== 'gps' || now - lastEv.timestampMs > 120_000) {
            g.trackingEvents.push({
              status: g.status,
              note: locationName ? `Live GPS update: ${locationName}` : 'Live delivery partner GPS position verified.',
              actorRole: 'delivery',
              actorUid: auth.uid,
              locationName: locationName || undefined,
              lat,
              lng,
              accuracyMeters,
              source: 'gps',
              courierName: partner.name,
              timestampMs: now,
            });
          }
          saveStore(store);
          res.json({
            ok: true,
            latestLat: lat,
            latestLng: lng,
            latestAccuracyMeters: accuracyMeters,
            latestLocationAtMs: now,
            liveLocationSharingActive: true,
          });
          return;
        }
      }
      res.status(404).json({ ok: false, error: 'Assigned parcel not found.' });
    });
  });

  app.post('/api/marketplace/delivery/orders/:groupId/location/stop', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const partner = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid);
      if (!partner) {
        res.status(403).json({ ok: false, error: 'Delivery partner account required.' });
        return;
      }
      for (const o of Object.values(store.orders)) {
        const g = o.fulfillmentGroups.find((x) => x.groupId === req.params.groupId && x.assignedDeliveryPartnerId === partner.partnerId);
        if (g) {
          g.liveLocationSharingActive = false;
          g.updatedAtMs = Date.now();
          saveStore(store);
          res.json({ ok: true, liveLocationSharingActive: false });
          return;
        }
      }
      res.status(404).json({ ok: false, error: 'Assigned parcel not found.' });
    });
  });

  app.post('/api/marketplace/orders/:orderId/groups/:groupId/sync-courier', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const store = loadStore();
    const order = store.orders[req.params.orderId];
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order not found.' });
      return;
    }
    const seller = findSellerByOwnerUid(store, auth.uid);
    const grp = order.fulfillmentGroups.find((g) => g.groupId === req.params.groupId);
    if (!grp) {
      res.status(404).json({ ok: false, error: 'Package not found.' });
      return;
    }
    if (!isAdmin && order.buyerUid !== auth.uid && (!seller || seller.sellerId !== grp.sellerId)) {
      res.status(403).json({ ok: false, error: 'Not authorized to sync this shipment.' });
      return;
    }
    const providers = computeCourierStatuses();
    const courierKey = (grp.courierCode || grp.courierName || '').toLowerCase();
    const matched = providers.find((p) => p.id !== 'manual' && courierKey.includes(p.id));
    if (!matched || !matched.configured) {
      res.json({
        ok: true,
        synced: false,
        status: 'not_connected',
        mode: 'manual_scan_only',
        message: matched
          ? `${matched.label} is Not Connected on the server yet. Showing latest verified manual scan and delivery GPS.`
          : 'No external courier API linked for this shipment. Showing latest verified manual scan and delivery GPS.',
        providers,
      });
      return;
    }
    if (!grp.trackingNumber?.trim()) {
      res.json({
        ok: true,
        synced: false,
        status: 'connected',
        mode: 'api_live',
        message: `${matched.label} is connected, but no tracking number is assigned to this shipment yet.`,
        providers,
      });
      return;
    }

    const trackingResult = await fetchCourierTrackingStatus(
      matched.id as CourierProviderId,
      grp.trackingNumber
    );
    let updatedTimeline = false;
    if (trackingResult.ok && trackingResult.mappedOrderStatus) {
      await withMarketplaceLock(async () => {
        const lockedStore = loadStore();
        const lockedOrder = lockedStore.orders[req.params.orderId];
        const lockedGrp = lockedOrder?.fulfillmentGroups.find((g) => g.groupId === req.params.groupId);
        if (!lockedGrp) return;
        const eventNote = `${matched.label} live sync: ${trackingResult.rawStatus || trackingResult.mappedOrderStatus}`;
        const lastEv = lockedGrp.trackingEvents?.[lockedGrp.trackingEvents.length - 1];
        if (!lastEv || lastEv.note !== eventNote) {
          appendGroupLifecycleEvent(lockedGrp, {
            status: trackingResult.mappedOrderStatus!,
            note: eventNote,
            actorRole: 'system',
            actorUid: `courier_sync:${matched.id}`,
            locationName: trackingResult.locationName,
          });
          saveStore(lockedStore);
          updatedTimeline = true;
        }
      });
    }

    res.json({
      ok: true,
      synced: trackingResult.ok,
      updatedTimeline,
      status: trackingResult.status,
      mode: 'api_live',
      trackingResult,
      message: trackingResult.note,
      providers: computeCourierStatuses(),
    });
  });

  app.get('/api/marketplace/admin/order-control', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const q = safeStr(req.query?.q, 120).toLowerCase();
    const statusFilter = safeStr(req.query?.status, 40);
    const store = loadStore();
    const allOrders = Object.values(store.orders).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const now = Date.now();

    const filteredOrders = allOrders.filter((o) => {
      if (statusFilter && statusFilter !== 'all' && o.status !== statusFilter && !o.fulfillmentGroups.some((g) => g.status === statusFilter)) {
        return false;
      }
      if (!q) return true;
      const pay = store.payments[o.paymentId];
      const matchesOrder =
        o.orderId.toLowerCase().includes(q) ||
        o.buyerName.toLowerCase().includes(q) ||
        o.buyerEmail.toLowerCase().includes(q) ||
        (o.paymentReference || '').toLowerCase().includes(q) ||
        (pay?.externalTxId || '').toLowerCase().includes(q);
      const matchesGroup = o.fulfillmentGroups.some(
        (g) =>
          g.groupId.toLowerCase().includes(q) ||
          g.sellerStoreName.toLowerCase().includes(q) ||
          (g.trackingNumber || '').toLowerCase().includes(q) ||
          (g.courierName || '').toLowerCase().includes(q)
      );
      return matchesOrder || matchesGroup;
    });

    const subOrders = filteredOrders.flatMap((o) =>
      o.fulfillmentGroups.map((g) => ({
        ...g,
        buyerUid: o.buyerUid,
        buyerName: o.buyerName,
        buyerEmail: o.buyerEmail,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        orderCreatedAtMs: o.createdAtMs,
        shippingDivision: o.shippingAddress.division,
        shippingCity: o.shippingAddress.city,
      }))
    );

    const activeDeliveries = subOrders.filter((g) =>
      ['shipped', 'out_for_delivery', 'ready_to_ship'].includes(g.status)
    );
    const delayedOrders = subOrders.filter(
      (g) =>
        !TERMINAL_TRACKING_STATUSES.includes(g.status) &&
        Boolean(g.estimatedDeliveryMs && g.estimatedDeliveryMs < now)
    );
    const failedDeliveries = subOrders.filter((g) => g.status === 'failed_delivery');
    const returns = Object.values(store.returns).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const refunds = Object.values(store.refunds).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const settlements = Object.values(store.settlements).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const invoices = Object.values(store.invoices).sort((a, b) => b.issuedAtMs - a.issuedAtMs);

    res.json({
      ok: true,
      orders: filteredOrders,
      subOrders,
      activeDeliveries,
      delayedOrders,
      failedDeliveries,
      returns,
      refunds,
      settlements,
      invoicesCount: invoices.length,
      courierProviders: computeCourierStatuses(),
      analytics: {
        totalOrders: allOrders.length,
        activeShipments: activeDeliveries.length,
        delayedCount: delayedOrders.length,
        failedCount: failedDeliveries.length,
        liveGpsActiveCount: activeDeliveries.filter((g) => g.liveLocationSharingActive).length,
        pendingReturns: returns.filter((r) =>
          [
            'return_requested',
            'under_review',
            'return_approved',
            'pickup_scheduled',
            'pickup_assigned',
            'picked_up_from_buyer',
            'return_in_transit',
            'arrived_at_return_hub',
            'out_for_return_delivery',
            'returned_to_seller',
            'inspection_in_progress',
            'approved_for_refund',
            'refund_pending',
            'refund_processing',
            'pickup_failed',
            'return_delivery_failed',
            'dispute_opened',
          ].includes(r.status)
        ).length,
        pendingRefunds: refunds.filter((r) => ['pending', 'approved', 'processing'].includes(r.status)).length,
        totalRefundedBdt: roundMoney(
          refunds
            .filter((r) => r.status === 'refunded' || r.status === 'completed')
            .reduce((s, r) => s + r.amountBdt, 0)
        ),
        totalSettledBdt: roundMoney(settlements.filter((s) => s.status === 'paid').reduce((sum, s) => sum + s.amountBdt, 0)),
        totalCommissionBdt: roundMoney(allOrders.filter((o) => !['cancelled', 'refunded'].includes(o.status)).reduce((s, o) => s + o.commissionTotalBdt, 0)),
      },
    });
  });

  // Admin Return Decision & Refund Process routes moved to serverMarketplaceReturns.ts (registerMarketplaceReturnRoutes)

  app.post('/api/marketplace/admin/settlements', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const sellerId = safeStr(req.body?.sellerId, 80);
    const amountBdt = roundMoney(Number(req.body?.amountBdt || 0));
    const methodRaw = safeStr(req.body?.method, 32);
    const method: MarketplaceSellerSettlement['method'] =
      ['bank_transfer', 'bkash', 'nagad', 'rocket', 'manual'].includes(methodRaw)
        ? (methodRaw as MarketplaceSellerSettlement['method'])
        : 'manual';
    const referenceNote = safeStr(req.body?.referenceNote, 240);
    if (!sellerId || amountBdt <= 0) {
      res.status(400).json({ ok: false, error: 'Valid seller and positive payout amount required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = store.sellers[sellerId];
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Seller not found.' });
        return;
      }
      if (amountBdt > seller.walletBalanceBdt) {
        res.status(400).json({ ok: false, error: `Payout exceeds seller available balance (৳${seller.walletBalanceBdt}).` });
        return;
      }
      const now = Date.now();
      const settlementId = genId('mset');
      seller.walletBalanceBdt = roundMoney(seller.walletBalanceBdt - amountBdt);
      seller.totalWithdrawnBdt = roundMoney(seller.totalWithdrawnBdt + amountBdt);
      seller.updatedAtMs = now;
      const settlement: MarketplaceSellerSettlement = {
        settlementId,
        sellerId: seller.sellerId,
        sellerStoreName: seller.storeName,
        amountBdt,
        method,
        referenceNote: referenceNote || `Settled by ${auth.email}`,
        status: 'paid',
        createdByUid: auth.uid,
        createdAtMs: now,
      };
      store.settlements[settlementId] = settlement;
      pushLedger(store, {
        sellerId: seller.sellerId,
        type: 'payout_debit',
        amountBdt,
        netEffectBdt: -amountBdt,
        description: `Seller payout settlement ${settlementId} via ${method} (${settlement.referenceNote})`,
        actorUid: auth.uid,
      });
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'seller_settlement_paid',
        targetType: 'settlement',
        targetId: settlementId,
        details: `Paid ৳${amountBdt} to ${seller.storeName} via ${method}.`,
      });
      saveStore(store);
      safeNotify({
        targetUid: seller.ownerUid,
        eventType: 'marketplace_settlement_paid',
        title: `Payout Settled · ৳${amountBdt}`,
        message: `${seller.storeName} settlement ${settlementId} processed via ${method}.`,
        priority: 'high',
        dedupeKey: `mkt_set_${settlementId}`,
      });
      res.json({ ok: true, settlement, seller });
    });
  });

  // ─── AUTOMATIC COMMISSION & SELLER EARNINGS / SETTLEMENT ROUTES ──────────
  function filterCommissionRecords(
    store: PersistedMarketplaceStore,
    opts: { status?: string; sellerId?: string; categoryId?: string; q?: string; fromMs?: number; toMs?: number }
  ): MarketplaceCommissionRecord[] {
    const q = safeStr(opts.q, 80).toLowerCase();
    const st = safeStr(opts.status, 32) as MarketplaceCommissionStatus | 'all' | '';
    const sid = safeStr(opts.sellerId, 80);
    const cid = safeStr(opts.categoryId, 80);
    const fromMs = Number(opts.fromMs || 0);
    const toMs = Number(opts.toMs || 0);
    return Object.values(store.commissionRecords || {})
      .filter((r) => {
        if (st && st !== 'all' && r.status !== st) return false;
        if (sid && sid !== 'all' && r.sellerId !== sid) return false;
        if (cid && cid !== 'all' && !r.categoryIds.includes(cid)) return false;
        if (fromMs > 0 && r.createdAtMs < fromMs) return false;
        if (toMs > 0 && r.createdAtMs > toMs) return false;
        if (q) {
          const hay = `${r.orderId} ${r.groupId} ${r.sellerStoreName} ${r.buyerName} ${r.categoryNames.join(' ')} ${r.itemNames.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  function escapeCsvCell(raw: unknown): string {
    let str = String(raw ?? '').replace(/\r?\n/g, ' ');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",]/.test(str)) {
      str = `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  app.get('/api/marketplace/admin/commissions', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const store = loadStore();
    const hydrated = await hydrateCommissionAndWithdrawalFromFirestore(store, { callerIdToken: auth.idToken });
    const swept = sweepDueCommissionSettlements(store);
    if (hydrated || swept) saveStore(store);

    const allRecords = Object.values(store.commissionRecords || {}).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const filtered = filterCommissionRecords(store, {
      status: safeStr(req.query.status, 32),
      sellerId: safeStr(req.query.sellerId, 80),
      categoryId: safeStr(req.query.categoryId, 80),
      q: safeStr(req.query.q, 80),
      fromMs: Number(req.query.fromMs || 0),
      toMs: Number(req.query.toMs || 0),
    });

    const nowDate = new Date();
    const startOfTodayMs = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
    const startOfMonthMs = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1);

    let totalMarketplaceRevenueBdt = 0;
    let totalAdminCommissionBdt = 0;
    let todayCommissionBdt = 0;
    let monthlyCommissionBdt = 0;
    let pendingCommissionBdt = 0;
    let settledCommissionBdt = 0;
    let refundedCommissionBdt = 0;
    let pendingSellerSettlementsBdt = 0;

    const sellerAgg = new Map<string, MarketplaceCommissionSellerReportRow>();
    const categoryAgg = new Map<string, MarketplaceCommissionCategoryReportRow>();

    for (const r of allRecords) {
      const isCancelledOrRefunded = r.status === 'cancelled' || r.status === 'refunded';
      const activeComm = Math.max(0, roundMoney(r.commissionAmountBdt - (r.reversedCommissionBdt || 0)));

      if (!isCancelledOrRefunded) {
        totalMarketplaceRevenueBdt = roundMoney(totalMarketplaceRevenueBdt + r.eligibleSubtotalBdt);
        totalAdminCommissionBdt = roundMoney(totalAdminCommissionBdt + activeComm);
        if (r.createdAtMs >= startOfTodayMs) todayCommissionBdt = roundMoney(todayCommissionBdt + activeComm);
        if (r.createdAtMs >= startOfMonthMs) monthlyCommissionBdt = roundMoney(monthlyCommissionBdt + activeComm);
      }
      if (['pending', 'processing', 'delivered', 'settlement_pending'].includes(r.status)) {
        pendingCommissionBdt = roundMoney(pendingCommissionBdt + r.commissionAmountBdt);
      }
      if (r.status === 'completed') {
        settledCommissionBdt = roundMoney(settledCommissionBdt + activeComm);
      }
      if (r.status === 'refunded' || r.status === 'cancelled') {
        refundedCommissionBdt = roundMoney(refundedCommissionBdt + (r.reversedCommissionBdt || r.commissionAmountBdt));
      }
      if (r.status === 'delivered' || r.status === 'settlement_pending') {
        pendingSellerSettlementsBdt = roundMoney(pendingSellerSettlementsBdt + r.netSellerEarningsBdt);
      }

      const sRow = sellerAgg.get(r.sellerId) || {
        sellerId: r.sellerId,
        sellerStoreName: r.sellerStoreName,
        ordersCount: 0,
        grossSalesBdt: 0,
        commissionBdt: 0,
        netSellerEarningsBdt: 0,
        pendingCommissionBdt: 0,
        settledCommissionBdt: 0,
        refundedCommissionBdt: 0,
        effectiveRuleLabel: (() => {
          const seller = store.sellers[r.sellerId];
          if (store.config.commissionEnabled === false) return 'Paused';
          if (seller?.customCommissionType === 'fixed_bdt' && typeof seller.customCommissionFixedBdt === 'number') {
            return formatRuleLabel('fixed_bdt', seller.customCommissionFixedBdt);
          }
          if (typeof seller?.customCommissionPercent === 'number') {
            return formatRuleLabel('percent', seller.customCommissionPercent);
          }
          return `Global (${formatRuleLabel(store.config.globalCommissionType || 'percent', store.config.globalCommissionType === 'fixed_bdt' ? store.config.globalCommissionFixedBdt || 0 : store.config.globalCommissionPercent)})`;
        })(),
      };
      sRow.ordersCount += 1;
      if (!isCancelledOrRefunded) {
        sRow.grossSalesBdt = roundMoney(sRow.grossSalesBdt + r.eligibleSubtotalBdt);
        sRow.commissionBdt = roundMoney(sRow.commissionBdt + activeComm);
        sRow.netSellerEarningsBdt = roundMoney(sRow.netSellerEarningsBdt + r.netSellerEarningsBdt);
      }
      if (['pending', 'processing', 'delivered', 'settlement_pending'].includes(r.status)) {
        sRow.pendingCommissionBdt = roundMoney(sRow.pendingCommissionBdt + r.commissionAmountBdt);
      }
      if (r.status === 'completed') {
        sRow.settledCommissionBdt = roundMoney(sRow.settledCommissionBdt + activeComm);
      }
      if (r.status === 'refunded' || r.status === 'cancelled') {
        sRow.refundedCommissionBdt = roundMoney(sRow.refundedCommissionBdt + (r.reversedCommissionBdt || r.commissionAmountBdt));
      }
      sellerAgg.set(r.sellerId, sRow);

      const primaryCatId = r.categoryIds[0] || 'uncategorized';
      const primaryCatName = r.categoryNames[0] || primaryCatId;
      const catConfig = store.config.categories.find((c) => c.id === primaryCatId);
      const cRow = categoryAgg.get(primaryCatId) || {
        categoryId: primaryCatId,
        categoryName: primaryCatName,
        ordersCount: 0,
        grossSalesBdt: 0,
        commissionBdt: 0,
        pendingCommissionBdt: 0,
        settledCommissionBdt: 0,
        refundedCommissionBdt: 0,
        effectiveRuleLabel: catConfig
          ? formatRuleLabel(
              catConfig.commissionType || 'percent',
              catConfig.commissionType === 'fixed_bdt' ? catConfig.commissionFixedBdt || 0 : catConfig.commissionPercent ?? store.config.globalCommissionPercent,
              store.config.commissionEnabled !== false
            )
          : formatRuleLabel(store.config.globalCommissionType || 'percent', store.config.globalCommissionPercent, store.config.commissionEnabled !== false),
      };
      cRow.ordersCount += 1;
      if (!isCancelledOrRefunded) {
        cRow.grossSalesBdt = roundMoney(cRow.grossSalesBdt + r.eligibleSubtotalBdt);
        cRow.commissionBdt = roundMoney(cRow.commissionBdt + activeComm);
      }
      if (['pending', 'processing', 'delivered', 'settlement_pending'].includes(r.status)) {
        cRow.pendingCommissionBdt = roundMoney(cRow.pendingCommissionBdt + r.commissionAmountBdt);
      }
      if (r.status === 'completed') {
        cRow.settledCommissionBdt = roundMoney(cRow.settledCommissionBdt + activeComm);
      }
      if (r.status === 'refunded' || r.status === 'cancelled') {
        cRow.refundedCommissionBdt = roundMoney(cRow.refundedCommissionBdt + (r.reversedCommissionBdt || r.commissionAmountBdt));
      }
      categoryAgg.set(primaryCatId, cRow);
    }

    const pendingSettlements = allRecords.filter((r) => r.status === 'delivered' || r.status === 'settlement_pending');
    const withdrawals = Object.values(store.sellerWithdrawals || {}).sort((a, b) => b.createdAtMs - a.createdAtMs);

    res.json({
      ok: true,
      summary: {
        totalMarketplaceRevenueBdt,
        totalAdminCommissionBdt,
        todayCommissionBdt,
        monthlyCommissionBdt,
        pendingCommissionBdt,
        settledCommissionBdt,
        refundedCommissionBdt,
        pendingSellerSettlementsBdt,
        totalRecordsCount: allRecords.length,
      },
      sellerReports: Array.from(sellerAgg.values()).sort((a, b) => b.commissionBdt - a.commissionBdt),
      categoryReports: Array.from(categoryAgg.values()).sort((a, b) => b.commissionBdt - a.commissionBdt),
      records: filtered.slice(0, 300),
      pendingSettlements,
      withdrawals,
    });
  });

  app.post('/api/marketplace/admin/commissions/settle', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const groupIdsRaw: string[] = Array.isArray(req.body?.groupIds)
      ? req.body.groupIds.map((g: unknown) => safeStr(g, 80)).filter(Boolean)
      : req.body?.groupId
        ? [safeStr(req.body.groupId, 80)]
        : [];
    const confirmCodSettled = Boolean(req.body?.confirmCodSettled);
    const note = safeStr(req.body?.note, 200);
    if (groupIdsRaw.length === 0) {
      res.status(400).json({ ok: false, error: 'Select at least one package to settle.' });
      return;
    }

    await withMarketplaceLock(async () => {
      const store = loadStore();
      const targetSet = new Set(groupIdsRaw);
      const settled: MarketplaceCommissionRecord[] = [];
      const blocked: Array<{ groupId: string; reason: string }> = [];

      for (const order of Object.values(store.orders)) {
        for (const grp of order.fulfillmentGroups) {
          if (!targetSet.has(grp.groupId)) continue;
          if (grp.status !== 'delivered') {
            blocked.push({ groupId: grp.groupId, reason: `Order status is "${grp.status}", not delivered.` });
            continue;
          }
          if (order.paymentMethod === 'cod') {
            if (!grp.codCollected) {
              blocked.push({ groupId: grp.groupId, reason: 'COD cash has not been collected from customer yet.' });
              continue;
            }
            if (confirmCodSettled) grp.codSettled = true;
            if (!grp.codSettled) {
              blocked.push({ groupId: grp.groupId, reason: 'COD collection must be marked as settled before releasing earnings.' });
              continue;
            }
          } else if (order.paymentStatus !== 'paid') {
            blocked.push({ groupId: grp.groupId, reason: `Payment status is "${order.paymentStatus}", not paid.` });
            continue;
          }

          const rec = syncOrderCommissionLifecycle(store, order, grp, auth.uid, { forceRelease: true });
          if (note) rec.settlementNote = note;
          settled.push(rec);
          if (rec.status === 'completed') {
            safeNotify({
              targetUid: grp.sellerOwnerUid,
              eventType: 'marketplace_commission_settled',
              title: `Earnings Released · ৳${grp.sellerNetEarningsBdt}`,
              message: `Order ${order.orderId} (${grp.groupId}) settled to your Available Balance after ৳${grp.commissionTotalBdt} Admin commission.`,
              priority: 'high',
              dedupeKey: `mkt_comm_settle_${grp.groupId}`,
            });
          }
        }
      }

      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'commission_settlement_release',
        targetType: 'settlement',
        targetId: groupIdsRaw[0],
        details: `Released settlement for ${settled.length} parcel(s), ${blocked.length} blocked. ${note}`.trim(),
      });
      saveStore(store);
      res.json({ ok: true, settledCount: settled.length, settled, blocked });
    });
  });

  app.post('/api/marketplace/admin/reset-all-accounts', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    try {
      const freshStore = createEmptyStore();
      saveStore(freshStore);
      pushAudit(freshStore, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'reset_all_marketplace_accounts',
        targetType: 'config',
        targetId: 'all',
        details: 'Admin wiped all marketplace accounts, stores, products, and orders for a fresh restart.',
      });
      res.json({ ok: true, message: 'All marketplace accounts and data have been wiped. All users will now start fresh from signup.' });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to reset marketplace store.' });
    }
  });

  app.get('/api/marketplace/admin/commissions/export', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const store = loadStore();
    sweepDueCommissionSettlements(store);

    const rows = filterCommissionRecords(store, {
      status: safeStr(req.query.status, 32),
      sellerId: safeStr(req.query.sellerId, 80),
      categoryId: safeStr(req.query.categoryId, 80),
      q: safeStr(req.query.q, 80),
      fromMs: Number(req.query.fromMs || 0),
      toMs: Number(req.query.toMs || 0),
    });

    const headers = [
      'Record ID',
      'Order ID',
      'Package ID',
      'Store Name',
      'Buyer',
      'Categories',
      'Payment Method',
      'Payment Status',
      'Order Status',
      'Commission Lifecycle Status',
      'Commission Source',
      'Commission Type',
      'Rate Value',
      'Eligible Product Subtotal (BDT)',
      'Excluded Delivery Fee (BDT)',
      'Commission Deducted (BDT)',
      'Net Seller Earnings (BDT)',
      'Reversed Commission (BDT)',
      'COD Collected',
      'COD Settled',
      'Created At (ISO)',
      'Settled At (ISO)',
    ];

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.orderId,
          r.groupId,
          r.sellerStoreName,
          r.buyerName,
          r.categoryNames.join(' | '),
          r.paymentMethod,
          r.paymentStatus,
          r.orderStatus,
          r.status,
          r.commissionSource,
          r.commissionType,
          r.commissionRateValue,
          r.eligibleSubtotalBdt,
          r.deliveryFeeExcludedBdt,
          r.commissionAmountBdt,
          r.netSellerEarningsBdt,
          r.reversedCommissionBdt,
          r.codCollected ? 'YES' : 'NO',
          r.codSettled ? 'YES' : 'NO',
          new Date(r.createdAtMs).toISOString(),
          r.settledAtMs ? new Date(r.settledAtMs).toISOString() : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nexus-commission-report-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csvLines.join('\r\n'));
  });

  app.get('/api/marketplace/seller/earnings', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const hydrated = await hydrateCommissionAndWithdrawalFromFirestore(store, { callerIdToken: auth.idToken });
    const swept = sweepDueCommissionSettlements(store);
    if (hydrated || swept) saveStore(store);

    const seller = findSellerByOwnerUid(store, auth.uid);
    if (!seller) {
      res.status(404).json({ ok: false, error: 'Seller store not found.' });
      return;
    }
    const records = Object.values(store.commissionRecords || {})
      .filter((r) => r.sellerId === seller.sellerId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const withdrawals = Object.values(store.sellerWithdrawals || {})
      .filter((w) => w.sellerId === seller.sellerId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const ledger = store.ledger.filter((l) => l.sellerId === seller.sellerId).slice(0, 150);

    let totalSalesBdt = 0;
    let adminCommissionDeductedBdt = 0;
    let netEarningsBdt = 0;
    let inProgressBalanceBdt = 0;
    let reversedCommissionBdt = 0;

    for (const r of records) {
      if (r.status === 'cancelled' || r.status === 'refunded') {
        reversedCommissionBdt = roundMoney(reversedCommissionBdt + (r.reversedCommissionBdt || 0));
      } else {
        totalSalesBdt = roundMoney(totalSalesBdt + r.eligibleSubtotalBdt);
        adminCommissionDeductedBdt = roundMoney(adminCommissionDeductedBdt + r.commissionAmountBdt);
        netEarningsBdt = roundMoney(netEarningsBdt + r.netSellerEarningsBdt);
        if (r.status === 'pending' || r.status === 'processing') {
          inProgressBalanceBdt = roundMoney(inProgressBalanceBdt + r.netSellerEarningsBdt);
        }
      }
    }

    const paidWithdrawalsBdt = roundMoney(
      withdrawals.filter((w) => w.status === 'paid').reduce((s, w) => s + w.amountBdt, 0)
    );
    const pendingWithdrawalsBdt = roundMoney(
      withdrawals.filter((w) => w.status === 'pending').reduce((s, w) => s + w.amountBdt, 0)
    );

    let effectiveCommissionLabel = formatRuleLabel(
      store.config.globalCommissionType || 'percent',
      store.config.globalCommissionType === 'fixed_bdt' ? store.config.globalCommissionFixedBdt || 0 : store.config.globalCommissionPercent,
      store.config.commissionEnabled !== false
    );
    if (store.config.commissionEnabled !== false) {
      if (seller.customCommissionType === 'fixed_bdt' && typeof seller.customCommissionFixedBdt === 'number') {
        effectiveCommissionLabel = `Custom ${formatRuleLabel('fixed_bdt', seller.customCommissionFixedBdt)}`;
      } else if (typeof seller.customCommissionPercent === 'number') {
        effectiveCommissionLabel = `Custom ${formatRuleLabel('percent', seller.customCommissionPercent)}`;
      }
    }

    res.json({
      ok: true,
      seller,
      summary: {
        totalSalesBdt,
        adminCommissionDeductedBdt,
        netEarningsBdt,
        pendingBalanceBdt: roundMoney(seller.pendingBalanceBdt || 0),
        inProgressBalanceBdt,
        availableBalanceBdt: roundMoney(seller.walletBalanceBdt || 0),
        paidWithdrawalsBdt,
        pendingWithdrawalsBdt,
        reversedCommissionBdt,
      },
      records,
      withdrawals,
      ledger,
      payoutConfig: {
        minWithdrawalBdt: Math.max(50, Number(store.config.minSellerWithdrawalBdt ?? 500)),
        enabledMethods: store.config.enabledSellerPayoutMethods || ['bkash', 'nagad', 'rocket', 'bank_transfer'],
        scheduleMode: store.config.settlementScheduleMode || 'hold_hours',
        holdHours: Math.max(0, Number(store.config.settlementHoldHours ?? 24)),
        commissionEnabled: store.config.commissionEnabled !== false,
        effectiveCommissionLabel,
      },
    });
  });

  app.post('/api/marketplace/seller/withdrawals', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const amountBdt = roundMoney(Number(req.body?.amountBdt || 0));
    const methodRaw = safeStr(req.body?.method, 24) as MarketplaceWithdrawalMethod;
    const accountDetails = safeStr(req.body?.accountDetails, 160);
    const idempotencyKey = safeStr(req.body?.idempotencyKey, 100);
    try {
      const reqRecord = await withMarketplaceLock(async () => {
        const store = loadStore();
        const seller = findSellerByOwnerUid(store, auth.uid);
        if (!seller || (seller.status !== 'approved' && seller.status !== 'vip_grace')) {
          throw new Error('Approved seller store required for payout withdrawal.');
        }
        if (idempotencyKey) {
          const dup = Object.values(store.sellerWithdrawals || {}).find(
            (w) => w.sellerId === seller.sellerId && w.idempotencyKey === idempotencyKey
          );
          if (dup) return dup;
        }
        const allowedMethods = store.config.enabledSellerPayoutMethods || ['bkash', 'nagad', 'rocket', 'bank_transfer'];
        if (!allowedMethods.includes(methodRaw)) {
          throw new Error(`Withdrawal method "${methodRaw}" is currently disabled by Admin.`);
        }
        const minW = Math.max(50, Number(store.config.minSellerWithdrawalBdt ?? 500));
        if (!Number.isFinite(amountBdt) || amountBdt < minW) {
          throw new Error(`Minimum withdrawal amount is ৳${minW}.`);
        }
        if (accountDetails.length < 5) {
          throw new Error('Valid account number or bank details are required.');
        }
        if (amountBdt > seller.walletBalanceBdt) {
          throw new Error(`Amount exceeds available withdrawable balance (৳${seller.walletBalanceBdt}).`);
        }
        const now = Date.now();
        seller.walletBalanceBdt = roundMoney(seller.walletBalanceBdt - amountBdt);
        seller.updatedAtMs = now;
        const rec: MarketplaceSellerWithdrawalRequest = {
          id: genId('mswd'),
          sellerId: seller.sellerId,
          sellerOwnerUid: seller.ownerUid,
          sellerStoreName: seller.storeName,
          amountBdt,
          method: methodRaw,
          accountDetails,
          status: 'pending',
          idempotencyKey: idempotencyKey || undefined,
          createdAtMs: now,
          updatedAtMs: now,
        };
        store.sellerWithdrawals[rec.id] = rec;
        pushLedger(store, {
          sellerId: seller.sellerId,
          type: 'payout_debit',
          amountBdt,
          netEffectBdt: -amountBdt,
          description: `Seller withdrawal request ${rec.id} via ${methodRaw} (${accountDetails})`,
          actorUid: auth.uid,
        });
        pushAudit(store, {
          actorUid: auth.uid,
          actorEmail: auth.email,
          actorRole: 'seller',
          action: 'seller_withdrawal_requested',
          targetType: 'settlement',
          targetId: rec.id,
          details: `${seller.storeName} requested ৳${amountBdt} via ${methodRaw}.`,
        });
        saveStore(store);
        void syncMarketplaceEntityToFirestoreRest('marketplace_seller_withdrawals', rec.id, rec as unknown as Record<string, unknown>, auth.idToken);
        return rec;
      });
      res.json({ ok: true, withdrawal: reqRecord });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to submit withdrawal request.' });
    }
  });

  // Register NEXUS Marketplace Pro Max routes (Coins, Affiliates, Gift Center, Official Mall, Live Shopping, AI Search & Assistant, Fraud Alerts)
  registerMarketplaceProMaxRoutes(app, {
    loadStore: () => loadStore() as any,
    saveStore,
    withMarketplaceLock,
    requireAuth,
    requireAdmin,
    isAuthorizedAdmin,
    getOrCreateBuyer,
    findSellerByOwnerUid,
    pushAudit,
    pushLedger,
    safeNotify,
  });

  // Register secure Pathao, Steadfast, REDX, eCourier & custom courier API & webhook routes
  registerCourierRoutes(app, {
    loadStore: () => loadStore(),
    saveStore,
    withMarketplaceLock,
    requireAuth,
    requireAdmin,
    appendGroupLifecycleEvent,
    pushAudit,
    safeNotify,
  });

  // Register Hybrid Delivery System, Delivery Attempt/Reschedule, Return-to-Seller & Admin Delivery Control
  registerMarketplaceDeliveryProRoutes(app, {
    loadStore: () => loadStore(),
    saveStore,
    withMarketplaceLock,
    requireAuth,
    requireAdmin,
    isAuthorizedAdmin,
    findSellerByOwnerUid,
    appendGroupLifecycleEvent,
    recomputeParentOrderStatus,
    restoreGroupStock,
    syncOrderCommissionLifecycle,
    creditSellerEarningsIfEligible,
    pushAudit,
    pushLedger,
    safeNotify,
    getAdminEmails: () => [MARKETPLACE_ADMIN_EMAIL],
  });

  // Register Daraz-style Parcel Return, Reverse Logistics & Refund Management routes
  registerMarketplaceReturnRoutes(app, {
    loadStore: () => loadStore(),
    saveStore,
    withMarketplaceLock,
    requireAuth,
    requireAdmin,
    findSellerByOwnerUid,
    appendGroupLifecycleEvent,
    recomputeParentOrderStatus,
    restoreGroupStock,
    syncOrderCommissionLifecycle,
    revokeAffiliateConversionIfAny,
    pushAudit,
    pushLedger,
    safeNotify,
    getAdminEmails: () => [MARKETPLACE_ADMIN_EMAIL],
    isAuthorizedAdmin,
  });

  // Register Customer Protection, Repeated Cancellation Blocklist, & Full Seller Social Profile routes
  registerMarketplaceProProtectionRoutes(app, {
    loadStore: () => loadStore(),
    saveStore,
    withMarketplaceLock,
    requireAuth,
    requireAdmin,
    findSellerByOwnerUid,
    buildPublicSellerContact,
    validateSellerCanPublishProducts,
    pushAudit,
    safeNotify,
  });

  // ---------------------------------------------------------------------------
  // Marketplace Secondary Auth: Real Email OTP Verification & Phone Login Alias
  // ---------------------------------------------------------------------------
  const marketplaceOtpStore = new Map<
    string,
    { digest: string; expiresAtMs: number; attempts: number; lastSentAtMs: number }
  >();
  const otpSecret =
    (process.env.OTP_HMAC_SECRET || process.env.SESSION_SECRET || '').trim() ||
    crypto.randomBytes(32).toString('hex');
  const normalizePhoneDigits = (raw: unknown): string =>
    String(raw || '').replace(/[^\d+]/g, '').trim().slice(0, 24);
  const hashOtp = (email: string, code: string) =>
    crypto
      .createHmac('sha256', otpSecret)
      .update(`${email.toLowerCase()}::${code}`)
      .digest('hex');

  app.post('/api/marketplace/auth/register-phone-alias', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const phone = normalizePhoneDigits(req.body?.phoneNumber);
    const email = safeStr(req.body?.email || auth.email, 160).toLowerCase();
    if (!phone || phone.replace(/\D/g, '').length < 8 || !email.includes('@')) {
      res.status(400).json({ ok: false, error: 'Valid phone number and email are required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      if (!store.buyers[auth.uid]) {
        store.buyers[auth.uid] = {
          uid: auth.uid,
          displayName: auth.displayName,
          email,
          phone,
          addresses: [],
          wishlistProductIds: [],
          recentlyViewedProductIds: [],
          followedSellerIds: [],
          rewardPoints: 0,
          totalSpentBdt: 0,
          ordersCount: 0,
          updatedAtMs: Date.now(),
        };
      } else {
        store.buyers[auth.uid].phone = phone;
        if (!store.buyers[auth.uid].email) store.buyers[auth.uid].email = email;
        store.buyers[auth.uid].updatedAtMs = Date.now();
      }
      saveStore(store);
      res.json({ ok: true });
    });
  });

  app.post('/api/marketplace/auth/resolve-login-identifier', async (req, res) => {
    const raw = safeStr(req.body?.identifier, 160);
    if (!raw) {
      res.status(400).json({ ok: false, error: 'Enter your email or phone number.' });
      return;
    }
    if (raw.includes('@')) {
      res.json({ ok: true, email: raw.toLowerCase() });
      return;
    }
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 8) {
      res.status(400).json({ ok: false, error: 'Enter a valid email address or mobile number.' });
      return;
    }
    const suffix = digits.slice(-10);
    const store = loadStore();
    const matchedBuyer = Object.values(store.buyers).find((b) => {
      const bDigits = String(b.phone || '').replace(/\D/g, '');
      return bDigits.length >= 8 && bDigits.endsWith(suffix) && b.email;
    });
    if (!matchedBuyer?.email) {
      res.status(404).json({
        ok: false,
        error: 'No marketplace account found with this phone number. Please sign in with your email address.',
      });
      return;
    }
    res.json({ ok: true, email: matchedBuyer.email.toLowerCase() });
  });

  app.post('/api/marketplace/auth/otp/send', async (req, res) => {
    const email = safeStr(req.body?.email, 160).toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ ok: false, error: 'Please provide a valid email address.' });
      return;
    }
    const now = Date.now();
    const existing = marketplaceOtpStore.get(email);
    if (existing && now - existing.lastSentAtMs < 30_000) {
      const waitSec = Math.ceil((30_000 - (now - existing.lastSentAtMs)) / 1000);
      res.status(429).json({ ok: false, error: `Please wait ${waitSec}s before requesting another code.` });
      return;
    }
    const code = String(crypto.randomInt(100000, 1000000));
    const mailStatus = getAuthMailStatus();
    if (!mailStatus.emailTransportConfigured) {
      res.json({
        ok: true,
        deliveryChannel: 'firebase_link',
        message: 'Verification email link sent via Firebase Authentication. SMTP OTP email is not configured on this server yet.',
      });
      return;
    }
    const sendRes = await sendTransactionalSystemEmail({
      to: email,
      subject: 'Your NEXUS Marketplace Verification Code',
      text: `Your 6-digit verification code is ${code}. It expires in 5 minutes. Never share this code with anyone.`,
      html: `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;"><h2 style="margin:0 0 8px;color:#1e293b;">Verify your Marketplace account</h2><p style="color:#475569;font-size:14px;">Enter the 6-digit code below to complete your registration. It expires in 5 minutes.</p><div style="margin:20px 0;padding:16px;text-align:center;font-size:28px;font-weight:700;letter-spacing:8px;color:#4f46e5;background:#f8fafc;border-radius:12px;">${code}</div><p style="color:#94a3b8;font-size:12px;">If you did not request this code, you can ignore this email.</p></div>`,
    });
    if (!sendRes.ok) {
      res.status(502).json({
        ok: false,
        error: sendRes.error || 'Could not deliver OTP email right now. Please use the Firebase verification link.',
      });
      return;
    }
    marketplaceOtpStore.set(email, {
      digest: hashOtp(email, code),
      expiresAtMs: now + 5 * 60_000,
      attempts: 0,
      lastSentAtMs: now,
    });
    res.json({
      ok: true,
      deliveryChannel: 'email_otp',
      expiresInSeconds: 300,
      message: `A 6-digit verification code has been sent to ${email}.`,
    });
  });

  app.post('/api/marketplace/auth/otp/verify', async (req, res) => {
    const email = safeStr(req.body?.email, 160).toLowerCase();
    const code = safeStr(req.body?.code, 10).replace(/\D/g, '');
    if (!email || code.length !== 6) {
      res.status(400).json({ ok: false, error: 'Enter the 6-digit verification code.' });
      return;
    }
    const entry = marketplaceOtpStore.get(email);
    if (!entry) {
      res.status(400).json({ ok: false, error: 'No active verification code found. Please request a new code.' });
      return;
    }
    if (Date.now() > entry.expiresAtMs) {
      marketplaceOtpStore.delete(email);
      res.status(400).json({ ok: false, error: 'Verification code expired. Please request a new code.' });
      return;
    }
    if (entry.attempts >= 5) {
      marketplaceOtpStore.delete(email);
      res.status(429).json({ ok: false, error: 'Too many invalid attempts. Please request a new code.' });
      return;
    }
    entry.attempts += 1;
    const expected = Buffer.from(entry.digest, 'hex');
    const actual = Buffer.from(hashOtp(email, code), 'hex');
    const matched = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (!matched) {
      res.status(400).json({ ok: false, error: 'Invalid verification code. Please check and try again.' });
      return;
    }
    marketplaceOtpStore.delete(email);
    res.json({ ok: true, verified: true });
  });

  // Expose optional token reader helper for future server-side extensions
  void getBearerIdTokenOptional;
  void getAccountXpSummaryServer;
  void spendAccountXpAtomicServer;
}
