import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Flame,
  Gem,
  Info,
  Loader2,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Video,
  X,
  Zap,
} from 'lucide-react';
import {
  BillingStatusResponse,
  formatBdt,
  formatPlanDate,
  resolveDurationPriceAndDays,
  submitManualPaymentRequest,
} from '../../services/planPaymentService';
import type {
  CustomPaymentChannelConfig,
  PlanBillingCycle,
  PlanPaymentGlobalConfig,
  PlanTierConfig,
  SubscriptionDurationKey,
  SubscriptionPlanId,
} from '../../types';
import { PaymentBrandId, PaymentMethodLogo } from './PaymentMethodLogos';
import { VerifiedBadge, VipBadge } from '../VerifiedBadge';

export interface FacebookSubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  billingStatus: BillingStatusResponse | null;
  userName?: string;
  userHandle?: string;
  userAvatarUrl?: string;
  initialPlan?: Exclude<SubscriptionPlanId, 'free'>;
  initialCycle?: PlanBillingCycle;
  onRefresh?: () => Promise<void>;
  targetPeerUser?: {
    uid: string;
    name: string;
    handle: string;
    avatarUrl?: string;
    verified?: boolean;
    vipBadge?: boolean;
    planId?: SubscriptionPlanId;
  } | null;
}

interface AdminPaymentChannel {
  id: string;
  name: string;
  brand: PaymentBrandId;
  accountNumber: string;
  accountType: string;
  accountTitle: string;
  instructions: string;
  accentColor: string;
}

const EASE_FACEBOOK = [0.16, 1, 0.3, 1] as const;

