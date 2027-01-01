import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  Globe2,
  Landmark,
  Languages,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { PaymentMethodLogo } from './PaymentMethodLogos';
import {
  CheckoutCurrency,
  CheckoutProviderId,
  CheckoutProviderPublicConfig,
  CheckoutPurpose,
  CheckoutQuoteResponse,
  createHostedCheckoutSession,
  fetchCheckoutQuote,
  fetchMyCheckoutTransactions,
  fetchPublicCheckoutConfig,
  formatCheckoutMoney,
  NexusCheckoutPublicConfig,
  NexusCheckoutTransactionRecord,
  submitManualCheckoutPayment,
  verifyHostedCheckoutSession,
} from '../../services/nexusCheckoutService';
import type { NexusCardDurationType, PlanBillingCycle, SubscriptionPlanId } from '../../types';

export type CheckoutFlowStage =
  | 'method'
  | 'details'
  | 'submitting'
  | 'pending'
  | 'verified'
  | 'rejected';

interface NexusPremiumCheckoutPanelProps {
  purpose: CheckoutPurpose;
  productTitle: string;
  amountBdt: number;
  planId?: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle?: PlanBillingCycle;
  catalogId?: string;
  cardId?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  userName?: string;
  previewMode?: boolean;
  onManualSubmitted?: (tx: NexusCheckoutTransactionRecord) => Promise<void> | void;
  onVerified?: (tx: NexusCheckoutTransactionRecord) => Promise<void> | void;
  onCheckoutStageChange?: (stage: CheckoutFlowStage) => void;
  onClose?: () => void;
}

const CURRENCIES: CheckoutCurrency[] = ['USD', 'BDT', 'EUR', 'GBP'];
const MFS_IDS: CheckoutProviderId[] = [
  'bkash_personal',
  'bkash_agent',
  'bkash_merchant',
  'nagad_personal',
  'nagad_agent',
  'nagad_merchant',
  'rocket',
  'bkash',
  'nagad',
];
const CARD_IDS: CheckoutProviderId[] = ['visa', 'mastercard', 'amex', 'stripe'];
const OTHER_IDS: CheckoutProviderId[] = ['bank_transfer', 'paypal'];

const MANUAL_ALLOWED_SET = new Set<string>([
  'bkash',
  'bkash_personal',
  'bkash_agent',
  'bkash_merchant',
  'nagad',
  'nagad_personal',
  'nagad_agent',
  'nagad_merchant',
  'rocket',
  'bank_transfer',
]);

