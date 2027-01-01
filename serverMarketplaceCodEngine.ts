import crypto from 'node:crypto';
import type {
  MarketplaceAddress,
  MarketplaceCommissionRecord,
  MarketplaceConfig,
  MarketplaceFulfillmentGroup,
  MarketplaceOrder,
  MarketplaceRefundRecord,
  MarketplaceReturnItem,
  MarketplaceReturnRequest,
  MarketplaceSeller,
  MarketplaceSellerWalletMetrics,
  MarketplaceSellerWithdrawalRequest,
} from './src/types/marketplace.ts';

function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

/**
 * Validates and normalizes Bangladesh phone numbers (+8801XXXXXXXXX or 01XXXXXXXXX)
 * while remaining permissive for verified international formats starting with +.
 */
export function normalizeBdPhone(raw: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = String(raw || '').replace(/[\s()-]/g, '').trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Phone number is required.' };
  }
  const bdMatch = /^(?:\+?88)?(01[3-9]\d{8})$/.exec(trimmed);
  if (bdMatch) {
    return { valid: true, normalized: `+88${bdMatch[1]}` };
  }
  if (/^\+[1-9]\d{7,14}$/.test(trimmed)) {
    return { valid: true, normalized: trimmed };
  }
  return {
    valid: false,
    normalized: trimmed,
    error: 'Enter a valid Bangladesh mobile number (e.g. +88017XXXXXXXX or 017XXXXXXXX).',
  };
}

export function computeMarketplaceFeeBdt(config: MarketplaceConfig, subtotalBdt: number): number {
  const pct = Math.max(0, Math.min(20, Number(config.marketplaceFeePercent ?? 0)));
  const fixed = Math.max(0, Number(config.marketplaceFeeFixedBdt ?? 0));
  const raw = (subtotalBdt * pct) / 100 + fixed;
  return roundMoney(raw);
}

/**
 * Evaluates COD risk purely to flag Admin fraud alerts without auto-banning users.
 */
export function evaluateCodRisk(params: {
  orders: Record<string, MarketplaceOrder>;
  buyerUid: string;
  phone: string;
  address: MarketplaceAddress;
  grandTotalBdt: number;
  config: MarketplaceConfig;
}): {
  score: number;
  level: 'low' | 'medium' | 'high';
  reasons: string[];
  activePendingCodCount: number;
} {
  const now = Date.now();
  const reasons: string[] = [];
  let score = 0;

  const userOrders = Object.values(params.orders || {}).filter((o) => o.buyerUid === params.buyerUid);
  const activePendingCod = userOrders.filter(
    (o) =>
      o.paymentMethod === 'cod' &&
      !['delivered', 'payment_collected', 'settlement_completed', 'cancelled', 'refunded', 'returned', 'returned_to_seller'].includes(
        o.status
      )
  );

  const maxActiveCod = Math.max(1, Number(params.config.codMaxActiveOrdersPerBuyer ?? 3));
  if (activePendingCod.length >= maxActiveCod) {
    score += 45;
    reasons.push(`Buyer has ${activePendingCod.length} uncollected active COD order(s)`);
  }

  const last24hOrders = userOrders.filter((o) => o.paymentMethod === 'cod' && now - o.createdAtMs < 24 * 3600_000);
  if (last24hOrders.length >= 4) {
    score += 25;
    reasons.push(`${last24hOrders.length} COD orders placed within 24 hours`);
  }

  const failedCodCount = userOrders.filter(
    (o) =>
      o.paymentMethod === 'cod' &&
      o.fulfillmentGroups.some((g) => ['failed_delivery', 'customer_unavailable', 'return_to_seller'].includes(g.status))
  ).length;
  if (failedCodCount >= 2) {
    score += 35;
    reasons.push(`${failedCodCount} previous COD delivery failure(s) on account`);
  }

  const cancelCodCount = userOrders.filter((o) => o.paymentMethod === 'cod' && o.status === 'cancelled').length;
  if (cancelCodCount >= 3) {
    score += 20;
    reasons.push(`${cancelCodCount} previous COD order cancellations`);
  }

  const maxCod = Math.max(100, Number(params.config.codMaxOrderBdt || 25000));
  if (params.grandTotalBdt >= maxCod * 0.8) {
    score += 15;
    reasons.push(`High COD order value (৳${params.grandTotalBdt})`);
  }

  const normalizedPhone = params.phone.replace(/[^\d+]/g, '');
  const phoneFailureMatches = Object.values(params.orders || {}).filter(
    (o) =>
      o.buyerUid !== params.buyerUid &&
      o.shippingAddress?.phone?.replace(/[^\d+]/g, '') === normalizedPhone &&
      o.fulfillmentGroups.some((g) => g.status === 'failed_delivery')
  ).length;
  if (phoneFailureMatches >= 2) {
    score += 30;
    reasons.push(`Phone number linked to ${phoneFailureMatches} failed COD deliveries`);
  }

  const level: 'low' | 'medium' | 'high' = score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low';
  return {
    score: Math.min(100, score),
    level,
    reasons,
    activePendingCodCount: activePendingCod.length,
  };
}

