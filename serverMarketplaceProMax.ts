import crypto from 'node:crypto';
import type express from 'express';
import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL } from './serverAi.ts';
import type {
  MarketplaceAffiliateAccount,
  MarketplaceAffiliateConversion,
  MarketplaceAffiliateWithdrawal,
  MarketplaceBuyerProfile,
  MarketplaceCategory,
  MarketplaceCoinTransaction,
  MarketplaceCommissionRecord,
  MarketplaceConfig,
  MarketplaceContactMethodId,
  MarketplaceCoupon,
  MarketplaceFraudAlert,
  MarketplaceLiveSession,
  MarketplaceOrder,
  MarketplaceProduct,
  MarketplaceSeller,
  MarketplaceSellerContactInfo,
  MarketplaceSellerPublicContact,
  MarketplaceSellerWithdrawalRequest,
} from './src/types/marketplace.ts';
import {
  hydrateCommissionAndWithdrawalFromFirestore,
  syncMarketplaceEntityToFirestoreRest,
} from './serverMarketplaceFirestore.ts';

export interface MarketplaceProMaxStoreShape {
  config: MarketplaceConfig;
  sellers: Record<string, MarketplaceSeller>;
  products: Record<string, MarketplaceProduct>;
  buyers: Record<string, MarketplaceBuyerProfile>;
  orders: Record<string, MarketplaceOrder>;
  coupons: Record<string, MarketplaceCoupon>;
  commissionRecords?: Record<string, MarketplaceCommissionRecord>;
  coinTransactions: MarketplaceCoinTransaction[];
  affiliates: Record<string, MarketplaceAffiliateAccount>;
  affiliateConversions: Record<string, MarketplaceAffiliateConversion>;
  affiliateWithdrawals: Record<string, MarketplaceAffiliateWithdrawal>;
  sellerWithdrawals: Record<string, MarketplaceSellerWithdrawalRequest>;
  liveSessions: Record<string, MarketplaceLiveSession>;
  fraudAlerts: Record<string, MarketplaceFraudAlert>;
}

export interface ProMaxAuthUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  idToken: string;
}

