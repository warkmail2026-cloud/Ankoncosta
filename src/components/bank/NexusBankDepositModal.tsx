import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  History,
  Loader2,
  Plus,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  type BankDepositRequestItem,
  fetchMyBankDeposits,
  formatBankDateTime,
  submitBankDepositRequest,
} from '../../services/nexusBankService';
import type { NexusBankConfig } from '../../types';

interface NexusBankDepositModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentBalance: number;
  currencyCode?: string;
  currencySymbol?: string;
  config?: NexusBankConfig;
  onDepositSubmitted?: () => void;
  onNotice?: (msg: string, type?: 'ok' | 'err') => void;
}

export type DepositMethodId =
  | 'bkash_personal'
  | 'bkash_agent'
  | 'bkash_merchant'
  | 'nagad_personal'
  | 'nagad_agent'
  | 'nagad_merchant'
  | 'rocket'
  | 'upay'
  | 'bank_transfer'
  | 'debit_credit_card';

interface MethodDef {
  id: DepositMethodId;
  label: string;
  sublabel: string;
  category: 'mfs' | 'bank' | 'card';
  brandColor: string;
  accountNumber: string;
  instructions: string;
}

const DEPOSIT_METHODS: MethodDef[] = [
  {
    id: 'bkash_personal',
    label: 'bKash Personal',
    sublabel: 'Send Money',
    category: 'mfs',
    brandColor: '#E2136E',
    accountNumber: '01712-345678',
    instructions:
      'Go to your bKash app or dial *247# -> Select "Send Money" -> Enter our number -> Enter exact amount -> Use reference "NEXUS" -> Complete with your PIN.',
  },
  {
    id: 'bkash_merchant',
    label: 'bKash Merchant',
    sublabel: 'Make Payment',
    category: 'mfs',
    brandColor: '#E2136E',
    accountNumber: '01712-345679',
    instructions:
      'Go to bKash app -> Select "Make Payment" -> Enter merchant number -> Enter amount -> Use reference "CARD" -> Complete with your PIN.',
  },
  {
    id: 'nagad_personal',
    label: 'Nagad Personal',
    sublabel: 'Send Money',
    category: 'mfs',
    brandColor: '#F7941D',
    accountNumber: '01812-345678',
    instructions:
      'Go to your Nagad app or dial *167# -> Select "Send Money" -> Enter our Nagad number -> Enter exact amount -> Complete with PIN.',
  },
  {
    id: 'nagad_merchant',
    label: 'Nagad Merchant',
    sublabel: 'Merchant Pay',
    category: 'mfs',
    brandColor: '#F7941D',
    accountNumber: '01812-345679',
    instructions:
      'Go to Nagad app -> Select "Merchant Pay" -> Enter merchant number -> Enter amount -> Complete transaction.',
  },
  {
    id: 'rocket',
    label: 'DBBL Rocket',
    sublabel: 'Send Money / Bill',
    category: 'mfs',
    brandColor: '#8C3494',
    accountNumber: '01912-345678-0',
    instructions:
      'Dial *322# or open Rocket app -> Select "Send Money" -> Enter recipient 12-digit number -> Enter amount -> Confirm with PIN.',
  },
  {
    id: 'upay',
    label: 'UCB Upay',
    sublabel: 'Send Money',
    category: 'mfs',
    brandColor: '#0055A5',
    accountNumber: '01612-345678',
    instructions:
      'Open Upay app -> Select "Send Money" -> Enter Upay number -> Enter amount -> Confirm with PIN.',
  },
  {
    id: 'bank_transfer',
    label: 'Bank Wire / BEFTN',
    sublabel: 'NPSB / BEFTN / RTGS',
    category: 'bank',
    brandColor: '#059669',
    accountNumber: 'NEXUS TECH INT · A/C 205.110.12345 · DBBL Principal Branch (Routing: 090271234)',
    instructions:
      'Transfer funds via Internet Banking (NPSB instant or BEFTN). In the remarks/reference field, write your NEXUS Account ID.',
  },
  {
    id: 'debit_credit_card',
    label: 'Debit / Credit Card',
    sublabel: 'Visa / Mastercard / Amex',
    category: 'card',
    brandColor: '#2563EB',
    accountNumber: 'NEXUS Secure Gateway',
    instructions:
      'For automated card payments, enter the amount and submit your reference. Our verified gateway will generate a one-time payment token.',
  },
];

