import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BadgeCheck,
  Bell,
  ChevronRight,
  Clock,
  Coins,
  CreditCard,
  Crown,
  FileText,
  Gift,
  Globe,
  Headphones,
  Heart,
  HelpCircle,
  ImagePlus,
  KeyRound,
  Lock,
  MailCheck,
  MailWarning,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  Star,
  Store,
  Tag,
  TicketPercent,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { auth, sendEmailVerificationSmart } from '../../firebase';
import { sendBrandedPasswordReset } from '../../services/authMailService';
import { COUNTRY_OPTIONS, validateLocalPhone } from '../../services/firebaseUserService';
import { BuyerWalletPanel } from './BuyerWalletPanel';
import type {
  MarketplaceAccountRole,
  MarketplaceAddress,
  MarketplaceBuyerProfile,
  MarketplaceCancellationReasonCategory,
  MarketplaceCoupon,
  MarketplaceCurrency,
  MarketplaceDispute,
  MarketplaceOrder,
  MarketplacePayment,
  MarketplaceProduct,
  MarketplaceReview,
  MarketplaceSeller,
} from '../../types/marketplace';
import type { MarketplaceChatProductMeta } from '../../types';
import {
  cancelMyOrder,
  cancelOrderPackage,
  compressMarketplaceImage,
  fetchBuyerProfile,
  fetchMarketplaceAccountSummary,
  fetchMyOrders,
  fetchMyProtectionStatus,
  formatMarketplacePrice,
  type MarketplaceAccountSummaryResponse,
  type MyProtectionStatusResponse,
  openMarketplaceDispute,
  requestOrderReturn,
  submitProductReview,
  updateBuyerPreferences,
  updateBuyerProfile,
} from '../../services/marketplaceService';
import { MarketplaceProductCard } from './MarketplaceProductCard';
import { MarketplaceOrderTrackerModal } from './MarketplaceOrderTrackerModal';
import { MarketplaceInvoiceModal } from './MarketplaceInvoiceModal';
import { BuyerMyReturnsSection, BuyerReturnRequestModal } from './BuyerReturnComponents';
import { BuyerRestrictionNotice } from './BuyerRestrictionNotice';

export type AccountSection =
  | 'overview'
  | 'orders'
  | 'wishlist'
  | 'addresses'
  | 'following'
  | 'payments'
  | 'reviews'
  | 'coupons'
  | 'disputes'
  | 'recent'
  | 'settings'
  | 'help';

export type OrderFilterType = 'all' | 'to_pay' | 'to_ship' | 'to_receive' | 'delivered' | 'cancelled' | 'return_refund';

interface MarketplaceBuyerAccountProps {
  currency: MarketplaceCurrency;
  exchangeRate: number;
  userName: string;
  userEmail: string;
  userAvatar?: string;
  coinsBalance?: number;
  activeSection?: AccountSection;
  onSectionChange?: (section: AccountSection, orderFilter?: OrderFilterType) => void;
  onSectionBack?: () => void;
  activeOrderFilter?: OrderFilterType;
  onOrderFilterChange?: (filter: OrderFilterType) => void;
  onBackHome?: () => void;
  onOpenProduct: (productId: string) => void;
  onOpenStore: (sellerId: string) => void;
  onOpenSellerStudio: () => void;
  onOpenDeliveryPanel?: () => void;
  onOpenMarketplaceInbox?: () => void;
  onOpenCoins?: () => void;
  onOpenVouchers?: () => void;
  onOpenAffiliate?: () => void;
  onOpenGiftCenter?: () => void;
  onOpenCompare?: () => void;
  onOpenSubscription?: () => void;
  onOpenSupport?: () => void;
  onToggleWishlist: (productId: string) => void;
  onAskSellerByUid: (
    sellerUid: string,
    sellerName: string,
    refText: string,
    meta?: {
      sellerId?: string;
      storeName?: string;
      orderId?: string;
      groupId?: string;
      product?: MarketplaceChatProductMeta;
    }
  ) => void;
  onToast: (msg: string) => void;
}

function roleBadgeStyle(role: MarketplaceAccountRole): string {
  switch (role) {
    case 'VERIFIED_SELLER':
      return 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40';
    case 'SELLER_PENDING':
      return 'bg-amber-500/20 text-amber-200 border border-amber-400/40';
    case 'SELLER_REJECTED':
    case 'SELLER_SUSPENDED':
      return 'bg-rose-500/20 text-rose-200 border border-rose-400/40';
    case 'ADMIN':
      return 'bg-purple-500/20 text-purple-200 border border-purple-400/40';
    default:
      return 'bg-emerald-400/20 text-emerald-200 border border-emerald-400/35';
  }
}

