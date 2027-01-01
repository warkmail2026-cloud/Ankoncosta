import crypto from 'node:crypto';
import type express from 'express';
import {
  createCourierConsignment,
  getMarketplaceCourierProviderStatuses,
  type CourierProviderId,
} from './serverCouriers.ts';
import {
  dispatchRealPayoutTransfer,
} from './serverMarketplaceCodEngine.ts';
import {
  getRecipientOtpView,
  issueMarketplaceOtp,
  verifyMarketplaceOtp,
  type MarketplaceOtpRecord,
} from './serverMarketplaceOtp.ts';
import { syncMarketplaceEntityToFirestoreRest } from './serverMarketplaceFirestore.ts';
import type {
  MarketplaceAuditLog,
  MarketplaceCategoryReturnPolicy,
  MarketplaceConfig,
  MarketplaceDeliveryPartner,
  MarketplaceFulfillmentGroup,
  MarketplaceLedgerEntry,
  MarketplaceOrder,
  MarketplacePayment,
  MarketplacePaymentMethod,
  MarketplaceProduct,
  MarketplaceRefundRecord,
  MarketplaceReturnInspectionReport,
  MarketplaceReturnItem,
  MarketplaceReturnRequest,
  MarketplaceReturnStatus,
  MarketplaceSeller,
  MarketplaceSellerPenalty,
} from './src/types/marketplace.ts';

export interface ReturnsRouteStore {
  config: MarketplaceConfig;
  sellers: Record<string, MarketplaceSeller>;
  products: Record<string, MarketplaceProduct>;
  orders: Record<string, MarketplaceOrder>;
  payments: Record<string, MarketplacePayment>;
  deliveryPartners: Record<string, MarketplaceDeliveryPartner>;
  returns: Record<string, MarketplaceReturnRequest>;
  refunds: Record<string, MarketplaceRefundRecord>;
  ledger: MarketplaceLedgerEntry[];
  auditLogs: MarketplaceAuditLog[];
  deliveryOtps?: Record<string, MarketplaceOtpRecord>;
  sellerPenalties?: Record<string, MarketplaceSellerPenalty>;
}

export interface ReturnsRouteDeps {
  loadStore: () => ReturnsRouteStore;
  saveStore: (store: any) => void;
  withMarketplaceLock: <T>(fn: () => Promise<T>) => Promise<T>;
  requireAuth: (
    req: express.Request,
    res: express.Response
  ) => Promise<{ uid: string; email: string; emailVerified: boolean; displayName: string; idToken: string } | null>;
  requireAdmin: (
    req: express.Request,
    res: express.Response
  ) => Promise<{ uid: string; email: string; emailVerified: boolean; displayName: string; idToken: string } | null>;
  findSellerByOwnerUid: (store: any, uid: string) => MarketplaceSeller | undefined;
  appendGroupLifecycleEvent: (grp: MarketplaceFulfillmentGroup, params: any) => void;
  recomputeParentOrderStatus: (order: MarketplaceOrder) => MarketplaceOrder['status'];
  restoreGroupStock: (store: any, grp: MarketplaceFulfillmentGroup) => void;
  syncOrderCommissionLifecycle: (
    store: any,
    order: MarketplaceOrder,
    group: MarketplaceFulfillmentGroup,
    actorUid: string,
    opts?: { refundAmountBdt?: number; forceRelease?: boolean }
  ) => any;
  revokeAffiliateConversionIfAny: (store: any, orderId: string, reason: string) => void;
  pushAudit: (store: any, entry: Omit<MarketplaceAuditLog, 'id' | 'createdAtMs'>) => void;
  pushLedger: (store: any, entry: Omit<MarketplaceLedgerEntry, 'id' | 'createdAtMs'>) => void;
  safeNotify: (params: {
    targetUid: string;
    eventType: string;
    title: string;
    message: string;
    priority?: 'normal' | 'high';
    dedupeKey: string;
  }) => void;
  getAdminEmails: () => string[];
  isAuthorizedAdmin: (uid: string, email: string, idToken: string) => Promise<boolean>;
}

const OPEN_RETURN_STATUSES: MarketplaceReturnStatus[] = [
  'return_requested',
  'under_review',
  'return_approved',
  'pickup_scheduled',
  'pickup_assigned',
  'picked_up_from_buyer',
  'return_in_transit',
  'arrived_at_return_hub',
  'out_for_return_delivery',
  'returned',
  'returned_to_seller',
  'inspection_in_progress',
  'approved_for_refund',
  'refund_pending',
  'refund_processing',
  'pickup_failed',
  'return_delivery_failed',
  'dispute_opened',
];

const SELLER_FAULT_REASONS = [
  'damaged or defective item',
  'wrong item delivered',
  'missing accessories or parts',
  'not as described',
  'counterfeit or fake product',
  'expired product',
];

