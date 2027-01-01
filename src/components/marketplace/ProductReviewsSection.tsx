import React, { useMemo, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  Film,
  Flag,
  Pencil,
  Star,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MarketplaceReview,
  MarketplaceReviewBreakdown,
  MarketplaceReviewSortFilter,
} from '../../types/marketplace';
import {
  deleteProductReview,
  markReviewHelpful,
  reportReviewFake,
  updateProductReview,
} from '../../services/marketplaceService';

interface ProductReviewsSectionProps {
  reviews: MarketplaceReview[];
  breakdown?: MarketplaceReviewBreakdown;
  soldCount?: number;
  currentUid?: string;
  activeFilter: MarketplaceReviewSortFilter;
  onFilterChange: (next: MarketplaceReviewSortFilter) => void;
  onReviewsChanged: (nextReviews: MarketplaceReview[]) => void;
  onRefreshProduct?: () => void;
  onToast: (msg: string) => void;
}

const FILTER_OPTIONS: Array<{ id: MarketplaceReviewSortFilter; label: string }> = [
  { id: 'relevant', label: 'Most Relevant' },
  { id: 'newest', label: 'Newest' },
  { id: 'highest', label: 'Highest Rating' },
  { id: 'lowest', label: 'Lowest Rating' },
  { id: 'with_photos', label: 'With Photos' },
  { id: 'with_videos', label: 'With Videos' },
];