/**
 * Computes all 8 required Seller Wallet metrics cleanly from commission records, orders, refunds & withdrawals.
 */
export function computeSellerWalletSummary(params: {
  seller: MarketplaceSeller;
  orders: Record<string, MarketplaceOrder>;
  commissionRecords: Record<string, MarketplaceCommissionRecord>;
  refunds: Record<string, MarketplaceRefundRecord>;
  withdrawals: MarketplaceSellerWithdrawalRequest[];
}): MarketplaceSellerWalletMetrics {
  const { seller, orders, commissionRecords, refunds, withdrawals } = params;
  const records = Object.values(commissionRecords || {}).filter((r) => r.sellerId === seller.sellerId);

  let totalSalesBdt = 0;
  let adminCommissionDeductedBdt = 0;
  let netEarningsBdt = 0;
  let inProgressBalanceBdt = 0;
  let reversedCommissionBdt = 0;
  let totalCodCollectedBdt = 0;
  let deliveryChargesBdt = 0;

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

  for (const o of Object.values(orders || {})) {
    for (const g of o.fulfillmentGroups || []) {
      if (g.sellerId !== seller.sellerId) continue;
      if (g.status !== 'cancelled') {
        deliveryChargesBdt = roundMoney(deliveryChargesBdt + Number(g.deliveryFeeBdt || 0));
      }
      if (o.paymentMethod === 'cod' && g.codCollected) {
        totalCodCollectedBdt = roundMoney(totalCodCollectedBdt + g.subtotalBdt + g.deliveryFeeBdt);
      }
    }
  }

  const refundsDeductedBdt = roundMoney(
    Object.values(refunds || {})
      .filter((r) => r.sellerId === seller.sellerId && ['completed', 'refunded'].includes(r.status))
      .reduce((sum, r) => sum + Number(r.amountBdt || 0), 0)
  );

  const paidWithdrawalsBdt = roundMoney(
    withdrawals.filter((w) => w.status === 'paid').reduce((s, w) => s + w.amountBdt, 0)
  );
  const pendingWithdrawalsBdt = roundMoney(
    withdrawals.filter((w) => w.status === 'pending').reduce((s, w) => s + w.amountBdt, 0)
  );

  const availableBalanceBdt = roundMoney(seller.walletBalanceBdt || 0);
  const pendingSettlementBdt = roundMoney(seller.pendingBalanceBdt || 0);

  return {
    totalSalesBdt,
    totalCodCollectedBdt,
    pendingSettlementBdt,
    availableBalanceBdt,
    totalCommissionDeductedBdt: adminCommissionDeductedBdt,
    deliveryChargesBdt,
    refundsDeductedBdt,
    totalPaidBdt: roundMoney(paidWithdrawalsBdt),
    adminCommissionDeductedBdt,
    netEarningsBdt,
    pendingBalanceBdt: pendingSettlementBdt,
    inProgressBalanceBdt,
    paidWithdrawalsBdt,
    pendingWithdrawalsBdt,
    reversedCommissionBdt,
  };
}

/**
 * Computes item-level partial or full refund amounts and enforces the mandatory COD cash collection guard.
 */
