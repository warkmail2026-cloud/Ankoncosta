import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Check,
  Clock,
  CreditCard,
  Download,
  History,
  LayoutDashboard,
  Layers,
  Loader2,
  Lock,
  Palette,
  Receipt,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Wallet,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  ManualPaymentRequestRecord,
  PlanTierConfig,
  SubscriptionDurationKey,
  SubscriptionPlanId,
} from '../types';
import {
  BillingStatusResponse,
  downloadSubscriptionReceipt,
  DURATION_PRESETS,
  formatBdt,
  formatPlanCountdown,
  formatPlanDate,
  isSubscriptionActiveWithBlueBadge,
  resolveDurationPriceAndDays,
} from '../services/planPaymentService';
import {
  CheckoutProviderPublicConfig,
  fetchPublicCheckoutConfig,
  NexusCheckoutPublicConfig,
} from '../services/nexusCheckoutService';
import { PlanTierLogo, VerifiedBadge, VipBadge } from './VerifiedBadge';
import { PaymentBrandId, PaymentMethodLogo } from './checkout/PaymentMethodLogos';
import { BlueBadgePurchaseModal } from './BlueBadgePurchaseModal';

interface SubscriptionDashboardViewProps {
  billingStatus: BillingStatusResponse | null;
  loading?: boolean;
  errorMsg?: string;
  userName: string;
  userHandle: string;
  userAvatarUrl?: string;
  userAvatarColor?: string;
  onRefresh: () => Promise<void>;
  onRequireAuth?: () => void;
  onOpenPurchaseModal?: (initialPlan?: Exclude<SubscriptionPlanId, 'free'>) => void;
}

type DashboardSection = 'overview' | 'plans' | 'duration' | 'payments' | 'history';

const EASE_CINEMATIC = [0.16, 1, 0.3, 1] as const;

const PREMIUM_SHOWCASE_PILLARS = [
  {
    title: 'Blue Verified Badge & Verified Profile',
    detail: 'Authentic checkmark next to your name across Chats, Groups, Search, Posts & Profiles.',
    icon: ShieldCheck,
    accent: 'text-[#1877F2]',
    bg: 'bg-[#1877F2]/12',
  },
  {
    title: 'Premium Frames, Themes & Animations',
    detail: 'Stand out with animated Blue/Gold profile frames, spotlight themes & UI motion.',
    icon: Sparkles,
    accent: 'text-sky-400',
    bg: 'bg-sky-500/12',
  },
  {
    title: 'Exclusive Chat Wallpapers & Effects',
    detail: 'Unlock exclusive chat gradients, custom patterns, stickers & rich message effects.',
    icon: Palette,
    accent: 'text-[#00A884] dark:text-[#25D366]',
    bg: 'bg-[#00A884]/12',
  },
  {
    title: 'Higher AI Limits & Priority Responses',
    detail: 'Expanded daily/monthly AI chat & image quotas with priority fast-track inference.',
    icon: Zap,
    accent: 'text-amber-400',
    bg: 'bg-amber-500/12',
  },
  {
    title: 'Priority Support, VIP Circle & Early Access',
    detail: 'Direct priority queue assistance, VIP circle access & early beta feature rollouts.',
    icon: Users,
    accent: 'text-violet-400',
    bg: 'bg-violet-500/12',
  },
  {
    title: 'Additional Account Security Options',
    detail: 'Enhanced session monitoring, login verification safeguards & priority recovery.',
    icon: Lock,
    accent: 'text-emerald-400',
    bg: 'bg-emerald-500/12',
  },
];

function getDurationIcon(key: SubscriptionDurationKey) {
  switch (key) {
    case '7d':
      return Clock;
    case '15d':
      return CalendarClock;
    case '30d':
      return Calendar;
    case '90d':
    case '180d':
      return CalendarRange;
    case '365d':
      return CalendarDays;
    case 'custom':
    default:
      return SlidersHorizontal;
  }
}

