import React, { useEffect, useState } from 'react';
import { Download, Loader2, ShieldCheck } from 'lucide-react';
import {
  downloadWalletStatementCsv,
  fetchSellerPaymentProFinance,
  type SellerPaymentProFinanceResponse,
} from '../../services/paymentProService';

interface SellerPaymentProCardProps {
  sellerId?: string;
}

export const SellerPaymentProCard: React.FC<SellerPaymentProCardProps> = ({ sellerId }) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<SellerPaymentProFinanceResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr(null);
    fetchSellerPaymentProFinance(sellerId)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e) => {
        if (active) setErr(e instanceof Error ? e.message : 'Could not load Payment Pro ledger.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sellerId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/20 bg-emerald-50/40 px-4 py-3 text-xs text-slate-600 dark:bg-[#111B21] dark:text-slate-300">
        <Loader2 className="h-4 w-4 animate-spin text-emerald-500" /> Loading Payment Pro ledger...
      </div>
    );
  }

  if (err || !data) return null;

  return (
    <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-white p-4 text-xs dark:bg-[#111B21]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          <div>
            <div className="font-bold text-slate-900 dark:text-white">
              NEXUS Payment Pro — Settlement & Double-Entry Statement
            </div>
            <div className="text-[11px] text-slate-500">
              Schedule: {data.settlementSchedule} · Wait: {data.settlementWaitDays}d · Min Payout: ৳{data.minSettlementAmountBdt} · Commission: {data.defaultCommissionPercent}%
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-lg px-2 py-1 text-[10px] font-bold uppercase ${
              data.directRoutingEligible
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {data.directRoutingEligible ? 'Direct Routing Eligible' : 'Managed Route'}
          </span>
          <button
            type="button"
            disabled={data.ledger.length === 0}
            onClick={() => downloadWalletStatementCsv(data.ledger, 'nexus-seller-statement')}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
          >
            <Download className="h-3 w-3" /> Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-[#0B141A]">
          <div className="text-[10px] text-slate-500">Ledger Payable</div>
          <div className="font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
            ৳{data.summary.totalPayableBdt.toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-[#0B141A]">
          <div className="text-[10px] text-slate-500">Commission</div>
          <div className="font-bold text-amber-600 tabular-nums dark:text-amber-300">
            ৳{data.summary.totalCommissionBdt.toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-[#0B141A]">
          <div className="text-[10px] text-slate-500">Refunds</div>
          <div className="font-bold text-rose-600 tabular-nums dark:text-rose-300">
            ৳{data.summary.totalRefundsBdt.toFixed(2)}
          </div>
        </div>
      </div>
    </div>
  );
};
