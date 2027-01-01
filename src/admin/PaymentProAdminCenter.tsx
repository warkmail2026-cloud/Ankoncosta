import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Truck,
  Wallet,
} from 'lucide-react';
import {
  downloadLedgerCsvFromServer,
  fetchPaymentProAdminOverview,
  recordCodReconciliation,
  reverseLedgerEntry,
  savePaymentProAdminConfig,
  type PaymentProAdminOverviewResponse,
} from '../services/paymentProService';
import type { PaymentRouteMode } from '../types/marketplace';

export const PaymentProAdminCenter: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PaymentProAdminOverviewResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [routingMode, setRoutingMode] = useState<PaymentRouteMode>('managed');
  const [allowMixed, setAllowMixed] = useState(true);
  const [allowDirect, setAllowDirect] = useState(false);
  const [commissionPct, setCommissionPct] = useState(8);
  const [waitDays, setWaitDays] = useState(3);
  const [minSettlement, setMinSettlement] = useState(500);
  const [directSellerIdsText, setDirectSellerIdsText] = useState('');

  // COD Reconciliation form
  const [codOrderId, setCodOrderId] = useState('');
  const [codCourier, setCodCourier] = useState('Steadfast');
  const [codDue, setCodDue] = useState('');
  const [codCollected, setCodCollected] = useState('');
  const [codDeposited, setCodDeposited] = useState('');
  const [codNote, setCodNote] = useState('');

  // Reversal form
  const [reversalEntryId, setReversalEntryId] = useState('');
  const [reversalReason, setReversalReason] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchPaymentProAdminOverview();
      setData(res);
      setRoutingMode(res.config.routingMode);
      setAllowMixed(res.config.allowMixedWalletGateway);
      setAllowDirect(res.config.allowDirectSellerRouting);
      setCommissionPct(res.config.defaultCommissionPercent);
      setWaitDays(res.config.settlementWaitDays);
      setMinSettlement(res.config.minSettlementAmountBdt);
      setDirectSellerIdsText((res.config.directSellerApprovedIds || []).join(', '));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Payment Pro Admin Center.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSaveConfig = async () => {
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await savePaymentProAdminConfig({
        routingMode,
        allowMixedWalletGateway: allowMixed,
        allowDirectSellerRouting: allowDirect,
        defaultCommissionPercent: Number(commissionPct),
        settlementWaitDays: Number(waitDays),
        minSettlementAmountBdt: Number(minSettlement),
        directSellerApprovedIds: directSellerIdsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not save config.');
        return;
      }
      setNotice('Hybrid Payment Pro routing & policy settings saved.');
      await loadOverview();
    } finally {
      setSaving(false);
    }
  };

  const handleRecordCod = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setErrorMsg(null);
    const res = await recordCodReconciliation({
      orderId: codOrderId.trim(),
      courierName: codCourier.trim(),
      codDueBdt: Number(codDue),
      collectedBdt: Number(codCollected || 0),
      depositedBdt: Number(codDeposited || 0),
      note: codNote.trim() || undefined,
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'Failed to record COD reconciliation.');
      return;
    }
    setNotice(`COD reconciliation saved (${res.record?.status}).`);
    setCodOrderId('');
    setCodDue('');
    setCodCollected('');
    setCodDeposited('');
    setCodNote('');
    await loadOverview();
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setErrorMsg(null);
    const res = await reverseLedgerEntry(reversalEntryId.trim(), reversalReason.trim());
    if (!res.ok) {
      setErrorMsg(res.error || 'Reversal failed.');
      return;
    }
    setNotice(`Immutable reversal posted for ${reversalEntryId.trim()}.`);
    setReversalEntryId('');
    setReversalReason('');
    await loadOverview();
  };

  return (
    <div className="space-y-4 rounded-2xl border border-emerald-500/25 bg-[#0F181D] p-5 text-xs text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-white">
              NEXUS Payment Pro 2.0 — Hybrid Routing, Wallet & Double-Entry Ledger
            </h3>
            <p className="text-[11px] text-slate-400">
              Authoritative server-side financial ledger, HMAC webhook readiness, COD reconciliation & immutable reversals.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 px-3 py-1.5 font-semibold hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => void downloadLedgerCsvFromServer().catch((e) => setErrorMsg(String(e)))}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" /> Export Ledger CSV
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" /> {errorMsg}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {notice}
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 py-8 text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" /> Loading financial control center...
        </div>
      ) : data && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Kpi label="Gateway Collection" value={`৳${data.kpis.totalGatewayCollectionBdt.toFixed(2)}`} />
            <Kpi label="COD Collected" value={`৳${data.kpis.totalCodCollectedBdt.toFixed(2)}`} />
            <Kpi label="Admin Commission" value={`৳${data.kpis.totalCommissionBdt.toFixed(2)}`} />
            <Kpi label="Seller Payable" value={`৳${data.kpis.totalSellerPayableBdt.toFixed(2)}`} />
            <Kpi label="Wallet Credits" value={`৳${data.kpis.totalWalletCreditsBdt.toFixed(2)}`} />
            <Kpi label="Wallet Debits" value={`৳${data.kpis.totalWalletDebitsBdt.toFixed(2)}`} />
            <Kpi label="COD Discrepancies" value={String(data.kpis.totalCodDiscrepancies)} warn={data.kpis.totalCodDiscrepancies > 0} />
            <Kpi label="Ledger Entries" value={String(data.kpis.totalLedgerEntries)} />
          </div>

          {/* Gateway Readiness Matrix */}
          <div className="rounded-2xl border border-white/10 bg-black/25 p-4">
            <div className="mb-2.5 font-bold text-white">Live Gateway Credential Readiness (Server Env)</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.gateways.map((g) => (
                <div key={g.id} className="rounded-xl border border-white/10 bg-[#111B21] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{g.label}</span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                        g.configured
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {g.configured ? 'Ready' : 'Env Needed'}
                    </span>
                  </div>
                  {!g.configured && g.requiredEnvVars.length > 0 && (
                    <p className="mt-1 font-mono text-[10px] text-slate-400">
                      {g.requiredEnvVars.join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Hybrid Routing & Policy Config */}
          <div className="space-y-3 rounded-2xl border border-white/10 bg-black/25 p-4">
            <div className="flex items-center gap-2 font-bold text-white">
              <Wallet className="h-4 w-4 text-emerald-400" /> Hybrid Payment Routing & Settlement Policy
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-slate-400">Payment Route Mode</span>
                <select
                  value={routingMode}
                  onChange={(e) => setRoutingMode(e.target.value as PaymentRouteMode)}
                  className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
                >
                  <option value="managed">Managed (NEXUS Merchant)</option>
                  <option value="hybrid">Hybrid (Eligible Direct / Managed)</option>
                  <option value="direct_seller">Direct Seller (Approved Only)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Commission %</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={0.5}
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Settlement Wait (Days)</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={waitDays}
                  onChange={(e) => setWaitDays(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Min Payout (BDT)</span>
                <input
                  type="number"
                  min={0}
                  value={minSettlement}
                  onChange={(e) => setMinSettlement(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-slate-400">Approved Direct Seller IDs (comma-separated)</span>
                <input
                  type="text"
                  value={directSellerIdsText}
                  onChange={(e) => setDirectSellerIdsText(e.target.value)}
                  placeholder="seller_abc, seller_xyz"
                  className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={allowMixed}
                  onChange={(e) => setAllowMixed(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                Allow Mixed Wallet + Gateway Checkout
              </label>
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={allowDirect}
                  onChange={(e) => setAllowDirect(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                Allow Direct Seller Routing (Approved Merchants)
              </label>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveConfig()}
                className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Payment Policy'}
              </button>
            </div>
          </div>

          {/* COD Reconciliation */}
          <form onSubmit={handleRecordCod} className="space-y-3 rounded-2xl border border-white/10 bg-black/25 p-4">
            <div className="flex items-center gap-2 font-bold text-white">
              <Truck className="h-4 w-4 text-amber-300" /> COD Courier Reconciliation
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
              <input
                required
                placeholder="Order ID"
                value={codOrderId}
                onChange={(e) => setCodOrderId(e.target.value)}
                className="rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
              />
              <input
                placeholder="Courier"
                value={codCourier}
                onChange={(e) => setCodCourier(e.target.value)}
                className="rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
              />
              <input
                required
                type="number"
                placeholder="Due ৳"
                value={codDue}
                onChange={(e) => setCodDue(e.target.value)}
                className="rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
              />
              <input
                type="number"
                placeholder="Collected ৳"
                value={codCollected}
                onChange={(e) => setCodCollected(e.target.value)}
                className="rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
              />
              <input
                type="number"
                placeholder="Deposited ৳"
                value={codDeposited}
                onChange={(e) => setCodDeposited(e.target.value)}
                className="rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
              />
              <button
                type="submit"
                className="rounded-xl bg-amber-400 px-3 py-2 font-bold text-slate-950 hover:bg-amber-300"
              >
                Save COD
              </button>
            </div>
            {data.codReconciliations.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {data.codReconciliations.slice(0, 6).map((c) => (
                  <div key={c.reconciliationId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#111B21] px-3 py-2 text-[11px]">
                    <span className="font-semibold text-white">{c.orderId} · {c.courierName}</span>
                    <span className="text-slate-300 tabular-nums">
                      Due ৳{c.codDueBdt} · Col ৳{c.collectedBdt} · Dep ৳{c.depositedBdt}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        c.status === 'reconciled'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : c.status === 'discrepancy'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Immutable Reversal */}
          <form onSubmit={handleReverse} className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-black/25 p-4">
            <RotateCcw className="h-4 w-4 text-rose-300" />
            <input
              required
              placeholder="Ledger Entry ID (LGR-...)"
              value={reversalEntryId}
              onChange={(e) => setReversalEntryId(e.target.value)}
              className="min-w-[180px] flex-1 rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
            />
            <input
              required
              placeholder="Mandatory reversal reason"
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
              className="min-w-[180px] flex-1 rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 font-bold text-rose-200 hover:bg-rose-500/25"
            >
              Post Reversal
            </button>
          </form>

          {/* Recent Ledger Preview */}
          {data.ledger.length > 0 && (
            <div className="space-y-1.5 rounded-2xl border border-white/10 bg-black/25 p-4">
              <div className="font-bold text-white">Recent Immutable Double-Entry Ledger</div>
              {data.ledger.slice(0, 8).map((l) => (
                <div key={l.entryId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#111B21] px-3 py-2 text-[11px]">
                  <div>
                    <span className="font-mono text-emerald-300">{l.entryId}</span>
                    <span className="ml-2 text-slate-300">{l.txType.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="text-slate-400">
                    {l.debitAccount} → {l.creditAccount}
                  </div>
                  <div className="font-bold text-white tabular-nums">৳{l.amountBdt.toFixed(2)}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

const Kpi: React.FC<{ label: string; value: string; warn?: boolean }> = ({ label, value, warn }) => (
  <div className={`rounded-xl border p-3 ${warn ? 'border-rose-500/40 bg-rose-500/10' : 'border-white/10 bg-black/25'}`}>
    <div className="text-[10px] text-slate-400">{label}</div>
    <div className={`mt-1 text-sm font-black tabular-nums ${warn ? 'text-rose-300' : 'text-white'}`}>{value}</div>
  </div>
);
