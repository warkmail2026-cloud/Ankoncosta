import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Crown,
  Info,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import {
  ManualPaymentRequestRecord,
  NexusBankAccount,
  NexusBankConfig,
  PlanBillingCycle,
  PlanPaymentMethod,
  SubscriptionDurationKey,
  SubscriptionPlanId,
} from '../types';
import {
  BillingStatusResponse,
  DURATION_PRESETS,
  formatBdt,
  formatPlanDate,
  paySubscriptionWithBank,
  resolveDurationPriceAndDays,
  submitManualPaymentRequest,
} from '../services/planPaymentService';
import {
  fetchNexusBankWorkspace,
  formatBankCurrency,
} from '../services/nexusBankService';
import { Avatar } from './Avatar';
import { PlanTierLogo, VerifiedBadge, VipBadge } from './VerifiedBadge';
import {
  CheckoutFlowStage,
  NexusPremiumCheckoutPanel,
} from './checkout/NexusPremiumCheckoutPanel';
import { PaymentBrandId, PaymentMethodLogo } from './checkout/PaymentMethodLogos';

interface PaymentChannelOption {
  id: string;
  name: string;
  accountNumber: string;
  accountType: string;
  accountTitle: string;
  instructions: string;
  accentColor: string;
}

interface BlueBadgePurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  billingStatus: BillingStatusResponse | null;
  userName: string;
  userHandle: string;
  userAvatarUrl?: string;
  userAvatarColor?: string;
  initialPlan?: Exclude<SubscriptionPlanId, 'free'>;
  initialDurationKey?: SubscriptionDurationKey;
  initialCustomDays?: number;
  initialView?: 'plans' | 'checkout';
  onRefresh: () => Promise<void>;
  previewMode?: boolean;
}

const EASE_CINEMATIC = [0.16, 1, 0.3, 1] as const;

const FLOW_STEPS = [
  { key: 'plan', label: 'Plan' },
  { key: 'method', label: 'Method' },
  { key: 'details', label: 'Details' },
  { key: 'submit', label: 'Submit' },
  { key: 'verify', label: 'Verification' },
  { key: 'active', label: 'Activation' },
] as const;

function mapStageToStepIndex(
  view: 'plans' | 'checkout',
  checkoutMode: 'gateways' | 'nexus_bank' | 'legacy',
  gatewayStage: CheckoutFlowStage,
  localState: false | 'processing' | 'pending' | 'success'
): number {
  if (view === 'plans') return 0;
  if (checkoutMode === 'gateways') {
    if (gatewayStage === 'method') return 1;
    if (gatewayStage === 'details') return 2;
    if (gatewayStage === 'submitting') return 3;
    if (gatewayStage === 'pending' || gatewayStage === 'rejected') return 4;
    if (gatewayStage === 'verified') return 5;
  }
  if (localState === 'processing') return 3;
  if (localState === 'pending') return 4;
  if (localState === 'success') return 5;
  return 2;
}

