import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Eye,
  EyeOff,
  Globe2,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { PaymentMethodLogo } from '../components/checkout/PaymentMethodLogos';
import {
  AdminCheckoutOverviewResponse,
  CheckoutCurrency,
  CheckoutInstructionRule,
  CheckoutProviderId,
  CheckoutProviderPublicConfig,
  fetchAdminCheckoutOverview,
  formatCheckoutMoney,
  NexusCheckoutPublicConfig,
  NexusCheckoutSecretsPayload,
  NexusCheckoutTransactionRecord,
  refundAdminCheckoutTransaction,
  reviewAdminCheckoutTransaction,
  saveAdminCheckoutConfig,
} from '../services/nexusCheckoutService';

interface NexusCheckoutAdminPanelProps {
  isSuperAdmin: boolean;
  onNotifyToast: (msg: string, isError?: boolean) => void;
  requireSensitiveConfirm?: (label: string, run: () => Promise<void>) => void;
}

const PROVIDER_GROUPS: Array<{ title: string; subtitle: string; ids: CheckoutProviderId[] }> = [
  {
    title: 'Mobile Financial Services (MFS)',
    subtitle: 'Enable individual Personal, Agent, and Merchant receiving accounts or merchant APIs',
    ids: [
      'bkash_personal',
      'bkash_agent',
      'bkash_merchant',
      'nagad_personal',
      'nagad_agent',
      'nagad_merchant',
      'rocket',
      'bkash',
      'nagad',
    ],
  },
  {
    title: 'Card Payments',
    subtitle: 'Powered by configured Stripe or SSLCommerz merchant gateway credentials',
    ids: ['visa', 'mastercard', 'amex', 'stripe'],
  },
  {
    title: 'Other Payment Methods',
    subtitle: 'Direct Bank Transfer (manual verification) and PayPal',
    ids: ['bank_transfer', 'paypal'],
  },
];

const CURRENCY_LIST: CheckoutCurrency[] = ['USD', 'BDT', 'EUR', 'GBP'];

