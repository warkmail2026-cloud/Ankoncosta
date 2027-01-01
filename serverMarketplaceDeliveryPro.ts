import crypto from 'node:crypto';
import type express from 'express';
import {
  createCourierConsignment,
  getMarketplaceCourierProviderStatuses,
  type CourierProviderId,
} from './serverCouriers.ts';
import type {
  MarketplaceAuditLog,
  MarketplaceConfig,
  MarketplaceCustomerRescheduleRequest,
  MarketplaceDeliveryAttemptReasonCategory,
  MarketplaceDeliveryAttemptRecord,
  MarketplaceDeliveryPartner,
  MarketplaceFulfillmentGroup,
  MarketplaceLedgerEntry,
  MarketplaceOrder,
  MarketplaceOrderStatus,
  MarketplaceSeller,
} from './src/types/marketplace.ts';

export interface DeliveryProDeps {
  loadStore: () => {
    config: MarketplaceConfig;
    sellers: Record<string, MarketplaceSeller>;
    orders: Record<string, MarketplaceOrder>;
    deliveryPartners: Record<string, MarketplaceDeliveryPartner>;
    payments: Record<string, any>;
    ledger: MarketplaceLedgerEntry[];
    auditLogs: MarketplaceAuditLog[];
  };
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
  isAuthorizedAdmin: (uid: string, email: string, idToken: string) => Promise<boolean>;
  findSellerByOwnerUid: (store: any, uid: string) => MarketplaceSeller | undefined;
  appendGroupLifecycleEvent: (grp: MarketplaceFulfillmentGroup, params: any) => void;
  recomputeParentOrderStatus: (order: MarketplaceOrder) => MarketplaceOrder['status'];
  restoreGroupStock: (store: any, grp: MarketplaceFulfillmentGroup) => void;
  syncOrderCommissionLifecycle: (store: any, order: MarketplaceOrder, grp: MarketplaceFulfillmentGroup, actorUid: string) => void;
  creditSellerEarningsIfEligible: (store: any, order: MarketplaceOrder, grp: MarketplaceFulfillmentGroup, actorUid: string) => void;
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
}

function safeStr(v: unknown, max = 300): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function isSafeHttpUrl(url: string): boolean {
  const t = String(url || '').trim();
  if (!t) return false;
  try {
    const u = new URL(t);
    return (u.protocol === 'https:' || u.protocol === 'http:') && t.length <= 2048;
  } catch {
    return false;
  }
}

function isSafePhotoUrl(url: string): boolean {
  const t = String(url || '').trim();
  if (!t) return false;
  if (t.startsWith('data:image/')) return t.length <= 900_000;
  return isSafeHttpUrl(t);
}

function normalizePhoneOptional(raw: unknown): string {
  const s = safeStr(raw, 28).replace(/[^\d+]/g, '');
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length < 7 || digits.length > 15) return '';
  return s.startsWith('+') ? `+${digits}` : digits;
}

const ATTEMPT_REASON_LABELS: Record<MarketplaceDeliveryAttemptReasonCategory, string> = {
  customer_not_answering: 'Customer Not Answering',
  customer_unavailable: 'Customer Unavailable at Location',
  address_not_found: 'Address Not Found / Incomplete',
  customer_requested_reschedule: 'Customer Requested Reschedule',
  delivery_area_issue: 'Delivery Area / Access Restriction',
  other: 'Other Reason',
};

function findOrderAndGroup(
  store: { orders: Record<string, MarketplaceOrder> },
  groupId: string
): { order: MarketplaceOrder; grp: MarketplaceFulfillmentGroup } | null {
  for (const order of Object.values(store.orders || {})) {
    const grp = order.fulfillmentGroups.find((g) => g.groupId === groupId);
    if (grp) return { order, grp };
  }
  return null;
}

