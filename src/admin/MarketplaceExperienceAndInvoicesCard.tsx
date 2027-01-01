import React, { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';
import type { MarketplaceConfig } from '../types/marketplace';
import {
  fetchAdminInvoices,
  type AdminInvoiceListRow,
} from '../services/marketplaceService';
import type { MarketplaceDocumentMode } from '../components/marketplace/MarketplaceInvoiceModal';

interface MarketplaceExperienceAndInvoicesCardProps {
  draftConfig: MarketplaceConfig;
  setDraftConfig: React.Dispatch<React.SetStateAction<MarketplaceConfig | null>>;
  onSaveConfig: (patch: Partial<MarketplaceConfig>) => Promise<void>;
  onOpenInvoice: (orderId: string, mode?: MarketplaceDocumentMode) => void;
  onVerifyOrder: (orderCode: string) => void;
}

export const MarketplaceExperienceAndInvoicesCard: React.FC<
  MarketplaceExperienceAndInvoicesCardProps
> = ({ draftConfig, setDraftConfig, onSaveConfig, onOpenInvoice, onVerifyOrder }) => {
  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [invoices, setInvoices] = useState<AdminInvoiceListRow[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [saving, setSaving] = useState(false);
  const [quickVerifyCode, setQuickVerifyCode] = useState('');

  const loadInvoices = useCallback(async (q = '') => {
    setLoadingInvoices(true);
    try {
      const res = await fetchAdminInvoices(q);
      setInvoices(res.invoices || []);
    } catch {
      setInvoices([]);
    } finally {
      setLoadingInvoices(false);
    }
  }, []);

  useEffect(() => {
    void loadInvoices('');
  }, [loadInvoices]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveConfig({
        entryIntroEnabled: draftConfig.entryIntroEnabled !== false,
        deliveryStoryEnabled: draftConfig.deliveryStoryEnabled !== false,
        invoiceBrandingTitle: draftConfig.invoiceBrandingTitle || 'NEXUS MARKETPLACE',
        invoiceBrandingSubtitle:
          draftConfig.invoiceBrandingSubtitle || 'Official Tax Invoice & Parcel Waybill',
        invoiceSupportContact:
          draftConfig.invoiceSupportContact || 'Support via NEXUS Marketplace Help Center',
        invoiceFooterNote:
          draftConfig.invoiceFooterNote ||
          'Thank you for shopping with NEXUS. Scan QR to verify order authenticity.',
        invoiceLayout: draftConfig.invoiceLayout || 'official_a4',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Entry Animation Intro & Delivery Story Showcase Controls */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-[#202C33] pb-2.5">
            <Sparkles className="h-4 w-4 text-[#F5D67B]" />
            <div>
              <h3 className="text-sm font-bold text-white">Entry Intro &amp; Delivery Story</h3>
              <p className="text-[11px] text-[#8696A0]">
                Control animated emerald &amp; gold storytelling live for shoppers.
              </p>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
            <input
              type="checkbox"
              checked={draftConfig.entryIntroEnabled !== false}
              onChange={(e) =>
                setDraftConfig((prev) =>
                  prev ? { ...prev, entryIntroEnabled: e.target.checked } : prev
                )
              }
              className="mt-0.5"
            />
            <div>
              <p className="font-bold text-white">Entry Animation Intro</p>
              <p className="text-[11px] text-[#8696A0]">
                Plays once per session when shoppers enter Marketplace (sound OFF by default, Skip always available).
              </p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
            <input
              type="checkbox"
              checked={draftConfig.deliveryStoryEnabled !== false}
              onChange={(e) =>
                setDraftConfig((prev) =>
                  prev ? { ...prev, deliveryStoryEnabled: e.target.checked } : prev
                )
              }
              className="mt-0.5"
            />
            <div>
              <p className="font-bold text-white">Homepage Delivery Story Showcase</p>
              <p className="text-[11px] text-[#8696A0]">
                Displays the animated 5-step shopping journey directly below the main hero banner.
              </p>
            </div>
          </label>

          <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
            <p className="mb-2 text-[11px] font-bold text-white">Quick Order Code Verifier</p>
            <div className="flex gap-2">
              <input
                value={quickVerifyCode}
                onChange={(e) => setQuickVerifyCode(e.target.value.toUpperCase())}
                placeholder="NX-20261231-000001"
                className="min-w-0 flex-1 rounded-lg border border-[#2A3942] bg-[#111B21] px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-[#D4AF37]"
              />
              <button
                type="button"
                onClick={() => {
                  if (quickVerifyCode.trim()) onVerifyOrder(quickVerifyCode.trim());
                }}
                disabled={!quickVerifyCode.trim()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#D4AF37] px-3 py-1.5 font-bold text-[#041A12] disabled:opacity-45"
              >
                <QrCode className="h-3.5 w-3.5" /> Verify
              </button>
            </div>
          </div>
        </div>

        {/* Official Waybill & Invoice Branding Settings */}
        <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#202C33] pb-2.5">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#32E36E]" />
              <div>
                <h3 className="text-sm font-bold text-white">Waybill &amp; Invoice Branding</h3>
                <p className="text-[11px] text-[#8696A0]">
                  Customize official order invoices, shipping labels, and thermal receipts.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-xl bg-[#32E36E] px-4 py-2 font-extrabold text-[#06281E] hover:bg-[#49EB7E] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[11px] text-[#8696A0]">Brand Header Title</span>
              <input
                value={draftConfig.invoiceBrandingTitle || ''}
                onChange={(e) =>
                  setDraftConfig((prev) =>
                    prev ? { ...prev, invoiceBrandingTitle: e.target.value } : prev
                  )
                }
                placeholder="NEXUS MARKETPLACE"
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#32E36E]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[#8696A0]">Document Layout</span>
              <select
                value={draftConfig.invoiceLayout || 'official_a4'}
                onChange={(e) =>
                  setDraftConfig((prev) =>
                    prev
                      ? {
                          ...prev,
                          invoiceLayout: e.target.value as 'official_a4' | 'compact_thermal',
                        }
                      : prev
                  )
                }
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#32E36E]"
              >
                <option value="official_a4">Official A4 Waybill</option>
                <option value="compact_thermal">Compact Thermal Label</option>
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] text-[#8696A0]">Subtitle</span>
              <input
                value={draftConfig.invoiceBrandingSubtitle || ''}
                onChange={(e) =>
                  setDraftConfig((prev) =>
                    prev ? { ...prev, invoiceBrandingSubtitle: e.target.value } : prev
                  )
                }
                placeholder="Official Tax Invoice & Parcel Waybill"
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#32E36E]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[#8696A0]">Support Contact</span>
              <input
                value={draftConfig.invoiceSupportContact || ''}
                onChange={(e) =>
                  setDraftConfig((prev) =>
                    prev ? { ...prev, invoiceSupportContact: e.target.value } : prev
                  )
                }
                placeholder="Support via NEXUS Marketplace Help Center"
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#32E36E]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[#8696A0]">Footer Note</span>
              <input
                value={draftConfig.invoiceFooterNote || ''}
                onChange={(e) =>
                  setDraftConfig((prev) =>
                    prev ? { ...prev, invoiceFooterNote: e.target.value } : prev
                  )
                }
                placeholder="Scan QR to verify order authenticity."
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#32E36E]"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Invoice History Table */}
      <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#202C33] pb-2.5">
          <div>
            <h3 className="text-sm font-bold text-white">
              Invoice &amp; Waybill History ({invoices.length})
            </h3>
            <p className="text-[11px] text-[#8696A0]">
              Reprint official QR invoices or shipping labels for any order.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadInvoices(invoiceQuery);
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8696A0]" />
                <input
                  value={invoiceQuery}
                  onChange={(e) => setInvoiceQuery(e.target.value)}
                  placeholder="Search NX-code, INV#, buyer..."
                  className="rounded-lg border border-[#2A3942] bg-[#0B141A] py-1.5 pl-8 pr-2.5 text-[11px] text-white outline-none focus:border-[#32E36E]"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg border border-[#2A3942] bg-[#0B141A] px-2.5 py-1.5 font-semibold text-white hover:border-[#32E36E]"
              >
                Search
              </button>
            </form>
            <button
              type="button"
              onClick={() => void loadInvoices(invoiceQuery)}
              aria-label="Refresh invoice history"
              className="rounded-lg border border-[#2A3942] bg-[#0B141A] p-1.5 text-white hover:border-[#32E36E]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingInvoices ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loadingInvoices ? (
          <div className="h-24 animate-pulse rounded-xl bg-[#0B141A]" />
        ) : invoices.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#2A3942] bg-[#0B141A] p-6 text-center text-[#8696A0]">
            No matching orders found yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11.5px]">
              <thead>
                <tr className="border-b border-[#202C33] text-[#8696A0]">
                  <th className="py-2 pr-3 font-semibold">Order Code</th>
                  <th className="py-2 px-2 font-semibold">Invoice #</th>
                  <th className="py-2 px-2 font-semibold">Buyer</th>
                  <th className="py-2 px-2 font-semibold text-right">Total</th>
                  <th className="py-2 px-2 font-semibold">Status</th>
                  <th className="py-2 pl-2 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((row) => (
                  <tr key={row.orderId} className="border-b border-[#202C33]/70">
                    <td className="py-2.5 pr-3 font-mono font-bold text-[#F5D67B]">
                      {row.orderCode}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[#CBD5E1]">{row.invoiceNumber}</td>
                    <td className="py-2.5 px-2 text-white">
                      {row.buyerName}{' '}
                      <span className="text-[10px] text-[#8696A0]">· {row.parcelCount} parcel(s)</span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-[#32E36E]">
                      ৳{row.grandTotalBdt.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2 capitalize text-[#CBD5E1]">
                      {row.status.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 pl-2">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(row.orderId, 'invoice')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2A3942] bg-[#0B141A] px-2 py-1 text-[10.5px] font-semibold text-white hover:border-[#32E36E]"
                        >
                          <Printer className="h-3 w-3" /> Invoice
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(row.orderId, 'shipping_label')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2A3942] bg-[#0B141A] px-2 py-1 text-[10.5px] font-semibold text-white hover:border-[#D4AF37]"
                        >
                          <Tag className="h-3 w-3" /> Label
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
