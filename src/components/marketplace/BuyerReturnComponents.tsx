import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ImagePlus,
  KeyRound,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Truck,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import type {
  MarketplaceCurrency,
  MarketplaceRefundRecord,
  MarketplaceReturnRequest,
  MarketplaceReturnStatus,
} from '../../types/marketplace';
import {
  compressMarketplaceImage,
  disputeReturnRequest,
  fetchMyReturns,
  fetchReturnEligibility,
  fetchReturnOtp,
  formatMarketplacePrice,
  requestOrderReturn,
  resendReturnOtp,
  type ReturnEligibilityResponse,
} from '../../services/marketplaceService';

const RETURN_REASONS = [
  'Damaged or defective item',
  'Wrong item delivered',
  'Missing accessories or parts',
  'Not as described',
  'Size or color mismatch',
  'Counterfeit or fake product',
  'Expired product',
  'Changed my mind',
];

const CORE_STEPS: Array<{ status: MarketplaceReturnStatus; label: string }> = [
  { status: 'return_requested', label: 'Requested' },
  { status: 'under_review', label: 'Review' },
  { status: 'return_approved', label: 'Approved' },
  { status: 'pickup_scheduled', label: 'Pickup Scheduled' },
  { status: 'picked_up_from_buyer', label: 'Picked Up' },
  { status: 'return_in_transit', label: 'In Transit' },
  { status: 'returned_to_seller', label: 'Returned' },
  { status: 'inspection_in_progress', label: 'Inspection' },
  { status: 'refund_processing', label: 'Refunding' },
  { status: 'refunded', label: 'Completed' },
];

const STATUS_INDEX_MAP: Record<string, number> = {
  return_requested: 0,
  under_review: 1,
  return_approved: 2,
  pickup_scheduled: 3,
  pickup_assigned: 3,
  picked_up_from_buyer: 4,
  return_in_transit: 5,
  arrived_at_return_hub: 5,
  out_for_return_delivery: 5,
  returned: 6,
  returned_to_seller: 6,
  inspection_in_progress: 7,
  approved_for_refund: 8,
  refund_pending: 8,
  refund_processing: 8,
  refunded: 9,
  return_closed: 9,
};

const EXCEPTION_STATUSES = new Set<string>([
  'return_rejected',
  'pickup_failed',
  'return_delivery_failed',
  'lost_parcel',
  'damaged_during_return',
  'dispute_opened',
]);

function formatStatusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const ReturnStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const isDone = status === 'refunded' || status === 'completed' || status === 'return_closed';
  const isErr = EXCEPTION_STATUSES.has(status) || status === 'failed' || status === 'rejected';
  const cls = isDone
    ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-[#25D366]'
    : isErr
    ? 'bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300'
    : 'bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-300';
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${cls}`}>
      {formatStatusLabel(status)}
    </span>
  );
};

interface BuyerReturnRequestModalProps {
  orderId: string;
  groupId: string;
  storeName: string;
  currency: MarketplaceCurrency;
  exchangeRate: number;
  onClose: () => void;
  onSubmitted: () => void;
  onToast: (msg: string) => void;
}

const WIZARD_STEPS = [
  { id: 1, label: 'Items' },
  { id: 2, label: 'Reason' },
  { id: 3, label: 'Method' },
  { id: 4, label: 'Review' },
] as const;

const REFUND_METHOD_OPTIONS = [
  { id: 'original_payment', label: 'Original Payment', hint: 'Refund to the method used at checkout' },
  { id: 'bkash', label: 'bKash Wallet', hint: 'Fast mobile wallet transfer' },
  { id: 'nagad', label: 'Nagad Wallet', hint: 'Fast mobile wallet transfer' },
  { id: 'rocket', label: 'Rocket Wallet', hint: 'Dutch-Bangla mobile wallet' },
  { id: 'bank_transfer', label: 'Bank Transfer', hint: 'Direct bank deposit (3–5 days)' },
] as const;

const RETURN_TIMELINE_PREVIEW = [
  { title: 'Request Submitted', sub: 'Confirmation sent instantly' },
  { title: 'Review & Approval', sub: 'Seller / admin checks within 24–48h' },
  { title: 'Pickup / Drop-off', sub: 'Handover parcel with OTP code' },
  { title: 'Quality Check', sub: 'Warehouse inspects returned item' },
  { title: 'Refund Processed', sub: 'Sent to your chosen account' },
] as const;

export const BuyerReturnRequestModal: React.FC<BuyerReturnRequestModalProps> = ({
  orderId,
  groupId,
  storeName,
  currency,
  exchangeRate,
  onClose,
  onSubmitted,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [elig, setElig] = useState<ReturnEligibilityResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [reason, setReason] = useState(RETURN_REASONS[0]);
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [handoverMethod, setHandoverMethod] = useState<'courier_pickup' | 'drop_off'>('courier_pickup');
  const [preferredMethod, setPreferredMethod] = useState('original_payment');
  const [preferredAccount, setPreferredAccount] = useState('');
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);

  const idempotencyKey = useMemo(
    () => `ret_${orderId}_${groupId}_${Date.now().toString(36)}`,
    [orderId, groupId]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    fetchReturnEligibility(orderId, groupId)
      .then((res) => {
        if (!active) return;
        setElig(res);
        const initQty: Record<string, number> = {};
        for (const it of res.items || []) {
          initQty[`${it.productId}::${it.variantLabel || ''}`] = it.orderedQty;
        }
        setSelectedQty(initQty);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to check return eligibility.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId, groupId]);

  const estimatedItemsSubtotal = useMemo(() => {
    if (!elig) return 0;
    return elig.items.reduce((sum, it) => {
      const k = `${it.productId}::${it.variantLabel || ''}`;
      const qty = Math.max(0, Math.min(it.orderedQty, selectedQty[k] ?? 0));
      return sum + qty * it.unitPriceBdt;
    }, 0);
  }, [elig, selectedQty]);

  const selectedItemsPayload = useMemo(() => {
    if (!elig) return [];
    return elig.items
      .map((it) => {
        const k = `${it.productId}::${it.variantLabel || ''}`;
        const quantity = Math.max(0, Math.min(it.orderedQty, selectedQty[k] ?? 0));
        return { productId: it.productId, variantLabel: it.variantLabel, quantity };
      })
      .filter((x) => x.quantity > 0);
  }, [elig, selectedQty]);

  const estimatedNetRefund = useMemo(() => {
    const fee = elig?.estimatedPickupFeeBdt || 0;
    return Math.max(0, estimatedItemsSubtotal - (handoverMethod === 'courier_pickup' ? fee : 0));
  }, [elig, estimatedItemsSubtotal, handoverMethod]);

  const handleVideoFile = (file: File) => {
    if (file.size > 3_200_000) {
      onToast('Video file is too large (max ~3MB upload, or paste an HTTPS video link).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:video/')) {
        setVideoUrl(reader.result);
        onToast('Video evidence attached.');
      } else {
        onToast('Unsupported video format.');
      }
    };
    reader.onerror = () => onToast('Failed to read video file.');
    reader.readAsDataURL(file);
  };

  const handleNextStep = () => {
    if (!elig?.eligible) return;
    if (step === 1) {
      if (selectedItemsPayload.length === 0) {
        onToast('Select at least one item and quantity to return.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (description.trim().length < 5) {
        onToast('Please describe the issue (at least 5 characters).');
        return;
      }
      if (elig.requiresVideoEvidence && !videoUrl.trim()) {
        onToast('Video unboxing evidence is required for this product category.');
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      if (preferredMethod !== 'original_payment' && preferredAccount.trim().length < 5) {
        onToast('Please enter your refund account or wallet number.');
        return;
      }
      setStep(4);
    }
  };

  const handleSubmit = async () => {
    if (!elig?.eligible) return;
    if (selectedItemsPayload.length === 0) {
      setStep(1);
      onToast('Select at least one item and quantity to return.');
      return;
    }
    if (description.trim().length < 5) {
      setStep(2);
      onToast('Please describe the issue (at least 5 characters).');
      return;
    }
    if (elig.requiresVideoEvidence && !videoUrl.trim()) {
      setStep(2);
      onToast('Video unboxing evidence is required for this product category.');
      return;
    }
    const methodLabel =
      handoverMethod === 'courier_pickup' ? 'Courier Doorstep Pickup' : 'Drop-off at Collection Point';
    const fullDescription = `${description.trim()}\n[Return Handover: ${methodLabel}]`;

    setSubmitting(true);
    try {
      const res = await requestOrderReturn(orderId, groupId, {
        reason,
        description: fullDescription,
        evidenceImages: photos,
        evidenceVideoUrl: videoUrl.trim() || undefined,
        items: selectedItemsPayload,
        preferredRefundMethod: preferredMethod,
        preferredRefundAccount: preferredAccount.trim() || undefined,
        idempotencyKey,
      });
      onToast(
        res.deduplicated
          ? `Return already submitted (${res.returnRequest.returnId}).`
          : `Return request ${res.returnRequest.returnId} submitted!`
      );
      onSubmitted();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit return request.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedRefundLabel =
    REFUND_METHOD_OPTIONS.find((m) => m.id === preferredMethod)?.label || 'Original Payment';

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/75 p-2.5 sm:p-4 backdrop-blur-[2px]">
      <div className="my-auto flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-xs shadow-2xl dark:border-[#2A3942] dark:bg-[#111B21]">
        {/* Header */}
        <div className="shrink-0 border-b border-slate-100 bg-gradient-to-r from-[#F85606] to-[#FF7A2F] px-4 py-3 text-white dark:border-[#202C33]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold">
                <RotateCcw className="h-4 w-4" /> Return &amp; Refund Request
              </h3>
              <p className="mt-0.5 text-[11px] text-white/85">
                {storeName} · <span className="font-mono">{orderId}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-white/15 p-1.5 text-white hover:bg-white/25"
              aria-label="Close return modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 4-Step Daraz Progress Stepper */}
          {!loading && elig && elig.eligible && (
            <div className="mt-3 flex items-center justify-between gap-1">
              {WIZARD_STEPS.map((ws, idx) => {
                const isDone = step > ws.id;
                const isActive = step === ws.id;
                return (
                  <React.Fragment key={ws.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (ws.id < step) setStep(ws.id);
                      }}
                      className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-[10.5px] font-bold transition ${
                        isActive
                          ? 'bg-white text-[#F85606] shadow-sm'
                          : isDone
                            ? 'bg-white/25 text-white'
                            : 'bg-white/10 text-white/70'
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full text-[9.5px] font-black ${
                          isActive
                            ? 'bg-[#F85606] text-white'
                            : isDone
                              ? 'bg-emerald-400 text-slate-900'
                              : 'bg-white/20 text-white'
                        }`}
                      >
                        {isDone ? <Check className="h-2.5 w-2.5" /> : ws.id}
                      </span>
                      <span className="hidden xs:inline sm:inline">{ws.label}</span>
                    </button>
                    {idx < WIZARD_STEPS.length - 1 && (
                      <div className={`h-0.5 flex-1 rounded-full ${isDone ? 'bg-emerald-300' : 'bg-white/25'}`} />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto ios-scroll p-4">
          {loading && (
            <div className="space-y-2 py-10 text-center text-slate-500">
              <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#F85606]" />
              <p className="font-medium">Checking return eligibility &amp; policy deadline...</p>
            </div>
          )}

          {!loading && loadError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-rose-700 dark:text-rose-300">
              {loadError}
            </div>
          )}

          {!loading && elig && !elig.eligible && (
            <div className="space-y-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-rose-700 dark:text-rose-300">
              <p className="flex items-center gap-1.5 font-bold">
                <ShieldAlert className="h-4 w-4" /> Not Eligible for Return
              </p>
              <p>{elig.reason || 'This package is outside the active return policy window.'}</p>
              {elig.hasOpenReturn && elig.openReturnId && (
                <p className="font-mono text-[11px]">Active Return ID: {elig.openReturnId}</p>
              )}
            </div>
          )}

          {!loading && elig && elig.eligible && (
            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div
                  key="step-1"
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -18 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-50/75 px-3 py-2 text-[11px] dark:bg-[#25D366]/10">
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-800 dark:text-[#25D366]">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Eligible ({elig.windowDays}-day return window)
                    </span>
                    {elig.deadlineAtMs > 0 && (
                      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                        <Clock className="h-3.5 w-3.5" /> Until {new Date(elig.deadlineAtMs).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      Step 1: Select items to return
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Choose one or more products and adjust the quantity.
                    </p>
                  </div>

                  <div className="space-y-2">
                    {elig.items.map((it) => {
                      const key = `${it.productId}::${it.variantLabel || ''}`;
                      const qty = selectedQty[key] ?? 0;
                      const checked = qty > 0;
                      return (
                        <div
                          key={key}
                          onClick={() => {
                            if (it.orderedQty === 1) {
                              setSelectedQty((prev) => ({ ...prev, [key]: checked ? 0 : 1 }));
                            }
                          }}
                          className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                            checked
                              ? 'border-[#F85606] bg-orange-50/60 shadow-xs dark:bg-[#F85606]/10'
                              : 'border-slate-200 bg-slate-50 opacity-75 dark:border-[#2A3942] dark:bg-[#0B141A]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setSelectedQty((prev) => ({ ...prev, [key]: e.target.checked ? it.orderedQty : 0 }))
                            }
                            className="h-4 w-4 accent-[#F85606]"
                          />
                          {it.imageUrl ? (
                            <img
                              src={it.imageUrl}
                              alt={it.name}
                              className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-[#2A3942]"
                            />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-500 dark:bg-[#202C33]">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-bold text-slate-900 dark:text-white">{it.name}</p>
                            <p className="mt-0.5 text-[10.5px] text-slate-500">
                              {it.variantLabel ? `${it.variantLabel} · ` : ''}
                              {formatMarketplacePrice(it.unitPriceBdt, currency, exchangeRate)} × {it.orderedQty}
                            </p>
                          </div>
                          {it.orderedQty > 1 && checked ? (
                            <select
                              value={qty}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setSelectedQty((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                              }
                              className="rounded-lg border border-[#F85606]/40 bg-white px-2 py-1 text-[11px] font-bold text-[#F85606] dark:bg-[#0B141A]"
                            >
                              {Array.from({ length: it.orderedQty }, (_, idx) => idx + 1).map((n) => (
                                <option key={n} value={n}>
                                  Qty {n}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="rounded-md bg-white px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-slate-700 shadow-xs dark:bg-[#202C33] dark:text-slate-200">
                              {qty}/{it.orderedQty}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-orange-200 bg-orange-50/70 px-3.5 py-2.5 dark:border-[#F85606]/30 dark:bg-[#F85606]/10">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">Estimated Items Refund</span>
                    <span className="text-sm font-black tabular-nums text-[#F85606]">
                      {formatMarketplacePrice(estimatedItemsSubtotal, currency, exchangeRate)}
                    </span>
                  </div>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="step-2"
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -18 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-3"
                >
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      Step 2: Choose return reason &amp; upload proof
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Clear photos help get your return approved faster.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {RETURN_REASONS.map((r) => {
                      const active = reason === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setReason(r)}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[11px] font-semibold transition ${
                            active
                              ? 'border-[#F85606] bg-orange-50 text-[#F85606] dark:bg-[#F85606]/15'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200'
                          }`}
                        >
                          <span className="leading-snug">{r}</span>
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              active ? 'border-[#F85606] bg-[#F85606] text-white' : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {active && <Check className="h-2.5 w-2.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      Issue Details <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={3}
                      placeholder="Describe what is wrong, damaged, or missing..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A]"
                    />
                  </div>

                  {/* Photo & Video Evidence */}
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
                    <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      Evidence Upload{' '}
                      {elig.requiresVideoEvidence ? (
                        <span className="text-rose-500">(Video Required)</span>
                      ) : (
                        <span className="font-normal text-slate-500">(Photos &amp; Optional Video)</span>
                      )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-[#F85606]/50 bg-white px-3 py-2 text-[11px] font-bold text-[#F85606] dark:bg-[#111B21]">
                        <ImagePlus className="h-3.5 w-3.5" /> Add Photos ({photos.length}/6)
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const files = Array.from(e.target.files || []).slice(0, 6 - photos.length);
                            const encoded: string[] = [];
                            for (const f of files) {
                              try {
                                encoded.push(await compressMarketplaceImage(f, 900, 0.78));
                              } catch {
                                // ignore unreadable file
                              }
                            }
                            setPhotos((prev) => [...prev, ...encoded].slice(0, 6));
                          }}
                        />
                      </label>

                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200">
                        <Video className="h-3.5 w-3.5 text-amber-500" /> {videoUrl ? 'Replace Video' : 'Attach Video'}
                        <input
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleVideoFile(f);
                          }}
                        />
                      </label>
                    </div>

                    <input
                      value={videoUrl.startsWith('data:') ? '' : videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="Or paste HTTPS unboxing video URL (optional)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#111B21]"
                    />

                    {photos.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {photos.map((src, i) => (
                          <div key={i} className="relative">
                            <img src={src} alt={`Evidence ${i + 1}`} className="h-12 w-12 rounded-lg border border-slate-200 object-cover dark:border-[#2A3942]" />
                            <button
                              type="button"
                              onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                              className="absolute -right-1 -top-1 rounded-full bg-rose-500 p-0.5 text-white"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {videoUrl && (
                      <div className="flex items-center justify-between rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-[#25D366]">
                        <span className="truncate font-semibold">
                          {videoUrl.startsWith('data:') ? 'Video file attached' : `Video URL: ${videoUrl}`}
                        </span>
                        <button type="button" onClick={() => setVideoUrl('')} className="ml-2 font-bold text-rose-500">
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div
                  key="step-3"
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -18 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-4"
                >
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      Step 3: Return handover &amp; refund method
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Choose how you want to return the parcel and receive your refund.
                    </p>
                  </div>

                  {/* Handover Method */}
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      How will you return the item?
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setHandoverMethod('courier_pickup')}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                          handoverMethod === 'courier_pickup'
                            ? 'border-[#F85606] bg-orange-50/70 dark:bg-[#F85606]/10'
                            : 'border-slate-200 bg-slate-50 dark:border-[#2A3942] dark:bg-[#0B141A]'
                        }`}
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F85606]/15 text-[#F85606]">
                          <Truck className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900 dark:text-white">Courier Pickup</p>
                          <p className="mt-0.5 text-[10.5px] text-slate-500">
                            Rider collects from your doorstep with OTP
                          </p>
                          {elig.estimatedPickupFeeBdt > 0 && (
                            <p className="mt-1 text-[10px] font-bold text-amber-600">
                              Fee: {formatMarketplacePrice(elig.estimatedPickupFeeBdt, currency, exchangeRate)}
                            </p>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setHandoverMethod('drop_off')}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                          handoverMethod === 'drop_off'
                            ? 'border-[#F85606] bg-orange-50/70 dark:bg-[#F85606]/10'
                            : 'border-slate-200 bg-slate-50 dark:border-[#2A3942] dark:bg-[#0B141A]'
                        }`}
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600">
                          <MapPin className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900 dark:text-white">Drop-off Point</p>
                          <p className="mt-0.5 text-[10.5px] text-slate-500">
                            Hand over at nearest collection hub
                          </p>
                          <p className="mt-1 text-[10px] font-bold text-emerald-600">Free handover</p>
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Refund Destination */}
                  <div className="space-y-2">
                    <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      <Wallet className="h-3.5 w-3.5" /> Preferred Refund Destination
                    </p>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {REFUND_METHOD_OPTIONS.map((m) => {
                        const active = preferredMethod === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setPreferredMethod(m.id)}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                              active
                                ? 'border-[#F85606] bg-orange-50/70 text-[#F85606] dark:bg-[#F85606]/10'
                                : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200'
                            }`}
                          >
                            <div>
                              <p className="text-[11px] font-bold">{m.label}</p>
                              <p className="text-[10px] opacity-75">{m.hint}</p>
                            </div>
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                active ? 'border-[#F85606] bg-[#F85606] text-white' : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {active && <Check className="h-2.5 w-2.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {preferredMethod !== 'original_payment' && (
                      <div className="pt-1">
                        <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          {selectedRefundLabel} Account / Wallet Number <span className="text-rose-500">*</span>
                        </label>
                        <input
                          value={preferredAccount}
                          onChange={(e) => setPreferredAccount(e.target.value)}
                          placeholder={preferredMethod === 'bank_transfer' ? 'Bank name, A/C number & branch' : 'e.g. 017XXXXXXXX'}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                      </div>
                    )}
                  </div>
                </motion.div>
              )}

              {step === 4 && (
                <motion.div
                  key="step-4"
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -18 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-3"
                >
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
                      <ClipboardCheck className="h-4 w-4 text-[#F85606]" /> Step 4: Review &amp; Submit
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Double-check your return details before confirming.
                    </p>
                  </div>

                  {/* Summary Card */}
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] dark:border-[#2A3942] dark:bg-[#0B141A]">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Items returning</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {selectedItemsPayload.reduce((sum, x) => sum + x.quantity, 0)} item(s)
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Reason</span>
                      <span className="text-right font-bold text-slate-900 dark:text-white">{reason}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Evidence</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {photos.length} photo(s){videoUrl ? ' + 1 video' : ''}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Return Method</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {handoverMethod === 'courier_pickup' ? 'Courier Doorstep Pickup' : 'Drop-off Point'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Refund To</span>
                      <span className="text-right font-bold text-slate-900 dark:text-white">
                        {selectedRefundLabel}
                        {preferredMethod !== 'original_payment' && preferredAccount ? ` (${preferredAccount})` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-2 dark:border-[#202C33]">
                      <span className="font-bold text-slate-700 dark:text-slate-200">Estimated Refund</span>
                      <span className="text-sm font-black tabular-nums text-[#F85606]">
                        {formatMarketplacePrice(estimatedNetRefund, currency, exchangeRate)}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Final refund is confirmed after quality inspection (coupons, taxes &amp; delivery fees checked).
                    </p>
                  </div>

                  {/* 5-Step Post-Submission Timeline Preview */}
                  <div className="rounded-xl border border-orange-200/80 bg-orange-50/50 p-3 dark:border-[#F85606]/25 dark:bg-[#F85606]/5">
                    <p className="mb-2 text-[10.5px] font-extrabold uppercase tracking-wide text-[#F85606]">
                      What happens next?
                    </p>
                    <ol className="space-y-1.5">
                      {RETURN_TIMELINE_PREVIEW.map((item, idx) => (
                        <li key={item.title} className="flex items-start gap-2.5 text-[11px]">
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-black ${
                              idx === 0 ? 'bg-[#F85606] text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-[#202C33] dark:text-slate-300 dark:ring-slate-600'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white">{item.title}</span>
                            <span className="ml-1.5 text-[10.5px] text-slate-500">— {item.sub}</span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>

        {/* Sticky Footer Navigation */}
        {!loading && elig && elig.eligible && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-white px-4 py-3 dark:border-[#202C33] dark:bg-[#111B21]">
            <button
              type="button"
              onClick={() => {
                if (step === 1) onClose();
                else setStep((prev) => (prev - 1) as 1 | 2 | 3 | 4);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-[#2A3942] dark:text-slate-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {step === 1 ? 'Cancel' : 'Back'}
            </button>

            {step < 4 ? (
              <button
                type="button"
                disabled={step === 1 && selectedItemsPayload.length === 0}
                onClick={handleNextStep}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F85606] px-5 py-2 text-xs font-extrabold text-white shadow-md shadow-orange-500/20 hover:bg-[#E04E05] disabled:opacity-50"
              >
                Continue <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting || selectedItemsPayload.length === 0}
                onClick={handleSubmit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F85606] to-[#FF7A2F] px-5 py-2 text-xs font-extrabold text-white shadow-md shadow-orange-500/25 hover:opacity-95 disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Return Request'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface BuyerMyReturnsSectionProps {
  currency: MarketplaceCurrency;
  exchangeRate: number;
  onToast: (msg: string) => void;
  refreshTrigger?: number;
}

export const BuyerMyReturnsSection: React.FC<BuyerMyReturnsSectionProps> = ({
  currency,
  exchangeRate,
  onToast,
  refreshTrigger,
}) => {
  const [loading, setLoading] = useState(true);
  const [returns, setReturns] = useState<MarketplaceReturnRequest[]>([]);
  const [refunds, setRefunds] = useState<MarketplaceRefundRecord[]>([]);
  const [otpMap, setOtpMap] = useState<Record<string, { code?: string; channel?: string; expiresAtMs?: number; verified?: boolean; locked?: boolean }>>({});
  const [disputeId, setDisputeId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchMyReturns();
      setReturns(res.returns || []);
      setRefunds(res.refunds || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load returns.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTrigger]);

  const revealOtp = async (returnId: string) => {
    try {
      const res = await fetchReturnOtp(returnId, 'return_handover');
      setOtpMap((prev) => ({ ...prev, [returnId]: res.otp }));
      if (!res.otp.active && !res.otp.verified) {
        onToast('No active handover OTP issued yet. It appears once pickup is scheduled.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to fetch handover OTP.');
    }
  };

  const handleResend = async (returnId: string) => {
    try {
      const res = await resendReturnOtp(returnId, 'return_handover');
      setOtpMap((prev) => ({ ...prev, [returnId]: res.otp }));
      onToast('A fresh handover OTP has been generated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to resend OTP.');
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
        Loading your returns &amp; refunds...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
          <RotateCcw className="h-4 w-4 text-amber-500" /> My Returns &amp; Refunds ({returns.length})
        </h3>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-slate-600 dark:border-[#2A3942] dark:text-slate-300"
        >
          <RefreshCw className="h-3 w-3" /> Refresh
        </button>
      </div>

      {returns.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
          You have not submitted any return requests yet.
        </div>
      ) : (
        <div className="space-y-3">
          {returns.map((ret) => {
            const linkedRefund = refunds.find((rf) => rf.returnId === ret.returnId || rf.refundId === ret.refundId);
            const activeIdx = STATUS_INDEX_MAP[ret.status] ?? -1;
            const isException = EXCEPTION_STATUSES.has(ret.status);
            const otp = otpMap[ret.returnId];
            const canShowOtp =
              ['pickup_scheduled', 'pickup_assigned', 'pickup_failed'].includes(ret.status) && !ret.handoverOtpVerified;
            const canDispute =
              ['return_rejected', 'damaged_during_return', 'lost_parcel'].includes(ret.status) ||
              ret.inspectionReport?.decision === 'reject_escalate';

            return (
              <div
                key={ret.returnId}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-extrabold text-slate-900 dark:text-white">
                      {ret.returnId} · <span className="text-slate-500">{ret.orderId}</span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {ret.sellerStoreName} · {ret.reason}
                    </p>
                  </div>
                  <ReturnStatusBadge status={ret.status} />
                </div>

                {/* Progress Stepper */}
                {!isException && activeIdx >= 0 && (
                  <div className="overflow-x-auto pb-1">
                    <div className="flex min-w-[540px] items-center gap-1">
                      {CORE_STEPS.map((st, idx) => {
                        const done = idx <= activeIdx;
                        return (
                          <div key={st.status} className="flex flex-1 flex-col items-center gap-1">
                            <div
                              className={`h-1.5 w-full rounded-full ${
                                done ? 'bg-[#25D366]' : 'bg-slate-200 dark:bg-[#2A3942]'
                              }`}
                            />
                            <span
                              className={`text-[9px] font-bold ${
                                done ? 'text-emerald-700 dark:text-[#25D366]' : 'text-slate-400'
                              }`}
                            >
                              {st.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isException && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div>
                      <p className="font-bold">{formatStatusLabel(ret.status)}</p>
                      <p>{ret.rejectionReason || ret.pickupFailedReason || ret.disputeReason || ret.adminNote || 'Check timeline below for details.'}</p>
                    </div>
                  </div>
                )}

                {/* Reverse Courier info */}
                {(ret.returnTrackingNumber || ret.returnCourierName) && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] dark:bg-[#0B141A]">
                    <Truck className="h-3.5 w-3.5 text-[#25D366]" />
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {ret.returnCourierName || 'Reverse Pickup'}
                    </span>
                    {ret.returnTrackingNumber && (
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {ret.returnTrackingNumber}
                      </span>
                    )}
                    {ret.returnCourierMode && (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold uppercase dark:bg-[#202C33]">
                        {ret.returnCourierMode.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>
                )}

                {/* Handover OTP */}
                {canShowOtp && (
                  <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-50/70 p-3 dark:bg-amber-500/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        <KeyRound className="h-3.5 w-3.5" /> Return Handover OTP (Share with pickup rider)
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void revealOtp(ret.returnId)}
                          className="rounded-lg bg-amber-500 px-2.5 py-1 text-[10px] font-extrabold text-[#0B141A]"
                        >
                          {otp?.code ? 'Refresh OTP' : 'View OTP'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResend(ret.returnId)}
                          className="rounded-lg border border-amber-500/40 px-2 py-1 text-[10px] font-bold text-amber-800 dark:text-amber-200"
                        >
                          Resend
                        </button>
                      </div>
                    </div>
                    {otp?.code && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-lg font-black tracking-[0.25em] text-slate-900 dark:text-white">
                          {otp.code}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {otp.expiresAtMs ? `Expires ${new Date(otp.expiresAtMs).toLocaleTimeString()}` : ''} · {otp.channel}
                        </span>
                      </div>
                    )}
                    {otp?.locked && (
                      <p className="text-[10px] font-bold text-rose-600">OTP locked due to too many wrong attempts. Tap Resend.</p>
                    )}
                  </div>
                )}

                {/* Refund Breakdown */}
                {(ret.refundBreakdown || linkedRefund) && (
                  <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-[11px] dark:bg-[#0B141A]">
                    <div className="flex items-center justify-between font-bold text-slate-800 dark:text-slate-100">
                      <span>Refund Summary</span>
                      {linkedRefund ? (
                        <ReturnStatusBadge status={linkedRefund.status} />
                      ) : (
                        <span className="text-[10px] text-slate-500">Estimated</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>Amount</span>
                      <span className="font-extrabold tabular-nums text-emerald-700 dark:text-[#25D366]">
                        {formatMarketplacePrice(
                          linkedRefund?.amountBdt ?? ret.refundBreakdown?.totalRefundBdt ?? ret.requestedAmountBdt,
                          currency,
                          exchangeRate
                        )}
                      </span>
                    </div>
                    {ret.refundBreakdown && (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-1 text-[10px] text-slate-500">
                        <span>Items: {formatMarketplacePrice(ret.refundBreakdown.itemsSubtotalBdt, currency, exchangeRate)}</span>
                        <span>Tax: {formatMarketplacePrice(ret.refundBreakdown.taxRefundBdt, currency, exchangeRate)}</span>
                        <span>Delivery: {formatMarketplacePrice(ret.refundBreakdown.deliveryFeeRefundBdt, currency, exchangeRate)}</span>
                        <span>Pickup Fee: -{formatMarketplacePrice(ret.refundBreakdown.returnPickupFeeDeductedBdt, currency, exchangeRate)}</span>
                      </div>
                    )}
                    {linkedRefund?.refundReference && (
                      <p className="font-mono text-[10px] text-slate-500">Ref: {linkedRefund.refundReference}</p>
                    )}
                  </div>
                )}

                {/* Evidence preview */}
                {(ret.evidenceImages.length > 0 || ret.evidenceVideoUrl) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {ret.evidenceImages.map((img, i) => (
                      <img key={i} src={img} alt="Evidence" className="h-11 w-11 rounded-lg border border-slate-200 object-cover dark:border-[#2A3942]" />
                    ))}
                    {ret.evidenceVideoUrl && (
                      <a
                        href={ret.evidenceVideoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 dark:border-[#2A3942] dark:text-slate-200"
                      >
                        <Video className="h-3 w-3 text-amber-500" /> View Video
                      </a>
                    )}
                  </div>
                )}

                {canDispute && (
                  <div className="space-y-2 border-t border-slate-100 pt-2 dark:border-[#202C33]">
                    {disputeId === ret.returnId ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          value={disputeReason}
                          onChange={(e) => setDisputeReason(e.target.value)}
                          placeholder="Explain why you are escalating to Admin..."
                          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await disputeReturnRequest(ret.returnId, disputeReason.trim());
                                onToast('Dispute escalated to Admin review.');
                                setDisputeId(null);
                                setDisputeReason('');
                                void load();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Unable to open dispute.');
                              }
                            }}
                            className="rounded-xl bg-rose-500 px-3 py-1.5 text-[11px] font-bold text-white"
                          >
                            Escalation Submit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDisputeId(null)}
                            className="rounded-xl px-2 py-1.5 text-[11px] text-slate-500"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDisputeId(ret.returnId)}
                        className="rounded-xl border border-rose-500/40 px-3 py-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-300"
                      >
                        Dispute / Escalate to Admin
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
