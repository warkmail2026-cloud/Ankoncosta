import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Bot,
  Camera,
  Check,
  Coins,
  Copy,
  Gift,
  Scale,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Tag,
  TicketPercent,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  askAiShoppingAssistant,
  claimDailyCoins,
  claimVoucherApi,
  compressMarketplaceImage,
  fetchAffiliateMe,
  fetchCoinsSummary,
  fetchGiftCenter,
  fetchOfficialMall,
  fetchVoucherCenter,
  formatMarketplacePrice,
  joinAffiliateProgram,
  requestAffiliateWithdrawal,
  visualImageSearch,
  type AffiliateMeResponse,
  type CoinsSummaryResponse,
  type VoucherCenterItem,
} from '../../services/marketplaceService';
import type { MarketplaceCurrency, MarketplaceProduct, MarketplaceSeller } from '../../types/marketplace';
import { DarazVoucherTicket } from './DarazVoucherTicket';

interface ModalBaseProps {
  onClose: () => void;
  currency: MarketplaceCurrency;
  exchangeRateUsdToBdt: number;
  onToast: (msg: string) => void;
}

// ─── 1. NEXUS COINS & DAILY STREAK MODAL ────────────────────────────────────

export const MarketplaceCoinsModal: React.FC<
  ModalBaseProps & { onCoinsUpdated?: (newBalance: number) => void }
