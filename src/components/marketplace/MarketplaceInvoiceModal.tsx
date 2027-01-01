import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Crown,
  Download,
  FileText,
  MapPin,
  Package,
  Printer,
  QrCode,
  Share2,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import type { MarketplaceInvoice } from '../../types/marketplace';
import { fetchOrderInvoice } from '../../services/marketplaceService';

export type MarketplaceDocumentMode = 'invoice' | 'packing_slip' | 'shipping_label';

interface MarketplaceInvoiceModalProps {
  orderId: string;
  groupId?: string;
  initialMode?: MarketplaceDocumentMode;
  onClose: () => void;
  onToast: (msg: string) => void;
  onTrackOrder?: (orderId: string, groupId?: string) => void;
  onVerifyOrder?: (orderCode: string) => void;
}

/** Deterministic crisp SVG barcode (visual Code-style bar pattern derived from tracking/order code). */
const WaybillBarcode: React.FC<{ value: string; height?: number }> = ({ value, height = 42 }) => {
  const bars = useMemo(() => {
    const clean = (value || 'NEXUS').toUpperCase();
    const out: Array<{ x: number; w: number }> = [];
    let x = 2;
    // Start guard
    out.push({ x, w: 2 });
    x += 4;
    out.push({ x, w: 1 });
    x += 3;
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i);
      const p1 = (code % 3) + 1;
      const g1 = ((code >> 2) % 2) + 1;
      const p2 = ((code >> 3) % 2) + 1;
      const g2 = ((code >> 4) % 2) + 1;
      out.push({ x, w: p1 });
      x += p1 + g1;
      out.push({ x, w: p2 });
      x += p2 + g2;
    }
    // End guard
    out.push({ x, w: 1 });
    x += 3;
    out.push({ x, w: 2 });
    x += 4;
    return { bars: out, totalWidth: x };
  }, [value]);

  return (
    <svg
      viewBox={`0 0 ${bars.totalWidth} ${height}`}
      className="h-10 w-full max-w-[260px]"
      role="img"
      aria-label={`Barcode ${value}`}
      preserveAspectRatio="none"
    >
      <rect x="0" y="0" width={bars.totalWidth} height={height} fill="#FFFFFF" />
      {bars.bars.map((b, idx) => (
        <rect key={idx} x={b.x} y="2" width={b.w} height={height - 4} fill="#041A12" />
      ))}
    </svg>
  );
};

