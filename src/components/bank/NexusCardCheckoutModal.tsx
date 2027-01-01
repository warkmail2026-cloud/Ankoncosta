import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  CreditCard,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  NexusBankAccount,
  NexusBankCard,
  NexusBankCatalogCard,
  NexusBankConfig,
  NexusBankNotification,
  NexusBankPaymentMethod,
  NexusBankPurchase,
  NexusBankTransaction,
  NexusCardDurationType,
} from '../../types';
import {
  calculateClientDurationPricing,
  createBankIdempotencyKey,
  formatBankCurrency,
  purchaseCatalogBankCard,
  renewBankCard,
  resolveClientDurationDays,
} from '../../services/nexusBankService';
import { NexusBankCardVisual } from './NexusBankCardVisual';
import { NexusPremiumCheckoutPanel } from '../checkout/NexusPremiumCheckoutPanel';
import { PaymentMethodLogo } from '../checkout/PaymentMethodLogos';

export interface NexusCardCheckoutSuccessPayload {
  mode: 'purchase' | 'renewal';
  account: NexusBankAccount;
  catalogCard?: NexusBankCatalogCard;
  purchase: NexusBankPurchase;
  card: NexusBankCard | null;
  transaction: NexusBankTransaction;
  notification: NexusBankNotification;
}

interface NexusCardCheckoutModalProps {
  isOpen: boolean;
  mode: 'purchase' | 'renewal';
  catalogCard: NexusBankCatalogCard;
  renewCard?: NexusBankCard | null;
  config: NexusBankConfig;
  account: NexusBankAccount;
  onClose: () => void;
  onSuccess: (payload: NexusCardCheckoutSuccessPayload) => void;
}

const DURATION_OPTIONS: Array<{ id: NexusCardDurationType; label: string; sub: string }> = [
  { id: '1_month', label: '1 Month', sub: '30 days' },
  { id: '3_months', label: '3 Months', sub: '90 days' },
  { id: '6_months', label: '6 Months', sub: '180 days' },
  { id: '12_months', label: '12 Months', sub: '365 days' },
  { id: 'custom', label: 'Custom', sub: 'Choose days' },
];

async function compressProofImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload an image file (PNG, JPG, or WebP).');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Screenshot file is too large (max 6 MB).');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image format.'));
    el.src = dataUrl;
  });
  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable to process image.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const encoded = canvas.toDataURL('image/jpeg', 0.78);
  if (encoded.length > 420_000) {
    return canvas.toDataURL('image/jpeg', 0.58);
  }
  return encoded;
}