export const BlueBadgePurchaseModal: React.FC<BlueBadgePurchaseModalProps> = ({
  isOpen,
  onClose,
  billingStatus,
  userName,
  userHandle,
  userAvatarUrl,
  userAvatarColor = '#10B981',
  initialPlan = 'paid',
  initialDurationKey = '30d',
  initialCustomDays = 45,
  initialView = 'plans',
  onRefresh,
  previewMode = false,
}) => {
  const [view, setView] = useState<'plans' | 'checkout'>(initialView);
  const [selectedPlan, setSelectedPlan] = useState<Exclude<SubscriptionPlanId, 'free'>>(initialPlan);
  const [selectedDurationKey, setSelectedDurationKey] =
    useState<SubscriptionDurationKey>(initialDurationKey);
  const [customDaysInput, setCustomDaysInput] = useState<number>(initialCustomDays);
  const selectedCycle: PlanBillingCycle =
    selectedDurationKey === '365d'
      ? 'yearly'
      : selectedDurationKey === '30d'
        ? 'monthly'
        : 'custom';
  const [checkoutMode, setCheckoutMode] = useState<'gateways' | 'nexus_bank' | 'legacy'>('gateways');
  const [gatewayStage, setGatewayStage] = useState<CheckoutFlowStage>('method');
  const [bankWalletMethod, setBankWalletMethod] = useState<'bank_nxc' | 'bank_xp'>('bank_nxc');

  // NEXUS BANK live workspace state
  const [bankAccount, setBankAccount] = useState<NexusBankAccount | null>(null);
  const [bankConfig, setBankConfig] = useState<NexusBankConfig | null>(null);
  const [bankLoading, setBankLoading] = useState(false);

  // Legacy manual channel state
  const [selectedMethod, setSelectedMethod] = useState<PlanPaymentMethod>('bkash');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paymentDateStr, setPaymentDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [noteInput, setNoteInput] = useState('');

  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [localState, setLocalState] = useState<false | 'processing' | 'pending' | 'success'>(false);
  const [submittedRecord, setSubmittedRecord] = useState<ManualPaymentRequestRecord | null>(null);
  const [instantBankSuccess, setInstantBankSuccess] = useState<{
    planName: string;
    cycle: PlanBillingCycle;
    walletLabel: string;
    amountCharged: string;
    expiresAtMs: number;
  } | null>(null);
  const [copiedNum, setCopiedNum] = useState<string | null>(null);
  const [legacyConfirmOpen, setLegacyConfirmOpen] = useState(false);

  const cfg = billingStatus?.config;
  const sub = billingStatus?.subscription;
  const nowMs = billingStatus?.nowMs || Date.now();

  const availableLegacyChannels = useMemo<PaymentChannelOption[]>(() => {
    if (!cfg) return [];
    const list: PaymentChannelOption[] = [];
    if (cfg.bkash?.enabled && cfg.bkash.accountNumber?.trim()) {
      list.push({
        id: 'bkash',
        name: 'bKash',
        accountNumber: cfg.bkash.accountNumber.trim(),
        accountType: cfg.bkash.accountType || 'Personal / Merchant',
        accountTitle: cfg.bkash.accountTitle || 'Official Verification Desk',
        instructions:
          cfg.bkash.instructions ||
          'Send the exact BDT amount via bKash and enter your sender number and TrxID.',
        accentColor: '#E2136E',
      });
    }
    if (cfg.nagad?.enabled && cfg.nagad.accountNumber?.trim()) {
      list.push({
        id: 'nagad',
        name: 'Nagad',
        accountNumber: cfg.nagad.accountNumber.trim(),
        accountType: cfg.nagad.accountType || 'Personal / Merchant',
        accountTitle: cfg.nagad.accountTitle || 'Official Verification Desk',
        instructions:
          cfg.nagad.instructions ||
          'Send the exact BDT amount via Nagad and enter your sender number and TrxID.',
        accentColor: '#F7941D',
      });
    }
    if (Array.isArray(cfg.customMethods)) {
      for (const cm of cfg.customMethods) {
        if (cm.enabled && cm.accountNumber?.trim()) {
          list.push({
            id: cm.id,
            name: cm.name,
            accountNumber: cm.accountNumber.trim(),
            accountType: cm.accountType,
            accountTitle: cm.accountTitle,
            instructions: cm.instructions,
            accentColor: cm.accentColor || '#10B981',
          });
        }
      }
    }
    return list;
  }, [cfg]);

  const getCyclePriceAndDays = useCallback(
    (planId: SubscriptionPlanId, _cycle?: PlanBillingCycle) => {
      const tier = cfg?.plans?.[planId];
      if (!tier) return { price: 0, days: 30 };
      const res = resolveDurationPriceAndDays(
        tier,
        cfg,
        selectedDurationKey,
        customDaysInput
      );
      return { price: res.priceBdt, days: res.days };
    },
    [cfg, selectedDurationKey, customDaysInput]
  );

  // Only show enabled plans (Free + enabled Paid/Blue Badge/VIP)
  const visiblePlanIds = useMemo<SubscriptionPlanId[]>(() => {
    if (!cfg) return ['free', 'paid', 'vip'];
    const order: SubscriptionPlanId[] = ['free', 'paid', 'blue_badge', 'vip'];
    return order.filter((id) => {
      if (id === 'free') return true;
      return Boolean(cfg.plans?.[id]?.enabled);
    });
  }, [cfg]);

  useEffect(() => {
    if (!isOpen) return;
    setView(initialView);
    setSelectedPlan(initialPlan);
    setSelectedDurationKey(initialDurationKey);
    setCustomDaysInput(initialCustomDays);
    setCheckoutMode('gateways');
    setGatewayStage('method');
    setSubmittedRecord(null);
    setInstantBankSuccess(null);
    setSubmitError('');
    setLocalState(false);

    if (!previewMode) {
      setBankLoading(true);
      void fetchNexusBankWorkspace()
        .then((ws) => {
          setBankAccount(ws.account);
          setBankConfig(ws.config);
        })
        .catch(() => {
          setBankAccount(null);
          setBankConfig(null);
        })
        .finally(() => setBankLoading(false));
    }
  }, [isOpen, initialPlan, initialDurationKey, initialCustomDays, initialView, previewMode]);

  useEffect(() => {
    if (!isOpen || !cfg) return;
    const { price } = getCyclePriceAndDays(selectedPlan, selectedCycle);
    setAmountInput(String(price));
  }, [isOpen, cfg, selectedPlan, selectedCycle, selectedDurationKey, customDaysInput, getCyclePriceAndDays]);

  useEffect(() => {
    if (
      availableLegacyChannels.length > 0 &&
      !availableLegacyChannels.some((c) => c.id === selectedMethod)
    ) {
      setSelectedMethod(availableLegacyChannels[0].id);
    }
  }, [availableLegacyChannels, selectedMethod]);

  // Escape key closes full-screen experience cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleCopyNumber = async (num: string) => {
    if (!num) return;
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNum(num);
      window.setTimeout(() => setCopiedNum(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!isOpen || !cfg) return null;

  const activeChannel =
    availableLegacyChannels.find((c) => c.id === selectedMethod) ||
    availableLegacyChannels[0] ||
    null;

  const enabledFeatures = (cfg.features || [])
    .filter((f) => f.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const selectedTier = cfg.plans[selectedPlan] || {
    name: selectedPlan === 'vip' ? 'VIP' : selectedPlan === 'paid' ? 'Paid' : 'Blue Badge',
    tagline: 'Premium Verified Membership',
    enabled: true,
    aiTextDailyLimit: 100,
    aiImageDailyQuota: 10,
  };
  const { price: selectedPrice, days: selectedDays } = getCyclePriceAndDays(
    selectedPlan,
    selectedCycle
  );

  const isActivePaidOrVip = Boolean(
    sub &&
      sub.status === 'active' &&
      sub.planId !== 'free' &&
      (sub.expiresAtMs === 0 || sub.expiresAtMs > nowMs)
  );
  const startBaseMs =
    isActivePaidOrVip && sub && sub.expiresAtMs > nowMs ? sub.expiresAtMs : nowMs;
  const projectedExpiryMs = startBaseMs + selectedDays * 24 * 60 * 60 * 1000;

  // NEXUS BANK conversion equivalents
  const bdtPerNxc = Math.max(0.1, bankConfig?.bdtPerNxc || 2);
  const xpPerCredit = Math.max(1, bankConfig?.xpPerCredit || 10);
  const requiredNxc = Math.round(Math.max(0.5, selectedPrice / bdtPerNxc) * 100) / 100;
  const requiredXp = Math.max(1, Math.ceil((selectedPrice / bdtPerNxc) * xpPerCredit));
  const bankCurrencySymbol = bankConfig?.currencySymbol || 'NXC';

  const bankEnabled = bankConfig ? bankConfig.enabled : true;
  const nxcWalletAllowed =
    bankEnabled && (bankConfig ? bankConfig.virtualBalancePaymentEnabled : true);
  const xpWalletAllowed =
    bankEnabled &&
    (bankConfig ? bankConfig.xpPaymentEnabled && bankConfig.xpSpendingEnabled : true);

  const hasEnoughNxc = (bankAccount?.balance ?? 0) >= requiredNxc;
  const hasEnoughXp = (bankAccount?.xpAvailable ?? 0) >= requiredXp;

  const activeStepIndex = mapStageToStepIndex(view, checkoutMode, gatewayStage, localState);

  const handleOpenCheckout = (planId: Exclude<SubscriptionPlanId, 'free'>) => {
    setSelectedPlan(planId);
    setSubmitError('');
    setLocalState(false);
    setSubmittedRecord(null);
    setInstantBankSuccess(null);
    setGatewayStage('method');
    setView('checkout');
  };

  const handleNexusBankPay = async () => {
    if (previewMode || submitBusy) return;
    setSubmitBusy(true);
    setSubmitError('');
    setLocalState('processing');
    try {
      const res = await paySubscriptionWithBank({
        planId: selectedPlan,
        billingCycle: selectedCycle,
        walletMethod: bankWalletMethod,
        userName,
      });
      setInstantBankSuccess({
        planName: selectedTier.name,
        cycle: selectedCycle,
        walletLabel:
          bankWalletMethod === 'bank_xp'
            ? 'NEXUS BANK XP Wallet'
            : `NEXUS BANK (${bankCurrencySymbol})`,
        amountCharged:
          bankWalletMethod === 'bank_xp'
            ? `${res.xpCharged.toLocaleString()} XP`
            : formatBankCurrency(res.nxcCharged, bankCurrencySymbol),
        expiresAtMs: res.subscription.expiresAtMs || projectedExpiryMs,
      });
      setLocalState('success');
      await onRefresh();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to complete NEXUS BANK payment.'
      );
      setLocalState(false);
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleRequestLegacyConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode || !cfg?.paymentSystemEnabled || !activeChannel || submitBusy) return;
    if (!senderNumber.trim() || !transactionId.trim() || !amountInput.trim()) {
      setSubmitError('Please fill out Sender mobile, Transaction ID, and Amount first.');
      return;
    }
    setSubmitError('');
    setLegacyConfirmOpen(true);
  };

  const handleLegacyManualSubmit = async () => {
    if (previewMode || !cfg.paymentSystemEnabled || !activeChannel || submitBusy) return;
    setLegacyConfirmOpen(false);
    setSubmitBusy(true);
    setSubmitError('');
    setLocalState('processing');
    try {
      const record = await submitManualPaymentRequest({
        planId: selectedPlan,
        billingCycle: selectedCycle,
        durationKey: selectedDurationKey,
        customDurationDays: selectedDays,
        method: activeChannel.id,
        senderNumber: senderNumber.trim(),
        transactionId: transactionId.trim().toUpperCase(),
        amountBdt: Number(amountInput),
        paymentDateStr,
        note: noteInput.trim() || undefined,
        userName,
        userHandle,
      });
      setSubmittedRecord(record);
      setLocalState('pending');
      setSenderNumber('');
      setTransactionId('');
      setNoteInput('');
      await onRefresh();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit payment request.');
      setLocalState(false);
    } finally {
      setSubmitBusy(false);
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        <motion.div
          key="nexus-checkout-fullscreen-dialog"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: EASE_CINEMATIC }}
          className="fixed inset-0 z-[200] w-full h-[100dvh] max-h-[100dvh] bg-[#F6F8F7] dark:bg-[#050E0B] text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Subscription and Checkout"
        >
          {/* Ambient Green, Silver & Gold Background (GPU-composited only) */}
          <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
            <motion.div
              animate={{ x: [0, 30, 0], y: [0, 20, 0], opacity: [0.35, 0.5, 0.35] }}
              transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -top-32 -left-24 w-[460px] h-[460px] rounded-full bg-gradient-to-br from-[#10B981]/25 via-[#25D366]/10 to-transparent blur-3xl will-change-transform"
            />
            <motion.div
              animate={{ x: [0, -28, 0], y: [0, -24, 0], opacity: [0.22, 0.38, 0.22] }}
              transition={{ duration: 19, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -bottom-32 -right-20 w-[520px] h-[520px] rounded-full bg-gradient-to-tl from-[#D4AF37]/25 via-[#CBD5E1]/10 to-transparent blur-3xl will-change-transform"
            />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(203,213,225,0.08),transparent_60%)]" />
          </div>

          {/* Compact Top Bar with safe-area spacing */}
          <header className="nx-edge-header relative z-10 sm:px-6 lg:px-8 min-h-14 sm:min-h-16 bg-white/90 dark:bg-[#071310]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-emerald-500/15 flex items-center justify-between gap-3 py-2">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              {view === 'checkout' ? (
                <button
                  type="button"
                  onClick={() => {
                    setView('plans');
                    setSubmitError('');
                    setLocalState(false);
                  }}
                  aria-label="Back to plans"
                  className="min-w-[44px] min-h-[44px] -ml-2 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10 active:scale-95 transition-all"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              ) : (
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#10B981]/20 via-[#CBD5E1]/15 to-[#D4AF37]/25 border border-[#D4AF37]/30 flex items-center justify-center shrink-0">
                  <Crown className="w-4.5 h-4.5 text-[#D4AF37]" />
                </div>
              )}
              <span className="text-sm sm:text-base font-display font-bold tracking-tight whitespace-nowrap truncate">
                {view === 'plans' ? 'Nexus Subscriptions' : `Checkout · ${selectedTier.name}`}
              </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {previewMode && (
                <span className="hidden sm:inline text-xs font-medium text-amber-600 dark:text-amber-300 whitespace-nowrap">
                  Preview Mode
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close subscription page"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10 active:scale-95 transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Fully Responsive 6-Step Progress Indicator (No Horizontal Blowout) */}
          <div className="relative z-10 shrink-0 px-3 sm:px-6 lg:px-8 py-2 sm:py-2.5 bg-white/75 dark:bg-[#071310]/80 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70">
            {/* Tablet & Desktop: Expanded Stepper with labels */}
            <div className="hidden sm:flex max-w-4xl mx-auto items-center justify-between gap-2">
              {FLOW_STEPS.map((step, idx) => {
                const isDone = idx < activeStepIndex;
                const isActive = idx === activeStepIndex;
                return (
                  <React.Fragment key={step.key}>
                    <div className="flex items-center gap-2 shrink-0">
                      <motion.div
                        animate={{
                          scale: isActive ? 1.08 : 1,
                        }}
                        transition={{ duration: 0.25, ease: EASE_CINEMATIC }}
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold tabular-nums border transition-colors ${
                          isDone
                            ? 'bg-[#10B981] dark:bg-[#25D366] border-[#10B981] dark:border-[#25D366] text-white dark:text-[#05120E]'
                            : isActive
                              ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#B48A1E] dark:text-[#F5D061]'
                              : 'bg-transparent border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {isDone ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : idx + 1}
                      </motion.div>
                      <span
                        className={`text-xs whitespace-nowrap transition-colors ${
                          isActive
                            ? 'font-bold text-slate-900 dark:text-white'
                            : isDone
                              ? 'font-medium text-[#059669] dark:text-[#25D366]'
                              : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                    {idx < FLOW_STEPS.length - 1 && (
                      <div className="flex-1 min-w-[12px] h-[2px] bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                        <motion.div
                          initial={false}
                          animate={{ scaleX: idx < activeStepIndex ? 1 : 0 }}
                          transition={{ duration: 0.35, ease: EASE_CINEMATIC }}
                          style={{ transformOrigin: 'left center' }}
                          className="h-full bg-gradient-to-r from-[#10B981] via-[#25D366] to-[#D4AF37]"
                        />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Mobile Adaptive Stepper (Fits all phone screens seamlessly) */}
            <div className="sm:hidden flex items-center justify-between gap-1 w-full max-w-md mx-auto">
              {FLOW_STEPS.map((step, idx) => {
                const isDone = idx < activeStepIndex;
                const isActive = idx === activeStepIndex;
                return (
                  <React.Fragment key={step.key}>
                    <div className="flex items-center gap-1 shrink-0">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10.5px] font-bold tabular-nums border transition-colors ${
                          isDone
                            ? 'bg-[#10B981] dark:bg-[#25D366] border-[#10B981] dark:border-[#25D366] text-white dark:text-[#05120E]'
                            : isActive
                              ? 'bg-[#D4AF37]/25 border-[#D4AF37] text-[#B48A1E] dark:text-[#F5D061] ring-2 ring-[#D4AF37]/30'
                              : 'bg-transparent border-slate-300 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {isDone ? <Check className="w-3 h-3 stroke-[3]" /> : idx + 1}
                      </div>
                      {isActive && (
                        <span className="text-[11px] font-bold text-slate-900 dark:text-white max-w-[80px] truncate">
                          {step.label}
                        </span>
                      )}
                    </div>
                    {idx < FLOW_STEPS.length - 1 && (
                      <div className="flex-1 min-w-[6px] h-[2px] bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          style={{
                            width: idx < activeStepIndex ? '100%' : '0%',
                            transition: 'width 0.3s ease',
                          }}
                          className="h-full bg-gradient-to-r from-[#10B981] via-[#25D366] to-[#D4AF37]"
                        />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* Main Full-Screen Scrollable Body with Mobile Touch Optimization */}
          <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain ios-scroll fast-smooth-scroll">
            <AnimatePresence mode="wait">
              {view === 'plans' ? (
                <motion.div
                  key="plans-stage"
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -14 }}
                  transition={{ duration: 0.32, ease: EASE_CINEMATIC }}
                  className="w-full px-3 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6 sm:space-y-8 pb-[max(6rem,calc(5rem+env(safe-area-inset-bottom,0px)))] safe-x"
                >
                  {/* Editorial Hero */}
                  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                    <div className="space-y-3 max-w-2xl">
                      <p className="text-xs font-medium text-[#059669] dark:text-[#25D366] tracking-wide">
                        Verified Membership · Flexible Billing · Server-Verified Payments
                      </p>
                      <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] [text-wrap:balance]">
                        Choose your membership tier
                      </h1>
                      <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                        Unlock official verification badges, higher AI limits, priority calls, and exclusive themes with transparent pricing controlled by Admin.
                      </p>
                    </div>

                    {/* Active Account Preview + Billing Cycle Switcher */}
                    <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
                      <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white/80 dark:bg-[#0B1613]/85 border border-slate-200/80 dark:border-slate-700/60">
                        <Avatar name={userName} src={userAvatarUrl} color={userAvatarColor} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {userName}
                            </span>
                            {isActivePaidOrVip && <VerifiedBadge size="xs" />}
                            {sub?.vipBadge && <VipBadge size="xs" />}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {isActivePaidOrVip && sub
                              ? `Active until ${formatPlanDate(sub.expiresAtMs)}`
                              : userHandle || 'Free tier active'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white dark:bg-[#0B1613] p-1 border border-slate-200 dark:border-slate-700/60">
                        {DURATION_PRESETS.filter((preset) =>
                          Array.isArray(cfg.enabledDurations) && cfg.enabledDurations.length > 0
                            ? cfg.enabledDurations.includes(preset.key)
                            : true
                        ).map((preset) => {
                          const active = selectedDurationKey === preset.key;
                          return (
                            <button
                              key={preset.key}
                              type="button"
                              onClick={() => setSelectedDurationKey(preset.key)}
                              className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                                active
                                  ? 'text-[#05120E]'
                                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="cycleSwitchPill"
                                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                  className="absolute inset-0 rounded-lg bg-gradient-to-r from-[#10B981] to-[#25D366]"
                                />
                              )}
                              <span className="relative z-10">{preset.shortLabel}</span>
                            </button>
                          );
                        })}
                        {selectedDurationKey === 'custom' && (
                          <input
                            type="number"
                            min={cfg.customDurationMinDays || 3}
                            max={cfg.customDurationMaxDays || 730}
                            value={customDaysInput}
                            onChange={(e) =>
                              setCustomDaysInput(
                                Math.max(
                                  cfg.customDurationMinDays || 3,
                                  Math.min(
                                    cfg.customDurationMaxDays || 730,
                                    Math.round(Number(e.target.value) || 30)
                                  )
                                )
                              )
                            }
                            aria-label="Custom duration days"
                            className="w-16 h-8 px-2 rounded-lg bg-slate-100 dark:bg-[#111B21] border border-slate-200 dark:border-slate-700/60 text-xs font-bold tabular-nums text-center"
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Plan Cards Grid (All Admin-Enabled Plans) */}
                  <div
                    className={`grid grid-cols-1 md:grid-cols-2 ${
                      visiblePlanIds.length >= 4
                        ? 'xl:grid-cols-4'
                        : visiblePlanIds.length === 3
                          ? 'lg:grid-cols-3'
                          : 'lg:grid-cols-2'
                    } gap-5 items-stretch`}
                  >
                    {visiblePlanIds.map((pid, index) => {
                      const isFree = pid === 'free';
                      const isVip = pid === 'vip';
                      const isBlueBadge = pid === 'blue_badge';
                      const tier = cfg.plans[pid] || {
                        id: pid,
                        name: isVip ? 'VIP' : isBlueBadge ? 'Blue Badge' : isFree ? 'Free' : 'Paid',
                        tagline: isFree ? 'Core messaging & community' : 'Official membership tier',
                        enabled: true,
                        monthlyPriceBdt: 0,
                        yearlyPriceBdt: 0,
                        customPriceBdt: 0,
                        monthlyDurationDays: 30,
                        yearlyDurationDays: 365,
                        customDurationDays: 15,
                        aiTextDailyLimit: 25,
                        aiTextMonthlyLimit: 500,
                        aiImageDailyQuota: 2,
                      };
                      const { price, days } = getCyclePriceAndDays(pid, selectedCycle);
                      const isCurrent = sub?.planId === pid && sub?.status === 'active';
                      const planFeatures = enabledFeatures.filter((f) => f.plans.includes(pid));

                      const borderGlowClass = isVip
                        ? 'border-[#D4AF37]/60 shadow-[0_18px_48px_-22px_rgba(212,175,55,0.45)]'
                        : isBlueBadge
                          ? 'border-slate-300 dark:border-slate-400/50 shadow-[0_16px_42px_-22px_rgba(203,213,225,0.35)]'
                          : pid === 'paid'
                            ? 'border-[#10B981]/55 shadow-[0_18px_46px_-22px_rgba(16,185,129,0.4)]'
                            : 'border-slate-200 dark:border-slate-700/70';

                      return (
                        <motion.article
                          key={pid}
                          initial={{ opacity: 0, y: 20 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.36,
                            delay: Math.min(index * 0.06, 0.24),
                            ease: EASE_CINEMATIC,
                          }}
                          whileHover={{ y: -4 }}
                          className={`group relative rounded-3xl p-6 flex flex-col justify-between gap-6 border bg-white/95 dark:bg-[#0B1613]/95 overflow-hidden transition-shadow ${borderGlowClass}`}
                        >
                          {/* Subtle top metallic accent hairline */}
                          <div
                            className={`absolute inset-x-0 top-0 h-[2px] ${
                              isVip
                                ? 'bg-gradient-to-r from-transparent via-[#F5C542] to-transparent'
                                : pid === 'paid'
                                  ? 'bg-gradient-to-r from-transparent via-[#25D366] to-transparent'
                                  : isBlueBadge
                                    ? 'bg-gradient-to-r from-transparent via-[#CBD5E1] to-transparent'
                                    : 'bg-gradient-to-r from-transparent via-slate-400/40 to-transparent'
                            }`}
                            aria-hidden="true"
                          />

                          <div className="space-y-5">
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                                    {tier.name}
                                  </h2>
                                  {!isFree && <VerifiedBadge size="sm" />}
                                  {isVip && <VipBadge size="sm" />}
                                </div>
                                {isCurrent && (
                                  <span className="text-[11px] font-semibold text-[#059669] dark:text-[#25D366]">
                                    Active
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                {tier.tagline || (isVip ? 'Maximum limits & prestige' : 'Essential experience')}
                              </p>
                            </div>

                            {/* Animated Price Reveal */}
                            <AnimatePresence mode="wait">
                              <motion.div
                                key={`${pid}-${selectedCycle}-${price}`}
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -6 }}
                                transition={{ duration: 0.2, ease: EASE_CINEMATIC }}
                                className="flex items-baseline gap-2 pb-4 border-b border-slate-100 dark:border-slate-800/80"
                              >
                                <span
                                  className={`text-4xl font-display font-bold tracking-tight tabular-nums ${
                                    isVip
                                      ? 'text-[#B48A1E] dark:text-[#F5D061]'
                                      : pid === 'paid'
                                        ? 'text-[#059669] dark:text-[#25D366]'
                                        : 'text-slate-900 dark:text-white'
                                  }`}
                                >
                                  {formatBdt(price)}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {isFree ? 'forever' : `/ ${days} days`}
                                </span>
                              </motion.div>
                            </AnimatePresence>

                            {/* Quota Highlights */}
                            <div className="space-y-1.5 text-xs tabular-nums">
                              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                                <span>AI messages / day</span>
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {tier.aiTextDailyLimit < 0 ? 'Unlimited' : tier.aiTextDailyLimit}
                                </span>
                              </div>
                              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                                <span>AI images / day</span>
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {tier.aiImageDailyQuota < 0 ? 'Unlimited' : tier.aiImageDailyQuota}
                                </span>
                              </div>
                            </div>

                            {/* Benefits List */}
                            <ul className="space-y-2 pt-2">
                              {planFeatures.map((feat) => (
                                <li
                                  key={feat.id}
                                  className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed"
                                >
                                  <Check
                                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                                      isVip
                                        ? 'text-[#D4AF37]'
                                        : 'text-[#10B981] dark:text-[#25D366]'
                                    }`}
                                  />
                                  <span>{feat.label}</span>
                                </li>
                              ))}
                              {planFeatures.length === 0 && (
                                <li className="text-xs text-slate-500 dark:text-slate-400">
                                  {isFree
                                    ? 'Standard messaging, voice & video calls, communities, and stories.'
                                    : 'Verified membership benefits configured by Admin.'}
                                </li>
                              )}
                            </ul>
                          </div>

                          <div className="pt-2">
                            {isFree ? (
                              <div className="w-full min-h-[48px] rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-slate-700/60 flex items-center justify-center text-xs font-semibold text-slate-600 dark:text-slate-300">
                                {isCurrent ? 'Current Plan' : 'Included Baseline'}
                              </div>
                            ) : (
                              <motion.button
                                whileTap={{ scale: 0.98 }}
                                type="button"
                                onClick={() => handleOpenCheckout(pid as Exclude<SubscriptionPlanId, 'free'>)}
                                className={`w-full min-h-[48px] rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-md ${
                                  isVip
                                    ? 'bg-gradient-to-r from-[#D4AF37] via-[#E9C85E] to-[#C89D2C] text-[#0A0F0D] hover:brightness-105'
                                    : isBlueBadge
                                      ? 'bg-gradient-to-r from-[#CBD5E1] to-[#E2E8F0] text-[#0A0F0D] hover:brightness-105'
                                      : 'bg-gradient-to-r from-[#10B981] to-[#25D366] text-[#05120E] hover:brightness-105'
                                }`}
                              >
                                <span>{isCurrent ? `Renew ${tier.name}` : `Subscribe to ${tier.name}`}</span>
                                <ArrowRight className="w-4 h-4" />
                              </motion.button>
                            )}
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>

                  {/* Subtle Security Note */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#10B981] dark:text-[#25D366]" />
                      Online payments verify via signed provider webhooks. Manual transfers require Admin verification.
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
                      All pricing &amp; payment methods are controlled live by Admin
                    </span>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="checkout-stage"
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -24 }}
                  transition={{ duration: 0.3, ease: EASE_CINEMATIC }}
                  className="w-full px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5 sm:space-y-6 pb-[max(6rem,calc(5rem+env(safe-area-inset-bottom,0px)))] safe-x"
                >
                  {/* Selected Order Header */}
                  <div className="rounded-3xl bg-white/95 dark:bg-[#0B1613]/95 border border-[#10B981]/35 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <PlanTierLogo planId={selectedPlan} size="md" />
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {selectedDays} days validity · Expires {formatPlanDate(projectedExpiryMs)} · Price locked on submit
                        </p>
                        <h2 className="text-lg sm:text-xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <span>{selectedTier.name} Plan</span>
                          <VerifiedBadge size="xs" />
                          {selectedPlan === 'vip' && <VipBadge size="xs" />}
                        </h2>
                      </div>
                    </div>

                    <div className="text-left sm:text-right tabular-nums">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Plan Price</p>
                      <p className="text-2xl font-display font-bold text-[#059669] dark:text-[#25D366]">
                        {formatBdt(selectedPrice)}
                      </p>
                    </div>
                  </div>

                  {/* Checkout Source Switcher (Only shows real channels) */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutMode('gateways');
                        setSubmitError('');
                      }}
                      className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                        checkoutMode === 'gateways'
                          ? 'bg-[#10B981] dark:bg-[#25D366] border-[#10B981] dark:border-[#25D366] text-white dark:text-[#05120E]'
                          : 'bg-white dark:bg-[#0B1613] border-slate-200 dark:border-slate-700/60 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      MFS, Cards &amp; Bank Transfer
                    </button>
                    {bankEnabled && (nxcWalletAllowed || xpWalletAllowed) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutMode('nexus_bank');
                          setSubmitError('');
                          setLocalState(false);
                        }}
                        className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                          checkoutMode === 'nexus_bank'
                            ? 'bg-[#10B981] dark:bg-[#25D366] border-[#10B981] dark:border-[#25D366] text-white dark:text-[#05120E]'
                            : 'bg-white dark:bg-[#0B1613] border-slate-200 dark:border-slate-700/60 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        NEXUS BANK Wallet
                      </button>
                    )}
                    {availableLegacyChannels.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutMode('legacy');
                          setSubmitError('');
                          setLocalState(false);
                        }}
                        className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                          checkoutMode === 'legacy'
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#0A0F0D]'
                            : 'bg-white dark:bg-[#0B1613] border-slate-200 dark:border-slate-700/60 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Direct Manual Desk
                      </button>
                    )}
                  </div>

                  {/* Active Checkout Content */}
                  <AnimatePresence mode="wait">
                    {checkoutMode === 'gateways' ? (
                      <motion.div
                        key="mode-gateways"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: EASE_CINEMATIC }}
                      >
                        <NexusPremiumCheckoutPanel
                          purpose="subscription"
                          productTitle={`${selectedTier.name} (${selectedDays} days)`}
                          amountBdt={selectedPrice}
                          planId={selectedPlan}
                          billingCycle={selectedCycle}
                          durationDays={selectedDays}
                          userName={userName}
                          previewMode={previewMode}
                          onManualSubmitted={async () => {
                            await onRefresh();
                          }}
                          onVerified={async () => {
                            await onRefresh();
                          }}
                          onCheckoutStageChange={setGatewayStage}
                          onClose={onClose}
                        />
                      </motion.div>
                    ) : checkoutMode === 'nexus_bank' ? (
                      <motion.div
                        key="mode-bank"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: EASE_CINEMATIC }}
                        className="rounded-2xl bg-white dark:bg-[#0B1613] border border-slate-200 dark:border-slate-700/60 p-5 sm:p-6 space-y-5"
                      >
                        {localState === 'success' && instantBankSuccess ? (
                          <div className="text-center space-y-4 py-4">
                            <div className="w-16 h-16 mx-auto rounded-full bg-gradient-to-br from-[#25D366] to-[#059669] text-[#05120E] flex items-center justify-center">
                              <CheckCircle2 className="w-8 h-8" />
                            </div>
                            <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                              Welcome to {instantBankSuccess.planName}!
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-300 max-w-md mx-auto">
                              Paid {instantBankSuccess.amountCharged} via {instantBankSuccess.walletLabel}. Active until{' '}
                              {formatPlanDate(instantBankSuccess.expiresAtMs)}.
                            </p>
                            <button
                              type="button"
                              onClick={onClose}
                              className="min-h-[44px] px-7 rounded-xl bg-[#25D366] text-[#05120E] text-xs font-bold"
                            >
                              Return to Nexus Chat
                            </button>
                          </div>
                        ) : bankLoading ? (
                          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                            <span>Loading live NEXUS BANK balance...</span>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {nxcWalletAllowed && (
                                <button
                                  type="button"
                                  onClick={() => setBankWalletMethod('bank_nxc')}
                                  className={`p-4 rounded-2xl border text-left transition-all ${
                                    bankWalletMethod === 'bank_nxc'
                                      ? 'border-[#10B981] dark:border-[#25D366] bg-emerald-50/70 dark:bg-[#10221C]'
                                      : 'border-slate-200 dark:border-slate-700/60 bg-slate-50 dark:bg-[#07100E]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                                      <PaymentMethodLogo brand="nexus_nxc" className="h-6 w-9 rounded shrink-0" />
                                      Virtual Balance ({bankCurrencySymbol})
                                    </span>
                                    <span className="font-mono text-xs font-bold text-[#059669] dark:text-[#25D366] tabular-nums">
                                      {formatBankCurrency(requiredNxc, bankCurrencySymbol)}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                                    Available: {formatBankCurrency(bankAccount?.balance ?? 0, bankCurrencySymbol)}
                                    {!hasEnoughNxc && !previewMode ? ' · Insufficient' : ' · Server-verified instant'}
                                  </p>
                                </button>
                              )}
                              {xpWalletAllowed && (
                                <button
                                  type="button"
                                  onClick={() => setBankWalletMethod('bank_xp')}
                                  className={`p-4 rounded-2xl border text-left transition-all ${
                                    bankWalletMethod === 'bank_xp'
                                      ? 'border-[#D4AF37] bg-amber-500/10'
                                      : 'border-slate-200 dark:border-slate-700/60 bg-slate-50 dark:bg-[#07100E]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                                      <PaymentMethodLogo brand="nexus_xp" className="h-6 w-9 rounded shrink-0" />
                                      XP Wallet
                                    </span>
                                    <span className="font-mono text-xs font-bold text-[#B48A1E] dark:text-[#F5D061] tabular-nums">
                                      {requiredXp.toLocaleString()} XP
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                                    Available: {(bankAccount?.xpAvailable ?? 0).toLocaleString()} XP
                                    {!hasEnoughXp && !previewMode ? ' · Insufficient' : ' · Server-verified instant'}
                                  </p>
                                </button>
                              )}
                            </div>

                            {((bankWalletMethod === 'bank_nxc' && !hasEnoughNxc) ||
                              (bankWalletMethod === 'bank_xp' && !hasEnoughXp)) &&
                              !previewMode && (
                                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                                  <Coins className="w-4 h-4 shrink-0" />
                                  <span>
                                    Insufficient {bankWalletMethod === 'bank_nxc' ? bankCurrencySymbol : 'XP'} balance. Switch to MFS, Cards &amp; Bank Transfer instead.
                                  </span>
                                </div>
                              )}

                            {submitError && (
                              <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-500 flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>{submitError}</span>
                              </div>
                            )}

                            <button
                              type="button"
                              disabled={
                                submitBusy ||
                                previewMode ||
                                (bankWalletMethod === 'bank_nxc' && !hasEnoughNxc) ||
                                (bankWalletMethod === 'bank_xp' && !hasEnoughXp)
                              }
                              onClick={() => void handleNexusBankPay()}
                              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#10B981] to-[#25D366] hover:brightness-105 disabled:opacity-45 text-[#05120E] text-sm font-bold flex items-center justify-center gap-2"
                            >
                              {submitBusy ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <ShieldCheck className="w-4 h-4" />
                              )}
                              <span>
                                {previewMode
                                  ? 'Preview Mode (NEXUS BANK Ready)'
                                  : `Pay ${
                                      bankWalletMethod === 'bank_xp'
                                        ? `${requiredXp.toLocaleString()} XP`
                                        : formatBankCurrency(requiredNxc, bankCurrencySymbol)
                                    } & Activate`}
                              </span>
                            </button>
                          </>
                        )}
                      </motion.div>
                    ) : (
                      <motion.div
                        key="mode-legacy"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: EASE_CINEMATIC }}
                        className="rounded-2xl bg-white dark:bg-[#0B1613] border border-slate-200 dark:border-slate-700/60 p-5 sm:p-6 space-y-5"
                      >
                        {localState === 'pending' && submittedRecord ? (
                          <div className="text-center space-y-4 py-4">
                            <div className="w-16 h-16 mx-auto rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-400 flex items-center justify-center">
                              <Clock className="w-8 h-8" />
                            </div>
                            <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                              Pending Admin Verification
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-300 max-w-md mx-auto">
                              Reference <span className="font-mono font-bold text-[#059669] dark:text-[#25D366]">{submittedRecord.transactionIdNorm}</span> ({formatBdt(submittedRecord.amountBdt)}) has been queued for Administrator review.
                            </p>
                            <button
                              type="button"
                              onClick={onClose}
                              className="min-h-[44px] px-7 rounded-xl bg-[#25D366] text-[#05120E] text-xs font-bold"
                            >
                              Done
                            </button>
                          </div>
                        ) : !activeChannel ? (
                          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-4 flex items-center gap-3 text-xs text-amber-700 dark:text-amber-200">
                            <Info className="w-4 h-4 shrink-0" />
                            <span>No legacy manual receiving channels are enabled.</span>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                              {availableLegacyChannels.map((ch) => (
                                <button
                                  key={ch.id}
                                  type="button"
                                  onClick={() => setSelectedMethod(ch.id)}
                                  className={`p-3 rounded-xl border text-left transition-all ${
                                    selectedMethod === ch.id
                                      ? 'border-[#10B981] dark:border-[#25D366] bg-emerald-50/70 dark:bg-[#10221C]'
                                      : 'border-slate-200 dark:border-slate-700/60 bg-slate-50 dark:bg-[#07100E]'
                                  }`}
                                >
                                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {ch.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {ch.accountType}
                                  </p>
                                </button>
                              ))}
                            </div>

                            <div className="rounded-xl bg-slate-50 dark:bg-[#07100E] border border-slate-200 dark:border-slate-700/60 p-4 flex items-center justify-between gap-3">
                              <div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Send {formatBdt(selectedPrice)} to {activeChannel.name} ({activeChannel.accountType})
                                </p>
                                <p className="text-base font-mono font-bold text-[#059669] dark:text-[#25D366] mt-0.5">
                                  {activeChannel.accountNumber}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {activeChannel.accountTitle}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleCopyNumber(activeChannel.accountNumber)}
                                className="min-h-[40px] px-3 rounded-xl bg-slate-200/80 dark:bg-[#13221D] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                {copiedNum === activeChannel.accountNumber ? (
                                  <Check className="w-3.5 h-3.5 text-[#25D366]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                {copiedNum === activeChannel.accountNumber ? 'Copied' : 'Copy'}
                              </button>
                            </div>

                            <form onSubmit={handleRequestLegacyConfirm} className="space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <input
                                  type="text"
                                  required
                                  value={senderNumber}
                                  onChange={(e) => setSenderNumber(e.target.value)}
                                  placeholder="Sender mobile (017XXXXXXXX)"
                                  className="h-11 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs font-mono"
                                />
                                <input
                                  type="text"
                                  required
                                  value={transactionId}
                                  onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                                  placeholder="Transaction ID (TrxID)"
                                  className="h-11 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs font-mono uppercase"
                                />
                                <input
                                  type="number"
                                  required
                                  value={amountInput}
                                  onChange={(e) => setAmountInput(e.target.value)}
                                  className="h-11 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs tabular-nums"
                                />
                                <input
                                  type="date"
                                  required
                                  value={paymentDateStr}
                                  onChange={(e) => setPaymentDateStr(e.target.value)}
                                  className="h-11 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs"
                                />
                              </div>
                              <input
                                type="text"
                                maxLength={240}
                                value={noteInput}
                                onChange={(e) => setNoteInput(e.target.value)}
                                placeholder="Optional reference note"
                                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs"
                              />
                              {submitError && (
                                <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-500 flex items-center gap-2">
                                  <AlertTriangle className="w-4 h-4 shrink-0" />
                                  <span>{submitError}</span>
                                </div>
                              )}
                              <button
                                type="submit"
                                disabled={submitBusy || previewMode || !cfg.paymentSystemEnabled}
                                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#10B981] to-[#25D366] text-[#05120E] text-sm font-bold disabled:opacity-45"
                              >
                                {submitBusy ? 'Submitting...' : 'Submit for Admin Verification'}
                              </button>
                            </form>

                            {legacyConfirmOpen && (
                              <div
                                className="fixed inset-0 z-[250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
                                role="dialog"
                                aria-modal="true"
                              >
                                <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl bg-[#0B1613] border border-[#25D366]/45 p-5 sm:p-6 space-y-4 text-[#E9EDEF] shadow-2xl">
                                  <div className="flex items-center gap-3 pb-2 border-b border-[#1E352D]">
                                    <PaymentMethodLogo brand={activeChannel.id as PaymentBrandId} className="h-8 w-12 rounded shrink-0" />
                                    <div>
                                      <p className="text-sm font-bold text-white">
                                        Confirm {activeChannel.name} Payment
                                      </p>
                                      <p className="text-[11px] text-[#8696A0]">
                                        {selectedTier.name} · ৳{Number(amountInput || selectedPrice).toLocaleString()}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="rounded-xl bg-[#07100E] border border-[#1E352D] p-3 text-xs space-y-1 font-mono">
                                    <div className="flex justify-between">
                                      <span className="text-[#8696A0]">Sender</span>
                                      <span className="text-white">{senderNumber.trim()}</span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-[#8696A0]">TrxID</span>
                                      <span className="text-amber-300 font-bold">{transactionId.trim().toUpperCase()}</span>
                                    </div>
                                  </div>
                                  <div className="rounded-xl bg-[#10221C] border border-[#25D366]/35 p-3.5 text-center space-y-1.5">
                                    <p className="text-xs font-bold text-white">
                                      Are you sure all the payment information you provided is correct?
                                    </p>
                                    <p className="text-xs font-semibold text-[#25D366]">
                                      তুমি কি নিশ্চিত যে তোমার দেওয়া সব পেমেন্ট তথ্য সঠিক?
                                    </p>
                                  </div>
                                  <div className="grid grid-cols-2 gap-3">
                                    <button
                                      type="button"
                                      disabled={submitBusy}
                                      onClick={() => setLegacyConfirmOpen(false)}
                                      className="min-h-[44px] rounded-xl bg-[#13221D] border border-[#264137] text-xs font-bold uppercase text-slate-200"
                                    >
                                      BACK
                                    </button>
                                    <button
                                      type="button"
                                      disabled={submitBusy}
                                      onClick={() => void handleLegacyManualSubmit()}
                                      className="min-h-[44px] rounded-xl bg-gradient-to-r from-[#10B981] to-[#25D366] text-[#05120E] text-xs font-bold uppercase"
                                    >
                                      SUBMIT
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </AnimatePresence>
    </MotionConfig>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