export interface ProMaxRouteDeps {
  loadStore: () => MarketplaceProMaxStoreShape;
  saveStore: (store: any) => void;
  withMarketplaceLock: <T>(fn: () => Promise<T>) => Promise<T>;
  requireAuth: (req: express.Request, res: express.Response) => Promise<ProMaxAuthUser | null>;
  requireAdmin: (req: express.Request, res: express.Response) => Promise<ProMaxAuthUser | null>;
  isAuthorizedAdmin: (uid: string, email: string, idToken: string) => Promise<boolean>;
  getOrCreateBuyer: (store: any, uid: string) => MarketplaceBuyerProfile;
  findSellerByOwnerUid: (store: any, uid: string) => MarketplaceSeller | undefined;
  pushAudit: (store: any, entry: any) => void;
  pushLedger: (store: any, entry: any) => void;
  safeNotify: (params: any) => void;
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

export function maskPhone(phone: string): string {
  const clean = safeStr(phone, 30);
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 3)}****${clean.slice(-3)}`;
}

export function computeBuyMoreDiscountBdt(
  product: MarketplaceProduct,
  unitPriceBdt: number,
  quantity: number
): number {
  const tiers = Array.isArray(product.buyMoreTiers) ? product.buyMoreTiers : [];
  if (tiers.length === 0 || quantity < 2) return 0;
  const matched = tiers
    .filter((t) => Number.isFinite(t.minQty) && t.minQty >= 2 && quantity >= t.minQty && Number.isFinite(t.discountPercent) && t.discountPercent > 0)
    .sort((a, b) => b.minQty - a.minQty)[0];
  if (!matched) return 0;
  const pct = Math.min(50, Math.max(0, matched.discountPercent));
  return roundMoney((unitPriceBdt * quantity * pct) / 100);
}

export function recordCoinTransaction(
  store: MarketplaceProMaxStoreShape,
  getOrCreateBuyer: (s: any, uid: string) => MarketplaceBuyerProfile,
  params: {
    uid: string;
    userName?: string;
    type: MarketplaceCoinTransaction['type'];
    amount: number;
    description: string;
    refId?: string;
    idempotencyKey?: string;
    actorUid?: string;
  }
): MarketplaceCoinTransaction | null {
  if (params.idempotencyKey) {
    const existing = store.coinTransactions.find((t) => t.idempotencyKey === params.idempotencyKey);
    if (existing) return null;
  }
  const buyer = getOrCreateBuyer(store, params.uid);
  const current = Math.max(0, Math.floor(Number(buyer.coinsBalance || 0)));
  const delta = Math.trunc(params.amount);
  const next = Math.max(0, current + delta);
  buyer.coinsBalance = next;
  buyer.updatedAtMs = Date.now();
  const tx: MarketplaceCoinTransaction = {
    id: genId('mcoin'),
    uid: params.uid,
    userName: params.userName,
    type: params.type,
    amount: delta,
    balanceAfter: next,
    description: params.description,
    refId: params.refId,
    idempotencyKey: params.idempotencyKey,
    actorUid: params.actorUid,
    createdAtMs: Date.now(),
  };
  store.coinTransactions.unshift(tx);
  if (store.coinTransactions.length > 5000) store.coinTransactions.length = 5000;
  return tx;
}

export function creditPurchaseCoinsIfEligible(
  store: MarketplaceProMaxStoreShape,
  getOrCreateBuyer: (s: any, uid: string) => MarketplaceBuyerProfile,
  order: MarketplaceOrder
): void {
  if (store.config.coinsEnabled === false) return;
  const isDeliveredOrPaid =
    order.status === 'delivered' ||
    order.fulfillmentGroups.some((g) => g.status === 'delivered');
  if (!isDeliveredOrPaid) return;
  const per100 = Math.max(0, Number(store.config.coinsPer100Bdt ?? 10));
  const earned = Math.floor((order.itemsSubtotalBdt / 100) * per100);
  if (earned <= 0) return;
  recordCoinTransaction(store, getOrCreateBuyer, {
    uid: order.buyerUid,
    userName: order.buyerName,
    type: 'purchase_reward',
    amount: earned,
    description: `Earned ${earned} NEXUS Coins from delivered order ${order.orderId}`,
    refId: order.orderId,
    idempotencyKey: `purchase_coins:${order.orderId}`,
  });
}

export function approveAffiliateConversionIfAny(
  store: MarketplaceProMaxStoreShape,
  order: MarketplaceOrder
): void {
  const conv = Object.values(store.affiliateConversions).find((c) => c.orderId === order.orderId);
  if (!conv || conv.status !== 'pending') return;
  if (order.status !== 'delivered' && !order.fulfillmentGroups.every((g) => g.status === 'delivered' || g.status === 'cancelled')) {
    return;
  }
  const hasReturned = order.fulfillmentGroups.some((g) =>
    ['return_requested', 'return_approved', 'return_in_transit', 'returned', 'refund_pending', 'refunded'].includes(g.status)
  );
  if (hasReturned) return;

  const aff = store.affiliates[conv.affiliateUid];
  if (!aff) return;
  conv.status = 'approved';
  conv.updatedAtMs = Date.now();
  aff.pendingEarningsBdt = roundMoney(Math.max(0, aff.pendingEarningsBdt - conv.commissionBdt));
  aff.availableEarningsBdt = roundMoney(aff.availableEarningsBdt + conv.commissionBdt);
  aff.updatedAtMs = Date.now();
}

export function revokeAffiliateConversionIfAny(
  store: MarketplaceProMaxStoreShape,
  orderId: string,
  reason: string
): void {
  const conv = Object.values(store.affiliateConversions).find((c) => c.orderId === orderId);
  if (!conv || conv.status === 'revoked') return;
  const aff = store.affiliates[conv.affiliateUid];
  if (aff) {
    if (conv.status === 'pending') {
      aff.pendingEarningsBdt = roundMoney(Math.max(0, aff.pendingEarningsBdt - conv.commissionBdt));
    } else if (conv.status === 'approved') {
      aff.availableEarningsBdt = roundMoney(Math.max(0, aff.availableEarningsBdt - conv.commissionBdt));
    }
    aff.updatedAtMs = Date.now();
  }
  conv.status = 'revoked';
  conv.revokeReason = reason;
  conv.updatedAtMs = Date.now();
}

export function createFraudAlert(
  store: MarketplaceProMaxStoreShape,
  alert: Omit<MarketplaceFraudAlert, 'id' | 'status' | 'createdAtMs' | 'updatedAtMs'>
): MarketplaceFraudAlert {
  const now = Date.now();
  const rec: MarketplaceFraudAlert = {
    id: genId('mfraud'),
    ...alert,
    status: 'open',
    createdAtMs: now,
    updatedAtMs: now,
  };
  store.fraudAlerts[rec.id] = rec;
  return rec;
}

function resolveGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractTextFromInteraction(interaction: any): string {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const outputs = Array.isArray(interaction?.outputs) ? interaction.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    const out = outputs[i];
    if (out && typeof out.text === 'string' && out.text.trim()) {
      return out.text.trim();
    }
  }
  return '';
}

function scoreProductMatch(p: MarketplaceProduct, terms: string[], categoryHint?: string, maxBudget?: number): number {
  let score = 0;
  const hay = `${p.name} ${p.shortDescription} ${p.brand} ${p.categoryId} ${p.subcategory || ''} ${p.tags.join(' ')}`.toLowerCase();
  for (const term of terms) {
    const clean = term.trim().toLowerCase();
    if (clean.length >= 2 && hay.includes(clean)) score += 4;
  }
  if (categoryHint && p.categoryId.toLowerCase().includes(categoryHint.toLowerCase())) score += 5;
  if (maxBudget && maxBudget > 0 && p.sellingPriceBdt <= maxBudget) score += 2;
  if (p.ratingAvg >= 4) score += 1;
  if (p.isFeatured || p.isBestSeller) score += 1;
  return score;
}

export function registerMarketplaceProMaxRoutes(app: express.Application, deps: ProMaxRouteDeps): void {
  const {
    loadStore,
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
  } = deps;

  const checkMaintenance = async (
    req: express.Request,
    res: express.Response,
    auth: ProMaxAuthUser
  ): Promise<boolean> => {
    const store = loadStore();
    if (store.config.enabled !== false) return true;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken).catch(() => false);
    if (isAdmin) return true;
    res.status(503).json({
      ok: false,
      maintenance: true,
      error: store.config.maintenanceMessage || 'NEXUS Marketplace is currently under maintenance.',
    });
    return false;
  };

  // ─── NEXUS COINS & DAILY CHECK-IN ────────────────────────────────────────
  app.get('/api/marketplace/pro/coins', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const store = loadStore();
    const buyer = getOrCreateBuyer(store, auth.uid);
    const todayKey = new Date().toISOString().slice(0, 10);
    const transactions = store.coinTransactions
      .filter((t) => t.uid === auth.uid)
      .slice(0, 50);
    res.json({
      ok: true,
      coinsEnabled: store.config.coinsEnabled !== false,
      allowCoinCheckout: store.config.allowCoinCheckout !== false,
      coinValueBdt: Number(store.config.coinValueBdt ?? 0.5),
      coinsPer100Bdt: Number(store.config.coinsPer100Bdt ?? 10),
      maxCoinCheckoutPercent: Number(store.config.maxCoinCheckoutPercent ?? 20),
      balance: Math.max(0, Math.floor(Number(buyer.coinsBalance || 0))),
      streakDays: buyer.coinStreakDays || 0,
      checkedInToday: buyer.lastCoinCheckinDayKey === todayKey,
      transactions,
    });
  });

  app.post('/api/marketplace/pro/coins/checkin', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    try {
      const result = await withMarketplaceLock(async () => {
        const store = loadStore();
        if (store.config.coinsEnabled === false) {
          throw new Error('NEXUS Coins program is currently paused by Admin.');
        }
        const buyer = getOrCreateBuyer(store, auth.uid);
        const now = new Date();
        const todayKey = now.toISOString().slice(0, 10);
        if (buyer.lastCoinCheckinDayKey === todayKey) {
          throw new Error('You have already claimed today’s Daily Check-in Coins.');
        }
        const yesterdayKey = new Date(now.getTime() - 86400_000).toISOString().slice(0, 10);
        const nextStreak = buyer.lastCoinCheckinDayKey === yesterdayKey ? ((buyer.coinStreakDays || 0) % 7) + 1 : 1;
        const base = Math.max(1, Number(store.config.dailyCheckinBaseCoins ?? 10));
        const bonus = nextStreak === 7 ? base * 3 : (nextStreak - 1) * 5;
        const award = base + bonus;

        buyer.coinStreakDays = nextStreak;
        buyer.lastCoinCheckinDayKey = todayKey;

        const tx = recordCoinTransaction(store, getOrCreateBuyer, {
          uid: auth.uid,
          userName: auth.displayName,
          type: 'daily_checkin',
          amount: award,
          description: `Day ${nextStreak} Daily Check-in bonus (+${award} Coins)`,
          idempotencyKey: `checkin:${auth.uid}:${todayKey}`,
        });
        saveStore(store);
        return {
          balance: buyer.coinsBalance || 0,
          streakDays: nextStreak,
          awarded: award,
          transaction: tx,
        };
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to claim daily coins.' });
    }
  });

  // ─── VOUCHER CENTER ──────────────────────────────────────────────────────
  app.get('/api/marketplace/pro/vouchers', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const store = loadStore();
    await hydrateCommissionAndWithdrawalFromFirestore(store as any, {
      callerIdToken: auth.idToken,
    }).catch(() => {});
    const buyer = getOrCreateBuyer(store, auth.uid);
    const now = Date.now();
    const claimedSet = new Set((buyer.claimedVoucherCodes || []).map((c) => c.toUpperCase()));
    Object.values(store.coupons).forEach((c) => {
      if (c.claimedByMap && c.claimedByMap[auth.uid]) {
        claimedSet.add(c.code.toUpperCase());
      }
    });
    const decorate = (c: typeof store.coupons[string]) => {
      const userUsed = (c.usedByMap && c.usedByMap[auth.uid]) || 0;
      const alreadyClaimedByMap = Boolean(c.claimedByMap && c.claimedByMap[auth.uid]);
      const usageRemaining = Math.max(0, (c.usageLimitTotal || 0) - (c.usedCount || 0));
      const msLeft = c.endsAtMs - now;
      const status: 'active' | 'ending_soon' | 'upcoming' | 'expired' | 'paused' | 'depleted' = !c.active
        ? 'paused'
        : now > c.endsAtMs
          ? 'expired'
          : now < c.startsAtMs
            ? 'upcoming'
            : usageRemaining <= 0
              ? 'depleted'
              : msLeft <= 24 * 3600_000
                ? 'ending_soon'
                : 'active';
      return {
        ...c,
        claimed: claimedSet.has(c.code.toUpperCase()) || alreadyClaimedByMap,
        userUsedCount: userUsed,
        isUsedUpByMe: userUsed >= 1 && (c.usageLimitPerUser <= 1 || userUsed >= c.usageLimitPerUser),
        status,
        sellerStoreName:
          c.scope === 'free_delivery'
            ? 'Free Delivery'
            : c.sellerId
              ? store.sellers[c.sellerId]?.storeName || 'Verified Store'
              : 'NEXUS Mall',
        categoryNames: Array.isArray(c.categoryIds)
          ? c.categoryIds.map((id) => store.config.categories.find((cat) => cat.id === id)?.name || id)
          : [],
        usageRemaining,
      };
    };

    const allDecorated = Object.values(store.coupons)
      .filter((c) => c.collectible !== false)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map(decorate);

    const vouchers = allDecorated.filter((c) => c.status === 'active' || c.status === 'ending_soon' || c.status === 'upcoming');
    const expiredVouchers = allDecorated.filter((c) => c.status === 'expired' || c.status === 'depleted');

    res.json({
      ok: true,
      serverTimeMs: now,
      vouchers,
      expiredVouchers,
      claimedCodes: Array.from(claimedSet),
    });
  });

  app.post('/api/marketplace/pro/vouchers/claim', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const code = safeStr(req.body?.code, 40).toUpperCase();
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const now = Date.now();
      const coupon = Object.values(store.coupons).find((c) => c.code.toUpperCase() === code);
      if (!coupon) {
        res.status(404).json({ ok: false, error: 'Voucher not found.' });
        return;
      }
      if (!coupon.active) {
        res.status(400).json({ ok: false, error: 'This voucher is currently paused.' });
        return;
      }
      if (now < coupon.startsAtMs) {
        res.status(400).json({ ok: false, error: 'This voucher has not started yet.' });
        return;
      }
      if (now > coupon.endsAtMs) {
        res.status(400).json({ ok: false, error: 'This voucher has EXPIRED and can no longer be collected.' });
        return;
      }
      if (coupon.usageLimitTotal > 0 && coupon.usedCount >= coupon.usageLimitTotal) {
        res.status(400).json({ ok: false, error: 'This voucher is fully redeemed.' });
        return;
      }
      const buyer = getOrCreateBuyer(store, auth.uid);
      const upperCode = coupon.code.toUpperCase();
      const list = new Set((buyer.claimedVoucherCodes || []).map((c) => c.toUpperCase()));
      const alreadyInMap = Boolean(coupon.claimedByMap && coupon.claimedByMap[auth.uid]);
      const userUsed = (coupon.usedByMap && coupon.usedByMap[auth.uid]) || 0;
      if (list.has(upperCode) || alreadyInMap) {
        if (!list.has(upperCode)) {
          list.add(upperCode);
          buyer.claimedVoucherCodes = Array.from(list);
          buyer.updatedAtMs = now;
          saveStore(store);
        }
        res.status(409).json({
          ok: false,
          alreadyClaimed: true,
          claimedCodes: Array.from(list),
          error: 'You have already claimed this voucher. Each voucher can only be claimed once per user.',
        });
        return;
      }
      if (userUsed >= 1 && (coupon.usageLimitPerUser <= 1 || userUsed >= coupon.usageLimitPerUser)) {
        res.status(409).json({
          ok: false,
          alreadyClaimed: true,
          claimedCodes: Array.from(list),
          error: 'You have already claimed and used this voucher.',
        });
        return;
      }
      list.add(upperCode);
      buyer.claimedVoucherCodes = Array.from(list);
      buyer.updatedAtMs = now;
      if (!coupon.claimedByMap) coupon.claimedByMap = {};
      coupon.claimedByMap[auth.uid] = now;
      saveStore(store);
      res.json({ ok: true, serverTimeMs: now, claimedCodes: buyer.claimedVoucherCodes, voucher: coupon });
    });
  });

  // ─── OFFICIAL MALL & GIFT CENTER ─────────────────────────────────────────
  app.get('/api/marketplace/pro/mall', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const store = loadStore();
    const officialStores = Object.values(store.sellers)
      .filter((s) => s.status === 'approved' && s.isOfficialStore && s.verifiedBadge)
      .sort((a, b) => b.totalSalesCount - a.totalSalesCount);
    const officialStoreIds = new Set(officialStores.map((s) => s.sellerId));
    const officialProducts = Object.values(store.products)
      .filter((p) => p.status === 'active' && officialStoreIds.has(p.sellerId))
      .sort((a, b) => b.soldCount - a.soldCount)
      .slice(0, 40);
    const brands = Array.from(new Set(officialProducts.map((p) => p.brand).filter(Boolean))).slice(0, 20);
    res.json({ ok: true, officialStores, officialProducts, brands });
  });

  app.get('/api/marketplace/pro/gifts', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const store = loadStore();
    const maxPrice = Number(req.query.maxPrice || 0);
    const category = safeStr(req.query.category, 60);
    let products = Object.values(store.products).filter((p) => p.status === 'active' && p.isGiftEligible !== false);
    if (category && category !== 'all') products = products.filter((p) => p.categoryId === category);
    if (Number.isFinite(maxPrice) && maxPrice > 0) products = products.filter((p) => p.sellingPriceBdt <= maxPrice);
    products.sort((a, b) => b.ratingAvg - a.ratingAvg || b.soldCount - a.soldCount);
    res.json({
      ok: true,
      giftCenterEnabled: store.config.giftCenterEnabled !== false,
      giftWrapFeeBdt: Number(store.config.giftWrapFeeBdt ?? 50),
      products: products.slice(0, 40),
    });
  });

  // ─── AFFILIATE PROGRAM ───────────────────────────────────────────────────
  app.get('/api/marketplace/pro/affiliate/me', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const store = loadStore();
    const account = store.affiliates[auth.uid] || null;
    const conversions = Object.values(store.affiliateConversions)
      .filter((c) => c.affiliateUid === auth.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 60);
    const withdrawals = Object.values(store.affiliateWithdrawals)
      .filter((w) => w.affiliateUid === auth.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 40);
    res.json({
      ok: true,
      affiliateEnabled: store.config.affiliateEnabled !== false,
      commissionPercent: Number(store.config.affiliateCommissionPercent ?? 5),
      minWithdrawBdt: Number(store.config.affiliateMinWithdrawBdt ?? 500),
      account,
      conversions,
      withdrawals,
    });
  });

  app.post('/api/marketplace/pro/affiliate/join', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    if (!auth.emailVerified) {
      res.status(403).json({ ok: false, error: 'Please verify your Gmail/email address before joining the Affiliate Program.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      if (store.config.affiliateEnabled === false) {
        res.status(403).json({ ok: false, error: 'Affiliate Program is currently paused by Admin.' });
        return;
      }
      if (store.affiliates[auth.uid]) {
        res.json({ ok: true, account: store.affiliates[auth.uid] });
        return;
      }
      const now = Date.now();
      const baseCode = `NX${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const account: MarketplaceAffiliateAccount = {
        uid: auth.uid,
        displayName: auth.displayName,
        email: auth.email,
        referralCode: baseCode,
        status: 'active',
        totalClicks: 0,
        totalConversions: 0,
        pendingEarningsBdt: 0,
        availableEarningsBdt: 0,
        withdrawnEarningsBdt: 0,
        createdAtMs: now,
        updatedAtMs: now,
      };
      store.affiliates[auth.uid] = account;
      saveStore(store);
      res.json({ ok: true, account });
    });
  });

  app.post('/api/marketplace/pro/affiliate/click', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const refCode = safeStr(req.body?.referralCode, 40).toUpperCase();
    if (!refCode) {
      res.status(400).json({ ok: false, error: 'Referral code required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const aff = Object.values(store.affiliates).find(
        (a) => a.referralCode.toUpperCase() === refCode && a.status === 'active'
      );
      if (!aff || aff.uid === auth.uid) {
        res.json({ ok: true, recorded: false });
        return;
      }
      aff.totalClicks += 1;
      aff.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, recorded: true });
    });
  });

  app.post('/api/marketplace/pro/affiliate/withdraw', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const amountBdt = roundMoney(Number(req.body?.amountBdt || 0));
    const methodRaw = safeStr(req.body?.method, 24);
    const method: MarketplaceAffiliateWithdrawal['method'] =
      ['bkash', 'nagad', 'rocket', 'bank_transfer'].includes(methodRaw)
        ? (methodRaw as MarketplaceAffiliateWithdrawal['method'])
        : 'bkash';
    const accountDetails = safeStr(req.body?.accountDetails, 160);
    if (!accountDetails || accountDetails.length < 5) {
      res.status(400).json({ ok: false, error: 'Please enter a valid bKash/Nagad/Rocket number or bank details.' });
      return;
    }
    try {
      const withdrawal = await withMarketplaceLock(async () => {
        const store = loadStore();
        const aff = store.affiliates[auth.uid];
        if (!aff || aff.status !== 'active') throw new Error('Active Affiliate account required.');
        const minW = Math.max(100, Number(store.config.affiliateMinWithdrawBdt ?? 500));
        if (amountBdt < minW) throw new Error(`Minimum withdrawal amount is ৳${minW}.`);
        if (amountBdt > aff.availableEarningsBdt) {
          throw new Error(`Requested amount exceeds available commission balance (৳${aff.availableEarningsBdt}).`);
        }
        const now = Date.now();
        aff.availableEarningsBdt = roundMoney(aff.availableEarningsBdt - amountBdt);
        aff.payoutMethod = method;
        aff.payoutAccount = accountDetails;
        aff.updatedAtMs = now;
        const w: MarketplaceAffiliateWithdrawal = {
          id: genId('mafw'),
          affiliateUid: auth.uid,
          displayName: auth.displayName,
          amountBdt,
          method,
          accountDetails,
          status: 'pending',
          createdAtMs: now,
          updatedAtMs: now,
        };
        store.affiliateWithdrawals[w.id] = w;
        saveStore(store);
        return w;
      });
      res.json({ ok: true, withdrawal });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to request withdrawal.' });
    }
  });

  // ─── BUYER ACCOUNT PREFERENCES & SELLER SETTINGS / WITHDRAWALS ───────────
  app.put('/api/marketplace/pro/buyer/preferences', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const buyer = getOrCreateBuyer(store, auth.uid);
      const b = req.body || {};
      const cur = buyer.preferences || {
        language: 'en' as const,
        notifyOrders: true,
        notifyPromos: true,
        notifyLive: true,
        notifyMessages: true,
        twoStepAlerts: true,
      };
      buyer.preferences = {
        language: b.language === 'bn' ? 'bn' : 'en',
        notifyOrders: typeof b.notifyOrders === 'boolean' ? b.notifyOrders : cur.notifyOrders,
        notifyPromos: typeof b.notifyPromos === 'boolean' ? b.notifyPromos : cur.notifyPromos,
        notifyLive: typeof b.notifyLive === 'boolean' ? b.notifyLive : cur.notifyLive,
        notifyMessages: typeof b.notifyMessages === 'boolean' ? b.notifyMessages : cur.notifyMessages,
        twoStepAlerts: typeof b.twoStepAlerts === 'boolean' ? b.twoStepAlerts : cur.twoStepAlerts,
      };
      buyer.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, preferences: buyer.preferences });
    });
  });

  app.put('/api/marketplace/pro/seller/settings', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = findSellerByOwnerUid(store, auth.uid);
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Seller profile not found.' });
        return;
      }
      const b = req.body || {};
      if (typeof b.storeName === 'string' && safeStr(b.storeName, 80).length >= 3) {
        seller.storeName = safeStr(b.storeName, 80);
      }
      if (typeof b.description === 'string') seller.description = safeStr(b.description, 1000);
      if (typeof b.phone === 'string') seller.phone = safeStr(b.phone, 30);
      if (typeof b.city === 'string') seller.city = safeStr(b.city, 60);
      if (typeof b.payoutBkashNumber === 'string') seller.payoutBkashNumber = safeStr(b.payoutBkashNumber, 24);
      if (typeof b.payoutNagadNumber === 'string') seller.payoutNagadNumber = safeStr(b.payoutNagadNumber, 24);
      if (typeof b.payoutBankDetails === 'string') seller.payoutBankDetails = safeStr(b.payoutBankDetails, 300);
      if (typeof b.returnPolicySummary === 'string') seller.returnPolicySummary = safeStr(b.returnPolicySummary, 400);
      if (typeof b.deliveryZonesText === 'string') seller.deliveryZonesText = safeStr(b.deliveryZonesText, 240);
      if (b.notificationPrefs && typeof b.notificationPrefs === 'object') {
        seller.notificationPrefs = {
          newOrders: Boolean(b.notificationPrefs.newOrders),
          messages: Boolean(b.notificationPrefs.messages),
          reviews: Boolean(b.notificationPrefs.reviews),
          lowStock: Boolean(b.notificationPrefs.lowStock),
        };
      }
      seller.updatedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, seller });
    });
  });

  app.post('/api/marketplace/pro/seller/withdraw', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const amountBdt = roundMoney(Number(req.body?.amountBdt || 0));
    const methodRaw = safeStr(req.body?.method, 24);
    const method: MarketplaceSellerWithdrawalRequest['method'] =
      ['bkash', 'nagad', 'rocket', 'bank_transfer'].includes(methodRaw)
        ? (methodRaw as MarketplaceSellerWithdrawalRequest['method'])
        : 'bkash';
    const accountDetails = safeStr(req.body?.accountDetails, 160);
    const idempotencyKey = safeStr(req.body?.idempotencyKey, 80);
    if (!Number.isFinite(amountBdt) || amountBdt <= 0 || accountDetails.length < 5) {
      res.status(400).json({ ok: false, error: 'Valid withdrawal amount and payout account details are required.' });
      return;
    }
    try {
      const reqRecord = await withMarketplaceLock(async () => {
        const store = loadStore();
        const seller = findSellerByOwnerUid(store, auth.uid);
        if (!seller || (seller.status !== 'approved' && seller.status !== 'vip_grace')) {
          throw new Error('Approved seller store required for payout withdrawal.');
        }
        const minW = Math.max(10, Number(store.config.minSellerWithdrawalBdt ?? 100));
        if (amountBdt < minW) {
          throw new Error(`Minimum seller withdrawal is ৳${minW}.`);
        }
        const allowedMethods =
          Array.isArray(store.config.enabledSellerPayoutMethods) && store.config.enabledSellerPayoutMethods.length > 0
            ? store.config.enabledSellerPayoutMethods
            : ['bkash', 'nagad', 'rocket', 'bank_transfer'];
        if (!allowedMethods.includes(method)) {
          throw new Error(`Payout method "${method}" is currently disabled by Admin.`);
        }
        if (idempotencyKey) {
          const existing = Object.values(store.sellerWithdrawals).find(
            (w) => w.sellerId === seller.sellerId && w.idempotencyKey === idempotencyKey
          );
          if (existing) return existing;
        }
        if (amountBdt > seller.walletBalanceBdt) {
          throw new Error(`Amount exceeds available wallet balance (৳${seller.walletBalanceBdt}).`);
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
          method,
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
          description: `Seller withdrawal request ${rec.id} via ${method} (${accountDetails})`,
          actorUid: auth.uid,
        });
        pushAudit(store, {
          actorUid: auth.uid,
          actorEmail: auth.email,
          actorRole: 'seller',
          action: 'seller_withdrawal_requested',
          targetType: 'settlement',
          targetId: rec.id,
          details: `Requested ৳${amountBdt} via ${method} (${accountDetails})`,
        });
        saveStore(store);
        void syncMarketplaceEntityToFirestoreRest(
          'marketplace_seller_withdrawals',
          rec.id,
          rec as unknown as Record<string, unknown>,
          auth.idToken
        ).catch(() => {});
        return rec;
      });
      res.json({ ok: true, withdrawal: reqRecord });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to request payout.' });
    }
  });

  app.get('/api/marketplace/pro/seller/withdrawals', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const seller = findSellerByOwnerUid(store, auth.uid);
    if (!seller) {
      res.json({ ok: true, withdrawals: [] });
      return;
    }
    const withdrawals = Object.values(store.sellerWithdrawals)
      .filter((w) => w.sellerId === seller.sellerId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ ok: true, withdrawals });
  });

  // ─── LIVE SHOPPING (REAL WEBRTC + PINNED PRODUCTS) ──────────────────────
  app.get('/api/marketplace/pro/live', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const store = loadStore();
    const sessions = Object.values(store.liveSessions)
      .filter((s) => s.status === 'live')
      .sort((a, b) => b.startedAtMs - a.startedAtMs)
      .map((s) => ({
        ...s,
        pinnedProducts: s.pinnedProductIds
          .map((pid) => store.products[pid])
          .filter((p): p is MarketplaceProduct => Boolean(p && p.status === 'active')),
      }));
    res.json({
      ok: true,
      liveShoppingEnabled: store.config.liveShoppingEnabled !== false,
      sessions,
    });
  });

  app.post('/api/marketplace/pro/live/start', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const title = safeStr(req.body?.title, 120);
    const description = safeStr(req.body?.description, 320);
    const pinnedProductIds = (Array.isArray(req.body?.pinnedProductIds) ? req.body.pinnedProductIds : [])
      .map((x: unknown) => safeStr(x, 80))
      .filter(Boolean)
      .slice(0, 12);
    if (title.length < 3) {
      res.status(400).json({ ok: false, error: 'Live Shopping title (min 3 chars) is required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      if (store.config.liveShoppingEnabled === false) {
        res.status(403).json({ ok: false, error: 'Live Shopping is currently disabled by Admin.' });
        return;
      }
      const seller = findSellerByOwnerUid(store, auth.uid);
      const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
      if (!seller || (seller.status !== 'approved' && seller.status !== 'vip_grace')) {
        res.status(403).json({ ok: false, error: 'Approved seller store required to start Live Shopping.' });
        return;
      }
      if (!isAdmin && !seller.liveShoppingApproved) {
        res.status(403).json({
          ok: false,
          error: 'Live Shopping permission has not been granted to your store yet. Request Admin permission.',
        });
        return;
      }
      // End any previous active sessions for this seller
      const now = Date.now();
      for (const existing of Object.values(store.liveSessions)) {
        if (existing.sellerId === seller.sellerId && existing.status === 'live') {
          existing.status = 'ended';
          existing.endedAtMs = now;
        }
      }
      const validPinned = pinnedProductIds.filter((pid: string) => {
        const p = store.products[pid];
        return p && p.sellerId === seller.sellerId && p.status === 'active';
      });
      const sessionId = genId('mlive');
      const session: MarketplaceLiveSession = {
        sessionId,
        sellerId: seller.sellerId,
        sellerOwnerUid: seller.ownerUid,
        sellerStoreName: seller.storeName,
        sellerLogoUrl: seller.logoUrl,
        title,
        description,
        pinnedProductIds: validPinned,
        featuredProductId: validPinned[0] || null,
        status: 'live',
        viewerCount: 1,
        peakViewers: 1,
        likesCount: 0,
        startedAtMs: now,
        endedAtMs: null,
      };
      store.liveSessions[sessionId] = session;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'seller',
        action: 'live_session_started',
        targetType: 'seller',
        targetId: sessionId,
        details: `Started live stream "${title}" with ${validPinned.length} pinned products.`,
      });
      saveStore(store);
      res.json({ ok: true, session });
    });
  });

  app.post('/api/marketplace/pro/live/:sessionId/pin', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const productId = safeStr(req.body?.productId, 80);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const s = store.liveSessions[req.params.sessionId];
      if (!s || s.sellerOwnerUid !== auth.uid) {
        res.status(404).json({ ok: false, error: 'Live session not found.' });
        return;
      }
      const p = store.products[productId];
      if (!p || p.sellerId !== s.sellerId) {
        res.status(400).json({ ok: false, error: 'Product must belong to your store.' });
        return;
      }
      if (!s.pinnedProductIds.includes(productId)) s.pinnedProductIds.unshift(productId);
      s.featuredProductId = productId;
      saveStore(store);
      res.json({ ok: true, session: s });
    });
  });

  app.post('/api/marketplace/pro/live/:sessionId/like', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const s = store.liveSessions[req.params.sessionId];
      if (!s || s.status !== 'live') {
        res.status(404).json({ ok: false, error: 'Live stream ended.' });
        return;
      }
      s.likesCount += 1;
      saveStore(store);
      res.json({ ok: true, likesCount: s.likesCount });
    });
  });

  app.post('/api/marketplace/pro/live/:sessionId/end', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const s = store.liveSessions[req.params.sessionId];
      if (!s || (!isAdmin && s.sellerOwnerUid !== auth.uid)) {
        res.status(404).json({ ok: false, error: 'Live session not found.' });
        return;
      }
      s.status = 'ended';
      s.endedAtMs = Date.now();
      saveStore(store);
      res.json({ ok: true, session: s });
    });
  });

  // ─── FAKE PRODUCT / FRAUD REPORTING ──────────────────────────────────────
  app.post('/api/marketplace/pro/report-product', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const productId = safeStr(req.body?.productId, 80);
    const reason = safeStr(req.body?.reason, 400);
    if (!productId || reason.length < 5) {
      res.status(400).json({ ok: false, error: 'Please describe why you are reporting this product.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const product = store.products[productId];
      if (!product) {
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }
      const alert = createFraudAlert(store, {
        severity: 'medium',
        category: 'fake_product_report',
        targetType: 'product',
        targetId: productId,
        reportedByUid: auth.uid,
        title: `Fake / Policy Report: ${product.name}`,
        details: `${reason} (Reported by ${auth.displayName} · Seller: ${product.sellerStoreName})`,
      });
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'buyer',
        action: 'product_reported',
        targetType: 'product',
        targetId: productId,
        details: reason,
      });
      saveStore(store);
      res.json({ ok: true, alertId: alert.id });
    });
  });

  // ─── GEMINI AI SHOPPING ASSISTANT & VISUAL IMAGE SEARCH ──────────────────
  app.post('/api/marketplace/pro/ai/assistant', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const prompt = safeStr(req.body?.prompt, 600);
    const maxBudgetBdt = Number(req.body?.maxBudgetBdt || 0);
    if (prompt.length < 2) {
      res.status(400).json({ ok: false, error: 'Please enter a shopping question or product request.' });
      return;
    }

    const store = loadStore();
    if (store.config.aiShoppingEnabled === false) {
      res.status(403).json({ ok: false, error: 'AI Shopping Assistant is currently disabled by Admin.' });
      return;
    }

    const activeProducts = Object.values(store.products).filter((p) => p.status === 'active');
    const catalogSnapshot = activeProducts.slice(0, 60).map((p) => ({
      id: p.id,
      name: p.name,
      category: p.categoryId,
      brand: p.brand,
      priceBdt: p.sellingPriceBdt,
      discountPct: p.discountPercent,
      rating: p.ratingAvg,
      store: p.sellerStoreName,
    }));

    const ai = resolveGeminiClient();
    if (ai && catalogSnapshot.length > 0) {
      try {
        const schema = {
          type: 'object',
          properties: {
            reply: { type: 'string' },
            recommendedIds: { type: 'array', items: { type: 'string' } },
            suggestedFilters: { type: 'string' },
          },
          required: ['reply', 'recommendedIds'],
        };
        const interaction = await ai.interactions.create({
          model: DEFAULT_GEMINI_MODEL,
          input: `You are NEXUS Marketplace AI Shopping Assistant. Answer in the user's language (English or Bengali/Banglish), concise and helpful. Recommend ONLY real product IDs from the provided JSON catalog—never invent products.\n\nUser request: ${prompt}\nMax budget (BDT): ${maxBudgetBdt > 0 ? maxBudgetBdt : 'None'}\nLive catalog JSON:\n${JSON.stringify(catalogSnapshot)}`,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          } as any,
          store: false,
        });
        const raw = extractTextFromInteraction(interaction);
        const parsed = JSON.parse(raw) as { reply?: string; recommendedIds?: string[]; suggestedFilters?: string };
        const idSet = new Set(Array.isArray(parsed.recommendedIds) ? parsed.recommendedIds : []);
        const recommendedProducts = activeProducts.filter((p) => idSet.has(p.id)).slice(0, 8);
        res.json({
          ok: true,
          aiPowered: true,
          reply: parsed.reply || 'Here are the best matches from our verified live catalog.',
          suggestedFilters: parsed.suggestedFilters || '',
          recommendedProducts,
        });
        return;
      } catch {
        // Fall through cleanly to local catalog ranking
      }
    }

    const terms = prompt.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    const ranked = [...activeProducts]
      .map((p) => ({ p, score: scoreProductMatch(p, terms, undefined, maxBudgetBdt) }))
      .filter((x) => x.score > 0 || activeProducts.length <= 6)
      .sort((a, b) => b.score - a.score || b.p.ratingAvg - a.p.ratingAvg)
      .slice(0, 6)
      .map((x) => x.p);

    const reply =
      ranked.length > 0
        ? `I found ${ranked.length} verified product match(es) in NEXUS Marketplace${maxBudgetBdt > 0 ? ` within ৳${maxBudgetBdt}` : ''}.`
        : 'No exact live catalog items matched that description yet. Try searching by category, brand, or broader keywords.';

    res.json({
      ok: true,
      aiPowered: false,
      reply,
      suggestedFilters: terms.slice(0, 3).join(', '),
      recommendedProducts: ranked,
    });
  });

  app.post('/api/marketplace/pro/ai/image-search', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!(await checkMaintenance(req, res, auth))) return;
    const imageDataUrl = safeStr(req.body?.imageDataUrl, 1_500_000);
    const m = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(imageDataUrl);
    if (!m) {
      res.status(400).json({ ok: false, error: 'Please upload a valid PNG, JPEG, or WebP product image.' });
      return;
    }

    const store = loadStore();
    if (store.config.aiShoppingEnabled === false) {
      res.status(403).json({ ok: false, error: 'Visual Image Search is currently disabled by Admin.' });
      return;
    }

    const mimeType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
    const base64Data = m[2];
    const activeProducts = Object.values(store.products).filter((p) => p.status === 'active');

    let detectedKeywords: string[] = [];
    let detectedCategory = '';
    let summary = 'Scanned image for matching catalog items.';
    let aiPowered = false;

    const ai = resolveGeminiClient();
    if (ai) {
      try {
        const schema = {
          type: 'object',
          properties: {
            itemName: { type: 'string' },
            category: { type: 'string' },
            keywords: { type: 'array', items: { type: 'string' } },
          },
          required: ['itemName', 'category', 'keywords'],
        };
        const interaction = await ai.interactions.create({
          model: DEFAULT_GEMINI_MODEL,
          input: [
            {
              type: 'text',
              text: 'Identify this shopping product image. Return a concise itemName, general marketplace category (electronics, fashion, beauty, home, gaming, grocery, sports, accessories), and 4-8 descriptive search keywords.',
            },
            {
              type: 'image',
              data: base64Data,
              mime_type: mimeType,
            } as any,
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          } as any,
          store: false,
        });
        const raw = extractTextFromInteraction(interaction);
        const parsed = JSON.parse(raw) as { itemName?: string; category?: string; keywords?: string[] };
        detectedKeywords = [
          ...(parsed.itemName ? parsed.itemName.split(/\s+/) : []),
          ...(Array.isArray(parsed.keywords) ? parsed.keywords : []),
        ].filter(Boolean);
        detectedCategory = safeStr(parsed.category, 40);
        summary = parsed.itemName ? `Identified: ${parsed.itemName}` : summary;
        aiPowered = true;
      } catch {
        // Return helpful guidance when visual inference fails
      }
    }

    const matches = [...activeProducts]
      .map((p) => ({ p, score: scoreProductMatch(p, detectedKeywords, detectedCategory) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.p);

    res.json({
      ok: true,
      aiPowered,
      summary,
      detectedCategory,
      keywords: detectedKeywords.slice(0, 8),
      matches,
    });
  });

  // ─── ADMIN PRO MAX CONTROLS (COINS, AFFILIATES, WITHDRAWALS, LIVE, FRAUD) ─
  app.get('/api/marketplace/admin/pro-overview', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const store = loadStore();
    const affiliates = Object.values(store.affiliates).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    const affiliateWithdrawals = Object.values(store.affiliateWithdrawals).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const sellerWithdrawals = Object.values(store.sellerWithdrawals).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const liveSessions = Object.values(store.liveSessions).sort((a, b) => b.startedAtMs - a.startedAtMs);
    const fraudAlerts = Object.values(store.fraudAlerts).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const coinTransactions = store.coinTransactions.slice(0, 120);
    const coinHolders = Object.values(store.buyers)
      .filter((b) => (b.coinsBalance || 0) > 0)
      .map((b) => ({
        uid: b.uid,
        balance: b.coinsBalance || 0,
        streakDays: b.coinStreakDays || 0,
        ordersCount: b.ordersCount || 0,
      }))
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 80);

    res.json({
      ok: true,
      affiliates,
      affiliateWithdrawals,
      sellerWithdrawals,
      liveSessions,
      fraudAlerts,
      coinTransactions,
      coinHolders,
    });
  });

  app.post('/api/marketplace/admin/coins/adjust', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const targetUid = safeStr(req.body?.uid, 128);
    const delta = Math.trunc(Number(req.body?.amount || 0));
    const reason = safeStr(req.body?.reason, 200) || 'Admin manual coin adjustment';
    if (!targetUid || !Number.isFinite(delta) || delta === 0) {
      res.status(400).json({ ok: false, error: 'Target user UID and non-zero coin amount are required.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const tx = recordCoinTransaction(store, getOrCreateBuyer, {
        uid: targetUid,
        type: 'admin_adjust',
        amount: delta,
        description: reason,
        actorUid: auth.uid,
      });
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'coins_adjusted',
        targetType: 'config',
        targetId: targetUid,
        details: `${delta > 0 ? '+' : ''}${delta} NEXUS Coins for ${targetUid}: ${reason}`,
      });
      saveStore(store);
      res.json({ ok: true, transaction: tx });
    });
  });

  app.post('/api/marketplace/admin/affiliates/withdrawals/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const action = req.body?.action === 'reject' ? 'reject' : 'approve';
    const note = safeStr(req.body?.note, 240);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const w = store.affiliateWithdrawals[req.params.id];
      if (!w || w.status !== 'pending') {
        res.status(404).json({ ok: false, error: 'Pending affiliate withdrawal not found.' });
        return;
      }
      const aff = store.affiliates[w.affiliateUid];
      const now = Date.now();
      if (action === 'approve') {
        w.status = 'paid';
        if (aff) {
          aff.withdrawnEarningsBdt = roundMoney(aff.withdrawnEarningsBdt + w.amountBdt);
          aff.updatedAtMs = now;
        }
      } else {
        w.status = 'rejected';
        if (aff) {
          aff.availableEarningsBdt = roundMoney(aff.availableEarningsBdt + w.amountBdt);
          aff.updatedAtMs = now;
        }
      }
      w.adminNote = note;
      w.processedByUid = auth.uid;
      w.updatedAtMs = now;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `affiliate_withdrawal_${w.status}`,
        targetType: 'settlement',
        targetId: w.id,
        details: `${w.status.toUpperCase()} affiliate payout ৳${w.amountBdt} to ${w.displayName}. ${note}`,
      });
      saveStore(store);
      safeNotify({
        targetUid: w.affiliateUid,
        eventType: 'marketplace_affiliate_payout',
        title: `Affiliate Withdrawal ${w.status === 'paid' ? 'Paid' : 'Rejected'} · ৳${w.amountBdt}`,
        message: note || `Your affiliate withdrawal via ${w.method} was ${w.status}.`,
        priority: 'high',
        dedupeKey: `mkt_afw_${w.id}_${w.status}`,
      });
      res.json({ ok: true, withdrawal: w });
    });
  });

  app.post('/api/marketplace/admin/seller-withdrawals/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const action = req.body?.action === 'reject' ? 'reject' : 'approve';
    const note = safeStr(req.body?.note, 240);
    const transactionReference = safeStr(req.body?.transactionReference, 120);
    if (action === 'approve' && transactionReference.length < 3) {
      res.status(400).json({
        ok: false,
        error: 'A valid transaction or payout reference ID is required when marking a withdrawal as paid.',
      });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const w = store.sellerWithdrawals[req.params.id];
      if (!w || w.status !== 'pending') {
        res.status(404).json({ ok: false, error: 'Pending seller withdrawal not found.' });
        return;
      }
      const seller = store.sellers[w.sellerId];
      const now = Date.now();
      if (action === 'approve') {
        w.status = 'paid';
        w.transactionReference = transactionReference;
        w.paidAtMs = now;
        if (seller) {
          seller.totalWithdrawnBdt = roundMoney(seller.totalWithdrawnBdt + w.amountBdt);
          seller.updatedAtMs = now;
        }
      } else {
        w.status = 'rejected';
        if (seller) {
          seller.walletBalanceBdt = roundMoney(seller.walletBalanceBdt + w.amountBdt);
          seller.updatedAtMs = now;
          pushLedger(store, {
            sellerId: seller.sellerId,
            type: 'payout_debit',
            amountBdt: w.amountBdt,
            netEffectBdt: w.amountBdt,
            description: `Withdrawal ${w.id} rejected & refunded to available balance${note ? `: ${note}` : ''}`,
            actorUid: auth.uid,
          });
        }
      }
      w.adminNote = note;
      w.processedByUid = auth.uid;
      w.processedByEmail = auth.email;
      w.updatedAtMs = now;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `seller_withdrawal_${w.status}`,
        targetType: 'settlement',
        targetId: w.id,
        details: `${w.status.toUpperCase()} seller withdrawal ৳${w.amountBdt} for ${w.sellerStoreName}${w.transactionReference ? ` (Ref: ${w.transactionReference})` : ''}. ${note}`,
      });
      saveStore(store);
      void syncMarketplaceEntityToFirestoreRest(
        'marketplace_seller_withdrawals',
        w.id,
        w as unknown as Record<string, unknown>,
        auth.idToken
      ).catch(() => {});
      safeNotify({
        targetUid: w.sellerOwnerUid,
        eventType: 'marketplace_seller_payout',
        title: `Store Withdrawal ${w.status === 'paid' ? 'Paid' : 'Rejected'} · ৳${w.amountBdt}`,
        message:
          w.status === 'paid'
            ? `Payout sent via ${w.method} (Ref: ${w.transactionReference}). ${note}`
            : note || `Your store payout request via ${w.method} was rejected and refunded to available balance.`,
        priority: 'high',
        dedupeKey: `mkt_swd_${w.id}_${w.status}`,
      });
      res.json({ ok: true, withdrawal: w });
    });
  });

  app.post('/api/marketplace/admin/fraud-alerts/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const statusRaw = safeStr(req.body?.status, 24);
    const status: MarketplaceFraudAlert['status'] =
      ['open', 'investigating', 'resolved', 'dismissed'].includes(statusRaw)
        ? (statusRaw as MarketplaceFraudAlert['status'])
        : 'resolved';
    const note = safeStr(req.body?.note, 300);
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const alert = store.fraudAlerts[req.params.id];
      if (!alert) {
        res.status(404).json({ ok: false, error: 'Fraud alert not found.' });
        return;
      }
      alert.status = status;
      alert.adminNote = note;
      alert.updatedAtMs = Date.now();
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `fraud_alert_${status}`,
        targetType: 'config',
        targetId: alert.id,
        details: `${alert.title} -> ${status}. ${note}`,
      });
      saveStore(store);
      res.json({ ok: true, alert });
    });
  });

  // ─── AI SMART AUTO CATEGORY DETECTION ─────────────────────────────────────
  app.post('/api/marketplace/pro/ai/categorize', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const store = loadStore();
    const activeCategories = (store.config.categories || []).filter((c) => c.active);
    const name = safeStr(req.body?.name, 160);
    if (name.length < 2) {
      res.status(400).json({ ok: false, error: 'Product name is required for AI category detection.' });
      return;
    }
    const result = await classifyProductWithGemini(
      {
        name,
        shortDescription: safeStr(req.body?.shortDescription, 500),
        fullDescription: safeStr(req.body?.fullDescription, 2500),
        brand: safeStr(req.body?.brand, 80),
        specifications: req.body?.specifications && typeof req.body.specifications === 'object' ? req.body.specifications : {},
        tags: Array.isArray(req.body?.tags) ? req.body.tags.map((t: unknown) => safeStr(t, 40)).filter(Boolean).slice(0, 15) : [],
        imageDataUrl: typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : undefined,
      },
      activeCategories
    );
    res.json({ ok: true, ...result });
  });

  // ─── MANDATORY SELLER CONTACT MANAGEMENT ──────────────────────────────────
  app.put('/api/marketplace/pro/seller/contact', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = findSellerByOwnerUid(store, auth.uid);
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Seller profile not found.' });
        return;
      }
      const b = req.body || {};
      const sellerName = safeStr(b.sellerName, 80) || seller.ownerName;
      const storeName = safeStr(b.storeName, 80) || seller.storeName;
      const businessEmail = safeStr(b.businessEmail, 140).toLowerCase();
      const rawWhatsapp = safeStr(b.whatsappNumber, 30);
      const rawPhone = safeStr(b.businessPhone, 30);
      const rawMessenger = safeStr(b.messengerLink, 300);
      const storeAddress = safeStr(b.storeAddress, 240);

      if (!sellerName || sellerName.length < 2) {
        res.status(400).json({ ok: false, error: 'Seller Name is required.' });
        return;
      }
      if (!storeName || storeName.length < 2) {
        res.status(400).json({ ok: false, error: 'Store Name is required.' });
        return;
      }
      if (!isValidBusinessEmail(businessEmail)) {
        res.status(400).json({ ok: false, error: 'Please provide a valid Business Email address.' });
        return;
      }
      const whatsappNormalized = rawWhatsapp ? normalizeContactPhone(rawWhatsapp) : '';
      if (rawWhatsapp && !whatsappNormalized) {
        res.status(400).json({ ok: false, error: 'WhatsApp Business number must be 8–15 digits (include country code).' });
        return;
      }
      const phoneNormalized = rawPhone ? normalizeContactPhone(rawPhone) : '';
      if (rawPhone && !phoneNormalized) {
        res.status(400).json({ ok: false, error: 'Business Phone number must be 8–15 digits.' });
        return;
      }
      const messengerNormalized = rawMessenger ? normalizeSafeMessengerUrl(rawMessenger) : '';
      if (rawMessenger && !messengerNormalized) {
        res.status(400).json({
          ok: false,
          error: 'Facebook Messenger link must be a valid https://m.me/, messenger.com, or facebook.com URL.',
        });
        return;
      }

      const prev = seller.contactInfo;
      const emailMatchesAuth = Boolean(auth.emailVerified && auth.email.toLowerCase() === businessEmail);
      const businessEmailVerified = emailMatchesAuth || Boolean(prev?.businessEmail === businessEmail && prev?.businessEmailVerified);
      const whatsappVerified = Boolean(prev?.whatsappNumber === whatsappNormalized && prev?.whatsappVerified);
      const phoneVerified = Boolean(prev?.businessPhone === phoneNormalized && prev?.phoneVerified);
      const messengerVerified = Boolean(prev?.messengerLink === messengerNormalized && prev?.messengerVerified);

      const now = Date.now();
      const history = Array.isArray(prev?.changeHistory) ? prev.changeHistory.slice(0, 19) : [];
      history.unshift({
        changedAtMs: now,
        actorUid: auth.uid,
        summary: `Updated contact details (email: ${businessEmail}${whatsappNormalized ? `, WhatsApp` : ''}${messengerNormalized ? `, Messenger` : ''}${phoneNormalized ? `, Phone` : ''}).`,
      });

      const nextStatus: MarketplaceSellerContactInfo['verificationStatus'] =
        prev?.adminVerified &&
        prev.businessEmail === businessEmail &&
        prev.whatsappNumber === whatsappNormalized &&
        prev.messengerLink === messengerNormalized &&
        prev.businessPhone === phoneNormalized
          ? 'verified'
          : businessEmailVerified
            ? 'verified'
            : 'pending';

      seller.ownerName = sellerName;
      seller.storeName = storeName;
      if (phoneNormalized) seller.phone = phoneNormalized;
      seller.contactInfo = {
        sellerName,
        storeName,
        businessEmail,
        businessEmailVerified,
        whatsappNumber: whatsappNormalized,
        whatsappVerified,
        messengerLink: messengerNormalized,
        messengerVerified,
        businessPhone: phoneNormalized,
        phoneVerified,
        storeAddress,
        facebookPageUrl: prev?.facebookPageUrl || '',
        facebookProfileUrl: prev?.facebookProfileUrl || '',
        instagramUrl: prev?.instagramUrl || '',
        telegramUrl: prev?.telegramUrl || '',
        youtubeUrl: prev?.youtubeUrl || '',
        websiteUrl: prev?.websiteUrl || '',
        additionalSocialLinks: prev?.additionalSocialLinks || [],
        showEmail: b.showEmail !== false,
        showWhatsapp: Boolean(b.showWhatsapp && whatsappNormalized),
        showMessenger: Boolean(b.showMessenger && messengerNormalized),
        showPhone: Boolean(b.showPhone && phoneNormalized),
        showAddress: Boolean(b.showAddress && storeAddress),
        showFacebookPage: prev?.showFacebookPage,
        showFacebookProfile: prev?.showFacebookProfile,
        showInstagram: prev?.showInstagram,
        showTelegram: prev?.showTelegram,
        showYoutube: prev?.showYoutube,
        showWebsite: prev?.showWebsite,
        verificationStatus: nextStatus,
        adminVerified: nextStatus === 'verified' ? prev?.adminVerified : false,
        adminRejectedReason: undefined,
        hidePublicContact: Boolean(prev?.hidePublicContact),
        updatedAtMs: now,
        changeHistory: history,
      };
      seller.updatedAtMs = now;
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'seller',
        action: 'seller_contact_updated',
        targetType: 'seller',
        targetId: seller.sellerId,
        details: `Updated contact info for "${seller.storeName}".`,
      });
      saveStore(store);
      void syncMarketplaceEntityToFirestoreRest('marketplace_sellers', seller.sellerId, seller as unknown as Record<string, unknown>, auth.idToken);
      res.json({
        ok: true,
        seller,
        canPublish: validateSellerCanPublishProducts(seller),
        publicContact: buildPublicSellerContact(seller, store.config),
      });
    });
  });

  app.post('/api/marketplace/pro/seller/contact/verify-email', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = findSellerByOwnerUid(store, auth.uid);
      if (!seller || !seller.contactInfo) {
        res.status(404).json({ ok: false, error: 'Please save your contact information first.' });
        return;
      }
      if (!auth.emailVerified) {
        res.status(400).json({ ok: false, error: 'Your Firebase account email is not verified yet. Check your inbox and verify first.' });
        return;
      }
      if (seller.contactInfo.businessEmail.toLowerCase() !== auth.email.toLowerCase()) {
        res.status(400).json({
          ok: false,
          error: `Business Email must match your verified login email (${auth.email}) for instant self-verification, or wait for Admin review.`,
        });
        return;
      }
      seller.contactInfo.businessEmailVerified = true;
      seller.contactInfo.verificationStatus = 'verified';
      seller.contactInfo.updatedAtMs = Date.now();
      seller.contactInfo.changeHistory = [
        {
          changedAtMs: Date.now(),
          actorUid: auth.uid,
          summary: `Verified business email (${auth.email}) via Firebase Auth.`,
        },
        ...(seller.contactInfo.changeHistory || []).slice(0, 19),
      ];
      saveStore(store);
      void syncMarketplaceEntityToFirestoreRest('marketplace_sellers', seller.sellerId, seller as unknown as Record<string, unknown>, auth.idToken);
      res.json({ ok: true, seller, canPublish: validateSellerCanPublishProducts(seller) });
    });
  });

  app.patch('/api/marketplace/admin/sellers/:sellerId/contact', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = store.sellers[req.params.sellerId];
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Seller not found.' });
        return;
      }
      const action = safeStr(req.body?.action, 32);
      const reason = safeStr(req.body?.reason, 240);
      const now = Date.now();
      if (!seller.contactInfo) {
        seller.contactInfo = {
          sellerName: seller.ownerName,
          storeName: seller.storeName,
          businessEmail: seller.ownerEmail,
          businessEmailVerified: false,
          whatsappNumber: '',
          messengerLink: '',
          businessPhone: seller.phone || '',
          storeAddress: '',
          showEmail: false,
          showWhatsapp: false,
          showMessenger: false,
          showPhone: false,
          showAddress: false,
          verificationStatus: 'unverified',
          updatedAtMs: now,
          changeHistory: [],
        };
      }
      const ci = seller.contactInfo;
      if (action === 'verify') {
        ci.adminVerified = true;
        ci.verificationStatus = 'verified';
        ci.adminRejectedReason = undefined;
        ci.hidePublicContact = false;
        if (ci.businessEmail) ci.businessEmailVerified = true;
        if (ci.whatsappNumber) ci.whatsappVerified = true;
        if (ci.messengerLink) ci.messengerVerified = true;
        if (ci.businessPhone) ci.phoneVerified = true;
      } else if (action === 'reject') {
        ci.adminVerified = false;
        ci.verificationStatus = 'rejected';
        ci.adminRejectedReason = reason || 'Contact details could not be verified.';
        ci.hidePublicContact = true;
      } else if (action === 'hide_unverified') {
        ci.hidePublicContact = Boolean(req.body?.hide !== false);
      } else if (action === 'suspend') {
        ci.adminVerified = false;
        ci.hidePublicContact = true;
        seller.status = 'suspended';
        seller.statusReason = reason || 'Suspended due to suspicious contact information.';
      }
      ci.updatedAtMs = now;
      ci.changeHistory = [
        {
          changedAtMs: now,
          actorUid: auth.uid,
          summary: `Admin action: ${action}${reason ? ` — ${reason}` : ''}`,
        },
        ...(ci.changeHistory || []).slice(0, 19),
      ];
      pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `seller_contact_${action}`,
        targetType: 'seller',
        targetId: seller.sellerId,
        details: `Seller contact ${action} on "${seller.storeName}". ${reason}`,
      });
      saveStore(store);
      void syncMarketplaceEntityToFirestoreRest('marketplace_sellers', seller.sellerId, seller as unknown as Record<string, unknown>, auth.idToken);
      res.json({ ok: true, seller });
    });
  });

  app.post('/api/marketplace/pro/sellers/:sellerId/report', async (req, res) => {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const reason = safeStr(req.body?.reason, 300);
    if (reason.length < 4) {
      res.status(400).json({ ok: false, error: 'Please describe the issue with this seller.' });
      return;
    }
    await withMarketplaceLock(async () => {
      const store = loadStore();
      const seller = store.sellers[req.params.sellerId];
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Seller not found.' });
        return;
      }
      const alert = createFraudAlert(store, {
        severity: 'high',
        category: 'seller_risk',
        targetType: 'seller',
        targetId: seller.sellerId,
        reportedByUid: auth.uid,
        title: `Suspicious seller contact report: ${seller.storeName}`,
        details: reason,
      });
      saveStore(store);
      res.json({ ok: true, alertId: alert.id });
    });
  });
}

