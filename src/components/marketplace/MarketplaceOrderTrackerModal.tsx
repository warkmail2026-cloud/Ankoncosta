import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import type { MarketplaceOrderStatus } from '../../types/marketplace';
import {
  fetchOrderTracking,
  requestBuyerReschedule,
  syncOrderCourier,
  type MarketplaceOrderTrackingResponse,
  type MarketplaceTrackedGroup,
} from '../../services/marketplaceService';

interface MarketplaceOrderTrackerModalProps {
  orderId: string;
  initialGroupId?: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const DARAZ_VERTICAL_STAGES: Array<{
  key: string;
  label: string;
  subtitle: string;
  match: MarketplaceOrderStatus[];
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: 'placed',
    label: 'Order Placed',
    subtitle: 'Your order has been received by NEXUS Marketplace.',
    match: ['pending_payment', 'payment_verification', 'pending'],
    icon: Clock,
  },
  {
    key: 'payment_confirmed',
    label: 'Payment Confirmed',
    subtitle: 'Payment verified in marketplace ledger (or COD confirmed).',
    match: [],
    icon: ShieldCheck,
  },
  {
    key: 'confirmed',
    label: 'Order Confirmed',
    subtitle: 'Order verified and confirmed by the seller.',
    match: ['confirmed'],
    icon: CheckCircle2,
  },
  {
    key: 'processing',
    label: 'Seller Processing',
    subtitle: 'Seller is preparing and quality-checking your item.',
    match: ['processing'],
    icon: Package,
  },
  {
    key: 'packed',
    label: 'Packed',
    subtitle: 'Item securely packed and sealed for dispatch.',
    match: ['packaging'],
    icon: PackageCheck,
  },
  {
    key: 'ready_to_ship',
    label: 'Ready to Ship',
    subtitle: 'Parcel labeled and awaiting courier pickup.',
    match: ['ready_to_ship'],
    icon: PackageCheck,
  },
  {
    key: 'pickup_scheduled',
    label: 'Pickup Scheduled',
    subtitle: 'Courier pickup scheduled from seller warehouse.',
    match: ['pickup_scheduled'],
    icon: Clock,
  },
  {
    key: 'picked_up',
    label: 'Picked Up by Courier',
    subtitle: 'Parcel collected by the courier partner.',
    match: ['picked_up', 'shipped'],
    icon: Truck,
  },
  {
    key: 'in_transit',
    label: 'In Transit',
    subtitle: 'Parcel is moving toward your city sorting hub.',
    match: ['in_transit'],
    icon: Truck,
  },
  {
    key: 'arrived_sorting_center',
    label: 'Arrived at Sorting Center',
    subtitle: 'Scanned at regional sorting facility.',
    match: ['arrived_sorting_center'],
    icon: Building2,
  },
  {
    key: 'departed_sorting_center',
    label: 'Departed Sorting Center',
    subtitle: 'Dispatched from sorting facility to destination hub.',
    match: ['departed_sorting_center'],
    icon: Truck,
  },
  {
    key: 'arrived_destination_hub',
    label: 'Arrived at Destination Hub',
    subtitle: 'Parcel reached your local delivery station.',
    match: ['arrived_destination_hub'],
    icon: MapPin,
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    subtitle: 'Delivery partner is on the way. Contact number unlocked below.',
    match: ['out_for_delivery'],
    icon: Navigation,
  },
  {
    key: 'delivered',
    label: 'Delivered',
    subtitle: 'Parcel successfully handed over and confirmed.',
    match: ['delivered'],
    icon: UserCheck,
  },
];

const EXCEPTION_STATUSES: MarketplaceOrderStatus[] = [
  'cancelled',
  'failed_delivery',
  'customer_unavailable',
  'rescheduled',
  'return_requested',
  'return_approved',
  'return_in_transit',
  'returned',
  'returned_to_seller',
  'refund_pending',
  'refunded',
  'disputed',
];