export const FacebookSubscriptionModal: React.FC<FacebookSubscriptionModalProps> = ({
  isOpen,
  onClose,
  billingStatus,
  userName = 'Member',
  userHandle = '@user',
  userAvatarUrl,
  initialPlan = 'paid',
  initialCycle = 'monthly',
  onRefresh,
  targetPeerUser,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<Exclude<SubscriptionPlanId, 'free'>>(initialPlan);
  const [selectedDurationKey, setSelectedDurationKey] = useState<SubscriptionDurationKey>(
    initialCycle === 'yearly' ? '365d' : '30d'
  );
  const [customDaysInput, setCustomDaysInput] = useState<number>(45);

  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [senderNumber, setSenderNumber] = useState<string>('');
  const [transactionId, setTransactionId] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [successReceipt, setSuccessReceipt] = useState<{
    requestId: string;
    planName: string;
    amountBdt: number;
    channelName: string;
    transactionId: string;
    senderNumber: string;
    submittedAtMs: number;
  } | null>(null);

  const cfg = billingStatus?.config;
  const currentSub = billingStatus?.subscription;
  const isCurrentlySubscribed =
    currentSub && currentSub.status === 'active' && currentSub.expiresAtMs > Date.now();

  // Reset when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSelectedPlan(initialPlan);
    setSelectedDurationKey(initialCycle === 'yearly' ? '365d' : '30d');
    setSenderNumber('');
    setTransactionId('');
    setNoteInput('');
    setErrorMessage('');
    setSuccessReceipt(null);
    setCopiedKey(null);
  }, [isOpen, initialPlan, initialCycle]);

  // Compute Active Admin-Approved Payment Channels
  // As requested: "shudhu payment gulo admin select korbe"
  const adminChannels = useMemo<AdminPaymentChannel[]>(() => {
    if (!cfg) return [];
    const list: AdminPaymentChannel[] = [];

    // 1. bKash (Only if Admin selected and configured)
    if (cfg.bkash?.enabled && cfg.bkash.accountNumber?.trim()) {
      list.push({
        id: 'bkash',
        name: 'bKash',
        brand: 'bkash',
        accountNumber: cfg.bkash.accountNumber.trim(),
        accountType: cfg.bkash.accountType || 'Personal / Send Money',
        accountTitle: cfg.bkash.accountTitle || 'NEXUS Official',
        instructions:
          cfg.bkash.instructions ||
          'Open bKash App -> Send Money (or Payment) to the number above, then submit your sender number and Transaction ID (TrxID).',
        accentColor: '#E2136E',
      });
    }

    // 2. Nagad (Only if Admin selected and configured)
    if (cfg.nagad?.enabled && cfg.nagad.accountNumber?.trim()) {
      list.push({
        id: 'nagad',
        name: 'Nagad',
        brand: 'nagad',
        accountNumber: cfg.nagad.accountNumber.trim(),
        accountType: cfg.nagad.accountType || 'Personal / Send Money',
        accountTitle: cfg.nagad.accountTitle || 'NEXUS Official',
        instructions:
          cfg.nagad.instructions ||
          'Open Nagad App -> Send Money (or Merchant Pay) to the number above, then submit your sender number and Transaction ID (TrxID).',
        accentColor: '#F7941D',
      });
    }

    // 3. Custom Methods added by Admin (Rocket, Upay, Bank Transfer, Visa/Mastercard, etc.)
    if (Array.isArray(cfg.customMethods)) {
      for (const cm of cfg.customMethods) {
        if (cm.enabled && cm.accountNumber?.trim()) {
          const lower = cm.name.toLowerCase();
          let brand: PaymentBrandId = 'bank_transfer';
          if (lower.includes('rocket')) brand = 'rocket';
          else if (lower.includes('visa')) brand = 'visa';
          else if (lower.includes('mastercard')) brand = 'mastercard';
          else if (lower.includes('amex')) brand = 'amex';
          else if (lower.includes('paypal')) brand = 'paypal';

          list.push({
            id: cm.id,
            name: cm.name,
            brand,
            accountNumber: cm.accountNumber.trim(),
            accountType: cm.accountType || 'Official Account',
            accountTitle: cm.accountTitle || cm.name,
            instructions:
              cm.instructions ||
              `Transfer the exact amount to the official ${cm.name} account above, then enter your Transaction Reference below.`,
            accentColor: cm.accentColor || '#1877F2',
          });
        }
      }
    }

    return list;
  }, [cfg]);

  // Auto-select first admin channel if not selected
  useEffect(() => {
    if (adminChannels.length > 0 && !selectedChannelId) {
      setSelectedChannelId(adminChannels[0].id);
    }
  }, [adminChannels, selectedChannelId]);

  const selectedChannel = useMemo(
    () => adminChannels.find((c) => c.id === selectedChannelId) || adminChannels[0] || null,
    [adminChannels, selectedChannelId]
  );

  // Available Plan Tiers from Admin config
  const planTiers = useMemo(() => {
    const plans: Array<{
      id: Exclude<SubscriptionPlanId, 'free'>;
      name: string;
      tagline: string;
      badgeLabel: string;
      monthlyPriceBdt: number;
      yearlyPriceBdt: number;
      customPriceBdt: number;
      isBlue: boolean;
      isVip: boolean;
    }> = [];

    const pTier = cfg?.plans?.paid;
    if (pTier?.enabled !== false) {
      plans.push({
        id: 'paid',
        name: pTier?.name || 'Pro Subscriber',
        tagline: pTier?.tagline || 'Essential AI quota, custom themes and HD audio calling.',
        badgeLabel: pTier?.badgeLabel || 'PRO',
        monthlyPriceBdt: pTier?.monthlyPriceBdt ?? 150,
        yearlyPriceBdt: pTier?.yearlyPriceBdt ?? 1490,
        customPriceBdt: pTier?.customPriceBdt ?? 75,
        isBlue: false,
        isVip: false,
      });
    }

    const bTier = cfg?.plans?.blue_badge;
    if (bTier?.enabled !== false) {
      plans.push({
        id: 'blue_badge',
        name: bTier?.name || 'Blue Verified',
        tagline: bTier?.tagline || 'Official Facebook-style Blue Checkmark with priority AI boost.',
        badgeLabel: bTier?.badgeLabel || 'VERIFIED',
        monthlyPriceBdt: bTier?.monthlyPriceBdt ?? 299,
        yearlyPriceBdt: bTier?.yearlyPriceBdt ?? 2990,
        customPriceBdt: bTier?.customPriceBdt ?? 150,
        isBlue: true,
        isVip: false,
      });
    }

    const vTier = cfg?.plans?.vip;
    if (vTier?.enabled !== false) {
      plans.push({
        id: 'vip',
        name: vTier?.name || 'VIP Member',
        tagline: vTier?.tagline || 'Maximum AI limits, Golden Crown badge, 4K video & direct VIP desk.',
        badgeLabel: vTier?.badgeLabel || 'VIP CROWN',
        monthlyPriceBdt: vTier?.monthlyPriceBdt ?? 499,
        yearlyPriceBdt: vTier?.yearlyPriceBdt ?? 4990,
        customPriceBdt: vTier?.customPriceBdt ?? 250,
        isBlue: false,
        isVip: true,
      });
    }

    return plans;
  }, [cfg]);

  const currentPlanMeta = useMemo(() => {
    return planTiers.find((p) => p.id === selectedPlan) || planTiers[0] || null;
  }, [planTiers, selectedPlan]);

  const priceCalculation = useMemo(() => {
    if (!currentPlanMeta || !cfg) {
      return { priceBdt: 299, days: 30 };
    }
    const tier = cfg.plans?.[selectedPlan];
    if (!tier) {
      const p =
        selectedDurationKey === '365d'
          ? currentPlanMeta.yearlyPriceBdt
          : currentPlanMeta.monthlyPriceBdt;
      return { priceBdt: p, days: selectedDurationKey === '365d' ? 365 : 30 };
    }
    const resolved = resolveDurationPriceAndDays(
      tier,
      cfg,
      selectedDurationKey,
      customDaysInput
    );
    return { priceBdt: resolved.priceBdt, days: resolved.days };
  }, [currentPlanMeta, cfg, selectedPlan, selectedDurationKey, customDaysInput]);

  const handleCopyNumber = (num: string) => {
    if (!num) return;
    try {
      void navigator.clipboard.writeText(num);
      setCopiedKey(num);
      window.setTimeout(() => setCopiedKey(null), 2500);
    } catch {
      // Fallback
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChannel) {
      setErrorMessage('Please select a payment method configured by Administrator.');
      return;
    }
    const cleanSender = senderNumber.trim();
    const cleanTrx = transactionId.trim().toUpperCase();

    if (!cleanSender) {
      setErrorMessage('Please enter your sender mobile or account number.');
      return;
    }
    if (!cleanTrx || cleanTrx.length < 4) {
      setErrorMessage('Please enter a valid Transaction ID (TrxID) provided by your payment app.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    const cycle: PlanBillingCycle =
      selectedDurationKey === '365d'
        ? 'yearly'
        : selectedDurationKey === '30d'
          ? 'monthly'
          : 'custom';

    try {
      const todayStr = new Date().toISOString().slice(0, 10);
      const req = await submitManualPaymentRequest({
        planId: selectedPlan,
        billingCycle: cycle,
        durationKey: selectedDurationKey,
        customDurationDays: selectedDurationKey === 'custom' ? customDaysInput : undefined,
        method: selectedChannel.id as any,
        senderNumber: cleanSender,
        transactionId: cleanTrx,
        amountBdt: priceCalculation.priceBdt,
        paymentDateStr: todayStr,
        note: noteInput.trim() || undefined,
        userName,
        userHandle,
      });

      setSuccessReceipt({
        requestId: req.receiptNumber || req.id || `REQ-${Date.now()}`,
        planName: currentPlanMeta?.name || 'Subscription',
        amountBdt: priceCalculation.priceBdt,
        channelName: selectedChannel.name,
        transactionId: cleanTrx,
        senderNumber: cleanSender,
        submittedAtMs: Date.now(),
      });

      if (onRefresh) {
        void onRefresh();
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to submit payment request. Please check your network and try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fb-sub-title"
      >
        {/* Backdrop Scrim */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/65 backdrop-blur-sm"
        />

        {/* Facebook Subscription Sheet / Modal Card */}
        <motion.div
          initial={{ y: '100%', opacity: 0.8 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ duration: 0.3, ease: EASE_FACEBOOK }}
          className="relative w-full max-w-lg max-h-[92dvh] sm:max-h-[88vh] bg-white dark:bg-[#1C2730] text-slate-900 dark:text-[#E9EDEF] rounded-t-3xl sm:rounded-2xl shadow-2xl border-t sm:border border-slate-200 dark:border-[#2A3942] flex flex-col overflow-hidden z-10"
        >
          {/* Mobile Drag Handle */}
          <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-[#3B4A54]" />
          </div>

          {/* Facebook Header */}
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#2A3942] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#1877F2] to-[#42B72A] p-0.5 flex items-center justify-center shrink-0 shadow-sm">
                <div className="w-full h-full rounded-full bg-white dark:bg-[#111B21] flex items-center justify-center text-[#1877F2] overflow-hidden">
                  {targetPeerUser?.avatarUrl ? (
                    <img
                      src={targetPeerUser.avatarUrl}
                      alt={targetPeerUser.name}
                      className="w-full h-full object-cover"
                    />
                  ) : currentPlanMeta?.isVip ? (
                    <Crown className="w-5 h-5 text-amber-500 fill-amber-500/20" />
                  ) : currentPlanMeta?.isBlue ? (
                    <BadgeCheck className="w-5 h-5 text-[#1877F2] fill-[#1877F2]/20" />
                  ) : (
                    <Gem className="w-5 h-5 text-[#00A884]" />
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2
                    id="fb-sub-title"
                    className="text-base font-bold tracking-tight text-slate-900 dark:text-[#E9EDEF] truncate"
                  >
                    {targetPeerUser
                      ? `Subscribe to ${targetPeerUser.name}`
                      : currentPlanMeta?.name || 'NEXUS Subscription'}
                  </h2>
                  {currentPlanMeta?.isBlue && (
                    <BadgeCheck className="w-4 h-4 text-[#1877F2] fill-[#1877F2] shrink-0 inline" />
                  )}
                  {currentPlanMeta?.isVip && (
                    <Crown className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0 inline" />
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                  Billed via Admin-selected payment channels · Verified activation
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33] active:scale-95 transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {successReceipt ? (
              /* Success Screen (Facebook Receipt Style) */
              <div className="py-6 text-center space-y-4">
                <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 dark:text-[#25D366]">
                  <CheckCircle2 className="w-10 h-10 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-[#E9EDEF]">
                    Payment Submitted to Admin
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1 max-w-sm mx-auto leading-relaxed">
                    Your subscription request of{' '}
                    <span className="font-semibold text-slate-800 dark:text-[#E9EDEF]">
                      {formatBdt(successReceipt.amountBdt)}
                    </span>{' '}
                    via{' '}
                    <span className="font-semibold text-slate-800 dark:text-[#E9EDEF]">
                      {successReceipt.channelName}
                    </span>{' '}
                    has been submitted. The Administrator will verify your Transaction ID and
                    activate your subscription badge.
                  </p>
                </div>

                {/* Receipt Details Box */}
                <div className="rounded-2xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-4 text-left text-xs space-y-2.5">
                  <div className="flex justify-between items-center text-slate-600 dark:text-[#8696A0]">
                    <span>Reference ID</span>
                    <span className="font-mono text-slate-900 dark:text-[#E9EDEF] font-medium">
                      {successReceipt.requestId}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600 dark:text-[#8696A0]">
                    <span>Transaction ID (TrxID)</span>
                    <span className="font-mono text-slate-900 dark:text-[#E9EDEF] font-bold">
                      {successReceipt.transactionId}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600 dark:text-[#8696A0]">
                    <span>Sender Account</span>
                    <span className="font-mono text-slate-900 dark:text-[#E9EDEF]">
                      {successReceipt.senderNumber}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600 dark:text-[#8696A0]">
                    <span>Plan Requested</span>
                    <span className="font-semibold text-slate-900 dark:text-[#E9EDEF]">
                      {successReceipt.planName}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 dark:border-[#222E35] flex justify-between items-center">
                    <span className="font-semibold text-slate-700 dark:text-[#AEBAC1]">Status</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold text-[11px]">
                      <Clock className="w-3 h-3" />
                      Pending Admin Approval
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white font-semibold text-sm transition-colors shadow-md shadow-[#1877F2]/20"
                >
                  Done
                </button>
              </div>
            ) : (
              /* Subscription Setup & Checkout */
              <>
                {/* 1. Plan Selector Pills */}
                {planTiers.length > 1 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-[#AEBAC1] mb-2">
                      Choose Subscription Tier
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {planTiers.map((p) => {
                        const active = selectedPlan === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedPlan(p.id)}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              active
                                ? 'bg-[#1877F2]/10 border-[#1877F2] text-[#1877F2] dark:text-[#60A5FA] ring-1 ring-[#1877F2]'
                                : 'bg-slate-50 dark:bg-[#111B21] border-slate-200 dark:border-[#222E35] text-slate-700 dark:text-[#8696A0] hover:border-slate-300 dark:hover:border-[#374248]'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              {p.isVip ? (
                                <Crown className="w-4 h-4 text-amber-500" />
                              ) : p.isBlue ? (
                                <BadgeCheck className="w-4 h-4 text-[#1877F2]" />
                              ) : (
                                <Gem className="w-4 h-4 text-[#00A884]" />
                              )}
                              {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </div>
                            <p className="text-xs font-bold leading-tight truncate">{p.name}</p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-[#8696A0] mt-0.5">
                              ৳{p.monthlyPriceBdt}/mo
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2. Facebook-style Benefits Box */}
                <div className="rounded-2xl bg-gradient-to-b from-[#1877F2]/5 to-transparent dark:from-[#1877F2]/10 border border-[#1877F2]/20 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#1877F2] dark:text-[#60A5FA]">
                      Included with Subscription
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                      {formatBdt(priceCalculation.priceBdt)}
                      <span className="text-xs font-normal text-slate-500 dark:text-[#8696A0]">
                        {' '}
                        / {priceCalculation.days} days
                      </span>
                    </span>
                  </div>

                  <ul className="space-y-2 text-xs text-slate-700 dark:text-[#CFD9DF]">
                    <li className="flex items-start gap-2">
                      <div className="w-4 h-4 rounded-full bg-[#1877F2]/15 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                      <span>
                        {currentPlanMeta?.isVip ? (
                          <strong>Golden VIP Crown</strong>
                        ) : currentPlanMeta?.isBlue ? (
                          <strong>Official Blue Verified Badge</strong>
                        ) : (
                          <strong>Pro Subscriber Badge</strong>
                        )}{' '}
                        displayed next to your name across all chats and profiles.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="w-4 h-4 rounded-full bg-[#1877F2]/15 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                      <span>
                        Unlimited AI Mood Assistant, Re-engagement Notifications & Smart Quota.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="w-4 h-4 rounded-full bg-[#1877F2]/15 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                      <span>Unmetered HD voice/video calls and priority messaging speed.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="w-4 h-4 rounded-full bg-[#1877F2]/15 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                      <span>Verified account badge protection against impersonation.</span>
                    </li>
                  </ul>

                  {/* Duration Toggle Buttons */}
                  <div className="pt-2 border-t border-slate-200/60 dark:border-[#2A3942]/60 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedDurationKey('30d')}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                        selectedDurationKey === '30d'
                          ? 'bg-[#1877F2] text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-[#111B21] text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      1 Month (30d)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDurationKey('365d')}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                        selectedDurationKey === '365d'
                          ? 'bg-[#1877F2] text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-[#111B21] text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span>1 Year (365d)</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500 text-black font-extrabold">
                        Save 20%
                      </span>
                    </button>
                  </div>
                </div>

                {/* 3. Payment Methods (Admin Selected Only) */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">
                        Payment Method (Admin Approved)
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        Only channels selected and verified by Super Admin are shown
                      </p>
                    </div>
                    <span className="text-[11px] text-emerald-600 dark:text-[#25D366] font-medium inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Admin Verified
                    </span>
                  </div>

                  {adminChannels.length === 0 ? (
                    <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 text-center space-y-2">
                      <AlertCircle className="w-6 h-6 text-amber-500 mx-auto" />
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                        Payment Channels in Preparation Mode
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-[#8696A0] max-w-sm mx-auto">
                        {cfg?.preparationNotice ||
                          'The Super Admin is currently updating official payment channels. Please check back shortly.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {adminChannels.map((ch) => {
                        const isSelected = selectedChannel?.id === ch.id;
                        return (
                          <div
                            key={ch.id}
                            onClick={() => setSelectedChannelId(ch.id)}
                            className={`rounded-2xl border transition-all cursor-pointer overflow-hidden ${
                              isSelected
                                ? 'bg-[#1877F2]/5 dark:bg-[#1877F2]/10 border-[#1877F2] shadow-sm ring-1 ring-[#1877F2]'
                                : 'bg-slate-50 dark:bg-[#111B21] border-slate-200 dark:border-[#222E35] hover:border-slate-300 dark:hover:border-[#374248]'
                            }`}
                          >
                            <div className="p-3.5 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <PaymentMethodLogo brand={ch.brand} className="h-7 w-11 shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                                    {ch.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                                    {ch.accountType} · {ch.accountTitle}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div
                                  className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                                    isSelected
                                      ? 'border-[#1877F2] bg-[#1877F2] text-white'
                                      : 'border-slate-300 dark:border-[#3B4A54] bg-transparent'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                </div>
                              </div>
                            </div>

                            {/* Expanded Details when Selected */}
                            {isSelected && (
                              <div className="px-3.5 pb-3.5 pt-1 border-t border-[#1877F2]/15 dark:border-[#1877F2]/20 space-y-2.5">
                                <div className="rounded-xl bg-white dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-2.5 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="text-[10px] uppercase font-semibold text-slate-400 dark:text-[#8696A0] block">
                                      Official Receiving Number
                                    </span>
                                    <span className="text-sm font-mono font-bold text-slate-900 dark:text-[#E9EDEF] truncate block">
                                      {ch.accountNumber}
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      handleCopyNumber(ch.accountNumber);
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                                      copiedKey === ch.accountNumber
                                        ? 'bg-emerald-500 text-white'
                                        : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                                    }`}
                                  >
                                    {copiedKey === ch.accountNumber ? (
                                      <>
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Copied!</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>Copy</span>
                                      </>
                                    )}
                                  </button>
                                </div>

                                <p className="text-[11px] text-slate-600 dark:text-[#8696A0] leading-relaxed">
                                  {ch.instructions}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 4. Payment Submission Form */}
                {adminChannels.length > 0 && selectedChannel && (
                  <form onSubmit={handleSubmitPayment} className="space-y-3.5 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-[#AEBAC1] mb-1">
                          Your Sender Number / Account
                        </label>
                        <input
                          type="text"
                          required
                          value={senderNumber}
                          onChange={(e) => setSenderNumber(e.target.value)}
                          placeholder="e.g. 01XXXXXXXXX"
                          className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-mono text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:border-[#1877F2]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-[#AEBAC1] mb-1">
                          Transaction ID (TrxID)
                        </label>
                        <input
                          type="text"
                          required
                          value={transactionId}
                          onChange={(e) => setTransactionId(e.target.value)}
                          placeholder="e.g. BL829X4K"
                          className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-mono font-bold text-slate-900 dark:text-[#E9EDEF] uppercase focus:outline-none focus:border-[#1877F2]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-[#8696A0] mb-1">
                        Optional Note for Administrator
                      </label>
                      <input
                        type="text"
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder="e.g. Subscription for @myusername"
                        className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:border-[#1877F2]"
                      />
                    </div>

                    {errorMessage && (
                      <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3 flex items-start gap-2 text-xs text-rose-600 dark:text-rose-400">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    {/* Summary & Guarantee */}
                    <div className="pt-2 border-t border-slate-200 dark:border-[#222E35] flex items-center justify-between text-xs text-slate-500 dark:text-[#8696A0]">
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-emerald-500" />
                        256-bit Secure Verification
                      </span>
                      <span>Total: <strong>{formatBdt(priceCalculation.priceBdt)}</strong></span>
                    </div>

                    {/* Primary Facebook Action Button */}
                    <button
                      type="submit"
                      disabled={isSubmitting || adminChannels.length === 0}
                      className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-md shadow-[#1877F2]/25 inline-flex items-center justify-center gap-2 active:scale-[0.99]"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Submitting for Admin Verification...</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>Subscribe Now · {formatBdt(priceCalculation.priceBdt)}</span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
};
