import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  Building2,
  CheckCircle2,
  Coins,
  Copy,
  CreditCard,
  Gift,
  Lock,
  MapPin,
  Minus,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Tag,
  TicketPercent,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { auth } from '../../firebase';
import type {
  MarketplaceAddress,
  MarketplaceCartItem,
  MarketplaceConfig,
  MarketplaceCurrency,
  MarketplaceGatewayStatus,
  MarketplaceOrder,
  MarketplacePaymentMethod,
  MarketplaceProduct,
} from '../../types/marketplace';
import {
  claimVoucherApi,
  fetchMyProtectionStatus,
  fetchVoucherCenter,
  formatMarketplacePrice,
  type MyProtectionStatusResponse,
  placeMarketplaceOrder,
  removeCartItemApi,
  updateCartQtyApi,
  validateCouponApi,
  type VoucherCenterItem,
} from '../../services/marketplaceService';
import { DarazVoucherTicket } from './DarazVoucherTicket';
import { MarketplaceOrderTrackerModal } from './MarketplaceOrderTrackerModal';
import { BuyerRestrictionNotice } from './BuyerRestrictionNotice';
import {
  completeWalletOnlyIntent,
  createPaymentProIntent,
  fetchBuyerWallet,
} from '../../services/paymentProService';

interface MarketplaceCartCheckoutProps {
  items: MarketplaceCartItem[];
  config: MarketplaceConfig;
  gateways: MarketplaceGatewayStatus[];
  currency: MarketplaceCurrency;
  savedAddresses: MarketplaceAddress[];
  defaultName: string;
  defaultEmail: string;
  coinsBalance?: number;
  claimedVoucherCodes?: string[];
  onVoucherClaimed?: (claimedCodes: string[]) => void;
  catalogProducts?: MarketplaceProduct[];
  initialGiftMode?: boolean;
  onCartChange: (items: MarketplaceCartItem[]) => void;
  onOrderComplete: (order: MarketplaceOrder) => void;
  onContinueShopping: () => void;
  onViewOrders?: () => void;
  onToast: (msg: string) => void;
}

const DIVISIONS = ['Dhaka', 'Chattogram', 'Sylhet', 'Rajshahi', 'Khulna', 'Barishal', 'Rangpur', 'Mymensingh'];