function escapeHtml(raw: string | undefined | null): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const MarketplaceInvoiceModal: React.FC<MarketplaceInvoiceModalProps> = ({
  orderId,
  groupId,
  initialMode = 'invoice',
  onClose,
  onToast,
  onTrackOrder,
  onVerifyOrder,
}) => {
  const [mode, setMode] = useState<MarketplaceDocumentMode>(initialMode);
  const [loading, setLoading] = useState(true);
  const [invoice, setInvoice] = useState<MarketplaceInvoice | null>(null);
  const [scopedForSeller, setScopedForSeller] = useState(false);
  const [selectedParcelId, setSelectedParcelId] = useState<string>(groupId || 'all');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchOrderInvoice(orderId, groupId)
      .then((res) => {
        if (!active) return;
        setInvoice(res.invoice);
        setScopedForSeller(Boolean(res.scopedForSeller));
        setSelectedParcelId(groupId || 'all');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load invoice.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId, groupId]);

  const orderCode = invoice?.orderCode || invoice?.orderId || orderId;
  const verifyUrl = useMemo(() => {
    if (!invoice || typeof window === 'undefined') return '';
    const token = invoice.verificationToken;
    if (token) {
      return `${window.location.origin}/?verifyOrder=${encodeURIComponent(token)}`;
    }
    return `${window.location.origin}/?verifyOrder=${encodeURIComponent(orderCode)}`;
  }, [invoice, orderCode]);

  useEffect(() => {
    let active = true;
    if (!verifyUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(verifyUrl, {
      margin: 1,
      width: 176,
      errorCorrectionLevel: 'M',
      color: { dark: '#041A12', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [verifyUrl]);

  const parcels = invoice?.parcels || [];
  const activeParcel =
    selectedParcelId !== 'all'
      ? parcels.find((p) => p.groupId === selectedParcelId) || null
      : parcels.length === 1
        ? parcels[0]
        : null;

  const visibleItems = useMemo(() => {
    if (!invoice) return [];
    if (selectedParcelId === 'all') return invoice.items;
    return invoice.items.filter((it) => it.groupId === selectedParcelId);
  }, [invoice, selectedParcelId]);

  const visibleSubtotal = useMemo(() => {
    if (!invoice) return 0;
    if (selectedParcelId === 'all') return invoice.itemsSubtotalBdt;
    return visibleItems.reduce((s, it) => s + it.lineSubtotalBdt, 0);
  }, [invoice, selectedParcelId, visibleItems]);

  const visibleDeliveryFee = useMemo(() => {
    if (!invoice) return 0;
    if (selectedParcelId === 'all') return invoice.deliveryFeeTotalBdt;
    return activeParcel?.deliveryFeeBdt ?? 0;
  }, [invoice, selectedParcelId, activeParcel]);

  const codCollectAmount = useMemo(() => {
    if (!invoice || invoice.paymentMethod !== 'cod') return 0;
    if (selectedParcelId !== 'all' && activeParcel) return activeParcel.codCollectBdt;
    return invoice.grandTotalBdt;
  }, [invoice, selectedParcelId, activeParcel]);

  const branding = invoice?.branding || {
    title: 'NEXUS MARKETPLACE',
    subtitle: 'Official Tax Invoice & Parcel Waybill',
    supportContact: 'Support via NEXUS Marketplace Help Center',
    footerNote: 'Thank you for shopping with NEXUS. Scan QR to verify order authenticity.',
    layout: 'official_a4' as const,
  };

  const barcodeText = activeParcel?.trackingNumber || activeParcel?.shippingLabelCode || orderCode;
  const totalQty = visibleItems.reduce((s, it) => s + it.quantity, 0);
  const isThermal = branding.layout === 'compact_thermal';

  const handleShare = async () => {
    if (!invoice) return;
    const shareText = `${branding.title} — Order ${orderCode} (${invoice.invoiceNumber}) · Total ৳${invoice.grandTotalBdt.toLocaleString()}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${branding.title} · ${orderCode}`,
          text: shareText,
          url: verifyUrl || window.location.href,
        });
        return;
      }
    } catch {
      // User cancelled or share unavailable — fallback to copy
    }
    try {
      await navigator.clipboard.writeText(verifyUrl ? `${shareText}\nVerify: ${verifyUrl}` : shareText);
      onToast('Order verification link copied to clipboard.');
    } catch {
      onToast('Order code: ' + orderCode);
    }
  };

  const handleDownloadPrintableHtml = () => {
    if (!invoice) return;
    const rowsHtml = visibleItems
      .map(
        (it) => `<tr>
          <td>${escapeHtml(it.name)}<br><small style="color:#555">${escapeHtml(it.sellerStoreName)}${it.sku ? ` · SKU: ${escapeHtml(it.sku)}` : ''}</small></td>
          <td style="text-align:right">${it.quantity}</td>
          ${mode === 'invoice' ? `<td style="text-align:right">৳${it.unitPriceBdt.toLocaleString()}</td><td style="text-align:right"><strong>৳${it.lineSubtotalBdt.toLocaleString()}</strong></td>` : ''}
        </tr>`
      )
      .join('');

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(branding.title)} - ${escapeHtml(orderCode)}</title>
<style>
  body { font-family: Arial, sans-serif; color: #0b141a; margin: 24px; background: #fff; }
  .sheet { max-width: ${isThermal ? '340px' : '760px'}; margin: 0 auto; border: 1.5px solid #062b1e; border-radius: 10px; padding: 20px; }
  .top { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #062b1e; padding-bottom: 12px; }
  .brand { font-size: 20px; font-weight: 900; color: #062b1e; margin: 0; }
  .sub { font-size: 11px; color: #8c6d1f; text-transform: uppercase; letter-spacing: 0.08em; margin: 2px 0 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 14px; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
  th { border-bottom: 1.5px solid #062b1e; padding: 6px 4px; text-align: left; color: #062b1e; }
  td { border-bottom: 1px solid #e2e8f0; padding: 7px 4px; vertical-align: top; }
  .totals { margin-left: auto; max-width: 260px; margin-top: 14px; font-size: 12px; }
  .totals div { display: flex; justify-content: space-between; padding: 3px 0; }
  .grand { border-top: 2px solid #062b1e; padding-top: 6px !important; margin-top: 4px; font-size: 15px; font-weight: 900; color: #062b1e; }
  .foot { border-top: 1px solid #cbd5e1; margin-top: 18px; padding-top: 10px; text-align: center; font-size: 10px; color: #475569; }
  .qr { width: 104px; height: 104px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 3px; }
  @media print { body { margin: 0; } .sheet { border: none; } }
</style>
</head>
<body>
<div class="sheet">
  <div class="top">
    <div>
      <h1 class="brand">${escapeHtml(branding.title)}</h1>
      <p class="sub">${escapeHtml(branding.subtitle)} · ${escapeHtml(mode.replace(/_/g, ' ').toUpperCase())}</p>
      <p style="font-size:12px;margin:8px 0 0;font-family:monospace;"><strong>ORDER: ${escapeHtml(orderCode)}</strong><br/>INVOICE: ${escapeHtml(invoice.invoiceNumber)}<br/>DATE: ${escapeHtml(new Date(invoice.issuedAtMs).toLocaleString())}</p>
    </div>
    ${qrDataUrl ? `<div style="text-align:center"><img class="qr" src="${qrDataUrl}" alt="Order QR" /><div style="font-size:9px;color:#475569;margin-top:2px;">Scan to Verify</div></div>` : ''}
  </div>
  <div class="grid">
    <div>
      <strong style="font-size:10px;text-transform:uppercase;color:#64748b;">Ship To</strong><br/>
      <strong>${escapeHtml(invoice.shippingAddress.recipientName)}</strong><br/>
      ${escapeHtml(invoice.shippingAddress.phone)}<br/>
      ${escapeHtml(invoice.shippingAddress.streetAddress)}, ${escapeHtml(invoice.shippingAddress.area)}<br/>
      ${escapeHtml(invoice.shippingAddress.city)}, ${escapeHtml(invoice.shippingAddress.division)} ${escapeHtml(invoice.shippingAddress.postalCode || '')}
      ${invoice.deliveryInstructions ? `<br/><em style="color:#475569">Note: ${escapeHtml(invoice.deliveryInstructions)}</em>` : ''}
    </div>
    <div style="text-align:right">
      <strong style="font-size:10px;text-transform:uppercase;color:#64748b;">Payment &amp; Dispatch</strong><br/>
      <strong>${escapeHtml(invoice.paymentMethod.replace(/_/g, ' ').toUpperCase())}</strong> (${escapeHtml(invoice.paymentStatus.replace(/_/g, ' '))})<br/>
      ${activeParcel ? `Courier: ${escapeHtml(activeParcel.courierName || 'Pending')}<br/>Tracking: ${escapeHtml(barcodeText)}<br/>Seller: ${escapeHtml(activeParcel.sellerStoreName)}` : `Parcels: ${parcels.length || 1}`}
      ${invoice.paymentMethod === 'cod' ? `<br/><strong style="font-size:14px;color:#062b1e;">COD Collect: ৳${codCollectAmount.toLocaleString()}</strong>` : ''}
    </div>
  </div>
  <table>
    <thead><tr><th>Product</th><th style="text-align:right">Qty</th>${mode === 'invoice' ? '<th style="text-align:right">Unit Price</th><th style="text-align:right">Total</th>' : ''}</tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  ${mode === 'invoice' && selectedParcelId === 'all' ? `
  <div class="totals">
    <div><span>Subtotal</span><span>৳${invoice.itemsSubtotalBdt.toLocaleString()}</span></div>
    ${invoice.totalDiscountBdt > 0 ? `<div><span>Item Discount</span><span>-৳${invoice.totalDiscountBdt.toLocaleString()}</span></div>` : ''}
    ${invoice.couponDiscountBdt > 0 ? `<div><span>Voucher (${escapeHtml(invoice.couponCode || '')})</span><span>-৳${invoice.couponDiscountBdt.toLocaleString()}</span></div>` : ''}
    ${invoice.rewardDiscountBdt > 0 ? `<div><span>Rewards</span><span>-৳${invoice.rewardDiscountBdt.toLocaleString()}</span></div>` : ''}
    <div><span>Delivery Charge</span><span>৳${invoice.deliveryFeeTotalBdt.toLocaleString()}</span></div>
    ${invoice.taxAmountBdt > 0 ? `<div><span>Tax (${invoice.taxRatePercent}%)</span><span>৳${invoice.taxAmountBdt.toLocaleString()}</span></div>` : ''}
    <div class="grand"><span>Total Payable</span><span>৳${invoice.grandTotalBdt.toLocaleString()}</span></div>
  </div>` : ''}
  <div class="foot">${escapeHtml(branding.supportContact)}<br/>${escapeHtml(branding.footerNote)}</div>
</div>
</body></html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${orderCode}-${mode}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast('Printable waybill downloaded. Open it to Print or Save as PDF.');
  };

  return (
    <div className="fixed inset-0 z-[135] flex items-center justify-center overflow-y-auto ios-scroll bg-black/75 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/30 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#0B141A]">
        {/* Toolbar Header (hidden on print) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#062219] px-4 py-3 text-white print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'invoice', label: 'Invoice', icon: FileText },
              { id: 'packing_slip', label: 'Packing Slip', icon: Package },
              { id: 'shipping_label', label: 'Shipping Label', icon: Tag },
            ] as const).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMode(t.id)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                    mode === t.id
                      ? 'bg-[#D4AF37] text-[#041A12]'
                      : 'border border-white/15 bg-white/5 text-emerald-50 hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!invoice}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-45"
              title="Print or Save as PDF"
            >
              <Printer className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Print / PDF</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPrintableHtml}
              disabled={!invoice}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-45"
              title="Download printable invoice"
            >
              <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Download</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              disabled={!invoice}
              aria-label="Share invoice verification link"
              className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-white/15 bg-white/5 px-2.5 text-white hover:bg-white/10 disabled:opacity-45"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="inline-flex min-h-[36px] w-9 items-center justify-center rounded-lg border border-white/15 text-emerald-100 hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Multi-seller parcel switcher (if > 1 parcel and not locked to a single groupId) */}
        {!groupId && parcels.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2 text-[11px] print:hidden dark:border-[#24323B] dark:bg-[#111B21]">
            <span className="shrink-0 font-bold text-slate-500">Parcel:</span>
            <button
              type="button"
              onClick={() => setSelectedParcelId('all')}
              className={`shrink-0 rounded-lg px-2.5 py-1 font-bold transition ${
                selectedParcelId === 'all'
                  ? 'bg-[#062B1E] text-[#F5D67B]'
                  : 'border border-slate-300 bg-white text-slate-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-300'
              }`}
            >
              All ({parcels.length})
            </button>
            {parcels.map((p, i) => (
              <button
                key={p.groupId}
                type="button"
                onClick={() => setSelectedParcelId(p.groupId)}
                className={`shrink-0 rounded-lg px-2.5 py-1 font-bold transition ${
                  selectedParcelId === p.groupId
                    ? 'bg-[#062B1E] text-[#F5D67B]'
                    : 'border border-slate-300 bg-white text-slate-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-300'
                }`}
              >
                #{i + 1} · {p.sellerStoreName}
              </button>
            ))}
          </div>
        )}

        {/* Printable Document Body */}
        <div className="min-h-0 flex-1 overflow-y-auto ios-scroll bg-slate-100 p-4 text-xs text-slate-900 print:bg-white print:p-0 sm:p-5">
          {loading ? (
            <div className="mx-auto h-72 max-w-2xl animate-pulse rounded-2xl bg-slate-200" />
          ) : error ? (
            <div className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-700">
              {error}
            </div>
          ) : invoice ? (
            <div
              className={`mx-auto space-y-5 rounded-xl border-2 border-[#062B1E]/20 bg-white p-5 shadow-sm print:border-0 print:shadow-none ${
                isThermal ? 'max-w-sm' : 'max-w-2xl'
              }`}
            >
              {/* Branded Official Header + Real QR Code */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#062B1E] pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#062B1E] text-[#F5D67B]">
                      <Crown className="h-4.5 w-4.5 fill-[#D4AF37] text-[#D4AF37]" />
                    </div>
                    <div>
                      <p className="font-[var(--font-display)] text-lg font-black leading-none tracking-tight text-[#062B1E]">
                        {branding.title}
                      </p>
                      <p className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8C6D1F]">
                        {branding.subtitle}
                      </p>
                    </div>
                  </div>
                  <div className="pt-2 font-mono text-[11px] leading-relaxed text-slate-700">
                    <p>
                      <span className="text-slate-400">ORDER:</span>{' '}
                      <strong className="text-[13px] font-black text-[#062B1E]">{orderCode}</strong>
                    </p>
                    <p>
                      <span className="text-slate-400">INV #:</span> {invoice.invoiceNumber}
                      {scopedForSeller ? ' · Seller Copy' : ''}
                    </p>
                    <p>
                      <span className="text-slate-400">DATE:</span>{' '}
                      {new Date(invoice.issuedAtMs).toLocaleString()}
                    </p>
                  </div>
                </div>

                {/* Real Non-PII QR Code */}
                <div className="flex flex-col items-center rounded-lg border border-slate-200 bg-white p-2 text-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR verification code for order ${orderCode}`}
                      className="h-24 w-24"
                    />
                  ) : (
                    <div className="flex h-24 w-24 items-center justify-center bg-slate-100 text-slate-400">
                      <QrCode className="h-8 w-8" />
                    </div>
                  )}
                  <span className="mt-1 text-[9px] font-bold uppercase tracking-wider text-[#062B1E]">
                    Scan to Verify
                  </span>
                </div>
              </div>

              {/* Shipping Label Mode (Daraz-style Parcel Waybill) */}
              {mode === 'shipping_label' ? (
                <div className="space-y-4 rounded-xl border-2 border-dashed border-[#062B1E]/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                        Courier / Tracking
                      </p>
                      <p className="text-sm font-black text-[#062B1E]">
                        {activeParcel?.courierName || 'Authorized Courier'} ·{' '}
                        <span className="font-mono">{barcodeText}</span>
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#062B1E] px-3 py-1.5 text-right text-white">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-[#F5D67B]">
                        {invoice.paymentMethod === 'cod' ? 'Cash on Delivery' : 'Prepaid Parcel'}
                      </p>
                      <p className="font-mono text-base font-black leading-tight tabular-nums">
                        {invoice.paymentMethod === 'cod' ? `৳${codCollectAmount.toLocaleString()}` : 'PAID'}
                      </p>
                    </div>
                  </div>

                  {/* Tracking Barcode */}
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <WaybillBarcode value={barcodeText} />
                    <span className="font-mono text-[11px] font-bold tracking-[0.2em] text-[#062B1E]">
                      {barcodeText}
                    </span>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-0.5 text-xs">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Deliver To
                      </p>
                      <p className="text-sm font-black text-slate-900">
                        {invoice.shippingAddress.recipientName}
                      </p>
                      <p className="font-mono font-bold text-slate-800">
                        {invoice.shippingAddress.phone}
                      </p>
                      <p>{invoice.shippingAddress.streetAddress}</p>
                      <p>
                        {invoice.shippingAddress.area}, {invoice.shippingAddress.city},{' '}
                        {invoice.shippingAddress.division} {invoice.shippingAddress.postalCode || ''}
                      </p>
                      {invoice.deliveryInstructions && (
                        <p className="pt-1 text-[11px] italic text-slate-600">
                          Note: {invoice.deliveryInstructions}
                        </p>
                      )}
                    </div>
                    <div className="space-y-0.5 text-xs sm:text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        From Seller
                      </p>
                      <p className="font-bold text-slate-900">
                        {activeParcel?.sellerStoreName ||
                          visibleItems[0]?.sellerStoreName ||
                          branding.title}
                      </p>
                      {activeParcel?.sellerContactPublic && (
                        <p className="text-[11px] text-slate-600">{activeParcel.sellerContactPublic}</p>
                      )}
                      <p className="pt-1 font-mono text-[11px] text-slate-500">
                        Units: {totalQty} item(s)
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Customer & Dispatch Summary */}
                  <div className="grid gap-4 text-[11.5px] sm:grid-cols-2">
                    <div className="space-y-0.5">
                      <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <MapPin className="h-3 w-3" /> Billed &amp; Shipped To
                      </p>
                      <p className="font-bold text-slate-900">{invoice.shippingAddress.recipientName}</p>
                      <p className="font-mono text-slate-700">{invoice.shippingAddress.phone}</p>
                      {invoice.buyerEmail && <p className="text-slate-600">{invoice.buyerEmail}</p>}
                      <p>
                        {invoice.shippingAddress.streetAddress}, {invoice.shippingAddress.area}
                      </p>
                      <p>
                        {invoice.shippingAddress.city}, {invoice.shippingAddress.division}{' '}
                        {invoice.shippingAddress.postalCode || ''}
                      </p>
                      {invoice.deliveryInstructions && (
                        <p className="pt-0.5 text-[11px] italic text-slate-500">
                          Instructions: {invoice.deliveryInstructions}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1 sm:text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Payment &amp; Dispatch
                      </p>
                      <p className="font-bold uppercase text-slate-900">
                        {invoice.paymentMethod.replace(/_/g, ' ')} ·{' '}
                        <span className="capitalize text-emerald-700">
                          {invoice.paymentStatus.replace(/_/g, ' ')}
                        </span>
                      </p>
                      {invoice.paymentReference && (
                        <p className="font-mono text-[10px] text-slate-500">
                          Ref: {invoice.paymentReference}
                        </p>
                      )}
                      {activeParcel && (
                        <div className="pt-1 text-[11px] text-slate-700">
                          <p className="font-semibold">
                            {activeParcel.sellerStoreName}
                            {activeParcel.sellerContactPublic
                              ? ` · ${activeParcel.sellerContactPublic}`
                              : ''}
                          </p>
                          <p className="font-mono text-[10.5px] text-slate-500">
                            {activeParcel.courierName || 'Courier pending'} · {barcodeText}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Line Items Table with Product Thumbnails */}
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[11.5px]">
                      <thead>
                        <tr className="border-y border-[#062B1E]/25 bg-slate-50 text-[#062B1E]">
                          <th className="py-2 pl-2 pr-2 font-bold">Product</th>
                          <th className="py-2 px-2 font-bold">SKU</th>
                          <th className="py-2 px-2 text-right font-bold">Qty</th>
                          {mode === 'invoice' && (
                            <>
                              <th className="py-2 px-2 text-right font-bold">Unit</th>
                              <th className="py-2 pl-2 pr-2 text-right font-bold">Total</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleItems.map((item, idx) => (
                          <tr
                            key={`${item.groupId}_${item.productId}_${idx}`}
                            className="border-b border-slate-100"
                          >
                            <td className="py-2.5 pl-2 pr-2">
                              <div className="flex items-start gap-2.5">
                                {item.image ? (
                                  <img
                                    src={item.image}
                                    alt={item.name}
                                    className="h-10 w-10 shrink-0 rounded-md border border-slate-200 object-cover"
                                  />
                                ) : (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                                    <Package className="h-4 w-4" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900">{item.name}</p>
                                  <p className="text-[10px] text-slate-500">
                                    {item.sellerStoreName}
                                    {item.selectedVariants && Object.keys(item.selectedVariants).length > 0
                                      ? ` · ${Object.values(item.selectedVariants).join(', ')}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[10px] text-slate-600">
                              {item.sku || '—'}
                            </td>
                            <td className="py-2.5 px-2 text-right font-bold tabular-nums">
                              {item.quantity}
                            </td>
                            {mode === 'invoice' && (
                              <>
                                <td className="py-2.5 px-2 text-right tabular-nums">
                                  {item.unitOriginalPriceBdt > item.unitPriceBdt && (
                                    <span className="block text-[10px] text-slate-400 line-through">
                                      ৳{item.unitOriginalPriceBdt.toLocaleString()}
                                    </span>
                                  )}
                                  <span>৳{item.unitPriceBdt.toLocaleString()}</span>
                                </td>
                                <td className="py-2.5 pl-2 pr-2 text-right font-bold tabular-nums text-slate-900">
                                  ৳{item.lineSubtotalBdt.toLocaleString()}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Invoice Totals + Tracking Barcode */}
                  {mode === 'invoice' && (
                    <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-3">
                      <div className="space-y-1">
                        <WaybillBarcode value={barcodeText} height={36} />
                        <p className="font-mono text-[10px] tracking-[0.14em] text-slate-500">
                          {barcodeText}
                        </p>
                      </div>

                      <div className="ml-auto w-full max-w-xs space-y-1 text-right text-[11.5px]">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Items Subtotal</span>
                          <span className="tabular-nums">৳{visibleSubtotal.toLocaleString()}</span>
                        </div>
                        {selectedParcelId === 'all' && invoice.totalDiscountBdt > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Product Discounts</span>
                            <span className="tabular-nums">
                              -৳{invoice.totalDiscountBdt.toLocaleString()}
                            </span>
                          </div>
                        )}
                        {selectedParcelId === 'all' && invoice.couponDiscountBdt > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Voucher ({invoice.couponCode})</span>
                            <span className="tabular-nums">
                              -৳{invoice.couponDiscountBdt.toLocaleString()}
                            </span>
                          </div>
                        )}
                        {selectedParcelId === 'all' && invoice.rewardDiscountBdt > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Reward Points</span>
                            <span className="tabular-nums">
                              -৳{invoice.rewardDiscountBdt.toLocaleString()}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-slate-500">Delivery Charge</span>
                          <span className="tabular-nums">৳{visibleDeliveryFee.toLocaleString()}</span>
                        </div>
                        {selectedParcelId === 'all' && invoice.taxAmountBdt > 0 && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Tax ({invoice.taxRatePercent}%)</span>
                            <span className="tabular-nums">৳{invoice.taxAmountBdt.toLocaleString()}</span>
                          </div>
                        )}
                        <div className="flex justify-between border-t-2 border-[#062B1E] pt-1.5 text-sm font-black text-[#062B1E]">
                          <span>
                            {selectedParcelId === 'all' ? 'Total Payable' : 'Parcel Subtotal'}
                          </span>
                          <span className="tabular-nums">
                            ৳
                            {(selectedParcelId === 'all'
                              ? invoice.grandTotalBdt
                              : visibleSubtotal + visibleDeliveryFee
                            ).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Quick Interactive Actions (hidden on print) */}
              {(onVerifyOrder || onTrackOrder) && (
                <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 print:hidden">
                  {onVerifyOrder && (
                    <button
                      type="button"
                      onClick={() => onVerifyOrder(orderCode)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#062B1E]/25 px-3 text-xs font-bold text-[#062B1E] hover:bg-[#062B1E]/5"
                    >
                      <QrCode className="h-3.5 w-3.5" /> Verify QR / Code
                    </button>
                  )}
                  {onTrackOrder && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onTrackOrder(invoice.orderId, activeParcel?.groupId);
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#062B1E] px-3 text-xs font-bold text-[#F5D67B] hover:bg-[#0B3E2E]"
                    >
                      <Truck className="h-3.5 w-3.5" /> Track Order
                    </button>
                  )}
                </div>
              )}

              {/* Footer Branding */}
              <div className="space-y-0.5 border-t border-slate-200 pt-3 text-center text-[10px] text-slate-500">
                <p className="font-semibold text-slate-600">{branding.supportContact}</p>
                <p>{branding.footerNote}</p>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