// ─── EXPORTED SMART CATEGORY & SELLER CONTACT HELPERS ────────────────────────
export function slugifyCategory(input: string): string {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function isValidBusinessEmail(email: string): boolean {
  const clean = String(email || '').trim();
  return clean.length >= 5 && clean.length <= 140 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function normalizeContactPhone(raw: string): string {
  const trimmed = String(raw || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return '';
  return hasPlus ? `+${digits}` : digits;
}

export function normalizeSafeMessengerUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(m\.me|www\.messenger\.com|messenger\.com|www\.facebook\.com|facebook\.com|fb\.me)\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else if (/^[a-zA-Z0-9._-]{3,80}$/.test(candidate)) {
      candidate = `https://m.me/${candidate}`;
    } else {
      return '';
    }
  }
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const host = u.hostname.toLowerCase();
    const allowed = ['m.me', 'messenger.com', 'www.messenger.com', 'facebook.com', 'www.facebook.com', 'fb.me'];
    if (!allowed.includes(host)) return '';
    u.protocol = 'https:';
    return u.toString().slice(0, 300);
  } catch {
    return '';
  }
}

export function buildPublicSellerContact(
  seller: MarketplaceSeller | null | undefined,
  config: MarketplaceConfig
): MarketplaceSellerPublicContact {
  if (!seller) return { nexusChatEnabled: true, verificationStatus: 'unverified' };
  const allowedMethods: MarketplaceContactMethodId[] =
    Array.isArray(config.allowedSellerContactMethods) && config.allowedSellerContactMethods.length > 0
      ? config.allowedSellerContactMethods
      : ['email', 'whatsapp', 'messenger', 'phone', 'nexus_chat'];
  const allow = (id: MarketplaceContactMethodId) => allowedMethods.includes(id);
  const ci = seller.contactInfo;
  if (!ci || ci.hidePublicContact || ci.verificationStatus === 'rejected') {
    return {
      nexusChatEnabled: allow('nexus_chat'),
      verificationStatus: ci?.verificationStatus || 'unverified',
    };
  }
  const hideUnverified = Boolean(config.hideUnverifiedSellerContacts);
  const verifiedOrAllowed = (isVerified?: boolean) => !hideUnverified || Boolean(isVerified) || Boolean(ci.adminVerified);

  const out: MarketplaceSellerPublicContact = {
    nexusChatEnabled: allow('nexus_chat'),
    verificationStatus: ci.verificationStatus || 'unverified',
  };
  if (allow('email') && ci.showEmail && ci.businessEmail && verifiedOrAllowed(ci.businessEmailVerified)) {
    out.email = ci.businessEmail;
    out.emailVerified = Boolean(ci.businessEmailVerified);
  }
  if (allow('whatsapp') && ci.showWhatsapp && ci.whatsappNumber && verifiedOrAllowed(ci.whatsappVerified)) {
    out.whatsappNumber = ci.whatsappNumber;
    out.whatsappVerified = Boolean(ci.whatsappVerified);
  }
  if (allow('messenger') && ci.showMessenger && ci.messengerLink && verifiedOrAllowed(ci.messengerVerified)) {
    const safeUrl = normalizeSafeMessengerUrl(ci.messengerLink);
    if (safeUrl) {
      out.messengerLink = safeUrl;
      out.messengerVerified = Boolean(ci.messengerVerified);
    }
  }
  if (allow('phone') && ci.showPhone && ci.businessPhone && verifiedOrAllowed(ci.phoneVerified)) {
    out.phone = ci.businessPhone;
    out.phoneVerified = Boolean(ci.phoneVerified);
  }
  if (ci.showAddress && ci.storeAddress) {
    out.storeAddress = ci.storeAddress;
  }
  const safeHttps = (raw: string | undefined): string | undefined => {
    if (!raw) return undefined;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' ? u.toString() : undefined;
    } catch {
      return undefined;
    }
  };
  if (ci.showFacebookPage !== false && ci.facebookPageUrl) {
    const u = safeHttps(ci.facebookPageUrl);
    if (u) out.facebookPageUrl = u;
  }
  if (ci.showFacebookProfile !== false && ci.facebookProfileUrl) {
    const u = safeHttps(ci.facebookProfileUrl);
    if (u) out.facebookProfileUrl = u;
  }
  if (ci.showInstagram !== false && ci.instagramUrl) {
    const u = safeHttps(ci.instagramUrl);
    if (u) out.instagramUrl = u;
  }
  if (ci.showTelegram !== false && ci.telegramUrl) {
    const u = safeHttps(ci.telegramUrl);
    if (u) out.telegramUrl = u;
  }
  if (ci.showYoutube !== false && ci.youtubeUrl) {
    const u = safeHttps(ci.youtubeUrl);
    if (u) out.youtubeUrl = u;
  }
  if (ci.showWebsite !== false && ci.websiteUrl) {
    const u = safeHttps(ci.websiteUrl);
    if (u) out.websiteUrl = u;
  }
  if (Array.isArray(ci.additionalSocialLinks) && ci.additionalSocialLinks.length > 0) {
    const cleanExtra = ci.additionalSocialLinks
      .map((l) => ({ id: l.id, label: l.label, url: safeHttps(l.url) || '' }))
      .filter((l) => l.label && l.url);
    if (cleanExtra.length > 0) out.additionalSocialLinks = cleanExtra;
  }
  return out;
}