export const MarketplaceCartCheckout: React.FC<MarketplaceCartCheckoutProps> = ({
  items,
  config,
  gateways,
  currency,
  savedAddresses,
  defaultName,
  defaultEmail,
  coinsBalance = 0,
  claimedVoucherCodes = [],
  onVoucherClaimed,
  catalogProducts = [],
  initialGiftMode = false,
  onCartChange,
  onOrderComplete,
  onContinueShopping,
  onViewOrders,
  onToast,
}) => {
  const defaultGatewayId: MarketplacePaymentMethod = useMemo(() => {
    const enabled = gateways.filter((g) => g.enabledByAdmin);
    const cod = enabled.find((g) => g.id === 'cod');
    if (cod) return 'cod';
    const bkash = enabled.find((g) => g.id === 'bkash');
    if (bkash) return 'bkash';
    return (enabled[0]?.id || 'cod') as MarketplacePaymentMethod;
  }, [gateways]);

  const [step, setStep] = useState<'cart' | 'checkout' | 'payment' | 'receipt' | 'failed'>('cart');
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [failedPaymentMessage, setFailedPaymentMessage] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountBdt: number;
    title: string;
    scope?: string;
    appliesToDelivery?: boolean;
  } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [voucherDrawerOpen, setVoucherDrawerOpen] = useState(false);
  const [availableVouchers, setAvailableVouchers] = useState<VoucherCenterItem[]>([]);
  const [voucherServerOffsetMs, setVoucherServerOffsetMs] = useState(0);
  const [claimingCode, setClaimingCode] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<MarketplacePaymentMethod>(defaultGatewayId);
  const [externalTxId, setExternalTxId] = useState('');
  const [senderAccount, setSenderAccount] = useState('');
  const [proofNote, setProofNote] = useState('');

  // Pro Max Checkout Options
  const [useCoins, setUseCoins] = useState(false);
  const [walletAvailableBdt, setWalletAvailableBdt] = useState(0);
  const [useWalletBalance, setUseWalletBalance] = useState(false);
  const [isGift, setIsGift] = useState(initialGiftMode);
  const [giftRecipientName, setGiftRecipientName] = useState('');
  const [giftRecipientPhone, setGiftRecipientPhone] = useState('');
  const [giftMessage, setGiftMessage] = useState('');
  const [giftWrapping, setGiftWrapping] = useState(false);
  const [affiliateRefCode, setAffiliateRefCode] = useState(() => {
    try {
      return localStorage.getItem('nx_mkt_ref_code') || '';
    } catch {
      return '';
    }
  });

  const [protectionStatus, setProtectionStatus] = useState<MyProtectionStatusResponse | null>(null);
  const [selectedAddrId, setSelectedAddrId] = useState<string>(savedAddresses[0]?.id || 'new');
  const [addr, setAddr] = useState<MarketplaceAddress>(
    savedAddresses[0] || {
      id: 'new',
      label: 'Home',
      recipientName: defaultName,
      phone: '',
      whatsappNumber: '',
      messengerLink: '',
      email: defaultEmail,
      division: 'Dhaka',
      city: 'Dhaka',
      district: '',
      upazilaThana: '',
      area: '',
      streetAddress: '',
      postalCode: '',
      deliveryInstructions: '',
      country: 'Bangladesh',
      isDefault: true,
    }
  );
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [completedOrder, setCompletedOrder] = useState<MarketplaceOrder | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(items.map((i) => i.id))
  );
  const [mutatingCartId, setMutatingCartId] = useState<string | null>(null);

  // Auto-keep valid cart IDs selected (e.g. newly added items)
  React.useEffect(() => {
    setSelectedIds((prev) => {
      const validIds = new Set(items.map((i) => i.id));
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
      }
      if (next.size === 0 && items.length > 0 && prev.size === 0) {
        for (const id of validIds) next.add(id);
      }
      return next;
    });
  }, [items]);

  const activeItems = useMemo(
    () => items.filter((i) => selectedIds.has(i.id) && Boolean(i.productSnapshot)),
    [items, selectedIds]
  );

  const toggleItemSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleGroupSelected = (groupItemIds: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = groupItemIds.every((id) => next.has(id));
      for (const id of groupItemIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const allItemsSelected = items.length > 0 && items.every((i) => selectedIds.has(i.id));
  const toggleSelectAll = () => {
    if (allItemsSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(items.map((i) => i.id)));
  };

  const catalogMap = useMemo(() => {
    const m = new Map<string, MarketplaceProduct>();
    for (const p of catalogProducts) m.set(p.id, p);
    return m;
  }, [catalogProducts]);

  const groupedBySeller = useMemo(() => {
    const map = new Map<
      string,
      { sellerId: string; sellerName: string; items: MarketplaceCartItem[]; subtotal: number; deliveryFee: number }
    >();
    for (const item of items) {
      const snap = item.productSnapshot;
      if (!snap) continue;
      const existing = map.get(item.sellerId) || {
        sellerId: item.sellerId,
        sellerName: snap.sellerStoreName,
        items: [],
        subtotal: 0,
        deliveryFee: 0,
      };
      existing.items.push(item);
      existing.subtotal += snap.sellingPriceBdt * item.quantity;
      if (!snap.freeDeliveryEligible) {
        existing.deliveryFee = Math.max(existing.deliveryFee, snap.deliveryFeeBdt || config.defaultDeliveryFeeBdt);
      }
      map.set(item.sellerId, existing);
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      deliveryFee:
        config.freeDeliveryMinOrderBdt > 0 && g.subtotal >= config.freeDeliveryMinOrderBdt ? 0 : g.deliveryFee,
    }));
  }, [config.defaultDeliveryFeeBdt, config.freeDeliveryMinOrderBdt, items]);

  const selectedGroupedBySeller = useMemo(() => {
    const map = new Map<
      string,
      { sellerId: string; sellerName: string; items: MarketplaceCartItem[]; subtotal: number; deliveryFee: number }
    >();
    for (const item of activeItems) {
      const snap = item.productSnapshot;
      if (!snap) continue;
      const existing = map.get(item.sellerId) || {
        sellerId: item.sellerId,
        sellerName: snap.sellerStoreName,
        items: [],
        subtotal: 0,
        deliveryFee: 0,
      };
      existing.items.push(item);
      existing.subtotal += snap.sellingPriceBdt * item.quantity;
      if (!snap.freeDeliveryEligible) {
        existing.deliveryFee = Math.max(existing.deliveryFee, snap.deliveryFeeBdt || config.defaultDeliveryFeeBdt);
      }
      map.set(item.sellerId, existing);
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      deliveryFee:
        config.freeDeliveryMinOrderBdt > 0 && g.subtotal >= config.freeDeliveryMinOrderBdt ? 0 : g.deliveryFee,
    }));
  }, [activeItems, config.defaultDeliveryFeeBdt, config.freeDeliveryMinOrderBdt]);

  const buyMoreDiscount = useMemo(() => {
    let total = 0;
    for (const item of activeItems) {
      const prod = catalogMap.get(item.productId);
      const snap = item.productSnapshot;
      if (!prod || !snap || !prod.buyMoreTiers?.length || item.quantity < 2) continue;
      const matched = [...prod.buyMoreTiers]
        .filter((t) => t.minQty >= 2 && item.quantity >= t.minQty && t.discountPercent > 0)
        .sort((a, b) => b.minQty - a.minQty)[0];
      if (matched) {
        total += Math.round(((snap.sellingPriceBdt * item.quantity * Math.min(50, matched.discountPercent)) / 100) * 100) / 100;
      }
    }
    return total;
  }, [activeItems, catalogMap]);

  const itemsSubtotal = useMemo(() => selectedGroupedBySeller.reduce((s, g) => s + g.subtotal, 0), [selectedGroupedBySeller]);
  const deliveryTotal = useMemo(() => selectedGroupedBySeller.reduce((s, g) => s + g.deliveryFee, 0), [selectedGroupedBySeller]);
  const couponDiscount = appliedCoupon?.discountBdt || 0;
  const giftWrapFee = isGift && giftWrapping ? Math.max(0, Number(config.giftWrapFeeBdt ?? 50)) : 0;

  // Compute eligible NEXUS Coins redemption
  const coinValueBdt = Math.max(0.05, Number(config.coinValueBdt ?? 0.5));
  const maxCoinPct = Math.max(0, Math.min(80, Number(config.maxCoinCheckoutPercent ?? 20)));
  const maxRedeemableBdt = Math.max(
    0,
    ((itemsSubtotal - buyMoreDiscount - (appliedCoupon?.appliesToDelivery ? 0 : couponDiscount)) * maxCoinPct) / 100
  );
  const maxUsableCoins = Math.min(coinsBalance, Math.floor(maxRedeemableBdt / coinValueBdt));
  const coinsToUse =
    useCoins && config.coinsEnabled !== false && config.allowCoinCheckout !== false ? maxUsableCoins : 0;
  const coinsDiscount = Math.round(coinsToUse * coinValueBdt * 100) / 100;

  const grandTotal = Math.max(1, itemsSubtotal + deliveryTotal + giftWrapFee - buyMoreDiscount - couponDiscount - coinsDiscount);
  const walletAppliedBdt =
    useWalletBalance && walletAvailableBdt > 0
      ? Math.round(Math.min(walletAvailableBdt, grandTotal) * 100) / 100
      : 0;
  const remainingPayableBdt = Math.round(Math.max(0, grandTotal - walletAppliedBdt) * 100) / 100;
  const activeGateway = gateways.find((g) => g.id === paymentMethod);

  const loadProtection = () => {
    fetchMyProtectionStatus()
      .then((res) => {
        if (res?.ok) setProtectionStatus(res);
      })
      .catch(() => {});
  };

  useEffect(() => {
    let active = true;
    fetchBuyerWallet()
      .then((res) => {
        if (active && res?.wallet) {
          setWalletAvailableBdt(Math.max(0, Number(res.wallet.availableBalanceBdt || 0)));
        }
      })
      .catch(() => {
        // Guest or unauthenticated session — keep wallet balance 0 safely
      });
    fetchMyProtectionStatus()
      .then((res) => {
        if (active && res?.ok) setProtectionStatus(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleApplyCoupon = async (overrideCode?: string) => {
    setCouponError('');
    const codeToTry = (overrideCode || couponInput).trim();
    if (!codeToTry) return;
    setCouponInput(codeToTry.toUpperCase());
    try {
      if (activeItems.length === 0) {
        setCouponError('Please select at least one item first.');
        return;
      }
      const res = await validateCouponApi(
        codeToTry,
        activeItems.map((i) => ({ productId: i.productId, quantity: i.quantity }))
      );
      setAppliedCoupon({
        code: res.coupon.code,
        discountBdt: res.discountBdt,
        title: res.coupon.title,
        scope: res.coupon.scope,
        appliesToDelivery: Boolean(res.appliesToDelivery || res.coupon.scope === 'free_delivery'),
      });
      onToast(
        `${res.appliesToDelivery || res.coupon.scope === 'free_delivery' ? 'Free delivery voucher' : 'Coupon'} ${res.coupon.code} applied (-${formatMarketplacePrice(res.discountBdt, currency, config.exchangeRateUsdToBdt)}).`
      );
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof Error ? err.message : 'Invalid coupon.');
    }
  };

  const handleSubmitOrder = async () => {
    setOrderError('');
    const chosenAddr =
      selectedAddrId !== 'new' ? savedAddresses.find((a) => a.id === selectedAddrId) || addr : addr;
    if (!chosenAddr.recipientName.trim() || !chosenAddr.phone.trim() || !chosenAddr.streetAddress.trim()) {
      setOrderError('Please enter recipient name, phone number, and street address.');
      return;
    }
    if (isGift && (!giftRecipientName.trim() || giftRecipientPhone.trim().length < 7)) {
      setOrderError('Please provide the Gift Recipient Name and Phone number.');
      return;
    }
    if (activeGateway?.mode === 'api_ready_missing_creds') {
      setOrderError(
        `${activeGateway.label} requires merchant credentials on the server (${activeGateway.requiredEnvVars.join(', ')}). Choose bKash, Nagad, Rocket, Bank Transfer, or Cash on Delivery.`
      );
      return;
    }
    if (
      (paymentMethod === 'bkash' ||
        paymentMethod === 'nagad' ||
        paymentMethod === 'rocket' ||
        paymentMethod === 'bank_transfer' ||
        paymentMethod === 'internet_banking') &&
      activeGateway?.mode === 'manual_trx_review'
    ) {
      if (!externalTxId.trim() || externalTxId.trim().length < 5) {
        setOrderError(`Please enter your valid ${activeGateway.label} Transaction ID (TrxID / Bank Ref).`);
        return;
      }
    }

    if (activeItems.length === 0) {
      setOrderError('Please select at least one item to place your order.');
      return;
    }

    if (protectionStatus?.restricted) {
      setOrderError(
        protectionStatus.reason ||
          'Ordering is temporarily restricted on your account. Submit an appeal or continue browsing products.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await placeMarketplaceOrder({
        idempotencyKey,
        paymentMethod,
        currencyDisplay: currency,
        shippingAddress: {
          ...chosenAddr,
          email: chosenAddr.email || defaultEmail,
        },
        items: activeItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          selectedVariants: i.selectedVariants,
        })),
        couponCode: appliedCoupon?.code,
        coinsToUse: coinsToUse > 0 ? coinsToUse : undefined,
        isGift,
        giftDetails: isGift
          ? {
              recipientName: giftRecipientName.trim(),
              recipientPhone: giftRecipientPhone.trim(),
              message: giftMessage.trim() || undefined,
              giftWrapping,
            }
          : undefined,
        affiliateRefCode: affiliateRefCode.trim() || undefined,
        externalTxId: externalTxId.trim() || undefined,
        senderAccount: senderAccount.trim() || undefined,
        proofNote: proofNote.trim() || undefined,
        buyerAvatar: auth.currentUser?.photoURL || undefined,
        buyerWhatsapp: chosenAddr.whatsappNumber || undefined,
        buyerMessenger: chosenAddr.messengerLink || undefined,
      });
      if (walletAppliedBdt > 0) {
        const intentRes = await createPaymentProIntent({
          orderId: res.order.orderId,
          totalAmountBdt: res.order.grandTotalBdt,
          walletAmountBdt: walletAppliedBdt,
          gatewayMethod: paymentMethod,
          sellerId: activeItems[0]?.sellerId,
          idempotencyKey: `pp_${idempotencyKey}`,
        });
        if (intentRes.ok && intentRes.intent && intentRes.intent.remainingGatewayBdt === 0) {
          await completeWalletOnlyIntent(intentRes.intent.intentId);
        }
        if (intentRes.wallet) {
          setWalletAvailableBdt(intentRes.wallet.availableBalanceBdt);
        }
      }
      const purchasedIds = new Set(activeItems.map((i) => i.id));
      const remainingCart = items.filter((i) => !purchasedIds.has(i.id));
      setCompletedOrder(res.order);
      onCartChange(remainingCart);
      setSelectedIds(new Set(remainingCart.map((i) => i.id)));
      setAppliedCoupon(null);
      setCouponInput('');
      setUseCoins(false);
      setUseWalletBalance(false);
      setIdempotencyKey(`idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
      setStep('receipt');
      onOrderComplete(res.order);
    } catch (err) {
      const eObj = err as Error & { code?: string };
      const msg = err instanceof Error ? err.message : 'Payment could not be verified. Please try again.';
      setOrderError(msg);
      if (eObj?.code === 'BUYER_ORDER_RESTRICTED') {
        loadProtection();
        setStep('checkout');
      } else {
        setFailedPaymentMessage(msg);
        setStep('failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (step === 'failed') {
    return (
      <div className="mx-auto max-w-lg p-4 pb-28 md:p-6">
        <div className="overflow-hidden rounded-3xl border border-rose-500/30 bg-white shadow-xl dark:bg-[#111B21]">
          <div className="bg-gradient-to-b from-rose-950 via-[#1b1216] to-[#111B21] px-6 py-8 text-center text-white">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-500/20 ring-4 ring-rose-500/30">
              <XCircle className="h-10 w-10 text-rose-400" />
            </div>
            <h2 className="mt-4 font-[var(--font-display)] text-2xl font-extrabold">
              Payment Failed
            </h2>
            <p className="mt-1.5 text-xs text-rose-200/90">
              No duplicate order was created. Your cart items are still safely saved.
            </p>
          </div>
          <div className="space-y-4 p-6 text-center">
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
              {failedPaymentMessage || 'Please check your payment details and try again.'}
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  setOrderError('');
                  setStep('payment');
                }}
                className="flex-1 rounded-2xl bg-[#16A34A] px-4 py-3 text-sm font-bold text-white hover:bg-[#15803D]"
              >
                Try Again / Change Method
              </button>
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 dark:border-[#2A3942] dark:text-slate-200"
              >
                Back to Checkout
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'receipt' && completedOrder) {
    const isCod = completedOrder.paymentMethod === 'cod';
    const isPaid = completedOrder.paymentStatus === 'paid' || completedOrder.paymentStatus === 'collected';
    const isAwaitingVerify = completedOrder.paymentStatus === 'awaiting_verification';
    const txRef = completedOrder.paymentId || completedOrder.orderId;
    return (
      <div className="mx-auto max-w-lg p-4 pb-28 md:p-6">
        <div className="overflow-hidden rounded-3xl border border-emerald-500/30 bg-white shadow-xl dark:bg-[#111B21]">
          <div className="bg-gradient-to-b from-[#06281E] via-[#0B3E2E] to-[#081F19] px-6 py-8 text-center text-white">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#22C55E] shadow-[0_0_32px_rgba(34,197,94,0.45)]">
              <CheckCircle2 className="h-11 w-11 text-white" />
            </div>
            <h2 className="mt-4 font-[var(--font-display)] text-2xl font-extrabold">
              {isPaid
                ? 'Payment Successful!'
                : isCod
                  ? 'Order Placed Successfully!'
                  : 'Payment Submitted for Verification'}
            </h2>
            <p className="mt-1.5 text-xs text-emerald-100/90">
              {isPaid
                ? 'Your payment is verified and your order has been placed.'
                : isCod
                  ? 'Pay cash in Taka when your order arrives at your doorstep.'
                  : 'Your transaction ID has been recorded. Admin will verify it shortly.'}
            </p>
            <div className="mx-auto mt-5 max-w-xs rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-sm">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200">
                {isAwaitingVerify ? 'Order / Reference ID' : 'Order ID'}
              </p>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(completedOrder.orderId);
                  onToast('Order ID copied!');
                }}
                className="mt-1 inline-flex items-center gap-1.5 font-mono text-sm font-extrabold text-white"
              >
                {completedOrder.orderId} <Copy className="h-3.5 w-3.5 text-emerald-300" />
              </button>
              {txRef !== completedOrder.orderId && (
                <p className="mt-1 font-mono text-[10.5px] text-emerald-200/90">Tx: {txRef}</p>
              )}
            </div>
          </div>

          <div className="space-y-4 p-5 text-center">
            {completedOrder.isGift && (
              <p className="inline-flex items-center gap-1 rounded-full bg-pink-100 px-3 py-1 text-[11px] font-bold text-pink-700 dark:bg-pink-500/20 dark:text-pink-300">
                <Gift className="h-3.5 w-3.5" /> Gift Order for {completedOrder.giftDetails?.recipientName}
              </p>
            )}

            <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left text-xs dark:border-[#24323B] dark:bg-[#0B141A]">
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Method</span>
                <span className="font-bold uppercase text-slate-900 dark:text-white">
                  {completedOrder.paymentMethod.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Status</span>
                <span className={`font-bold capitalize ${isPaid ? 'text-emerald-600' : isAwaitingVerify ? 'text-amber-600' : 'text-sky-600'}`}>
                  {completedOrder.paymentStatus.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Items Subtotal</span>
                <span className="font-semibold tabular-nums">
                  {formatMarketplacePrice(completedOrder.itemsSubtotalBdt, currency, config.exchangeRateUsdToBdt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Delivery Fee</span>
                <span className="font-semibold tabular-nums">
                  {formatMarketplacePrice(completedOrder.deliveryFeeTotalBdt, currency, config.exchangeRateUsdToBdt)}
                </span>
              </div>
              {(completedOrder.bundleDiscountBdt || 0) > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-[#00D676]">
                  <span>Buy More Save More</span>
                  <span className="font-semibold tabular-nums">
                    -{formatMarketplacePrice(completedOrder.bundleDiscountBdt || 0, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              {completedOrder.couponDiscountBdt > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-[#00D676]">
                  <span>Voucher ({completedOrder.couponCode})</span>
                  <span className="font-semibold tabular-nums">
                    -{formatMarketplacePrice(completedOrder.couponDiscountBdt, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              {(completedOrder.coinDiscountBdt || 0) > 0 && (
                <div className="flex justify-between text-amber-600 dark:text-amber-300">
                  <span>NEXUS Coins ({completedOrder.coinsUsed})</span>
                  <span className="font-semibold tabular-nums">
                    -{formatMarketplacePrice(completedOrder.coinDiscountBdt || 0, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              {(completedOrder.giftWrapFeeBdt || 0) > 0 && (
                <div className="flex justify-between text-pink-600">
                  <span>Gift Wrapping</span>
                  <span className="font-semibold tabular-nums">
                    +{formatMarketplacePrice(completedOrder.giftWrapFeeBdt || 0, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold dark:border-[#24323B]">
                <span>Total Amount</span>
                <span className="tabular-nums text-emerald-700 dark:text-[#00D676]">
                  {formatMarketplacePrice(completedOrder.grandTotalBdt, currency, config.exchangeRateUsdToBdt)}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setTrackingOrderId(completedOrder.orderId)}
                className="w-full rounded-2xl bg-[#16A34A] px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-[#15803D]"
              >
                Track Order
              </button>
              <button
                type="button"
                onClick={() => (onViewOrders ? onViewOrders() : onContinueShopping())}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-5 py-3 text-sm font-bold text-slate-900 hover:bg-slate-100 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
              >
                {onViewOrders ? 'View Orders' : 'Continue Shopping'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Split into {completedOrder.fulfillmentGroups.length} seller fulfillment package(s).
            </p>
          </div>
        </div>
        {trackingOrderId && (
          <MarketplaceOrderTrackerModal
            orderId={trackingOrderId}
            onClose={() => setTrackingOrderId(null)}
            onToast={onToast}
          />
        )}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-md p-10 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-[#111B21]">
          <ShoppingBag className="h-8 w-8" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">Your cart is empty</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-[#8696A0]">
          Explore verified sellers and add products to check out across multiple stores in one place.
        </p>
        <button
          type="button"
          onClick={onContinueShopping}
          className="mt-5 rounded-2xl bg-[#F85606] px-6 py-2.5 text-sm font-bold text-white"
        >
          Browse Marketplace
        </button>
      </div>
    );
  }

  const manualMerchantDisplay =
    paymentMethod === 'bkash'
      ? config.bkashMerchantNumber
      : paymentMethod === 'nagad'
        ? config.nagadMerchantNumber
        : paymentMethod === 'rocket'
          ? config.rocketMerchantNumber
          : config.bankMerchantDetails;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 pb-28 md:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {(step === 'checkout' || step === 'payment') && (
            <button
              type="button"
              onClick={() => setStep(step === 'payment' ? 'checkout' : 'cart')}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-emerald-500 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
              aria-label="Go Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <h1 className="font-[var(--font-display)] text-xl font-bold text-slate-900 dark:text-white">
            {step === 'cart'
              ? `Shopping Cart (${items.length})`
              : step === 'checkout'
                ? 'Checkout'
                : 'Payment Method'}
          </h1>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-bold">
          <span className={step === 'cart' ? 'text-emerald-600' : 'text-slate-400'}>Cart</span>
          <span className="text-slate-300">/</span>
          <span className={step === 'checkout' ? 'text-emerald-600' : 'text-slate-400'}>Checkout</span>
          <span className="text-slate-300">/</span>
          <span className={step === 'payment' ? 'text-emerald-600' : 'text-slate-400'}>Payment</span>
        </div>
      </div>

      {protectionStatus && (
        <BuyerRestrictionNotice
          status={protectionStatus}
          compact
          onAppealSubmitted={loadProtection}
          onBrowseMarketplace={onContinueShopping}
          onToast={onToast}
        />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Column */}
        <div className="space-y-4 lg:col-span-8">
          {step === 'cart' ? (
            <>
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                  <input
                    type="checkbox"
                    checked={allItemsSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 accent-[#F85606]"
                  />
                  Select All ({items.length} items)
                </label>
                <span className="text-[11px] font-semibold text-[#F85606]">
                  {activeItems.length} selected
                </span>
              </div>
              {groupedBySeller.map((group) => {
                const groupIds = group.items.map((gi) => gi.id);
                const groupAllSelected = groupIds.every((id) => selectedIds.has(id));
                return (
              <div
                key={group.sellerId}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#24323B] dark:bg-[#111B21]"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs dark:border-[#202C33] dark:bg-[#0B141A]/60">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
                    <input
                      type="checkbox"
                      checked={groupAllSelected}
                      onChange={() => toggleGroupSelected(groupIds)}
                      className="h-4 w-4 accent-[#F85606]"
                    />
                    <Store className="h-4 w-4 text-[#00A859]" /> {group.sellerName}
                  </label>
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Truck className="h-3.5 w-3.5" />
                    {group.deliveryFee === 0
                      ? 'Free Delivery'
                      : formatMarketplacePrice(group.deliveryFee, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                  {group.items.map((item) => {
                    const snap = item.productSnapshot;
                    if (!snap) return null;
                    const checked = selectedIds.has(item.id);
                    return (
                      <div key={item.id} className="flex items-start gap-3 p-4">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItemSelected(item.id)}
                          aria-label={`Select ${snap.name}`}
                          className="mt-8 h-4 w-4 shrink-0 cursor-pointer accent-[#F85606]"
                        />
                        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-100 dark:bg-[#0B141A]">
                          {snap.image ? (
                            <img src={snap.image} alt={snap.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-sm font-bold text-[#00A859]/60">
                              {snap.name.slice(0, 2)}
                            </div>
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col justify-between">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{snap.name}</p>
                              {Object.keys(item.selectedVariants || {}).length > 0 && (
                                <p className="text-[11px] text-slate-500">
                                  {Object.entries(item.selectedVariants)
                                    .map(([k, v]) => `${k}: ${v}`)
                                    .join(' • ')}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={mutatingCartId === item.id}
                              onClick={async () => {
                                setMutatingCartId(item.id);
                                try {
                                  const res = await removeCartItemApi(item.id);
                                  onCartChange(res.items);
                                  onToast(`Removed "${snap.name}" from cart.`);
                                } catch (err) {
                                  onToast(err instanceof Error ? err.message : 'Unable to remove item.');
                                } finally {
                                  setMutatingCartId(null);
                                }
                              }}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <div className="tabular-nums">
                              <span className="text-sm font-bold text-emerald-700 dark:text-[#00D676]">
                                {formatMarketplacePrice(
                                  snap.sellingPriceBdt * item.quantity,
                                  currency,
                                  config.exchangeRateUsdToBdt
                                )}
                              </span>
                              {snap.discountPercent > 0 && (
                                <span className="ml-2 text-[11px] text-slate-400 line-through">
                                  {formatMarketplacePrice(
                                    snap.originalPriceBdt * item.quantity,
                                    currency,
                                    config.exchangeRateUsdToBdt
                                  )}
                                </span>
                              )}
                            </div>
                            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-[#2A3942]">
                              <button
                                type="button"
                                disabled={mutatingCartId === item.id}
                                onClick={async () => {
                                  setMutatingCartId(item.id);
                                  try {
                                    const res = await updateCartQtyApi(item.id, item.quantity - 1);
                                    onCartChange(res.items);
                                  } catch (err) {
                                    onToast(err instanceof Error ? err.message : 'Unable to update quantity.');
                                  } finally {
                                    setMutatingCartId(null);
                                  }
                                }}
                                className="p-1.5 text-slate-600 disabled:opacity-40 dark:text-slate-300"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-[2rem] text-center text-xs font-bold tabular-nums">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={mutatingCartId === item.id || item.quantity >= snap.stockQty}
                                onClick={async () => {
                                  setMutatingCartId(item.id);
                                  try {
                                    const res = await updateCartQtyApi(item.id, item.quantity + 1);
                                    onCartChange(res.items);
                                  } catch (err) {
                                    onToast(err instanceof Error ? err.message : 'Unable to update quantity.');
                                  } finally {
                                    setMutatingCartId(null);
                                  }
                                }}
                                className="p-1.5 text-slate-600 disabled:opacity-40 dark:text-slate-300"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
                );
              })}
            </>
          ) : (
            <div className="space-y-4">
              {/* Shipping Address */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <MapPin className="h-4 w-4 text-[#00A859]" /> Delivery Address
                </h2>
                {savedAddresses.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {savedAddresses.map((sa) => (
                      <button
                        key={sa.id}
                        type="button"
                        onClick={() => {
                          setSelectedAddrId(sa.id);
                          setAddr(sa);
                        }}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                          selectedAddrId === sa.id
                            ? 'border-[#00A859] bg-[#00A859]/15 text-emerald-800 dark:text-[#00D676]'
                            : 'border-slate-200 text-slate-600 dark:border-[#2A3942] dark:text-slate-300'
                        }`}
                      >
                        {sa.label} — {sa.city || sa.division}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSelectedAddrId('new')}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                        selectedAddrId === 'new'
                          ? 'border-[#00A859] bg-[#00A859]/15 text-emerald-800 dark:text-[#00D676]'
                          : 'border-slate-200 text-slate-600 dark:border-[#2A3942] dark:text-slate-300'
                      }`}
                    >
                      + New Address
                    </button>
                  </div>
                )}

                {selectedAddrId === 'new' && (
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      value={addr.recipientName}
                      onChange={(e) => setAddr((p) => ({ ...p, recipientName: e.target.value }))}
                      placeholder="Full recipient name *"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.phone}
                      onChange={(e) => setAddr((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="Phone number (e.g. 01XXXXXXXXX) *"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.email || ''}
                      onChange={(e) => setAddr((p) => ({ ...p, email: e.target.value }))}
                      placeholder="Email address (Optional)"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.whatsappNumber || ''}
                      onChange={(e) => setAddr((p) => ({ ...p, whatsappNumber: e.target.value }))}
                      placeholder="WhatsApp number (Optional)"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <select
                      value={addr.division}
                      onChange={(e) => setAddr((p) => ({ ...p, division: e.target.value, city: e.target.value }))}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    >
                      {DIVISIONS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <input
                      value={addr.district || ''}
                      onChange={(e) => setAddr((p) => ({ ...p, district: e.target.value }))}
                      placeholder="District"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.upazilaThana || ''}
                      onChange={(e) => setAddr((p) => ({ ...p, upazilaThana: e.target.value }))}
                      placeholder="Upazila / Thana"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.area}
                      onChange={(e) => setAddr((p) => ({ ...p, area: e.target.value }))}
                      placeholder="Area / Sector"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.postalCode || ''}
                      onChange={(e) => setAddr((p) => ({ ...p, postalCode: e.target.value }))}
                      placeholder="Postcode"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.messengerLink || ''}
                      onChange={(e) => setAddr((p) => ({ ...p, messengerLink: e.target.value }))}
                      placeholder="Facebook Messenger link (https://m.me/...)"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.streetAddress}
                      onChange={(e) => setAddr((p) => ({ ...p, streetAddress: e.target.value }))}
                      placeholder="House, road, landmark street address *"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs sm:col-span-2 dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={addr.deliveryInstructions || ''}
                      onChange={(e) => setAddr((p) => ({ ...p, deliveryInstructions: e.target.value }))}
                      placeholder="Delivery instructions for seller / courier (optional)"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs sm:col-span-2 dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                  </div>
                )}
              </div>

              {/* Send as Gift Option */}
              {config.giftCenterEnabled !== false && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <Gift className="h-4 w-4 text-pink-600" /> Send This Order as a Gift
                    </span>
                    <input
                      type="checkbox"
                      checked={isGift}
                      onChange={(e) => setIsGift(e.target.checked)}
                      className="h-4 w-4 accent-pink-600"
                    />
                  </label>
                  {isGift && (
                    <div className="mt-3 space-y-2.5 rounded-2xl border border-pink-200/80 bg-pink-50/50 p-3.5 text-xs dark:border-pink-500/20 dark:bg-[#0B141A]">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          value={giftRecipientName}
                          onChange={(e) => setGiftRecipientName(e.target.value)}
                          placeholder="Gift Recipient Name *"
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#111B21]"
                        />
                        <input
                          value={giftRecipientPhone}
                          onChange={(e) => setGiftRecipientPhone(e.target.value)}
                          placeholder="Recipient Phone (masked from seller) *"
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#111B21]"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={giftMessage}
                        onChange={(e) => setGiftMessage(e.target.value)}
                        placeholder="Gift card message (optional)"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#111B21]"
                      />
                      <label className="flex items-center gap-2 font-semibold text-pink-700 dark:text-pink-300">
                        <input
                          type="checkbox"
                          checked={giftWrapping}
                          onChange={(e) => setGiftWrapping(e.target.checked)}
                        />
                        Add Premium Gift Wrapping (+৳{config.giftWrapFeeBdt ?? 50})
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* Selected Order Items Preview on Checkout Step */}
              {step === 'checkout' && (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <Store className="h-4 w-4 text-[#00A859]" /> Order Items ({activeItems.length})
                  </h2>
                  {selectedGroupedBySeller.map((group) => (
                    <div key={group.sellerId} className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                      <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {group.sellerName} • Delivery:{' '}
                        {group.deliveryFee === 0
                          ? 'Free'
                          : formatMarketplacePrice(group.deliveryFee, currency, config.exchangeRateUsdToBdt)}
                      </p>
                      {group.items.map((item) => {
                        const snap = item.productSnapshot!;
                        const varStr = Object.entries(item.selectedVariants || {})
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' · ');
                        return (
                          <div key={item.id} className="flex items-center gap-3">
                            {snap.image ? (
                              <img
                                src={snap.image}
                                alt={snap.name}
                                referrerPolicy="no-referrer"
                                className="h-14 w-14 shrink-0 rounded-xl object-cover"
                              />
                            ) : (
                              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-400">
                                <ShoppingBag className="h-5 w-5" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{snap.name}</p>
                              {varStr && <p className="text-[10.5px] text-slate-500">{varStr}</p>}
                              <p className="mt-0.5 text-xs font-extrabold text-[#16A34A] tabular-nums">
                                {formatMarketplacePrice(snap.sellingPriceBdt, currency, config.exchangeRateUsdToBdt)}{' '}
                                <span className="font-semibold text-slate-500">× {item.quantity}</span>
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}

              {/* Real Taka Payment Method Selector (Dedicated Payment Step matching blueprint) */}
              {step === 'payment' && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <CreditCard className="h-4 w-4 text-[#00A859]" /> Choose Payment Method
                  </h2>
                  <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-[#00D676]">
                    Secure Payment
                  </span>
                </div>

                <div className="mt-3.5 space-y-2.5">
                  {gateways
                    .filter((g) => g.enabledByAdmin)
                    .map((g) => {
                      const active = paymentMethod === g.id;
                      const blocked = g.mode === 'api_ready_missing_creds';
                      const MethodIcon =
                        g.id === 'cod'
                          ? Banknote
                          : g.id === 'bkash' || g.id === 'nagad' || g.id === 'rocket'
                            ? Smartphone
                            : g.id === 'internet_banking' || g.id === 'bank_transfer'
                              ? Building2
                              : CreditCard;
                      const iconColor =
                        g.id === 'bkash'
                          ? 'bg-[#E2136F]/15 text-[#E2136F]'
                          : g.id === 'nagad'
                            ? 'bg-[#EC1C24]/15 text-[#EC1C24]'
                            : g.id === 'rocket'
                              ? 'bg-[#8C349B]/15 text-[#8C349B]'
                              : g.id === 'cod'
                                ? 'bg-emerald-500/15 text-emerald-600'
                                : 'bg-sky-500/15 text-sky-600';
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setPaymentMethod(g.id)}
                          className={`flex w-full items-center gap-3.5 rounded-2xl border p-3.5 text-left transition ${
                            active
                              ? 'border-[#16A34A] bg-emerald-50/70 ring-2 ring-[#16A34A]/20 dark:bg-emerald-500/10'
                              : 'border-slate-200 hover:border-slate-300 dark:border-[#2A3942] dark:bg-[#0B141A]'
                          }`}
                        >
                          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconColor}`}>
                            <MethodIcon className="h-5 w-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                                {g.label}
                              </span>
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wider ${
                                  blocked
                                    ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                    : g.mode === 'manual_trx_review'
                                      ? 'bg-orange-500/10 text-[#F85606]'
                                      : 'bg-emerald-500/10 text-emerald-700 dark:text-[#00D676]'
                                }`}
                              >
                                {blocked
                                  ? 'Needs Setup'
                                  : g.mode === 'manual_trx_review'
                                    ? 'TrxID Verify'
                                    : g.id === 'cod'
                                      ? 'Pay on Delivery'
                                      : 'Live Gateway'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">{g.note}</p>
                          </div>
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                              active ? 'border-[#16A34A]' : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {active && <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A]" />}
                          </span>
                        </button>
                      );
                    })}
                </div>

                {/* Manual TrxID Verification for bKash / Nagad / Rocket / Bank Transfer / Internet Banking */}
                {(paymentMethod === 'bkash' ||
                  paymentMethod === 'nagad' ||
                  paymentMethod === 'rocket' ||
                  paymentMethod === 'bank_transfer' ||
                  paymentMethod === 'internet_banking') &&
                  activeGateway?.mode === 'manual_trx_review' && (
                    <div className="mt-5 space-y-3 rounded-2xl border border-orange-400/40 bg-orange-50/60 p-4 text-xs dark:border-orange-500/30 dark:bg-[#181F25]">
                      <div className="flex items-center justify-between border-b border-orange-200 pb-2.5 dark:border-[#2A3942]">
                        <div>
                          <p className="font-extrabold text-slate-900 dark:text-white">
                            Step-by-Step Payment Instructions ({activeGateway.label})
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                            Send exact order total via Send Money / Merchant Payment
                          </p>
                        </div>
                        {manualMerchantDisplay && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(manualMerchantDisplay);
                              onToast(`${activeGateway.label} merchant number copied!`);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#F85606] px-3 py-1.5 text-[11px] font-bold text-white shadow hover:bg-[#e04d05]"
                          >
                            Copy Number <Copy className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                        <p>1. Open your {activeGateway.label} App or banking portal.</p>
                        <p>
                          2. Select <strong>Send Money / Payment</strong> to official merchant:{' '}
                          <strong className="font-mono text-base text-[#F85606]">
                            {manualMerchantDisplay || 'Not set by Admin yet'}
                          </strong>
                        </p>
                        <p>3. Enter your sender account and Transaction ID (TrxID) below for verification.</p>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                        <input
                          value={senderAccount}
                          onChange={(e) => setSenderAccount(e.target.value)}
                          placeholder={`Your ${activeGateway.label} account/number`}
                          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
                        />
                        <input
                          value={externalTxId}
                          onChange={(e) => setExternalTxId(e.target.value)}
                          placeholder={`Enter ${activeGateway.label} TrxID *`}
                          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs font-bold text-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                      </div>
                      <input
                        value={proofNote}
                        onChange={(e) => setProofNote(e.target.value)}
                        placeholder="Optional payment reference note"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
                      />
                    </div>
                  )}

                {activeGateway?.mode === 'api_ready_missing_creds' && (
                  <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-bold">Merchant credentials required</p>
                      <p className="mt-0.5">
                        This gateway is wired for server-side verification, but requires:{' '}
                        <span className="font-mono">{activeGateway.requiredEnvVars.join(', ')}</span>.
                      </p>
                    </div>
                  </div>
                )}
              </div>
              )}
            </div>
          )}
        </div>

        {/* Summary Sidebar */}
        <div className="lg:col-span-4">
          <div className="sticky top-4 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Order Summary</h2>

            {/* Daraz-style Voucher Picker Trigger */}
            <button
              type="button"
              onClick={async () => {
                setVoucherDrawerOpen(true);
                try {
                  const res = await fetchVoucherCenter();
                  if (typeof res.serverTimeMs === 'number' && res.serverTimeMs > 0) {
                    setVoucherServerOffsetMs(res.serverTimeMs - Date.now());
                  }
                  const claimedSet = new Set(
                    [...claimedVoucherCodes, ...(res.claimedCodes || [])].map((c) => c.toUpperCase())
                  );
                  setAvailableVouchers(
                    (res.vouchers || []).map((v) => ({
                      ...v,
                      claimed: Boolean(v.claimed) || claimedSet.has(v.code.toUpperCase()),
                    }))
                  );
                  if (res.claimedCodes) onVoucherClaimed?.(res.claimedCodes);
                } catch {
                  // silently keep previous
                }
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-[#F85606]/60 bg-orange-50/70 px-3 py-2.5 text-left text-xs font-bold text-[#F85606] transition hover:bg-orange-50 dark:bg-[#F85606]/10"
            >
              <span className="inline-flex items-center gap-2">
                <TicketPercent className="h-4 w-4" />
                <span>
                  {appliedCoupon
                    ? `Voucher Applied: ${appliedCoupon.code}`
                    : claimedVoucherCodes.length > 0
                      ? `Select Voucher (${claimedVoucherCodes.length} collected)`
                      : 'Browse & Collect Vouchers'}
                </span>
              </span>
              <span className="text-[11px] underline">View</span>
            </button>

            {/* Coupon Input */}
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Coupon / Voucher code"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs font-mono dark:border-[#2A3942] dark:bg-[#0B141A]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleApplyCoupon()}
                  className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white dark:bg-[#202C33]"
                >
                  Apply
                </button>
              </div>
              {couponError && <p className="text-[11px] text-rose-500">{couponError}</p>}
              {appliedCoupon && (
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-700 dark:text-[#00D676]">
                  <span>
                    {appliedCoupon.code} ({appliedCoupon.appliesToDelivery ? 'Free Delivery' : appliedCoupon.title}) -
                    {formatMarketplacePrice(appliedCoupon.discountBdt, currency, config.exchangeRateUsdToBdt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponInput('');
                    }}
                    className="text-[10px] font-bold text-rose-500 underline"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>

            {/* NEXUS Coins Redemption */}
            {config.coinsEnabled !== false && config.allowCoinCheckout !== false && coinsBalance > 0 && (
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-500/30 dark:bg-amber-500/10">
                <div className="flex items-center gap-2">
                  <Coins className="h-4 w-4 text-amber-500" />
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">Redeem {maxUsableCoins} NEXUS Coins</p>
                    <p className="text-[10px] text-slate-500">
                      Save ৳{Math.round(maxUsableCoins * coinValueBdt)} (Balance: {coinsBalance})
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={useCoins}
                  onChange={(e) => setUseCoins(e.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
            )}

            {/* NEXUS Wallet Mixed Payment Toggle */}
            {walletAvailableBdt > 0 && (
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-emerald-300/60 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-500/30 dark:bg-emerald-500/10">
                <div>
                  <p className="font-bold text-emerald-900 dark:text-emerald-200">
                    Use NEXUS Wallet Balance (৳{walletAvailableBdt.toFixed(2)})
                  </p>
                  <p className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">
                    {useWalletBalance
                      ? `Wallet ৳${walletAppliedBdt.toFixed(2)} + Remaining ৳${remainingPayableBdt.toFixed(2)}`
                      : 'Combine wallet with COD, bKash, Nagad, or Card'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={useWalletBalance}
                  onChange={(e) => setUseWalletBalance(e.target.checked)}
                  className="h-4 w-4 accent-emerald-600"
                />
              </label>
            )}

            {/* Affiliate Ref Code */}
            <div className="flex items-center gap-2">
              <Share2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                value={affiliateRefCode}
                onChange={(e) => setAffiliateRefCode(e.target.value.toUpperCase())}
                placeholder="Affiliate Referral Code (Optional)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-mono dark:border-[#2A3942] dark:bg-[#0B141A]"
              />
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-[#202C33]">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-[#8696A0]">Subtotal ({activeItems.length} selected)</span>
                <span className="font-semibold tabular-nums">
                  {formatMarketplacePrice(itemsSubtotal, currency, config.exchangeRateUsdToBdt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-[#8696A0]">Delivery ({selectedGroupedBySeller.length} pkg)</span>
                <span className="font-semibold tabular-nums">
                  {formatMarketplacePrice(deliveryTotal, currency, config.exchangeRateUsdToBdt)}
                </span>
              </div>
              {buyMoreDiscount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-[#00D676]">
                  <span>Buy More Save More</span>
                  <span className="font-semibold tabular-nums">
                    -{formatMarketplacePrice(buyMoreDiscount, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              {couponDiscount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-[#00D676]">
                  <span>
                    {appliedCoupon?.appliesToDelivery
                      ? `Delivery Discount (${appliedCoupon.code})`
                      : `Voucher Discount${appliedCoupon?.code ? ` (${appliedCoupon.code})` : ''}`}
                  </span>
                  <span className="font-semibold tabular-nums">
                    -{formatMarketplacePrice(couponDiscount, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              {coinsDiscount > 0 && (
                <div className="flex justify-between text-amber-600 dark:text-amber-300">
                  <span>NEXUS Coins ({coinsToUse})</span>
                  <span className="font-semibold tabular-nums">
                    -{formatMarketplacePrice(coinsDiscount, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              {giftWrapFee > 0 && (
                <div className="flex justify-between text-pink-600">
                  <span>Gift Wrapping</span>
                  <span className="font-semibold tabular-nums">
                    +{formatMarketplacePrice(giftWrapFee, currency, config.exchangeRateUsdToBdt)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-extrabold dark:border-[#24323B]">
                <span>Total</span>
                <span className="tabular-nums text-emerald-700 dark:text-[#00D676]">
                  {formatMarketplacePrice(grandTotal, currency, config.exchangeRateUsdToBdt)}
                </span>
              </div>
              {currency === 'BDT' && (
                <p className="text-right text-[11px] tabular-nums text-slate-400">
                  ≈ {formatMarketplacePrice(grandTotal, 'USD', config.exchangeRateUsdToBdt)} USD
                </p>
              )}
            </div>

            {orderError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
                {orderError}
              </div>
            )}

            {step === 'cart' ? (
              <button
                type="button"
                disabled={activeItems.length === 0 || Boolean(protectionStatus?.restricted)}
                onClick={() => setStep('checkout')}
                className="w-full rounded-2xl bg-[#16A34A] px-4 py-3 text-sm font-bold text-white shadow-[0_8px_20px_rgba(22,163,74,0.28)] hover:bg-[#15803D] disabled:opacity-50"
              >
                {protectionStatus?.restricted ? 'Ordering Restricted' : `Proceed to Checkout (${activeItems.length})`}
              </button>
            ) : step === 'checkout' ? (
              <button
                type="button"
                disabled={activeItems.length === 0 || Boolean(protectionStatus?.restricted)}
                onClick={() => {
                  setOrderError('');
                  const chosenAddr =
                    selectedAddrId !== 'new' ? savedAddresses.find((a) => a.id === selectedAddrId) || addr : addr;
                  if (!chosenAddr.recipientName.trim() || !chosenAddr.phone.trim() || !chosenAddr.streetAddress.trim()) {
                    setOrderError('Please enter recipient name, phone number, and street address.');
                    return;
                  }
                  if (isGift && (!giftRecipientName.trim() || giftRecipientPhone.trim().length < 7)) {
                    setOrderError('Please provide the Gift Recipient Name and Phone number.');
                    return;
                  }
                  setStep('payment');
                }}
                className="w-full rounded-2xl bg-[#16A34A] px-4 py-3 text-sm font-bold text-white shadow-[0_8px_20px_rgba(22,163,74,0.28)] hover:bg-[#15803D] disabled:opacity-50"
              >
                {protectionStatus?.restricted ? 'Ordering Restricted' : 'Proceed to Payment'}
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting || activeGateway?.mode === 'api_ready_missing_creds' || Boolean(protectionStatus?.restricted)}
                onClick={handleSubmitOrder}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#16A34A] px-4 py-3 text-sm font-extrabold text-white shadow-[0_8px_20px_rgba(22,163,74,0.28)] hover:bg-[#15803D] disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                {protectionStatus?.restricted
                  ? 'Ordering Restricted'
                  : submitting
                    ? 'Processing Payment...'
                    : paymentMethod === 'cod'
                      ? 'Place Order (COD)'
                      : `Pay Now · ${formatMarketplacePrice(grandTotal, currency, config.exchangeRateUsdToBdt)}`}
              </button>
            )}

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#00A859]" /> Server-verified prices &amp; stock protection
            </p>
          </div>
        </div>
      </div>

      {voucherDrawerOpen && (
        <div className="fixed inset-0 z-[135] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-[2px]">
          <div className="my-auto flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#F5F5F5] shadow-2xl dark:border-[#24323B] dark:bg-[#0B141A]">
            <div className="flex items-center justify-between bg-gradient-to-r from-[#F85606] to-[#FF7B2E] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <TicketPercent className="h-5 w-5" />
                <h3 className="text-sm font-extrabold">Select Voucher</h3>
              </div>
              <button type="button" onClick={() => setVoucherDrawerOpen(false)} className="rounded-lg bg-white/15 p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto ios-scroll p-4">
              {availableVouchers.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">No active vouchers available right now.</p>
              ) : (
                availableVouchers.map((v) => {
                  const isApplied = appliedCoupon?.code.toUpperCase() === v.code.toUpperCase();
                  const isClaimed =
                    Boolean(v.claimed) ||
                    claimedVoucherCodes.some((c) => c.toUpperCase() === v.code.toUpperCase());
                  return (
                    <DarazVoucherTicket
                      key={v.id}
                      coupon={{
                        ...v,
                        claimed: isClaimed,
                        storeName: v.sellerStoreName,
                        isFreeDelivery: v.scope === 'free_delivery',
                      }}
                      currency={currency}
                      exchangeRate={config.exchangeRateUsdToBdt}
                      serverOffsetMs={voucherServerOffsetMs}
                      applied={isApplied}
                      claiming={claimingCode === v.code}
                      actionLabel={isClaimed ? (isApplied ? 'Applied' : 'Apply') : undefined}
                      onAction={async () => {
                        if (!isClaimed) {
                          setClaimingCode(v.code);
                          try {
                            const res = await claimVoucherApi(v.code);
                            const nextCodes = res.claimedCodes || [...claimedVoucherCodes, v.code.toUpperCase()];
                            const nextSet = new Set(nextCodes.map((c) => c.toUpperCase()));
                            setAvailableVouchers((prev) =>
                              prev.map((item) => ({
                                ...item,
                                claimed: Boolean(item.claimed) || nextSet.has(item.code.toUpperCase()),
                              }))
                            );
                            onVoucherClaimed?.(nextCodes);
                            onToast(`Claimed ${v.code}! Tap Apply to use it.`);
                          } catch (err) {
                            const msg = err instanceof Error ? err.message : 'Unable to claim voucher.';
                            onToast(msg);
                            if (msg.toLowerCase().includes('already claimed')) {
                              setAvailableVouchers((prev) =>
                                prev.map((item) =>
                                  item.code.toUpperCase() === v.code.toUpperCase() ? { ...item, claimed: true } : item
                                )
                              );
                            }
                          } finally {
                            setClaimingCode(null);
                          }
                          return;
                        }
                        await handleApplyCoupon(v.code);
                        setVoucherDrawerOpen(false);
                      }}
                    />
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