function downloadReceiptText(tx: NexusCheckoutTransactionRecord, productTitle: string): void {
  const lines = [
    '====================================================',
    '          NEXUS CHAT PRO — PAYMENT RECEIPT          ',
    '====================================================',
    `Reference ID   : ${tx.txId}`,
    `Date (UTC)     : ${new Date(tx.createdAtMs).toISOString()}`,
    `Product        : ${productTitle}`,
    `Provider       : ${tx.providerId.toUpperCase()} (${tx.category})`,
    `Mode           : ${tx.environment.toUpperCase()}`,
    `Base Amount    : ${formatCheckoutMoney(tx.baseAmount, tx.currency)}`,
    `Processing Fee : ${formatCheckoutMoney(tx.feeAmount, tx.currency)}`,
    `Total Payable  : ${formatCheckoutMoney(tx.totalAmount, tx.currency)}`,
    `Status         : ${tx.status.toUpperCase()}`,
    `Verification   : ${tx.approvalStatus.toUpperCase()}`,
    ...(tx.externalTrxId ? [`Trx / Ref ID   : ${tx.externalTrxId}`] : []),
    ...(tx.issuedCardIdCode ? [`Issued Card ID : ${tx.issuedCardIdCode}`] : []),
    '====================================================',
  ].join('\n');

  const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexus-receipt-${tx.txId}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const EASE_FINTECH = [0.16, 1, 0.3, 1] as const;

export const NexusPremiumCheckoutPanel: React.FC<NexusPremiumCheckoutPanelProps> = ({
  purpose,
  productTitle,
  amountBdt,
  planId,
  billingCycle,
  catalogId,
  cardId,
  durationType,
  durationDays,
  userName,
  previewMode = false,
  onManualSubmitted,
  onVerified,
  onCheckoutStageChange,
  onClose,
}) => {
  const [config, setConfig] = useState<NexusCheckoutPublicConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState('');

  const [selectedProviderId, setSelectedProviderId] = useState<CheckoutProviderId | null>(null);
  const [currency, setCurrency] = useState<CheckoutCurrency>('BDT');
  const [quote, setQuote] = useState<CheckoutQuoteResponse | null>(null);
  const [quoting, setQuoting] = useState(false);

  // Manual MFS / Bank Transfer fields
  const [senderNumber, setSenderNumber] = useState('');
  const [trxIdInput, setTrxIdInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [receiptTx, setReceiptTx] = useState<NexusCheckoutTransactionRecord | null>(null);
  const [instructionLang, setInstructionLang] = useState<'en' | 'bn'>('en');
  const [instructionsAck, setInstructionsAck] = useState(false);
  const [confirmModalMode, setConfirmModalMode] = useState<'hosted' | 'manual' | null>(null);

  const notifyStage = useCallback(
    (stage: CheckoutFlowStage) => {
      onCheckoutStageChange?.(stage);
    },
    [onCheckoutStageChange]
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingConfig(true);
    setConfigError('');
    void fetchPublicCheckoutConfig()
      .then((cfg) => {
        if (cancelled) return;
        setConfig(cfg);
        const activeList = Object.values(cfg.providers).filter((p) => p && p.active);
        if (activeList.length > 0) {
          const first = activeList[0];
          setSelectedProviderId(first.id);
          if ((first.category === 'bangladesh' || first.category === 'bank') && !(cfg.autoPaymentEnabled && first.apiConfigured)) {
            setCurrency('BDT');
          } else if (first.supportedCurrencies.includes(cfg.defaultCurrency)) {
            setCurrency(cfg.defaultCurrency);
          } else if (first.supportedCurrencies[0]) {
            setCurrency(first.supportedCurrencies[0] as CheckoutCurrency);
          }
          notifyStage('details');
        } else {
          setSelectedProviderId(null);
          notifyStage('method');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setConfigError(err instanceof Error ? err.message : 'Unable to load payment gateways.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [notifyStage]);

  const activeMfs = useMemo(
    () => (config ? MFS_IDS.map((id) => config.providers[id]).filter((p) => p && p.active) : []),
    [config]
  );
  const activeCards = useMemo(
    () => (config ? CARD_IDS.map((id) => config.providers[id]).filter((p) => p && p.active) : []),
    [config]
  );
  const activeOthers = useMemo(
    () => (config ? OTHER_IDS.map((id) => config.providers[id]).filter((p) => p && p.active) : []),
    [config]
  );
  const totalActiveCount = activeMfs.length + activeCards.length + activeOthers.length;

  const selectedProvider: CheckoutProviderPublicConfig | null = useMemo(() => {
    if (!config || !selectedProviderId) return null;
    const p = config.providers[selectedProviderId];
    return p && p.active ? p : null;
  }, [config, selectedProviderId]);

  useEffect(() => {
    setInstructionsAck(false);
    setConfirmModalMode(null);
    setSubmitError('');
  }, [selectedProviderId]);

  useEffect(() => {
    if (!selectedProvider) {
      setQuote(null);
      return;
    }
    if (!selectedProvider.supportedCurrencies.includes(currency)) {
      const nextCur = (selectedProvider.supportedCurrencies[0] || 'BDT') as CheckoutCurrency;
      setCurrency(nextCur);
      return;
    }
    if (previewMode) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    setQuoting(true);
    void fetchCheckoutQuote({
      purpose,
      providerId: selectedProvider.id,
      currency,
      planId,
      billingCycle,
      catalogId,
      cardId,
      durationType,
      durationDays,
    })
      .then((q) => {
        if (!cancelled) setQuote(q);
      })
      .catch(() => {
        if (!cancelled) setQuote(null);
      })
      .finally(() => {
        if (!cancelled) setQuoting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    selectedProvider,
    currency,
    purpose,
    planId,
    billingCycle,
    catalogId,
    cardId,
    durationType,
    durationDays,
    previewMode,
  ]);

  const fallbackBreakdown = useMemo(() => {
    if (quote) return quote;
    if (!config || !selectedProvider) {
      return {
        currency: 'BDT',
        baseAmount: amountBdt,
        feeAmount: 0,
        totalAmount: amountBdt,
      };
    }
    const cur = selectedProvider.supportedCurrencies.includes(currency)
      ? currency
      : (selectedProvider.supportedCurrencies[0] || 'BDT');
    const rate =
      cur === 'USD'
        ? config.usdToBdtRate || 120
        : cur === 'EUR'
          ? config.eurToBdtRate || 130
          : cur === 'GBP'
            ? config.gbpToBdtRate || 152
            : 1;
    const feeBdt =
      Math.round(
        (amountBdt * ((selectedProvider.feePercent || 0) / 100) +
          (selectedProvider.feeFixedBdt || 0)) *
          100
      ) / 100;
    const round = (val: number) => (cur === 'BDT' ? Math.round(val) : Math.round(val * 100) / 100);
    const base = round(amountBdt / rate);
    const fee = round(feeBdt / rate);
    return {
      currency: cur,
      baseAmount: base,
      feeAmount: fee,
      totalAmount: round(base + fee),
    };
  }, [quote, config, selectedProvider, currency, amountBdt]);

  const handleCopy = async (label: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard may be restricted in some WebViews
    }
  };

  const validateBeforeConfirm = (mode: 'hosted' | 'manual'): boolean => {
    if (!selectedProvider || !selectedProvider.active) {
      setSubmitError('Select an active payment method first.');
      return false;
    }
    if (
      selectedProvider.instructionsVisible !== false &&
      selectedProvider.instructionsMandatory &&
      !instructionsAck
    ) {
      setSubmitError(
        instructionLang === 'bn'
          ? 'অনুগ্রহ করে উপরের পেমেন্ট নির্দেশনা ও নিয়মাবলি নিশ্চিত করুন।'
          : 'Please confirm that you have read and followed the payment instructions above.'
      );
      return false;
    }
    if (mode === 'manual') {
      const sender = senderNumber.trim();
      const trx = trxIdInput.trim();
      if (!sender || sender.length < 4) {
        setSubmitError(
          selectedProvider.category === 'bank'
            ? 'Enter your sender bank account number or reference.'
            : `Enter your 11-digit ${selectedProvider.name} sender mobile number.`
        );
        return false;
      }
      if (!trx || trx.length < 4) {
        setSubmitError('Enter a valid Transaction / Reference ID (minimum 4 characters).');
        return false;
      }
    }
    setSubmitError('');
    return true;
  };

  const handleRequestHostedConfirmation = () => {
    if (!selectedProvider || !selectedProvider.active || !config?.autoPaymentEnabled || !selectedProvider.apiConfigured || busy || previewMode) {
      return;
    }
    if (!validateBeforeConfirm('hosted')) return;
    setConfirmModalMode('hosted');
  };

  const handleRequestManualConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProvider || !selectedProvider.active || !selectedProvider.manualEnabled || busy || previewMode) {
      return;
    }
    if (!MANUAL_ALLOWED_SET.has(selectedProvider.id)) return;
    if (!validateBeforeConfirm('manual')) return;
    setConfirmModalMode('manual');
  };

  const handleStartHostedPayment = async () => {
    if (!selectedProvider || !selectedProvider.active || !config?.autoPaymentEnabled || !selectedProvider.apiConfigured || busy || previewMode) {
      return;
    }
    setConfirmModalMode(null);
    setBusy(true);
    setSubmitError('');
    notifyStage('submitting');
    try {
      const idem = `nchk_${purpose}_${selectedProvider.id}_${Date.now()}`;
      const res = await createHostedCheckoutSession({
        purpose,
        providerId: selectedProvider.id,
        currency: fallbackBreakdown.currency,
        planId,
        billingCycle,
        catalogId,
        cardId,
        durationType,
        durationDays,
        userName,
        idempotencyKey: idem,
      });
      window.location.assign(res.checkoutUrl);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to start payment session.');
      setBusy(false);
      notifyStage('details');
    }
  };

  const handleSubmitManual = async () => {
    if (!selectedProvider || !selectedProvider.active || !selectedProvider.manualEnabled || busy || previewMode) {
      return;
    }
    if (!MANUAL_ALLOWED_SET.has(selectedProvider.id)) return;
    setConfirmModalMode(null);
    setBusy(true);
    setSubmitError('');
    setStatusNote('');
    notifyStage('submitting');
    try {
      const tx = await submitManualCheckoutPayment({
        purpose,
        providerId: selectedProvider.id as Parameters<typeof submitManualCheckoutPayment>[0]['providerId'],
        planId,
        billingCycle,
        catalogId,
        cardId,
        durationType,
        durationDays,
        senderNumber: senderNumber.trim(),
        transactionId: trxIdInput.trim().toUpperCase(),
        note: noteInput.trim() || undefined,
        userName,
      });
      setReceiptTx(tx);
      setSenderNumber('');
      setTrxIdInput('');
      setNoteInput('');
      notifyStage(
        tx.status === 'verified' ? 'verified' : tx.status === 'rejected' ? 'rejected' : 'pending'
      );
      await onManualSubmitted?.(tx);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit payment proof.');
      notifyStage('details');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshTxStatus = async () => {
    if (!receiptTx || checkingStatus) return;
    setCheckingStatus(true);
    setStatusNote('');
    try {
      if (receiptTx.environment !== 'manual') {
        const res = await verifyHostedCheckoutSession(receiptTx.txId);
        if (res.transaction) {
          setReceiptTx(res.transaction);
          if (res.transaction.status === 'verified') {
            notifyStage('verified');
            await onVerified?.(res.transaction);
          } else if (res.transaction.status === 'rejected' || res.transaction.status === 'failed') {
            notifyStage('rejected');
          } else {
            setStatusNote('Still awaiting confirmation from the payment provider.');
          }
        }
      } else {
        const list = await fetchMyCheckoutTransactions();
        const latest = list.find((t) => t.txId === receiptTx.txId);
        if (latest) {
          setReceiptTx(latest);
          if (latest.status === 'verified') {
            notifyStage('verified');
            await onVerified?.(latest);
          } else if (latest.status === 'rejected' || latest.status === 'failed') {
            notifyStage('rejected');
          } else {
            setStatusNote('Still queued for Admin verification.');
          }
        } else {
          setStatusNote('Transaction record not updated yet. Check back shortly.');
        }
      }
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Unable to check status right now.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleRetryPayment = () => {
    setReceiptTx(null);
    setSubmitError('');
    setStatusNote('');
    notifyStage(selectedProvider ? 'details' : 'method');
  };

  if (loadingConfig) {
    return (
      <div className="rounded-2xl bg-[#0B1613] border border-emerald-500/20 p-8 flex flex-col items-center justify-center gap-3 text-xs text-slate-300">
        <Loader2 className="w-6 h-6 animate-spin text-[#25D366]" />
        <span>Loading enabled payment methods...</span>
      </div>
    );
  }

  if (configError || !config) {
    return (
      <div className="rounded-2xl bg-rose-500/10 border border-rose-500/35 p-4 text-xs text-rose-600 dark:text-rose-200 flex items-center gap-2.5">
        <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
        <span>{configError || 'Checkout service is temporarily unavailable.'}</span>
      </div>
    );
  }

  // ===== SUBMISSION LOADING OVERLAY =====
  if (busy && !receiptTx) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.25, ease: EASE_FINTECH }}
        className="rounded-2xl bg-white dark:bg-[#0B1613] border border-emerald-500/30 p-10 text-center space-y-5"
      >
        <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 1.4, repeat: Infinity, ease: 'linear' }}
            className="absolute inset-0 rounded-full border-2 border-emerald-500/20 border-t-[#25D366] border-r-amber-400/70"
          />
          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#10B981]/25 to-[#D4AF37]/20 flex items-center justify-center">
            <Lock className="w-5 h-5 text-[#25D366]" />
          </div>
        </div>
        <div className="space-y-1.5">
          <h4 className="text-base font-display font-bold text-slate-900 dark:text-white">
            {config?.autoPaymentEnabled && selectedProvider?.apiConfigured
              ? `Opening ${selectedProvider.name} Checkout...`
              : 'Recording Your Payment Reference...'}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            Your request is being validated on the server. Do not close this screen.
          </p>
        </div>
      </motion.div>
    );
  }

  // ===== POST-SUBMISSION STATUS SCREENS (Pending / Verified / Rejected) =====
  if (receiptTx) {
    const isVerified = receiptTx.status === 'verified';
    const isRejected = receiptTx.status === 'rejected' || receiptTx.status === 'failed';

    return (
      <motion.div
        key={receiptTx.status}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: EASE_FINTECH }}
        className={`rounded-2xl p-6 sm:p-8 text-center space-y-5 border bg-white dark:bg-[#0B1613] ${
          isVerified
            ? 'border-[#25D366]/55 shadow-[0_18px_48px_-20px_rgba(37,211,102,0.45)]'
            : isRejected
              ? 'border-rose-500/45'
              : 'border-amber-400/45'
        }`}
      >
        <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
          {isVerified && (
            <motion.div
              initial={{ scale: 0.7, opacity: 0.9 }}
              animate={{ scale: 1.45, opacity: 0 }}
              transition={{ duration: 1.1, ease: 'easeOut' }}
              className="absolute inset-0 rounded-full border-2 border-[#25D366]"
            />
          )}
          <motion.div
            initial={{ scale: 0.6 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 280, damping: 18 }}
            className={`w-16 h-16 rounded-full flex items-center justify-center ${
              isVerified
                ? 'bg-gradient-to-br from-[#25D366] to-[#059669] text-[#05120E]'
                : isRejected
                  ? 'bg-rose-500/15 border border-rose-500/45 text-rose-500'
                  : 'bg-amber-400/15 border border-amber-400/45 text-amber-400'
            }`}
          >
            {isVerified ? (
              <CheckCircle2 className="w-8 h-8" />
            ) : isRejected ? (
              <XCircle className="w-8 h-8" />
            ) : (
              <Clock className="w-8 h-8" />
            )}
          </motion.div>
        </div>

        <div className="space-y-1.5">
          <p
            className={`text-xs font-semibold ${
              isVerified
                ? 'text-[#059669] dark:text-[#25D366]'
                : isRejected
                  ? 'text-rose-500'
                  : 'text-amber-600 dark:text-amber-300'
            }`}
          >
            {isVerified
              ? 'Server Verified · Subscription Activated'
              : isRejected
                ? 'Verification Declined'
                : 'Awaiting Admin Verification'}
          </p>
          <h4 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {isVerified
              ? 'Payment Approved!'
              : isRejected
                ? 'Payment Could Not Be Verified'
                : 'Payment Submitted for Review'}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
            {isVerified
              ? 'Your payment has been confirmed on the server and your plan benefits are now active.'
              : isRejected
                ? receiptTx.errorMessage ||
                  'Please double-check your sender details and transaction reference, then try again.'
                : 'Your transaction reference is safely recorded. Your subscription activates automatically as soon as Admin approves the payment.'}
          </p>
        </div>

        <div className="max-w-md mx-auto rounded-xl bg-slate-50 dark:bg-[#07100E] border border-slate-200 dark:border-slate-700/60 p-4 text-xs text-left space-y-2 tabular-nums">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Unique Reference</span>
            <button
              type="button"
              onClick={() => void handleCopy('txId', receiptTx.txId)}
              className="font-mono font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1 hover:text-[#25D366]"
            >
              <span>{receiptTx.txId}</span>
              {copiedField === 'txId' ? (
                <Check className="w-3 h-3 text-[#25D366]" />
              ) : (
                <Copy className="w-3 h-3 opacity-60" />
              )}
            </button>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Plan / Item</span>
            <span className="text-slate-900 dark:text-white font-semibold text-right">{productTitle}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Method</span>
            <span className="text-slate-900 dark:text-white font-semibold uppercase">
              {receiptTx.providerId.replace(/_/g, ' ')}
            </span>
          </div>
          {receiptTx.externalTrxId && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Trx / Deposit Ref</span>
              <span className="font-mono text-[#059669] dark:text-[#25D366] font-semibold">
                {receiptTx.externalTrxId}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2 border-t border-slate-200 dark:border-slate-700/60 pt-2">
            <span className="text-slate-500 dark:text-slate-400">Total Payable</span>
            <span className="font-mono font-bold text-[#059669] dark:text-[#25D366]">
              {formatCheckoutMoney(receiptTx.totalAmount, receiptTx.currency)}
            </span>
          </div>
        </div>

        {statusNote && (
          <p className="text-xs text-amber-600 dark:text-amber-300 font-medium">{statusNote}</p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {!isVerified && !isRejected && (
            <button
              type="button"
              disabled={checkingStatus}
              onClick={() => void handleRefreshTxStatus()}
              className="min-h-[44px] px-4 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-xs font-semibold text-amber-700 dark:text-amber-200 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
              <span>{checkingStatus ? 'Checking...' : 'Check Verification Status'}</span>
            </button>
          )}
          {isRejected && (
            <button
              type="button"
              onClick={handleRetryPayment}
              className="min-h-[44px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#05120E] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry Payment</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadReceiptText(receiptTx, productTitle)}
            className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-[#13221D] hover:bg-slate-200 dark:hover:bg-[#1A2D26] border border-slate-200 dark:border-slate-700/60 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#059669] dark:text-[#25D366]" />
            <span>Download Receipt</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl bg-slate-900 dark:bg-[#25D366] text-white dark:text-[#05120E] text-xs font-bold whitespace-nowrap"
            >
              Done
            </button>
          )}
        </div>
      </motion.div>
    );
  }

  const renderProviderCard = (p: CheckoutProviderPublicConfig, index: number) => {
    const isSelected = selectedProviderId === p.id;
    const isMfs = p.category === 'bangladesh';
    const isBank = p.category === 'bank';
    const channelCaption = config?.autoPaymentEnabled && p.apiConfigured
      ? p.mode === 'live'
        ? 'Instant Gateway Verification'
        : 'Sandbox Gateway'
      : isBank
        ? p.bankName || 'Direct Bank Transfer'
        : `${p.manualAccountType} · Admin Verify`;

    return (
      <motion.button
        key={p.id}
        type="button"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, delay: Math.min(index * 0.04, 0.24), ease: EASE_FINTECH }}
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.985 }}
        onClick={() => {
          setSelectedProviderId(p.id);
          setSubmitError('');
          notifyStage('details');
          if ((isMfs || isBank) && !(config?.autoPaymentEnabled && p.apiConfigured)) {
            setCurrency('BDT');
          } else if (!p.supportedCurrencies.includes(currency) && p.supportedCurrencies[0]) {
            setCurrency(p.supportedCurrencies[0] as CheckoutCurrency);
          }
        }}
        className={`relative rounded-2xl p-3.5 border text-left transition-colors duration-200 flex items-center justify-between gap-3 min-h-[64px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] ${
          isSelected
            ? 'bg-emerald-50/70 dark:bg-[#10221C] border-[#10B981] dark:border-[#25D366] shadow-[0_10px_28px_-14px_rgba(37,211,102,0.5)]'
            : 'bg-white dark:bg-[#0B1613] border-slate-200 dark:border-slate-700/60 hover:border-slate-400 dark:hover:border-slate-500'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <PaymentMethodLogo brand={p.id} className="h-9 w-14 rounded-lg shadow-xs shrink-0" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              {p.name}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {channelCaption}
              {p.feePercent > 0 ? ` · ${p.feePercent}% fee` : ' · 0% fee'}
            </p>
          </div>
        </div>
        <div
          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
            isSelected
              ? 'bg-[#10B981] dark:bg-[#25D366] border-[#10B981] dark:border-[#25D366] text-white dark:text-[#05120E]'
              : 'border-slate-300 dark:border-slate-600'
          }`}
          aria-hidden="true"
        >
          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
        </div>
      </motion.button>
    );
  };

  return (
    <div className="space-y-5 text-slate-900 dark:text-slate-100">
      {/* Header + Currency Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-700/60">
        <div>
          <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#059669] dark:text-[#25D366]" />
            <span>Select Payment Method</span>
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {totalActiveCount > 0
              ? `${totalActiveCount} enabled & verified payment option${totalActiveCount === 1 ? '' : 's'} available`
              : 'Showing only Admin-enabled and configured payment options'}
          </p>
        </div>

        {selectedProvider && selectedProvider.supportedCurrencies.length > 1 && (
          <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-[#0B1613] border border-slate-200 dark:border-slate-700/60 p-1 gap-0.5">
            {CURRENCIES.filter((c) => selectedProvider.supportedCurrencies.includes(c)).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setCurrency(cur)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors whitespace-nowrap ${
                  currency === cur
                    ? 'bg-[#10B981] dark:bg-[#25D366] text-white dark:text-[#05120E]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Auto Payment Off Notice */}
      {!config.autoPaymentEnabled && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 flex items-center gap-2.5 text-[11px] text-amber-800 dark:text-amber-200">
          <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
          <span>
            <strong>Manual Verification Mode:</strong> Automated online payment gateways are turned OFF by Admin. Submit your bKash, Nagad, Rocket, or Bank Transfer TrxID below for Admin approval.
          </span>
        </div>
      )}

      {/* Empty State when Admin has not configured/enabled any external methods */}
      {totalActiveCount === 0 ? (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-5 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">No External Payment Methods Available Right Now</p>
            <p className="opacity-90 leading-relaxed">
              Administrators have not enabled any bKash, Nagad, Rocket, Card, or Bank Transfer accounts yet.
              Only active, configured payment methods are shown here. Switch to the NEXUS BANK Wallet tab if you have balance or XP available.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Group 1: Mobile Financial Services */}
          {activeMfs.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#E2136E]" />
                  <span>Mobile Financial Services</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {activeMfs.length} available
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {activeMfs.map((p, idx) => renderProviderCard(p, idx))}
              </div>
            </div>
          )}

          {/* Group 2: Card Payments */}
          {activeCards.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Card Payments</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {activeCards.length} available
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeCards.map((p, idx) => renderProviderCard(p, idx))}
              </div>
            </div>
          )}

          {/* Group 3: Other Payment Methods */}
          {activeOthers.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Globe2 className="w-3.5 h-3.5 text-[#10B981] dark:text-[#25D366]" />
                  <span>Bank Transfer &amp; Other Providers</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {activeOthers.length} available
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeOthers.map((p, idx) => renderProviderCard(p, idx))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Smoothly Revealed Payment Instructions & Form for Selected Method */}
      <AnimatePresence mode="wait">
        {selectedProvider && selectedProvider.active && (
          <motion.div
            key={selectedProvider.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: EASE_FINTECH }}
            className="rounded-2xl bg-white dark:bg-[#0B1613] border border-slate-200 dark:border-emerald-500/25 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700/50">
              <div className="flex items-center gap-3 min-w-0">
                <PaymentMethodLogo brand={selectedProvider.id} className="h-8 w-12 rounded-md shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {selectedProvider.name}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedProvider.instructions}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono text-[#059669] dark:text-[#25D366] whitespace-nowrap">
                {config?.autoPaymentEnabled && selectedProvider.apiConfigured
                  ? `${selectedProvider.mode === 'live' ? 'Live' : 'Sandbox'} API`
                  : 'Admin Verification'}
              </span>
            </div>

            {/* Transparent Summary */}
            <div className="rounded-xl bg-slate-50 dark:bg-[#07100E] border border-slate-200/80 dark:border-slate-700/50 p-3.5 text-xs space-y-1.5 tabular-nums">
              <div className="flex justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span>Subtotal ({productTitle})</span>
                <span className="text-slate-900 dark:text-white font-semibold">
                  {formatCheckoutMoney(fallbackBreakdown.baseAmount, fallbackBreakdown.currency)}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span>
                  Processing Fee ({selectedProvider.feePercent}%
                  {selectedProvider.feeFixedBdt > 0 ? ` + ৳${selectedProvider.feeFixedBdt}` : ''})
                </span>
                <span className="text-slate-900 dark:text-white">
                  {quoting ? '...' : formatCheckoutMoney(fallbackBreakdown.feeAmount, fallbackBreakdown.currency)}
                </span>
              </div>
              <div className="flex justify-between gap-2 border-t border-slate-200 dark:border-slate-700/60 pt-2 text-sm font-bold">
                <span className="text-slate-900 dark:text-white">Total Payable</span>
                <span className="font-mono text-[#059669] dark:text-[#25D366]">
                  {quoting
                    ? 'Calculating...'
                    : formatCheckoutMoney(fallbackBreakdown.totalAmount, fallbackBreakdown.currency)}
                </span>
              </div>
            </div>

            {/* Admin-Controlled Compact Banking-Style Payment Instructions & Rules */}
            {selectedProvider.instructionsVisible !== false && (
              <div className="rounded-xl bg-[#07100E] border border-[#1E3B31] p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#25D366] font-bold">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {instructionLang === 'bn'
                        ? `${selectedProvider.name} পেমেন্ট নির্দেশনা ও নিয়মাবলি`
                        : `${selectedProvider.name} Payment Instructions & Rules`}
                    </span>
                  </div>

                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#0B1613] border border-[#1F352E] p-0.5 text-[10.5px] font-semibold">
                    <Languages className="w-3 h-3 text-[#25D366] ml-1.5 mr-0.5" />
                    <button
                      type="button"
                      onClick={() => setInstructionLang('en')}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        instructionLang === 'en'
                          ? 'bg-[#25D366] text-[#05120E] font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstructionLang('bn')}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        instructionLang === 'bn'
                          ? 'bg-[#25D366] text-[#05120E] font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      বাংলা
                    </button>
                  </div>
                </div>

                <p className="text-[11.5px] text-slate-200 leading-relaxed">
                  {instructionLang === 'bn'
                    ? selectedProvider.instructionsBn || selectedProvider.instructions
                    : selectedProvider.instructions}
                </p>

                {(selectedProvider.instructionRules || []).filter((r) => r.enabled).length > 0 && (
                  <ul className="space-y-1.5 pt-1 border-t border-[#162C25]">
                    {(selectedProvider.instructionRules || [])
                      .filter((r) => r.enabled)
                      .map((rule, idx) => (
                        <li key={rule.id || idx} className="flex items-start gap-2 text-[11px] leading-snug">
                          <span className="w-4 h-4 rounded bg-[#10B981]/20 border border-[#10B981]/40 text-[#25D366] font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <span className="font-semibold text-white">
                              {instructionLang === 'bn' ? rule.titleBn : rule.titleEn}:
                            </span>{' '}
                            <span className="text-slate-300">
                              {instructionLang === 'bn' ? rule.bodyBn : rule.bodyEn}
                            </span>
                          </div>
                        </li>
                      ))}
                  </ul>
                )}

                {selectedProvider.instructionsMandatory && (
                  <label className="flex items-start gap-2 pt-2 border-t border-[#162C25] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={instructionsAck}
                      onChange={(e) => setInstructionsAck(e.target.checked)}
                      className="mt-0.5 accent-[#25D366]"
                    />
                    <span className="text-[11px] text-emerald-200 leading-snug">
                      {instructionLang === 'bn'
                        ? 'আমি উপরের সব পেমেন্ট নিয়মাবলি পড়েছি এবং অনুসরণ করেছি।'
                        : 'I have read and followed all payment instructions & rules above.'}
                    </span>
                  </label>
                )}
              </div>
            )}

            {/* Mode A: Verified Online Gateway Redirect */}
            {config?.autoPaymentEnabled && selectedProvider.apiConfigured ? (
              <div className="space-y-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  You will be redirected to {selectedProvider.name}&apos;s secure hosted checkout. Activation completes only after server-side confirmation from the provider.
                </p>
                {submitError && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-600 dark:text-rose-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}
                <motion.button
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  disabled={busy || previewMode}
                  onClick={handleRequestHostedConfirmation}
                  className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#10B981] to-[#25D366] hover:brightness-105 disabled:opacity-50 text-[#05120E] text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-all"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {previewMode
                      ? 'Preview Mode (Live Gateway Redirect Ready)'
                      : `Continue to ${selectedProvider.name} · ${formatCheckoutMoney(fallbackBreakdown.totalAmount, fallbackBreakdown.currency)}`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </motion.button>
              </div>
            ) : selectedProvider.manualEnabled && selectedProvider.manualAccountNumber ? (
              /* Mode B: Manual MFS or Bank Transfer Verification Form */
              <form onSubmit={handleRequestManualConfirmation} className="space-y-3.5">
                {selectedProvider.category === 'bank' ? (
                  <div className="rounded-xl bg-slate-50 dark:bg-[#07100E] border border-slate-200 dark:border-slate-700/60 p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-700/50">
                      <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-[#D4AF37]" />
                        {selectedProvider.bankName || 'Official Bank Account'}
                      </span>
                      {selectedProvider.bankBranch && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {selectedProvider.bankBranch}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 tabular-nums">
                      <div>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Account Holder</p>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {selectedProvider.manualAccountTitle}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Account Number</p>
                          <p className="font-mono font-bold text-[#059669] dark:text-[#25D366]">
                            {selectedProvider.manualAccountNumber}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopy('acc', selectedProvider.manualAccountNumber)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-200/80 dark:bg-[#13221D] text-[11px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1"
                        >
                          {copiedField === 'acc' ? <Check className="w-3 h-3 text-[#25D366]" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedField === 'acc' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      {selectedProvider.routingNumber && (
                        <div>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Routing / SWIFT</p>
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">
                            {selectedProvider.routingNumber}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-50 dark:bg-[#07100E] border border-slate-200 dark:border-slate-700/60 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Transfer exact{' '}
                        <strong className="text-slate-900 dark:text-white">
                          {formatCheckoutMoney(fallbackBreakdown.totalAmount, 'BDT')}
                        </strong>{' '}
                        to {selectedProvider.name} ({selectedProvider.manualAccountType}):
                      </p>
                      <p className="text-base font-mono font-bold text-[#059669] dark:text-[#25D366] mt-0.5">
                        {selectedProvider.manualAccountNumber}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {selectedProvider.manualAccountTitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy('mfs', selectedProvider.manualAccountNumber)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-slate-200/80 dark:bg-[#13221D] hover:bg-slate-300/70 dark:hover:bg-[#1A2D26] text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
                    >
                      {copiedField === 'mfs' ? (
                        <Check className="w-3.5 h-3.5 text-[#25D366]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedField === 'mfs' ? 'Copied' : 'Copy Number'}</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {selectedProvider.category === 'bank'
                        ? 'Your Bank Account / Sender Name *'
                        : `Your ${selectedProvider.name} Number (BD) *`}
                    </span>
                    <input
                      type="text"
                      required
                      value={senderNumber}
                      onChange={(e) => setSenderNumber(e.target.value)}
                      placeholder={
                        selectedProvider.category === 'bank' ? 'Account # or holder name' : '017XXXXXXXX'
                      }
                      className="w-full h-11 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-[#25D366]"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {selectedProvider.category === 'bank'
                        ? 'Deposit Slip / Bank Reference *'
                        : 'Transaction ID (TrxID) *'}
                    </span>
                    <input
                      type="text"
                      required
                      value={trxIdInput}
                      onChange={(e) => setTrxIdInput(e.target.value.toUpperCase())}
                      placeholder={selectedProvider.category === 'bank' ? 'e.g. DEP20261220' : 'e.g. BK98A7C2D1'}
                      className="w-full h-11 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono uppercase focus:outline-none focus:border-[#25D366]"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Reference Note (optional)
                  </span>
                  <input
                    type="text"
                    maxLength={200}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Optional note for Administrator verification"
                    className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#07100E] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#25D366]"
                  />
                </label>

                {submitError && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-600 dark:text-rose-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}

                <motion.button
                  whileTap={{ scale: 0.985 }}
                  type="submit"
                  disabled={busy || previewMode}
                  className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#10B981] to-[#25D366] hover:brightness-105 disabled:opacity-50 text-[#05120E] text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-all"
                >
                  <Landmark className="w-4 h-4" />
                  <span>
                    {previewMode
                      ? 'Preview Mode (Manual Verification Ready)'
                      : `Submit ${selectedProvider.name} for Verification`}
                  </span>
                </motion.button>
                <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                  Subscription activates strictly after Administrator verifies this payment reference.
                </p>
              </form>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Final Bilingual Payment Confirmation Modal */}
      <AnimatePresence>
        {confirmModalMode && selectedProvider && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="nexus-payment-confirm-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: EASE_FINTECH }}
              className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl bg-[#0B1613] border border-[#25D366]/45 shadow-2xl p-5 sm:p-6 space-y-4 text-[#E9EDEF]"
            >
              <div className="flex items-center gap-3 pb-3 border-b border-[#1E352D]">
                <PaymentMethodLogo brand={selectedProvider.id} className="h-9 w-14 rounded-md shrink-0" />
                <div className="min-w-0">
                  <p id="nexus-payment-confirm-title" className="text-sm font-bold text-white">
                    Confirm {selectedProvider.name} Payment
                  </p>
                  <p className="text-[11px] text-[#8696A0] truncate">{productTitle}</p>
                </div>
              </div>

              <div className="rounded-xl bg-[#07100E] border border-[#1E352D] p-3.5 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-[#8696A0]">Total Payable</span>
                  <span className="font-mono font-bold text-[#25D366]">
                    {formatCheckoutMoney(fallbackBreakdown.totalAmount, fallbackBreakdown.currency)}
                  </span>
                </div>
                {confirmModalMode === 'manual' && (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#8696A0]">
                        {selectedProvider.category === 'bank' ? 'Sender Account' : 'Sender Number'}
                      </span>
                      <span className="font-mono text-white">{senderNumber.trim()}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#8696A0]">
                        {selectedProvider.category === 'bank' ? 'Reference / Slip' : 'Transaction ID'}
                      </span>
                      <span className="font-mono font-bold text-amber-300">
                        {trxIdInput.trim().toUpperCase()}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-xl bg-[#10221C] border border-[#25D366]/35 p-3.5 text-center space-y-1.5">
                <p className="text-xs font-bold text-white leading-relaxed">
                  Are you sure all the payment information you provided is correct?
                </p>
                <p className="text-xs font-semibold text-[#25D366] leading-relaxed">
                  তুমি কি নিশ্চিত যে তোমার দেওয়া সব পেমেন্ট তথ্য সঠিক?
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmModalMode(null)}
                  className="min-h-[44px] rounded-xl bg-[#13221D] hover:bg-[#1B2F28] border border-[#264137] text-xs font-bold uppercase tracking-wider text-slate-200 transition-colors"
                >
                  BACK
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (confirmModalMode === 'hosted') {
                      void handleStartHostedPayment();
                    } else {
                      void handleSubmitManual();
                    }
                  }}
                  className="min-h-[44px] rounded-xl bg-gradient-to-r from-[#10B981] to-[#25D366] hover:brightness-105 disabled:opacity-50 text-[#05120E] text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shadow-lg transition-all"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>SUBMIT</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