export function registerMarketplaceDeliveryProRoutes(app: express.Application, deps: DeliveryProDeps): void {
  // ─── 1. SELLER METHOD A: NEXUS COURIER PICKUP REQUEST ─────────────────────
  app.post('/api/marketplace/seller/orders/:groupId/pickup-request', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await deps.isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const providerId = safeStr(req.body?.providerId || req.body?.courierProvider, 64).toLowerCase() || 'manual';
    const pickupLocationName = safeStr(req.body?.pickupLocationName, 140);
    const note = safeStr(req.body?.note, 260);
    const weightKg = Number(req.body?.weightKg || 0.5);
    const expectedDateRaw = safeStr(req.body?.expectedDeliveryDate, 32);

    const storePre = deps.loadStore();
    if (storePre.config.nexusCourierEnabled === false && !isAdmin) {
      res.status(403).json({
        ok: false,
        error: 'NEXUS Courier System is currently disabled by Marketplace Administration.',
      });
      return;
    }

    const sellerPre = deps.findSellerByOwnerUid(storePre, auth.uid);
    if (!sellerPre && !isAdmin) {
      res.status(403).json({ ok: false, error: 'Seller account required.' });
      return;
    }
    if (!isAdmin && sellerPre && sellerPre.status !== 'approved' && sellerPre.status !== 'vip_grace') {
      res.status(403).json({ ok: false, error: `Store is ${sellerPre.status}. Fulfillment is blocked.` });
      return;
    }

    const locatedPre = findOrderAndGroup(storePre, req.params.groupId);
    if (!locatedPre || (!isAdmin && locatedPre.grp.sellerId !== sellerPre?.sellerId)) {
      res.status(404).json({ ok: false, error: 'Fulfillment package not found for your store.' });
      return;
    }
    if (['delivered', 'cancelled', 'refunded', 'returned_to_seller'].includes(locatedPre.grp.status)) {
      res.status(400).json({ ok: false, error: `Cannot request courier pickup when status is "${locatedPre.grp.status}".` });
      return;
    }

    const enabledCouriers = getMarketplaceCourierProviderStatuses();
    const chosen = enabledCouriers.find((c) => c.id === providerId);
    if (!chosen || (providerId !== 'manual' && chosen.enabled === false)) {
      res.status(400).json({ ok: false, error: `Courier "${providerId}" is not enabled by Administration.` });
      return;
    }

    const addr = locatedPre.order.shippingAddress;
    const codDue =
      locatedPre.order.paymentMethod === 'cod' && !locatedPre.grp.codCollected
        ? roundMoney(locatedPre.grp.subtotalBdt + locatedPre.grp.deliveryFeeBdt)
        : 0;
    const itemDesc = locatedPre.grp.items.map((i) => `${i.name} x${i.quantity}`).join(', ');

    const booking = await createCourierConsignment({
      provider: providerId as CourierProviderId,
      orderId: locatedPre.order.orderId,
      groupId: locatedPre.grp.groupId,
      recipientName: addr.recipientName || locatedPre.order.buyerName,
      recipientPhone: addr.phone,
      recipientAddress: `${addr.streetAddress}, ${addr.area}, ${addr.city}, ${addr.division}`,
      city: addr.city,
      area: addr.area,
      codAmountBdt: codDue,
      itemDescription: itemDesc,
      weightKg: Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 0.5,
    });

    if (!booking.ok) {
      res.status(502).json({
        ok: false,
        error: booking.message || 'Courier API pickup booking failed.',
      });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const located = findOrderAndGroup(store, req.params.groupId);
      if (!located) {
        res.status(404).json({ ok: false, error: 'Order package not found.' });
        return;
      }
      const { order, grp } = located;
      const now = Date.now();
      grp.deliveryMethod = 'nexus_courier';
      grp.courierProvider = providerId;
      grp.courierName = booking.courierName;
      grp.courierCode = booking.courierCode || chosen.code;
      grp.courierLogoUrl = booking.courierLogoUrl || chosen.logoUrl || undefined;
      grp.courierSupportPhone = booking.courierSupportPhone || chosen.supportPhone || undefined;
      grp.courierSupportUrl = booking.courierSupportUrl || chosen.supportUrl || undefined;
      grp.courierConsignmentId = booking.consignmentId;
      grp.courierMode = booking.mode;
      grp.trackingNumber = booking.trackingNumber;
      if (booking.trackingUrl) grp.trackingUrl = booking.trackingUrl;
      if (pickupLocationName) grp.pickupLocationName = pickupLocationName;
      if (booking.assignedAgentName) grp.assignedDeliveryPartnerName = booking.assignedAgentName;
      if (booking.assignedAgentPhone) grp.assignedDeliveryPartnerPhone = booking.assignedAgentPhone;
      if (expectedDateRaw) {
        const ms = Date.parse(expectedDateRaw);
        if (Number.isFinite(ms) && ms > now) grp.estimatedDeliveryMs = ms;
      }
      if (!grp.shippingLabelCode) {
        grp.shippingLabelCode = `LBL-${grp.groupId.slice(-8).toUpperCase()}`;
      }

      deps.appendGroupLifecycleEvent(grp, {
        status: 'pickup_scheduled',
        note:
          note ||
          `${booking.courierName} pickup requested · Tracking #${booking.trackingNumber} (${booking.mode})`,
        actorRole: isAdmin ? 'admin' : 'seller',
        actorUid: auth.uid,
        locationName: pickupLocationName || grp.pickupLocationName || 'Seller Dispatch Point',
        source: booking.mode === 'api_live' ? 'courier_api' : 'manual_scan',
        courierName: booking.courierName,
        atMs: now,
      });

      order.status = deps.recomputeParentOrderStatus(order);
      order.updatedAtMs = now;
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: isAdmin ? 'admin' : 'seller',
        action: 'seller_courier_pickup_requested',
        targetType: 'shipment',
        targetId: grp.groupId,
        details: `Requested ${booking.courierName} pickup (${booking.mode}) tracking #${booking.trackingNumber}.`,
      });
      deps.saveStore(store);

      deps.safeNotify({
        targetUid: order.buyerUid,
        eventType: 'marketplace_pickup_requested',
        title: `Pickup Requested · ${order.orderId}`,
        message: `${grp.sellerStoreName} booked ${booking.courierName} (Tracking #${booking.trackingNumber}).`,
        dedupeKey: `mkt_pickup_${grp.groupId}_${booking.trackingNumber}`,
      });

      res.json({ ok: true, booking, group: grp });
    });
  });

  // ─── 2. SELLER METHOD B: SELLER'S OWN COURIER DISPATCH ────────────────────
  app.post('/api/marketplace/seller/orders/:groupId/own-courier', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await deps.isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);

    const courierName = safeStr(req.body?.courierName, 80);
    const trackingNumber = safeStr(req.body?.trackingNumber, 80);
    const trackingUrl = safeStr(req.body?.trackingUrl, 400);
    const agentName = safeStr(req.body?.agentName, 80);
    const agentPhoneRaw = safeStr(req.body?.agentPhone, 28);
    const agentWhatsappRaw = safeStr(req.body?.agentWhatsapp, 28);
    const nextStatus = (safeStr(req.body?.status, 32) || 'shipped') as MarketplaceOrderStatus;
    const note = safeStr(req.body?.note, 260);
    const locationName = safeStr(req.body?.locationName, 140);
    const evidencePhotoUrl = safeStr(req.body?.evidencePhotoUrl, 900_000);
    const expectedDateRaw = safeStr(req.body?.expectedDeliveryDate, 32);
    const codCollected = Boolean(req.body?.codCollected);
    const customerConfirmed = Boolean(req.body?.customerConfirmed);

    if (!courierName || courierName.length < 2) {
      res.status(400).json({ ok: false, error: 'Courier name is required for Seller Own Courier.' });
      return;
    }
    if (!trackingNumber || trackingNumber.length < 3) {
      res.status(400).json({ ok: false, error: 'Tracking ID (min 3 chars) is required.' });
      return;
    }
    const agentPhone = agentPhoneRaw ? normalizePhoneOptional(agentPhoneRaw) : '';
    if (agentPhoneRaw && !agentPhone) {
      res.status(400).json({ ok: false, error: 'Delivery agent phone must contain 7–15 valid digits.' });
      return;
    }
    const agentWhatsapp = agentWhatsappRaw ? normalizePhoneOptional(agentWhatsappRaw) : '';
    if (agentWhatsappRaw && !agentWhatsapp) {
      res.status(400).json({ ok: false, error: 'Delivery agent WhatsApp must contain 7–15 valid digits.' });
      return;
    }
    const allowedOwnStatuses: MarketplaceOrderStatus[] = [
      'ready_to_ship',
      'pickup_scheduled',
      'picked_up',
      'shipped',
      'in_transit',
      'out_for_delivery',
      'delivered',
    ];
    if (!allowedOwnStatuses.includes(nextStatus)) {
      res.status(400).json({ ok: false, error: 'Invalid own-courier delivery stage.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      if (store.config.sellersOwnCourierEnabled === false && !isAdmin) {
        res.status(403).json({
          ok: false,
          error: "Seller's Own Courier delivery method is disabled by Administration.",
        });
        return;
      }
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      if (!seller && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Seller account required.' });
        return;
      }
      if (!isAdmin && seller && seller.status !== 'approved' && seller.status !== 'vip_grace') {
        res.status(403).json({ ok: false, error: `Store is ${seller.status}. Fulfillment is blocked.` });
        return;
      }
      const located = findOrderAndGroup(store, req.params.groupId);
      if (!located || (!isAdmin && located.grp.sellerId !== seller?.sellerId)) {
        res.status(404).json({ ok: false, error: 'Fulfillment package not found.' });
        return;
      }
      const { order, grp } = located;
      if (['cancelled', 'refunded', 'returned_to_seller'].includes(grp.status)) {
        res.status(400).json({ ok: false, error: `Cannot update courier info for "${grp.status}" package.` });
        return;
      }
      if (nextStatus === 'delivered' && !customerConfirmed && !isSafePhotoUrl(evidencePhotoUrl)) {
        res.status(400).json({
          ok: false,
          error: 'Confirm customer receipt or upload delivery proof photo before marking delivered.',
        });
        return;
      }

      const now = Date.now();
      grp.deliveryMethod = 'sellers_own_courier';
      grp.courierProvider = 'manual';
      grp.courierName = courierName;
      grp.courierMode = 'manual_scan_only';
      grp.trackingNumber = trackingNumber;
      if (trackingUrl && isSafeHttpUrl(trackingUrl)) grp.trackingUrl = trackingUrl;
      if (agentName) grp.assignedDeliveryPartnerName = agentName;
      if (agentPhone) grp.assignedDeliveryPartnerPhone = agentPhone;
      if (agentWhatsapp) grp.assignedDeliveryAgentWhatsapp = agentWhatsapp;
      if (expectedDateRaw) {
        const ms = Date.parse(expectedDateRaw);
        if (Number.isFinite(ms) && ms > now) grp.estimatedDeliveryMs = ms;
      }
      if (!grp.deliveryAssignmentId && (agentName || agentPhone)) {
        grp.deliveryAssignmentId = `OWN-${now.toString(36).toUpperCase()}`;
        grp.assignedAtMs = now;
      }

      if (nextStatus === 'delivered') {
        const collectAmt = order.paymentMethod === 'cod' && codCollected && !grp.codCollected
          ? roundMoney(grp.subtotalBdt + grp.deliveryFeeBdt)
          : 0;
        grp.deliveryConfirmation = {
          orderId: order.orderId,
          groupId: grp.groupId,
          customerName: order.shippingAddress.recipientName || order.buyerName,
          customerPhone: order.shippingAddress.phone,
          deliveryAddress: `${order.shippingAddress.streetAddress}, ${order.shippingAddress.area}, ${order.shippingAddress.city}`,
          deliveredByPartnerId: grp.deliveryAssignmentId || 'seller_own',
          deliveredByName: agentName || courierName,
          deliveredAtMs: now,
          paymentCollectionStatus:
            order.paymentMethod !== 'cod' ? 'prepaid' : codCollected ? 'cod_collected' : 'cod_pending',
          codAmountBdt: collectAmt,
          deliveryNotes: note || undefined,
          customerConfirmed: true,
          proofType: isSafePhotoUrl(evidencePhotoUrl) ? 'photo' : 'otp',
          proofPhotoUrl: isSafePhotoUrl(evidencePhotoUrl) ? evidencePhotoUrl : null,
        };
        if (collectAmt > 0) {
          grp.codCollected = true;
          grp.codCollectedAtMs = now;
          order.codCollectedAmountBdt = roundMoney((order.codCollectedAmountBdt || 0) + collectAmt);
          deps.pushLedger(store, {
            sellerId: grp.sellerId,
            orderId: order.orderId,
            groupId: grp.groupId,
            type: 'cod_collection',
            amountBdt: collectAmt,
            netEffectBdt: collectAmt,
            description: `COD collected via Seller Own Courier (${courierName})`,
            actorUid: auth.uid,
          });
          if (order.fulfillmentGroups.every((x) => x.codCollected || x.status === 'cancelled')) {
            order.paymentStatus = 'collected';
          }
        }
      }

      deps.appendGroupLifecycleEvent(grp, {
        status: nextStatus,
        note: note || `Dispatched via Seller's Own Courier (${courierName}) · Tracking #${trackingNumber}`,
        actorRole: isAdmin ? 'admin' : 'seller',
        actorUid: auth.uid,
        locationName: locationName || undefined,
        source: 'manual_scan',
        courierName,
        atMs: now,
      });

      deps.creditSellerEarningsIfEligible(store, order, grp, auth.uid);
      order.status = deps.recomputeParentOrderStatus(order);
      order.updatedAtMs = now;

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: isAdmin ? 'admin' : 'seller',
        action: `seller_own_courier_${nextStatus}`,
        targetType: 'shipment',
        targetId: grp.groupId,
        details: `${grp.sellerStoreName} own courier "${courierName}" (#${trackingNumber}) -> ${nextStatus}.`,
      });
      deps.saveStore(store);

      deps.safeNotify({
        targetUid: order.buyerUid,
        eventType: nextStatus === 'out_for_delivery' ? 'marketplace_out_for_delivery' : 'marketplace_order_status',
        title:
          nextStatus === 'out_for_delivery'
            ? `Out for Delivery · ${order.orderId}`
            : `Order ${nextStatus.replace(/_/g, ' ')} · ${order.orderId}`,
        message:
          nextStatus === 'out_for_delivery'
            ? 'Your NEXUS parcel is out for delivery! Your delivery agent may contact you shortly.'
            : `${grp.sellerStoreName} (${courierName} #${trackingNumber}): ${nextStatus.replace(/_/g, ' ')}.`,
        priority: nextStatus === 'out_for_delivery' || nextStatus === 'delivered' ? 'high' : 'normal',
        dedupeKey: `mkt_own_cour_${grp.groupId}_${nextStatus}_${Math.floor(now / 60000)}`,
      });

      res.json({ ok: true, group: grp });
    });
  });

  // ─── 3. DELIVERY ATTEMPT LOGGING & FAILURE / RETURN-TO-SELLER ──────────────
  app.post('/api/marketplace/delivery/orders/:groupId/attempt', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await deps.isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);

    const reasonCategory = (safeStr(req.body?.reasonCategory, 48) ||
      'customer_not_answering') as MarketplaceDeliveryAttemptReasonCategory;
    const validReasons = Object.keys(ATTEMPT_REASON_LABELS) as MarketplaceDeliveryAttemptReasonCategory[];
    const safeReasonCat: MarketplaceDeliveryAttemptReasonCategory = validReasons.includes(reasonCategory)
      ? reasonCategory
      : 'other';
    const notes = safeStr(req.body?.notes || req.body?.note, 360);
    const locationName = safeStr(req.body?.locationName, 140);
    const action = safeStr(req.body?.action, 40) || 'attempt'; // 'attempt' | 'reschedule' | 'final_failed' | 'return_to_seller'

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const located = findOrderAndGroup(store, req.params.groupId);
      if (!located) {
        res.status(404).json({ ok: false, error: 'Fulfillment package not found.' });
        return;
      }
      const { order, grp } = located;
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      const partner = Object.values(store.deliveryPartners).find((d) => d.uid === auth.uid && d.status === 'approved');
      const isSellerOwner = Boolean(seller && seller.sellerId === grp.sellerId);
      const isAssignedPartner = Boolean(partner && grp.assignedDeliveryPartnerId === partner.partnerId);

      if (!isAdmin && !isAssignedPartner && !(isSellerOwner && (grp.deliveryMethod === 'seller_delivery' || grp.deliveryMethod === 'sellers_own_courier'))) {
        res.status(403).json({ ok: false, error: 'Not authorized to record delivery attempt for this package.' });
        return;
      }
      if (['delivered', 'cancelled', 'refunded', 'returned_to_seller'].includes(grp.status)) {
        res.status(400).json({ ok: false, error: `Cannot log delivery attempt in "${grp.status}" status.` });
        return;
      }

      const now = Date.now();
      const attempts = Array.isArray(grp.deliveryAttempts) ? [...grp.deliveryAttempts] : [];
      const attemptNumber = attempts.length + 1;
      const reasonLabel = ATTEMPT_REASON_LABELS[safeReasonCat];

      let nextStatus: MarketplaceOrderStatus = 'customer_unavailable';
      if (action === 'reschedule' || safeReasonCat === 'customer_requested_reschedule') {
        nextStatus = 'rescheduled';
      } else if (action === 'final_failed') {
        nextStatus = 'failed_delivery';
      } else if (action === 'return_to_seller') {
        nextStatus = 'return_in_transit';
      }

      const record: MarketplaceDeliveryAttemptRecord = {
        id: `att_${crypto.randomBytes(4).toString('hex')}`,
        attemptNumber,
        reasonCategory: safeReasonCat,
        reasonLabel,
        notes: notes || undefined,
        agentName: grp.assignedDeliveryPartnerName || partner?.name || undefined,
        courierName: grp.courierName || undefined,
        statusAfterAttempt: nextStatus,
        attemptedAtMs: now,
        recordedByUid: auth.uid,
        recordedByRole: isAdmin ? 'admin' : partner ? 'delivery' : 'seller',
      };
      attempts.push(record);
      grp.deliveryAttempts = attempts;
      grp.deliveryAttemptCount = attempts.length;

      if (nextStatus === 'failed_delivery' || nextStatus === 'return_in_transit') {
        grp.returnToSellerReason = reasonLabel + (notes ? ` — ${notes}` : '');
        grp.returnToSellerInitiatedAtMs = grp.returnToSellerInitiatedAtMs || now;
        grp.liveLocationSharingActive = false;
      }

      const eventNote = `Delivery Attempt #${attemptNumber}: ${reasonLabel}${notes ? ` (${notes})` : ''}`;
      if (action === 'return_to_seller') {
        deps.appendGroupLifecycleEvent(grp, {
          status: 'failed_delivery',
          note: `${eventNote} — Delivery marked FAILED`,
          actorRole: isAdmin ? 'admin' : partner ? 'delivery' : 'seller',
          actorUid: auth.uid,
          locationName: locationName || undefined,
          source: 'manual_scan',
          courierName: grp.courierName,
          atMs: now,
        });
        deps.appendGroupLifecycleEvent(grp, {
          status: 'return_in_transit',
          note: `Return to seller initiated via ${grp.courierName || 'courier'}`,
          actorRole: isAdmin ? 'admin' : partner ? 'delivery' : 'seller',
          actorUid: auth.uid,
          locationName: locationName || undefined,
          source: 'manual_scan',
          courierName: grp.courierName,
          atMs: now + 1,
        });
      } else {
        deps.appendGroupLifecycleEvent(grp, {
          status: nextStatus,
          note: eventNote,
          actorRole: isAdmin ? 'admin' : partner ? 'delivery' : 'seller',
          actorUid: auth.uid,
          locationName: locationName || undefined,
          source: 'manual_scan',
          courierName: grp.courierName,
          atMs: now,
        });
      }

      if (partner && (nextStatus === 'failed_delivery' || nextStatus === 'customer_unavailable')) {
        partner.failedDeliveries += 1;
        partner.updatedAtMs = now;
      }

      order.status = deps.recomputeParentOrderStatus(order);
      order.updatedAtMs = now;

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: isAdmin ? 'admin' : partner ? 'delivery' : 'seller',
        action: `delivery_attempt_${nextStatus}`,
        targetType: 'shipment',
        targetId: grp.groupId,
        details: `${eventNote} -> ${nextStatus}. Customer auto-block exemption preserved.`,
      });
      deps.saveStore(store);

      // Notify Buyer with helpful non-punitive message
      deps.safeNotify({
        targetUid: order.buyerUid,
        eventType: nextStatus === 'failed_delivery' || nextStatus === 'return_in_transit' ? 'marketplace_delivery_failed' : 'marketplace_delivery_attempt',
        title:
          nextStatus === 'failed_delivery' || nextStatus === 'return_in_transit'
            ? `Delivery Failed · ${order.orderId}`
            : `Delivery Attempt #${attemptNumber} · ${order.orderId}`,
        message:
          nextStatus === 'failed_delivery' || nextStatus === 'return_in_transit'
            ? `Parcel delivery failed (${reasonLabel}) and is returning to ${grp.sellerStoreName}. Contact support for assistance.`
            : `${reasonLabel}. Open Track Order to request a rescheduled delivery or update delivery instructions.`,
        priority: 'high',
        dedupeKey: `mkt_att_${grp.groupId}_${attemptNumber}_${nextStatus}`,
      });

      // Notify Seller & Admin on failed delivery / return
      if (nextStatus === 'failed_delivery' || nextStatus === 'return_in_transit') {
        deps.safeNotify({
          targetUid: grp.sellerOwnerUid,
          eventType: 'marketplace_seller_return_transit',
          title: `Parcel Returning to Store · ${order.orderId}`,
          message: `Delivery failed (${reasonLabel}). Parcel ${grp.trackingNumber || grp.groupId} is returning to you; confirm receipt once handed back.`,
          priority: 'high',
          dedupeKey: `mkt_ret_sel_fail_${grp.groupId}_${attemptNumber}`,
        });
      }

      res.json({ ok: true, attempt: record, group: grp });
    });
  });

  // ─── 4. BUYER RESCHEDULE & DELIVERY INSTRUCTIONS UPDATE ───────────────────
  app.post('/api/marketplace/orders/:orderId/groups/:groupId/buyer-reschedule', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const preferredDateText = safeStr(req.body?.preferredDateText, 80);
    const note = safeStr(req.body?.note, 260);
    const updatedInstructions = safeStr(req.body?.deliveryInstructions, 300);

    if (!preferredDateText && !updatedInstructions && !note) {
      res.status(400).json({ ok: false, error: 'Provide a preferred delivery date/slot or updated instructions.' });
      return;
    }

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const order = store.orders[req.params.orderId];
      if (!order || order.buyerUid !== auth.uid) {
        res.status(404).json({ ok: false, error: 'Order not found.' });
        return;
      }
      const grp = order.fulfillmentGroups.find((g) => g.groupId === req.params.groupId);
      if (!grp) {
        res.status(404).json({ ok: false, error: 'Order package not found.' });
        return;
      }
      if (['delivered', 'cancelled', 'refunded', 'returned_to_seller'].includes(grp.status)) {
        res.status(400).json({ ok: false, error: `Cannot reschedule package in "${grp.status}" status.` });
        return;
      }

      const now = Date.now();
      const reqItem: MarketplaceCustomerRescheduleRequest = {
        id: `res_${crypto.randomBytes(4).toString('hex')}`,
        preferredDateText: preferredDateText || 'Next available delivery window',
        note: note || 'Buyer requested rescheduled delivery.',
        updatedInstructions: updatedInstructions || undefined,
        requestedAtMs: now,
        requestedByUid: auth.uid,
      };
      grp.customerRescheduleRequests = [...(grp.customerRescheduleRequests || []), reqItem];
      if (updatedInstructions) {
        order.shippingAddress.deliveryInstructions = updatedInstructions;
      }

      const shouldTransition = ['customer_unavailable', 'address_issue', 'out_for_delivery', 'failed_delivery'].includes(
        grp.status
      );
      if (shouldTransition) {
        deps.appendGroupLifecycleEvent(grp, {
          status: 'rescheduled',
          note: `Buyer reschedule requested (${reqItem.preferredDateText})${updatedInstructions ? ` · Note: ${updatedInstructions}` : ''}`,
          actorRole: 'buyer',
          actorUid: auth.uid,
          source: 'system',
          courierName: grp.courierName,
          atMs: now,
        });
      } else {
        grp.trackingEvents.push({
          status: grp.status,
          note: `Buyer updated delivery preference (${reqItem.preferredDateText})${updatedInstructions ? ` · Instructions: ${updatedInstructions}` : ''}`,
          actorRole: 'buyer',
          actorUid: auth.uid,
          source: 'system',
          courierName: grp.courierName,
          timestampMs: now,
        });
      }

      order.status = deps.recomputeParentOrderStatus(order);
      order.updatedAtMs = now;
      grp.updatedAtMs = now;
      deps.saveStore(store);

      deps.safeNotify({
        targetUid: grp.sellerOwnerUid,
        eventType: 'marketplace_buyer_reschedule',
        title: `Reschedule Request · ${order.orderId}`,
        message: `Buyer requested delivery on "${reqItem.preferredDateText}". ${updatedInstructions ? `Instructions: ${updatedInstructions}` : ''}`.trim(),
        priority: 'high',
        dedupeKey: `mkt_resched_${grp.groupId}_${reqItem.id}`,
      });
      if (grp.assignedDeliveryPartnerId) {
        const dp = store.deliveryPartners[grp.assignedDeliveryPartnerId];
        if (dp?.uid) {
          deps.safeNotify({
            targetUid: dp.uid,
            eventType: 'marketplace_buyer_reschedule',
            title: `Delivery Rescheduled · ${order.orderId}`,
            message: `Customer asked for "${reqItem.preferredDateText}". ${updatedInstructions || note}`,
            priority: 'high',
            dedupeKey: `mkt_dp_resched_${grp.groupId}_${reqItem.id}`,
          });
        }
      }

      res.json({ ok: true, rescheduleRequest: reqItem, group: grp });
    });
  });

  // ─── 5. SELLER CONFIRMS RETURNED PARCEL RECEIPT ────────────────────────────
  app.post('/api/marketplace/seller/orders/:groupId/confirm-return-receipt', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const isAdmin = await deps.isAuthorizedAdmin(auth.uid, auth.email, auth.idToken);
    const notes = safeStr(req.body?.notes || req.body?.note, 360) || 'Seller inspected and confirmed parcel return receipt.';
    const rawPhotos = Array.isArray(req.body?.proofPhotos) ? req.body.proofPhotos : [];
    const proofPhotos = rawPhotos
      .slice(0, 4)
      .map((u: unknown) => safeStr(u, 900_000))
      .filter((u: string) => isSafePhotoUrl(u));

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      if (!seller && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Seller account required.' });
        return;
      }
      const located = findOrderAndGroup(store, req.params.groupId);
      if (!located || (!isAdmin && located.grp.sellerId !== seller?.sellerId)) {
        res.status(404).json({ ok: false, error: 'Fulfillment package not found.' });
        return;
      }
      const { order, grp } = located;
      if (grp.status === 'returned_to_seller' && grp.returnToSellerConfirmedAtMs) {
        res.status(409).json({ ok: false, error: 'Return receipt was already confirmed for this parcel.' });
        return;
      }
      if (!['failed_delivery', 'return_in_transit', 'returned', 'return_approved'].includes(grp.status)) {
        res.status(400).json({
          ok: false,
          error: `Parcel must be in failed delivery or return transit before confirming seller receipt (current: ${grp.status}).`,
        });
        return;
      }

      const now = Date.now();
      const shouldRestoreStock = !grp.returnToSellerConfirmedAtMs;
      grp.returnToSellerConfirmedAtMs = now;
      grp.returnToSellerConfirmedByUid = auth.uid;
      grp.returnToSellerNotes = notes;
      if (proofPhotos.length > 0) grp.returnToSellerProofPhotos = proofPhotos;

      if (shouldRestoreStock) {
        deps.restoreGroupStock(store, grp);
      }

      deps.appendGroupLifecycleEvent(grp, {
        status: 'returned_to_seller',
        note: `Returned to Seller confirmed: ${notes}`,
        actorRole: isAdmin ? 'admin' : 'seller',
        actorUid: auth.uid,
        source: 'manual_scan',
        courierName: grp.courierName,
        atMs: now,
      });

      deps.syncOrderCommissionLifecycle(store, order, grp, auth.uid);
      order.status = deps.recomputeParentOrderStatus(order);
      order.updatedAtMs = now;

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: isAdmin ? 'admin' : 'seller',
        action: 'seller_return_receipt_confirmed',
        targetType: 'shipment',
        targetId: grp.groupId,
        details: `Confirmed return parcel ${grp.groupId} received back by ${grp.sellerStoreName}. Stock restored cleanly.`,
      });
      deps.saveStore(store);

      deps.safeNotify({
        targetUid: order.buyerUid,
        eventType: 'marketplace_returned_to_seller',
        title: `Returned to Seller · ${order.orderId}`,
        message: `${grp.sellerStoreName} confirmed receipt of the returned parcel (${grp.trackingNumber || grp.groupId}).`,
        dedupeKey: `mkt_ret_rcpt_${grp.groupId}`,
      });

      res.json({ ok: true, group: grp });
    });
  });

  // ─── 6. ADMIN DELIVERY CONTROL PANEL & COD SETTLEMENT ─────────────────────
  app.get('/api/marketplace/admin/delivery-control', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const statusFilter = safeStr(req.query.status, 36).toLowerCase();
    const courierFilter = safeStr(req.query.courier, 60).toLowerCase();
    const q = safeStr(req.query.q, 80).toLowerCase();
    const store = deps.loadStore();

    const kpis = {
      totalShipments: 0,
      pendingPickup: 0,
      pickedUp: 0,
      inTransit: 0,
      outForDelivery: 0,
      delivered: 0,
      deliveryFailed: 0,
      returnInTransit: 0,
      returnedToSeller: 0,
      cancelled: 0,
      codPendingCollectionBdt: 0,
      codCollectedBdt: 0,
      courierSettledBdt: 0,
      courierUnsettledBdt: 0,
    };

    const allShipments: Array<{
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
    }> = [];

    for (const order of Object.values(store.orders || {})) {
      for (const grp of order.fulfillmentGroups || []) {
        kpis.totalShipments += 1;
        const st = grp.status;
        if (['confirmed', 'processing', 'packaging', 'ready_to_ship', 'pickup_scheduled'].includes(st)) {
          kpis.pendingPickup += 1;
        } else if (st === 'picked_up' || st === 'shipped') {
          kpis.pickedUp += 1;
        } else if (['in_transit', 'arrived_sorting_center', 'departed_sorting_center', 'arrived_destination_hub', 'arrived_at_local_hub', 'rescheduled', 'customer_unavailable'].includes(st)) {
          kpis.inTransit += 1;
        } else if (st === 'out_for_delivery') {
          kpis.outForDelivery += 1;
        } else if (st === 'delivered' || st === 'payment_collected' || st === 'settlement_completed') {
          kpis.delivered += 1;
        } else if (st === 'failed_delivery') {
          kpis.deliveryFailed += 1;
        } else if (st === 'return_in_transit') {
          kpis.returnInTransit += 1;
        } else if (st === 'returned_to_seller' || st === 'returned') {
          kpis.returnedToSeller += 1;
        } else if (st === 'cancelled') {
          kpis.cancelled += 1;
        }

        const codExpected = order.paymentMethod === 'cod' ? roundMoney((grp.subtotalBdt || 0) + (grp.deliveryFeeBdt || 0)) : 0;
        if (codExpected > 0) {
          if (grp.codCollected) {
            kpis.codCollectedBdt = roundMoney(kpis.codCollectedBdt + codExpected);
            if (grp.codSettled || grp.courierSettlementStatus === 'settled') {
              kpis.courierSettledBdt = roundMoney(kpis.courierSettledBdt + (grp.courierRemittedBdt ?? codExpected));
            } else {
              kpis.courierUnsettledBdt = roundMoney(kpis.courierUnsettledBdt + codExpected);
            }
          } else if (!['cancelled', 'returned_to_seller', 'refunded'].includes(st)) {
            kpis.codPendingCollectionBdt = roundMoney(kpis.codPendingCollectionBdt + codExpected);
          }
        }

        allShipments.push({
          orderId: order.orderId,
          orderCode: order.orderCode,
          groupId: grp.groupId,
          buyerUid: order.buyerUid,
          buyerName: order.shippingAddress?.recipientName || order.buyerName,
          buyerPhone: order.shippingAddress?.phone || order.buyerPhone,
          shippingCity: order.shippingAddress?.city || '',
          shippingDivision: order.shippingAddress?.division || '',
          shippingAddressText: `${order.shippingAddress?.streetAddress || ''}, ${order.shippingAddress?.area || ''}, ${order.shippingAddress?.city || ''}`,
          sellerId: grp.sellerId,
          sellerStoreName: grp.sellerStoreName,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          status: st,
          deliveryMethod: grp.deliveryMethod,
          courierName: grp.courierName,
          courierProvider: grp.courierProvider,
          courierMode: grp.courierMode,
          trackingNumber: grp.trackingNumber,
          trackingUrl: grp.trackingUrl,
          assignedDeliveryPartnerName: grp.assignedDeliveryPartnerName || null,
          assignedDeliveryPartnerPhone: grp.assignedDeliveryPartnerPhone || null,
          deliveryAttemptCount: grp.deliveryAttempts?.length || grp.deliveryAttemptCount || 0,
          deliveryAttempts: grp.deliveryAttempts || [],
          customerRescheduleRequests: grp.customerRescheduleRequests || [],
          subtotalBdt: grp.subtotalBdt || 0,
          deliveryFeeBdt: grp.deliveryFeeBdt || 0,
          codAmountBdt: codExpected,
          codCollected: Boolean(grp.codCollected),
          codSettled: Boolean(grp.codSettled || grp.courierSettlementStatus === 'settled'),
          courierSettlementStatus: grp.courierSettlementStatus || (grp.codSettled ? 'settled' : grp.codCollected ? 'pending' : 'unsettled'),
          courierRemittanceRef: grp.courierRemittanceRef,
          courierRemittedBdt: grp.courierRemittedBdt,
          returnToSellerReason: grp.returnToSellerReason,
          returnToSellerConfirmedAtMs: grp.returnToSellerConfirmedAtMs || null,
          createdAtMs: order.createdAtMs,
          updatedAtMs: grp.updatedAtMs || order.updatedAtMs,
        });
      }
    }

    const filtered = allShipments
      .filter((s) => {
        if (statusFilter && statusFilter !== 'all') {
          if (statusFilter === 'failed_and_returns') {
            if (!['failed_delivery', 'return_in_transit', 'returned_to_seller', 'returned', 'customer_unavailable', 'rescheduled'].includes(s.status)) {
              return false;
            }
          } else if (statusFilter === 'cod_unsettled') {
            if (!(s.codAmountBdt > 0 && s.codCollected && !s.codSettled)) return false;
          } else if (s.status !== statusFilter) {
            return false;
          }
        }
        if (courierFilter && courierFilter !== 'all') {
          const cf = `${s.courierProvider || ''} ${s.courierName || ''}`.toLowerCase();
          if (!cf.includes(courierFilter)) return false;
        }
        if (q) {
          const hay = `${s.orderId} ${s.orderCode || ''} ${s.groupId} ${s.trackingNumber || ''} ${s.buyerName} ${s.buyerPhone || ''} ${s.sellerStoreName} ${s.courierName || ''} ${s.assignedDeliveryPartnerName || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

    res.json({
      ok: true,
      kpis,
      shipments: filtered.slice(0, 200),
      couriers: getMarketplaceCourierProviderStatuses(),
      config: {
        nexusCourierEnabled: store.config.nexusCourierEnabled !== false,
        sellersOwnCourierEnabled: store.config.sellersOwnCourierEnabled !== false,
        showDeliveryAgentContactToBuyer: store.config.showDeliveryAgentContactToBuyer !== false,
        hideDeliveryContactAfterCompletion: store.config.hideDeliveryContactAfterCompletion !== false,
      },
    });
  });

  app.post('/api/marketplace/admin/delivery-control/:groupId/settle-cod', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const reference = safeStr(req.body?.referenceNumber, 80);
    const amountRaw = Number(req.body?.remittedBdt ?? 0);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const located = findOrderAndGroup(store, req.params.groupId);
      if (!located) {
        res.status(404).json({ ok: false, error: 'Shipment package not found.' });
        return;
      }
      const { order, grp } = located;
      if (order.paymentMethod !== 'cod') {
        res.status(400).json({ ok: false, error: 'Only Cash on Delivery shipments require COD courier settlement.' });
        return;
      }
      if (!grp.codCollected) {
        res.status(400).json({ ok: false, error: 'COD has not been marked collected yet on this delivery.' });
        return;
      }
      if (grp.codSettled) {
        res.status(409).json({ ok: false, error: 'COD for this shipment is already settled.' });
        return;
      }
      const now = Date.now();
      const due = roundMoney((grp.subtotalBdt || 0) + (grp.deliveryFeeBdt || 0));
      const remittedBdt = Number.isFinite(amountRaw) && amountRaw > 0 ? roundMoney(amountRaw) : due;
      grp.codSettled = true;
      grp.courierSettlementStatus = 'settled';
      grp.courierRemittedBdt = remittedBdt;
      grp.courierRemittanceRef = reference || `COD-SET-${now.toString(36).toUpperCase()}`;
      grp.courierSettledAtMs = now;
      grp.updatedAtMs = now;

      deps.pushLedger(store, {
        sellerId: grp.sellerId,
        orderId: order.orderId,
        groupId: grp.groupId,
        type: 'cod_settlement',
        amountBdt: remittedBdt,
        netEffectBdt: remittedBdt,
        description: `Courier COD settled for ${grp.groupId} (${grp.courierName || 'Courier'}) · Ref: ${grp.courierRemittanceRef}`,
        actorUid: auth.uid,
      });
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'admin_courier_cod_settled',
        targetType: 'settlement',
        targetId: grp.groupId,
        details: `Settled ৳${remittedBdt} COD remittance (${grp.courierRemittanceRef}) for ${order.orderId}/${grp.groupId}.`,
      });
      deps.saveStore(store);

      res.json({ ok: true, group: grp });
    });
  });
}
