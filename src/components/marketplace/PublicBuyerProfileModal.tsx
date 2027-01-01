import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Heart,
  Layers,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  X,
} from 'lucide-react';
import type { MarketplacePublicBuyerProfile } from '../../types/marketplace';
import {
  fetchPublicBuyerProfile,
  toggleFollowBuyerProfile,
  useMarketplaceIdentityActions,
} from '../../services/marketplaceIdentityService';
import { formatMarketplacePrice } from '../../services/marketplaceService';

interface PublicBuyerProfileModalProps {
  isOpen: boolean;
  target: {
    uid: string;
    name: string;
    avatar?: string;
    username?: string;
  } | null;
  currentUserUid?: string;
  onClose: () => void;
  onMessageUser?: (user: { uid: string; name: string; contextText?: string }) => void;
}

export const PublicBuyerProfileModal: React.FC<PublicBuyerProfileModalProps> = ({
  isOpen,
  target,
  currentUserUid,
  onClose,
  onMessageUser,
}) => {
  const actions = useMarketplaceIdentityActions();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<MarketplacePublicBuyerProfile | null>(null);
  const [error, setError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);

  useEffect(() => {
    if (!isOpen || !target?.uid) return;
    let alive = true;
    setLoading(true);
    setError('');
    fetchPublicBuyerProfile(target.uid)
      .then((res) => {
        if (alive) setProfile(res);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'Unable to load Buyer Profile.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isOpen, target?.uid]);

  if (!isOpen || !target) return null;

  const isSelf = Boolean(currentUserUid && currentUserUid === target.uid);

  const handleFollow = async () => {
    if (!target.uid || isSelf || followBusy) return;
    setFollowBusy(true);
    try {
      const res = await toggleFollowBuyerProfile(target.uid);
      setProfile((prev) =>
        prev ? { ...prev, isFollowing: res.following, followersCount: res.followersCount } : prev
      );
    } catch {
      // Ignore if unauthenticated
    } finally {
      setFollowBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4 nx-marketplace-backdrop-enter"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:rounded-3xl dark:border-[#24323B] dark:bg-[#111B21] dark:text-slate-100 nx-marketplace-shell-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-[#202C33]">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-sky-500" />
            <h2 className="font-[var(--font-display)] text-sm font-bold tracking-tight">
              Public Buyer Profile
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#202C33] dark:hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto ios-scroll p-5 space-y-5">
          {/* Identity Card */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-sky-400/50 bg-sky-500/10 flex items-center justify-center text-lg font-bold text-sky-600 dark:text-sky-300">
                {target.avatar ? (
                  <img src={target.avatar} alt={target.name} className="h-full w-full object-cover" />
                ) : (
                  target.name.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-lg font-extrabold text-slate-900 dark:text-white">
                  {target.name}
                </h3>
                {target.username && (
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">@{target.username}</p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">
                    <ShoppingBag className="h-3 w-3" /> BUYER
                  </span>
                  {profile?.isVerifiedSeller && profile.sellerId && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        actions.openSellerStore(profile.sellerId!);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-[#25D366]/50 bg-[#25D366]/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 transition hover:bg-[#25D366]/25 dark:text-[#25D366]"
                    >
                      <BadgeCheck className="h-3 w-3" /> VERIFIED SELLER
                    </button>
                  )}
                </div>
              </div>
            </div>

            {!isSelf && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={followBusy || loading}
                  onClick={handleFollow}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    profile?.isFollowing
                      ? 'border-[#25D366] bg-[#25D366]/15 text-emerald-800 dark:text-[#25D366]'
                      : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200'
                  }`}
                >
                  <Heart className={`h-3.5 w-3.5 ${profile?.isFollowing ? 'fill-current' : ''}`} />
                  {profile?.isFollowing ? 'Following' : 'Follow Profile'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    (onMessageUser || actions.startMarketplaceChat)?.({
                      uid: target.uid,
                      name: target.name,
                      contextText: `Hi ${target.name}, messaging you from your NEXUS Buyer Profile.`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-bold text-[#0B141A] transition hover:brightness-105"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Message User
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="space-y-3">
              <div className="h-16 animate-pulse rounded-2xl bg-slate-100 dark:bg-[#0B141A]" />
              <div className="h-28 animate-pulse rounded-2xl bg-slate-100 dark:bg-[#0B141A]" />
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-500">
              {error}
            </div>
          ) : profile ? (
            <>
              {/* Stats row */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-[#202C33] dark:bg-[#0B141A]">
                  <p className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {profile.followersCount}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500 dark:text-[#8696A0]">Followers</p>
                </div>
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-[#202C33] dark:bg-[#0B141A]">
                  <p className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {profile.reviewsCount}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500 dark:text-[#8696A0]">Public Reviews</p>
                </div>
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-[#202C33] dark:bg-[#0B141A]">
                  <p className="inline-flex items-center justify-center gap-1 text-base font-extrabold tabular-nums text-slate-900 dark:text-white">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {profile.ratingAvg > 0 ? profile.ratingAvg.toFixed(1) : '—'}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500 dark:text-[#8696A0]">Avg Rating</p>
                </div>
              </div>

              {/* Public Bio */}
              {profile.publicBio && (
                <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs text-slate-700 dark:border-[#202C33] dark:bg-[#0B141A]/70 dark:text-slate-300">
                  {profile.publicBio}
                </div>
              )}

              {/* Seller Store Link if dual-role */}
              {profile.isVerifiedSeller && profile.sellerId && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    actions.openSellerStore(profile.sellerId!);
                  }}
                  className="flex w-full items-center justify-between rounded-2xl border border-[#25D366]/35 bg-[#25D366]/10 p-3.5 text-left transition hover:bg-[#25D366]/15"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#25D366]/20 text-[#25D366]">
                      <Store className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="flex items-center gap-1 text-xs font-bold text-slate-900 dark:text-white">
                        {profile.storeName || 'Verified Seller Store'}
                        <BadgeCheck className="h-3.5 w-3.5 text-[#25D366]" />
                      </p>
                      <p className="text-[11px] text-emerald-700 dark:text-[#25D366]">
                        Visit Public Seller Store
                      </p>
                    </div>
                  </div>
                  <span className="rounded-xl bg-[#25D366] px-3 py-1.5 text-[11px] font-bold text-[#0B141A]">
                    Visit Store
                  </span>
                </button>
              )}

              {/* Shopping Interests */}
              {profile.shoppingInterests.length > 0 && (
                <div>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                    Shopping Interests
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.shoppingInterests.map((interest) => (
                      <span
                        key={interest}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-300"
                      >
                        {interest}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Public Shopping Collections */}
              {profile.publicCollections.length > 0 && (
                <div className="space-y-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                    <Layers className="h-3.5 w-3.5" /> Public Shopping Collections
                  </p>
                  {profile.publicCollections.map((col) => (
                    <div
                      key={col.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-[#202C33] dark:bg-[#0B141A]/70"
                    >
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{col.title}</p>
                      {col.description && (
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
                          {col.description}
                        </p>
                      )}
                      {col.products.length > 0 ? (
                        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {col.products.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                onClose();
                                actions.openMarketplaceProduct(p.id);
                              }}
                              className="overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:border-[#25D366]/60 dark:border-[#24323B] dark:bg-[#111B21]"
                            >
                              <div className="aspect-square bg-slate-100 dark:bg-[#0B141A]">
                                {p.images?.[0] && (
                                  <img
                                    src={p.images[0]}
                                    alt={p.name}
                                    className="h-full w-full object-cover"
                                  />
                                )}
                              </div>
                              <div className="p-2">
                                <p className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                  {p.name}
                                </p>
                                <p className="text-[11px] font-bold text-[#25D366]">
                                  {formatMarketplacePrice(p.sellingPriceBdt)}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-[11px] text-slate-400">No active items in this collection.</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Public Reviews */}
              <div className="space-y-2.5">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                  <Star className="h-3.5 w-3.5" /> Public Product Reviews
                </p>
                {profile.publicReviews.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400 dark:border-[#24323B]">
                    No public product reviews shared yet.
                  </p>
                ) : (
                  profile.publicReviews.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs dark:border-[#202C33] dark:bg-[#0B141A]/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            actions.openMarketplaceProduct(r.productId);
                          }}
                          className="font-bold text-slate-900 hover:text-[#25D366] dark:text-white"
                        >
                          {r.title || 'Verified Purchase Review'}
                        </button>
                        <span className="shrink-0 text-amber-400">
                          {'★'.repeat(Math.max(1, Math.min(5, Math.round(r.rating))))}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">{r.comment}</p>
                      <p className="mt-1.5 text-[10px] text-slate-400">
                        {new Date(r.createdAtMs).toLocaleDateString()}
                        {r.verifiedPurchase ? ' • Verified Purchase' : ''}
                      </p>
                    </div>
                  ))
                )}
              </div>

              {/* Privacy guarantee footer */}
              <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:border-[#202C33] dark:bg-[#0B141A] dark:text-[#8696A0]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#25D366]" />
                <span>
                  Orders, payment details, shipping addresses, private wishlist, and private messages are never shown publicly.
                </span>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