export const ProductReviewsSection: React.FC<ProductReviewsSectionProps> = ({
  reviews,
  breakdown,
  soldCount = 0,
  currentUid,
  activeFilter,
  onFilterChange,
  onReviewsChanged,
  onRefreshProduct,
  onToast,
}) => {
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [editingReview, setEditingReview] = useState<MarketplaceReview | null>(null);
  const [editRating, setEditRating] = useState(5);
  const [editQuality, setEditQuality] = useState(5);
  const [editPackaging, setEditPackaging] = useState(5);
  const [editDelivery, setEditDelivery] = useState(5);
  const [editTitle, setEditTitle] = useState('');
  const [editComment, setEditComment] = useState('');
  const [editVideoUrl, setEditVideoUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [reportTarget, setReportTarget] = useState<MarketplaceReview | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const computedBreakdown = useMemo<MarketplaceReviewBreakdown>(() => {
    if (breakdown && breakdown.total >= reviews.length) return breakdown;
    const counts: { 5: number; 4: number; 3: number; 2: number; 1: number } = {
      5: 0,
      4: 0,
      3: 0,
      2: 0,
      1: 0,
    };
    let totalRating = 0;
    let qSum = 0;
    let pSum = 0;
    let dSum = 0;
    let subN = 0;
    for (const r of reviews) {
      const s = Math.max(1, Math.min(5, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5;
      counts[s] += 1;
      totalRating += r.rating;
      if (r.qualityRating || r.packagingRating || r.deliveryRating) {
        qSum += r.qualityRating || r.rating;
        pSum += r.packagingRating || r.rating;
        dSum += r.deliveryRating || r.rating;
        subN += 1;
      }
    }
    const n = reviews.length;
    return {
      total: n,
      average: n > 0 ? Math.round((totalRating / n) * 100) / 100 : 0,
      counts,
      subRatings: {
        qualityAvg: subN > 0 ? Math.round((qSum / subN) * 100) / 100 : 0,
        packagingAvg: subN > 0 ? Math.round((pSum / subN) * 100) / 100 : 0,
        deliveryAvg: subN > 0 ? Math.round((dSum / subN) * 100) / 100 : 0,
        count: subN,
      },
    };
  }, [breakdown, reviews]);

  const displayedReviews = useMemo(() => {
    let list = [...reviews];
    if (activeFilter === 'with_photos') {
      list = list.filter((r) => Array.isArray(r.photos) && r.photos.length > 0);
    } else if (activeFilter === 'with_videos') {
      list = list.filter((r) => Array.isArray(r.videos) && r.videos.length > 0);
    } else if (activeFilter === 'newest') {
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    } else if (activeFilter === 'highest') {
      list.sort((a, b) => b.rating - a.rating || b.createdAtMs - a.createdAtMs);
    } else if (activeFilter === 'lowest') {
      list.sort((a, b) => a.rating - b.rating || b.createdAtMs - a.createdAtMs);
    } else {
      list.sort((a, b) => {
        const sA = (a.helpfulCount || 0) * 3 + (a.photos?.length || 0) * 2 + (a.videos?.length || 0) * 3;
        const sB = (b.helpfulCount || 0) * 3 + (b.photos?.length || 0) * 2 + (b.videos?.length || 0) * 3;
        return sB - sA || b.createdAtMs - a.createdAtMs;
      });
    }
    return list;
  }, [activeFilter, reviews]);

  const openEditModal = (rev: MarketplaceReview) => {
    setEditingReview(rev);
    setEditRating(rev.rating);
    setEditQuality(rev.qualityRating || rev.rating);
    setEditPackaging(rev.packagingRating || rev.rating);
    setEditDelivery(rev.deliveryRating || rev.rating);
    setEditTitle(rev.title || '');
    setEditComment(rev.comment || '');
    setEditVideoUrl(rev.videos?.[0] || '');
  };

  return (
    <section
      aria-label="Ratings and Verified Customer Reviews"
      className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
          Ratings &amp; Verified Customer Reviews ({computedBreakdown.total})
        </h2>
        <span className="text-[11px] font-medium text-slate-500 dark:text-[#8696A0]">
          Only verified delivered buyers can submit or edit reviews
        </span>
      </div>

      {/* Rating Breakdown Summary */}
      <div className="mt-4 grid grid-cols-1 gap-5 rounded-2xl border border-slate-100 bg-slate-50/70 p-4 md:grid-cols-12 dark:border-[#202C33] dark:bg-[#0B141A]">
        <div className="flex flex-col justify-center md:col-span-4 md:border-r md:border-slate-200 md:pr-4 dark:md:border-[#202C33]">
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-4xl font-black tracking-tight text-slate-900 dark:text-white">
              {computedBreakdown.total > 0 ? computedBreakdown.average.toFixed(1) : '0.0'}
            </span>
            <span className="text-sm font-semibold text-slate-400">/ 5</span>
          </div>
          <div className="mt-1 flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <Star
                key={n}
                className={`h-4 w-4 ${
                  n <= Math.round(computedBreakdown.average)
                    ? 'fill-amber-400 text-amber-400'
                    : 'text-slate-300 dark:text-slate-600'
                }`}
              />
            ))}
          </div>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-[#8696A0] tabular-nums">
            {computedBreakdown.total} verified review{computedBreakdown.total === 1 ? '' : 's'}
            {soldCount > 0 ? ` · ${soldCount} sold` : ''}
          </p>

          {computedBreakdown.subRatings.count > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/80 pt-3 text-center dark:border-[#202C33]">
              <div>
                <p className="text-xs font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {computedBreakdown.subRatings.qualityAvg.toFixed(1)}★
                </p>
                <p className="text-[10px] text-slate-500">Quality</p>
              </div>
              <div>
                <p className="text-xs font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {computedBreakdown.subRatings.packagingAvg.toFixed(1)}★
                </p>
                <p className="text-[10px] text-slate-500">Packaging</p>
              </div>
              <div>
                <p className="text-xs font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {computedBreakdown.subRatings.deliveryAvg.toFixed(1)}★
                </p>
                <p className="text-[10px] text-slate-500">Delivery</p>
              </div>
            </div>
          )}
        </div>

        {/* 5★ to 1★ Distribution Bars */}
        <div className="flex flex-col justify-center space-y-2 md:col-span-8">
          {([5, 4, 3, 2, 1] as const).map((star) => {
            const count = computedBreakdown.counts[star] || 0;
            const pct = computedBreakdown.total > 0 ? Math.round((count / computedBreakdown.total) * 100) : 0;
            return (
              <div key={star} className="flex items-center gap-3 text-xs tabular-nums">
                <span className="flex w-10 shrink-0 items-center justify-end gap-0.5 font-semibold text-slate-700 dark:text-slate-300">
                  {star} <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                </span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-[#1D2A32]">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right text-[11px] font-semibold text-slate-500 dark:text-[#8696A0]">
                  {pct}% ({count})
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {FILTER_OPTIONS.map((f) => {
          const active = activeFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onFilterChange(f.id)}
              className={`shrink-0 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                active
                  ? 'border-[#F85606] bg-[#F85606] text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-300'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Reviews List */}
      {displayedReviews.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-[#24323B] dark:text-[#8696A0]">
          {reviews.length === 0
            ? 'No verified reviews yet. Be the first buyer to review after delivery.'
            : 'No reviews match this filter yet.'}
        </div>
      ) : (
        <div className="mt-4 divide-y divide-slate-100 dark:divide-[#202C33]">
          {displayedReviews.map((rev) => {
            const isOwner = Boolean(currentUid && rev.buyerUid === currentUid);
            const initials = (rev.buyerName || 'B').slice(0, 2).toUpperCase();
            return (
              <article key={rev.id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {rev.buyerAvatar ? (
                      <img
                        src={rev.buyerAvatar}
                        alt={rev.buyerName}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 shrink-0 rounded-full object-cover border border-slate-200 dark:border-[#2A3942]"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-extrabold text-emerald-700 dark:text-[#25D366]">
                        {initials}
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">{rev.buyerName}</span>
                        {rev.verifiedPurchase && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-[#25D366]">
                            <BadgeCheck className="h-3 w-3" /> Verified Purchase
                          </span>
                        )}
                        {rev.edited && (
                          <span className="text-[10px] text-slate-400">(Edited)</span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <div className="flex">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={`h-3.5 w-3.5 ${
                                n <= rev.rating
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            />
                          ))}
                        </div>
                        {(rev.qualityRating || rev.packagingRating || rev.deliveryRating) && (
                          <span className="text-[10px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                            {rev.qualityRating ? `Quality ${rev.qualityRating}★` : ''}
                            {rev.packagingRating ? ` · Packaging ${rev.packagingRating}★` : ''}
                            {rev.deliveryRating ? ` · Delivery ${rev.deliveryRating}★` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {new Date(rev.updatedAtMs || rev.createdAtMs).toLocaleDateString()}
                  </span>
                </div>

                {rev.title && (
                  <p className="mt-2 text-xs font-bold text-slate-800 dark:text-slate-100">{rev.title}</p>
                )}
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {rev.comment}
                </p>

                {/* Photo & Video Attachments */}
                {((rev.photos && rev.photos.length > 0) || (rev.videos && rev.videos.length > 0)) && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {(rev.photos || []).map((p, idx) => (
                      <button
                        key={`ph_${idx}`}
                        type="button"
                        onClick={() => setLightboxImage(p)}
                        className="group relative overflow-hidden rounded-xl border border-slate-200 dark:border-[#2A3942]"
                      >
                        <img
                          src={p}
                          alt="Customer review photo"
                          referrerPolicy="no-referrer"
                          className="h-16 w-16 object-cover transition-transform group-hover:scale-105"
                        />
                        <Camera className="pointer-events-none absolute bottom-1 right-1 h-3 w-3 text-white drop-shadow" />
                      </button>
                    ))}
                    {(rev.videos || []).map((vUrl, idx) => {
                      const isDirectMedia =
                        vUrl.startsWith('data:video/') || /\.(mp4|webm|mov)(\?|$)/i.test(vUrl);
                      return isDirectMedia ? (
                        <video
                          key={`vid_${idx}`}
                          src={vUrl}
                          controls
                          preload="metadata"
                          className="h-24 w-40 rounded-xl border border-slate-200 bg-black object-cover dark:border-[#2A3942]"
                        />
                      ) : (
                        <a
                          key={`vid_${idx}`}
                          href={vUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-16 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-bold text-[#F85606] hover:bg-orange-50 dark:border-[#2A3942] dark:bg-[#0B141A]"
                        >
                          <Film className="h-4 w-4" /> Watch Review Video
                        </a>
                      );
                    })}
                  </div>
                )}

                {rev.sellerReply && (
                  <div className="mt-2.5 rounded-xl border border-orange-200/80 bg-orange-50/70 px-3.5 py-2.5 text-xs dark:border-[#F85606]/30 dark:bg-[#F85606]/10">
                    <p className="text-[11px] font-extrabold text-[#F85606]">Seller Response</p>
                    <p className="mt-0.5 text-slate-700 dark:text-slate-200">{rev.sellerReply}</p>
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await markReviewHelpful(rev.id).catch(() => null);
                      if (res) {
                        onReviewsChanged(
                          reviews.map((x) =>
                            x.id === rev.id ? { ...x, helpfulCount: res.helpfulCount } : x
                          )
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 font-medium hover:text-[#25D366]"
                  >
                    <ThumbsUp className="h-3 w-3" /> Helpful ({rev.helpfulCount})
                  </button>

                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(rev)}
                        className="inline-flex items-center gap-1 font-semibold text-sky-600 hover:underline dark:text-sky-400"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteProductReview(rev.id);
                            onReviewsChanged(reviews.filter((x) => x.id !== rev.id));
                            onRefreshProduct?.();
                            onToast('Your review was removed.');
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to delete review.');
                          }
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-rose-500 hover:underline"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    </>
                  )}

                  {!isOwner && (
                    <button
                      type="button"
                      onClick={() => {
                        setReportReason('');
                        setReportTarget(rev);
                      }}
                      className="inline-flex items-center gap-1 hover:text-rose-500"
                    >
                      <Flag className="h-3 w-3" /> Report
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full review image"
            className="max-h-[85vh] max-w-full rounded-2xl object-contain"
          />
        </div>
      )}

      {/* Edit Review Modal */}
      {editingReview && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center overflow-y-auto ios-scroll bg-black/65 p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Edit Verified Review</h3>
              <button type="button" onClick={() => setEditingReview(null)} className="rounded-lg p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-[#0B141A]">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Overall Rating</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" onClick={() => setEditRating(n)}>
                      <Star className={`h-5 w-5 ${n <= editRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                    </button>
                  ))}
                </div>
              </div>
              {(
                [
                  ['Product Quality', editQuality, setEditQuality],
                  ['Packaging', editPackaging, setEditPackaging],
                  ['Delivery Experience', editDelivery, setEditDelivery],
                ] as const
              ).map(([label, val, setter]) => (
                <div key={label} className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>{label}</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" onClick={() => setter(n)}>
                        <Star className={`h-3.5 w-3.5 ${n <= val ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Headline"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <textarea
              rows={3}
              value={editComment}
              onChange={(e) => setEditComment(e.target.value)}
              placeholder="Your updated review..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <input
              value={editVideoUrl}
              onChange={(e) => setEditVideoUrl(e.target.value)}
              placeholder="Optional review video HTTPS URL"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingReview(null)}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEdit || !editComment.trim()}
                onClick={async () => {
                  setSavingEdit(true);
                  try {
                    const res = await updateProductReview(editingReview.id, {
                      rating: editRating,
                      qualityRating: editQuality,
                      packagingRating: editPackaging,
                      deliveryRating: editDelivery,
                      title: editTitle.trim(),
                      comment: editComment.trim(),
                      videos: editVideoUrl.trim() ? [editVideoUrl.trim()] : [],
                    });
                    onReviewsChanged(
                      reviews.map((x) => (x.id === editingReview.id ? res.review : x))
                    );
                    setEditingReview(null);
                    onRefreshProduct?.();
                    onToast('Review updated.');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to update review.');
                  } finally {
                    setSavingEdit(false);
                  }
                }}
                className="rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A] disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Review Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3942] dark:bg-[#111B21]">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Report Review</h3>
            <p className="text-xs text-slate-500">
              Flag spam, abusive language, or fake reviews for Admin moderation.
            </p>
            <textarea
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Reason for reporting (optional)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReport}
                onClick={async () => {
                  setSubmittingReport(true);
                  try {
                    await reportReviewFake(reportTarget.id, reportReason.trim());
                    setReportTarget(null);
                    onToast('Review reported for Admin moderation.');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to report review.');
                  } finally {
                    setSubmittingReport(false);
                  }
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {submittingReport ? 'Reporting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