export const MarketplaceBuyerAccount: React.FC<MarketplaceBuyerAccountProps> = ({
  currency,
  exchangeRate,
  userName,
  userEmail,
  userAvatar,
  coinsBalance: externalCoinsBalance,
  activeSection,
  onSectionChange,
  onSectionBack,
  activeOrderFilter,
  onOrderFilterChange,
  onBackHome,
  onOpenProduct,
  onOpenStore,
  onOpenSellerStudio,
  onOpenDeliveryPanel: _unusedOnOpenDeliveryPanel,
  onOpenMarketplaceInbox,
  onOpenCoins,
  onOpenVouchers,
  onOpenAffiliate,
  onOpenGiftCenter,
  onOpenCompare,
  onOpenSubscription,
  onOpenSupport,
  onToggleWishlist,
  onAskSellerByUid,
  onToast,
}) => {
  const [internalSection, setInternalSection] = useState<AccountSection>('overview');
  const [internalOrderFilter, setInternalOrderFilter] = useState<OrderFilterType>('all');
  const section = activeSection ?? internalSection;
  const orderFilter = activeOrderFilter ?? internalOrderFilter;

  const setSection = (next: AccountSection) => {
    if (onSectionChange) onSectionChange(next);
    else setInternalSection(next);
  };

  const setOrderFilter = (f: OrderFilterType) => {
    if (onOrderFilterChange) onOrderFilterChange(f);
    else setInternalOrderFilter(f);
  };
  const [loading, setLoading] = useState(true);
  const [buyer, setBuyer] = useState<MarketplaceBuyerProfile | null>(null);
  const [summary, setSummary] = useState<MarketplaceAccountSummaryResponse | null>(null);
  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [wishlist, setWishlist] = useState<MarketplaceProduct[]>([]);
  const [recent, setRecent] = useState<MarketplaceProduct[]>([]);
  const [stores, setStores] = useState<MarketplaceSeller[]>([]);
  const [payments, setPayments] = useState<MarketplacePayment[]>([]);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [disputes, setDisputes] = useState<MarketplaceDispute[]>([]);
  const [coupons, setCoupons] = useState<MarketplaceCoupon[]>([]);
  const [xpAvailable, setXpAvailable] = useState<number>(0);

  // Security / verification / password reset
  const [sendingVerify, setSendingVerify] = useState(false);
  const [refreshingVerify, setRefreshingVerify] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [mobileDraft, setMobileDraft] = useState('');
  const [savingMobile, setSavingMobile] = useState(false);

  const [protectionStatus, setProtectionStatus] = useState<MyProtectionStatusResponse | null>(null);

  // Interactive modals
  const [reviewTarget, setReviewTarget] = useState<{ orderId: string; productId: string; productName: string } | null>(null);
  const [revRating, setRevRating] = useState(5);
  const [revQuality, setRevQuality] = useState(5);
  const [revPackaging, setRevPackaging] = useState(5);
  const [revDelivery, setRevDelivery] = useState(5);
  const [revTitle, setRevTitle] = useState('');
  const [revComment, setRevComment] = useState('');
  const [revPhotos, setRevPhotos] = useState<string[]>([]);
  const [revPhotoInput, setRevPhotoInput] = useState('');
  const [revVideoUrl, setRevVideoUrl] = useState('');
  const [disputeTarget, setDisputeTarget] = useState<{
    orderId: string;
    groupId: string;
    productId: string;
    productName: string;
  } | null>(null);
  const [dispType, setDispType] = useState<MarketplaceDispute['type']>('return');
  const [dispReason, setDispReason] = useState('');
  const [returnTarget, setReturnTarget] = useState<{ orderId: string; groupId: string; storeName: string } | null>(null);
  const [returnReason, setReturnReason] = useState('Damaged or defective item');
  const [returnDesc, setReturnDesc] = useState('');
  const [returnPhotos, setReturnPhotos] = useState<string[]>([]);
  const [cancelTarget, setCancelTarget] = useState<{
    orderId: string;
    groupId?: string;
    storeName?: string;
    paymentStatus: string;
    paymentMethod: string;
  } | null>(null);
  const [cancelReasonChoice, setCancelReasonChoice] = useState('Change of mind');
  const [cancelNotes, setCancelNotes] = useState('');
  const [cancelConfirmStep, setCancelConfirmStep] = useState(false);
  const [submittingCancel, setSubmittingCancel] = useState(false);
  const [trackerTarget, setTrackerTarget] = useState<{ orderId: string; groupId?: string } | null>(null);
  const [invoiceTarget, setInvoiceTarget] = useState<{ orderId: string; groupId?: string } | null>(null);
  const [newAddr, setNewAddr] = useState({
    label: 'Home',
    recipientName: userName,
    phone: '',
    whatsappNumber: '',
    messengerLink: '',
    division: 'Dhaka',
    district: '',
    upazilaThana: '',
    area: '',
    postalCode: '',
    streetAddress: '',
    deliveryInstructions: '',
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [bp, ord, acc, prot] = await Promise.all([
        fetchBuyerProfile(),
        fetchMyOrders(),
        fetchMarketplaceAccountSummary().catch(() => null),
        fetchMyProtectionStatus().catch(() => null),
      ]);
      setBuyer(bp.buyer);
      setMobileDraft(bp.buyer?.phone || '');
      setWishlist(bp.wishlistProducts);
      setRecent(bp.recentlyViewedProducts);
      setStores(bp.followedStores);
      setPayments(bp.myPayments);
      setReviews(bp.myReviews || []);
      setDisputes(bp.myDisputes);
      setCoupons(bp.availableCoupons);
      setXpAvailable(bp.xpSummary?.xpAvailable || 0);
      setOrders(ord.orders);
      if (acc) setSummary(acc);
      if (prot) setProtectionStatus(prot);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load buyer account.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emailVerified = Boolean(summary?.emailVerified ?? auth.currentUser?.emailVerified);
  const roles: MarketplaceAccountRole[] = summary?.roles?.length ? summary.roles : ['BUYER'];
  const isVerifiedSeller = roles.includes('VERIFIED_SELLER');
  const appStatus = summary?.application?.status;
  const isVip = Boolean(summary?.isVip || (summary?.planId && summary.planId !== 'free'));
  const coinsBalance =
    typeof externalCoinsBalance === 'number'
      ? externalCoinsBalance
      : buyer?.coinsBalance ?? buyer?.rewardPoints ?? 0;

  const primaryPhone = buyer?.addresses?.[0]?.phone || buyer?.phone || 'Mobile number required';
  const prefs = buyer?.preferences || {
    language: 'en' as const,
    notifyOrders: true,
    notifyPromos: true,
    notifyLive: true,
    notifyMessages: true,
    twoStepAlerts: true,
  };

  // Live order status bucket counts
  const orderCounts = useMemo(() => {
    let toPay = 0;
    let toShip = 0;
    let toReceive = 0;
    let toReview = 0;
    let returns = 0;
    for (const o of orders) {
      if (
        ['pending_payment', 'payment_verification'].includes(o.status) ||
        ['pending', 'awaiting_verification'].includes(o.paymentStatus)
      ) {
        toPay += 1;
      } else if (['pending', 'confirmed', 'processing', 'packaging', 'ready_to_ship', 'pickup_scheduled'].includes(o.status)) {
        toShip += 1;
      } else if (
        [
          'picked_up',
          'shipped',
          'in_transit',
          'arrived_sorting_center',
          'departed_sorting_center',
          'arrived_destination_hub',
          'out_for_delivery',
        ].includes(o.status)
      ) {
        toReceive += 1;
      } else if (o.status === 'delivered') {
        toReview += 1;
      } else if (
        [
          'return_requested',
          'return_approved',
          'return_in_transit',
          'returned',
          'returned_to_seller',
          'refund_pending',
          'refunded',
          'disputed',
        ].includes(o.status)
      ) {
        returns += 1;
      }
    }
    return { toPay, toShip, toReceive, toReview, returns };
  }, [orders]);

  const handleSendVerifyEmail = async () => {
    const user = auth.currentUser;
    if (!user) {
      onToast('Please sign in first to verify your email.');
      return;
    }
    if (user.emailVerified) {
      onToast('Your Gmail/email is already verified.');
      return;
    }
    setSendingVerify(true);
    try {
      auth.useDeviceLanguage();
      await sendEmailVerificationSmart(user);
      onToast(`Verification link sent to ${user.email || userEmail}. Check Inbox & Spam.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send verification link.');
    } finally {
      setSendingVerify(false);
    }
  };

  const handleRefreshVerifyStatus = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setRefreshingVerify(true);
    try {
      await user.reload();
      await user.getIdToken(true);
      await loadAll();
      onToast(user.emailVerified ? 'Email verified!' : 'Still unverified. Open the link in your email first.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not refresh status.');
    } finally {
      setRefreshingVerify(false);
    }
  };

  const handlePasswordReset = async () => {
    const targetEmail = auth.currentUser?.email || userEmail;
    if (!targetEmail) {
      onToast('No registered email found on this account.');
      return;
    }
    setSendingReset(true);
    try {
      const res = await sendBrandedPasswordReset(targetEmail);
      onToast(`Password reset link sent to ${targetEmail} (${res.appName}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleSaveMobile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = mobileDraft.trim().replace(/[\s\-().]/g, '');
    const localCandidate = cleaned.startsWith('+880')
      ? cleaned.slice(4)
      : cleaned.startsWith('880') && cleaned.length >= 12
        ? cleaned.slice(3)
        : cleaned;
    const check = validateLocalPhone(COUNTRY_OPTIONS[0], localCandidate);
    if (!check.valid) {
      onToast(check.error || 'Enter a valid Bangladesh mobile number (+880).');
      return;
    }
    setSavingMobile(true);
    try {
      const res = await updateBuyerProfile({ phone: check.e164 });
      setBuyer(res.buyer);
      setMobileDraft(res.buyer.phone || check.e164);
      onToast('Mobile number updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save mobile number.');
    } finally {
      setSavingMobile(false);
    }
  };

  const handlePrefChange = async (
    patch: Partial<{
      language: 'en' | 'bn';
      notifyOrders: boolean;
      notifyPromos: boolean;
      notifyLive: boolean;
      notifyMessages: boolean;
      twoStepAlerts: boolean;
    }>
  ) => {
    setSavingPrefs(true);
    try {
      const res = await updateBuyerPreferences(patch);
      setBuyer((prev) => (prev ? { ...prev, preferences: res.preferences } : prev));
      onToast('Account preference saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save preference.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSaveAddress = async () => {
    if (!newAddr.phone.trim() || !newAddr.streetAddress.trim()) {
      onToast('Phone and street address are required.');
      return;
    }
    const created: MarketplaceAddress = {
      id: `addr_${Date.now()}`,
      label: newAddr.label || 'Home',
      recipientName: newAddr.recipientName || userName,
      phone: newAddr.phone.trim(),
      whatsappNumber: newAddr.whatsappNumber.trim() || undefined,
      messengerLink: newAddr.messengerLink.trim() || undefined,
      email: userEmail,
      division: newAddr.division,
      city: newAddr.district.trim() || newAddr.division,
      district: newAddr.district.trim() || undefined,
      upazilaThana: newAddr.upazilaThana.trim() || undefined,
      area: newAddr.area.trim(),
      postalCode: newAddr.postalCode.trim() || undefined,
      streetAddress: newAddr.streetAddress.trim(),
      deliveryInstructions: newAddr.deliveryInstructions.trim() || undefined,
      country: 'Bangladesh',
      isDefault: (buyer?.addresses.length || 0) === 0,
    };
    const nextList = [created, ...(buyer?.addresses || [])];
    const res = await updateBuyerProfile({ addresses: nextList });
    setBuyer(res.buyer);
    setNewAddr({
      label: 'Home',
      recipientName: userName,
      phone: '',
      whatsappNumber: '',
      messengerLink: '',
      division: 'Dhaka',
      district: '',
      upazilaThana: '',
      area: '',
      postalCode: '',
      streetAddress: '',
      deliveryInstructions: '',
    });
    onToast('Shipping address saved.');
  };

  const filteredOrders = orders.filter((o) => {
    if (orderFilter === 'to_pay') {
      return (
        ['pending_payment', 'payment_verification'].includes(o.status) ||
        ['pending', 'awaiting_verification'].includes(o.paymentStatus)
      );
    }
    if (orderFilter === 'to_ship') {
      return ['pending', 'confirmed', 'processing', 'packaging', 'ready_to_ship', 'pickup_scheduled'].includes(o.status);
    }
    if (orderFilter === 'to_receive') {
      return [
        'picked_up',
        'shipped',
        'in_transit',
        'arrived_sorting_center',
        'departed_sorting_center',
        'arrived_destination_hub',
        'out_for_delivery',
      ].includes(o.status);
    }
    if (orderFilter === 'delivered') return o.status === 'delivered';
    if (orderFilter === 'cancelled') return ['cancelled', 'failed_delivery'].includes(o.status);
    if (orderFilter === 'return_refund') {
      return [
        'return_requested',
        'return_approved',
        'return_in_transit',
        'returned',
        'returned_to_seller',
        'refund_pending',
        'refunded',
        'disputed',
      ].includes(o.status);
    }
    return true;
  });

  const sellerCtaLabel = isVerifiedSeller
    ? 'Open Seller Center'
    : appStatus === 'DRAFT'
      ? 'Resume Seller Draft'
      : appStatus === 'PENDING'
        ? 'Seller Application Pending'
        : appStatus === 'INFO_REQUESTED'
          ? 'Action Required: Update Application'
          : appStatus === 'SUSPENDED'
            ? 'Seller Store Suspended'
            : 'Become a Seller';

  const canShowSellerCta =
    isVerifiedSeller ||
    Boolean(summary?.application) ||
    Boolean(summary?.isAdmin) ||
    summary?.policies?.sellerRegistrationEnabled === true;

  const openOrdersWithFilter = (f: OrderFilterType) => {
    if (onSectionChange) {
      onSectionChange('orders', f);
    } else {
      setInternalOrderFilter(f);
      setInternalSection('orders');
    }
  };

  return (
    <div className="min-h-full bg-[#F4F6F8] pb-24 dark:bg-[#0B141A]">
      {/* Dark Emerald My Account Hero Header (matches reference Left Panel) */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#061812] via-[#0B291E] to-[#114230] px-4 pb-6 pt-4 text-white shadow-md sm:px-6">
        <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-[#25D366]/15 blur-3xl" />
        <div className="mx-auto max-w-4xl">
          {/* Top Nav Bar inside Hero */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (onSectionBack) {
                    onSectionBack();
                    return;
                  }
                  if (section !== 'overview') setSection('overview');
                  else onBackHome?.();
                }}
                aria-label="Back"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <h1 className="font-[var(--font-display)] text-lg font-extrabold tracking-tight text-white">
                {section === 'overview' ? 'My Account' : section.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSection(section === 'settings' ? 'overview' : 'settings')}
                aria-label="Account Settings"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
              >
                <Settings className="h-4.5 w-4.5" />
              </button>
            </div>
          </div>

          {/* Profile Info Row */}
          <div className="mt-5 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="relative shrink-0">
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 border-[#25D366] bg-[#0B2E22] text-xl font-extrabold text-[#25D366] shadow-lg">
                  {userAvatar ? (
                    <img src={userAvatar} alt={userName} className="h-full w-full object-cover" />
                  ) : (
                    userName.slice(0, 2).toUpperCase()
                  )}
                </div>
                {emailVerified && (
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-sky-500 text-white ring-2 ring-[#092219]">
                    <BadgeCheck className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate font-[var(--font-display)] text-lg font-extrabold text-white">
                    {userName}
                  </h2>
                  {isVip && (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#061812] shadow-sm">
                      <Crown className="h-3 w-3" /> NEXUS VIP
                    </span>
                  )}
                  {roles
                    .filter((r) => r === 'VERIFIED_SELLER')
                    .map((r) => (
                      <span
                        key={r}
                        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${roleBadgeStyle(r)}`}
                      >
                        <BadgeCheck className="h-3 w-3" /> Verified Seller
                      </span>
                    ))}
                </div>
                <p className="mt-1 truncate text-xs text-emerald-100/85">{userEmail || 'Signed in account'}</p>
                <p className="mt-0.5 truncate text-[11px] text-emerald-200/75 tabular-nums">
                  {primaryPhone} • XP {xpAvailable}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSection('settings')}
              aria-label="Edit Account"
              className="shrink-0 rounded-full p-1.5 text-emerald-200 transition hover:bg-white/10 hover:text-white"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* 2 Translucent Summary Cards: NEXUS Coins & VIP Status */}
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onOpenCoins?.()}
              className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/25 bg-white/10 px-3.5 py-3 text-left backdrop-blur-md transition hover:bg-white/15"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400/20 text-amber-300">
                  <Coins className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-emerald-100/85">NEXUS Coins</p>
                  <p className="text-base font-extrabold text-white tabular-nums">
                    {coinsBalance.toLocaleString()}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-emerald-200" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (isVip) setSection('settings');
                else onOpenSubscription?.();
              }}
              className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/25 bg-white/10 px-3.5 py-3 text-left backdrop-blur-md transition hover:bg-white/15"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#25D366]/20 text-amber-300">
                  <Crown className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-bold text-white">
                    {isVip ? 'VIP Active' : 'Standard Plan'}
                  </p>
                  <p className="truncate text-[10px] text-emerald-200/80">
                    {isVip ? 'Verified Member' : 'Tap to upgrade'}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-emerald-200" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="mx-auto max-w-4xl space-y-4 px-3 pt-4 sm:px-5">
        {/* Email Verification Alert when unverified */}
        {!emailVerified && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs dark:border-amber-500/40 dark:bg-amber-500/10">
            <div className="flex items-start gap-2.5">
              <MailWarning className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="font-bold text-slate-900 dark:text-white">
                  Verify your Gmail to unlock full buyer protections &amp; seller applications
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Verification link will be sent to {userEmail}.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sendingVerify}
                onClick={() => void handleSendVerifyEmail()}
                className="whitespace-nowrap rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-[#0B141A] disabled:opacity-60"
              >
                {sendingVerify ? 'Sending...' : 'Send Link'}
              </button>
              <button
                type="button"
                disabled={refreshingVerify}
                onClick={() => void handleRefreshVerifyStatus()}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
              >
                <RefreshCw className={`h-3 w-3 ${refreshingVerify ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          </div>
        )}

        {protectionStatus && (
          <BuyerRestrictionNotice
            status={protectionStatus}
            onAppealSubmitted={() => void loadAll()}
            onBrowseMarketplace={onBackHome}
            onToast={onToast}
          />
        )}

        {loading && section === 'overview' ? (
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200 dark:bg-[#111B21]" />
        ) : section === 'overview' ? (
          <>
            {/* 1. My Orders 5-Status Card (Matches Screenshot) */}
            <section className="rounded-2xl bg-white p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:border dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-extrabold text-slate-900 dark:text-white">My Orders</h2>
                <button
                  type="button"
                  onClick={() => openOrdersWithFilter('all')}
                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-slate-500 hover:text-[#F85606] dark:text-[#8696A0]"
                >
                  See All <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5 text-center">
                {(
                  [
                    {
                      id: 'to_pay' as OrderFilterType,
                      label: 'To Pay',
                      count: orderCounts.toPay,
                      icon: Wallet,
                      bg: 'bg-orange-100/80 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400',
                    },
                    {
                      id: 'to_ship' as OrderFilterType,
                      label: 'To Ship',
                      count: orderCounts.toShip,
                      icon: Truck,
                      bg: 'bg-sky-100/80 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400',
                    },
                    {
                      id: 'to_receive' as OrderFilterType,
                      label: 'To Receive',
                      count: orderCounts.toReceive,
                      icon: Package,
                      bg: 'bg-emerald-100/80 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400',
                    },
                    {
                      id: 'delivered' as OrderFilterType,
                      label: 'To Review',
                      count: orderCounts.toReview,
                      icon: Star,
                      bg: 'bg-violet-100/80 text-violet-600 dark:bg-violet-500/20 dark:text-violet-400',
                    },
                    {
                      id: 'return_refund' as OrderFilterType,
                      label: 'Returns',
                      count: orderCounts.returns,
                      icon: RotateCcw,
                      bg: 'bg-rose-100/80 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400',
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openOrdersWithFilter(item.id)}
                      className="flex flex-col items-center gap-1.5 rounded-xl p-1.5 transition hover:bg-slate-50 dark:hover:bg-[#1B2730]"
                    >
                      <span className={`relative flex h-11 w-11 items-center justify-center rounded-2xl ${item.bg}`}>
                        <Icon className="h-5 w-5" />
                        {item.count > 0 && (
                          <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[#F85606] px-1 text-[9px] font-bold text-white tabular-nums">
                            {item.count}
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] font-semibold leading-tight text-slate-700 dark:text-slate-200">
                        {item.label}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400 tabular-nums">({item.count})</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. Shopping Features Pastel Grid */}
            <section className="rounded-2xl bg-white p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:border dark:border-[#24323B] dark:bg-[#111B21]">
              <h2 className="mb-3 text-[15px] font-extrabold text-slate-900 dark:text-white">Shopping Features</h2>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                {[
                  {
                    label: 'My Wishlist',
                    icon: Heart,
                    bg: 'bg-rose-100 text-rose-500 dark:bg-rose-500/20',
                    onClick: () => setSection('wishlist'),
                  },
                  {
                    label: 'Recently Viewed',
                    icon: Clock,
                    bg: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20',
                    onClick: () => setSection('recent'),
                  },
                  {
                    label: 'My Coupons',
                    icon: Tag,
                    bg: 'bg-orange-100 text-orange-600 dark:bg-orange-500/20',
                    onClick: () => setSection('coupons'),
                  },
                  {
                    label: 'Voucher Center',
                    icon: TicketPercent,
                    bg: 'bg-violet-100 text-violet-600 dark:bg-violet-500/20',
                    onClick: () => onOpenVouchers?.(),
                  },
                  {
                    label: 'NEXUS Coins',
                    icon: Coins,
                    bg: 'bg-amber-100 text-amber-600 dark:bg-amber-500/20',
                    onClick: () => onOpenCoins?.(),
                  },
                  {
                    label: 'My Reviews',
                    icon: Star,
                    bg: 'bg-yellow-100 text-amber-500 dark:bg-amber-500/20',
                    onClick: () => setSection('reviews'),
                  },
                  {
                    label: 'Followed Stores',
                    icon: Store,
                    bg: 'bg-sky-100 text-sky-600 dark:bg-sky-500/20',
                    onClick: () => setSection('following'),
                  },
                  {
                    label: 'Affiliate Earn',
                    icon: Share2,
                    bg: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20',
                    onClick: () => onOpenAffiliate?.(),
                  },
                  {
                    label: 'Gift Center',
                    icon: Gift,
                    bg: 'bg-pink-100 text-pink-600 dark:bg-pink-500/20',
                    onClick: () => onOpenGiftCenter?.(),
                  },
                  {
                    label: 'Compare Items',
                    icon: Scale,
                    bg: 'bg-teal-100 text-teal-600 dark:bg-teal-500/20',
                    onClick: () => onOpenCompare?.(),
                  },
                ].map((f) => {
                  const Icon = f.icon;
                  return (
                    <button
                      key={f.label}
                      type="button"
                      onClick={f.onClick}
                      className="flex flex-col items-center gap-1.5 rounded-xl bg-slate-50/70 p-2.5 text-center transition hover:bg-slate-100 dark:bg-[#0B141A] dark:hover:bg-[#1B2730]"
                    >
                      <span className={`flex h-10 w-10 items-center justify-center rounded-2xl ${f.bg}`}>
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="text-[11px] font-semibold leading-tight text-slate-700 dark:text-slate-200">
                        {f.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. Account Management Structured List */}
            <section className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:border dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="border-b border-slate-100 px-4 py-3 dark:border-[#202C33]">
                <h2 className="text-[15px] font-extrabold text-slate-900 dark:text-white">Account Management</h2>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                {[
                  {
                    label: 'Manage Addresses',
                    sub: `${buyer?.addresses.length || 0} saved delivery address(es)`,
                    icon: MapPin,
                    color: 'text-slate-700 dark:text-slate-200',
                    onClick: () => setSection('addresses'),
                  },
                  {
                    label: 'Payment Methods (BDT / Real Taka)',
                    sub: 'bKash, Nagad, Rocket, SSLCommerz, Cards & COD',
                    icon: CreditCard,
                    color: 'text-sky-600 dark:text-sky-400',
                    onClick: () => setSection('payments'),
                  },
                  {
                    label: sendingReset ? 'Sending Password Reset...' : 'Change Password',
                    sub: 'Send secure Firebase reset link to your email',
                    icon: Lock,
                    color: 'text-indigo-600 dark:text-indigo-400',
                    onClick: () => void handlePasswordReset(),
                  },
                  {
                    label: 'Login & Security',
                    sub: emailVerified ? 'Gmail Verified & Protected' : 'Verify Gmail & manage security alerts',
                    icon: Shield,
                    color: 'text-blue-600 dark:text-blue-400',
                    onClick: () => setSection('settings'),
                  },
                  {
                    label: 'Notification Settings',
                    sub: 'Order updates, promos, Live Shopping alerts',
                    icon: Bell,
                    color: 'text-orange-500',
                    onClick: () => setSection('settings'),
                  },
                  {
                    label: 'Language Settings',
                    sub: prefs.language === 'bn' ? 'বাংলা (Bangla)' : 'English',
                    icon: Globe,
                    color: 'text-cyan-600 dark:text-cyan-400',
                    onClick: () => setSection('settings'),
                  },
                  {
                    label: 'Privacy Settings',
                    sub: 'Gift masking & profile privacy controls',
                    icon: ShieldCheck,
                    color: 'text-emerald-600 dark:text-[#25D366]',
                    onClick: () => setSection('settings'),
                  },
                  ...(canShowSellerCta
                    ? [
                        {
                          label: sellerCtaLabel,
                          sub: isVerifiedSeller ? 'Manage products, orders & earnings' : 'Sell on NEXUS Marketplace',
                          icon: Store,
                          color: 'text-emerald-600 dark:text-[#25D366]',
                          onClick: onOpenSellerStudio,
                        },
                      ]
                    : []),
                  ...(onOpenMarketplaceInbox
                    ? [
                        {
                          label: 'Marketplace Messages',
                          sub: 'Chat with sellers & view product inquiries',
                          icon: MessageCircle,
                          color: 'text-[#00A884] dark:text-[#25D366]',
                          onClick: onOpenMarketplaceInbox,
                        },
                      ]
                    : []),
                ].map((row) => {
                  const Icon = row.icon;
                  return (
                    <button
                      key={row.label}
                      type="button"
                      onClick={row.onClick}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 dark:hover:bg-[#18242C]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Icon className={`h-5 w-5 shrink-0 ${row.color}`} />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-slate-900 dark:text-white">
                            {row.label}
                          </p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-[#8696A0]">{row.sub}</p>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 4. Customer Support Card */}
            <section className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:border dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="border-b border-slate-100 px-4 py-3 dark:border-[#202C33]">
                <h2 className="text-[15px] font-extrabold text-slate-900 dark:text-white">Customer Support</h2>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                <button
                  type="button"
                  onClick={() => setSection('help')}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 dark:hover:bg-[#18242C]"
                >
                  <div className="flex items-center gap-3">
                    <HelpCircle className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                    <div>
                      <p className="text-[13px] font-semibold text-slate-900 dark:text-white">Help Center</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        Returns, refunds, escrow &amp; delivery guides
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenSupport) onOpenSupport();
                    else setSection('help');
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 dark:hover:bg-[#18242C]"
                >
                  <div className="flex items-center gap-3">
                    <Headphones className="h-5 w-5 text-emerald-600 dark:text-[#25D366]" />
                    <div>
                      <p className="text-[13px] font-semibold text-slate-900 dark:text-white">Contact Support</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        Get live help with orders &amp; payments
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
              </div>
            </section>
          </>
        ) : section === 'orders' ? (
          <div className="space-y-4">
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {(
                [
                  { id: 'all', label: 'All Orders' },
                  { id: 'to_pay', label: 'To Pay' },
                  { id: 'to_ship', label: 'To Ship' },
                  { id: 'to_receive', label: 'To Receive' },
                  { id: 'delivered', label: 'Delivered' },
                  { id: 'cancelled', label: 'Cancelled' },
                  { id: 'return_refund', label: 'Return / Refund' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOrderFilter(f.id)}
                  className={`shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    orderFilter === f.id
                      ? 'bg-[#0E3526] text-white dark:bg-[#25D366] dark:text-[#0B141A]'
                      : 'bg-white text-slate-600 dark:bg-[#111B21] dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {orderFilter === 'cancelled' && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/70 px-4 py-2.5 text-xs dark:border-rose-500/25 dark:bg-rose-500/10">
                <div>
                  <p className="font-extrabold text-rose-800 dark:text-rose-200">
                    Cancelled Orders ({filteredOrders.length})
                  </p>
                  <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80">
                    Full cancellation reasons, package history, and refund tracking
                  </p>
                </div>
              </div>
            )}

            {orderFilter === 'return_refund' && (
              <BuyerMyReturnsSection
                currency={currency}
                exchangeRate={exchangeRate}
                onToast={onToast}
              />
            )}

            {orderFilter !== 'return_refund' && filteredOrders.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                No orders in this category yet.
              </div>
            ) : orderFilter === 'return_refund' ? null : (
              filteredOrders.map((order) => (
                <div
                  key={order.orderId}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#24323B] dark:bg-[#111B21]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3 text-xs dark:border-[#202C33] dark:bg-[#0B141A]/60">
                    <div className="space-y-0.5">
                      <div>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">{order.orderId}</span>
                        <span className="ml-2 text-slate-500">{new Date(order.createdAtMs).toLocaleDateString()}</span>
                        {order.isGift && (
                          <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-bold text-pink-600 dark:text-pink-300">
                            · Gift Order
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500">
                        {order.paymentMethod.replace(/_/g, ' ').toUpperCase()} · Payment:{' '}
                        <strong className="uppercase">{order.paymentStatus.replace(/_/g, ' ')}</strong>
                        {order.couponDiscountBdt > 0 && ` · Coupon -৳${order.couponDiscountBdt}`}
                        {(order.coinDiscountBdt || 0) > 0 && ` · Coins -৳${order.coinDiscountBdt}`}
                        {` · Delivery ৳${order.deliveryFeeTotalBdt}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-emerald-700 dark:text-[#25D366] tabular-nums">
                        {formatMarketplacePrice(order.grandTotalBdt, currency, exchangeRate)}
                      </span>
                      <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 dark:bg-[#202C33] dark:text-slate-200">
                        {order.status.replace(/_/g, ' ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTrackerTarget({ orderId: order.orderId })}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#25D366]/15 px-2.5 py-1 text-[10px] font-bold text-emerald-800 dark:text-[#25D366]"
                      >
                        <Navigation className="h-3 w-3" /> Track Order
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvoiceTarget({ orderId: order.orderId })}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
                      >
                        <FileText className="h-3 w-3" /> Invoice
                      </button>
                      {['pending', 'confirmed', 'pending_payment', 'payment_verification'].includes(order.status) && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelReasonChoice('Change of mind');
                            setCancelNotes('');
                            setCancelConfirmStep(false);
                            setCancelTarget({
                              orderId: order.orderId,
                              paymentStatus: order.paymentStatus,
                              paymentMethod: order.paymentMethod,
                            });
                          }}
                          className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300"
                        >
                          Cancel Order
                        </button>
                      )}
                    </div>
                  </div>
                  {order.status === 'cancelled' && order.cancelReason && (
                    <div className="mx-4 mt-2.5 rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 text-[11px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                      <span className="font-bold">Cancelled Reason:</span> {order.cancelReason}
                    </div>
                  )}
                  <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                    {order.fulfillmentGroups.map((grp) => (
                      <div key={grp.groupId} className="space-y-2.5 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {grp.sellerStoreName} • Pkg {grp.groupId}
                            </span>
                            {grp.estimatedDeliveryMs && (
                              <span className="ml-2 text-[10px] text-slate-400">
                                ETA: {new Date(grp.estimatedDeliveryMs).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-[#25D366]">
                              {grp.status.replace(/_/g, ' ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => setTrackerTarget({ orderId: order.orderId, groupId: grp.groupId })}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#25D366]/40 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:text-[#25D366]"
                            >
                              <Truck className="h-3 w-3" /> Track
                            </button>
                            {['pending_payment', 'payment_verification', 'pending', 'confirmed', 'processing', 'packaging'].includes(grp.status) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelReasonChoice('Change of mind');
                                  setCancelNotes('');
                                  setCancelConfirmStep(false);
                                  setCancelTarget({
                                    orderId: order.orderId,
                                    groupId: grp.groupId,
                                    storeName: grp.sellerStoreName,
                                    paymentStatus: order.paymentStatus,
                                    paymentMethod: order.paymentMethod,
                                  });
                                }}
                                className="rounded-lg border border-rose-300 px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300"
                              >
                                Cancel Pkg
                              </button>
                            )}
                            {['delivered', 'shipped', 'out_for_delivery'].includes(grp.status) && (
                              <button
                                type="button"
                                onClick={() => setReturnTarget({ orderId: order.orderId, groupId: grp.groupId, storeName: grp.sellerStoreName })}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300"
                              >
                                <RotateCcw className="h-3 w-3" /> Return
                              </button>
                            )}
                            {grp.status === 'cancelled' && grp.cancelReason && (
                              <div className="w-full rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-[10px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                                <span className="font-bold">Cancellation History:</span> {grp.cancelReason}
                                {grp.cancelledAtMs ? ` · ${new Date(grp.cancelledAtMs).toLocaleString()}` : ''}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onAskSellerByUid(
                                  grp.sellerOwnerUid,
                                  grp.sellerStoreName,
                                  `Order ${order.orderId} / Pkg ${grp.groupId}`,
                                  {
                                    sellerId: grp.sellerId,
                                    storeName: grp.sellerStoreName,
                                    orderId: order.orderId,
                                    groupId: grp.groupId,
                                    product: grp.items[0]
                                      ? {
                                          productId: grp.items[0].productId,
                                          name: grp.items[0].name,
                                          priceBdt: grp.items[0].unitPriceBdt,
                                          image: grp.items[0].image,
                                          sellerId: grp.sellerId,
                                          sellerUid: grp.sellerOwnerUid,
                                          storeName: grp.sellerStoreName,
                                          orderId: order.orderId,
                                          groupId: grp.groupId,
                                        }
                                      : undefined,
                                  }
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#25D366]/15 px-2.5 py-1 text-[10px] font-bold text-emerald-800 dark:text-[#25D366]"
                            >
                              <MessageCircle className="h-3 w-3" /> Chat Seller
                            </button>
                          </div>
                        </div>
                        {grp.items.map((item) => (
                          <div key={`${grp.groupId}_${item.productId}`} className="flex items-center justify-between gap-3 text-xs">
                            <div className="flex min-w-0 items-center gap-3">
                              {item.image && <img src={item.image} alt={item.name} className="h-12 w-12 rounded-lg object-cover" />}
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900 dark:text-white">{item.name}</p>
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  Qty {item.quantity} × {formatMarketplacePrice(item.unitPriceBdt, currency, exchangeRate)}
                                </p>
                              </div>
                            </div>
                            <div className="flex shrink-0 gap-1.5">
                              {grp.status === 'delivered' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRevRating(5);
                                    setRevQuality(5);
                                    setRevPackaging(5);
                                    setRevDelivery(5);
                                    setRevTitle('');
                                    setRevComment('');
                                    setRevPhotos([]);
                                    setRevPhotoInput('');
                                    setRevVideoUrl('');
                                    setReviewTarget({ orderId: order.orderId, productId: item.productId, productName: item.name });
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 px-2 py-1 text-[10px] font-bold text-amber-600 dark:text-amber-400"
                                >
                                  <Star className="h-3 w-3" /> Review
                                </button>
                              )}
                              {grp.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDisputeTarget({
                                      orderId: order.orderId,
                                      groupId: grp.groupId,
                                      productId: item.productId,
                                      productName: item.name,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:border-[#2A3942] dark:text-slate-300"
                                >
                                  <AlertTriangle className="h-3 w-3" /> Dispute
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : section === 'wishlist' ? (
          wishlist.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
              Your wishlist is empty. Tap the heart icon on any product to save it here.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {wishlist.map((p) => (
                <MarketplaceProductCard
                  key={p.id}
                  product={p}
                  currency={currency}
                  exchangeRate={exchangeRate}
                  wishlisted
                  onOpen={onOpenProduct}
                  onToggleWishlist={(id) => {
                    onToggleWishlist(id);
                    setWishlist((prev) => prev.filter((x) => x.id !== id));
                  }}
                />
              ))}
            </div>
          )
        ) : section === 'addresses' ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Add Shipping Address</h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input value={newAddr.label} onChange={(e) => setNewAddr((p) => ({ ...p, label: e.target.value }))} placeholder="Label (Home / Office)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.recipientName} onChange={(e) => setNewAddr((p) => ({ ...p, recipientName: e.target.value }))} placeholder="Recipient Name" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.phone} onChange={(e) => setNewAddr((p) => ({ ...p, phone: e.target.value }))} placeholder="Phone Number (+880...) *" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.whatsappNumber} onChange={(e) => setNewAddr((p) => ({ ...p, whatsappNumber: e.target.value }))} placeholder="WhatsApp Number (Optional)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.division} onChange={(e) => setNewAddr((p) => ({ ...p, division: e.target.value }))} placeholder="Division" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.district} onChange={(e) => setNewAddr((p) => ({ ...p, district: e.target.value }))} placeholder="District" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.upazilaThana} onChange={(e) => setNewAddr((p) => ({ ...p, upazilaThana: e.target.value }))} placeholder="Upazila / Thana" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.area} onChange={(e) => setNewAddr((p) => ({ ...p, area: e.target.value }))} placeholder="Area / Sector" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.postalCode} onChange={(e) => setNewAddr((p) => ({ ...p, postalCode: e.target.value }))} placeholder="Postcode" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={newAddr.messengerLink} onChange={(e) => setNewAddr((p) => ({ ...p, messengerLink: e.target.value }))} placeholder="Messenger Link (https://m.me/...)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
              </div>
              <input value={newAddr.streetAddress} onChange={(e) => setNewAddr((p) => ({ ...p, streetAddress: e.target.value }))} placeholder="Street / House address *" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
              <input value={newAddr.deliveryInstructions} onChange={(e) => setNewAddr((p) => ({ ...p, deliveryInstructions: e.target.value }))} placeholder="Delivery instructions (gate code, landmark, timing)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
              <button type="button" onClick={handleSaveAddress} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2.5 text-xs font-bold text-[#0B141A]">
                <Plus className="h-4 w-4" /> Save Address
              </button>
            </div>
            <div className="space-y-3">
              {(buyer?.addresses || []).length === 0 ? (
                <p className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                  No saved addresses yet.
                </p>
              ) : (
                buyer!.addresses.map((a) => (
                  <div key={a.id} className="flex items-start justify-between rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{a.label} — {a.recipientName}</p>
                      <p className="text-slate-500">{a.phone}</p>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">
                        {a.streetAddress}, {a.area ? `${a.area}, ` : ''}{a.division}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = buyer!.addresses.filter((x) => x.id !== a.id);
                        const res = await updateBuyerProfile({ addresses: next });
                        setBuyer(res.buyer);
                        onToast('Address removed.');
                      }}
                      className="p-1.5 text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : section === 'following' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {stores.length === 0 ? (
              <p className="col-span-full rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                You are not following any stores yet.
              </p>
            ) : (
              stores.map((s) => (
                <button
                  key={s.sellerId}
                  type="button"
                  onClick={() => onOpenStore(s.sellerId)}
                  className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-[#25D366] dark:border-[#24323B] dark:bg-[#111B21]"
                >
                  <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl bg-emerald-500/15 text-[#25D366]">
                    {s.logoUrl ? <img src={s.logoUrl} alt={s.storeName} className="h-full w-full object-cover" /> : <Store className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{s.storeName}</p>
                    <p className="text-[11px] text-slate-500">{s.followersCount} followers • {s.totalProductsCount} products</p>
                  </div>
                </button>
              ))
            )}
          </div>
        ) : section === 'payments' ? (
          <div className="space-y-4">
            <BuyerWalletPanel />
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs dark:border-emerald-500/30 dark:bg-emerald-500/10">
              <p className="font-bold text-emerald-900 dark:text-emerald-200">
                Real Taka (BDT) Supported Payment Gateways
              </p>
              <p className="mt-1 text-emerald-800 dark:text-emerald-300/90">
                bKash, Nagad, Rocket, SSLCommerz, Debit/Credit Cards (Visa / Mastercard / Amex), Bank Transfer &amp; Cash on Delivery.
              </p>
            </div>
            {payments.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                No completed or pending marketplace payments yet.
              </p>
            ) : (
              payments.map((p) => (
                <div key={p.paymentId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{p.providerLabel} • {p.orderId}</p>
                    <p className="font-mono text-[11px] text-slate-500">{p.externalTxId || p.bankTxId || p.paymentId}</p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-bold text-emerald-700 dark:text-[#25D366]">{formatMarketplacePrice(p.amountBdt, currency, exchangeRate)}</p>
                    <p className="text-[10px] font-bold uppercase text-slate-500">{p.status.replace(/_/g, ' ')}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : section === 'reviews' ? (
          <div className="space-y-3">
            {reviews.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                No reviews written yet. Rate delivered products from My Orders.
              </p>
            ) : (
              reviews.map((r) => (
                <div key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-500">★ {r.rating}/5 • {r.title || 'Verified Review'}</span>
                    <span className="text-[11px] text-slate-500">{new Date(r.createdAtMs).toLocaleDateString()}</span>
                  </div>
                  <p className="mt-1.5 text-slate-700 dark:text-slate-300">{r.comment}</p>
                  <button type="button" onClick={() => onOpenProduct(r.productId)} className="mt-2 font-semibold text-[#F85606] hover:underline">
                    View Product
                  </button>
                </div>
              ))
            )}
          </div>
        ) : section === 'coupons' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {coupons.length === 0 ? (
              <div className="col-span-full space-y-3 rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                <p>No collected coupons yet.</p>
                {onOpenVouchers && (
                  <button type="button" onClick={onOpenVouchers} className="rounded-xl bg-[#F85606] px-4 py-2 font-bold text-white">
                    Open Voucher Center
                  </button>
                )}
              </div>
            ) : (
              coupons.map((c) => (
                <div key={c.id} className="rounded-2xl border border-dashed border-[#25D366]/60 bg-emerald-500/5 p-4">
                  <p className="font-mono text-base font-extrabold text-emerald-700 dark:text-[#25D366]">{c.code}</p>
                  <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">{c.title}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {c.discountType === 'percent' ? `${c.discountValue}% off` : `৳${c.discountValue} off`} • Min spend ৳{c.minOrderAmountBdt}
                  </p>
                </div>
              ))
            )}
          </div>
        ) : section === 'recent' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {recent.length === 0 ? (
              <p className="col-span-full rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                No recently viewed products yet.
              </p>
            ) : (
              recent.map((p) => (
                <MarketplaceProductCard key={p.id} product={p} currency={currency} exchangeRate={exchangeRate} onOpen={onOpenProduct} />
              ))
            )}
          </div>
        ) : section === 'settings' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Language &amp; Regional</h3>
              <div className="flex gap-2">
                {(
                  [
                    { id: 'en', label: 'English' },
                    { id: 'bn', label: 'বাংলা (Bangla)' },
                  ] as const
                ).map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    disabled={savingPrefs}
                    onClick={() => void handlePrefChange({ language: lang.id })}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                      prefs.language === lang.id
                        ? 'bg-[#0E3526] text-white dark:bg-[#25D366] dark:text-[#0B141A]'
                        : 'border border-slate-200 bg-slate-50 text-slate-600 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-300'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-[#24323B] dark:bg-[#111B21]">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Notifications &amp; Privacy</h3>
              {(
                [
                  { key: 'notifyOrders', label: 'Order & Shipment Status Alerts', val: prefs.notifyOrders },
                  { key: 'notifyPromos', label: 'Flash Sales & Voucher Drops', val: prefs.notifyPromos },
                  { key: 'notifyLive', label: 'Followed Store Live Shopping Alerts', val: prefs.notifyLive },
                  { key: 'notifyMessages', label: 'Seller Chat & Support Replies', val: prefs.notifyMessages },
                  { key: 'twoStepAlerts', label: 'Login & Payment Security Alerts', val: prefs.twoStepAlerts },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-[#0B141A]"
                >
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={item.val}
                    disabled={savingPrefs}
                    onChange={(e) => void handlePrefChange({ [item.key]: e.target.checked })}
                    className="h-4 w-4 accent-[#25D366]"
                  />
                </label>
              ))}
            </div>

            <form onSubmit={handleSaveMobile} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-[#24323B] dark:bg-[#111B21]">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Mobile Number (+880)</h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
                  Used for parcel handovers and courier notifications. Updates take effect immediately without OTP.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="flex min-w-[210px] flex-1 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]">
                  <span className="flex items-center border-r border-slate-200 bg-slate-100 px-3 text-xs font-bold text-slate-600 dark:border-[#2A3942] dark:bg-[#162127] dark:text-slate-300">
                    +880
                  </span>
                  <input
                    type="tel"
                    required
                    value={mobileDraft}
                    onChange={(e) => setMobileDraft(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="min-w-0 flex-1 bg-transparent px-3 py-2 text-xs outline-none tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingMobile}
                  className="rounded-xl bg-[#00A859] px-4 py-2 text-xs font-bold text-white hover:bg-[#008E4B] disabled:opacity-60"
                >
                  {savingMobile ? 'Saving...' : 'Save Mobile'}
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-[#24323B] dark:bg-[#111B21]">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Security &amp; Password</h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={sendingReset}
                  onClick={() => void handlePasswordReset()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white dark:bg-[#25D366] dark:text-[#0B141A]"
                >
                  <KeyRound className="h-4 w-4" /> {sendingReset ? 'Sending...' : 'Send Password Reset Email'}
                </button>
                {emailVerified && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-[#25D366]">
                    <MailCheck className="h-4 w-4" /> Email Verified
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">NEXUS Marketplace Help Center</h2>
            <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                <p className="font-bold text-slate-900 dark:text-white">1. How do Buyer Escrow &amp; Returns work?</p>
                <p className="mt-1">Paid funds stay protected in escrow until your order is delivered. You can request a return with photo evidence or open a dispute directly from My Orders.</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                <p className="font-bold text-slate-900 dark:text-white">2. Which payment methods are accepted?</p>
                <p className="mt-1">Real Taka (BDT) via bKash, Nagad, Rocket, SSLCommerz, Debit/Credit Cards, Bank Transfer, and Cash on Delivery.</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                <p className="font-bold text-slate-900 dark:text-white">3. How do I earn and spend NEXUS Coins?</p>
                <p className="mt-1">Check in daily in the NEXUS Coins Center and complete delivered orders or verified reviews. Redeem coins directly at checkout.</p>
              </div>
            </div>
            {onOpenSupport && (
              <button
                type="button"
                onClick={onOpenSupport}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0E3526] px-4 py-2.5 text-xs font-bold text-white dark:bg-[#25D366] dark:text-[#0B141A]"
              >
                <MessageCircle className="h-4 w-4" /> Contact Support Now
              </button>
            )}
          </div>
        )}
      </div>

      {/* Review Modal (Verified Delivered Buyers Only: Overall + Sub-ratings + Photos + Video) */}
      {reviewTarget && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto ios-scroll bg-black/70 p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Review: {reviewTarget.productName}</h3>
              <button type="button" onClick={() => setReviewTarget(null)} className="rounded-lg p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-[#0B141A]">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 dark:text-white">Overall Rating</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" onClick={() => setRevRating(n)}>
                      <Star className={`h-5 w-5 ${n <= revRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                    </button>
                  ))}
                </div>
              </div>
              {(
                [
                  ['Product Quality', revQuality, setRevQuality],
                  ['Packaging', revPackaging, setRevPackaging],
                  ['Delivery Experience', revDelivery, setRevDelivery],
                ] as const
              ).map(([label, val, setter]) => (
                <div key={label} className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>{label}</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" onClick={() => setter(n)}>
                        <Star className={`h-3.5 w-3.5 ${n <= val ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <input value={revTitle} onChange={(e) => setRevTitle(e.target.value)} placeholder="Short headline" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <textarea value={revComment} onChange={(e) => setRevComment(e.target.value)} rows={3} placeholder="Share honest feedback about this product..." className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />

            {/* Photo Upload / URL + Video URL */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-3 text-xs dark:border-[#2A3942]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Add Review Photos ({revPhotos.length}/6)</span>
                <label className="cursor-pointer rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-[#0B141A] dark:text-slate-200">
                  <ImagePlus className="mr-1 inline h-3.5 w-3.5" /> Upload
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []).slice(0, Math.max(0, 6 - revPhotos.length));
                      if (!files.length) return;
                      try {
                        const compressed = await Promise.all(files.map((f) => compressMarketplaceImage(f, 800, 0.75)));
                        setRevPhotos((prev) => [...prev, ...compressed].slice(0, 6));
                      } catch {
                        onToast('Could not process image.');
                      }
                    }}
                  />
                </label>
              </div>
              <div className="flex gap-1.5">
                <input
                  value={revPhotoInput}
                  onChange={(e) => setRevPhotoInput(e.target.value)}
                  placeholder="Or paste photo HTTPS URL"
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#0B141A]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const u = revPhotoInput.trim();
                    if (/^https:\/\//i.test(u) && revPhotos.length < 6) {
                      setRevPhotos((prev) => [...prev, u]);
                      setRevPhotoInput('');
                    }
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold dark:border-[#2A3942]"
                >
                  Add
                </button>
              </div>
              {revPhotos.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {revPhotos.map((p, idx) => (
                    <div key={idx} className="relative">
                      <img src={p} alt="Review preview" className="h-12 w-12 rounded-lg object-cover" />
                      <button
                        type="button"
                        onClick={() => setRevPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute -right-1 -top-1 rounded-full bg-rose-600 p-0.5 text-white"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <input
                value={revVideoUrl}
                onChange={(e) => setRevVideoUrl(e.target.value)}
                placeholder="Optional review video HTTPS URL (.mp4, YouTube, etc.)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#0B141A]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewTarget(null)} className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await submitProductReview({
                      productId: reviewTarget.productId,
                      orderId: reviewTarget.orderId,
                      rating: revRating,
                      qualityRating: revQuality,
                      packagingRating: revPackaging,
                      deliveryRating: revDelivery,
                      title: revTitle,
                      comment: revComment,
                      photos: revPhotos,
                      videos: revVideoUrl.trim() ? [revVideoUrl.trim()] : [],
                      buyerAvatar: userAvatar || auth.currentUser?.photoURL || undefined,
                    });
                    onToast('Verified review published!');
                    setReviewTarget(null);
                    setRevTitle('');
                    setRevComment('');
                    setRevPhotos([]);
                    setRevVideoUrl('');
                    void loadAll();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to submit review.');
                  }
                }}
                className="rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]"
              >
                Submit Review
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dispute Modal */}
      {disputeTarget && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto ios-scroll bg-black/70 p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3942] dark:bg-[#111B21]">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Return / Refund Dispute
            </h3>
            <p className="text-xs text-slate-500">{disputeTarget.productName} • {disputeTarget.orderId}</p>
            <select value={dispType} onChange={(e) => setDispType(e.target.value as MarketplaceDispute['type'])} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]">
              <option value="return">Return Item</option>
              <option value="refund">Refund Request</option>
              <option value="damaged">Damaged Product</option>
              <option value="wrong_item">Wrong Item Received</option>
              <option value="missing_item">Missing Item</option>
              <option value="cod_issue">COD Issue</option>
            </select>
            <textarea value={dispReason} onChange={(e) => setDispReason(e.target.value)} rows={3} placeholder="Explain the issue..." className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDisputeTarget(null)} className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await openMarketplaceDispute({
                      orderId: disputeTarget.orderId,
                      groupId: disputeTarget.groupId,
                      productId: disputeTarget.productId,
                      type: dispType,
                      reason: dispReason,
                    });
                    onToast('Dispute submitted.');
                    setDisputeTarget(null);
                    setDispReason('');
                    void loadAll();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to submit dispute.');
                  }
                }}
                className="rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]"
              >
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upgraded Daraz-Style Package Return / Refund Modal */}
      {returnTarget && (
        <BuyerReturnRequestModal
          orderId={returnTarget.orderId}
          groupId={returnTarget.groupId}
          storeName={returnTarget.storeName}
          currency={currency}
          exchangeRate={exchangeRate}
          onClose={() => setReturnTarget(null)}
          onSubmitted={() => {
            setOrderFilter('return_refund');
            void loadAll();
          }}
          onToast={onToast}
        />
      )}

      {cancelTarget && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-4 backdrop-blur-[2px]">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto ios-scroll rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {cancelTarget.groupId ? `Cancel Package · ${cancelTarget.storeName || cancelTarget.groupId}` : `Cancel Order · ${cancelTarget.orderId}`}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
                  {cancelConfirmStep
                    ? 'Please confirm your cancellation. This action updates the seller immediately.'
                    : 'Select a reason to continue with your cancellation request.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCancelTarget(null);
                  setCancelConfirmStep(false);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1B2730]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!cancelConfirmStep ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Reason for cancellation (required)
                  </label>
                  {[
                    'Change of mind',
                    'Found a better price elsewhere',
                    'Ordered wrong variant / quantity',
                    'Delivery time is too long',
                    'Need to change shipping address',
                    'Payment or voucher issue',
                    'Other reason',
                  ].map((opt) => (
                    <label
                      key={opt}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs transition ${
                        cancelReasonChoice === opt
                          ? 'border-[#F85606] bg-orange-50/70 font-semibold text-[#F85606] dark:border-[#F85606] dark:bg-[#F85606]/10'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-[#2A3942] dark:text-slate-200 dark:hover:bg-[#18242C]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="cancelReasonChoice"
                        checked={cancelReasonChoice === opt}
                        onChange={() => setCancelReasonChoice(opt)}
                        className="accent-[#F85606]"
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    Additional description (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={cancelNotes}
                    onChange={(e) => setCancelNotes(e.target.value)}
                    placeholder="Add any extra details for the seller..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
                  />
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-[11px] leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  <strong>Cancellation & Refund Policy:</strong>{' '}
                  {cancelTarget.paymentStatus === 'paid' || cancelTarget.paymentStatus === 'partially_refunded'
                    ? `Your ${cancelTarget.paymentMethod.toUpperCase()} payment is eligible for an automatic refund request once cancelled.`
                    : 'Cash on Delivery / unpaid orders are cancelled immediately with zero charge.'}{' '}
                  If a package has already shipped, please use the Return option instead.
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCancelTarget(null)}
                    className="min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1B2730]"
                  >
                    Keep Order
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!cancelReasonChoice.trim()) {
                        onToast('Please choose a cancellation reason.');
                        return;
                      }
                      if (cancelReasonChoice === 'Other reason' && !cancelNotes.trim()) {
                        onToast('Please describe your reason.');
                        return;
                      }
                      setCancelConfirmStep(true);
                    }}
                    className="min-h-[40px] rounded-xl bg-[#F85606] px-4 py-2 text-xs font-bold text-white hover:bg-[#E04E05]"
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
                  <p><span className="text-slate-500">Order:</span> <strong className="font-mono text-slate-900 dark:text-white">{cancelTarget.orderId}</strong></p>
                  {cancelTarget.groupId && (
                    <p><span className="text-slate-500">Package:</span> <strong className="font-mono text-slate-900 dark:text-white">{cancelTarget.groupId}</strong></p>
                  )}
                  <p><span className="text-slate-500">Reason:</span> <strong className="text-rose-600 dark:text-rose-300">{cancelReasonChoice}</strong></p>
                  {cancelNotes.trim() && (
                    <p><span className="text-slate-500">Details:</span> {cancelNotes.trim()}</p>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={submittingCancel}
                    onClick={() => setCancelConfirmStep(false)}
                    className="min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={submittingCancel}
                    onClick={async () => {
                      const combinedReason = cancelNotes.trim()
                        ? `${cancelReasonChoice} — ${cancelNotes.trim()}`
                        : cancelReasonChoice;
                      const categoryMap: Record<string, MarketplaceCancellationReasonCategory> = {
                        'Change of mind': 'buyer_change_of_mind',
                        'Found a better price elsewhere': 'buyer_found_better_price',
                        'Ordered wrong variant / quantity': 'buyer_wrong_order',
                        'Delivery time is too long': 'buyer_delivery_delay_concern',
                        'Need to change shipping address': 'buyer_address_change',
                        'Payment or voucher issue': 'buyer_payment_issue',
                        'Other reason': 'other',
                      };
                      const reasonCategory: MarketplaceCancellationReasonCategory =
                        categoryMap[cancelReasonChoice] || 'other';
                      setSubmittingCancel(true);
                      try {
                        if (cancelTarget.groupId) {
                          const res = await cancelOrderPackage(cancelTarget.orderId, cancelTarget.groupId, combinedReason, reasonCategory);
                          onToast(
                            res.autoRestricted
                              ? 'Package cancelled. Repeated cancellations triggered temporary order restriction.'
                              : res.refund
                                ? 'Package cancelled & refund queued.'
                                : 'Package cancelled.'
                          );
                        } else {
                          const res = await cancelMyOrder(cancelTarget.orderId, combinedReason, reasonCategory);
                          onToast(
                            res.autoRestricted
                              ? 'Order cancelled. Repeated cancellations triggered temporary order restriction.'
                              : 'Order cancelled and seller notified.'
                          );
                        }
                        setCancelTarget(null);
                        setCancelConfirmStep(false);
                        setCancelNotes('');
                        void loadAll();
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Unable to cancel.');
                      } finally {
                        setSubmittingCancel(false);
                      }
                    }}
                    className="min-h-[40px] rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {submittingCancel ? 'Cancelling...' : 'Confirm Cancellation'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {trackerTarget && (
        <MarketplaceOrderTrackerModal
          orderId={trackerTarget.orderId}
          initialGroupId={trackerTarget.groupId}
          onClose={() => setTrackerTarget(null)}
          onToast={onToast}
        />
      )}

      {invoiceTarget && (
        <MarketplaceInvoiceModal
          orderId={invoiceTarget.orderId}
          groupId={invoiceTarget.groupId}
          onClose={() => setInvoiceTarget(null)}
          onToast={onToast}
          onTrackOrder={(oid, gid) => setTrackerTarget({ orderId: oid, groupId: gid })}
        />
      )}
    </div>
  );
};