> = ({ onClose, onToast, onCoinsUpdated }) => {
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [data, setData] = useState<CoinsSummaryResponse | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchCoinsSummary();
      setData(res);
      onCoinsUpdated?.(res.balance);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load NEXUS Coins.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCheckIn = async () => {
    setClaiming(true);
    try {
      const res = await claimDailyCoins();
      onToast(`+${res.awarded} NEXUS Coins claimed! Day ${res.streakDays} streak.`);
      onCoinsUpdated?.(res.balance);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to claim daily coins.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#061812] to-[#0E3A2A] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300">
              <Coins className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold">NEXUS Coins Center</h2>
              <p className="text-[11px] text-emerald-200">Check in daily, shop &amp; review to earn coin discounts</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-white/10 p-2 hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto ios-scroll p-5">
          {loading || !data ? (
            <p className="py-10 text-center text-xs text-slate-500">Loading NEXUS Coins...</p>
          ) : (
            <>
              <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 p-4 dark:border-amber-500/30 dark:bg-[#19232A] dark:from-amber-950/30 dark:to-orange-950/20">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                      Available Balance
                    </p>
                    <p className="mt-0.5 text-3xl font-black tabular-nums text-slate-900 dark:text-white">
                      {data.balance.toLocaleString()} <span className="text-sm font-bold text-amber-600">Coins</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      ≈ ৳{Math.round(data.balance * data.coinValueBdt).toLocaleString()} checkout discount value (up to {data.maxCoinCheckoutPercent}% per order)
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={claiming || data.checkedInToday || !data.coinsEnabled}
                    onClick={() => void handleCheckIn()}
                    className="whitespace-nowrap rounded-xl bg-[#F85606] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#E04800] disabled:bg-emerald-600 disabled:opacity-80"
                  >
                    {data.checkedInToday ? 'Checked In Today ✓' : claiming ? 'Claiming...' : 'Daily Check-in'}
                  </button>
                </div>

                {/* 7-Day Streak Bar */}
                <div className="mt-4 grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                    const done = day <= data.streakDays;
                    return (
                      <div
                        key={day}
                        className={`flex flex-col items-center rounded-xl py-1.5 text-[10px] font-bold ${
                          done
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white/80 text-slate-500 dark:bg-[#0B141A] dark:text-slate-400'
                        }`}
                      >
                        <span>D{day}</span>
                        <span>{done ? '✓' : day === 7 ? '3x' : '+'}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Coin Ledger ({data.transactions.length})
                </h3>
                {data.transactions.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-[#2A3942]">
                    No coin activity yet. Tap Daily Check-in or complete an order!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.transactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#24323B] dark:bg-[#0B141A]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-800 dark:text-slate-100">{tx.description}</p>
                          <p className="text-[10px] text-slate-500">{new Date(tx.createdAtMs).toLocaleString()}</p>
                        </div>
                        <span
                          className={`shrink-0 font-extrabold tabular-nums ${
                            tx.amount >= 0 ? 'text-emerald-600' : 'text-rose-500'
                          }`}
                        >
                          {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── 2. VOUCHER CENTER MODAL ────────────────────────────────────────────────

const VOUCHER_THEME_STYLES: Record<
  'orange' | 'emerald' | 'dark' | 'purple',
  { card: string; stub: string; btn: string; code: string }
> = {
  orange: {
    card: 'border-orange-200/90 bg-orange-50/45 dark:border-orange-500/25 dark:bg-[#0B141A]',
    stub: 'bg-gradient-to-br from-[#F85606] to-[#FF7B2E] text-white',
    btn: 'bg-[#F85606] hover:bg-[#E04800] text-white',
    code: 'bg-orange-100 text-[#D94800] dark:bg-orange-500/20 dark:text-orange-300',
  },
  emerald: {
    card: 'border-emerald-200/90 bg-emerald-50/45 dark:border-emerald-500/25 dark:bg-[#0B141A]',
    stub: 'bg-gradient-to-br from-[#0D7A3E] to-[#12A150] text-white',
    btn: 'bg-[#0D7A3E] hover:bg-[#0A6231] text-white',
    code: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
  },
  dark: {
    card: 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-[#0B141A]',
    stub: 'bg-gradient-to-br from-slate-900 to-slate-700 text-amber-300',
    btn: 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-[#25D366] dark:text-[#0B141A]',
    code: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  },
  purple: {
    card: 'border-violet-200/90 bg-violet-50/45 dark:border-violet-500/25 dark:bg-[#0B141A]',
    stub: 'bg-gradient-to-br from-violet-700 to-fuchsia-600 text-white',
    btn: 'bg-violet-700 hover:bg-violet-800 text-white',
    code: 'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300',
  },
};

export const MarketplaceVoucherCenterModal: React.FC<
  ModalBaseProps & {
    initialFilter?: 'all' | 'platform' | 'free_delivery' | 'seller' | 'wallet' | 'expired';
    onApplyVoucherCode?: (code: string) => void;
    onVoucherClaimed?: (claimedCodes: string[]) => void;
  }
> = ({ currency, exchangeRateUsdToBdt, initialFilter = 'all', onClose, onToast, onApplyVoucherCode, onVoucherClaimed }) => {
  const [loading, setLoading] = useState(true);
  const [vouchers, setVouchers] = useState<VoucherCenterItem[]>([]);
  const [expiredVouchers, setExpiredVouchers] = useState<VoucherCenterItem[]>([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'platform' | 'free_delivery' | 'seller' | 'wallet' | 'expired'>(initialFilter);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchVoucherCenter();
      if (typeof res.serverTimeMs === 'number' && res.serverTimeMs > 0) {
        setServerOffsetMs(res.serverTimeMs - Date.now());
      }
      const claimedSet = new Set((res.claimedCodes || []).map((c) => c.toUpperCase()));
      setVouchers(
        (res.vouchers || []).map((v) => ({
          ...v,
          claimed: Boolean(v.claimed) || claimedSet.has(v.code.toUpperCase()),
        }))
      );
      setExpiredVouchers(res.expiredVouchers || []);
      onVoucherClaimed?.(res.claimedCodes || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load vouchers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleClaim = async (code: string) => {
    const existing = vouchers.find((v) => v.code.toUpperCase() === code.toUpperCase());
    if (existing?.claimed) {
      onToast('You have already claimed this voucher.');
      return;
    }
    setBusyCode(code);
    try {
      const res = await claimVoucherApi(code);
      if (typeof res.serverTimeMs === 'number' && res.serverTimeMs > 0) {
        setServerOffsetMs(res.serverTimeMs - Date.now());
      }
      const nextCodes = res.claimedCodes || [];
      const nextSet = new Set(nextCodes.map((c) => c.toUpperCase()));
      setVouchers((prev) =>
        prev.map((item) => ({
          ...item,
          claimed: Boolean(item.claimed) || nextSet.has(item.code.toUpperCase()),
        }))
      );
      onToast(`Voucher ${code} claimed and moved to My Wallet!`);
      onVoucherClaimed?.(nextCodes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to claim voucher.';
      onToast(msg);
      if (msg.toLowerCase().includes('already claimed')) {
        await load();
      }
    } finally {
      setBusyCode(null);
    }
  };

  const nowSynced = Date.now() + serverOffsetMs;
  const activeOnly = vouchers.filter((v) => !v.endsAtMs || v.endsAtMs >= nowSynced);
  const unclaimedOnly = activeOnly.filter((v) => !v.claimed && !v.isUsedUpByMe);
  const walletOnly = activeOnly.filter((v) => Boolean(v.claimed));
  const expiredMerged = [
    ...expiredVouchers,
    ...vouchers.filter((v) => v.endsAtMs > 0 && v.endsAtMs < nowSynced),
  ];

  const filtered =
    filter === 'expired'
      ? expiredMerged
      : filter === 'wallet'
        ? walletOnly
        : unclaimedOnly.filter((v) => {
            if (filter === 'all') return true;
            if (filter === 'platform') return v.scope === 'platform' || v.scope === 'category';
            return v.scope === filter;
          });

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#F5F5F5] shadow-2xl dark:border-[#24323B] dark:bg-[#0B141A]">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#06281E] via-[#0B3E2E] to-[#125A40] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <TicketPercent className="h-6 w-6 text-[#32E36E]" />
            <div>
              <h2 className="text-sm font-extrabold">NEXUS Voucher Center</h2>
              <p className="text-[11px] text-emerald-100">
                Live countdowns · server-verified validity &amp; auto-expiry
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-white/15 p-2 hover:bg-white/25">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Daraz-style filter strip */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2.5 dark:border-[#24323B] dark:bg-[#111B21]">
          {(
            [
              { id: 'all', label: `Available (${unclaimedOnly.length})` },
              { id: 'platform', label: 'Platform' },
              { id: 'free_delivery', label: 'Free Delivery' },
              { id: 'seller', label: 'Store Vouchers' },
              { id: 'wallet', label: `My Wallet (${walletOnly.length})` },
              { id: 'expired', label: `Expired (${expiredMerged.length})` },
            ] as const
          ).map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setFilter(tabItem.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                filter === tabItem.id
                  ? tabItem.id === 'expired'
                    ? 'bg-slate-700 text-white'
                    : 'bg-[#F85606] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-orange-50 hover:text-[#F85606] dark:bg-[#1B2730] dark:text-slate-300'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto ios-scroll p-4">
          {loading ? (
            <p className="py-10 text-center text-xs text-slate-500">Loading active vouchers...</p>
          ) : filtered.length === 0 ? (
            <div className="space-y-3 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 dark:border-[#2A3942] dark:bg-[#111B21]">
              <p>
                {filter === 'wallet'
                  ? 'You have not claimed any active vouchers yet.'
                  : filter === 'expired'
                    ? 'No expired vouchers.'
                    : walletOnly.length > 0
                      ? 'All available vouchers here have already been claimed!'
                      : 'No active vouchers in this category right now.'}
              </p>
              {filter !== 'wallet' && filter !== 'expired' && walletOnly.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('wallet')}
                  className="rounded-xl bg-[#F85606] px-4 py-2 text-xs font-bold text-white"
                >
                  Open My Wallet ({walletOnly.length})
                </button>
              )}
            </div>
          ) : (
            filtered.map((v) => (
              <DarazVoucherTicket
                key={v.id}
                coupon={{
                  ...v,
                  storeName: v.sellerStoreName,
                  isFreeDelivery: v.scope === 'free_delivery',
                }}
                currency={currency}
                exchangeRate={exchangeRateUsdToBdt}
                serverOffsetMs={serverOffsetMs}
                claiming={busyCode === v.code}
                actionLabel={filter === 'wallet' && v.claimed ? 'Use Now' : undefined}
                onAction={() => {
                  if (filter === 'expired' || (v.endsAtMs > 0 && v.endsAtMs < nowSynced)) {
                    onToast('This voucher has expired and cannot be used.');
                    return;
                  }
                  if (v.claimed) {
                    void navigator.clipboard?.writeText(v.code).catch(() => {});
                    onApplyVoucherCode?.(v.code);
                    onToast(`Copied & applied ${v.code}`);
                  } else {
                    void handleClaim(v.code);
                  }
                }}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};

// ─── 3. OFFICIAL MALL MODAL ─────────────────────────────────────────────────

export const MarketplaceOfficialMallModal: React.FC<
  ModalBaseProps & {
    onOpenStore: (sellerId: string) => void;
    onOpenProduct: (product: MarketplaceProduct) => void;
  }
> = ({ onClose, currency, exchangeRateUsdToBdt, onToast, onOpenStore, onOpenProduct }) => {
  const [loading, setLoading] = useState(true);
  const [stores, setStores] = useState<MarketplaceSeller[]>([]);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [selectedBrand, setSelectedBrand] = useState('all');

  useEffect(() => {
    setLoading(true);
    void fetchOfficialMall()
      .then((res) => {
        setStores(res.officialStores || []);
        setProducts(res.officialProducts || []);
        setBrands(res.brands || []);
      })
      .catch((err) => onToast(err instanceof Error ? err.message : 'Unable to load Official Mall.'))
      .finally(() => setLoading(false));
  }, []);

  const visibleProducts =
    selectedBrand === 'all' ? products : products.filter((p) => p.brand.toLowerCase() === selectedBrand.toLowerCase());

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#061812] via-[#0B2D21] to-[#114834] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-6 w-6 text-[#00D676]" />
            <div>
              <h2 className="text-sm font-extrabold">NEXUS Official Mall</h2>
              <p className="text-[11px] text-emerald-200">100% Authentic Verified Official Stores &amp; Authorized Brands</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-white/15 p-2 hover:bg-white/25">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto ios-scroll p-5">
          {loading ? (
            <p className="py-12 text-center text-xs text-slate-500">Loading Verified Official Mall...</p>
          ) : (
            <>
              <div>
                <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Official Verified Stores ({stores.length})
                </h3>
                {stores.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-[#2A3942]">
                    No Admin-verified Official Stores published yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {stores.map((s) => (
                      <button
                        key={s.sellerId}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenStore(s.sellerId);
                        }}
                        className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 text-left transition hover:border-[#00A859] dark:border-[#24323B] dark:bg-[#0B141A]"
                      >
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-200 dark:bg-[#202C33]">
                          {s.logoUrl ? (
                            <img src={s.logoUrl} alt={s.storeName} className="h-full w-full object-cover" />
                          ) : (
                            <Store className="h-5 w-5 text-[#00A859]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white">{s.storeName}</p>
                            <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#00A859]" />
                          </div>
                          <p className="text-[10px] text-slate-500">
                            ★ {s.ratingAvg.toFixed(1)} · {s.totalSalesCount} sales
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {brands.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedBrand('all')}
                    className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold ${
                      selectedBrand === 'all'
                        ? 'bg-[#061812] text-white dark:bg-[#00A859]'
                        : 'bg-slate-100 text-slate-600 dark:bg-[#202C33] dark:text-slate-300'
                    }`}
                  >
                    All Brands
                  </button>
                  {brands.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setSelectedBrand(b)}
                      className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold ${
                        selectedBrand === b
                          ? 'bg-[#061812] text-white dark:bg-[#00A859]'
                          : 'bg-slate-100 text-slate-600 dark:bg-[#202C33] dark:text-slate-300'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Official Mall Catalog ({visibleProducts.length})
                </h3>
                {visibleProducts.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-[#2A3942]">
                    No products found in Official Mall yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {visibleProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenProduct(p);
                        }}
                        className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left transition hover:-translate-y-0.5 hover:border-[#00A859] dark:border-[#24323B] dark:bg-[#0B141A]"
                      >
                        <div className="aspect-square w-full bg-slate-100 dark:bg-[#19232A]">
                          {p.images[0] && <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" />}
                        </div>
                        <div className="space-y-1 p-2.5">
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                            <ShieldCheck className="h-2.5 w-2.5" /> Official
                          </span>
                          <p className="line-clamp-2 text-[11px] font-semibold text-slate-900 dark:text-white">{p.name}</p>
                          <p className="text-xs font-black tabular-nums text-[#F85606]">
                            {formatMarketplacePrice(p.sellingPriceBdt, currency, exchangeRateUsdToBdt)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── 4. GIFT CENTER MODAL ───────────────────────────────────────────────────

export const MarketplaceGiftCenterModal: React.FC<
  ModalBaseProps & {
    onSendAsGift: (product: MarketplaceProduct) => void;
    onOpenProduct: (product: MarketplaceProduct) => void;
  }
> = ({ onClose, currency, exchangeRateUsdToBdt, onToast, onSendAsGift, onOpenProduct }) => {
  const [loading, setLoading] = useState(true);
  const [maxPrice, setMaxPrice] = useState<number>(0);
  const [giftWrapFeeBdt, setGiftWrapFeeBdt] = useState(50);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);

  useEffect(() => {
    setLoading(true);
    void fetchGiftCenter({ maxPrice })
      .then((res) => {
        setGiftWrapFeeBdt(res.giftWrapFeeBdt);
        setProducts(res.products || []);
      })
      .catch((err) => onToast(err instanceof Error ? err.message : 'Unable to load Gift Center.'))
      .finally(() => setLoading(false));
  }, [maxPrice]);

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#7B1FA2] via-[#C2185B] to-[#F85606] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Gift className="h-6 w-6" />
            <div>
              <h2 className="text-sm font-extrabold">NEXUS Gift Center</h2>
              <p className="text-[11px] text-pink-100">
                Surprise friends &amp; family with gift wrapping (+৳{giftWrapFeeBdt}) &amp; custom message cards
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-white/15 p-2 hover:bg-white/25">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3 dark:border-[#24323B]">
          {[
            { label: 'All Budgets', val: 0 },
            { label: 'Under ৳1,000', val: 1000 },
            { label: 'Under ৳2,500', val: 2500 },
            { label: 'Under ৳5,000', val: 5000 },
          ].map((b) => (
            <button
              key={b.val}
              type="button"
              onClick={() => setMaxPrice(b.val)}
              className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-bold transition ${
                maxPrice === b.val
                  ? 'bg-[#C2185B] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#202C33] dark:text-slate-300'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto ios-scroll p-5">
          {loading ? (
            <p className="py-12 text-center text-xs text-slate-500">Loading curated gift ideas...</p>
          ) : products.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-[#2A3942]">
              No gift-eligible products matched this budget filter.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {products.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#24323B] dark:bg-[#0B141A]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProduct(p);
                    }}
                    className="aspect-square w-full bg-slate-100 dark:bg-[#19232A]"
                  >
                    {p.images[0] && <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" />}
                  </button>
                  <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
                    <div>
                      <p className="line-clamp-2 text-[11px] font-semibold text-slate-900 dark:text-white">{p.name}</p>
                      <p className="mt-1 text-xs font-black tabular-nums text-[#C2185B]">
                        {formatMarketplacePrice(p.sellingPriceBdt, currency, exchangeRateUsdToBdt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSendAsGift(p);
                      }}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[#C2185B] py-2 text-[11px] font-extrabold text-white hover:bg-[#A3144B]"
                    >
                      <Gift className="h-3.5 w-3.5" /> Send as Gift
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── 5. AFFILIATE PROGRAM MODAL ─────────────────────────────────────────────

export const MarketplaceAffiliateModal: React.FC<ModalBaseProps> = ({ onClose, onToast }) => {
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [data, setData] = useState<AffiliateMeResponse | null>(null);
  const [withdrawMethod, setWithdrawMethod] = useState<'bkash' | 'nagad' | 'rocket' | 'bank_transfer'>('bkash');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [accountDetails, setAccountDetails] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchAffiliateMe();
      setData(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Affiliate dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleJoin = async () => {
    setJoining(true);
    try {
      await joinAffiliateProgram();
      onToast('Welcome to NEXUS Affiliate Program!');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to join affiliate program.');
    } finally {
      setJoining(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountBdt = Number(withdrawAmount);
    if (!Number.isFinite(amountBdt) || amountBdt <= 0) {
      onToast('Enter a valid withdrawal amount.');
      return;
    }
    setWithdrawing(true);
    try {
      await requestAffiliateWithdrawal({
        amountBdt,
        method: withdrawMethod,
        accountDetails,
      });
      onToast('Affiliate withdrawal request submitted for Admin payout!');
      setWithdrawAmount('');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Withdrawal failed.');
    } finally {
      setWithdrawing(false);
    }
  };

  const shareUrl =
    data?.account && typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${encodeURIComponent(data.account.referralCode)}`
      : '';

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#061812] to-[#0D3828] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Share2 className="h-5 w-5 text-[#00D676]" />
            <div>
              <h2 className="text-sm font-extrabold">NEXUS Affiliate Program</h2>
              <p className="text-[11px] text-emerald-200">
                Share product links &amp; earn {data?.commissionPercent ?? 5}% real-taka commission on delivered orders
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-white/10 p-2 hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto ios-scroll p-5">
          {loading || !data ? (
            <p className="py-12 text-center text-xs text-slate-500">Loading Affiliate Center...</p>
          ) : !data.account ? (
            <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 text-center dark:border-emerald-900/50 dark:bg-[#0B141A]">
              <Sparkles className="mx-auto h-10 w-10 text-[#00A859]" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Earn Real Commission Sharing Products
              </h3>
              <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
                Activate your verified affiliate link. Whenever shoppers place orders using your referral code, you earn{' '}
                <strong>{data.commissionPercent}%</strong> paid directly to bKash, Nagad, Rocket, or Bank after delivery.
              </p>
              <button
                type="button"
                disabled={joining || !data.affiliateEnabled}
                onClick={() => void handleJoin()}
                className="rounded-xl bg-[#00A859] px-6 py-2.5 text-xs font-extrabold text-white hover:bg-[#008E4B] disabled:opacity-60"
              >
                {joining ? 'Activating...' : 'Join Affiliate Program Now'}
              </button>
            </div>
          ) : (
            <>
              {/* Referral Code Card */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900/40 dark:bg-[#0B141A]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  Your Affiliate Referral Link
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    readOnly
                    value={shareUrl}
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-700 dark:border-[#24323B] dark:bg-[#111B21] dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(shareUrl).catch(() => {});
                      onToast(`Copied referral link (${data.account?.referralCode})`);
                    }}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-[#061812] px-3.5 py-2 text-xs font-bold text-white"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Link
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Referral Code: <strong className="text-slate-800 dark:text-white">{data.account.referralCode}</strong>
                </p>
              </div>

              {/* Metrics */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  { label: 'Clicks', value: String(data.account.totalClicks), color: 'text-sky-600' },
                  { label: 'Conversions', value: String(data.account.totalConversions), color: 'text-indigo-600' },
                  { label: 'Pending', value: `৳${data.account.pendingEarningsBdt.toLocaleString()}`, color: 'text-amber-600' },
                  { label: 'Available', value: `৳${data.account.availableEarningsBdt.toLocaleString()}`, color: 'text-emerald-600' },
                ].map((m) => (
                  <div key={m.label} className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-[#24323B] dark:bg-[#0B141A]">
                    <p className="text-[10px] font-bold uppercase text-slate-500">{m.label}</p>
                    <p className={`mt-1 text-base font-black tabular-nums ${m.color}`}>{m.value}</p>
                  </div>
                ))}
              </div>

              {/* Withdrawal Form */}
              <form
                onSubmit={handleWithdraw}
                className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-[#24323B] dark:bg-[#0B141A]"
              >
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-extrabold">
                    <Wallet className="h-4 w-4 text-[#00A859]" /> Withdraw Affiliate Earnings (Min ৳{data.minWithdrawBdt})
                  </h3>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value as typeof withdrawMethod)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#24323B] dark:bg-[#111B21]"
                  >
                    <option value="bkash">bKash Personal/Agent</option>
                    <option value="nagad">Nagad</option>
                    <option value="rocket">Rocket</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                  <input
                    type="number"
                    min={data.minWithdrawBdt}
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={`Amount (৳${data.minWithdrawBdt}+)`}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#24323B] dark:bg-[#111B21]"
                  />
                  <input
                    value={accountDetails}
                    onChange={(e) => setAccountDetails(e.target.value)}
                    placeholder="Account Number / Details"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#24323B] dark:bg-[#111B21]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={withdrawing}
                  className="rounded-xl bg-[#00A859] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#008E4B] disabled:opacity-60"
                >
                  {withdrawing ? 'Submitting...' : 'Request Payout'}
                </button>
              </form>

              {/* Conversions & Withdrawals */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="mb-2 text-[11px] font-extrabold uppercase text-slate-500">
                    Recent Conversions ({data.conversions.length})
                  </h4>
                  <div className="space-y-1.5">
                    {data.conversions.length === 0 ? (
                      <p className="text-xs text-slate-400">No conversions yet.</p>
                    ) : (
                      data.conversions.slice(0, 8).map((c) => (
                        <div key={c.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-[11px] dark:bg-[#0B141A]">
                          <div>
                            <p className="font-bold">{c.orderId}</p>
                            <p className="text-[10px] capitalize text-slate-500">{c.status}</p>
                          </div>
                          <span className="font-extrabold text-emerald-600">+৳{c.commissionBdt}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <h4 className="mb-2 text-[11px] font-extrabold uppercase text-slate-500">
                    Withdrawal History ({data.withdrawals.length})
                  </h4>
                  <div className="space-y-1.5">
                    {data.withdrawals.length === 0 ? (
                      <p className="text-xs text-slate-400">No withdrawals requested yet.</p>
                    ) : (
                      data.withdrawals.slice(0, 8).map((w) => (
                        <div key={w.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-[11px] dark:bg-[#0B141A]">
                          <div>
                            <p className="font-bold uppercase">{w.method} · ৳{w.amountBdt}</p>
                            <p className="text-[10px] capitalize text-slate-500">{w.status}</p>
                          </div>
                          <span className="text-[10px] text-slate-400">{new Date(w.createdAtMs).toLocaleDateString()}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── 6. COMPARE PRODUCTS MODAL ──────────────────────────────────────────────

export const MarketplaceCompareModal: React.FC<
  ModalBaseProps & {
    products: MarketplaceProduct[];
    onRemoveCompare: (id: string) => void;
    onAddToCart: (p: MarketplaceProduct) => void;
    onOpenProduct: (p: MarketplaceProduct) => void;
  }
> = ({ onClose, products, currency, exchangeRateUsdToBdt, onRemoveCompare, onAddToCart, onOpenProduct }) => {
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#24323B]">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-[#F85606]" />
            <h2 className="text-sm font-extrabold">Compare Products ({products.length}/4)</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-slate-100 p-2 dark:bg-[#202C33]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto ios-scroll p-5">
          {products.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-xs text-slate-500 dark:border-[#2A3942]">
              No products added to Compare yet. Open any product detail page and tap &ldquo;Compare&rdquo;.
            </div>
          ) : (
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr>
                  <th className="w-36 border-b border-slate-200 py-3 pr-3 font-bold text-slate-500 dark:border-[#24323B]">
                    Attribute
                  </th>
                  {products.map((p) => (
                    <th key={p.id} className="border-b border-slate-200 p-3 align-top dark:border-[#24323B]">
                      <div className="space-y-2">
                        <div className="relative aspect-square w-28 overflow-hidden rounded-xl bg-slate-100 dark:bg-[#0B141A]">
                          {p.images[0] && <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" />}
                          <button
                            type="button"
                            onClick={() => onRemoveCompare(p.id)}
                            aria-label="Remove from compare"
                            className="absolute right-1.5 top-1.5 rounded-full bg-black/65 p-1 text-white hover:bg-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenProduct(p);
                          }}
                          className="line-clamp-2 text-left text-xs font-bold text-slate-900 hover:text-[#F85606] dark:text-white"
                        >
                          {p.name}
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#24323B]">
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Price</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3 font-black text-[#F85606]">
                      {formatMarketplacePrice(p.sellingPriceBdt, currency, exchangeRateUsdToBdt)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Discount</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3">
                      {p.discountPercent > 0 ? (
                        <span className="rounded bg-orange-100 px-2 py-0.5 text-[11px] font-bold text-[#F85606] dark:bg-orange-500/20">
                          -{p.discountPercent}%
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Rating</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3 font-semibold">
                      ★ {p.ratingAvg.toFixed(1)} ({p.reviewCount})
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Brand / Store</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3">
                      {p.brand} · <span className="text-slate-500">{p.sellerStoreName}</span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Stock</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3">
                      {p.stockQty > 0 ? `${p.stockQty} available` : 'Out of stock'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Warranty</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3 text-slate-600 dark:text-slate-300">
                      {p.warrantyInfo || 'Standard policy'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Delivery</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3">
                      {p.estimatedDeliveryDays || '2-5 days'} (
                      {p.freeDeliveryEligible || p.deliveryFeeBdt === 0 ? 'Free' : `৳${p.deliveryFeeBdt}`})
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 font-bold text-slate-500">Action</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3">
                      <button
                        type="button"
                        disabled={p.stockQty <= 0}
                        onClick={() => onAddToCart(p)}
                        className="rounded-xl bg-[#F85606] px-3 py-2 text-[11px] font-bold text-white hover:bg-[#E04800] disabled:opacity-40"
                      >
                        Add to Cart
                      </button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── 7. AI SHOPPING ASSISTANT & VISUAL IMAGE SEARCH MODAL ───────────────────

export const MarketplaceAiToolsModal: React.FC<
  ModalBaseProps & {
    initialTab?: 'assistant' | 'image';
    onOpenProduct: (product: MarketplaceProduct) => void;
    onAddToCart: (product: MarketplaceProduct) => void;
  }
> = ({ initialTab = 'assistant', onClose, currency, exchangeRateUsdToBdt, onToast, onOpenProduct, onAddToCart }) => {
  const [tab, setTab] = useState<'assistant' | 'image'>(initialTab);
  const [prompt, setPrompt] = useState('');
  const [budget, setBudget] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<
    Array<{ role: 'user' | 'assistant'; text: string; products?: MarketplaceProduct[] }>
  >([
    {
      role: 'assistant',
      text: 'Ask me anything in English or Bangla—for example: "Best wireless earbuds under ৳2000" or "Gift ideas for my sister". I only recommend verified live products.',
    },
  ]);

  const [previewImg, setPreviewImg] = useState('');
  const [visualResult, setVisualResult] = useState<{
    summary: string;
    keywords: string[];
    matches: MarketplaceProduct[];
  } | null>(null);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (q.length < 2) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setPrompt('');
    setBusy(true);
    try {
      const maxBudgetBdt = Number(budget) > 0 ? Number(budget) : undefined;
      const res = await askAiShoppingAssistant({ prompt: q, maxBudgetBdt });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: res.reply, products: res.recommendedProducts },
      ]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI assistant unavailable.');
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: 'Could not reach shopping assistant right now. Please try again.' },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setVisualResult(null);
    try {
      const compressed = await compressMarketplaceImage(file, 900, 0.8);
      setPreviewImg(compressed);
      const res = await visualImageSearch(compressed);
      setVisualResult({
        summary: res.summary,
        keywords: res.keywords || [],
        matches: res.matches || [],
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Visual image search failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-3 backdrop-blur-sm">
      <div className="my-auto flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#061812] to-[#114232] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Bot className="h-5 w-5 text-[#00D676]" />
            <div>
              <h2 className="text-sm font-extrabold">NEXUS Smart Shop &amp; Visual Search</h2>
              <p className="text-[11px] text-emerald-200">Catalog-grounded recommendations &amp; product photo matching</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-white/10 p-2 hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 border-b border-slate-100 bg-slate-50 p-1.5 text-xs font-bold dark:border-[#24323B] dark:bg-[#0B141A]">
          <button
            type="button"
            onClick={() => setTab('assistant')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 ${
              tab === 'assistant' ? 'bg-white text-[#061812] shadow-sm dark:bg-[#202C33] dark:text-[#00D676]' : 'text-slate-500'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" /> AI Shopping Assistant
          </button>
          <button
            type="button"
            onClick={() => setTab('image')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 ${
              tab === 'image' ? 'bg-white text-[#061812] shadow-sm dark:bg-[#202C33] dark:text-[#00D676]' : 'text-slate-500'
            }`}
          >
            <Camera className="h-3.5 w-3.5" /> Visual Image Search
          </button>
        </div>

        {tab === 'assistant' ? (
          <>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto ios-scroll p-4">
              {messages.map((m, idx) => (
                <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#F85606] text-white'
                        : 'bg-slate-100 text-slate-800 dark:bg-[#0B141A] dark:text-slate-100'
                    }`}
                  >
                    {m.text}
                  </div>
                  {m.products && m.products.length > 0 && (
                    <div className="mt-2 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                      {m.products.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-2 dark:border-[#24323B] dark:bg-[#0B141A]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProduct(p);
                            }}
                            className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-100"
                          >
                            {p.images[0] && <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenProduct(p);
                              }}
                              className="line-clamp-1 text-left text-[11px] font-bold text-slate-900 hover:text-[#F85606] dark:text-white"
                            >
                              {p.name}
                            </button>
                            <p className="text-xs font-black text-[#F85606]">
                              {formatMarketplacePrice(p.sellingPriceBdt, currency, exchangeRateUsdToBdt)}
                            </p>
                            <button
                              type="button"
                              onClick={() => onAddToCart(p)}
                              className="mt-1 rounded-lg bg-slate-900 px-2 py-1 text-[10px] font-bold text-white dark:bg-[#00A859]"
                            >
                              + Cart
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {busy && <p className="text-xs text-slate-400">Searching live Marketplace catalog...</p>}
            </div>

            <form onSubmit={handleAsk} className="flex flex-wrap items-center gap-2 border-t border-slate-100 p-3 dark:border-[#24323B]">
              <input
                type="number"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="Max ৳"
                className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs outline-none dark:border-[#24323B] dark:bg-[#0B141A]"
              />
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask for products, specs, or gift ideas..."
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#00A859] dark:border-[#24323B] dark:bg-[#0B141A]"
              />
              <button
                type="submit"
                disabled={busy || prompt.trim().length < 2}
                className="inline-flex items-center gap-1 rounded-xl bg-[#00A859] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Ask
              </button>
            </form>
          </>
        ) : (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto ios-scroll p-5">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center transition hover:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]">
              <Upload className="h-8 w-8 text-[#00A859]" />
              <p className="mt-2 text-xs font-extrabold text-slate-900 dark:text-white">
                Upload or Capture a Product Photo
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                PNG, JPEG, or WebP — matches similar items inside NEXUS Marketplace
              </p>
              <input type="file" accept="image/*" capture="environment" onChange={handleImagePick} className="hidden" />
            </label>

            {previewImg && (
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3 dark:border-[#24323B]">
                <img src={previewImg} alt="Uploaded query" className="h-16 w-16 rounded-xl object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {busy ? 'Analyzing image...' : visualResult?.summary || 'Image scanned'}
                  </p>
                  {visualResult?.keywords && visualResult.keywords.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {visualResult.keywords.map((kw, i) => (
                        <span
                          key={`${kw}_${i}`}
                          className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-[#202C33] dark:text-slate-300"
                        >
                          <Tag className="h-2.5 w-2.5" /> {kw}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {visualResult && (
              <div>
                <h4 className="mb-2 text-xs font-extrabold uppercase text-slate-500">
                  Catalog Matches ({visualResult.matches.length})
                </h4>
                {visualResult.matches.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-[#2A3942]">
                    No matching products found in current active stores.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {visualResult.matches.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenProduct(p);
                        }}
                        className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left dark:border-[#24323B] dark:bg-[#0B141A]"
                      >
                        <div className="aspect-square w-full bg-slate-100">
                          {p.images[0] && <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" />}
                        </div>
                        <div className="p-2.5">
                          <p className="line-clamp-2 text-[11px] font-semibold text-slate-900 dark:text-white">{p.name}</p>
                          <p className="mt-1 text-xs font-black text-[#F85606]">
                            {formatMarketplacePrice(p.sellingPriceBdt, currency, exchangeRateUsdToBdt)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