export function validateSellerCanPublishProducts(seller: MarketplaceSeller): { ok: boolean; reason?: string } {
  const ci = seller.contactInfo;
  if (!ci) {
    return {
      ok: false,
      reason: 'Complete your mandatory Seller Contact Information (Name, Store Name, Business Email & at least one verified contact method) in Seller Center before publishing products.',
    };
  }
  if (!ci.sellerName?.trim() || !ci.storeName?.trim() || !isValidBusinessEmail(ci.businessEmail)) {
    return {
      ok: false,
      reason: 'Seller Name, Store Name, and a valid Business Email are required before publishing products.',
    };
  }
  if (ci.verificationStatus === 'rejected') {
    return {
      ok: false,
      reason: `Your contact details were rejected by Admin${ci.adminRejectedReason ? `: ${ci.adminRejectedReason}` : ''}. Update them in Seller Center first.`,
    };
  }
  const hasVerifiedMethod = Boolean(
    ci.adminVerified ||
      (ci.businessEmailVerified && ci.businessEmail) ||
      (ci.whatsappVerified && ci.whatsappNumber) ||
      (ci.messengerVerified && ci.messengerLink) ||
      (ci.phoneVerified && ci.businessPhone)
  );
  if (!hasVerifiedMethod) {
    return {
      ok: false,
      reason: 'At least one verified buyer-accessible contact method (verified email or Admin-verified WhatsApp/Messenger/Phone) is required before publishing products.',
    };
  }
  return { ok: true };
}