export const NexusCardCheckoutModal: React.FC<NexusCardCheckoutModalProps> = ({
  isOpen,
  mode,
  catalogCard,
  renewCard = null,
  config,
  account,
  onClose,
  onSuccess,
}) => {
  const defaultType =
    (mode === 'renewal' ? renewCard?.durationType : undefined) ||
    catalogCard.defaultDurationType ||
    config.defaultCardDurationType ||
    '3_months';
  const defaultDays =
    (mode === 'renewal' ? renewCard?.durationDays : undefined) ||
    catalogCard.defaultDurationDays ||
    config.defaultCardDurationDays ||
    90;

  const [durationType, setDurationType] = useState<NexusCardDurationType>(defaultType);
  const [customDaysInput, setCustomDaysInput] = useState<string>(String(defaultDays));
  const [checkoutTab, setCheckoutTab] = useState<'wallet' | 'premium_checkout'>('wallet');
  const [paymentMethod, setPaymentMethod] = useState<NexusBankPaymentMethod>('virtual_balance');

  // Manual MFS (bKash / Nagad) fields
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [channelType, setChannelType] = useState<'Personal' | 'Agent' | 'Merchant'>('Personal');
  const [paymentProofUrl, setPaymentProofUrl] = useState('');
  const [note, setNote] = useState('');
  const [copiedNum, setCopiedNum] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const resolvedDurationDays = useMemo(
    () => resolveClientDurationDays(durationType, Number(customDaysInput) || defaultDays),
    [durationType, customDaysInput, defaultDays]
  );

  const pricing = useMemo(
    () =>
      calculateClientDurationPricing(
        config,
        catalogCard,
        resolvedDurationDays,
        mode === 'renewal'
      ),
    [config, catalogCard, resolvedDurationDays, mode]
  );

  const bkashAvailable = Boolean(config.bkash?.enabled && config.bkash?.accountNumber);
  const nagadAvailable = Boolean(config.nagad?.enabled && config.nagad?.accountNumber);
  const xpAllowed = Boolean(config.xpPaymentEnabled && config.xpSpendingEnabled && pricing.xp > 0);
  const nxcAllowed = Boolean(config.virtualBalancePaymentEnabled);
  const cardGatewayConfigured = Boolean(
    config.cardGatewayEnabled && config.gatewayStatus?.cardConfigured
  );

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setSenderNumber('');
    setTransactionId('');
    setPaymentProofUrl('');
    setNote('');
    const initType =
      (mode === 'renewal' ? renewCard?.durationType : undefined) ||
      catalogCard.defaultDurationType ||
      config.defaultCardDurationType ||
      '3_months';
    const initDays =
      (mode === 'renewal' ? renewCard?.durationDays : undefined) ||
      catalogCard.defaultDurationDays ||
      config.defaultCardDurationDays ||
      90;
    setDurationType(initType);
    setCustomDaysInput(String(initDays));

    if (config.virtualBalancePaymentEnabled) {
      setPaymentMethod('virtual_balance');
    } else if (config.xpPaymentEnabled && config.xpSpendingEnabled && catalogCard.xpPrice > 0) {
      setPaymentMethod('xp');
    } else if (config.bkash?.enabled && config.bkash?.accountNumber) {
      setPaymentMethod('bkash');
      setChannelType(config.bkash.accountType || 'Personal');
    } else if (config.nagad?.enabled && config.nagad?.accountNumber) {
      setPaymentMethod('nagad');
      setChannelType(config.nagad.accountType || 'Personal');
    }
  }, [isOpen, mode, renewCard, catalogCard, config]);

  useEffect(() => {
    if (paymentMethod === 'bkash' && config.bkash?.accountType) {
      setChannelType(config.bkash.accountType);
    } else if (paymentMethod === 'nagad' && config.nagad?.accountType) {
      setChannelType(config.nagad.accountType);
    }
  }, [paymentMethod, config.bkash?.accountType, config.nagad?.accountType]);

  if (!isOpen) return null;

  const currencySymbol = config.currencySymbol || 'NXC';
  const isManualMfs = paymentMethod === 'bkash' || paymentMethod === 'nagad';
  const activeChannel = paymentMethod === 'bkash' ? config.bkash : config.nagad;
  const requiresManualReview =
    isManualMfs || (config.manualApprovalEnabled && !config.autoApprovalEnabled);

  const insufficientBalance =
    paymentMethod === 'virtual_balance' && account.balance < pricing.credits;
  const insufficientXp = paymentMethod === 'xp' && account.xpAvailable < pricing.xp;
  const cardGatewayBlocked = paymentMethod === 'debit_credit_card' && !cardGatewayConfigured;

  const projectedExpiryMs =
    (mode === 'renewal' && renewCard?.expiresAtMs
      ? Math.max(Date.now(), renewCard.expiresAtMs)
      : Date.now()) +
    resolvedDurationDays * 86_400_000;
  const projectedExpiryDateStr = new Date(projectedExpiryMs).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const handleCopyAccount = async (num: string) => {
    if (!num) return;
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNum(true);
      window.setTimeout(() => setCopiedNum(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleProofFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingProof(true);
    setErrorMsg('');
    try {
      const compressed = await compressProofImage(file);
      setPaymentProofUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to attach proof image.');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || cardGatewayBlocked) return;
    setErrorMsg('');

    if (isManualMfs) {
      const digits = senderNumber.replace(/[^0-9]/g, '');
      const local = digits.startsWith('880')
        ? digits.slice(3)
        : digits.length === 10 && digits.startsWith('1')
          ? `0${digits}`
          : digits;
      if (!/^01[3-9]\d{8}$/.test(local)) {
        setErrorMsg('Enter a valid 11-digit Bangladesh mobile number (e.g., 017XXXXXXXX).');
        return;
      }
      const cleanTrx = transactionId.trim().replace(/\s+/g, '').toUpperCase();
      if (!/^[A-Z0-9_-]{4,48}$/.test(cleanTrx)) {
        setErrorMsg('Enter a valid Transaction ID (4–48 alphanumeric characters).');
        return;
      }
    }

    setSubmitting(true);
    try {
      const idempotencyKey = createBankIdempotencyKey(mode === 'renewal' ? 'renewcard' : 'buycard');
      if (mode === 'renewal' && renewCard) {
        const res = await renewBankCard({
          cardId: renewCard.cardId,
          paymentMethod,
          durationType,
          durationDays: resolvedDurationDays,
          ...(isManualMfs
            ? {
                senderNumber: senderNumber.trim(),
                transactionId: transactionId.trim().toUpperCase(),
                channelType,
                paymentProofUrl: paymentProofUrl || undefined,
              }
            : {}),
          note: note.trim() || undefined,
          idempotencyKey,
        });
        onSuccess({
          mode: 'renewal',
          account: res.account,
          purchase: res.purchase,
          card: res.card,
          transaction: res.transaction,
          notification: res.notification,
        });
      } else {
        const res = await purchaseCatalogBankCard({
          catalogId: catalogCard.catalogId,
          paymentMethod,
          durationType,
          durationDays: resolvedDurationDays,
          ...(isManualMfs
            ? {
                senderNumber: senderNumber.trim(),
                transactionId: transactionId.trim().toUpperCase(),
                channelType,
                paymentProofUrl: paymentProofUrl || undefined,
              }
            : {}),
          note: note.trim() || undefined,
          idempotencyKey,
        });
        onSuccess({
          mode: 'purchase',
          account: res.account,
          catalogCard: res.catalogCard,
          purchase: res.purchase,
          card: res.card,
          transaction: res.transaction,
          notification: res.notification,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process card checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => !submitting && onClose()}
      className="fixed inset-0 z-[1220] bg-black/80 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full h-full sm:h-auto sm:max-h-[92dvh] sm:max-w-2xl bg-[#0B121D] border border-slate-700/80 sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <header className="px-5 py-4 bg-gradient-to-r from-[#0F1829] via-[#111B21] to-[#0D1E1A] border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 shrink-0">
              {mode === 'renewal' ? <RefreshCw className="w-5 h-5" /> : <CreditCard className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-white truncate">
                {mode === 'renewal'
                  ? `Renew Card · ${catalogCard.title}`
                  : `Checkout · ${catalogCard.title}`}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {mode === 'renewal'
                  ? '15% Loyalty Renewal Discount Applied • Extends validity seamlessly'
                  : `${catalogCard.category.toUpperCase()} Edition • Choose validity & payment method`}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close card checkout"
            className="w-9 h-9 rounded-full bg-slate-900 border border-slate-700 text-slate-400 hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-5">
          {/* Card Live Preview + Validity Summary */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center bg-[#0D1522] border border-slate-800 rounded-2xl p-4">
            <div className="md:col-span-6">
              <NexusBankCardVisual
                card={
                  renewCard || {
                    category: catalogCard.category,
                    ownerName: account.displayName,
                    cardNumberFormatted: '4928 •••• •••• 8888',
                    cardIdCode: catalogCard.badgeText || `${catalogCard.category.toUpperCase()} NEW`,
                    memberSince: String(account.memberSinceYear),
                    title: catalogCard.title,
                    nicknameLabel: catalogCard.title,
                    expiresAtMs: projectedExpiryMs,
                  }
                }
                ownerAvatar={account.avatarUrl}
                ownerVerified={account.verified}
                xpBalance={account.xpAvailable}
                level={account.level}
                availableBalance={account.balance}
                currencyCode={config.currencyCode}
                compact
                allowFlip={false}
              />
            </div>

            <div className="md:col-span-6 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold uppercase">
                  {catalogCard.category} Card
                </span>
                {pricing.effectiveDiscount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                    -{pricing.effectiveDiscount}% OFF
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-1.5 tabular-nums">
                <div className="flex justify-between text-slate-400">
                  <span>Selected Validity</span>
                  <strong className="text-white">{resolvedDurationDays} days</strong>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Valid Until</span>
                  <strong className="text-emerald-300">{projectedExpiryDateStr}</strong>
                </div>
                <div className="flex justify-between text-slate-400 pt-1 border-t border-slate-800">
                  <span>Approval Mode</span>
                  <span className="text-slate-200 font-semibold">
                    {requiresManualReview ? 'Admin Verification' : 'Instant Activation'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 1. Card Validity / Duration Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-emerald-400" />
                1. Card Duration
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {resolvedDurationDays} Days Total
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {DURATION_OPTIONS.map((opt) => {
                const active = durationType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDurationType(opt.id)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                        : 'bg-[#0D1522] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[10px] text-slate-400">{opt.sub}</div>
                  </button>
                );
              })}
            </div>

            {durationType === 'custom' && (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#0D1522] border border-slate-800">
                <label className="text-xs text-slate-300 flex-1">
                  Custom Validity Days (1 – 1825)
                  <input
                    type="number"
                    min={1}
                    max={1825}
                    value={customDaysInput}
                    onChange={(e) => setCustomDaysInput(e.target.value)}
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono tabular-nums"
                  />
                </label>
              </div>
            )}
          </div>

          {/* 2. Payment Method Selector */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                2. Payment Method
              </span>
              <div className="inline-flex rounded-xl bg-[#0D1522] border border-slate-800 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setCheckoutTab('wallet')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    checkoutTab === 'wallet'
                      ? 'bg-[#25D366] text-[#0B141A] font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Wallet &amp; Desk
                </button>
                <button
                  type="button"
                  onClick={() => setCheckoutTab('premium_checkout')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    checkoutTab === 'premium_checkout'
                      ? 'bg-[#25D366] text-[#0B141A] font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Intl &amp; BD Gateways
                </button>
              </div>
            </div>

            {checkoutTab === 'premium_checkout' ? (
              <NexusPremiumCheckoutPanel
                purpose={mode === 'renewal' ? 'bank_card_renewal' : 'bank_card'}
                productTitle={`${catalogCard.title} (${resolvedDurationDays}d)`}
                amountBdt={pricing.bdt}
                catalogId={catalogCard.catalogId}
                cardId={renewCard?.cardId}
                durationType={durationType}
                durationDays={resolvedDurationDays}
                userName={account.displayName}
                onClose={onClose}
              />
            ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {nxcAllowed && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('virtual_balance')}
                  className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                    paymentMethod === 'virtual_balance'
                      ? 'bg-emerald-500/15 border-emerald-400'
                      : 'bg-[#0D1522] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <PaymentMethodLogo brand="nexus_nxc" className="h-5 w-8 rounded shrink-0" />
                      NEXUS Balance
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      Avail: {formatBankCurrency(account.balance, currencySymbol)}
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-emerald-300 tabular-nums shrink-0">
                    {formatBankCurrency(pricing.credits, currencySymbol)}
                  </div>
                </button>
              )}

              {xpAllowed && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('xp')}
                  className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                    paymentMethod === 'xp'
                      ? 'bg-amber-500/15 border-amber-400'
                      : 'bg-[#0D1522] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <PaymentMethodLogo brand="nexus_xp" className="h-5 w-8 rounded shrink-0" />
                      XP Wallet
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      Avail: {account.xpAvailable.toLocaleString()} XP
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                    {pricing.xp.toLocaleString()} XP
                  </div>
                </button>
              )}

              {bkashAvailable && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bkash')}
                  className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                    paymentMethod === 'bkash'
                      ? 'bg-[#E2136E]/15 border-[#E2136E]'
                      : 'bg-[#0D1522] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <Smartphone className="w-3.5 h-3.5 text-[#FF6AA8]" />
                      bKash (Manual TrxID)
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {config.bkash.accountType} · Admin Verify
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-[#FF6AA8] tabular-nums shrink-0">
                    ৳{pricing.bdt.toLocaleString()}
                  </div>
                </button>
              )}

              {nagadAvailable && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('nagad')}
                  className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                    paymentMethod === 'nagad'
                      ? 'bg-[#F7941D]/15 border-[#F7941D]'
                      : 'bg-[#0D1522] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                      Nagad (Manual TrxID)
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {config.nagad.accountType} · Admin Verify
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                    ৳{pricing.bdt.toLocaleString()}
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => setPaymentMethod('debit_credit_card')}
                className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                  paymentMethod === 'debit_credit_card'
                    ? 'bg-sky-500/15 border-sky-400'
                    : 'bg-[#0D1522] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                    <CreditCard className="w-3.5 h-3.5 text-sky-400" />
                    Debit / Credit Card
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {cardGatewayConfigured ? 'Hosted Payment Gateway' : 'Currently Unavailable'}
                  </div>
                </div>
                  <div className="text-right font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0">
                  ৳{pricing.bdt.toLocaleString()}
                </div>
              </button>
            </div>
            )}
          </div>

          {/* Payment Details Panel */}
          {checkoutTab === 'wallet' && isManualMfs && activeChannel && (
            <div className="rounded-2xl bg-[#0D1522] border border-slate-800 p-4 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-700 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] text-slate-400">
                    Send exactly <strong className="text-white">৳{pricing.bdt.toLocaleString()} BDT</strong> via{' '}
                    {paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} ({activeChannel.accountType}):
                  </p>
                  <p className="text-base font-mono font-bold text-emerald-300 mt-0.5">
                    {activeChannel.accountNumber}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{activeChannel.accountTitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyAccount(activeChannel.accountNumber)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold flex items-center gap-1.5"
                >
                  {copiedNum ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedNum ? 'Copied' : 'Copy'}
                </button>
              </div>

              {activeChannel.instructions && (
                <p className="text-[11px] text-slate-300 leading-relaxed">{activeChannel.instructions}</p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-300">Sender Mobile (BD) *</span>
                  <input
                    type="text"
                    required
                    value={senderNumber}
                    onChange={(e) => setSenderNumber(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-300">Transaction ID (TrxID) *</span>
                  <input
                    type="text"
                    required
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                    placeholder="e.g. 9K7A2B1C3D"
                    className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-mono uppercase"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-300">Channel Type</span>
                  <select
                    value={channelType}
                    onChange={(e) =>
                      setChannelType(e.target.value as 'Personal' | 'Agent' | 'Merchant')
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  >
                    <option value="Personal">Personal</option>
                    <option value="Agent">Agent</option>
                    <option value="Merchant">Merchant</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-300 block">
                    Payment Screenshot (optional)
                  </span>
                  <label className="h-10 px-3 rounded-xl bg-slate-900 border border-dashed border-slate-700 hover:border-emerald-500/50 text-slate-300 flex items-center justify-center gap-2 cursor-pointer">
                    {uploadingProof ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    <span>{paymentProofUrl ? 'Screenshot Attached (Replace)' : 'Upload Receipt Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleProofFileChange(e)}
                      className="hidden"
                    />
                  </label>
                  {paymentProofUrl && (
                    <div className="flex items-center justify-between text-[11px] text-emerald-300">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Ready for Admin review
                      </span>
                      <button
                        type="button"
                        onClick={() => setPaymentProofUrl('')}
                        className="text-rose-300 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-300">Note for Admin (optional)</span>
                  <input
                    type="text"
                    maxLength={200}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Reference note..."
                    className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                </label>
              </div>
            </div>
          )}

          {paymentMethod === 'debit_credit_card' && (
            <div className="rounded-2xl bg-slate-900/80 border border-slate-700 p-4 flex items-start gap-3 text-xs">
              <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-white">
                  {cardGatewayConfigured
                    ? 'External Hosted Gateway Required'
                    : 'External Card Gateway Unavailable'}
                </p>
                <p className="text-slate-300 leading-relaxed">
                  {cardGatewayConfigured
                    ? 'For PCI security, NEXUS BANK never collects raw card numbers inside the app. Choose NEXUS Balance, XP Wallet, bKash, or Nagad below to complete checkout.'
                    : 'Official Stripe / SSLCommerz card gateway credentials are not configured on this server. Please select NEXUS Balance, XP Wallet, bKash, or Nagad to complete your purchase.'}
                </p>
              </div>
            </div>
          )}

          {(insufficientBalance || insufficientXp) && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-xs text-amber-200 flex items-center gap-2">
              <Coins className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {insufficientBalance
                  ? `Insufficient ${currencySymbol} balance. You can convert XP in XP Wallet or pay via bKash / Nagad.`
                  : 'Insufficient XP available. Switch to NEXUS Balance, bKash, or Nagad.'}
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {checkoutTab === 'wallet' && (
        <footer className="px-5 py-3.5 bg-[#0D1522] border-t border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-400 tabular-nums">
            Total:{' '}
            <strong className="text-white text-sm">
              {paymentMethod === 'xp'
                ? `${pricing.xp.toLocaleString()} XP`
                : isManualMfs || paymentMethod === 'debit_credit_card'
                  ? `৳${pricing.bdt.toLocaleString()} BDT`
                  : formatBankCurrency(pricing.credits, currencySymbol)}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300 hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                uploadingProof ||
                insufficientBalance ||
                insufficientXp ||
                cardGatewayBlocked
              }
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              {submitting
                ? 'Processing...'
                : isManualMfs
                  ? 'Submit TrxID for Verification'
                  : mode === 'renewal'
                    ? 'Confirm Renewal'
                    : 'Confirm & Pay'}
            </button>
          </div>
        </footer>
        )}
      </form>
    </div>
  );
};
