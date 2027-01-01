import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  ImagePlus,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Truck,
  Video,
} from 'lucide-react';
import type {
  MarketplaceCourierProviderStatus,
  MarketplaceCurrency,
  MarketplaceDeliveryPartner,
  MarketplaceRefundRecord,
  MarketplaceReturnRequest,
} from '../../types/marketplace';
import {
  compressMarketplaceImage,
  decideSellerReturn,
  fetchReturnOtp,
  fetchSellerReturns,
  formatMarketplacePrice,
  resendReturnOtp,
  scheduleSellerReturnPickup,
  submitSellerReturnInspection,
  updateSellerReturnPickupStatus,
} from '../../services/marketplaceService';
import { ReturnStatusBadge } from './BuyerReturnComponents';

interface SellerReturnsPanelProps {
  currency: MarketplaceCurrency;
  exchangeRate: number;
  onToast: (msg: string) => void;
}

export const SellerReturnsPanel: React.FC<SellerReturnsPanelProps> = ({
  currency,
  exchangeRate,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [returns, setReturns] = useState<Array<MarketplaceReturnRequest & { buyerPhoneMasked?: string }>>([]);
  const [refunds, setRefunds] = useState<MarketplaceRefundRecord[]>([]);
  const [partners, setPartners] = useState<MarketplaceDeliveryPartner[]>([]);
  const [couriers, setCouriers] = useState<MarketplaceCourierProviderStatus[]>([]);
  const [allowSelfPickup, setAllowSelfPickup] = useState(true);
  const [counts, setCounts] = useState({ requested: 0, inTransit: 0, awaitingInspection: 0, disputed: 0, completed: 0 });
  const [filter, setFilter] = useState<'all' | 'requested' | 'transit' | 'inspect' | 'disputed' | 'done'>('all');

  // Action states per return
  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});
  const [pickupMethod, setPickupMethod] = useState<Record<string, 'courier_partner' | 'seller_self'>>({});
  const [pickupProvider, setPickupProvider] = useState<Record<string, 'pathao' | 'steadfast' | 'redx' | 'manual'>>({});
  const [pickupPartnerId, setPickupPartnerId] = useState<Record<string, string>>({});
  const [riderName, setRiderName] = useState<Record<string, string>>({});
  const [riderPhone, setRiderPhone] = useState<Record<string, string>>({});
  const [otpInput, setOtpInput] = useState<Record<string, string>>({});
  const [statusNote, setStatusNote] = useState<Record<string, string>>({});
  const [receiptOtpMap, setReceiptOtpMap] = useState<Record<string, { code?: string; expiresAtMs?: number; channel?: string }>>({});

  // Inspection modal state
  const [inspectTarget, setInspectTarget] = useState<MarketplaceReturnRequest | null>(null);
  const [parcelCond, setParcelCond] = useState<'intact' | 'opened' | 'damaged' | 'missing_items'>('intact');
  const [productCond, setProductCond] = useState<'unused_original' | 'used_resellable' | 'defective_verified' | 'damaged_by_buyer' | 'wrong_item_returned'>('unused_original');
  const [missingAcc, setMissingAcc] = useState(false);
  const [missingAccNote, setMissingAccNote] = useState('');
  const [inspectPhotos, setInspectPhotos] = useState<string[]>([]);
  const [inspectNotes, setInspectNotes] = useState('');
  const [inspectDecision, setInspectDecision] = useState<'approve_refund' | 'partial_refund' | 'reject_escalate'>('approve_refund');
  const [inspectSubmitting, setInspectSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchSellerReturns();
      setReturns(res.returns || []);
      setRefunds(res.refunds || []);
      setPartners(res.deliveryPartners || []);
      setCouriers(res.courierProviders || []);
      setAllowSelfPickup(Boolean(res.allowSellerSelfPickup));
      setCounts(res.counts || { requested: 0, inTransit: 0, awaitingInspection: 0, disputed: 0, completed: 0 });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load store returns.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = returns.filter((r) => {
    if (filter === 'requested') return ['return_requested', 'under_review'].includes(r.status);
    if (filter === 'transit') return ['return_approved', 'pickup_scheduled', 'pickup_assigned', 'picked_up_from_buyer', 'return_in_transit', 'arrived_at_return_hub', 'out_for_return_delivery', 'pickup_failed', 'return_delivery_failed'].includes(r.status);
    if (filter === 'inspect') return ['returned', 'returned_to_seller', 'inspection_in_progress'].includes(r.status);
    if (filter === 'disputed') return ['dispute_opened', 'lost_parcel', 'damaged_during_return'].includes(r.status);
    if (filter === 'done') return ['approved_for_refund', 'refund_pending', 'refund_processing', 'refunded', 'return_closed', 'return_rejected'].includes(r.status);
    return true;
  });

  const viewReceiptOtp = async (returnId: string, doResend = false) => {
    try {
      const res = doResend ? await resendReturnOtp(returnId, 'return_receipt') : await fetchReturnOtp(returnId, 'return_receipt');
      setReceiptOtpMap((prev) => ({ ...prev, [returnId]: res.otp }));
      if (doResend) onToast('Seller receipt OTP refreshed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load receipt OTP.');
    }
  };

  const openInspection = (ret: MarketplaceReturnRequest) => {
    setInspectTarget(ret);
    setParcelCond('intact');
    setProductCond('unused_original');
    setMissingAcc(false);
    setMissingAccNote('');
    setInspectPhotos([]);
    setInspectNotes('');
    setInspectDecision('approve_refund');
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
            <RotateCcw className="h-4 w-4 text-amber-500" /> Return Requests &amp; Reverse Logistics
          </h3>
          <p className="text-[11px] text-slate-500">
            Approve returns, arrange reverse pickups, verify handover/receipt OTPs, and inspect returned parcels.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-bold dark:border-[#2A3942]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'all', label: `All (${returns.length})` },
            { id: 'requested', label: `Requested (${counts.requested})` },
            { id: 'transit', label: `Reverse Pickup (${counts.inTransit})` },
            { id: 'inspect', label: `Inspect (${counts.awaitingInspection})` },
            { id: 'disputed', label: `Exceptions (${counts.disputed})` },
            { id: 'done', label: `History (${counts.completed})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
              filter === tab.id
                ? 'bg-[#061812] text-white dark:bg-[#25D366] dark:text-[#061812]'
                : 'bg-white text-slate-600 border border-slate-200 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
          Loading store return requests...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
          No return requests match this filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ret) => {
            const m = pickupMethod[ret.returnId] || 'courier_partner';
            const prov = pickupProvider[ret.returnId] || 'manual';
            const receiptOtp = receiptOtpMap[ret.returnId];
            const linkedRefund = refunds.find((rf) => rf.returnId === ret.returnId || rf.refundId === ret.refundId);
            const canDecide = ['return_requested', 'under_review'].includes(ret.status);
            const canSchedulePickup = ['return_approved', 'pickup_failed', 'pickup_scheduled'].includes(ret.status);
            const canUpdateTransit = [
              'pickup_scheduled',
              'pickup_assigned',
              'picked_up_from_buyer',
              'return_in_transit',
              'arrived_at_return_hub',
              'out_for_return_delivery',
              'pickup_failed',
              'return_delivery_failed',
            ].includes(ret.status);
            const canInspect = ['returned', 'returned_to_seller', 'inspection_in_progress'].includes(ret.status);

            return (
              <div
                key={ret.returnId}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono font-extrabold text-slate-900 dark:text-white">
                      {ret.returnId} · {ret.orderId}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Buyer: <strong>{ret.buyerName}</strong> {ret.buyerPhoneMasked ? `(${ret.buyerPhoneMasked})` : ''} · {ret.reason}
                    </p>
                    <p className="text-[11px] font-bold text-emerald-700 dark:text-[#25D366]">
                      Requested: {formatMarketplacePrice(ret.requestedAmountBdt, currency, exchangeRate)}
                    </p>
                  </div>
                  <ReturnStatusBadge status={ret.status} />
                </div>

                {ret.description && (
                  <p className="rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-700 dark:bg-[#0B141A] dark:text-slate-300">
                    {ret.description}
                  </p>
                )}

                {/* Items */}
                {ret.items && ret.items.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {ret.items.map((it, i) => (
                      <span
                        key={i}
                        className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700 dark:bg-[#0B141A] dark:text-slate-300"
                      >
                        {it.name} × {it.returnQuantity}
                      </span>
                    ))}
                  </div>
                )}

                {/* Evidence */}
                {(ret.evidenceImages.length > 0 || ret.evidenceVideoUrl) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {ret.evidenceImages.map((img, i) => (
                      <a key={i} href={img} target="_blank" rel="noopener noreferrer">
                        <img src={img} alt="Buyer evidence" className="h-12 w-12 rounded-lg border border-slate-200 object-cover dark:border-[#2A3942]" />
                      </a>
                    ))}
                    {ret.evidenceVideoUrl && (
                      <a
                        href={ret.evidenceVideoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2.5 py-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-300"
                      >
                        <Video className="h-3.5 w-3.5" /> Unboxing Video
                      </a>
                    )}
                  </div>
                )}

                {/* Step 1: Approve / Reject */}
                {canDecide && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
                    <input
                      value={rejectReason[ret.returnId] || ''}
                      onChange={(e) => setRejectReason((prev) => ({ ...prev, [ret.returnId]: e.target.value }))}
                      placeholder="Approval note or mandatory rejection reason (min 5 chars)..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await decideSellerReturn(ret.returnId, {
                              decision: 'approve',
                              reason: rejectReason[ret.returnId]?.trim() || undefined,
                            });
                            onToast('Return approved. Arrange reverse pickup next.');
                            void load();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to approve return.');
                          }
                        }}
                        className="rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-extrabold text-[#0B141A]"
                      >
                        Approve Return
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await decideSellerReturn(ret.returnId, {
                              decision: 'under_review',
                              reason: rejectReason[ret.returnId]?.trim() || undefined,
                            });
                            onToast('Marked under review.');
                            void load();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Action failed.');
                          }
                        }}
                        className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300"
                      >
                        Under Review
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await decideSellerReturn(ret.returnId, {
                              decision: 'reject',
                              reason: rejectReason[ret.returnId]?.trim() || '',
                            });
                            onToast('Return rejected with reason logged.');
                            void load();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Rejection requires a mandatory reason.');
                          }
                        }}
                        className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-300"
                      >
                        Reject Return
                      </button>
                    </div>
                  </div>
                )}

                {/* Step 2: Reverse Pickup Scheduler */}
                {canSchedulePickup && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
                      <Truck className="h-3.5 w-3.5 text-[#25D366]" /> Schedule / Reschedule Reverse Pickup
                    </p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <select
                        value={m}
                        onChange={(e) =>
                          setPickupMethod((prev) => ({
                            ...prev,
                            [ret.returnId]: e.target.value as 'courier_partner' | 'seller_self',
                          }))
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                      >
                        <option value="courier_partner">Courier / Delivery Partner</option>
                        {allowSelfPickup && <option value="seller_self">Seller Self-Pickup</option>}
                      </select>

                      {m === 'courier_partner' ? (
                        <>
                          <select
                            value={prov}
                            onChange={(e) =>
                              setPickupProvider((prev) => ({
                                ...prev,
                                [ret.returnId]: e.target.value as 'pathao' | 'steadfast' | 'redx' | 'manual',
                              }))
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                          >
                            <option value="manual">Manual / Platform Rider</option>
                            {couriers.filter((c) => c.id !== 'manual').map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label} ({c.configured ? 'Live' : 'Manual'})
                              </option>
                            ))}
                          </select>
                          <select
                            value={pickupPartnerId[ret.returnId] || ''}
                            onChange={(e) =>
                              setPickupPartnerId((prev) => ({ ...prev, [ret.returnId]: e.target.value }))
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                          >
                            <option value="">Assign Platform Rider (Optional)</option>
                            {partners.map((p) => (
                              <option key={p.partnerId} value={p.partnerId}>
                                {p.name} ({p.phone})
                              </option>
                            ))}
                          </select>
                        </>
                      ) : (
                        <>
                          <input
                            value={riderName[ret.returnId] || ''}
                            onChange={(e) => setRiderName((prev) => ({ ...prev, [ret.returnId]: e.target.value }))}
                            placeholder="Pickup Person Name"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                          />
                          <input
                            value={riderPhone[ret.returnId] || ''}
                            onChange={(e) => setRiderPhone((prev) => ({ ...prev, [ret.returnId]: e.target.value }))}
                            placeholder="Pickup Phone Number"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                          />
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await scheduleSellerReturnPickup(ret.returnId, {
                            method: m,
                            courierProvider: m === 'courier_partner' ? prov : 'manual',
                            partnerId: m === 'courier_partner' ? pickupPartnerId[ret.returnId] || undefined : undefined,
                            riderName: m === 'seller_self' ? riderName[ret.returnId] : undefined,
                            riderPhone: m === 'seller_self' ? riderPhone[ret.returnId] : undefined,
                          });
                          onToast(
                            `Reverse pickup scheduled!${res.courierBooking?.trackingCode ? ` Tracking: ${res.courierBooking.trackingCode}` : ''}`
                          );
                          void load();
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Unable to schedule pickup.');
                        }
                      }}
                      className="rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-extrabold text-[#0B141A]"
                    >
                      Schedule Pickup &amp; Issue OTPs
                    </button>
                  </div>
                )}

                {/* Step 3: Tracking + OTP Confirmation + Seller Receipt OTP Viewer */}
                {canUpdateTransit && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        Reverse Tracking {ret.returnTrackingNumber ? `· ${ret.returnTrackingNumber}` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void viewReceiptOtp(ret.returnId, false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300"
                        >
                          <KeyRound className="h-3 w-3" /> My Receipt OTP
                        </button>
                        {receiptOtp?.code && (
                          <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-black text-amber-800 dark:text-amber-200">
                            {receiptOtp.code}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        value={otpInput[ret.returnId] || ''}
                        onChange={(e) =>
                          setOtpInput((prev) => ({
                            ...prev,
                            [ret.returnId]: e.target.value.replace(/\D/g, '').slice(0, 8),
                          }))
                        }
                        placeholder="OTP (Handover for Picked Up / Receipt for Returned)"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                      />
                      <input
                        value={statusNote[ret.returnId] || ''}
                        onChange={(e) => setStatusNote((prev) => ({ ...prev, [ret.returnId]: e.target.value }))}
                        placeholder="Scan note / failure reason"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['picked_up_from_buyer', 'Picked Up (OTP)'],
                          ['return_in_transit', 'In Transit'],
                          ['arrived_at_return_hub', 'At Hub'],
                          ['out_for_return_delivery', 'Out for Return'],
                          ['returned_to_seller', 'Confirm Receipt (OTP)'],
                          ['pickup_failed', 'Pickup Failed'],
                          ['return_delivery_failed', 'Delivery Failed'],
                          ['lost_parcel', 'Lost Parcel'],
                          ['damaged_during_return', 'Damaged'],
                        ] as const
                      ).map(([st, label]) => (
                        <button
                          key={st}
                          type="button"
                          onClick={async () => {
                            try {
                              await updateSellerReturnPickupStatus(ret.returnId, {
                                status: st,
                                note: statusNote[ret.returnId]?.trim() || undefined,
                                otpCode: otpInput[ret.returnId]?.trim() || undefined,
                              });
                              onToast(`Return status updated to ${label}.`);
                              void load();
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Status update failed.');
                            }
                          }}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${
                            ['lost_parcel', 'damaged_during_return', 'pickup_failed', 'return_delivery_failed'].includes(st)
                              ? 'border-rose-500/40 text-rose-600 dark:text-rose-300'
                              : 'border-[#25D366]/40 text-emerald-700 dark:text-[#25D366]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Step 4: Seller Inspection Trigger */}
                {canInspect && (
                  <button
                    type="button"
                    onClick={() => openInspection(ret)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-[11px] font-extrabold text-[#0B141A]"
                  >
                    <ClipboardCheck className="h-4 w-4" /> Submit Return Inspection Report
                  </button>
                )}

                {ret.inspectionReport && (
                  <div className="rounded-xl bg-emerald-500/10 p-2.5 text-[11px] text-emerald-800 dark:text-[#25D366]">
                    Inspected: <strong>{ret.inspectionReport.parcelCondition}</strong> /{' '}
                    <strong>{ret.inspectionReport.productCondition.replace(/_/g, ' ')}</strong> →{' '}
                    {ret.inspectionReport.decision.replace(/_/g, ' ')} ({ret.inspectionReport.notes})
                  </div>
                )}

                {linkedRefund && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] dark:bg-[#0B141A]">
                    <span>
                      Refund: <strong className="font-mono">{linkedRefund.refundId}</strong> ·{' '}
                      {formatMarketplacePrice(linkedRefund.amountBdt, currency, exchangeRate)}
                    </span>
                    <ReturnStatusBadge status={linkedRefund.status} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Inspection Modal */}
      {inspectTarget && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center overflow-y-auto ios-scroll bg-black/75 p-4">
          <div className="my-auto max-h-[92dvh] w-full max-w-lg space-y-3 overflow-y-auto ios-scroll rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-[#2A3942] dark:bg-[#111B21]">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
              <ClipboardCheck className="h-4 w-4 text-[#25D366]" /> Seller Inspection · {inspectTarget.returnId}
            </h3>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-bold">Parcel Condition</span>
                <select
                  value={parcelCond}
                  onChange={(e) => setParcelCond(e.target.value as typeof parcelCond)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]"
                >
                  <option value="intact">Intact</option>
                  <option value="opened">Opened</option>
                  <option value="damaged">Damaged</option>
                  <option value="missing_items">Missing Items</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-bold">Product Condition</span>
                <select
                  value={productCond}
                  onChange={(e) => setProductCond(e.target.value as typeof productCond)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]"
                >
                  <option value="unused_original">Unused / Original</option>
                  <option value="used_resellable">Used (Resellable)</option>
                  <option value="defective_verified">Defective Verified</option>
                  <option value="damaged_by_buyer">Damaged by Buyer</option>
                  <option value="wrong_item_returned">Wrong Item Returned</option>
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={missingAcc} onChange={(e) => setMissingAcc(e.target.checked)} />
              Missing accessories / tags / manuals
            </label>
            {missingAcc && (
              <input
                value={missingAccNote}
                onChange={(e) => setMissingAccNote(e.target.value)}
                placeholder="List missing items..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]"
              />
            )}

            <textarea
              rows={3}
              value={inspectNotes}
              onChange={(e) => setInspectNotes(e.target.value)}
              placeholder="Detailed inspection notes (required, min 5 characters)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]"
            />

            <div className="space-y-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-2 font-semibold dark:border-[#2A3942]">
                <ImagePlus className="h-4 w-4 text-[#25D366]" /> Inspection Photos ({inspectPhotos.length}/6)
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []).slice(0, 6 - inspectPhotos.length);
                    const encoded: string[] = [];
                    for (const f of files) {
                      try {
                        encoded.push(await compressMarketplaceImage(f, 900, 0.78));
                      } catch {
                        // ignore
                      }
                    }
                    setInspectPhotos((prev) => [...prev, ...encoded].slice(0, 6));
                  }}
                />
              </label>
              {inspectPhotos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {inspectPhotos.map((src, i) => (
                    <img key={i} src={src} alt="Inspection" className="h-12 w-12 rounded-lg object-cover" />
                  ))}
                </div>
              )}
            </div>

            <label className="block space-y-1">
              <span className="font-bold">Inspection Decision</span>
              <select
                value={inspectDecision}
                onChange={(e) => setInspectDecision(e.target.value as typeof inspectDecision)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]"
              >
                <option value="approve_refund">Approve Full Refund</option>
                <option value="partial_refund">Approve Partial Refund</option>
                <option value="reject_escalate">Reject &amp; Escalate Dispute to Admin</option>
              </select>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="rounded-xl px-4 py-2 font-semibold text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={inspectSubmitting || inspectNotes.trim().length < 5}
                onClick={async () => {
                  setInspectSubmitting(true);
                  try {
                    const res = await submitSellerReturnInspection(inspectTarget.returnId, {
                      parcelCondition: parcelCond,
                      productCondition: productCond,
                      missingAccessories: missingAcc,
                      missingAccessoriesNote: missingAccNote.trim() || undefined,
                      inspectionPhotos: inspectPhotos,
                      notes: inspectNotes.trim(),
                      decision: inspectDecision,
                    });
                    onToast(res.warning || 'Inspection report submitted!');
                    setInspectTarget(null);
                    void load();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to submit inspection.');
                  } finally {
                    setInspectSubmitting(false);
                  }
                }}
                className="rounded-xl bg-[#25D366] px-4 py-2 font-extrabold text-[#0B141A] disabled:opacity-50"
              >
                {inspectSubmitting ? 'Submitting...' : 'Submit Inspection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