function isPaymentVerified(paymentStatus?: string): boolean {
  const s = (paymentStatus || '').toLowerCase();
  return s === 'paid' || s === 'collected' || s === 'verified' || s === 'partially_refunded' || s === 'refunded';
}

function resolveStageIndex(group: MarketplaceTrackedGroup, paymentStatus?: string): number {
  const direct = DARAZ_VERTICAL_STAGES.findIndex((s) => s.match.includes(group.status));
  if (direct >= 0) {
    // Only mark Payment Confirmed if payment is genuinely verified/paid/collected
    if (direct === 0 && isPaymentVerified(paymentStatus)) {
      return 1;
    }
    return direct;
  }
  // Fall back to highest reached stage from tracking events if currently on an exception status
  let best = isPaymentVerified(paymentStatus) ? 1 : 0;
  for (const ev of group.trackingEvents || []) {
    const idx = DARAZ_VERTICAL_STAGES.findIndex((s) => s.match.includes(ev.status));
    if (idx > best) best = idx;
  }
  return best;
}

function fmtDateTime(ms?: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const MarketplaceOrderTrackerModal: React.FC<MarketplaceOrderTrackerModalProps> = ({
  orderId,
  initialGroupId,
  onClose,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [data, setData] = useState<MarketplaceOrderTrackingResponse | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(initialGroupId || '');
  const [error, setError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleDateText, setRescheduleDateText] = useState('');
  const [rescheduleNote, setRescheduleNote] = useState('');
  const [rescheduleInstructions, setRescheduleInstructions] = useState('');
  const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOrderTracking(orderId);
      setData(res);
      if (!selectedGroupId && res.groups.length > 0) {
        setSelectedGroupId(initialGroupId || res.groups[0].groupId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shipment tracking.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const activeGroup: MarketplaceTrackedGroup | undefined =
    data?.groups.find((g) => g.groupId === selectedGroupId) || data?.groups[0];

  useEffect(() => {
    if (activeGroup) {
      setRescheduleInstructions(activeGroup.deliveryInstructions || '');
    }
  }, [activeGroup?.groupId, activeGroup?.deliveryInstructions]);

  const handleCopy = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value);
    onToast(`${label} copied.`);
  };

  const handleSyncCourier = async () => {
    if (!activeGroup) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await syncOrderCourier(orderId, activeGroup.groupId);
      setSyncMessage(res.message);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Courier sync unavailable.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || rescheduleSubmitting) return;
    if (!rescheduleDateText.trim() && !rescheduleNote.trim() && !rescheduleInstructions.trim()) {
      onToast('Enter a preferred delivery window, note, or delivery instructions.');
      return;
    }
    setRescheduleSubmitting(true);
    try {
      await requestBuyerReschedule(orderId, activeGroup.groupId, {
        preferredDateText: rescheduleDateText.trim() || undefined,
        note: rescheduleNote.trim() || undefined,
        deliveryInstructions: rescheduleInstructions.trim() || undefined,
      });
      onToast('Reschedule & delivery instructions saved.');
      setRescheduleDateText('');
      setRescheduleNote('');
      setRescheduleOpen(false);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit reschedule request.');
    } finally {
      setRescheduleSubmitting(false);
    }
  };

  const hasVerifiedGps = Boolean(
    activeGroup &&
      typeof activeGroup.latestLat === 'number' &&
      typeof activeGroup.latestLng === 'number'
  );

  const currentStageIdx = activeGroup ? resolveStageIndex(activeGroup, data?.paymentStatus) : -1;
  const paymentVerified = isPaymentVerified(data?.paymentStatus);
  const isExceptionStatus = Boolean(
    activeGroup && EXCEPTION_STATUSES.includes(activeGroup.status)
  );
  const isCourierApiSynced =
    activeGroup?.courierMode === 'api_live' ||
    activeGroup?.latestLocationSource === 'courier_api' ||
    Boolean(activeGroup?.trackingEvents?.some((ev) => ev.source === 'courier_api'));
  const canShowAgentContact = Boolean(
    activeGroup &&
      activeGroup.status === 'out_for_delivery' &&
      activeGroup.agentContactVisibleNow !== false
  );
  const agentWhatsappDigits = (
    activeGroup?.assignedDeliveryAgentWhatsapp ||
    activeGroup?.assignedDeliveryPartnerPhone ||
    ''
  ).replace(/\D/g, '');
  const hasAgentContactInfo = Boolean(
    activeGroup?.assignedDeliveryPartnerPhone || activeGroup?.assignedDeliveryAgentWhatsapp
  );
  const isTerminalOrClosedGroup = Boolean(
    activeGroup &&
      [
        'delivered',
        'failed_delivery',
        'cancelled',
        'returned',
        'returned_to_seller',
        'refunded',
      ].includes(activeGroup.status)
  );

  const stageEventMap = new Map<string, { timestampMs: number; note: string; location?: string }>();
  if (activeGroup) {
    for (const ev of activeGroup.trackingEvents || []) {
      const stage = DARAZ_VERTICAL_STAGES.find((s) => s.match.includes(ev.status));
      if (stage) {
        stageEventMap.set(stage.key, {
          timestampMs: ev.timestampMs,
          note: ev.note,
          location: ev.locationName || ev.location,
        });
      }
    }
    if (!stageEventMap.has('placed') && data?.createdAtMs) {
      stageEventMap.set('placed', {
        timestampMs: data.createdAtMs,
        note: 'Order created and awaiting seller confirmation.',
      });
    }
    if (paymentVerified && !stageEventMap.has('payment_confirmed')) {
      stageEventMap.set('payment_confirmed', {
        timestampMs: activeGroup.updatedAtMs || data?.createdAtMs || 0,
        note: `Payment verified (${(data?.paymentMethod || '').replace(/_/g, ' ').toUpperCase()} · ${data?.paymentStatus}).`,
      });
    }
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto ios-scroll bg-black/70 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#0B141A]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-[#F85606] to-[#FF8A00] px-5 py-4 text-white dark:border-[#24323B]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/20 backdrop-blur">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-[var(--font-display)] text-base font-extrabold">
                Track Delivery Progress
              </h2>
              <p className="font-mono text-[11px] text-orange-50">Order {orderId}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              aria-label="Refresh tracking"
              className="rounded-xl bg-white/15 p-2 text-white hover:bg-white/25"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close tracker"
              className="rounded-xl bg-white/15 p-2 text-white hover:bg-white/25"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto ios-scroll p-5 text-xs">
          {loading && !data ? (
            <div className="h-56 animate-pulse rounded-2xl bg-slate-100 dark:bg-[#111B21]" />
          ) : error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
              {error}
            </div>
          ) : activeGroup ? (
            <>
              {data && data.groups.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {data.groups.map((g, i) => (
                    <button
                      key={g.groupId}
                      type="button"
                      onClick={() => setSelectedGroupId(g.groupId)}
                      className={`rounded-xl border px-3 py-1.5 font-semibold transition ${
                        g.groupId === activeGroup.groupId
                          ? 'border-[#F85606] bg-[#F85606]/10 text-[#F85606]'
                          : 'border-slate-200 text-slate-600 dark:border-[#2A3942] dark:text-slate-300'
                      }`}
                    >
                      Package {i + 1}: {g.sellerStoreName}
                    </button>
                  ))}
                </div>
              )}

              {/* Order Summary Card */}
              <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="space-y-1">
                  <p className="text-[11px] text-slate-500">Current Stage</p>
                  <p className="text-sm font-extrabold uppercase text-[#F85606]">
                    {activeGroup.status.replace(/_/g, ' ')}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Seller: <strong className="text-slate-800 dark:text-slate-200">{activeGroup.sellerStoreName}</strong>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Delivery to: {data?.shippingSummary.area}, {data?.shippingSummary.city}, {data?.shippingSummary.division}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Courier</span>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {activeGroup.courierLogoUrl ? (
                        <img
                          src={activeGroup.courierLogoUrl}
                          alt={activeGroup.courierName || 'Courier'}
                          referrerPolicy="no-referrer"
                          className="h-5 w-5 rounded border border-slate-200 object-contain dark:border-[#2A3942]"
                        />
                      ) : (
                        <Truck className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      <span className="font-bold text-slate-900 dark:text-white">
                        {activeGroup.courierName || (activeGroup.deliveryMethod === 'nexus_delivery' ? 'NEXUS Delivery' : 'Seller Delivery')}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          isCourierApiSynced
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#25D366]'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {isCourierApiSynced ? 'API Live' : 'Manual Workflow'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Tracking #</span>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {activeGroup.trackingNumber ? (
                        <button
                          type="button"
                          onClick={() => handleCopy(activeGroup.trackingNumber || '', 'Tracking number')}
                          className="inline-flex items-center gap-1 font-mono font-bold text-[#F85606] hover:underline"
                        >
                          {activeGroup.trackingNumber} <Copy className="h-3 w-3" />
                        </button>
                      ) : (
                        <span className="text-slate-400">Pending dispatch</span>
                      )}
                      {activeGroup.trackingUrl && (
                        <a
                          href={activeGroup.trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 hover:border-[#F85606] dark:border-[#2A3942] dark:text-slate-200"
                        >
                          Courier Link <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Payment</span>
                    <span className="font-semibold uppercase text-slate-700 dark:text-slate-200">
                      {data?.paymentMethod.replace(/_/g, ' ')} · {data?.paymentStatus}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Est. Delivery</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {activeGroup.estimatedDeliveryMs ? new Date(activeGroup.estimatedDeliveryMs).toLocaleDateString() : 'To be confirmed'}
                    </span>
                  </div>
                  {(activeGroup.courierSupportPhone || activeGroup.courierSupportUrl) && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-slate-500">Courier Support</span>
                      <div className="flex flex-wrap items-center gap-2">
                        {activeGroup.courierSupportPhone && (
                          <a href={`tel:${activeGroup.courierSupportPhone}`} className="font-mono text-[10.5px] font-semibold text-emerald-700 hover:underline dark:text-[#25D366]">
                            {activeGroup.courierSupportPhone}
                          </a>
                        )}
                        {activeGroup.courierSupportUrl && (
                          <a href={activeGroup.courierSupportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#F85606] hover:underline">
                            Portal <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Delivery Agent Contact Privacy Card (Contact unlocked ONLY during Out for Delivery) */}
              {(activeGroup.assignedDeliveryPartnerName ||
                activeGroup.status === 'out_for_delivery' ||
                activeGroup.agentContactHiddenReason) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-[#25D366]/30 dark:bg-[#25D366]/10">
                  <div className="flex items-center gap-3">
                    {activeGroup.assignedDeliveryPartnerPhoto ? (
                      <img
                        src={activeGroup.assignedDeliveryPartnerPhoto}
                        alt={activeGroup.assignedDeliveryPartnerName || 'Delivery Agent'}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-xl border-2 border-[#25D366] object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#25D366]/20 text-emerald-700 dark:text-[#25D366]">
                        <UserCheck className="h-6 w-6" />
                      </div>
                    )}
                    <div>
                      <p className="inline-flex items-center gap-1 text-sm font-extrabold text-slate-900 dark:text-white">
                        {activeGroup.assignedDeliveryPartnerName || 'Assigned Delivery Agent'}
                        <BadgeCheck className="h-4 w-4 text-[#25D366]" />
                      </p>
                      {canShowAgentContact ? (
                        hasAgentContactInfo ? (
                          <p className="text-[11px] text-slate-700 dark:text-slate-200">
                            {activeGroup.assignedDeliveryPartnerPhone
                              ? `Mobile: ${activeGroup.assignedDeliveryPartnerPhone}`
                              : ''}
                            {activeGroup.assignedDeliveryPartnerPhone && activeGroup.assignedDeliveryAgentWhatsapp ? ' · ' : ''}
                            {activeGroup.assignedDeliveryAgentWhatsapp
                              ? `WhatsApp: ${activeGroup.assignedDeliveryAgentWhatsapp}`
                              : ''}
                          </p>
                        ) : (
                          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            Delivery agent contact information is currently unavailable.
                          </p>
                        )
                      ) : (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {activeGroup.agentContactHiddenReason ||
                            (isTerminalOrClosedGroup
                              ? 'Delivery agent contact is hidden after delivery completion or closure for privacy.'
                              : 'Delivery agent contact unlocks automatically once your parcel is Out for Delivery.')}
                        </p>
                      )}
                      {(activeGroup.deliveryAssignmentId || activeGroup.deliveryAssignmentNotes) && (
                        <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-[#8696A0]">
                          {activeGroup.deliveryAssignmentId ? `Assignment: ${activeGroup.deliveryAssignmentId}` : ''}
                          {activeGroup.deliveryAssignmentId && activeGroup.deliveryAssignmentNotes ? ' · ' : ''}
                          {activeGroup.deliveryAssignmentNotes || ''}
                        </p>
                      )}
                    </div>
                  </div>
                  {canShowAgentContact && hasAgentContactInfo && (
                    <div className="flex flex-wrap items-center gap-2">
                      {activeGroup.assignedDeliveryPartnerPhone && (
                        <a
                          href={`tel:${activeGroup.assignedDeliveryPartnerPhone}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-extrabold text-[#0B141A] shadow-sm hover:brightness-105"
                        >
                          <Phone className="h-4 w-4" /> Call Delivery Man
                        </a>
                      )}
                      {agentWhatsappDigits && (
                        <a
                          href={`https://wa.me/${agentWhatsappDigits}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#25D366]/60 bg-white px-3.5 py-2 text-xs font-extrabold text-emerald-800 hover:bg-emerald-50 dark:bg-[#0B141A] dark:text-[#25D366]"
                        >
                          <MessageCircle className="h-4 w-4" /> WhatsApp
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Return-to-Seller / Failed Delivery Banner */}
              {(activeGroup.returnToSellerReason ||
                ['failed_delivery', 'return_in_transit', 'returned_to_seller'].includes(activeGroup.status)) && (
                <div className="space-y-1 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200">
                  <p className="inline-flex items-center gap-1.5 font-extrabold">
                    <RotateCcw className="h-4 w-4 shrink-0" />
                    {activeGroup.status === 'returned_to_seller'
                      ? 'Parcel Returned to Seller'
                      : activeGroup.status === 'return_in_transit'
                        ? 'Parcel Returning to Seller'
                        : 'Delivery Failed — Review Attempts'}
                  </p>
                  {activeGroup.returnToSellerReason && (
                    <p className="text-[11px]">Reason: {activeGroup.returnToSellerReason}</p>
                  )}
                  {activeGroup.returnToSellerConfirmedAtMs && (
                    <p className="text-[10.5px] opacity-80">
                      Seller confirmed receipt on {fmtDateTime(activeGroup.returnToSellerConfirmedAtMs)}.
                    </p>
                  )}
                </div>
              )}

              {/* Exception Status Banner */}
              {isExceptionStatus && (
                <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                  <ShieldAlert className="h-5 w-5 shrink-0" />
                  <span>
                    Current status: <strong className="uppercase">{activeGroup.status.replace(/_/g, ' ')}</strong>. Check delivery attempts and tracking events below for the exact reason and next action.
                  </span>
                </div>
              )}

              {/* Delivery Attempts Log */}
              {(activeGroup.deliveryAttempts?.length || 0) > 0 && (
                <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
                      <AlertTriangle className="h-4 w-4 text-amber-500" /> Delivery Attempts ({activeGroup.deliveryAttempts?.length})
                    </p>
                    <span className="text-[10.5px] font-semibold text-slate-500">Exempt from buyer penalty</span>
                  </div>
                  <div className="space-y-2">
                    {activeGroup.deliveryAttempts!.map((att) => (
                      <div key={att.id} className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 dark:border-[#202C33] dark:bg-[#0B141A]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                            Attempt #{att.attemptNumber} · {att.reasonCategory.replace(/_/g, ' ').toUpperCase()}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                            {fmtDateTime(att.recordedAtMs)}
                          </span>
                        </div>
                        {att.notes && <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{att.notes}</p>}
                        {att.locationName && (
                          <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-slate-500">
                            <MapPin className="h-3 w-3" /> {att.locationName}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Buyer Reschedule & Updated Delivery Instructions */}
              {!isTerminalOrClosedGroup && (
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                        <Calendar className="h-4 w-4 text-[#F85606]" /> Reschedule / Delivery Instructions
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Need a different time slot or gate code? Update delivery instructions directly for the courier.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRescheduleOpen((v) => !v)}
                      className="rounded-lg border border-[#F85606]/50 px-3 py-1.5 text-[11px] font-bold text-[#F85606] hover:bg-[#F85606]/10"
                    >
                      {rescheduleOpen ? 'Close Form' : 'Request Reschedule'}
                    </button>
                  </div>

                  {activeGroup.deliveryInstructions && !rescheduleOpen && (
                    <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-700 dark:bg-[#0B141A] dark:text-slate-300">
                      Current Instructions: <strong>{activeGroup.deliveryInstructions}</strong>
                    </p>
                  )}

                  {(activeGroup.customerRescheduleRequests?.length || 0) > 0 && (
                    <div className="space-y-1.5">
                      {activeGroup.customerRescheduleRequests!.slice(-3).map((req) => (
                        <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] dark:bg-[#0B141A]">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {req.preferredDateText || 'Updated Instructions'}
                            </span>
                            {req.note && <span className="text-slate-500"> — {req.note}</span>}
                          </div>
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                            {fmtDateTime(req.requestedAtMs)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {rescheduleOpen && (
                    <form onSubmit={handleSubmitReschedule} className="space-y-2 pt-1">
                      <input
                        value={rescheduleDateText}
                        onChange={(e) => setRescheduleDateText(e.target.value)}
                        placeholder="Preferred date / time slot (e.g. Tomorrow 3–6 PM)"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                      />
                      <input
                        value={rescheduleInstructions}
                        onChange={(e) => setRescheduleInstructions(e.target.value)}
                        placeholder="Updated delivery instructions (e.g. Call on arrival, House 12 Gate B)"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                      />
                      <textarea
                        rows={2}
                        value={rescheduleNote}
                        onChange={(e) => setRescheduleNote(e.target.value)}
                        placeholder="Reason or availability note for courier..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                      />
                      <button
                        type="submit"
                        disabled={rescheduleSubmitting}
                        className="rounded-xl bg-[#F85606] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#E54500] disabled:opacity-50"
                      >
                        {rescheduleSubmitting ? 'Submitting...' : 'Save Reschedule Request'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Daraz-Style Visual Vertical Step-by-Step Progress Tracker */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="mb-4 flex items-center justify-between">
                  <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Step-by-Step Delivery Timeline
                  </p>
                  <span className="rounded-md bg-[#F85606]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#F85606] tabular-nums">
                    Stage {Math.min(currentStageIdx + 1, DARAZ_VERTICAL_STAGES.length)} / {DARAZ_VERTICAL_STAGES.length}
                  </span>
                </div>

                <ol className="relative space-y-0">
                  {DARAZ_VERTICAL_STAGES.map((stage, idx) => {
                    const isCodUnpaid = stage.key === 'payment_confirmed' && !paymentVerified && (data?.paymentMethod || '').toLowerCase() === 'cod';
                    const done =
                      stage.key === 'payment_confirmed'
                        ? paymentVerified
                        : currentStageIdx > idx || (currentStageIdx === idx && activeGroup.status === 'delivered');
                    const isCurrent =
                      stage.key === 'payment_confirmed'
                        ? !paymentVerified && currentStageIdx === idx && !isExceptionStatus
                        : currentStageIdx === idx && activeGroup.status !== 'delivered' && !isExceptionStatus;
                    const ev = stageEventMap.get(stage.key);
                    const isLast = idx === DARAZ_VERTICAL_STAGES.length - 1;
                    const Icon = stage.icon;
                    const stageLabel = isCodUnpaid ? 'COD — Pay on Delivery' : stage.label;
                    const stageNote =
                      ev?.note ||
                      (isCodUnpaid
                        ? 'Payment will be verified and marked paid once cash is collected on delivery.'
                        : stage.subtitle);

                    return (
                      <li key={stage.key} className="relative flex gap-3.5 pb-4 last:pb-0">
                        {!isLast && (
                          <span
                            className={`absolute left-[13px] top-7 h-[calc(100%-16px)] w-0.5 transition-colors ${
                              done ? 'bg-[#25D366]' : isCurrent ? 'bg-[#F85606]/50' : 'bg-slate-200 dark:bg-[#2A3942]'
                            }`}
                          />
                        )}
                        <div
                          className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition ${
                            done
                              ? 'border-[#25D366] bg-[#25D366] text-[#0B141A]'
                              : isCurrent
                              ? 'border-[#F85606] bg-[#F85606] text-white ring-4 ring-[#F85606]/25'
                              : 'border-slate-200 bg-slate-50 text-slate-400 dark:border-[#2A3942] dark:bg-[#0B141A]'
                          }`}
                        >
                          {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                        </div>

                        <div className="min-w-0 flex-1 pt-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p
                              className={`text-xs font-bold ${
                                isCurrent
                                  ? 'text-[#F85606]'
                                  : done
                                  ? 'text-slate-900 dark:text-white'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {stageLabel}
                              {isCurrent && (
                                <span className="ml-2 rounded bg-[#F85606]/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#F85606]">
                                  Current
                                </span>
                              )}
                            </p>
                            {ev && ev.timestampMs > 0 && (
                              <span className="font-mono text-[10px] text-slate-400">
                                {fmtDateTime(ev.timestampMs)}
                              </span>
                            )}
                          </div>
                          <p
                            className={`mt-0.5 text-[11px] ${
                              done || isCurrent ? 'text-slate-600 dark:text-slate-300' : 'text-slate-400 dark:text-slate-600'
                            }`}
                          >
                            {stageNote}
                          </p>
                          {ev?.location && (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-[#25D366]">
                              <MapPin className="h-3 w-3" /> {ev.location}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Delivery Confirmation Receipt (only after valid courier confirmation form) */}
              {activeGroup.deliveryConfirmation && (
                <div className="space-y-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-[#25D366]/30 dark:bg-[#25D366]/10">
                  <div className="flex items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 font-extrabold text-emerald-800 dark:text-[#25D366]">
                      <ShieldCheck className="h-4 w-4" /> Verified Delivery Confirmation
                    </p>
                    <span className="font-mono text-[10px] text-slate-500">
                      {fmtDateTime(activeGroup.deliveryConfirmation.deliveredAtMs)}
                    </span>
                  </div>
                  <div className="grid gap-1.5 text-[11px] sm:grid-cols-2">
                    <p>Received by: <strong>{activeGroup.deliveryConfirmation.customerName}</strong></p>
                    <p>Delivered by: <strong>{activeGroup.deliveryConfirmation.deliveredByName}</strong></p>
                    <p>
                      Payment:{' '}
                      <strong className="uppercase">
                        {activeGroup.deliveryConfirmation.paymentCollectionStatus.replace(/_/g, ' ')}
                        {activeGroup.deliveryConfirmation.codAmountBdt > 0
                          ? ` (৳${activeGroup.deliveryConfirmation.codAmountBdt})`
                          : ''}
                      </strong>
                    </p>
                    <p>
                      Verification:{' '}
                      <strong className="uppercase">
                        {activeGroup.deliveryConfirmation.proofType.replace(/_/g, ' ')}
                        {activeGroup.deliveryConfirmation.otpCodeMasked
                          ? ` · OTP ${activeGroup.deliveryConfirmation.otpCodeMasked}`
                          : ''}
                      </strong>
                    </p>
                  </div>
                  {activeGroup.deliveryConfirmation.deliveryNotes && (
                    <p className="rounded-xl bg-white/70 px-3 py-2 text-[11px] text-slate-700 dark:bg-[#0B141A]/60 dark:text-slate-200">
                      Note: {activeGroup.deliveryConfirmation.deliveryNotes}
                    </p>
                  )}
                  {activeGroup.deliveryConfirmation.proofPhotoUrl && (
                    <div>
                      <p className="mb-1 text-[10px] font-bold uppercase text-slate-500">Delivery Proof Photo</p>
                      <img
                        src={activeGroup.deliveryConfirmation.proofPhotoUrl}
                        alt="Verified delivery proof"
                        referrerPolicy="no-referrer"
                        className="max-h-44 rounded-xl border border-emerald-200 object-cover dark:border-[#25D366]/30"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Verified GPS / Courier Sync */}
              <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Navigation className={`h-4 w-4 ${activeGroup.liveLocationSharingActive ? 'text-[#25D366]' : 'text-slate-400'}`} />
                    <span className="font-bold text-slate-900 dark:text-white">Verified Location Status</span>
                  </div>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void handleSyncCourier()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-[#2A3942] dark:text-slate-200"
                  >
                    <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} /> Sync Courier API
                  </button>
                </div>

                {syncMessage && (
                  <p className="rounded-xl bg-slate-100 px-3 py-2 text-[11px] text-slate-600 dark:bg-[#0B141A] dark:text-slate-300">
                    {syncMessage}
                  </p>
                )}

                {hasVerifiedGps ? (
                  <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-[#25D366]/30 dark:bg-[#25D366]/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-emerald-800 dark:text-[#25D366]">
                        {activeGroup.liveLocationSharingActive ? 'Live GPS Active' : 'Last Verified GPS Coordinate'}
                      </span>
                      <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300">
                        {fmtDateTime(activeGroup.latestLocationAtMs)}
                      </span>
                    </div>
                    {activeGroup.latestLocationName && (
                      <p className="text-slate-800 dark:text-slate-200">
                        <MapPin className="mr-1 inline h-3.5 w-3.5 text-emerald-700 dark:text-[#25D366]" />
                        {activeGroup.latestLocationName}
                      </p>
                    )}
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${activeGroup.latestLat},${activeGroup.latestLng}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-1.5 text-[11px] font-bold text-[#0B141A]"
                    >
                      Open Location in Maps <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                ) : (
                  <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:bg-[#0B141A] dark:text-slate-400">
                    No live GPS coordinates active right now. Updates above show verified courier scan events only.
                  </p>
                )}
              </div>

              {/* Package Items */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
                <p className="mb-2 flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <Package className="h-4 w-4 text-[#F85606]" /> Items in This Package ({activeGroup.items.length})
                </p>
                <div className="space-y-2">
                  {activeGroup.items.map((item) => (
                    <div key={item.productId} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5 dark:bg-[#0B141A]">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {item.image && <img src={item.image} alt={item.name} referrerPolicy="no-referrer" className="h-10 w-10 rounded-lg object-cover" />}
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900 dark:text-white">{item.name}</p>
                          <p className="text-[10px] text-slate-500">Qty {item.quantity} · SKU {item.sku || '—'}</p>
                        </div>
                      </div>
                      <span className="shrink-0 font-bold tabular-nums text-slate-900 dark:text-white">৳{item.lineSubtotalBdt}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