export const NexusCheckoutAdminPanel: React.FC<NexusCheckoutAdminPanelProps> = ({
  isSuperAdmin,
  onNotifyToast,
  requireSensitiveConfirm,
}) => {
  const [overview, setOverview] = useState<AdminCheckoutOverviewResponse | null>(null);
  const [draftConfig, setDraftConfig] = useState<NexusCheckoutPublicConfig | null>(null);
  const [secretInputs, setSecretInputs] = useState<NexusCheckoutSecretsPayload>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [subTab, setSubTab] = useState<'gateways' | 'credentials' | 'transactions'>('gateways');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | NexusCheckoutTransactionRecord['status']>('all');
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, string>>({});
  const [expandedInstructionsId, setExpandedInstructionsId] = useState<CheckoutProviderId | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminCheckoutOverview();
      setOverview(data);
      setDraftConfig(JSON.parse(JSON.stringify(data.config)) as NexusCheckoutPublicConfig);
      setSecretInputs({});
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : 'Unable to load NEXUS PREMIUM CHECKOUT admin state.',
        true
      );
    } finally {
      setLoading(false);
    }
  }, [onNotifyToast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const runProtected = useCallback(
    (label: string, fn: () => Promise<void>) => {
      if (requireSensitiveConfirm) {
        requireSensitiveConfirm(label, fn);
      } else {
        void fn();
      }
    },
    [requireSensitiveConfirm]
  );

  const updateProvider = (
    id: CheckoutProviderId,
    patch: Partial<CheckoutProviderPublicConfig>
  ) => {
    setDraftConfig((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        providers: {
          ...prev.providers,
          [id]: {
            ...prev.providers[id],
            ...patch,
          },
        },
      };
    });
  };

  const toggleCurrencyForProvider = (id: CheckoutProviderId, cur: string) => {
    if (!draftConfig) return;
    const current = draftConfig.providers[id].supportedCurrencies || [];
    const next = current.includes(cur)
      ? current.filter((c) => c !== cur)
      : [...current, cur];
    if (next.length === 0) return;
    updateProvider(id, { supportedCurrencies: next });
  };

  const handleSaveSettings = () => {
    if (!draftConfig) return;
    runProtected('Save NEXUS PREMIUM CHECKOUT Gateways & Credentials', async () => {
      setSaving(true);
      try {
        await saveAdminCheckoutConfig({
          config: draftConfig,
          secrets: secretInputs,
        });
        onNotifyToast('NEXUS PREMIUM CHECKOUT configuration & encrypted keys saved.');
        await loadOverview();
      } catch (err) {
        onNotifyToast(err instanceof Error ? err.message : 'Save failed.', true);
      } finally {
        setSaving(false);
      }
    });
  };

  const handleReviewTx = (tx: NexusCheckoutTransactionRecord, decision: 'approve' | 'reject') => {
    const customReason = (rejectDrafts[tx.txId] || '').trim();
    runProtected(
      `${decision === 'approve' ? 'Approve' : 'Reject'} ${tx.providerId.toUpperCase()} tx ${tx.txId}`,
      async () => {
        setBusyTxId(tx.txId);
        try {
          await reviewAdminCheckoutTransaction(
            tx.txId,
            decision,
            decision === 'reject'
              ? customReason || 'Payment proof could not be verified. Please check your reference and retry.'
              : undefined
          );
          onNotifyToast(
            decision === 'approve'
              ? `Approved payment ${tx.txId} and settled user entitlement.`
              : `Rejected payment ${tx.txId}.`
          );
          if (decision === 'reject') {
            setRejectDrafts((prev) => {
              const next = { ...prev };
              delete next[tx.txId];
              return next;
            });
          }
          await loadOverview();
        } catch (err) {
          onNotifyToast(err instanceof Error ? err.message : 'Transaction review failed.', true);
        } finally {
          setBusyTxId(null);
        }
      }
    );
  };

  const handleRefundTx = (tx: NexusCheckoutTransactionRecord) => {
    runProtected(`Issue refund for ${tx.txId}`, async () => {
      setBusyTxId(tx.txId);
      try {
        await refundAdminCheckoutTransaction(tx.txId, 'Issued by Admin Control Center');
        onNotifyToast(`Refund recorded for ${tx.txId}.`);
        await loadOverview();
      } catch (err) {
        onNotifyToast(err instanceof Error ? err.message : 'Refund failed.', true);
      } finally {
        setBusyTxId(null);
      }
    });
  };

  const filteredTxs = useMemo(() => {
    const list = overview?.transactions || [];
    if (txStatusFilter === 'all') return list;
    return list.filter((t) => t.status === txStatusFilter);
  }, [overview?.transactions, txStatusFilter]);

  if (loading && !overview) {
    return (
      <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-8 flex items-center justify-center gap-2 text-xs text-[#8696A0]">
        <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
        <span>Loading NEXUS PREMIUM CHECKOUT Control Center...</span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-4 sm:p-5 space-y-5 text-[#E9EDEF]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#22303A] pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366]">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-display font-bold">
              NEXUS PREMIUM CHECKOUT — Admin Control Center
            </h3>
            <p className="text-[11px] text-[#8696A0]">
              Configure International &amp; Bangladesh gateways, currencies, fees, encrypted API keys, approvals &amp; refunds
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="h-9 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {draftConfig && (
            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={saving}
              className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Gateways
            </button>
          )}
        </div>
      </div>

      {/* Master Auto Payment System Toggle */}
      {draftConfig && (
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            draftConfig.autoPaymentEnabled
              ? 'bg-emerald-500/10 border-emerald-500/35'
              : 'bg-amber-500/10 border-amber-500/35'
          }`}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-white">Auto Payment System</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  draftConfig.autoPaymentEnabled
                    ? 'bg-emerald-500 text-[#0B141A]'
                    : 'bg-amber-500 text-[#0B141A]'
                }`}
              >
                {draftConfig.autoPaymentEnabled ? 'ON · Automated Gateways Active' : 'OFF · Manual Review Only'}
              </span>
            </div>
            <p className="text-[11px] text-slate-300">
              {draftConfig.autoPaymentEnabled
                ? 'Stripe, PayPal, and merchant API gateways can create instant checkout sessions and auto-fulfill verified orders.'
                : 'Automated online gateways and auto-fulfillment are paused. Users can pay manually via bKash / Nagad / Rocket / Bank Transfer and wait for Admin approval.'}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              const nextVal = !draftConfig.autoPaymentEnabled;
              const nextCfg: NexusCheckoutPublicConfig = {
                ...draftConfig,
                autoPaymentEnabled: nextVal,
              };
              setDraftConfig(nextCfg);
              runProtected(
                nextVal ? 'Enable Auto Payment System' : 'Disable Auto Payment System',
                async () => {
                  setSaving(true);
                  try {
                    await saveAdminCheckoutConfig({ config: nextCfg, secrets: secretInputs });
                    onNotifyToast(
                      nextVal
                        ? 'Auto Payment System turned ON.'
                        : 'Auto Payment System turned OFF (Manual verification only).'
                    );
                    await loadOverview();
                  } catch (err) {
                    onNotifyToast(err instanceof Error ? err.message : 'Unable to update Auto Payment setting.', true);
                  } finally {
                    setSaving(false);
                  }
                }
              );
            }}
            className={`h-10 px-4 rounded-xl text-xs font-bold transition-colors shrink-0 disabled:opacity-50 ${
              draftConfig.autoPaymentEnabled
                ? 'bg-amber-500 hover:bg-amber-400 text-[#0B141A]'
                : 'bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A]'
            }`}
          >
            {saving
              ? 'Saving...'
              : draftConfig.autoPaymentEnabled
                ? 'Turn OFF Auto Payment'
                : 'Turn ON Auto Payment'}
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'gateways' as const, label: 'Payment Gateways & Fees', icon: Globe2 },
          { id: 'credentials' as const, label: 'Encrypted Gateway Vault', icon: KeyRound },
          {
            id: 'transactions' as const,
            label: `Checkout Transactions (${overview?.transactions.length || 0})`,
            icon: CreditCard,
          },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 border transition-colors ${
                active
                  ? 'bg-[#25D366]/15 border-[#25D366]/50 text-[#25D366]'
                  : 'bg-[#0B141A] border-[#22303A] text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: GATEWAYS, CURRENCIES & FEES */}
      {subTab === 'gateways' && draftConfig && (
        <div className="space-y-4">
          {/* Global FX & Default Currency */}
          <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Default Currency</span>
              <select
                value={draftConfig.defaultCurrency}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, defaultCurrency: e.target.value as CheckoutCurrency })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">1 USD in BDT</span>
              <input
                type="number"
                step="0.01"
                value={draftConfig.usdToBdtRate}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, usdToBdtRate: Number(e.target.value) || 120 })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">1 EUR in BDT</span>
              <input
                type="number"
                step="0.01"
                value={draftConfig.eurToBdtRate}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, eurToBdtRate: Number(e.target.value) || 130 })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">1 GBP in BDT</span>
              <input
                type="number"
                step="0.01"
                value={draftConfig.gbpToBdtRate}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, gbpToBdtRate: Number(e.target.value) || 152 })
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
            </label>
          </div>

          {/* Grouped Provider Controls */}
          <div className="space-y-6">
            {PROVIDER_GROUPS.map((group) => (
              <div key={group.title} className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#22303A] pb-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-[#E9EDEF]">{group.title}</h4>
                    <p className="text-[11px] text-[#8696A0]">{group.subtitle}</p>
                  </div>
                  <span className="text-[11px] text-[#8696A0] tabular-nums">
                    {group.ids.filter((id) => draftConfig.providers[id]?.active).length} active / {group.ids.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {group.ids.map((id) => {
                    const p = draftConfig.providers[id];
                    if (!p) return null;
                    const isBank = p.category === 'bank';
                    const isMfs = p.category === 'bangladesh';

                    return (
                      <div
                        key={id}
                        className={`rounded-xl bg-[#0B141A] border p-4 space-y-3 text-xs transition-colors ${
                          p.active ? 'border-[#25D366]/45' : 'border-[#22303A]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <PaymentMethodLogo brand={id} className="h-7 w-11 rounded-md shrink-0" />
                            <div className="min-w-0">
                              <p className="font-bold text-[#E9EDEF] truncate">{p.name}</p>
                              <p className="text-[10.5px] text-[#8696A0] truncate">
                                {p.active ? 'Visible in Checkout' : p.inactiveReason}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => updateProvider(id, { enabled: !p.enabled })}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 whitespace-nowrap transition-colors ${
                              p.enabled
                                ? 'bg-[#25D366] text-[#0B141A]'
                                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
                            }`}
                          >
                            {p.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8696A0]">Environment</span>
                            <select
                              value={p.mode}
                              onChange={(e) => updateProvider(id, { mode: e.target.value as 'sandbox' | 'live' })}
                              className="w-full h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                            >
                              <option value="sandbox">Sandbox</option>
                              <option value="live">Production Live</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8696A0]">Fee (%)</span>
                            <input
                              type="number"
                              step="0.1"
                              value={p.feePercent}
                              onChange={(e) => updateProvider(id, { feePercent: Number(e.target.value) || 0 })}
                              className="w-full h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[11px] font-mono text-[#E9EDEF]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8696A0]">Fixed Fee (BDT)</span>
                            <input
                              type="number"
                              step="1"
                              value={p.feeFixedBdt}
                              onChange={(e) => updateProvider(id, { feeFixedBdt: Number(e.target.value) || 0 })}
                              className="w-full h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[11px] font-mono text-[#E9EDEF]"
                            />
                          </label>
                        </div>

                        {/* Currencies */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-[#8696A0] mr-1">Currencies:</span>
                          {CURRENCY_LIST.map((cur) => {
                            const on = p.supportedCurrencies.includes(cur);
                            return (
                              <button
                                key={cur}
                                type="button"
                                onClick={() => toggleCurrencyForProvider(id, cur)}
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                                  on
                                    ? 'bg-[#25D366]/15 border-[#25D366]/50 text-[#25D366]'
                                    : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                                }`}
                              >
                                {cur}
                              </button>
                            );
                          })}
                        </div>

                        {isMfs && (
                          <div className="rounded-lg bg-[#111B21] border border-[#22303A] p-2.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-[#AEBAC1]">
                                Manual Receiving Account (Admin Verify)
                              </span>
                              <button
                                type="button"
                                onClick={() => updateProvider(id, { manualEnabled: !p.manualEnabled })}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  p.manualEnabled
                                    ? 'bg-emerald-500/20 text-[#25D366]'
                                    : 'bg-[#202C33] text-[#8696A0]'
                                }`}
                              >
                                {p.manualEnabled ? 'Manual ON' : 'Manual OFF'}
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={p.manualAccountNumber}
                                onChange={(e) => updateProvider(id, { manualAccountNumber: e.target.value })}
                                placeholder="01XXXXXXXXX"
                                className="h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] font-mono text-[#E9EDEF]"
                              />
                              <input
                                type="text"
                                value={p.manualAccountTitle}
                                onChange={(e) => updateProvider(id, { manualAccountTitle: e.target.value })}
                                placeholder="Account holder title"
                                className="h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                              />
                            </div>
                          </div>
                        )}

                        {isBank && (
                          <div className="rounded-lg bg-[#111B21] border border-[#22303A] p-2.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-[#AEBAC1]">
                                Official Bank Account Details
                              </span>
                              <button
                                type="button"
                                onClick={() => updateProvider(id, { manualEnabled: !p.manualEnabled })}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  p.manualEnabled
                                    ? 'bg-emerald-500/20 text-[#25D366]'
                                    : 'bg-[#202C33] text-[#8696A0]'
                                }`}
                              >
                                {p.manualEnabled ? 'Active' : 'Paused'}
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={p.bankName || ''}
                                onChange={(e) => updateProvider(id, { bankName: e.target.value })}
                                placeholder="Bank Name *"
                                className="h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                              />
                              <input
                                type="text"
                                value={p.bankBranch || ''}
                                onChange={(e) => updateProvider(id, { bankBranch: e.target.value })}
                                placeholder="Branch Name"
                                className="h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                              />
                              <input
                                type="text"
                                value={p.manualAccountNumber}
                                onChange={(e) => updateProvider(id, { manualAccountNumber: e.target.value })}
                                placeholder="Account Number *"
                                className="h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] font-mono text-[#E9EDEF]"
                              />
                              <input
                                type="text"
                                value={p.routingNumber || ''}
                                onChange={(e) => updateProvider(id, { routingNumber: e.target.value })}
                                placeholder="Routing / SWIFT Number"
                                className="h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] font-mono text-[#E9EDEF]"
                              />
                              <input
                                type="text"
                                value={p.manualAccountTitle}
                                onChange={(e) => updateProvider(id, { manualAccountTitle: e.target.value })}
                                placeholder="Account Holder Name"
                                className="sm:col-span-2 h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                              />
                            </div>
                          </div>
                        )}

                        {/* Admin-Controlled Bilingual Payment Instructions & Rules */}
                        <div className="rounded-lg bg-[#111B21] border border-[#22303A] p-2.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedInstructionsId((prev) => (prev === id ? null : id))
                              }
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E9EDEF] hover:text-[#25D366]"
                            >
                              <BookOpen className="w-3.5 h-3.5 text-[#25D366]" />
                              <span>
                                Payment Instructions &amp; Rules ({(p.instructionRules || []).length})
                              </span>
                              {expandedInstructionsId === id ? (
                                <ChevronUp className="w-3.5 h-3.5 text-[#8696A0]" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-[#8696A0]" />
                              )}
                            </button>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateProvider(id, {
                                    instructionsVisible: p.instructionsVisible === false,
                                  })
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 ${
                                  p.instructionsVisible !== false
                                    ? 'bg-[#25D366]/15 text-[#25D366]'
                                    : 'bg-[#202C33] text-[#8696A0]'
                                }`}
                              >
                                {p.instructionsVisible !== false ? (
                                  <Eye className="w-3 h-3" />
                                ) : (
                                  <EyeOff className="w-3 h-3" />
                                )}
                                {p.instructionsVisible !== false ? 'Visible' : 'Hidden'}
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  updateProvider(id, {
                                    instructionsMandatory: !p.instructionsMandatory,
                                  })
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  p.instructionsMandatory
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-[#202C33] text-[#8696A0]'
                                }`}
                              >
                                {p.instructionsMandatory ? 'Mandatory' : 'Optional'}
                              </button>
                            </div>
                          </div>

                          <input
                            type="text"
                            value={p.instructions}
                            onChange={(e) => updateProvider(id, { instructions: e.target.value })}
                            placeholder="English checkout description shown to users..."
                            className="w-full h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                          />

                          {expandedInstructionsId === id && (
                            <div className="pt-1.5 border-t border-[#22303A] space-y-2.5">
                              <input
                                type="text"
                                value={p.instructionsBn || ''}
                                onChange={(e) =>
                                  updateProvider(id, { instructionsBn: e.target.value })
                                }
                                placeholder="বাংলা নির্দেশনা (ব্যবহারকারীর জন্য)..."
                                className="w-full h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                              />

                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10.5px] font-semibold text-[#8696A0]">
                                    Rules &amp; Steps (EN + বাংলা)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextRule: CheckoutInstructionRule = {
                                        id: `${id}_rule_${Date.now().toString(36)}`,
                                        titleEn: 'Important Rule',
                                        titleBn: 'গুরুত্বপূর্ণ নিয়ম',
                                        bodyEn: '',
                                        bodyBn: '',
                                        enabled: true,
                                      };
                                      updateProvider(id, {
                                        instructionRules: [...(p.instructionRules || []), nextRule],
                                      });
                                    }}
                                    className="px-2 py-1 rounded-md bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366] text-[10.5px] font-bold inline-flex items-center gap-1"
                                  >
                                    <Plus className="w-3 h-3" />
                                    Add Rule
                                  </button>
                                </div>

                                {(p.instructionRules || []).length === 0 ? (
                                  <p className="text-[10.5px] text-[#8696A0] italic">
                                    No custom rules added for {p.name}. Click Add Rule to create one.
                                  </p>
                                ) : (
                                  (p.instructionRules || []).map((rule, rIdx) => (
                                    <div
                                      key={rule.id || rIdx}
                                      className="rounded-lg bg-[#0B141A] border border-[#22303A] p-2.5 space-y-1.5"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-mono text-[#25D366]">
                                          Rule #{rIdx + 1}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const next = [...(p.instructionRules || [])];
                                              next[rIdx] = { ...rule, enabled: !rule.enabled };
                                              updateProvider(id, { instructionRules: next });
                                            }}
                                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                              rule.enabled
                                                ? 'bg-[#25D366]/15 text-[#25D366]'
                                                : 'bg-[#202C33] text-[#8696A0]'
                                            }`}
                                          >
                                            {rule.enabled ? 'Shown' : 'Hidden'}
                                          </button>
                                          <button
                                            type="button"
                                            aria-label="Delete rule"
                                            onClick={() => {
                                              const next = (p.instructionRules || []).filter(
                                                (_, i) => i !== rIdx
                                              );
                                              updateProvider(id, { instructionRules: next });
                                            }}
                                            className="p-1 rounded hover:bg-rose-500/15 text-rose-400"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>

                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                        <input
                                          type="text"
                                          value={rule.titleEn}
                                          onChange={(e) => {
                                            const next = [...(p.instructionRules || [])];
                                            next[rIdx] = { ...rule, titleEn: e.target.value };
                                            updateProvider(id, { instructionRules: next });
                                          }}
                                          placeholder="Rule title (English)"
                                          className="h-7 px-2 rounded bg-[#111B21] border border-[#2A3942] text-[10.5px] text-[#E9EDEF]"
                                        />
                                        <input
                                          type="text"
                                          value={rule.titleBn}
                                          onChange={(e) => {
                                            const next = [...(p.instructionRules || [])];
                                            next[rIdx] = { ...rule, titleBn: e.target.value };
                                            updateProvider(id, { instructionRules: next });
                                          }}
                                          placeholder="নিয়মের শিরোনাম (বাংলা)"
                                          className="h-7 px-2 rounded bg-[#111B21] border border-[#2A3942] text-[10.5px] text-[#E9EDEF]"
                                        />
                                        <input
                                          type="text"
                                          value={rule.bodyEn}
                                          onChange={(e) => {
                                            const next = [...(p.instructionRules || [])];
                                            next[rIdx] = { ...rule, bodyEn: e.target.value };
                                            updateProvider(id, { instructionRules: next });
                                          }}
                                          placeholder="Rule details (English)"
                                          className="h-7 px-2 rounded bg-[#111B21] border border-[#2A3942] text-[10.5px] text-[#E9EDEF]"
                                        />
                                        <input
                                          type="text"
                                          value={rule.bodyBn}
                                          onChange={(e) => {
                                            const next = [...(p.instructionRules || [])];
                                            next[rIdx] = { ...rule, bodyBn: e.target.value };
                                            updateProvider(id, { instructionRules: next });
                                          }}
                                          placeholder="বিস্তারিত নিয়ম (বাংলা)"
                                          className="h-7 px-2 rounded bg-[#111B21] border border-[#2A3942] text-[10.5px] text-[#E9EDEF]"
                                        />
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: ENCRYPTED GATEWAY CREDENTIALS VAULT */}
      {subTab === 'credentials' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">AES-256-GCM Encrypted Server Vault</p>
              <p className="text-[11px] text-amber-100/80 mt-0.5">
                {isSuperAdmin
                  ? 'Credentials entered below are encrypted server-side and never exposed back in plaintext. Leave any field blank to keep its currently stored value.'
                  : 'Credential updates require Administrator authorization. Masked configuration status is shown below.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
            {(
              [
                { key: 'stripePublishableKey', label: 'Stripe Publishable Key' },
                { key: 'stripeSecretKey', label: 'Stripe Secret Key (also Visa/Mastercard)' },
                { key: 'stripeWebhookSecret', label: 'Stripe Webhook Signing Secret' },
                { key: 'paypalClientId', label: 'PayPal Client ID' },
                { key: 'paypalClientSecret', label: 'PayPal Client Secret' },
                { key: 'paypalWebhookId', label: 'PayPal Webhook ID' },
                { key: 'bkashAppKey', label: 'bKash App Key' },
                { key: 'bkashAppSecret', label: 'bKash App Secret' },
                { key: 'bkashUsername', label: 'bKash Merchant Username' },
                { key: 'bkashPassword', label: 'bKash Merchant Password' },
                { key: 'sslczStoreId', label: 'SSLCommerz Store ID (bKash/Nagad/Rocket)' },
                { key: 'sslczStorePasswd', label: 'SSLCommerz Store Password' },
                { key: 'nagadMerchantId', label: 'Nagad Merchant ID' },
                { key: 'rocketMerchantId', label: 'Rocket Merchant ID' },
              ] as Array<{ key: keyof NexusCheckoutSecretsPayload; label: string }>
            ).map((field) => {
              const hint = overview?.secretHints?.[field.key];
              return (
                <label
                  key={field.key}
                  className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3 space-y-1.5 block"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#E9EDEF]">{field.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                        hint?.configured
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {hint?.configured ? `Set · ${hint.mask}` : 'Not Configured'}
                    </span>
                  </div>
                  <input
                    type="password"
                    autoComplete="off"
                    value={secretInputs[field.key] || ''}
                    onChange={(e) =>
                      setSecretInputs((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    placeholder={hint?.configured ? 'Enter new value to rotate...' : 'Paste credential...'}
                    className="w-full h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: TRANSACTIONS, APPROVALS & REFUNDS */}
      {subTab === 'transactions' && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'pending', 'verified', 'rejected', 'refunded', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setTxStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border ${
                  txStatusFilter === st
                    ? 'bg-[#25D366]/15 border-[#25D366]/50 text-[#25D366]'
                    : 'bg-[#0B141A] border-[#22303A] text-[#8696A0]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {filteredTxs.length === 0 ? (
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-8 text-center text-xs text-[#8696A0]">
              No checkout transactions match this filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredTxs.map((tx) => (
                <div
                  key={tx.txId}
                  className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#E9EDEF]">{tx.txId}</span>
                      <span className="px-2 py-0.5 rounded bg-[#202C33] text-[#25D366] font-bold uppercase text-[10px]">
                        {tx.providerId}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#111B21] border border-[#2A3942] text-[#AEBAC1] uppercase text-[10px]">
                        {tx.purpose}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                          tx.status === 'verified'
                            ? 'bg-[#25D366]/15 text-[#25D366]'
                            : tx.status === 'pending'
                              ? 'bg-amber-500/15 text-amber-300'
                              : tx.status === 'refunded'
                                ? 'bg-sky-500/15 text-sky-300'
                                : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </div>
                    <p className="text-[#AEBAC1]">
                      {tx.userName} ({tx.userEmail || tx.uid}) ·{' '}
                      <strong className="text-[#E9EDEF]">
                        {formatCheckoutMoney(tx.totalAmount, tx.currency)}
                      </strong>
                      {tx.externalTrxId ? ` · TrxID: ${tx.externalTrxId}` : ''}
                      {tx.issuedCardIdCode ? ` · Card ID: ${tx.issuedCardIdCode}` : ''}
                    </p>
                    <p className="text-[11px] text-[#8696A0]">
                      {new Date(tx.createdAtMs).toUTCString()}
                      {tx.refundReason ? ` · Refund: ${tx.refundReason}` : ''}
                      {tx.errorMessage ? ` · ${tx.errorMessage}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {tx.status === 'pending' && tx.environment === 'manual' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={rejectDrafts[tx.txId] || ''}
                          onChange={(e) =>
                            setRejectDrafts((prev) => ({ ...prev, [tx.txId]: e.target.value }))
                          }
                          placeholder="Optional rejection reason..."
                          className="h-8 w-44 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                        />
                        <button
                          type="button"
                          disabled={busyTxId === tx.txId}
                          onClick={() => handleReviewTx(tx, 'approve')}
                          className="h-8 px-3 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyTxId === tx.txId}
                          onClick={() => handleReviewTx(tx, 'reject')}
                          className="h-8 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
                    {tx.status === 'verified' && (
                      <button
                        type="button"
                        disabled={busyTxId === tx.txId}
                        onClick={() => handleRefundTx(tx)}
                        className="h-8 px-3 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#AEBAC1] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Refund
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
