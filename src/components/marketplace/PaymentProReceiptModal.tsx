import React from 'react';
import { CheckCircle2, Download, Receipt, Share2, ShieldCheck, X } from 'lucide-react';
import type { DoubleEntryLedgerEntry, PaymentIntentRecord } from '../../types/marketplace';

interface PaymentProReceiptModalProps {
  receipt: PaymentIntentRecord | null;
  ledgerEntries?: DoubleEntryLedgerEntry[];
  onClose: () => void;
}

export const PaymentProReceiptModal: React.FC<PaymentProReceiptModalProps> = ({
  receipt,
  ledgerEntries = [],
  onClose,
}) => {
  if (!receipt) return null;

  const escHtml = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const handleDownloadHtml = () => {
    const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>NEXUS Receipt ${escHtml(receipt.receiptId)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background:#f8fafc; padding:32px; color:#0f172a; }
  .card { max-width:620px; margin:0 auto; background:#fff; border-radius:16px; padding:28px; border:1px solid #e2e8f0; }
  .brand { font-size:20px; font-weight:800; color:#065f46; }
  .row { display:flex; justify-content:space-between; padding:8px 0; border-bottom:1px solid #f1f5f9; font-size:13px; }
  .total { font-size:16px; font-weight:800; border-top:2px solid #0f172a; margin-top:8px; padding-top:12px; }
</style></head>
<body>
  <div class="card">
    <div class="brand">NEXUS MARKETPLACE — Payment Receipt</div>
    <p style="font-size:12px;color:#64748b;margin-top:4px;">Verified Double-Entry Financial Record</p>
    <div class="row"><span>Receipt ID</span><strong>${escHtml(receipt.receiptId)}</strong></div>
    <div class="row"><span>Order ID</span><strong>${escHtml(receipt.orderId)}</strong></div>
    <div class="row"><span>Payment Status</span><strong>${escHtml(receipt.status)}</strong></div>
    <div class="row"><span>Payment Route</span><strong>${escHtml(receipt.effectiveRoute.replace(/_/g, ' ').toUpperCase())}</strong></div>
    <div class="row"><span>Method</span><strong>${escHtml(receipt.gatewayMethod.replace(/_/g, ' ').toUpperCase())}</strong></div>
    <div class="row"><span>Transaction ID</span><strong>${escHtml(receipt.gatewayTransactionId || receipt.intentId)}</strong></div>
    <div class="row"><span>Wallet Applied</span><strong>৳${receipt.walletAppliedBdt.toFixed(2)}</strong></div>
    <div class="row"><span>Gateway Portion</span><strong>৳${receipt.remainingGatewayBdt.toFixed(2)}</strong></div>
    <div class="row total"><span>Total Amount</span><span>৳${receipt.totalAmountBdt.toFixed(2)}</span></div>
    <p style="font-size:11px;color:#64748b;margin-top:20px;">Date: ${escHtml(new Date(receipt.createdAtMs).toLocaleString())}</p>
  </div>
</body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${receipt.receiptId}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleShare = async () => {
    const text = `NEXUS Payment Receipt\nReceipt: ${receipt.receiptId}\nOrder: ${receipt.orderId}\nAmount: ৳${receipt.totalAmountBdt.toFixed(2)}\nStatus: ${receipt.status}`;
    if (navigator.share) {
      await navigator.share({ title: `Receipt ${receipt.receiptId}`, text }).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text).catch(() => {});
    }
  };

  return (
    <div className="fixed inset-0 z-[9992] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-emerald-500/30 bg-white text-slate-900 shadow-2xl dark:bg-[#111B21] dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-emerald-900 to-teal-900 px-5 py-4 text-white dark:border-emerald-500/20">
          <div className="flex items-center gap-2.5">
            <Receipt className="h-5 w-5 text-amber-300" />
            <div>
              <div className="text-sm font-extrabold">NEXUS Payment Receipt</div>
              <div className="font-mono text-[11px] text-emerald-200">{receipt.receiptId}</div>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-1.5 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 p-5 text-xs">
          <div className="flex items-center justify-between rounded-2xl bg-emerald-50 px-4 py-3 dark:bg-emerald-500/10">
            <span className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              Status: {receipt.status}
            </span>
            <span className="text-base font-black text-emerald-700 dark:text-emerald-300">
              ৳{receipt.totalAmountBdt.toFixed(2)}
            </span>
          </div>

          <div className="space-y-2 rounded-2xl border border-slate-200 p-4 dark:border-[#2A3942]">
            <Row label="Order ID" value={receipt.orderId} mono />
            <Row label="Payment Intent" value={receipt.intentId} mono />
            <Row label="Method" value={receipt.gatewayMethod.replace(/_/g, ' ').toUpperCase()} />
            <Row label="Payment Route" value={receipt.effectiveRoute.replace(/_/g, ' ').toUpperCase()} />
            <Row label="Transaction Ref" value={receipt.gatewayTransactionId || 'Pending verification'} mono />
            <Row label="Wallet Contribution" value={`৳${receipt.walletAppliedBdt.toFixed(2)}`} />
            <Row label="Gateway Portion" value={`৳${receipt.remainingGatewayBdt.toFixed(2)}`} />
            <Row label="Webhook Verified" value={receipt.webhookVerified ? 'Yes (HMAC Verified)' : 'Internal / Pending'} />
            <Row label="Date" value={new Date(receipt.createdAtMs).toLocaleString()} />
          </div>

          {ledgerEntries.length > 0 && (
            <div className="space-y-1.5 rounded-2xl border border-slate-200 p-3 dark:border-[#2A3942]">
              <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Double-Entry Ledger References
              </div>
              {ledgerEntries.slice(0, 4).map((l) => (
                <div key={l.entryId} className="flex justify-between font-mono text-[10px] text-slate-500">
                  <span>{l.txType}</span>
                  <span>৳{l.amountBdt.toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 font-semibold dark:border-[#2A3942]"
            >
              <Share2 className="h-3.5 w-3.5" /> Share
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500"
            >
              <Download className="h-3.5 w-3.5" /> Download Receipt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string; mono?: boolean }> = ({ label, value, mono }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-slate-500 dark:text-[#8696A0]">{label}</span>
    <span className={`truncate font-semibold text-slate-900 dark:text-white ${mono ? 'font-mono text-[11px]' : ''}`}>
      {value}
    </span>
  </div>
);