const PRESET_AMOUNTS = [100, 300, 500, 1000, 2000, 5000];

export const NexusBankDepositModal: React.FC<NexusBankDepositModalProps> = ({
  isOpen,
  onClose,
  currentBalance,
  currencyCode = 'NXC',
  currencySymbol = 'NXC',
  config,
  onDepositSubmitted,
  onNotice,
}) => {
  const [modalTab, setModalTab] = useState<'new' | 'history'>('new');
  const [selectedMethod, setSelectedMethod] = useState<DepositMethodId>('bkash_personal');
  const [amount, setAmount] = useState<string>('500');
  const [senderAccount, setSenderAccount] = useState('');
  const [trxId, setTrxId] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedDeposit, setSubmittedDeposit] = useState<BankDepositRequestItem | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [historyList, setHistoryList] = useState<BankDepositRequestItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (!isOpen || modalTab !== 'history') return;
    let active = true;
    setLoadingHistory(true);
    void fetchMyBankDeposits()
      .then((rows) => {
        if (active) setHistoryList(rows);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, modalTab]);

  if (!isOpen) return null;

  const currentMethod =
    DEPOSIT_METHODS.find((m) => m.id === selectedMethod) || DEPOSIT_METHODS[0];

  // Override account info if custom config is set
  const dynamicAccountNumber =
    selectedMethod.startsWith('bkash') && config?.bkash?.accountNumber
      ? `${config.bkash.accountNumber} (${config.bkash.accountType || 'Official'})`
      : selectedMethod.startsWith('nagad') && config?.nagad?.accountNumber
        ? `${config.nagad.accountNumber} (${config.nagad.accountType || 'Official'})`
        : currentMethod.accountNumber;

  const handleCopy = (text: string) => {
    try {
      void navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      onNotice?.('Account number copied to clipboard', 'ok');
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      setFormError('Please enter a valid deposit amount greater than 0.');
      return;
    }
    if (!trxId.trim()) {
      setFormError('Transaction ID (TrxID) is required to verify your deposit.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitBankDepositRequest({
        amount: numAmount,
        paymentMethod: selectedMethod,
        senderAccount: senderAccount.trim() || undefined,
        trxId: trxId.trim(),
      });

      setSubmittedDeposit(res.deposit);
      onDepositSubmitted?.();
      onNotice?.('Deposit request submitted successfully! Admin will verify and credit your balance.', 'ok');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Deposit request failed.');
      onNotice?.(err instanceof Error ? err.message : 'Deposit failed', 'err');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-[1220] flex items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full h-full sm:h-auto sm:max-w-lg sm:max-h-[92dvh] overflow-y-auto sm:rounded-3xl bg-[#0B141A] border-0 sm:border sm:border-slate-800 text-white shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 px-4 sm:px-5 py-4 safe-top bg-[#0B141A]/95 backdrop-blur-sm border-b border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-[#25D366]/20 border border-[#25D366]/40 flex items-center justify-center text-[#25D366]">
                <Plus className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white leading-none">Add Money to NEXUS Card</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Current Balance:{' '}
                  <strong className="text-[#25D366] font-mono">
                    {currentBalance.toLocaleString()} {currencyCode}
                  </strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setModalTab('new');
                setSubmittedDeposit(null);
              }}
              className={`h-8 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                modalTab === 'new'
                  ? 'bg-[#25D366] text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Plus className="w-3.5 h-3.5" /> Add Money
            </button>
            <button
              type="button"
              onClick={() => setModalTab('history')}
              className={`h-8 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                modalTab === 'history'
                  ? 'bg-[#25D366] text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Deposit History
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 space-y-5 flex-1 safe-bottom">
          {modalTab === 'history' ? (
            <div className="space-y-2.5">
              {loadingHistory ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                  <span>Loading deposit history...</span>
                </div>
              ) : historyList.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  No deposit requests yet.
                </div>
              ) : (
                historyList.map((dep) => (
                  <div
                    key={dep.id}
                    className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white uppercase">
                        {dep.paymentMethod.replace(/_/g, ' ')}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          dep.status === 'approved'
                            ? 'bg-[#25D366]/15 text-[#25D366]'
                            : dep.status === 'rejected'
                              ? 'bg-rose-500/15 text-rose-400'
                              : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {dep.status === 'approved' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : dep.status === 'rejected' ? (
                          <XCircle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {dep.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-slate-300">TrxID: {dep.trxId}</span>
                      <span className="font-mono font-bold text-[#25D366]">
                        +{dep.amount.toLocaleString()} {dep.currency}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500">
                      {formatBankDateTime(dep.createdAtMs)}
                      {dep.adminNote ? ` · ${dep.adminNote}` : ''}
                    </p>
                  </div>
                ))
              )}
            </div>
          ) : submittedDeposit ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-[#25D366]/20 border border-[#25D366] flex items-center justify-center text-[#25D366] mx-auto animate-bounce-subtle">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div className="space-y-1">
                <h4 className="text-lg font-bold text-white">Deposit Request Submitted!</h4>
                <p className="text-xs text-slate-300 max-w-sm mx-auto leading-relaxed">
                  We have received your deposit request of{' '}
                  <strong className="text-[#25D366]">
                    {submittedDeposit.amount} {currencyCode}
                  </strong>{' '}
                  via <strong>{submittedDeposit.paymentMethod.toUpperCase()}</strong> (TrxID:{' '}
                  <span className="font-mono text-emerald-300">{submittedDeposit.trxId}</span>).
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 text-left text-xs space-y-1.5 max-w-xs mx-auto">
                <div className="flex justify-between text-slate-400">
                  <span>Reference ID:</span>
                  <span className="font-mono text-white">{submittedDeposit.id}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Status:</span>
                  <span className="font-semibold text-amber-400 uppercase">Under Review</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Estimated Time:</span>
                  <span className="text-white">5–15 minutes</span>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 transition-colors"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Amount Selection */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300">
                  Enter Deposit Amount ({currencyCode})
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold font-mono text-sm">
                    {currencySymbol}
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="100000"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="Enter amount (e.g. 500)"
                    className="w-full h-11 pl-12 pr-4 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono font-bold text-sm focus:outline-none focus:border-[#25D366]"
                  />
                </div>
                {/* Preset Chips */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {PRESET_AMOUNTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setAmount(String(p))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                        amount === String(p)
                          ? 'bg-[#25D366] text-slate-950 border-[#25D366]'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      +{p} {currencySymbol}
                    </button>
                  ))}
                </div>
              </div>

              {/* Payment Methods Grid */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300">
                  Select Payment Method
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DEPOSIT_METHODS.map((method) => {
                    const isSelected = selectedMethod === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => setSelectedMethod(method.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          isSelected
                            ? 'bg-[#25D366]/15 border-[#25D366] ring-1 ring-[#25D366]'
                            : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: method.brandColor }}
                          />
                          <p className="text-xs font-bold text-white truncate">{method.label}</p>
                        </div>
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">{method.sublabel}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payment Instructions Box */}
              <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Payment Instructions
                  </span>
                  <span
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold text-white"
                    style={{ backgroundColor: currentMethod.brandColor }}
                  >
                    {currentMethod.label}
                  </span>
                </div>

                {/* Account / Merchant Number */}
                <div className="p-2.5 rounded-xl bg-black/40 border border-slate-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] text-slate-400">Send Payment To:</p>
                    <p className="font-mono font-bold text-sm text-[#25D366] truncate">
                      {dynamicAccountNumber}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(dynamicAccountNumber)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white font-semibold flex items-center gap-1 shrink-0 transition-colors"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#25D366]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <p className="text-[11px] text-slate-300 leading-relaxed bg-black/20 p-2.5 rounded-xl border border-slate-800/80">
                  {currentMethod.instructions}
                </p>
              </div>

              {/* Transaction ID & Sender Account */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-300">
                    Your Sender Number / A/C <span className="text-slate-500">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={senderAccount}
                    onChange={(e) => setSenderAccount(e.target.value)}
                    placeholder="e.g. 017xxxxxxxx"
                    className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#25D366]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-300">
                    Transaction ID (TrxID) <span className="text-[#25D366]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={trxId}
                    onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                    placeholder="e.g. BL92XK4M"
                    className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-mono font-bold placeholder-slate-500 focus:outline-none focus:border-[#25D366]"
                  />
                </div>
              </div>

              {/* Submit CTA */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting || !amount || !trxId.trim()}
                  className="w-full min-h-[46px] rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting Request...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Submit Deposit Request · {amount} {currencyCode}</span>
                    </>
                  )}
                </button>
                <p className="text-[10px] text-center text-slate-500 mt-2">
                  Atomic verification prevents double credit. Admin reviews all submissions instantly.
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