export function calculateReturnRefundBreakdown(params: {
  order: MarketplaceOrder;
  group: MarketplaceFulfillmentGroup;
  returnReq: MarketplaceReturnRequest;
  approvedItems?: MarketplaceReturnItem[];
  includeDeliveryFee?: boolean;
}): {
  itemsRefundBdt: number;
  deliveryFeeRefundBdt: number;
  totalRefundBdt: number;
  isPartial: boolean;
} {
  const { order, group, returnReq, approvedItems, includeDeliveryFee } = params;

  if (order.paymentMethod === 'cod' && !group.codCollected) {
    throw new Error('COD refund blocked: cash payment was never collected from the buyer.');
  }

  const itemsToRefund =
    approvedItems && approvedItems.length > 0
      ? approvedItems
      : returnReq.items && returnReq.items.length > 0
        ? returnReq.items
        : group.items.map((it) => ({
            productId: it.productId,
            name: it.name,
            sku: it.sku,
            image: it.image,
            orderedQuantity: it.quantity,
            returnQuantity: it.quantity,
            unitPriceBdt: it.unitPriceBdt,
            lineRefundBdt: it.lineSubtotalBdt,
            selectedVariants: it.selectedVariants,
          }));

  let itemsRefundBdt = 0;
  let totalOrderedQty = 0;
  let totalReturnedQty = 0;

  for (const grpItem of group.items) {
    totalOrderedQty += grpItem.quantity;
  }

  for (const rItem of itemsToRefund) {
    const grpMatch = group.items.find((gi) => gi.productId === rItem.productId);
    if (!grpMatch) continue;
    const qty = Math.max(0, Math.min(grpMatch.quantity, Math.floor(rItem.returnQuantity)));
    totalReturnedQty += qty;
    const perUnitNet = grpMatch.quantity > 0 ? grpMatch.lineSubtotalBdt / grpMatch.quantity : grpMatch.unitPriceBdt;
    itemsRefundBdt = roundMoney(itemsRefundBdt + perUnitNet * qty);
  }

  itemsRefundBdt = Math.min(group.subtotalBdt, roundMoney(itemsRefundBdt));
  const isPartial = totalReturnedQty > 0 && totalReturnedQty < totalOrderedQty;
  const deliveryFeeRefundBdt =
    includeDeliveryFee && !isPartial ? roundMoney(group.deliveryFeeBdt || 0) : 0;

  return {
    itemsRefundBdt,
    deliveryFeeRefundBdt,
    totalRefundBdt: roundMoney(itemsRefundBdt + deliveryFeeRefundBdt),
    isPartial,
  };
}

/**
 * Env-driven real payout transfer adapter. Never simulates success when gateway credentials are missing;
 * returns mode: 'manual_reference' requiring verified admin disbursement reference.
 */
export async function dispatchRealPayoutTransfer(params: {
  method: string;
  amountBdt: number;
  accountDetails: string;
  referenceId: string;
  manualReference?: string;
}): Promise<{
  ok: boolean;
  mode: 'gateway_api' | 'manual_reference';
  status: 'paid' | 'pending' | 'failed';
  reference: string;
  error?: string;
}> {
  const payoutWebhook = String(process.env.PAYOUT_GATEWAY_WEBHOOK_URL || '').trim();
  const payoutApiKey = String(process.env.PAYOUT_GATEWAY_API_KEY || '').trim();

  if (payoutWebhook && payoutApiKey) {
    try {
      const resp = await fetch(payoutWebhook, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${payoutApiKey}`,
          'Idempotency-Key': params.referenceId,
        },
        body: JSON.stringify({
          method: params.method,
          amountBdt: params.amountBdt,
          accountDetails: params.accountDetails,
          referenceId: params.referenceId,
          timestampMs: Date.now(),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json().catch(() => ({}))) as { transactionId?: string; reference?: string; error?: string };
      if (!resp.ok) {
        return {
          ok: false,
          mode: 'gateway_api',
          status: 'failed',
          reference: params.referenceId,
          error: json.error || `Payout gateway returned HTTP ${resp.status}`,
        };
      }
      return {
        ok: true,
        mode: 'gateway_api',
        status: 'paid',
        reference: json.transactionId || json.reference || `GW_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'gateway_api',
        status: 'failed',
        reference: params.referenceId,
        error: err instanceof Error ? err.message : 'Payout gateway request failed.',
      };
    }
  }

  // No automated disbursement API configured: require explicit admin reference for real manual payout completion
  if (params.manualReference && params.manualReference.trim().length >= 3) {
    return {
      ok: true,
      mode: 'manual_reference',
      status: 'paid',
      reference: params.manualReference.trim(),
    };
  }

  return {
    ok: false,
    mode: 'manual_reference',
    status: 'pending',
    reference: '',
    error: 'Automated payout gateway is not configured on the server. Enter a verified payment/bank payout reference to mark paid.',
  };
}