export async function classifyProductWithGemini(
  input: {
    name: string;
    shortDescription?: string;
    fullDescription?: string;
    brand?: string;
    specifications?: Record<string, string>;
    tags?: string[];
    imageDataUrl?: string;
  },
  categories: MarketplaceCategory[]
): Promise<{
  categoryId: string;
  subcategory: string;
  subcategoryId: string;
  confidence: number;
  reason: string;
  suggestedTags: string[];
  needsReview: boolean;
  usedAi: boolean;
}> {
  const active = categories.filter((c) => c.active);
  if (active.length === 0) {
    return {
      categoryId: 'uncategorized',
      subcategory: '',
      subcategoryId: '',
      confidence: 0,
      reason: 'No active marketplace categories configured.',
      suggestedTags: [],
      needsReview: true,
      usedAi: false,
    };
  }
  const ai = resolveGeminiClient();
  if (!ai) {
    return {
      categoryId: 'uncategorized',
      subcategory: '',
      subcategoryId: '',
      confidence: 0,
      reason: 'AI service key is not configured on the server. Please select a category manually.',
      suggestedTags: [],
      needsReview: true,
      usedAi: false,
    };
  }
  const catalogJson = JSON.stringify(
    active.map((c) => ({
      id: c.id,
      name: c.name,
      subcategories: c.subcategories || [],
      keywords: c.aiKeywords || [],
    }))
  );
  const specText = Object.entries(input.specifications || {})
    .slice(0, 15)
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');
  const prompt = [
    'You are an e-commerce product categorization engine.',
    'Choose the BEST matching category ID and subcategory ONLY from the provided category catalog.',
    'If NO category is genuinely relevant, set categoryId to "uncategorized" and confidence below 0.4.',
    'Never guess unrelated categories. Return strict JSON matching the requested schema.',
    `CATEGORIES:\n${catalogJson}`,
    `PRODUCT:\nTitle: ${input.name}\nBrand: ${input.brand || ''}\nShort: ${input.shortDescription || ''}\nFull: ${(input.fullDescription || '').slice(0, 1500)}\nSpecs: ${specText}\nTags: ${(input.tags || []).join(', ')}`,
  ].join('\n\n');

  const inputParts: any[] = [{ type: 'text', text: prompt }];
  if (input.imageDataUrl && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(input.imageDataUrl)) {
    const commaIdx = input.imageDataUrl.indexOf(',');
    const mimeMatch = input.imageDataUrl.match(/^data:(image\/[a-zA-Z+]+);base64,/i);
    if (commaIdx > 0 && mimeMatch && input.imageDataUrl.length <= 750_000) {
      inputParts.push({
        type: 'image',
        mime_type: mimeMatch[1],
        data: input.imageDataUrl.slice(commaIdx + 1),
      });
    }
  }

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_GEMINI_MODEL || 'gemini-helium',
      input: inputParts,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            categoryId: { type: 'string' },
            subcategory: { type: 'string' },
            confidence: { type: 'number' },
            reason: { type: 'string' },
            suggestedTags: { type: 'array', items: { type: 'string' } },
          },
          required: ['categoryId', 'confidence', 'reason'],
        },
      } as any,
    });
    const rawText = extractTextFromInteraction(interaction);
    const parsed = JSON.parse(rawText || '{}') as {
      categoryId?: string;
      subcategory?: string;
      confidence?: number;
      reason?: string;
      suggestedTags?: string[];
    };
    const matchedCat = active.find((c) => c.id === parsed.categoryId);
    const rawConf = typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0;
    if (!matchedCat || rawConf < 0.4) {
      return {
        categoryId: 'uncategorized',
        subcategory: '',
        subcategoryId: '',
        confidence: rawConf,
        reason: safeStr(parsed.reason, 200) || 'No confident category match found.',
        suggestedTags: Array.isArray(parsed.suggestedTags) ? parsed.suggestedTags.map((t) => safeStr(t, 28)).filter(Boolean).slice(0, 6) : [],
        needsReview: true,
        usedAi: true,
      };
    }
    const subMatch = (matchedCat.subcategories || []).find(
      (s) => s.toLowerCase() === String(parsed.subcategory || '').toLowerCase()
    ) || safeStr(parsed.subcategory, 60);
    return {
      categoryId: matchedCat.id,
      subcategory: subMatch,
      subcategoryId: slugifyCategory(subMatch),
      confidence: rawConf,
      reason: safeStr(parsed.reason, 200) || `Matched ${matchedCat.name}`,
      suggestedTags: Array.isArray(parsed.suggestedTags) ? parsed.suggestedTags.map((t) => safeStr(t, 28)).filter(Boolean).slice(0, 6) : [],
      needsReview: rawConf < 0.72,
      usedAi: true,
    };
  } catch {
    return {
      categoryId: 'uncategorized',
      subcategory: '',
      subcategoryId: '',
      confidence: 0,
      reason: 'AI categorization could not complete right now. Please select a category manually.',
      suggestedTags: [],
      needsReview: true,
      usedAi: false,
    };
  }
}