export const SubscriptionDashboardView: React.FC<SubscriptionDashboardViewProps> = ({
  billingStatus,
  loading = false,
  errorMsg = '',
  userName,
  userHandle,
  userAvatarUrl,
  userAvatarColor,
  onRefresh,
  onOpenPurchaseModal,
}) => {
  const [section, setSection] = useState<DashboardSection>('overview');
  const [selectedDurationKey, setSelectedDurationKey] = useState<SubscriptionDurationKey>('30d');
  const [customDays, setCustomDays] = useState<number>(45);
  const [selectedCheckoutPlan, setSelectedCheckoutPlan] =
    useState<Exclude<SubscriptionPlanId, 'free'>>('paid');
  const [checkoutConfig, setCheckoutConfig] = useState<NexusCheckoutPublicConfig | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);

  const [modalState, setModalState] = useState<{
    planId: Exclude<SubscriptionPlanId, 'free'>;
    view: 'plans' | 'checkout';
    durationKey: SubscriptionDurationKey;
    customDays: number;
  } | null>(null);

  const sub = billingStatus?.subscription;
  const cfg = billingStatus?.config;
  const quota = billingStatus?.quota;
  const requests = billingStatus?.requests || [];

  useEffect(() => {
    let active = true;
    setCheckoutLoading(true);
    void fetchPublicCheckoutConfig()
      .then((res) => {
        if (active) setCheckoutConfig(res);
      })
      .catch(() => {
        if (active) setCheckoutConfig(null);
      })
      .finally(() => {
        if (active) setCheckoutLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const latestPending = useMemo(
    () => requests.find((r) => r.status === 'pending') || null,
    [requests]
  );
  const latestRejected = useMemo(
    () => requests.find((r) => r.status === 'rejected') || null,
    [requests]
  );

  const visiblePlanIds = useMemo<SubscriptionPlanId[]>(() => {
    if (!cfg) return ['free', 'paid', 'vip'];
    const builtIn: SubscriptionPlanId[] = ['free', 'paid', 'blue_badge', 'vip'];
    const customKeys = Object.keys(cfg.plans || {}).filter((k) => !builtIn.includes(k));
    return [...builtIn, ...customKeys].filter(
      (pid) => pid === 'free' || (cfg.plans[pid] && cfg.plans[pid].enabled !== false)
    );
  }, [cfg]);

  const paidSelectablePlans = useMemo<Exclude<SubscriptionPlanId, 'free'>[]>(
    () => visiblePlanIds.filter((pid): pid is Exclude<SubscriptionPlanId, 'free'> => pid !== 'free'),
    [visiblePlanIds]
  );

  useEffect(() => {
    if (
      paidSelectablePlans.length > 0 &&
      !paidSelectablePlans.includes(selectedCheckoutPlan)
    ) {
      setSelectedCheckoutPlan(paidSelectablePlans[0]);
    }
  }, [paidSelectablePlans, selectedCheckoutPlan]);

  const enabledDurationPresets = useMemo(() => {
    if (!cfg?.enabledDurations || cfg.enabledDurations.length === 0) {
      return DURATION_PRESETS;
    }
    const filtered = DURATION_PRESETS.filter((p) => cfg.enabledDurations!.includes(p.key));
    return filtered.length > 0 ? filtered : DURATION_PRESETS;
  }, [cfg?.enabledDurations]);

  const getTier = (planId: SubscriptionPlanId): PlanTierConfig => {
    return (
      cfg?.plans?.[planId] || {
        id: planId,
        name:
          planId === 'blue_badge'
            ? 'Blue Badge'
            : planId === 'paid'
              ? 'Premium'
              : planId === 'vip'
                ? 'VIP'
                : 'Free',
        tagline:
          planId === 'free'
            ? 'Essential chat & community access'
            : 'Verified membership & expanded AI',
        enabled: true,
        monthlyPriceBdt: planId === 'blue_badge' ? 299 : planId === 'paid' ? 199 : planId === 'vip' ? 499 : 0,
        yearlyPriceBdt: planId === 'blue_badge' ? 2990 : planId === 'paid' ? 1990 : planId === 'vip' ? 4990 : 0,
        customPriceBdt: planId === 'blue_badge' ? 150 : planId === 'paid' ? 110 : planId === 'vip' ? 269 : 0,
        monthlyDurationDays: 30,
        yearlyDurationDays: 365,
        customDurationDays: 15,
        aiTextDailyLimit: planId === 'free' ? 20 : planId === 'vip' ? 500 : 120,
        aiTextMonthlyLimit: planId === 'free' ? 300 : planId === 'vip' ? 10000 : 2500,
        aiImageDailyQuota: planId === 'free' ? 2 : planId === 'vip' ? 40 : 12,
      }
    );
  };

  const launchPurchase = (
    planId: Exclude<SubscriptionPlanId, 'free'> = selectedCheckoutPlan,
    view: 'plans' | 'checkout' = 'checkout',
    durationKey: SubscriptionDurationKey = selectedDurationKey
  ) => {
    if (view === 'plans' && durationKey === '30d' && onOpenPurchaseModal) {
      onOpenPurchaseModal(planId);
      return;
    }
    setModalState({
      planId,
      view,
      durationKey,
      customDays,
    });
  };

  const resolveRequestMethodMeta = (req: ManualPaymentRequestRecord): { label: string; logoId: PaymentBrandId; tone: string } => {
    if (req.method === 'bank_nxc') {
      return { label: 'NEXUS BANK (NXC)', logoId: 'nexus_nxc', tone: 'text-emerald-600 dark:text-[#25D366]' };
    }
    if (req.method === 'bank_xp') {
      return { label: 'NEXUS BANK (XP)', logoId: 'nexus_xp', tone: 'text-amber-600 dark:text-amber-300' };
    }
    if (req.method === 'bkash') {
      return { label: 'bKash', logoId: 'bkash', tone: 'text-[#E2136E] dark:text-[#FF6AA8]' };
    }
    if (req.method === 'nagad') {
      return { label: 'Nagad', logoId: 'nagad', tone: 'text-[#D97706] dark:text-[#FBBF24]' };
    }
    const custom = cfg?.customMethods?.find((m) => m.id === req.method);
    return {
      label: req.methodLabel || custom?.name || req.method.toUpperCase(),
      logoId: 'bank_transfer',
      tone: 'text-[#1877F2]',
    };
  };

  if (loading && !billingStatus) {
    return (
      <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-[#8696A0]">
        <Loader2 className="w-6 h-6 animate-spin text-[#1877F2]" />
        <p className="text-xs font-medium">Loading subscription center...</p>
      </div>
    );
  }

  if (!cfg || !sub) {
    return (
      <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-500 space-y-2">
        <p className="font-semibold">Unable to load subscription status</p>
        <p className="text-xs opacity-90">{errorMsg || 'Please check your connection and try again.'}</p>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  const nowMs = billingStatus.nowMs || Date.now();
  const activeTier = billingStatus.activePlanTier;
  const hasBlueBadge = isSubscriptionActiveWithBlueBadge(sub, nowMs);
  const enabledFeatures = cfg.features
    .filter((f) => f.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const customMinDays = cfg.customDurationMinDays || 3;
  const customMaxDays = cfg.customDurationMaxDays || 730;
  const currentDurationQuote = resolveDurationPriceAndDays(
    getTier(selectedCheckoutPlan),
    cfg,
    selectedDurationKey,
    customDays
  );

  const providersRec = checkoutConfig?.providers;
  const getProvider = (id: keyof NonNullable<typeof providersRec>): CheckoutProviderPublicConfig | undefined =>
    providersRec ? providersRec[id] : undefined;
  const isProviderReady = (p?: CheckoutProviderPublicConfig): boolean =>
    Boolean(p && (p.active || p.apiConfigured || (p.manualEnabled && p.manualAccountNumber?.trim())));

  const paymentGroups: Array<{
    key: string;
    title: string;
    subtitle: string;
    items: Array<{
      id: string;
      brand: PaymentBrandId;
      name: string;
      sublabel: string;
      enabled: boolean;
      configured: boolean;
    }>;
  }> = [
    {
      key: 'bkash',
      title: 'bKash Mobile Financial Services',
      subtitle: 'Personal, Agent & Merchant channels',
      items: [
        {
          id: 'bkash_personal',
          brand: 'bkash_personal',
          name: 'bKash Personal',
          sublabel: getProvider('bkash_personal')?.manualAccountType || 'Send Money',
          enabled: getProvider('bkash_personal')?.enabled ?? cfg.bkash.enabled,
          configured: Boolean(
            isProviderReady(getProvider('bkash_personal')) || cfg.bkash.accountNumber?.trim()
          ),
        },
        {
          id: 'bkash_agent',
          brand: 'bkash_agent',
          name: 'bKash Agent',
          sublabel: getProvider('bkash_agent')?.manualAccountType || 'Cash Out',
          enabled: getProvider('bkash_agent')?.enabled ?? cfg.bkash.enabled,
          configured: Boolean(
            isProviderReady(getProvider('bkash_agent')) || cfg.bkash.accountNumber?.trim()
          ),
        },
        {
          id: 'bkash_merchant',
          brand: 'bkash_merchant',
          name: 'bKash Merchant',
          sublabel: getProvider('bkash_merchant')?.manualAccountType || 'Merchant Payment',
          enabled: getProvider('bkash_merchant')?.enabled ?? cfg.bkash.enabled,
          configured: Boolean(
            isProviderReady(getProvider('bkash_merchant')) || cfg.bkash.accountNumber?.trim()
          ),
        },
      ],
    },
    {
      key: 'nagad',
      title: 'Nagad Mobile Financial Services',
      subtitle: 'Personal, Agent & Merchant channels',
      items: [
        {
          id: 'nagad_personal',
          brand: 'nagad_personal',
          name: 'Nagad Personal',
          sublabel: getProvider('nagad_personal')?.manualAccountType || 'Send Money',
          enabled: getProvider('nagad_personal')?.enabled ?? cfg.nagad.enabled,
          configured: Boolean(
            isProviderReady(getProvider('nagad_personal')) || cfg.nagad.accountNumber?.trim()
          ),
        },
        {
          id: 'nagad_agent',
          brand: 'nagad_agent',
          name: 'Nagad Agent',
          sublabel: getProvider('nagad_agent')?.manualAccountType || 'Cash Out',
          enabled: getProvider('nagad_agent')?.enabled ?? cfg.nagad.enabled,
          configured: Boolean(
            isProviderReady(getProvider('nagad_agent')) || cfg.nagad.accountNumber?.trim()
          ),
        },
        {
          id: 'nagad_merchant',
          brand: 'nagad_merchant',
          name: 'Nagad Merchant',
          sublabel: getProvider('nagad_merchant')?.manualAccountType || 'Merchant Payment',
          enabled: getProvider('nagad_merchant')?.enabled ?? cfg.nagad.enabled,
          configured: Boolean(
            isProviderReady(getProvider('nagad_merchant')) || cfg.nagad.accountNumber?.trim()
          ),
        },
      ],
    },
    {
      key: 'cards',
      title: 'Card Payments',
      subtitle: 'Debit & credit cards through configured gateway',
      items: [
        {
          id: 'visa',
          brand: 'visa',
          name: 'Visa',
          sublabel: 'Debit & Credit',
          enabled: getProvider('visa')?.enabled ?? false,
          configured: isProviderReady(getProvider('visa')),
        },
        {
          id: 'mastercard',
          brand: 'mastercard',
          name: 'Mastercard',
          sublabel: 'Debit & Credit',
          enabled: getProvider('mastercard')?.enabled ?? false,
          configured: isProviderReady(getProvider('mastercard')),
        },
        {
          id: 'amex',
          brand: 'amex',
          name: 'American Express',
          sublabel: 'Credit Card',
          enabled: getProvider('amex')?.enabled ?? false,
          configured: isProviderReady(getProvider('amex')),
        },
        {
          id: 'stripe',
          brand: 'stripe',
          name: 'Card Gateway',
          sublabel: 'International cards',
          enabled: getProvider('stripe')?.enabled ?? false,
          configured: isProviderReady(getProvider('stripe')),
        },
      ],
    },
    {
      key: 'other',
      title: 'Bank Transfer, Rocket & International',
      subtitle: 'Direct transfer & global wallets',
      items: [
        {
          id: 'bank_transfer',
          brand: 'bank_transfer',
          name: 'Bank Transfer',
          sublabel: 'Local bank deposit',
          enabled: getProvider('bank_transfer')?.enabled ?? false,
          configured: isProviderReady(getProvider('bank_transfer')),
        },
        {
          id: 'rocket',
          brand: 'rocket',
          name: 'Rocket',
          sublabel: 'DBBL Mobile Banking',
          enabled: getProvider('rocket')?.enabled ?? false,
          configured: isProviderReady(getProvider('rocket')),
        },
        {
          id: 'paypal',
          brand: 'paypal',
          name: 'PayPal',
          sublabel: 'International checkout',
          enabled: getProvider('paypal')?.enabled ?? false,
          configured: isProviderReady(getProvider('paypal')),
        },
        ...(cfg.customMethods || [])
          .filter((cm) => cm.enabled)
          .map((cm) => ({
            id: cm.id,
            brand: 'bank_transfer' as PaymentBrandId,
            name: cm.name,
            sublabel: cm.accountType || 'Custom Channel',
            enabled: cm.enabled,
            configured: Boolean(cm.accountNumber?.trim()),
          })),
      ],
    },
  ];

  const navTabs: Array<{
    id: DashboardSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'plans', label: 'Plans', icon: Layers },
    { id: 'duration', label: 'Duration', icon: CalendarRange },
    { id: 'payments', label: 'Payment Center', icon: Wallet },
    { id: 'history', label: `History (${requests.length})`, icon: History },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-4 pb-[max(2rem,env(safe-area-inset-bottom,0px))] min-w-0">
        {/* Preparation Mode Notice Banner */}
        {!cfg.paymentSystemEnabled && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-4 flex items-start gap-3">
            <Clock className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                Payment System Currently in Preparation Mode
              </p>
              <p className="text-xs text-slate-600 dark:text-[#AEBAC1] mt-1 leading-relaxed">
                {cfg.preparationNotice}
              </p>
            </div>
          </div>
        )}

        {/* Animated NEXUS Luxury Header */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE_CINEMATIC }}
          className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#061812] via-[#0B141A] to-[#1A1608] border border-emerald-400/25 p-4 sm:p-6 text-white"
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px]"
            style={{
              background:
                'linear-gradient(90deg, rgba(16,185,129,0.8) 0%, rgba(203,213,225,0.85) 45%, rgba(24,119,242,0.8) 72%, rgba(212,175,55,0.9) 100%)',
            }}
          />
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <PlanTierLogo planId={sub.planId} size="lg" />
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-display font-bold truncate">
                    {userName}
                  </h2>
                  {hasBlueBadge && <VerifiedBadge size="sm" />}
                  {sub.vipBadge && hasBlueBadge && <VipBadge size="sm" />}
                </div>
                <p className="text-xs text-slate-300 tabular-nums">
                  {activeTier.name} Plan · {sub.status.toUpperCase()}
                  {sub.planId !== 'free' && sub.expiresAtMs > 0
                    ? ` · Expires ${formatPlanDate(sub.expiresAtMs)} (${formatPlanCountdown(sub.expiresAtMs, nowMs)})`
                    : ' · Baseline tier active'}
                </p>
                {(sub.purchasedTermsSnapshot || (sub.planId !== 'free' && sub.agreedPriceBdt && sub.agreedDurationDays)) && (
                  <p className="text-[11px] text-emerald-300/90 tabular-nums">
                    Locked rate:{' '}
                    {formatBdt(sub.purchasedTermsSnapshot?.priceBdt ?? sub.agreedPriceBdt ?? 0)} for{' '}
                    {sub.purchasedTermsSnapshot?.durationDays ?? sub.agreedDurationDays ?? 30} days
                    {' '}(unaffected by future price changes)
                  </p>
                )}
                {(sub.badgeStatus && sub.badgeStatus !== 'none') && (
                  <p className="text-[11px] text-sky-300/95 tabular-nums flex items-center gap-1.5 flex-wrap">
                    <VerifiedBadge size="xs" />
                    <span>
                      Blue Badge: {sub.badgeStatus.toUpperCase()}
                      {sub.badgeExpiresAtMs && sub.badgeExpiresAtMs > 0
                        ? ` · Valid until ${formatPlanDate(sub.badgeExpiresAtMs)}`
                        : ''}
                      {sub.badgeStatus === 'suspended' && sub.badgeSuspendedReason
                        ? ` (${sub.badgeSuspendedReason})`
                        : ''}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSection('plans')}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white transition-colors min-h-[42px]"
              >
                View Plans
              </button>
              <button
                type="button"
                onClick={() =>
                  launchPurchase(
                    sub.planId === 'free'
                      ? paidSelectablePlans[0] || 'paid'
                      : (sub.planId as Exclude<SubscriptionPlanId, 'free'>),
                    'checkout',
                    selectedDurationKey
                  )
                }
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#10B981] via-[#059669] to-[#D4AF37] hover:brightness-110 active:scale-[0.98] text-[#04110C] text-xs font-extrabold transition-all inline-flex items-center gap-1.5 min-h-[42px]"
              >
                <span>{hasBlueBadge ? 'Renew / Upgrade' : 'Upgrade Plan'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void onRefresh()}
                aria-label="Refresh subscription status"
                className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white min-w-[42px] min-h-[42px] flex items-center justify-center"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </motion.div>

        {/* Expiring Soon Alert */}
        {billingStatus.expiringSoon && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/40 p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                Your {activeTier.name} plan expires in{' '}
                <span className="font-bold">{formatPlanCountdown(sub.expiresAtMs, nowMs)}</span>.
                Renew early to keep your verified badge uninterrupted.
              </p>
            </div>
            {sub.planId !== 'free' && (
              <button
                type="button"
                onClick={() => launchPurchase(sub.planId as Exclude<SubscriptionPlanId, 'free'>, 'checkout')}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-[#0B141A] text-xs font-bold shrink-0"
              >
                Renew Now
              </button>
            )}
          </div>
        )}

        {/* Pending Verification Banner */}
        {latestPending && (
          <div className="rounded-2xl bg-sky-500/10 border border-sky-500/30 p-3.5 flex items-start gap-3">
            <Clock className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-sky-700 dark:text-sky-300">
                Pending Payment Verification · {resolveRequestMethodMeta(latestPending).label}
              </p>
              <p className="text-slate-600 dark:text-[#AEBAC1] mt-0.5 tabular-nums">
                {latestPending.planNameSnapshot || getTier(latestPending.planId).name} ·{' '}
                {formatBdt(latestPending.agreedPriceBdt ?? latestPending.amountBdt)} · TrxID{' '}
                <span className="font-mono font-semibold">{latestPending.transactionIdNorm}</span>
              </p>
            </div>
          </div>
        )}

        {/* Last Rejected Alert */}
        {latestRejected && requests[0]?.id === latestRejected.id && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/35 p-3.5 flex items-start gap-3">
            <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-rose-600 dark:text-rose-400">
                Recent Payment Submission Rejected
              </p>
              <p className="text-slate-600 dark:text-[#AEBAC1] mt-0.5">
                TrxID <span className="font-mono">{latestRejected.transactionIdNorm}</span>:{' '}
                {latestRejected.rejectionReason ||
                  'Verification failed. Check sender details and TrxID before resubmitting.'}
              </p>
            </div>
          </div>
        )}

        {/* Category Navigation (5 Distinct Icon-Based Sections) */}
        <div
          className="flex gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 dark:border-[#2A3942] no-scrollbar touch-pan-x"
          role="tablist"
          aria-label="Subscription categories"
        >
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(tab.id)}
                className={`relative px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors min-h-[40px] ${
                  active
                    ? 'bg-[#00A884] text-white'
                    : 'text-slate-600 dark:text-[#AEBAC1] hover:bg-slate-100 dark:hover:bg-[#202C33]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          {/* 1. OVERVIEW */}
          {section === 'overview' && (
            <motion.div
              key="sec-overview"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: EASE_CINEMATIC }}
              className="space-y-4"
            >
              {/* Current Plan Timeline & AI Quotas */}
              <div className="rounded-2xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] p-3.5 sm:p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111B21]/70 px-3.5 py-3">
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Start Date</p>
                    <p className="font-bold text-slate-900 dark:text-[#E9EDEF] mt-0.5">
                      {sub.planId === 'free'
                        ? 'Baseline'
                        : formatPlanDate(sub.startedAtMs || sub.verifiedAtMs)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111B21]/70 px-3.5 py-3">
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Expiry Date</p>
                    <p className="font-bold text-slate-900 dark:text-[#E9EDEF] mt-0.5">
                      {sub.planId === 'free' || sub.expiresAtMs === 0
                        ? 'Never'
                        : formatPlanDate(sub.expiresAtMs)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111B21]/70 px-3.5 py-3">
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Verified Badge</p>
                    <p className="font-bold mt-0.5 flex items-center gap-1.5">
                      {hasBlueBadge ? (
                        <>
                          <VerifiedBadge size="xs" />
                          <span className="text-[#1877F2]">Active</span>
                        </>
                      ) : (
                        <span className="text-slate-500 dark:text-[#8696A0]">Inactive</span>
                      )}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111B21]/70 px-3.5 py-3">
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Renewal Rule</p>
                    <p className="font-bold text-slate-900 dark:text-[#E9EDEF] mt-0.5">
                      {hasBlueBadge ? 'Extends active days' : 'Starts on approval'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-[#2A3942]/80 tabular-nums">
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111B21]/70 px-3.5 py-2.5">
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">AI Messages Today</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] mt-0.5">
                      {quota?.textToday ?? 0} /{' '}
                      {activeTier.aiTextDailyLimit < 0 ? 'Unlimited' : activeTier.aiTextDailyLimit}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111B21]/70 px-3.5 py-2.5">
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">AI Messages This Month</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] mt-0.5">
                      {quota?.textThisMonth ?? 0} /{' '}
                      {activeTier.aiTextMonthlyLimit < 0
                        ? 'Unlimited'
                        : activeTier.aiTextMonthlyLimit}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111B21]/70 px-3.5 py-2.5">
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">AI Images Today</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] mt-0.5">
                      {quota?.imageToday ?? 0} /{' '}
                      {activeTier.aiImageDailyQuota < 0 ? 'Unlimited' : activeTier.aiImageDailyQuota}
                    </p>
                  </div>
                </div>
              </div>

              {/* 6 Benefits Overview */}
              <div className="rounded-2xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] p-4 sm:p-5 space-y-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                    Premium Benefits Overview
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Unlocked automatically once payment is verified and approved.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {PREMIUM_SHOWCASE_PILLARS.map((pillar) => {
                    const Icon = pillar.icon;
                    return (
                      <div
                        key={pillar.title}
                        className="rounded-xl bg-slate-50 dark:bg-[#111B21]/80 border border-slate-200/80 dark:border-[#2A3942] p-3 flex items-start gap-2.5"
                      >
                        <div
                          className={`w-8 h-8 rounded-lg ${pillar.bg} flex items-center justify-center shrink-0`}
                        >
                          <Icon className={`w-4 h-4 ${pillar.accent}`} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] leading-snug">
                            {pillar.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#8696A0] mt-0.5 leading-relaxed">
                            {pillar.detail}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}

          {/* 2. PLANS CATEGORY */}
          {section === 'plans' && (
            <motion.div
              key="sec-plans"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: EASE_CINEMATIC }}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                    Subscription Plans
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                    Showing rates for {currentDurationQuote.days} days validity · Price locked upon purchase
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('duration')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2A3942] bg-white dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] inline-flex items-center gap-1.5"
                >
                  <CalendarRange className="w-3.5 h-3.5 text-[#00A884]" />
                  <span>Change Duration ({currentDurationQuote.days}d)</span>
                </button>
              </div>

              <div
                className={`grid grid-cols-1 sm:grid-cols-2 ${
                  visiblePlanIds.length >= 4
                    ? 'lg:grid-cols-4'
                    : visiblePlanIds.length === 3
                      ? 'lg:grid-cols-3'
                      : 'lg:grid-cols-2'
                } gap-3`}
              >
                {visiblePlanIds.map((planId) => {
                  const tier = getTier(planId);
                  const isCurrent = sub.planId === planId && sub.status === 'active';
                  const quote = resolveDurationPriceAndDays(
                    tier,
                    cfg,
                    selectedDurationKey,
                    customDays
                  );
                  const planFeatures = enabledFeatures.filter((f) => f.plans.includes(planId));
                  const isVip = planId === 'vip';
                  const isPaid = planId === 'paid';
                  const isBlue = planId === 'blue_badge';
                  const expiryBase =
                    hasBlueBadge && sub.expiresAtMs > nowMs ? sub.expiresAtMs : nowMs;
                  const expiryPreview =
                    planId === 'free'
                      ? 'Never'
                      : formatPlanDate(expiryBase + quote.days * 86400000);

                  return (
                    <motion.div
                      key={planId}
                      whileHover={{ y: -2 }}
                      transition={{ duration: 0.18, ease: EASE_CINEMATIC }}
                      className={`relative overflow-hidden rounded-2xl p-4 border flex flex-col justify-between gap-4 ${
                        isVip
                          ? 'bg-gradient-to-b from-[#D4AF37]/[0.10] via-white to-white dark:from-[#D4AF37]/[0.12] dark:via-[#161D22] dark:to-[#0F171A] border-[#D4AF37]/55'
                          : isBlue
                            ? 'bg-gradient-to-b from-[#1877F2]/[0.09] via-white to-white dark:from-[#1877F2]/[0.12] dark:via-[#161D22] dark:to-[#0F171A] border-[#1877F2]/50'
                            : isPaid
                              ? 'bg-gradient-to-b from-[#10B981]/[0.08] via-white to-white dark:from-[#10B981]/[0.11] dark:via-[#161D22] dark:to-[#0F171A] border-[#10B981]/50'
                              : isCurrent
                                ? 'bg-white dark:bg-[#182229] border-[#10B981]'
                                : 'bg-white dark:bg-[#182229] border-slate-200 dark:border-[#2A3942]'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <PlanTierLogo planId={planId} size="md" />
                            <div className="min-w-0">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                                {tier.name}
                              </h4>
                              <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                                {tier.highlightLabel || tier.tagline}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-baseline gap-1.5 tabular-nums">
                            <span className="text-2xl font-extrabold text-slate-900 dark:text-[#E9EDEF]">
                              {formatBdt(quote.priceBdt)}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-[#8696A0]">
                              {planId === 'free' ? 'forever' : `/ ${quote.days} days`}
                            </span>
                          </div>
                          {planId !== 'free' && quote.priceBdt > 0 && (
                            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] mt-0.5 tabular-nums">
                              {formatBdt(Math.round((quote.priceBdt / quote.days) * 10) / 10)} / day ·
                              Expires {expiryPreview}
                            </p>
                          )}
                        </div>

                        <div className="text-[11px] text-slate-600 dark:text-[#AEBAC1] bg-slate-50 dark:bg-[#111B21]/70 rounded-xl px-3 py-2 space-y-1 tabular-nums">
                          <div className="flex justify-between">
                            <span>AI Messages / day</span>
                            <span className="font-semibold">
                              {tier.aiTextDailyLimit < 0 ? 'Unlimited' : tier.aiTextDailyLimit}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>AI Messages / month</span>
                            <span className="font-semibold">
                              {tier.aiTextMonthlyLimit < 0 ? 'Unlimited' : tier.aiTextMonthlyLimit}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>AI Images / day</span>
                            <span className="font-semibold">
                              {tier.aiImageDailyQuota < 0 ? 'Unlimited' : tier.aiImageDailyQuota}
                            </span>
                          </div>
                        </div>

                        <ul className="space-y-1.5">
                          {planFeatures.slice(0, 8).map((feat) => (
                            <li
                              key={feat.id}
                              className="flex items-start gap-2 text-xs text-slate-700 dark:text-[#D1D7DB]"
                            >
                              <Check
                                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                  isVip
                                    ? 'text-[#D4AF37]'
                                    : isBlue
                                      ? 'text-[#1877F2]'
                                      : 'text-[#10B981] dark:text-[#34D399]'
                                }`}
                              />
                              <span>{feat.label}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {planId === 'free' ? (
                        <div className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-[#111B21] text-center text-xs font-semibold text-slate-600 dark:text-[#8696A0]">
                          {isCurrent ? 'Current Active Plan' : 'Included Baseline'}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => launchPurchase(planId, 'checkout', selectedDurationKey)}
                          className={`w-full py-2.5 rounded-xl text-xs font-bold transition-all min-h-[42px] inline-flex items-center justify-center gap-1.5 active:scale-[0.98] ${
                            isVip
                              ? 'bg-gradient-to-r from-[#D4AF37] to-[#F5D77A] text-[#1A1300]'
                              : isBlue
                                ? 'bg-gradient-to-r from-[#1877F2] to-[#0EA5E9] text-white'
                                : 'bg-gradient-to-r from-[#059669] to-[#10B981] text-white'
                          }`}
                        >
                          <span>
                            {isCurrent
                              ? `Renew · ${formatBdt(quote.priceBdt)}`
                              : `Subscribe · ${formatBdt(quote.priceBdt)}`}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* 3. DURATION CATEGORY */}
          {section === 'duration' && (
            <motion.div
              key="sec-duration"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: EASE_CINEMATIC }}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                    Select Subscription Duration
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Compare exact price, daily rate, validity, and projected expiry across durations.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {paidSelectablePlans.map((pid) => {
                    const tier = getTier(pid);
                    const active = selectedCheckoutPlan === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setSelectedCheckoutPlan(pid)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#AEBAC1] border border-slate-200 dark:border-[#2A3942]'
                        }`}
                      >
                        {tier.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {enabledDurationPresets.map((preset) => {
                  const Icon = getDurationIcon(preset.key);
                  const active = selectedDurationKey === preset.key;
                  const quote = resolveDurationPriceAndDays(
                    getTier(selectedCheckoutPlan),
                    cfg,
                    preset.key,
                    customDays
                  );
                  const expiryBase =
                    hasBlueBadge && sub.expiresAtMs > nowMs ? sub.expiresAtMs : nowMs;
                  const projectedExpiry = formatPlanDate(expiryBase + quote.days * 86400000);
                  const perDay = quote.days > 0 ? Math.round((quote.priceBdt / quote.days) * 10) / 10 : 0;

                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => setSelectedDurationKey(preset.key)}
                      className={`text-left rounded-2xl p-4 border transition-all space-y-2.5 ${
                        active
                          ? 'bg-[#00A884]/10 dark:bg-[#00A884]/15 border-[#00A884]'
                          : 'bg-white dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] hover:border-[#00A884]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#111B21] flex items-center justify-center shrink-0">
                          <Icon
                            className={`w-4 h-4 ${
                              active ? 'text-[#00A884] dark:text-[#25D366]' : 'text-slate-500 dark:text-[#AEBAC1]'
                            }`}
                          />
                        </div>
                        {preset.badge && (
                          <span className="text-[11px] font-bold text-[#00A884] dark:text-[#25D366]">
                            {preset.badge}
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                          {preset.label}
                        </p>
                        <p className="text-xl font-extrabold text-slate-900 dark:text-[#E9EDEF] tabular-nums mt-0.5">
                          {formatBdt(quote.priceBdt)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums mt-0.5">
                          {formatBdt(perDay)} / day · {quote.days} days
                        </p>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-[#AEBAC1] border-t border-slate-100 dark:border-[#2A3942] pt-2 tabular-nums">
                        Expires {projectedExpiry}
                      </p>
                    </button>
                  );
                })}
              </div>

              {selectedDurationKey === 'custom' && (
                <div className="rounded-2xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">
                      Custom Validity Length
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                      Allowed range: {customMinDays} to {customMaxDays} days
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={customMinDays}
                      max={customMaxDays}
                      value={customDays}
                      onChange={(e) =>
                        setCustomDays(
                          Math.max(
                            customMinDays,
                            Math.min(customMaxDays, Math.round(Number(e.target.value) || 30))
                          )
                        )
                      }
                      className="w-24 h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm font-bold text-center tabular-nums"
                    />
                    <span className="text-xs text-slate-500 dark:text-[#8696A0]">days</span>
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => launchPurchase(selectedCheckoutPlan, 'checkout', selectedDurationKey)}
                  className="px-5 py-3 rounded-xl bg-[#00A884] hover:brightness-105 text-white text-xs font-bold inline-flex items-center gap-2 min-h-[44px]"
                >
                  <span>
                    Continue to Payment · {getTier(selectedCheckoutPlan).name} ({currentDurationQuote.days}d ·{' '}
                    {formatBdt(currentDurationQuote.priceBdt)})
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}

          {/* 4. PAYMENT CENTER */}
          {section === 'payments' && (
            <motion.div
              key="sec-payments"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: EASE_CINEMATIC }}
              className="space-y-4"
            >
              <div className="rounded-2xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <PlanTierLogo planId={selectedCheckoutPlan} size="md" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">
                      {getTier(selectedCheckoutPlan).name} · {currentDurationQuote.days} days
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                      Total payable: {formatBdt(currentDurationQuote.priceBdt)} · Activation after verified approval
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => launchPurchase(selectedCheckoutPlan, 'checkout', selectedDurationKey)}
                  className="px-4 py-2.5 rounded-xl bg-[#00A884] text-white text-xs font-bold inline-flex items-center gap-1.5 min-h-[40px]"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Open Full Checkout</span>
                </button>
              </div>

              {checkoutLoading && !checkoutConfig && (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-[#8696A0]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#00A884]" />
                  <span>Checking configured payment channels...</span>
                </div>
              )}

              <div className="space-y-3">
                {paymentGroups.map((group) => (
                  <div
                    key={group.key}
                    className="rounded-2xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
                  >
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">
                        {group.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        {group.subtitle}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {group.items.map((item) => {
                        const available = item.enabled && item.configured;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              launchPurchase(selectedCheckoutPlan, 'checkout', selectedDurationKey)
                            }
                            className={`text-left rounded-xl p-3 border transition-colors flex items-center gap-3 ${
                              available
                                ? 'bg-slate-50 dark:bg-[#111B21]/80 border-slate-200 dark:border-[#2A3942] hover:border-[#00A884]'
                                : 'bg-slate-50/60 dark:bg-[#111B21]/40 border-slate-200/70 dark:border-[#2A3942]/60 opacity-70'
                            }`}
                          >
                            <PaymentMethodLogo brand={item.brand} className="w-11 h-7 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                                {item.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                                {item.sublabel} · {available ? 'Ready' : 'Setup pending'}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {/* 5. HISTORY & RECEIPTS */}
          {section === 'history' && (
            <motion.div
              key="sec-history"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: EASE_CINEMATIC }}
              className="rounded-2xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-[#2A3942] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#1877F2]" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                    Payment &amp; Verification History
                  </h4>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                  {requests.length} record{requests.length === 1 ? '' : 's'}
                </span>
              </div>

              {requests.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Receipt className="w-7 h-7 mx-auto text-slate-400" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-[#AEBAC1]">
                    No payment submissions yet
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Submitted transactions, approvals, and downloadable receipts will appear here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#2A3942]/70">
                  {requests.map((req) => {
                    const meta = resolveRequestMethodMeta(req);
                    const planName = req.planNameSnapshot || getTier(req.planId).name;
                    const priceShown = req.agreedPriceBdt ?? req.amountBdt;
                    return (
                      <div
                        key={req.id}
                        className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <PaymentMethodLogo brand={meta.logoId} className="w-10 h-6 shrink-0" />
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-bold text-slate-900 dark:text-[#E9EDEF]">
                              {planName}
                              <span className="font-normal text-slate-500 dark:text-[#8696A0]">
                                {' '}
                                · {meta.label}
                                {req.agreedDurationDays ? ` · ${req.agreedDurationDays} days` : ''}
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                              TrxID <span className="font-mono">{req.transactionIdNorm}</span> ·
                              Sender {req.senderNumber} · {req.paymentDateStr}
                              {req.receiptNumber ? ` · #${req.receiptNumber}` : ''}
                            </p>
                            {req.rejectionReason && (
                              <p className="text-[11px] text-rose-500">
                                Reason: {req.rejectionReason}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right tabular-nums">
                            <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                              {formatBdt(priceShown)}
                            </p>
                            <p
                              className={`text-[11px] font-bold uppercase ${
                                req.status === 'approved'
                                  ? 'text-[#008069] dark:text-[#25D366]'
                                  : req.status === 'rejected'
                                    ? 'text-rose-500'
                                    : 'text-sky-600 dark:text-sky-400'
                              }`}
                            >
                              {req.status}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => downloadSubscriptionReceipt(req, planName)}
                            className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-[#2A3942] bg-slate-50 dark:bg-[#111B21] text-slate-700 dark:text-[#E9EDEF] hover:border-[#00A884] text-[11px] font-semibold inline-flex items-center gap-1"
                            aria-label="Download receipt"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Receipt</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Full-Screen Animated Checkout Modal (preserves duration & plan pre-selection) */}
        {modalState && (
          <BlueBadgePurchaseModal
            isOpen
            onClose={() => setModalState(null)}
            billingStatus={billingStatus}
            userName={userName}
            userHandle={userHandle}
            userAvatarUrl={userAvatarUrl}
            userAvatarColor={userAvatarColor}
            initialPlan={modalState.planId}
            initialDurationKey={modalState.durationKey}
            initialCustomDays={modalState.customDays}
            initialView={modalState.view}
            onRefresh={onRefresh}
          />
        )}
      </div>
    </MotionConfig>
  );
};
