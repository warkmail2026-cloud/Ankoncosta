import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Download,
  Loader2,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  downloadWalletStatementCsv,
  fetchBuyerWallet,
  fetchPaymentProReceipt,
} from '../../services/paymentProService';
import type { DoubleEntryLedgerEntry, PaymentIntentRecord, WalletAccount } from '../../types/marketplace';
import { PaymentProReceiptModal } from './PaymentProReceiptModal';

export const BuyerWalletPanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<WalletAccount | null>(null);
  const [ledger, setLedger] = useState<DoubleEntryLedgerEntry[]>([]);
  const [intents, setIntents] = useState<PaymentIntentRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<{
    receipt: PaymentIntentRecord;
    ledgerEntries: DoubleEntryLedgerEntry[];
  } | null>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchBuyerWallet();
      setWallet(data.wallet);
      setLedger(data.ledger);
      setIntents(data.intents);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load NEXUS Wallet.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  const openReceipt = async (intentId: string) => {
    const res = await fetchPaymentProReceipt(intentId);
    if (res.ok && res.receipt) {
      setActiveReceipt({
        receipt: res.receipt,
        ledgerEntries: res.ledgerEntries || [],
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Wallet Hero */}
      <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#064E3B] via-[#0B3B32] to-[#111B21] p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
              <Wallet className="h-5 w-5 text-amber-300" />
            </div>
            <div>
              <h3 className="text-base font-extrabold tracking-tight">NEXUS Buyer Wallet</h3>
              <p className="flex items-center gap-1 text-[11px] text-emerald-200/90">
                <ShieldCheck className="h-3.5 w-3.5" /> Server-verified double-entry balance
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadWallet()}
              className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-[11px] font-semibold hover:bg-white/20"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              disabled={ledger.length === 0}
              onClick={() => downloadWalletStatementCsv(ledger)}
              className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Statement CSV
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <StatCard label="Available Balance" value={wallet?.availableBalanceBdt ?? 0} highlight />
          <StatCard label="Reserved (In Checkout)" value={wallet?.reservedBalanceBdt ?? 0} />
          <StatCard label="Total Refund Credits" value={wallet?.totalCreditsBdt ?? 0} />
          <StatCard label="Total Debits" value={wallet?.totalDebitsBdt ?? 0} />
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-500" /> Loading wallet ledger...
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-500">
          {errorMsg}
        </div>
      )}

      {/* Payment Intents / Receipts */}
      {!loading && intents.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
          <div className="font-bold text-slate-900 dark:text-white">Recent Payment Intents & Receipts</div>
          {intents.slice(0, 8).map((intent) => (
            <div
              key={intent.intentId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-[#24323B] dark:bg-[#0B141A]"
            >
              <div>
                <div className="font-bold text-slate-900 dark:text-white">
                  {intent.orderId} · <span className="font-mono text-[11px]">{intent.receiptId}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Wallet ৳{intent.walletAppliedBdt.toFixed(2)} + Gateway ৳{intent.remainingGatewayBdt.toFixed(2)} ({intent.gatewayMethod.toUpperCase()})
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-emerald-500/10 px-2 py-1 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                  {intent.status}
                </span>
                <button
                  type="button"
                  onClick={() => void openReceipt(intent.intentId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold dark:border-[#2A3942]"
                >
                  <Receipt className="h-3 w-3" /> Receipt
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Immutable Ledger Entries */}
      {!loading && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900 dark:text-white">Wallet Ledger History</span>
            <span className="text-[11px] text-slate-500">{ledger.length} record(s)</span>
          </div>
          {ledger.length === 0 ? (
            <p className="py-8 text-center text-slate-500">
              No wallet transactions yet. Approved refunds and wallet checkouts appear here automatically.
            </p>
          ) : (
            ledger.slice(0, 25).map((entry) => {
              const isCredit = entry.txType === 'wallet_credit' || entry.txType === 'wallet_reservation_release' || entry.txType === 'refund';
              return (
                <div
                  key={entry.entryId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2.5 dark:border-[#24323B]"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                        isCredit
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : entry.txType === 'wallet_reservation'
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {isCredit ? (
                        <ArrowDownLeft className="h-4 w-4" />
                      ) : entry.txType === 'wallet_reservation' ? (
                        <Clock className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                    </span>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {entry.txType.replace(/_/g, ' ').toUpperCase()}
                      </div>
                      <div className="text-[11px] text-slate-500">{entry.note}</div>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div
                      className={`font-bold ${
                        isCredit ? 'text-emerald-600 dark:text-emerald-300' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {isCredit ? '+' : '-'}৳{entry.amountBdt.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {new Date(entry.createdAtMs).toLocaleDateString()}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <PaymentProReceiptModal
        receipt={activeReceipt?.receipt || null}
        ledgerEntries={activeReceipt?.ledgerEntries}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
};

const StatCard: React.FC<{ label: string; value: number; highlight?: boolean }> = ({
  label,
  value,
  highlight,
}) => (
  <div className={`rounded-xl border p-3 ${highlight ? 'border-amber-300/40 bg-white/10' : 'border-white/10 bg-black/20'}`}>
    <div className="text-[10px] text-emerald-100/80">{label}</div>
    <div className={`mt-1 text-base font-black tabular-nums ${highlight ? 'text-amber-300' : 'text-white'}`}>
      ৳{value.toFixed(2)}
    </div>
  </div>
);