function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function safeStr(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function genReturnId(): string {
  const yr = new Date().getUTCFullYear();
  return `RET-${yr}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function isSafeImageMediaUrl(url: string): boolean {
  const t = String(url || '').trim();
  if (!t) return false;
  if (t.startsWith('https://') || t.startsWith('http://')) return t.length <= 2048;
  if (t.startsWith('data:image/')) return t.length <= 900_000;
  return false;
}

function isSafeVideoMediaUrl(url: string): boolean {
  const t = String(url || '').trim();
  if (!t) return false;
  if (t.startsWith('https://') || t.startsWith('http://')) return t.length <= 2048;
  if (t.startsWith('data:video/')) return t.length <= 4_500_000;
  return false;
}

function maskPhoneForPrivacy(phone?: string): string {
  const clean = String(phone || '').trim();
  if (clean.length < 6) return clean ? '****' : '';
  return `${clean.slice(0, 4)}****${clean.slice(-3)}`;
}

export function resolveReturnEligibility(
  store: ReturnsRouteStore,
  order: MarketplaceOrder,
  grp: MarketplaceFulfillmentGroup
): {
  eligible: boolean;
  reason?: string;
  windowDays: number;
  deadlineAtMs: number;
  requiresVideoEvidence: boolean;
  estimatedPickupFeeBdt: number;
  hasOpenReturn: boolean;
  openReturnId?: string;
} {
  const cfg = store.config;
  if (cfg.returnsEnabled === false) {
    return {
      eligible: false,
      reason: 'Returns are currently disabled by Marketplace Administration.',
      windowDays: 0,
      deadlineAtMs: 0,
      requiresVideoEvidence: false,
      estimatedPickupFeeBdt: 0,
      hasOpenReturn: false,
    };
  }

  const openRet = Object.values(store.returns || {}).find(
    (r) => r.groupId === grp.groupId && OPEN_RETURN_STATUSES.includes(r.status)
  );
  if (openRet) {
    return {
      eligible: false,
      reason: `An active return request (${openRet.returnId}) already exists for this package.`,
      windowDays: Math.max(1, Number(cfg.returnWindowDays || 7)),
      deadlineAtMs: openRet.deadlineAtMs || 0,
      requiresVideoEvidence: false,
      estimatedPickupFeeBdt: 0,
      hasOpenReturn: true,
      openReturnId: openRet.returnId,
    };
  }

  if (!['delivered', 'payment_collected', 'settlement_completed'].includes(grp.status)) {
    return {
      eligible: false,
      reason: 'Only delivered packages are eligible for return requests.',
      windowDays: Math.max(1, Number(cfg.returnWindowDays || 7)),
      deadlineAtMs: 0,
      requiresVideoEvidence: false,
      estimatedPickupFeeBdt: 0,
      hasOpenReturn: false,
    };
  }

  // Evaluate category & product-level policies (strictest window wins; any non-returnable product blocks)
  let minWindowDays = Math.max(1, Number(cfg.returnWindowDays || 7));
  let requiresVideoEvidence = false;
  let categoryPickupFee = Number(cfg.returnPickupFeeBdt ?? 0);

  for (const item of grp.items) {
    const prodOverride = cfg.productReturnOverrides?.[item.productId];
    if (prodOverride && prodOverride.returnable === false) {
      return {
        eligible: false,
        reason: `"${item.name}" is marked non-returnable by policy.`,
        windowDays: 0,
        deadlineAtMs: 0,
        requiresVideoEvidence: false,
        estimatedPickupFeeBdt: 0,
        hasOpenReturn: false,
      };
    }
    const prod = store.products[item.productId];
    const catPolicy: MarketplaceCategoryReturnPolicy | undefined = prod?.categoryId
      ? cfg.categoryReturnPolicies?.[prod.categoryId]
      : undefined;
    if (catPolicy && catPolicy.returnable === false) {
      return {
        eligible: false,
        reason: `Category "${prod?.categoryId}" is non-returnable under Marketplace return policy.`,
        windowDays: 0,
        deadlineAtMs: 0,
        requiresVideoEvidence: false,
        estimatedPickupFeeBdt: 0,
        hasOpenReturn: false,
      };
    }
    const itemDays = prodOverride?.windowDays ?? catPolicy?.windowDays ?? prod?.returnPolicyDays;
    if (typeof itemDays === 'number' && itemDays >= 0) {
      if (itemDays === 0) {
        return {
          eligible: false,
          reason: `"${item.name}" has a 0-day (no return) policy.`,
          windowDays: 0,
          deadlineAtMs: 0,
          requiresVideoEvidence: false,
          estimatedPickupFeeBdt: 0,
          hasOpenReturn: false,
        };
      }
      minWindowDays = Math.min(minWindowDays, itemDays);
    }
    if (catPolicy?.requiresVideoEvidence) requiresVideoEvidence = true;
    if (typeof catPolicy?.pickupFeeBdt === 'number' && catPolicy.pickupFeeBdt >= 0) {
      categoryPickupFee = Math.max(categoryPickupFee, catPolicy.pickupFeeBdt);
    }
  }

  const baseMs = grp.deliveredAtMs || order.updatedAtMs || order.createdAtMs;
  const deadlineAtMs = baseMs + minWindowDays * 86400_000;
  if (Date.now() > deadlineAtMs) {
    return {
      eligible: false,
      reason: `Return window (${minWindowDays} days) expired on ${new Date(deadlineAtMs).toLocaleDateString()}.`,
      windowDays: minWindowDays,
      deadlineAtMs,
      requiresVideoEvidence,
      estimatedPickupFeeBdt: cfg.deductReturnPickupFee ? roundMoney(categoryPickupFee) : 0,
      hasOpenReturn: false,
    };
  }

  return {
    eligible: true,
    windowDays: minWindowDays,
    deadlineAtMs,
    requiresVideoEvidence,
    estimatedPickupFeeBdt: cfg.deductReturnPickupFee ? roundMoney(categoryPickupFee) : 0,
    hasOpenReturn: false,
  };
}

export function computeServerSideRefundBreakdown(params: {
  store: ReturnsRouteStore;
  order: MarketplaceOrder;
  grp: MarketplaceFulfillmentGroup;
  requestedItems: Array<{ productId: string; returnQuantity: number }>;
  reason: string;
  enforceCodCollected: boolean;
}): {
  items: MarketplaceReturnItem[];
  itemsSubtotalBdt: number;
  couponDiscountDeductedBdt: number;
  taxRefundBdt: number;
  deliveryFeeRefundBdt: number;
  returnPickupFeeDeductedBdt: number;
  commissionAdjustedBdt: number;
  totalRefundBdt: number;
  isPartial: boolean;
} {
  const { store, order, grp, requestedItems, reason, enforceCodCollected } = params;
  if (enforceCodCollected && order.paymentMethod === 'cod' && !grp.codCollected) {
    throw new Error('COD refund blocked: cash payment was never collected from the buyer.');
  }

  const totalOrderedQty = grp.items.reduce((s, i) => s + i.quantity, 0);
  const selectedItems: MarketplaceReturnItem[] = [];
  let rawItemsSub = 0;
  let returnedQty = 0;

  const sourceList =
    requestedItems.length > 0
      ? requestedItems
      : grp.items.map((gi) => ({ productId: gi.productId, returnQuantity: gi.quantity }));

  for (const row of sourceList) {
    const match = grp.items.find((gi) => gi.productId === row.productId);
    if (!match) continue;
    const qty = Math.max(0, Math.min(match.quantity, Math.floor(Number(row.returnQuantity || 0))));
    if (qty <= 0) continue;
    const lineTotal = typeof match.lineSubtotalBdt === 'number' && Number.isFinite(match.lineSubtotalBdt)
      ? match.lineSubtotalBdt
      : Number(match.unitPriceBdt || 0) * Math.max(1, match.quantity);
    const unitNet = match.quantity > 0 ? lineTotal / match.quantity : match.unitPriceBdt;
    const lineRefund = roundMoney(unitNet * qty);
    rawItemsSub = roundMoney(rawItemsSub + lineRefund);
    returnedQty += qty;
    selectedItems.push({
      productId: match.productId,
      name: match.name,
      sku: match.sku,
      image: match.image,
      orderedQuantity: match.quantity,
      returnQuantity: qty,
      unitPriceBdt: match.unitPriceBdt,
      lineRefundBdt: lineRefund,
      selectedVariants: match.selectedVariants,
    });
  }

  if (selectedItems.length === 0 || returnedQty <= 0) {
    throw new Error('Select at least one item and valid quantity to return.');
  }

  const isPartial = returnedQty < totalOrderedQty;
  const orderSub = Math.max(1, Number(order.itemsSubtotalBdt || grp.subtotalBdt || 1));
  const shareRatio = Math.min(1, rawItemsSub / orderSub);
  const couponBase = Number(order.couponDiscountBdt || 0) + Number(order.platformDiscountBdt || 0);
  const couponDeducted = roundMoney(couponBase * shareRatio);
  const netAfterCoupon = Math.max(0, roundMoney(rawItemsSub - couponDeducted));

  // Tax refund rule
  const taxRate = Math.max(0, Number(store.config.taxRatePercent || 0));
  const taxRefundBdt =
    store.config.refundTaxEnabled !== false && taxRate > 0
      ? roundMoney((netAfterCoupon * taxRate) / 100)
      : 0;

  // Delivery fee refund rule
  const isSellerFault = SELLER_FAULT_REASONS.includes(reason.trim().toLowerCase());
  const delRule = store.config.refundDeliveryFeeRule || 'full_return_only';
  let deliveryFeeRefundBdt = 0;
  if (delRule === 'always') deliveryFeeRefundBdt = roundMoney(grp.deliveryFeeBdt || 0);
  else if (delRule === 'full_return_only' && !isPartial) deliveryFeeRefundBdt = roundMoney(grp.deliveryFeeBdt || 0);
  else if (delRule === 'seller_fault_only' && isSellerFault) deliveryFeeRefundBdt = roundMoney(grp.deliveryFeeBdt || 0);

  // Return pickup fee deduction rule
  let pickupFee = Number(store.config.returnPickupFeeBdt || 0);
  for (const it of selectedItems) {
    const prod = store.products[it.productId];
    const cp = prod?.categoryId ? store.config.categoryReturnPolicies?.[prod.categoryId] : undefined;
    if (typeof cp?.pickupFeeBdt === 'number') pickupFee = Math.max(pickupFee, cp.pickupFeeBdt);
  }
  const returnPickupFeeDeductedBdt =
    store.config.deductReturnPickupFee && !isSellerFault ? roundMoney(Math.max(0, pickupFee)) : 0;

  // Commission adjustment preview
  const commRule = store.config.refundCommissionRule || 'reverse_full';
  const grpRatio = grp.subtotalBdt > 0 ? Math.min(1, rawItemsSub / grp.subtotalBdt) : 1;
  const commissionAdjustedBdt =
    commRule === 'retain_commission'
      ? 0
      : commRule === 'proportional'
        ? roundMoney(grp.commissionTotalBdt * grpRatio)
        : roundMoney(grp.commissionTotalBdt);

  const totalRefundBdt = Math.max(
    0,
    roundMoney(netAfterCoupon + taxRefundBdt + deliveryFeeRefundBdt - returnPickupFeeDeductedBdt)
  );

  return {
    items: selectedItems,
    itemsSubtotalBdt: rawItemsSub,
    couponDiscountDeductedBdt: couponDeducted,
    taxRefundBdt,
    deliveryFeeRefundBdt,
    returnPickupFeeDeductedBdt,
    commissionAdjustedBdt,
    totalRefundBdt,
    isPartial,
  };
}

function appendReturnHistory(
  ret: MarketplaceReturnRequest,
  action: string,
  statusAfter: MarketplaceReturnStatus,
  note: string,
  actorUid: string,
  actorRole: 'buyer' | 'seller' | 'admin' | 'delivery' | 'system'
) {
  ret.status = statusAfter;
  ret.updatedAtMs = Date.now();
  ret.history.push({
    action,
    statusAfter,
    note,
    actorUid,
    actorRole,
    atMs: ret.updatedAtMs,
  });
}

function syncReturnFirestore(ret: MarketplaceReturnRequest) {
  void syncMarketplaceEntityToFirestoreRest(
    'marketplace_returns',
    ret.returnId,
    ret as unknown as Record<string, unknown>
  );
}

function syncRefundFirestore(ref: MarketplaceRefundRecord) {
  void syncMarketplaceEntityToFirestoreRest(
    'marketplace_refunds',
    ref.refundId,
    ref as unknown as Record<string, unknown>
  );
}

function notifyAdminsIfConfigured(
  deps: ReturnsRouteDeps,
  store: ReturnsRouteStore,
  title: string,
  message: string,
  dedupeKey: string
) {
  // Notify primary admin uids seen in recent audit logs if available; otherwise log audit notice
  const seenAdminUids = new Set<string>();
  for (const l of store.auditLogs || []) {
    if (l.actorRole === 'admin' && l.actorUid && !l.actorUid.includes(':')) {
      seenAdminUids.add(l.actorUid);
    }
    if (seenAdminUids.size >= 3) break;
  }
  for (const uid of seenAdminUids) {
    deps.safeNotify({
      targetUid: uid,
      eventType: 'marketplace_return_admin_alert',
      title,
      message,
      priority: 'high',
      dedupeKey: `${dedupeKey}_${uid}`,
    });
  }
}

export function registerMarketplaceReturnRoutes(
  app: express.Application,
  deps: ReturnsRouteDeps
): void {
  // ─── 1. BUYER RETURN ELIGIBILITY, LIST & SUBMIT ───────────────────────────
  app.get('/api/marketplace/orders/:orderId/groups/:groupId/return-eligibility', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const store = deps.loadStore();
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
    const eligibility = resolveReturnEligibility(store, order, grp);
    res.json({
      ok: true,
      orderId: order.orderId,
      groupId: grp.groupId,
      paymentMethod: order.paymentMethod,
      codCollected: Boolean(grp.codCollected),
      groupSubtotalBdt: roundMoney(Number(grp.subtotalBdt || 0)),
      items: (grp.items || []).map((it: any) => ({
        productId: it.productId,
        name: it.name,
        variantLabel: it.variantLabel || (it.selectedVariants ? Object.values(it.selectedVariants).join(' / ') : undefined),
        imageUrl: it.image || it.imageUrl || '',
        orderedQty: Number(it.quantity || it.orderedQty || 1),
        unitPriceBdt: roundMoney(Number(it.unitPriceBdt || 0)),
      })),
      ...eligibility,
      refundRules: {
        refundDeliveryFeeRule: store.config.refundDeliveryFeeRule || 'full_return_only',
        refundTaxEnabled: store.config.refundTaxEnabled !== false,
        deductReturnPickupFee: Boolean(store.config.deductReturnPickupFee),
        returnPickupFeeBdt: roundMoney(Number(store.config.returnPickupFeeBdt || 0)),
      },
    });
  });

  app.get('/api/marketplace/returns/my', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const store = deps.loadStore();
    const returns = Object.values(store.returns || {})
      .filter((r) => r.buyerUid === auth.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((r) => ({
        ...r,
        handoverOtp: getRecipientOtpView({
          store,
          targetType: 'return_handover',
          targetId: r.returnId,
          callerUid: auth.uid,
        }),
      }));
    const refunds = Object.values(store.refunds || {})
      .filter((rf) => rf.buyerUid === auth.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ ok: true, returns, refunds });
  });

  app.post('/api/marketplace/orders/:orderId/groups/:groupId/return', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const reason = safeStr(req.body?.reason, 120);
    const description = safeStr(req.body?.description, 1500);
    const idempotencyKey = safeStr(req.body?.idempotencyKey, 120);
    const preferredRefundMethod = safeStr(req.body?.preferredRefundMethod, 32) as MarketplacePaymentMethod;
    const preferredRefundAccount = safeStr(req.body?.preferredRefundAccount, 120);
    const rawImages = Array.isArray(req.body?.evidenceImages) ? req.body.evidenceImages : [];
    const evidenceImages = rawImages
      .filter((u: unknown): u is string => typeof u === 'string' && isSafeImageMediaUrl(u))
      .slice(0, 6);
    const rawVideo = safeStr(req.body?.evidenceVideoUrl, 4_500_000);
    const evidenceVideoUrl = rawVideo && isSafeVideoMediaUrl(rawVideo) ? rawVideo : undefined;
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!reason) {
      res.status(400).json({ ok: false, error: 'Please select a return reason.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      if (idempotencyKey) {
        const dupByKey = Object.values(store.returns || {}).find(
          (r) => r.buyerUid === auth.uid && r.idempotencyKey === idempotencyKey
        );
        if (dupByKey) {
          res.json({ ok: true, duplicate: true, deduplicated: true, returnRequest: dupByKey });
          return;
        }
      }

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

      const eligibility = resolveReturnEligibility(store, order, grp);
      if (!eligibility.eligible) {
        res.status(eligibility.hasOpenReturn ? 409 : 400).json({
          ok: false,
          error: eligibility.reason || 'This package is not eligible for return.',
          openReturnId: eligibility.openReturnId,
        });
        return;
      }

      if (eligibility.requiresVideoEvidence && !evidenceVideoUrl && evidenceImages.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Category policy requires unboxing video (or photo) evidence for this return.',
        });
        return;
      }

      let breakdown: ReturnType<typeof computeServerSideRefundBreakdown>;
      try {
        breakdown = computeServerSideRefundBreakdown({
          store,
          order,
          grp,
          requestedItems: rawItems.map((row: any) => ({
            productId: safeStr(row?.productId, 80),
            returnQuantity: Number(row?.returnQuantity ?? row?.quantity ?? 0),
          })),
          reason,
          enforceCodCollected: false, // Allow buyer to request return even if disputing; COD cash refund blocked later at refund creation/payout
        });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid return items.' });
        return;
      }

      const now = Date.now();
      const returnId = genReturnId();
      const ret: MarketplaceReturnRequest = {
        returnId,
        orderId: order.orderId,
        groupId: grp.groupId,
        sellerId: grp.sellerId,
        sellerStoreName: grp.sellerStoreName,
        buyerUid: order.buyerUid,
        buyerName: order.buyerName,
        reason,
        description,
        evidenceImages,
        evidenceVideoUrl,
        items: breakdown.items,
        isPartial: breakdown.isPartial,
        requestedAmountBdt: breakdown.totalRefundBdt,
        refundBreakdown: {
          itemsSubtotalBdt: breakdown.itemsSubtotalBdt,
          couponDiscountDeductedBdt: breakdown.couponDiscountDeductedBdt,
          taxRefundBdt: breakdown.taxRefundBdt,
          deliveryFeeRefundBdt: breakdown.deliveryFeeRefundBdt,
          returnPickupFeeDeductedBdt: breakdown.returnPickupFeeDeductedBdt,
          commissionAdjustedBdt: breakdown.commissionAdjustedBdt,
          totalRefundBdt: breakdown.totalRefundBdt,
          isPartial: breakdown.isPartial,
        },
        includeDeliveryFeeRefund: breakdown.deliveryFeeRefundBdt > 0,
        preferredRefundMethod: preferredRefundMethod || order.paymentMethod,
        preferredRefundAccount: preferredRefundAccount || undefined,
        idempotencyKey: idempotencyKey || undefined,
        deadlineAtMs: eligibility.deadlineAtMs,
        status: 'return_requested',
        history: [
          {
            action: 'buyer_requested_return',
            statusAfter: 'return_requested',
            note: `${breakdown.isPartial ? 'Partial' : 'Full'} return requested: ${reason}${description ? ` — ${description}` : ''}`,
            actorUid: auth.uid,
            actorRole: 'buyer',
            atMs: now,
          },
        ],
        createdAtMs: now,
        updatedAtMs: now,
      };
      store.returns[returnId] = ret;
      deps.appendGroupLifecycleEvent(grp, {
        status: 'return_requested',
        note: `Return ${returnId} requested (${reason})`,
        actorRole: 'buyer',
        actorUid: auth.uid,
        source: 'system',
        atMs: now,
      });
      order.status = deps.recomputeParentOrderStatus(order);
      order.updatedAtMs = now;

      // Return fraud signal check: >=3 returns in 30 days
      const recentBuyerReturns = Object.values(store.returns || {}).filter(
        (r) => r.buyerUid === auth.uid && now - r.createdAtMs < 30 * 86400_000
      ).length;
      if (recentBuyerReturns >= 3) {
        notifyAdminsIfConfigured(
          deps,
          store,
          `Suspicious Return Activity · ${order.buyerName}`,
          `Buyer submitted ${recentBuyerReturns} return requests in the last 30 days (latest: ${returnId}).`,
          `mkt_ret_fraud_${auth.uid}_${recentBuyerReturns}`
        );
      }

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'buyer',
        action: 'return_requested',
        targetType: 'return',
        targetId: returnId,
        details: `${breakdown.isPartial ? 'Partial' : 'Full'} return ${returnId} on ${order.orderId} / ${grp.groupId} (est. ৳${breakdown.totalRefundBdt}).`,
      });
      deps.saveStore(store);
      syncReturnFirestore(ret);

      deps.safeNotify({
        targetUid: order.buyerUid,
        eventType: 'marketplace_return_submitted',
        title: `Return Submitted · ${returnId}`,
        message: `Your ${breakdown.isPartial ? 'partial' : 'full'} return request for ${order.orderId} is awaiting seller review.`,
        priority: 'normal',
        dedupeKey: `mkt_ret_buy_${returnId}`,
      });
      deps.safeNotify({
        targetUid: grp.sellerOwnerUid,
        eventType: 'marketplace_return_requested',
        title: `New Return Request · ${returnId}`,
        message: `${order.buyerName} requested a ${breakdown.isPartial ? 'partial' : 'full'} return: ${reason}`,
        priority: 'high',
        dedupeKey: `mkt_ret_sel_${returnId}`,
      });
      res.status(201).json({ ok: true, returnRequest: ret });
    });
  });

  app.post('/api/marketplace/returns/:returnId/dispute', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const reason = safeStr(req.body?.reason, 800);
    if (!reason || reason.length < 5) {
      res.status(400).json({ ok: false, error: 'Please explain why you are opening a dispute (min 5 chars).' });
      return;
    }
    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const ret = store.returns[req.params.returnId];
      if (!ret) {
        res.status(404).json({ ok: false, error: 'Return request not found.' });
        return;
      }
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      const isBuyer = ret.buyerUid === auth.uid;
      const isSeller = Boolean(seller && seller.sellerId === ret.sellerId);
      if (!isBuyer && !isSeller) {
        res.status(403).json({ ok: false, error: 'Only the buyer or seller can escalate this return.' });
        return;
      }
      ret.disputeOpenedByUid = auth.uid;
      ret.disputeReason = reason;
      appendReturnHistory(ret, 'dispute_opened', 'dispute_opened', `Escalated to Admin: ${reason}`, auth.uid, isBuyer ? 'buyer' : 'seller');
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: isBuyer ? 'buyer' : 'seller',
        action: 'return_dispute_opened',
        targetType: 'return',
        targetId: ret.returnId,
        details: `Return dispute opened on ${ret.returnId}: ${reason}`,
      });
      deps.saveStore(store);
      syncReturnFirestore(ret);
      notifyAdminsIfConfigured(
        deps,
        store,
        `Return Dispute Opened · ${ret.returnId}`,
        `${isBuyer ? 'Buyer' : 'Seller'} escalated return ${ret.returnId}: ${reason}`,
        `mkt_ret_disp_${ret.returnId}`
      );
      res.json({ ok: true, returnRequest: ret });
    });
  });

  // ─── 2. SECURE RETURN OTP VIEW & RESEND ───────────────────────────────────
  app.get('/api/marketplace/returns/:returnId/otp', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const rawType = String(req.query.type || '');
    const type = rawType === 'receipt' || rawType === 'return_receipt' ? 'return_receipt' : 'return_handover';
    const store = deps.loadStore();
    const ret = store.returns[req.params.returnId];
    if (!ret) {
      res.status(404).json({ ok: false, error: 'Return request not found.' });
      return;
    }
    const seller = deps.findSellerByOwnerUid(store, auth.uid);
    const isAdmin = await deps.isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const isBuyer = ret.buyerUid === auth.uid;
    const isSeller = Boolean(seller && seller.sellerId === ret.sellerId);
    if (!isBuyer && !isSeller && !isAdmin) {
      res.status(403).json({ ok: false, error: 'Not authorized to view this OTP.' });
      return;
    }
    // Strictly decrypt plain OTP ONLY for recipient (Buyer for handover, Seller for receipt)
    const rawView = getRecipientOtpView({
      store,
      targetType: type,
      targetId: ret.returnId,
      callerUid: auth.uid,
    });
    const view = {
      ...rawView,
      active: Boolean(rawView.exists && !rawView.verifiedAtMs && (!rawView.expiresAtMs || Date.now() <= rawView.expiresAtMs)),
      verified: Boolean(rawView.verifiedAtMs),
      locked: Boolean(rawView.lockedUntilMs && rawView.lockedUntilMs > Date.now()),
    };
    res.json({ ok: true, type, ...view, otp: view });
  });

  app.post('/api/marketplace/returns/:returnId/otp/resend', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const rawType = String(req.body?.type || '');
    const type = rawType === 'receipt' || rawType === 'return_receipt' ? 'return_receipt' : 'return_handover';
    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const ret = store.returns[req.params.returnId];
      if (!ret) {
        res.status(404).json({ ok: false, error: 'Return request not found.' });
        return;
      }
      const order = store.orders[ret.orderId];
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      const isBuyer = ret.buyerUid === auth.uid;
      const isSeller = Boolean(seller && seller.sellerId === ret.sellerId);
      if (type === 'return_handover' && !isBuyer) {
        res.status(403).json({ ok: false, error: 'Only the buyer can resend the handover OTP.' });
        return;
      }
      if (type === 'return_receipt' && !isSeller) {
        res.status(403).json({ ok: false, error: 'Only the seller can resend the receipt OTP.' });
        return;
      }
      const recipientPhone =
        type === 'return_handover'
          ? order?.shippingAddress?.phone || ''
          : store.sellers[ret.sellerId]?.phone || '';
      const issued = await issueMarketplaceOtp({
        store,
        targetType: type,
        targetId: ret.returnId,
        orderId: ret.orderId,
        groupId: ret.groupId,
        returnId: ret.returnId,
        recipientUid: auth.uid,
        recipientPhone,
        purpose: type === 'return_handover' ? 'Return Parcel Handover' : 'Seller Return Receipt',
      });
      if (!issued.ok) {
        res.status(429).json({ ok: false, error: issued.error, cooldownSecondsRemaining: issued.cooldownSecondsRemaining });
        return;
      }
      deps.saveStore(store);
      const rawView = getRecipientOtpView({
        store,
        targetType: type,
        targetId: ret.returnId,
        callerUid: auth.uid,
      });
      const view = {
        ...rawView,
        active: Boolean(rawView.exists && !rawView.verifiedAtMs && (!rawView.expiresAtMs || Date.now() <= rawView.expiresAtMs)),
        verified: Boolean(rawView.verifiedAtMs),
        locked: Boolean(rawView.lockedUntilMs && rawView.lockedUntilMs > Date.now()),
      };
      res.json({
        ok: true,
        channel: issued.record?.channel,
        maskedCode: issued.record?.maskedCode,
        expiresAtMs: issued.record?.expiresAtMs,
        resendAvailableAtMs: issued.record?.resendAvailableAtMs,
        otp: view,
      });
    });
  });

  // ─── 3. SELLER RETURN DASHBOARD, APPROVAL, PICKUP & INSPECTION ────────────
  app.get('/api/marketplace/seller/returns', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const store = deps.loadStore();
    const seller = deps.findSellerByOwnerUid(store, auth.uid);
    if (!seller) {
      res.status(403).json({ ok: false, error: 'Seller account required.' });
      return;
    }
    const returns = Object.values(store.returns || {})
      .filter((r) => r.sellerId === seller.sellerId)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .map((r) => {
        const order = store.orders[r.orderId];
        const grp = order?.fulfillmentGroups.find((g) => g.groupId === r.groupId);
        return {
          ...r,
          orderPaymentMethod: order?.paymentMethod || 'cod',
          codCollected: Boolean(grp?.codCollected),
          buyerPhoneMasked: maskPhoneForPrivacy(order?.shippingAddress?.phone),
          buyerCityArea: order ? `${order.shippingAddress.area || ''}, ${order.shippingAddress.city || ''}` : '',
          receiptOtp: getRecipientOtpView({
            store,
            targetType: 'return_receipt',
            targetId: r.returnId,
            callerUid: auth.uid,
          }),
        };
      });
    const deliveryPartners = Object.values(store.deliveryPartners || {})
      .filter((dp) => dp.status === 'approved')
      .map((dp) => ({ partnerId: dp.partnerId, name: dp.name, phone: dp.phone, district: dp.district, vehicleType: dp.vehicleType }));
    res.json({
      ok: true,
      returns,
      deliveryPartners,
      allowSellerSelfPickup: store.config.allowSellerSelfPickup !== false,
      courierProviders: getMarketplaceCourierProviderStatuses(),
      counts: {
        requested: returns.filter((r) => ['return_requested', 'under_review'].includes(r.status)).length,
        inTransit: returns.filter((r) => ['return_approved', 'pickup_scheduled', 'pickup_assigned', 'picked_up_from_buyer', 'return_in_transit', 'arrived_at_return_hub', 'out_for_return_delivery', 'pickup_failed', 'return_delivery_failed'].includes(r.status)).length,
        inspectionNeeded: returns.filter((r) => ['returned', 'returned_to_seller', 'inspection_in_progress'].includes(r.status)).length,
        refunded: returns.filter((r) => ['refunded', 'return_closed'].includes(r.status)).length,
        disputed: returns.filter((r) => ['dispute_opened', 'lost_parcel', 'damaged_during_return'].includes(r.status)).length,
      },
    });
  });

  app.post('/api/marketplace/seller/returns/:returnId/decision', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const decision = safeStr(req.body?.decision, 24) as 'under_review' | 'approve' | 'reject';
    const reason = safeStr(req.body?.reason, 500);

    if (decision === 'reject' && reason.length < 5) {
      res.status(400).json({ ok: false, error: 'A mandatory reason (min 5 characters) is required to reject a return request.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      const ret = store.returns[req.params.returnId];
      if (!seller || !ret || ret.sellerId !== seller.sellerId) {
        res.status(404).json({ ok: false, error: 'Return request not found for your store.' });
        return;
      }
      const order = store.orders[ret.orderId];
      const grp = order?.fulfillmentGroups.find((g) => g.groupId === ret.groupId);

      if (decision === 'under_review') {
        appendReturnHistory(ret, 'seller_under_review', 'under_review', reason || 'Seller is reviewing buyer evidence.', auth.uid, 'seller');
      } else if (decision === 'approve') {
        ret.sellerNote = reason || 'Return approved by seller. Preparing reverse pickup.';
        appendReturnHistory(ret, 'seller_approved', 'return_approved', ret.sellerNote, auth.uid, 'seller');
        if (grp && order) {
          deps.appendGroupLifecycleEvent(grp, { status: 'return_approved', note: ret.sellerNote, actorRole: 'seller', actorUid: auth.uid, source: 'system' });
          order.status = deps.recomputeParentOrderStatus(order);
        }
      } else if (decision === 'reject') {
        ret.rejectionReason = reason;
        ret.sellerNote = reason;
        appendReturnHistory(ret, 'seller_rejected', 'return_rejected', `Rejected: ${reason}`, auth.uid, 'seller');
        if (grp && order) {
          deps.appendGroupLifecycleEvent(grp, { status: 'delivered', note: `Return rejected: ${reason}`, actorRole: 'seller', actorUid: auth.uid, source: 'system' });
          order.status = deps.recomputeParentOrderStatus(order);
        }
      } else {
        res.status(400).json({ ok: false, error: 'Invalid decision.' });
        return;
      }

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'seller',
        action: `seller_return_${decision}`,
        targetType: 'return',
        targetId: ret.returnId,
        details: `Seller ${decision} on ${ret.returnId}: ${reason || 'ok'}`,
      });
      deps.saveStore(store);
      syncReturnFirestore(ret);
      deps.safeNotify({
        targetUid: ret.buyerUid,
        eventType: `marketplace_return_${decision}`,
        title: `Return ${decision === 'approve' ? 'Approved' : decision === 'reject' ? 'Rejected' : 'Under Review'} · ${ret.returnId}`,
        message: reason || `Seller updated return ${ret.returnId} to ${ret.status.replace(/_/g, ' ')}.`,
        priority: 'high',
        dedupeKey: `mkt_ret_sdec_${ret.returnId}_${ret.status}`,
      });
      res.json({ ok: true, returnRequest: ret });
    });
  });

  app.post('/api/marketplace/seller/returns/:returnId/pickup', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const method = req.body?.method === 'seller_self' ? 'seller_self' : 'courier_partner';
    const providerRaw = safeStr(req.body?.courierProvider, 24) as CourierProviderId | 'manual';
    const courierProvider: CourierProviderId | 'manual' = ['pathao', 'steadfast', 'redx', 'manual'].includes(providerRaw)
      ? providerRaw
      : 'manual';
    const partnerId = safeStr(req.body?.partnerId, 80);
    const riderName = safeStr(req.body?.riderName, 80);
    const riderPhone = safeStr(req.body?.riderPhone, 24);
    const scheduledNote = safeStr(req.body?.note, 300);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      const ret = store.returns[req.params.returnId];
      if (!seller || !ret || ret.sellerId !== seller.sellerId) {
        res.status(404).json({ ok: false, error: 'Return request not found.' });
        return;
      }
      if (!['return_approved', 'pickup_failed', 'pickup_scheduled'].includes(ret.status)) {
        res.status(400).json({ ok: false, error: 'Approve the return first (or reschedule after a failed pickup).' });
        return;
      }
      if (method === 'seller_self' && store.config.allowSellerSelfPickup === false) {
        res.status(403).json({ ok: false, error: 'Seller self-pickup is currently disabled by Admin.' });
        return;
      }
      if (method === 'seller_self' && (!riderName || !riderPhone)) {
        res.status(400).json({ ok: false, error: 'Pickup person name and phone number are required for seller self-pickup.' });
        return;
      }

      const order = store.orders[ret.orderId];
      const grp = order?.fulfillmentGroups.find((g) => g.groupId === ret.groupId);
      const booking = await createCourierConsignment({
        provider: method === 'seller_self' ? 'manual' : courierProvider,
        orderId: ret.orderId,
        groupId: ret.returnId,
        isReturn: true,
        recipientName: order?.shippingAddress?.recipientName || ret.buyerName,
        recipientPhone: order?.shippingAddress?.phone || '',
        recipientAddress: `${order?.shippingAddress?.streetAddress || ''}, ${order?.shippingAddress?.area || ''}, ${order?.shippingAddress?.city || ''}`,
        city: order?.shippingAddress?.city,
        area: order?.shippingAddress?.area,
        codAmountBdt: 0,
        itemDescription: `Reverse return pickup ${ret.returnId} (${ret.reason})`,
      });
      if (!booking.ok) {
        res.status(502).json({ ok: false, error: booking.message });
        return;
      }

      const approvedPartner = partnerId ? store.deliveryPartners[partnerId] : undefined;
      ret.reverseDeliveryMethod = method;
      ret.returnCourierProvider = method === 'seller_self' ? 'manual' : (courierProvider as 'manual' | 'pathao' | 'redx' | 'steadfast' | undefined);
      ret.returnCourierName = approvedPartner ? approvedPartner.name : method === 'seller_self' ? `${seller.storeName} Self-Pickup` : booking.courierName;
      ret.returnCourierMode = booking.mode;
      ret.returnTrackingNumber = booking.trackingNumber;
      ret.returnConsignmentId = booking.consignmentId;
      ret.assignedReturnPartnerId = approvedPartner?.status === 'approved' ? approvedPartner.partnerId : null;
      ret.returnPickupRiderName = approvedPartner?.name || riderName || undefined;
      ret.returnPickupRiderPhone = approvedPartner?.phone || riderPhone || undefined;
      ret.pickupScheduledAtMs = Date.now();
      if (ret.status === 'pickup_failed') {
        ret.pickupRescheduleCount = (ret.pickupRescheduleCount || 0) + 1;
      }

      const nextStatus: MarketplaceReturnStatus =
        ret.assignedReturnPartnerId || (method === 'seller_self' && riderName) ? 'pickup_assigned' : 'pickup_scheduled';
      appendReturnHistory(
        ret,
        ret.status === 'pickup_failed' ? 'pickup_rescheduled' : 'pickup_scheduled',
        nextStatus,
        scheduledNote || `${ret.returnCourierName} · Track #${booking.trackingNumber} (${booking.mode})`,
        auth.uid,
        'seller'
      );

      // Issue Buyer Return Handover OTP & Seller Return Receipt OTP
      await issueMarketplaceOtp({
        store,
        targetType: 'return_handover',
        targetId: ret.returnId,
        orderId: ret.orderId,
        groupId: ret.groupId,
        returnId: ret.returnId,
        recipientUid: ret.buyerUid,
        recipientPhone: order?.shippingAddress?.phone || '',
        purpose: 'Return Parcel Handover',
        forceNew: true,
      });
      await issueMarketplaceOtp({
        store,
        targetType: 'return_receipt',
        targetId: ret.returnId,
        orderId: ret.orderId,
        groupId: ret.groupId,
        returnId: ret.returnId,
        recipientUid: auth.uid,
        recipientPhone: seller.phone || '',
        purpose: 'Seller Return Receipt',
        forceNew: true,
      });

      if (grp) {
        deps.appendGroupLifecycleEvent(grp, {
          status: 'return_in_transit',
          note: `Reverse pickup scheduled: ${ret.returnCourierName} (${booking.trackingNumber})`,
          actorRole: 'seller',
          actorUid: auth.uid,
          source: 'manual_scan',
        });
      }

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'seller',
        action: 'return_pickup_scheduled',
        targetType: 'return',
        targetId: ret.returnId,
        details: `Scheduled ${method} reverse pickup (${booking.trackingNumber}, mode=${booking.mode}).`,
      });
      deps.saveStore(store);
      syncReturnFirestore(ret);

      deps.safeNotify({
        targetUid: ret.buyerUid,
        eventType: 'marketplace_return_pickup',
        title: `Return Pickup Scheduled · ${ret.returnId}`,
        message: `${ret.returnCourierName} assigned. Tracking #${booking.trackingNumber}. Open My Returns to view your Handover OTP.`,
        priority: 'high',
        dedupeKey: `mkt_ret_pk_${ret.returnId}_${ret.pickupRescheduleCount || 0}`,
      });
      if (approvedPartner) {
        deps.safeNotify({
          targetUid: approvedPartner.uid,
          eventType: 'marketplace_return_assigned',
          title: `Reverse Pickup Assigned · ${ret.returnId}`,
          message: `Collect return parcel #${booking.trackingNumber} from buyer.`,
          priority: 'high',
          dedupeKey: `mkt_ret_dp_${ret.returnId}_${approvedPartner.partnerId}`,
        });
      }
      res.json({
        ok: true,
        returnRequest: ret,
        bookingMessage: booking.message,
        courierBooking: {
          mode: booking.mode,
          trackingCode: booking.trackingNumber,
          note: booking.message,
        },
        handoverOtpIssued: true,
        receiptOtpIssued: true,
      });
    });
  });

  app.post('/api/marketplace/seller/returns/:returnId/pickup-status', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const status = safeStr(req.body?.status, 40) as MarketplaceReturnStatus;
    const note = safeStr(req.body?.note, 400);
    const otpCode = safeStr(req.body?.otpCode, 12);

    const allowed: MarketplaceReturnStatus[] = [
      'picked_up_from_buyer',
      'pickup_failed',
      'return_in_transit',
      'arrived_at_return_hub',
      'out_for_return_delivery',
      'return_delivery_failed',
      'lost_parcel',
      'damaged_during_return',
      'returned_to_seller',
      'inspection_in_progress',
    ];
    if (!allowed.includes(status)) {
      res.status(400).json({ ok: false, error: 'Unsupported return tracking status.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      const ret = store.returns[req.params.returnId];
      if (!seller || !ret || ret.sellerId !== seller.sellerId) {
        res.status(404).json({ ok: false, error: 'Return request not found.' });
        return;
      }

      if (status === 'picked_up_from_buyer' && !ret.handoverOtpVerified) {
        const otpCheck = verifyMarketplaceOtp({
          store,
          targetType: 'return_handover',
          targetId: ret.returnId,
          code: otpCode,
          actorUid: auth.uid,
        });
        if (!otpCheck.ok) {
          deps.saveStore(store);
          res.status(400).json({ ok: false, error: otpCheck.error || 'Valid buyer handover OTP required.' });
          return;
        }
        ret.handoverOtpVerified = true;
        ret.handoverOtpVerifiedAtMs = Date.now();
      }
      if (status === 'returned_to_seller' && !ret.receiptOtpVerified) {
        const otpCheck = verifyMarketplaceOtp({
          store,
          targetType: 'return_receipt',
          targetId: ret.returnId,
          code: otpCode,
          actorUid: auth.uid,
        });
        if (!otpCheck.ok) {
          deps.saveStore(store);
          res.status(400).json({ ok: false, error: otpCheck.error || 'Valid seller receipt OTP required.' });
          return;
        }
        ret.receiptOtpVerified = true;
        ret.receiptOtpVerifiedAtMs = Date.now();
      }
      if (status === 'pickup_failed') ret.pickupFailedReason = note || 'Buyer unavailable';

      appendReturnHistory(ret, `seller_status_${status}`, status, note || status.replace(/_/g, ' '), auth.uid, 'seller');
      const order = store.orders[ret.orderId];
      const grp = order?.fulfillmentGroups.find((g) => g.groupId === ret.groupId);
      if (grp && ['returned_to_seller', 'return_in_transit'].includes(status)) {
        deps.appendGroupLifecycleEvent(grp, {
          status: status === 'returned_to_seller' ? 'returned_to_seller' : 'return_in_transit',
          note: note || status.replace(/_/g, ' '),
          actorRole: 'seller',
          actorUid: auth.uid,
          source: 'manual_scan',
        });
      }

      if (status === 'lost_parcel' || status === 'damaged_during_return') {
        notifyAdminsIfConfigured(
          deps,
          store,
          `Return Exception (${status.replace(/_/g, ' ')}) · ${ret.returnId}`,
          `Seller reported ${status.replace(/_/g, ' ')}: ${note}`,
          `mkt_ret_exc_${ret.returnId}_${status}`
        );
      }

      deps.saveStore(store);
      syncReturnFirestore(ret);
      deps.safeNotify({
        targetUid: ret.buyerUid,
        eventType: 'marketplace_return_status',
        title: `Return Update · ${status.replace(/_/g, ' ')}`,
        message: note || `Return ${ret.returnId} is now ${status.replace(/_/g, ' ')}.`,
        priority: ['picked_up_from_buyer', 'returned_to_seller', 'lost_parcel', 'damaged_during_return'].includes(status) ? 'high' : 'normal',
        dedupeKey: `mkt_ret_st_${ret.returnId}_${status}`,
      });
      res.json({ ok: true, returnRequest: ret });
    });
  });

  app.post('/api/marketplace/seller/returns/:returnId/inspect', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const parcelCondition = safeStr(req.body?.parcelCondition, 32) as MarketplaceReturnInspectionReport['parcelCondition'];
    const productCondition = safeStr(req.body?.productCondition, 40) as MarketplaceReturnInspectionReport['productCondition'];
    const missingAccessories = Boolean(req.body?.missingAccessories);
    const missingAccessoriesNote = safeStr(req.body?.missingAccessoriesNote, 300);
    const notes = safeStr(req.body?.notes, 1000);
    const decision = safeStr(req.body?.decision, 24) as MarketplaceReturnInspectionReport['decision'];
    const approvedItems = Array.isArray(req.body?.approvedItems) ? req.body.approvedItems : [];
    const inspectionPhotos = (Array.isArray(req.body?.inspectionPhotos) ? req.body.inspectionPhotos : [])
      .filter((u: unknown): u is string => typeof u === 'string' && isSafeImageMediaUrl(u))
      .slice(0, 6);

    if (!['intact', 'opened', 'damaged', 'missing_items'].includes(parcelCondition)) {
      res.status(400).json({ ok: false, error: 'Select received parcel condition.' });
      return;
    }
    if (!['unused_original', 'used_resellable', 'defective_verified', 'damaged_by_buyer', 'wrong_item_returned'].includes(productCondition)) {
      res.status(400).json({ ok: false, error: 'Select product condition.' });
      return;
    }
    if (!['approve_refund', 'partial_refund', 'reject_escalate'].includes(decision)) {
      res.status(400).json({ ok: false, error: 'Invalid inspection decision.' });
      return;
    }
    if (!notes || notes.length < 5) {
      res.status(400).json({ ok: false, error: 'Detailed inspection notes (min 5 chars) are required.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      const ret = store.returns[req.params.returnId];
      if (!seller || !ret || ret.sellerId !== seller.sellerId) {
        res.status(404).json({ ok: false, error: 'Return request not found.' });
        return;
      }
      if (!['returned', 'returned_to_seller', 'inspection_in_progress'].includes(ret.status)) {
        res.status(400).json({ ok: false, error: 'Confirm parcel receipt at seller warehouse before submitting inspection.' });
        return;
      }

      const order = store.orders[ret.orderId];
      const grp = order?.fulfillmentGroups.find((g) => g.groupId === ret.groupId);
      if (!order || !grp) {
        res.status(404).json({ ok: false, error: 'Linked order not found.' });
        return;
      }

      const now = Date.now();
      let refundCreated: MarketplaceRefundRecord | null = null;
      let approvedAmt: number | undefined;

      if (decision === 'reject_escalate') {
        ret.inspectionReport = {
          inspectedByUid: auth.uid,
          inspectedAtMs: now,
          parcelCondition,
          productCondition,
          missingAccessories,
          missingAccessoriesNote: missingAccessoriesNote || undefined,
          inspectionPhotos,
          notes,
          decision,
        };
        appendReturnHistory(ret, 'inspection_rejected_dispute', 'dispute_opened', `Inspection failed/disputed: ${notes}`, auth.uid, 'seller');
        notifyAdminsIfConfigured(
          deps,
          store,
          `Disputed Inspection · ${ret.returnId}`,
          `Seller rejected inspection (${productCondition}): ${notes}`,
          `mkt_ret_insp_disp_${ret.returnId}`
        );
      } else {
        // Strict server-side refund calculation + COD collection guard!
        let breakdown: ReturnType<typeof computeServerSideRefundBreakdown>;
        try {
          breakdown = computeServerSideRefundBreakdown({
            store,
            order,
            grp,
            requestedItems:
              decision === 'partial_refund' && approvedItems.length > 0
                ? approvedItems.map((row: any) => ({
                    productId: safeStr(row?.productId, 80),
                    returnQuantity: Number(row?.returnQuantity ?? row?.quantity ?? 0),
                  }))
                : (ret.items || []).map((it) => ({
                    productId: it.productId,
                    returnQuantity: it.returnQuantity,
                  })),
            reason: ret.reason,
            enforceCodCollected: true,
          });
        } catch (err) {
          res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to compute refund.' });
          return;
        }

        approvedAmt = breakdown.totalRefundBdt;
        ret.approvedRefundAmountBdt = approvedAmt;
        ret.refundBreakdown = {
          itemsSubtotalBdt: breakdown.itemsSubtotalBdt,
          couponDiscountDeductedBdt: breakdown.couponDiscountDeductedBdt,
          taxRefundBdt: breakdown.taxRefundBdt,
          deliveryFeeRefundBdt: breakdown.deliveryFeeRefundBdt,
          returnPickupFeeDeductedBdt: breakdown.returnPickupFeeDeductedBdt,
          commissionAdjustedBdt: breakdown.commissionAdjustedBdt,
          totalRefundBdt: breakdown.totalRefundBdt,
          isPartial: breakdown.isPartial,
        };
        ret.inspectionReport = {
          inspectedByUid: auth.uid,
          inspectedAtMs: now,
          parcelCondition,
          productCondition,
          missingAccessories,
          missingAccessoriesNote: missingAccessoriesNote || undefined,
          inspectionPhotos,
          notes,
          decision,
          approvedRefundAmountBdt: approvedAmt,
        };

        // Prevent duplicate refund records for the same return/group
        const dupRef = Object.values(store.refunds || {}).find(
          (rf) => rf.returnId === ret.returnId && ['pending', 'approved', 'processing', 'completed', 'refunded'].includes(rf.status)
        );
        if (!dupRef) {
          const refundId = genId('mref');
          refundCreated = {
            refundId,
            orderId: order.orderId,
            groupId: grp.groupId,
            paymentId: order.paymentId,
            returnId: ret.returnId,
            buyerUid: order.buyerUid,
            buyerName: order.buyerName,
            sellerId: grp.sellerId,
            paymentMethod: order.paymentMethod,
            amountBdt: approvedAmt,
            itemsRefundBdt: breakdown.itemsSubtotalBdt,
            deliveryFeeRefundBdt: breakdown.deliveryFeeRefundBdt,
            taxRefundBdt: breakdown.taxRefundBdt,
            returnPickupFeeDeductedBdt: breakdown.returnPickupFeeDeductedBdt,
            couponDiscountDeductedBdt: breakdown.couponDiscountDeductedBdt,
            commissionAdjustedBdt: breakdown.commissionAdjustedBdt,
            refundDestinationMethod: ret.preferredRefundMethod || order.paymentMethod,
            refundDestinationAccount: ret.preferredRefundAccount || undefined,
            codCollectedVerified: order.paymentMethod === 'cod' ? Boolean(grp.codCollected) : true,
            status: 'approved',
            reason: `Inspection approved (${productCondition}): ${notes}`,
            source: 'return',
            createdAtMs: now,
            updatedAtMs: now,
          };
          store.refunds[refundId] = refundCreated;
          ret.refundId = refundId;
          syncRefundFirestore(refundCreated);
        }

        // Restock only resellable items
        if (['unused_original', 'used_resellable'].includes(productCondition)) {
          if (breakdown.isPartial) {
            for (const it of breakdown.items) {
              const p = store.products[it.productId];
              if (p) {
                p.stockQty += it.returnQuantity;
                p.soldCount = Math.max(0, p.soldCount - it.returnQuantity);
                if (p.status === 'out_of_stock' && p.stockQty > 0) p.status = 'active';
                p.updatedAtMs = now;
              }
            }
          } else {
            deps.restoreGroupStock(store, grp);
          }
        }

        appendReturnHistory(
          ret,
          'inspection_approved',
          'approved_for_refund',
          `Inspection passed (${productCondition}). Refund ৳${approvedAmt} queued for provider disbursement.`,
          auth.uid,
          'seller'
        );
        deps.appendGroupLifecycleEvent(grp, {
          status: 'refund_pending',
          note: `Seller inspection approved refund ৳${approvedAmt} (${ret.returnId}).`,
          actorRole: 'seller',
          actorUid: auth.uid,
          source: 'system',
        });
        order.status = deps.recomputeParentOrderStatus(order);
        notifyAdminsIfConfigured(
          deps,
          store,
          `Refund Action Required · ${ret.returnId}`,
          `Seller approved inspection refund of ৳${approvedAmt} for order ${order.orderId}.`,
          `mkt_ref_act_${ret.returnId}`
        );
      }

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'seller',
        action: `return_inspection_${decision}`,
        targetType: 'return',
        targetId: ret.returnId,
        details: `Parcel=${parcelCondition}, Product=${productCondition}, Decision=${decision}${approvedAmt !== undefined ? `, Refund=৳${approvedAmt}` : ''}.`,
      });
      deps.saveStore(store);
      syncReturnFirestore(ret);
      deps.safeNotify({
        targetUid: ret.buyerUid,
        eventType: 'marketplace_return_inspected',
        title: `Return Inspected · ${ret.returnId}`,
        message:
          decision === 'reject_escalate'
            ? 'Seller escalated inspection findings to Admin review.'
            : `Inspection approved! Refund of ৳${approvedAmt} is approved and queued for payout.`,
        priority: 'high',
        dedupeKey: `mkt_ret_insp_${ret.returnId}`,
      });
      res.json({ ok: true, returnRequest: ret, refund: refundCreated });
    });
  });

  // ─── 4. COURIER / DELIVERY PARTNER REVERSE PICKUPS ────────────────────────
  app.get('/api/marketplace/delivery/returns', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const store = deps.loadStore();
    const partner = Object.values(store.deliveryPartners || {}).find((d) => d.uid === auth.uid && d.status === 'approved');
    if (!partner) {
      res.json({ ok: true, returns: [] });
      return;
    }
    const returns = Object.values(store.returns || {})
      .filter((r) => r.assignedReturnPartnerId === partner.partnerId)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .map((r) => {
        const order = store.orders[r.orderId];
        const seller = store.sellers[r.sellerId];
        return {
          ...r,
          buyerName: r.buyerName,
          buyerPhoneMasked: ['pickup_scheduled', 'pickup_assigned', 'pickup_failed'].includes(r.status)
            ? order?.shippingAddress?.phone || ''
            : maskPhoneForPrivacy(order?.shippingAddress?.phone),
          pickupAddress: order
            ? `${order.shippingAddress.streetAddress}, ${order.shippingAddress.area}, ${order.shippingAddress.city}`
            : '',
          sellerStoreName: r.sellerStoreName,
          sellerPhoneMasked: maskPhoneForPrivacy(seller?.phone),
        };
      });
    res.json({ ok: true, returns });
  });

  app.post('/api/marketplace/delivery/returns/:returnId/status', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const status = safeStr(req.body?.status, 40) as MarketplaceReturnStatus;
    const note = safeStr(req.body?.note, 400);
    const otpCode = safeStr(req.body?.otpCode, 12);

    const allowed: MarketplaceReturnStatus[] = [
      'picked_up_from_buyer',
      'pickup_failed',
      'return_in_transit',
      'arrived_at_return_hub',
      'out_for_return_delivery',
      'return_delivery_failed',
      'lost_parcel',
      'damaged_during_return',
      'returned_to_seller',
    ];
    if (!allowed.includes(status)) {
      res.status(400).json({ ok: false, error: 'Invalid courier return status update.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const partner = Object.values(store.deliveryPartners || {}).find((d) => d.uid === auth.uid && d.status === 'approved');
      const ret = store.returns[req.params.returnId];
      if (!partner || !ret || ret.assignedReturnPartnerId !== partner.partnerId) {
        res.status(403).json({ ok: false, error: 'Return parcel is not assigned to your delivery account.' });
        return;
      }

      if (status === 'picked_up_from_buyer' && !ret.handoverOtpVerified) {
        const otpRes = verifyMarketplaceOtp({
          store,
          targetType: 'return_handover',
          targetId: ret.returnId,
          code: otpCode,
          actorUid: auth.uid,
        });
        if (!otpRes.ok) {
          deps.saveStore(store);
          res.status(400).json({ ok: false, error: otpRes.error || 'Buyer handover OTP is required to confirm pickup.' });
          return;
        }
        ret.handoverOtpVerified = true;
        ret.handoverOtpVerifiedAtMs = Date.now();
      }
      if (status === 'returned_to_seller' && !ret.receiptOtpVerified) {
        const otpRes = verifyMarketplaceOtp({
          store,
          targetType: 'return_receipt',
          targetId: ret.returnId,
          code: otpCode,
          actorUid: auth.uid,
        });
        if (!otpRes.ok) {
          deps.saveStore(store);
          res.status(400).json({ ok: false, error: otpRes.error || 'Seller receipt OTP is required to confirm drop-off.' });
          return;
        }
        ret.receiptOtpVerified = true;
        ret.receiptOtpVerifiedAtMs = Date.now();
      }

      if (status === 'pickup_failed') ret.pickupFailedReason = note || 'Buyer unavailable at pickup';
      appendReturnHistory(ret, `courier_${status}`, status, note || `${partner.name}: ${status.replace(/_/g, ' ')}`, auth.uid, 'delivery');
      if (status === 'lost_parcel' || status === 'damaged_during_return') {
        notifyAdminsIfConfigured(
          deps,
          store,
          `Courier Return Alert (${status.replace(/_/g, ' ')})`,
          `${partner.name} reported ${status.replace(/_/g, ' ')} on ${ret.returnId}: ${note}`,
          `mkt_dp_ret_${ret.returnId}_${status}`
        );
      }
      deps.saveStore(store);
      syncReturnFirestore(ret);
      const seller = store.sellers[ret.sellerId];
      deps.safeNotify({
        targetUid: ret.buyerUid,
        eventType: 'marketplace_return_status',
        title: `Return ${status.replace(/_/g, ' ')} · ${ret.returnId}`,
        message: note || `Courier updated your return parcel status.`,
        priority: 'normal',
        dedupeKey: `mkt_ret_dp_b_${ret.returnId}_${status}`,
      });
      if (seller) {
        deps.safeNotify({
          targetUid: seller.ownerUid,
          eventType: 'marketplace_return_status',
          title: status === 'returned_to_seller' ? `Inspection Required · ${ret.returnId}` : `Return Parcel Update · ${ret.returnId}`,
          message:
            status === 'returned_to_seller'
              ? 'Return parcel arrived. Please submit the inspection report in Seller Studio.'
              : note || `Courier status: ${status.replace(/_/g, ' ')}.`,
          priority: 'high',
          dedupeKey: `mkt_ret_dp_s_${ret.returnId}_${status}`,
        });
      }
      res.json({ ok: true, returnRequest: ret });
    });
  });

  // ─── 5. ADMIN RETURN GOVERNANCE, POLICIES, PENALTIES & COD-GUARDED REFUNDS ─
  app.get('/api/marketplace/admin/returns/overview', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const store = deps.loadStore();
    const returns = Object.values(store.returns || {}).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    const refunds = Object.values(store.refunds || {}).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    const penalties = Object.values(store.sellerPenalties || {}).sort((a, b) => b.createdAtMs - a.createdAtMs);

    // Return fraud monitoring (buyers with >= 2 returns in 30 days)
    const now = Date.now();
    const buyerCounts = new Map<string, { buyerUid: string; buyerName: string; returns30d: number; disputes: number }>();
    for (const r of returns) {
      if (now - r.createdAtMs <= 30 * 86400_000) {
        const cur = buyerCounts.get(r.buyerUid) || { buyerUid: r.buyerUid, buyerName: r.buyerName, returns30d: 0, disputes: 0 };
        cur.returns30d += 1;
        if (r.status === 'dispute_opened') cur.disputes += 1;
        buyerCounts.set(r.buyerUid, cur);
      }
    }
    const fraudSignals = Array.from(buyerCounts.values()).filter((x) => x.returns30d >= 2 || x.disputes >= 1);

    res.json({
      ok: true,
      returns,
      refunds,
      penalties,
      fraudSignals,
      policy: {
        returnsEnabled: store.config.returnsEnabled !== false,
        returnWindowDays: store.config.returnWindowDays || 7,
        allowSellerSelfPickup: store.config.allowSellerSelfPickup !== false,
        refundDeliveryFeeRule: store.config.refundDeliveryFeeRule || 'full_return_only',
        refundTaxEnabled: store.config.refundTaxEnabled !== false,
        deductReturnPickupFee: Boolean(store.config.deductReturnPickupFee),
        returnPickupFeeBdt: roundMoney(Number(store.config.returnPickupFeeBdt || 0)),
        categoryReturnPolicies: store.config.categoryReturnPolicies || {},
        productReturnOverrides: store.config.productReturnOverrides || {},
      },
      courierProviders: getMarketplaceCourierProviderStatuses(),
      kpis: {
        totalReturns: returns.length,
        openDisputes: returns.filter((r) => r.status === 'dispute_opened').length,
        exceptions: returns.filter((r) => ['lost_parcel', 'damaged_during_return', 'pickup_failed', 'return_delivery_failed'].includes(r.status)).length,
        pendingRefunds: refunds.filter((rf) => ['pending', 'approved', 'processing'].includes(rf.status)).length,
        failedRefunds: refunds.filter((rf) => rf.status === 'failed').length,
        completedRefundsBdt: roundMoney(refunds.filter((rf) => ['completed', 'refunded'].includes(rf.status)).reduce((s, rf) => s + rf.amountBdt, 0)),
      },
    });
  });

  app.put('/api/marketplace/admin/returns/policy', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const b = req.body || {};
      if (typeof b.returnsEnabled === 'boolean') store.config.returnsEnabled = b.returnsEnabled;
      if (typeof b.allowSellerSelfPickup === 'boolean') store.config.allowSellerSelfPickup = b.allowSellerSelfPickup;
      if (typeof b.returnWindowDays === 'number') store.config.returnWindowDays = Math.max(1, Math.min(90, Math.floor(b.returnWindowDays)));
      if (['never', 'full_return_only', 'seller_fault_only', 'always'].includes(b.refundDeliveryFeeRule)) {
        store.config.refundDeliveryFeeRule = b.refundDeliveryFeeRule;
      }
      if (typeof b.refundTaxEnabled === 'boolean') store.config.refundTaxEnabled = b.refundTaxEnabled;
      if (typeof b.deductReturnPickupFee === 'boolean') store.config.deductReturnPickupFee = b.deductReturnPickupFee;
      if (typeof b.returnPickupFeeBdt === 'number') store.config.returnPickupFeeBdt = Math.max(0, roundMoney(b.returnPickupFeeBdt));
      if (b.categoryReturnPolicies && typeof b.categoryReturnPolicies === 'object') {
        store.config.categoryReturnPolicies = b.categoryReturnPolicies;
      }
      if (b.productReturnOverrides && typeof b.productReturnOverrides === 'object') {
        store.config.productReturnOverrides = b.productReturnOverrides;
      }
      store.config.updatedAtMs = Date.now();
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'return_policy_updated',
        targetType: 'config',
        targetId: 'return_policy',
        details: `Updated return policies (enabled=${store.config.returnsEnabled !== false}, window=${store.config.returnWindowDays}d, fee=৳${store.config.returnPickupFeeBdt || 0}).`,
      });
      deps.saveStore(store);
      res.json({ ok: true, policy: store.config });
    });
  });

  app.post('/api/marketplace/admin/returns/:returnId/decision', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const decision = safeStr(req.body?.decision, 32);
    const note = safeStr(req.body?.note, 500);
    if (['reject', 'otp_override'].includes(decision) && note.length < 5) {
      res.status(400).json({ ok: false, error: 'A mandatory reason (min 5 characters) is required for this admin action.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const ret = store.returns[req.params.returnId];
      if (!ret) {
        res.status(404).json({ ok: false, error: 'Return request not found.' });
        return;
      }
      const order = store.orders[ret.orderId];
      const grp = order?.fulfillmentGroups.find((g) => g.groupId === ret.groupId);
      const now = Date.now();

      const statusMap: Record<string, MarketplaceReturnStatus> = {
        approve: 'return_approved',
        reject: 'return_rejected',
        mark_in_transit: 'return_in_transit',
        mark_returned: 'returned_to_seller',
        mark_lost: 'lost_parcel',
        mark_damaged: 'damaged_during_return',
        close: 'return_closed',
        open_dispute: 'dispute_opened',
      };

      if (decision === 'otp_override') {
        ret.handoverOtpVerified = true;
        ret.handoverOtpVerifiedAtMs = now;
        ret.receiptOtpVerified = true;
        ret.receiptOtpVerifiedAtMs = now;
        appendReturnHistory(ret, 'admin_otp_override', ret.status, `Admin OTP override: ${note}`, auth.uid, 'admin');
      } else {
        const nextStatus = statusMap[decision];
        if (!nextStatus) {
          res.status(400).json({ ok: false, error: 'Invalid admin return decision.' });
          return;
        }
        ret.adminNote = note;
        appendReturnHistory(ret, `admin_${decision}`, nextStatus, note || `Admin action: ${decision}`, auth.uid, 'admin');
      }

      let refundCreated: MarketplaceRefundRecord | null = null;
      if (grp && order) {
        if (decision === 'approve') {
          deps.appendGroupLifecycleEvent(grp, { status: 'return_approved', note: note || 'Return approved by admin.', actorRole: 'admin', actorUid: auth.uid, source: 'system', atMs: now });
        } else if (decision === 'mark_in_transit') {
          deps.appendGroupLifecycleEvent(grp, { status: 'return_in_transit', note: note || 'Return parcel in transit.', actorRole: 'admin', actorUid: auth.uid, source: 'manual_scan', atMs: now });
        } else if (decision === 'mark_returned') {
          deps.appendGroupLifecycleEvent(grp, { status: 'returned_to_seller', note: note || 'Admin confirmed parcel returned to seller.', actorRole: 'admin', actorUid: auth.uid, source: 'system', atMs: now });
          // Queue refund ONLY if COD was actually collected (or prepaid)
          const codSafe = order.paymentMethod !== 'cod' || Boolean(grp.codCollected);
          if (codSafe) {
            const existingRef = Object.values(store.refunds || {}).find(
              (r) => r.returnId === ret.returnId && ['pending', 'approved', 'processing', 'completed', 'refunded'].includes(r.status)
            );
            if (!existingRef) {
              const bd = computeServerSideRefundBreakdown({
                store,
                order,
                grp,
                requestedItems: (ret.items || []).map((i) => ({ productId: i.productId, returnQuantity: i.returnQuantity })),
                reason: ret.reason,
                enforceCodCollected: true,
              });
              const refId = genId('mref');
              refundCreated = {
                refundId: refId,
                orderId: order.orderId,
                groupId: grp.groupId,
                paymentId: order.paymentId,
                returnId: ret.returnId,
                buyerUid: order.buyerUid,
                buyerName: order.buyerName,
                sellerId: grp.sellerId,
                paymentMethod: order.paymentMethod,
                amountBdt: bd.totalRefundBdt,
                itemsRefundBdt: bd.itemsSubtotalBdt,
                deliveryFeeRefundBdt: bd.deliveryFeeRefundBdt,
                taxRefundBdt: bd.taxRefundBdt,
                returnPickupFeeDeductedBdt: bd.returnPickupFeeDeductedBdt,
                couponDiscountDeductedBdt: bd.couponDiscountDeductedBdt,
                commissionAdjustedBdt: bd.commissionAdjustedBdt,
                codCollectedVerified: true,
                status: 'approved',
                reason: note || ret.reason,
                source: 'return',
                createdAtMs: now,
                updatedAtMs: now,
              };
              store.refunds[refId] = refundCreated;
              ret.refundId = refId;
              ret.approvedRefundAmountBdt = bd.totalRefundBdt;
              syncRefundFirestore(refundCreated);
            }
          }
        } else if (decision === 'reject') {
          deps.appendGroupLifecycleEvent(grp, { status: 'delivered', note: `Return declined by admin: ${note}`, actorRole: 'admin', actorUid: auth.uid, source: 'system', atMs: now });
        }
        order.status = deps.recomputeParentOrderStatus(order);
        order.updatedAtMs = now;
      }

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `admin_return_${decision}`,
        targetType: 'return',
        targetId: ret.returnId,
        details: `Admin ${decision} on ${ret.returnId}: ${note || 'ok'}`,
      });
      deps.saveStore(store);
      syncReturnFirestore(ret);
      deps.safeNotify({
        targetUid: ret.buyerUid,
        eventType: 'marketplace_return_update',
        title: `Return Updated · ${ret.returnId}`,
        message: note || `Admin updated your return to ${ret.status.replace(/_/g, ' ')}.`,
        priority: 'high',
        dedupeKey: `mkt_ret_adm_${ret.returnId}_${ret.status}`,
      });
      res.json({ ok: true, returnRequest: ret, refund: refundCreated });
    });
  });

  app.post('/api/marketplace/admin/returns/:returnId/exceptional-refund', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const amountBdt = roundMoney(Number(req.body?.amountBdt || 0));
    const reason = safeStr(req.body?.reason, 400);
    if (amountBdt <= 0 || reason.length < 5) {
      res.status(400).json({ ok: false, error: 'Positive amount and detailed justification are required.' });
      return;
    }
    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const ret = store.returns[req.params.returnId];
      if (!ret) {
        res.status(404).json({ ok: false, error: 'Return not found.' });
        return;
      }
      const order = store.orders[ret.orderId];
      const grp = order?.fulfillmentGroups.find((g) => g.groupId === ret.groupId);
      if (!order || !grp) {
        res.status(404).json({ ok: false, error: 'Linked order not found.' });
        return;
      }
      // Critical COD invariant: never issue a cash refund if COD cash was never collected!
      if (order.paymentMethod === 'cod' && !grp.codCollected) {
        res.status(400).json({ ok: false, error: 'COD refund blocked: cash payment was never collected from the buyer.' });
        return;
      }
      const maxCap = roundMoney(grp.subtotalBdt + grp.deliveryFeeBdt);
      const safeAmt = Math.min(amountBdt, maxCap);
      const now = Date.now();
      const refId = genId('mref');
      const refund: MarketplaceRefundRecord = {
        refundId: refId,
        orderId: order.orderId,
        groupId: grp.groupId,
        paymentId: order.paymentId,
        returnId: ret.returnId,
        buyerUid: order.buyerUid,
        buyerName: order.buyerName,
        sellerId: grp.sellerId,
        paymentMethod: order.paymentMethod,
        amountBdt: safeAmt,
        codCollectedVerified: true,
        status: 'approved',
        reason: `Exceptional admin refund: ${reason}`,
        source: 'exceptional_admin',
        createdAtMs: now,
        updatedAtMs: now,
      };
      store.refunds[refId] = refund;
      ret.refundId = refId;
      ret.approvedRefundAmountBdt = safeAmt;
      appendReturnHistory(ret, 'exceptional_refund_approved', 'approved_for_refund', `Exceptional refund ৳${safeAmt}: ${reason}`, auth.uid, 'admin');
      deps.saveStore(store);
      syncReturnFirestore(ret);
      syncRefundFirestore(refund);
      res.status(201).json({ ok: true, refund });
    });
  });

  app.post('/api/marketplace/admin/refunds/:refundId/process', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const action = safeStr(req.body?.action, 24) || 'refund';
    const note = safeStr(req.body?.note, 400);
    const refundReference = safeStr(req.body?.refundReference, 120);

    try {
      await deps.withMarketplaceLock(async () => {
        const store = deps.loadStore();
        const ref = store.refunds[req.params.refundId];
        if (!ref) throw new Error('Refund record not found.');
        if (ref.status === 'refunded' || ref.status === 'completed') {
          throw new Error('Duplicate refund blocked: this refund is already completed.');
        }

        const now = Date.now();
        if (action === 'approve') {
          ref.status = 'approved';
          ref.updatedAtMs = now;
          deps.saveStore(store);
          syncRefundFirestore(ref);
          res.json({ ok: true, refund: ref });
          return;
        }
        if (action === 'processing') {
          ref.status = 'processing';
          ref.updatedAtMs = now;
          if (ref.returnId && store.returns[ref.returnId]) {
            appendReturnHistory(store.returns[ref.returnId], 'refund_processing', 'refund_processing', note || 'Payout initiated with payment provider.', auth.uid, 'admin');
            syncReturnFirestore(store.returns[ref.returnId]);
          }
          deps.saveStore(store);
          syncRefundFirestore(ref);
          res.json({ ok: true, refund: ref });
          return;
        }
        if (action === 'fail') {
          ref.status = 'failed';
          ref.failureReason = note || 'Payment provider declined refund payout.';
          ref.updatedAtMs = now;
          deps.saveStore(store);
          syncRefundFirestore(ref);
          notifyAdminsIfConfigured(deps, store, `Failed Refund · ${ref.refundId}`, ref.failureReason, `mkt_ref_fail_${ref.refundId}`);
          res.json({ ok: true, refund: ref });
          return;
        }
        if (action === 'reject') {
          ref.status = 'rejected';
          ref.failureReason = note || 'Rejected by Admin';
          ref.processedByUid = auth.uid;
          ref.processedAtMs = now;
          ref.updatedAtMs = now;
          deps.pushAudit(store, {
            actorUid: auth.uid,
            actorEmail: auth.email,
            actorRole: 'admin',
            action: 'refund_rejected',
            targetType: 'refund',
            targetId: ref.refundId,
            details: `Refund rejected: ${note || ref.reason}`,
          });
          deps.saveStore(store);
          syncRefundFirestore(ref);
          res.json({ ok: true, refund: ref });
          return;
        }

        // Complete refund via real payment-provider transfer adapter (never fakes transaction confirmation!)
        const order = store.orders[ref.orderId];
        const payment = store.payments[ref.paymentId];
        const grp = order?.fulfillmentGroups.find((g) => g.groupId === ref.groupId);
        if (!order || !payment) throw new Error('Linked order or payment not found.');
        if (order.paymentMethod === 'cod' && grp && !grp.codCollected) {
          throw new Error('COD refund blocked: cash payment was never collected from the buyer.');
        }

        const remaining = roundMoney(Math.max(0, payment.amountBdt - payment.refundedAmountBdt));
        if (order.paymentMethod !== 'cod' && remaining <= 0) {
          throw new Error('No refundable balance remains on this payment.');
        }
        const payoutAmt = order.paymentMethod === 'cod'
          ? Math.min(ref.amountBdt, roundMoney((grp?.subtotalBdt || 0) + (grp?.deliveryFeeBdt || 0)))
          : Math.min(ref.amountBdt, remaining);

        const transfer = await dispatchRealPayoutTransfer({
          method: ref.refundDestinationMethod || order.paymentMethod,
          amountBdt: payoutAmt,
          accountDetails: ref.refundDestinationAccount || order.shippingAddress?.phone || order.buyerEmail,
          referenceId: ref.refundId,
          manualReference: refundReference,
        });
        if (!transfer.ok) {
          ref.status = transfer.status === 'failed' ? 'failed' : 'processing';
          ref.failureReason = transfer.error;
          ref.payoutMode = transfer.mode;
          ref.updatedAtMs = now;
          deps.saveStore(store);
          syncRefundFirestore(ref);
          res.status(400).json({ ok: false, error: transfer.error, refund: ref });
          return;
        }

        deps.revokeAffiliateConversionIfAny(store, order.orderId, `Refund ${ref.refundId}`);
        payment.refundedAmountBdt = roundMoney(payment.refundedAmountBdt + payoutAmt);
        payment.status = payment.refundedAmountBdt >= payment.amountBdt ? 'refunded' : 'partially_refunded';
        payment.updatedAtMs = now;
        order.paymentStatus = payment.status;

        if (grp) {
          deps.appendGroupLifecycleEvent(grp, {
            status: 'refunded',
            note: note || `Refunded ৳${payoutAmt} (Ref: ${transfer.reference})`,
            actorRole: 'admin',
            actorUid: auth.uid,
            source: 'system',
            atMs: now,
          });
          deps.syncOrderCommissionLifecycle(store, order, grp, auth.uid, { refundAmountBdt: payoutAmt });
        }
        if (ref.returnId && store.returns[ref.returnId]) {
          appendReturnHistory(
            store.returns[ref.returnId],
            'refund_completed',
            'refunded',
            `Refund ৳${payoutAmt} completed (Ref: ${transfer.reference}, mode: ${transfer.mode}).`,
            auth.uid,
            'admin'
          );
          syncReturnFirestore(store.returns[ref.returnId]);
        }

        order.status = deps.recomputeParentOrderStatus(order);
        order.updatedAtMs = now;

        ref.amountBdt = payoutAmt;
        ref.status = 'completed';
        ref.codCollectedVerified = order.paymentMethod === 'cod' ? Boolean(grp?.codCollected) : true;
        ref.payoutMode = transfer.mode;
        ref.refundReference = transfer.reference;
        ref.failureReason = undefined;
        ref.processedByUid = auth.uid;
        ref.processedAtMs = now;
        ref.updatedAtMs = now;

        deps.pushAudit(store, {
          actorUid: auth.uid,
          actorEmail: auth.email,
          actorRole: 'admin',
          action: 'refund_completed',
          targetType: 'refund',
          targetId: ref.refundId,
          details: `Completed refund ৳${payoutAmt} (mode=${transfer.mode}, ref=${transfer.reference}).`,
        });
        deps.saveStore(store);
        syncRefundFirestore(ref);

        deps.safeNotify({
          targetUid: ref.buyerUid,
          eventType: 'marketplace_refund_completed',
          title: `Refund Completed · ৳${payoutAmt}`,
          message: `Refund ${ref.refundId} for order ${order.orderId} is complete (Ref: ${transfer.reference}).`,
          priority: 'high',
          dedupeKey: `mkt_refund_${ref.refundId}`,
        });
        res.json({ ok: true, refund: ref });
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to process refund.' });
    }
  });

  app.post('/api/marketplace/admin/returns/penalties', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const sellerId = safeStr(req.body?.sellerId, 80);
    const returnId = safeStr(req.body?.returnId, 80) || null;
    const amountBdt = roundMoney(Number(req.body?.amountBdt || 0));
    const reason = safeStr(req.body?.reason, 400);
    const policyClause = safeStr(req.body?.policyClause, 160) || 'Seller Quality & Return SLA';
    if (!sellerId || amountBdt <= 0 || reason.length < 5) {
      res.status(400).json({ ok: false, error: 'Seller, positive penalty amount, and reason are required.' });
      return;
    }
    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const seller = store.sellers[sellerId];
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Seller not found.' });
        return;
      }
      if (!store.sellerPenalties) store.sellerPenalties = {};
      const penaltyId = genId('spen');
      const penalty: MarketplaceSellerPenalty = {
        penaltyId,
        sellerId,
        sellerStoreName: seller.storeName,
        returnId,
        amountBdt,
        reason,
        policyClause,
        status: 'applied',
        createdByUid: auth.uid,
        createdAtMs: Date.now(),
      };
      store.sellerPenalties[penaltyId] = penalty;
      seller.walletBalanceBdt = roundMoney(Math.max(0, seller.walletBalanceBdt - amountBdt));
      deps.pushLedger(store, {
        sellerId,
        orderId: returnId || undefined,
        type: 'refund_debit',
        amountBdt,
        netEffectBdt: -amountBdt,
        description: `Published policy penalty (${policyClause}): ${reason}`,
        actorUid: auth.uid,
      });
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'seller_penalty_applied',
        targetType: 'seller',
        targetId: sellerId,
        details: `Applied ৳${amountBdt} penalty under ${policyClause}: ${reason}`,
      });
      deps.saveStore(store);
      deps.safeNotify({
        targetUid: seller.ownerUid,
        eventType: 'marketplace_seller_penalty',
        title: `Policy Penalty Notice · ৳${amountBdt}`,
        message: `${policyClause}: ${reason}`,
        priority: 'high',
        dedupeKey: `mkt_pen_${penaltyId}`,
      });
      res.status(201).json({ ok: true, penalty });
    });
  });

  app.patch('/api/marketplace/admin/returns/penalties/:penaltyId', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const pen = store.sellerPenalties?.[req.params.penaltyId];
      if (!pen) {
        res.status(404).json({ ok: false, error: 'Penalty not found.' });
        return;
      }
      if (pen.status === 'waived') {
        res.json({ ok: true, penalty: pen });
        return;
      }
      pen.status = 'waived';
      const seller = store.sellers[pen.sellerId];
      if (seller) {
        seller.walletBalanceBdt = roundMoney(seller.walletBalanceBdt + pen.amountBdt);
      }
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'seller_penalty_waived',
        targetType: 'seller',
        targetId: pen.sellerId,
        details: `Waived penalty ${pen.penaltyId} (৳${pen.amountBdt}).`,
      });
      deps.saveStore(store);
      res.json({ ok: true, penalty: pen });
    });
  });
}
