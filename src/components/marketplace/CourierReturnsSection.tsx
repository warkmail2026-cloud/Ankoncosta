import React, { useEffect, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import type { MarketplaceReturnRequest } from '../../types/marketplace';
import { fetchDeliveryReturns, updateDeliveryReturnStatus } from '../../services/marketplaceService';
import { ReturnStatusBadge } from './BuyerReturnComponents';

interface CourierReturnsSectionProps {
  onToast: (msg: string) => void;
}

const COURIER_RETURN_ACTIONS: Array<{ st: MarketplaceReturnRequest['status']; label: string; danger?: boolean }> = [
  { st: 'picked_up_from_buyer', label: 'Picked Up (Handover OTP)' },
  { st: 'return_in_transit', label: 'In Transit' },
  { st: 'arrived_at_return_hub', label: 'At Return Hub' },
  { st: 'out_for_return_delivery', label: 'Out for Seller Drop' },
  { st: 'returned_to_seller', label: 'Delivered to Seller (Receipt OTP)' },
  { st: 'pickup_failed', label: 'Pickup Failed', danger: true },
  { st: 'return_delivery_failed', label: 'Return Drop Failed', danger: true },
  { st: 'lost_parcel', label: 'Lost Parcel', danger: true },
  { st: 'damaged_during_return', label: 'Damaged', danger: true },
];

export const CourierReturnsSection: React.FC<CourierReturnsSectionProps> = ({ onToast }) => {
  const [loading, setLoading] = useState(true);
  const [returns, setReturns] = useState<
    Array<
      MarketplaceReturnRequest & {
        buyerPhone?: string;
        pickupAddressSummary?: string;
        sellerDropAddress?: string;
      }
    >
  >([]);
  const [otpMap, setOtpMap] = useState<Record<string, string>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchDeliveryReturns();
      setReturns(res.returns || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load assigned return pickups.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
        Loading assigned return pickups...
      </div>
    );
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
          <RotateCcw className="h-4 w-4 text-amber-500" /> Reverse Return Pickups ({returns.length})
        </h3>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-bold dark:border-[#2A3942]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {returns.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
          No reverse return pickups assigned to your courier account.
        </div>
      ) : (
        returns.map((ret) => {
          const isDone = ['returned_to_seller', 'refunded', 'return_closed', 'return_rejected'].includes(ret.status);
          return (
            <div
              key={ret.returnId}
              className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-mono font-extrabold text-slate-900 dark:text-white">
                    {ret.returnId} {ret.returnTrackingNumber ? `· ${ret.returnTrackingNumber}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Buyer: <strong>{ret.buyerName}</strong> {ret.buyerPhone ? `· ${ret.buyerPhone}` : ''} → Seller: <strong>{ret.sellerStoreName}</strong>
                  </p>
                  {ret.pickupAddressSummary && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">Pickup: {ret.pickupAddressSummary}</p>
                  )}
                  {ret.sellerDropAddress && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">Return To: {ret.sellerDropAddress}</p>
                  )}
                </div>
                <ReturnStatusBadge status={ret.status} />
              </div>

              {!isDone && (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      value={otpMap[ret.returnId] || ''}
                      onChange={(e) =>
                        setOtpMap((prev) => ({ ...prev, [ret.returnId]: e.target.value.replace(/\D/g, '').slice(0, 8) }))
                      }
                      placeholder="OTP (Buyer Handover / Seller Receipt)"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                    <input
                      value={noteMap[ret.returnId] || ''}
                      onChange={(e) => setNoteMap((prev) => ({ ...prev, [ret.returnId]: e.target.value }))}
                      placeholder="Location scan note / failure reason"
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COURIER_RETURN_ACTIONS.map((act) => (
                      <button
                        key={act.st}
                        type="button"
                        onClick={async () => {
                          try {
                            await updateDeliveryReturnStatus(ret.returnId, {
                              status: act.st,
                              otpCode: otpMap[ret.returnId]?.trim() || undefined,
                              note: noteMap[ret.returnId]?.trim() || undefined,
                            });
                            onToast(`Updated return to ${act.label}.`);
                            void load();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to update return status.');
                          }
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-bold ${
                          act.danger
                            ? 'border-rose-500/40 text-rose-600 dark:text-rose-300'
                            : 'border-[#25D366]/40 text-emerald-700 dark:text-[#25D366]'
                        }`}
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
