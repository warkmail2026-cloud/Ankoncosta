import React, { useState } from 'react';
import {
  Eye,
  Megaphone,
  MousePointerClick,
  Pencil,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  MarketplaceAd,
  MarketplaceAdPlacement,
  MarketplaceAdTargetType,
  MarketplaceAdTheme,
  MarketplaceCategory,
  MarketplaceConfig,
  MarketplaceProduct,
  MarketplaceSeller,
} from '../types/marketplace';
import { compressMarketplaceImage } from '../services/marketplaceService';

interface MarketplaceAdminAdsCardProps {
  draftConfig: MarketplaceConfig;
  products: MarketplaceProduct[];
  sellers: MarketplaceSeller[];
  categories: MarketplaceCategory[];
  onSaveConfig: (patch: Partial<MarketplaceConfig>) => Promise<void>;
  onCatalogChanged?: () => void;
  onError: (msg: string) => void;
}

const PLACEMENT_LABELS: Record<MarketplaceAdPlacement, string> = {
  home_top: 'Top (Below Story)',
  home_mid: 'Mid-Page',
  inline_feed: 'Before Products',
  home_bottom: 'Bottom Promo',
};

function toLocalDt(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDt(val: string): number | undefined {
  if (!val) return undefined;
  const ms = new Date(val).getTime();
  return Number.isFinite(ms) ? ms : undefined;
}

export const MarketplaceAdminAdsCard: React.FC<MarketplaceAdminAdsCardProps> = ({
  draftConfig,
  products,
  sellers,
  categories,
  onSaveConfig,
  onCatalogChanged,
  onError,
}) => {
  const ads = Array.isArray(draftConfig.ads) ? draftConfig.ads : [];
  const approvedSellers = sellers.filter((s) => s.status === 'approved');
  const activeProducts = products.filter((p) => p.status === 'active').slice(0, 120);

  const [editId, setEditId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [badgeLabel, setBadgeLabel] = useState('Sponsored');
  const [ctaLabel, setCtaLabel] = useState('Shop Now');
  const [imageUrl, setImageUrl] = useState('');
  const [placement, setPlacement] = useState<MarketplaceAdPlacement>('home_top');
  const [targetType, setTargetType] = useState<MarketplaceAdTargetType>('deals');
  const [targetValue, setTargetValue] = useState('deals');
  const [accentTheme, setAccentTheme] = useState<MarketplaceAdTheme>('emerald_gold');
  const [priority, setPriority] = useState('20');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [active, setActive] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditId(null);
    setTitle('');
    setSubtitle('');
    setBadgeLabel('Sponsored');
    setCtaLabel('Shop Now');
    setImageUrl('');
    setPlacement('home_top');
    setTargetType('deals');
    setTargetValue('deals');
    setAccentTheme('emerald_gold');
    setPriority('20');
    setStartsAt('');
    setEndsAt('');
    setActive(true);
  };

  const handleImageUpload = async (file?: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const compressed = await compressMarketplaceImage(file, 1200, 0.82);
      setImageUrl(compressed);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Unable to process image.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveAd = async () => {
    if (!title.trim()) {
      onError('Ad title is required.');
      return;
    }
    if (targetType === 'external_url' && !/^https?:\/\//i.test(targetValue.trim())) {
      onError('External URL must start with http:// or https://');
      return;
    }
    setSaving(true);
    try {
      const now = Date.now();
      const prev = editId ? ads.find((a) => a.id === editId) : undefined;
      const nextAd: MarketplaceAd = {
        id: editId || `mad_${now}_${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim(),
        subtitle: subtitle.trim(),
        badgeLabel: badgeLabel.trim() || 'Sponsored',
        ctaLabel: ctaLabel.trim() || 'Shop Now',
        imageUrl: imageUrl.trim() || undefined,
        placement,
        targetType,
        targetValue:
          targetType === 'deals' || targetType === 'vouchers' || targetType === 'mall'
            ? targetType
            : targetValue.trim(),
        accentTheme,
        priority: Math.max(0, Math.min(999, Math.round(Number(priority) || 10))),
        active,
        startsAtMs: fromLocalDt(startsAt),
        endsAtMs: fromLocalDt(endsAt),
        impressionsCount: prev?.impressionsCount ?? 0,
        clicksCount: prev?.clicksCount ?? 0,
        createdAtMs: prev?.createdAtMs ?? now,
        updatedAtMs: now,
      };
      const updated = editId
        ? ads.map((a) => (a.id === editId ? nextAd : a))
        : [nextAd, ...ads];
      await onSaveConfig({ ads: updated });
      resetForm();
      onCatalogChanged?.();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Unable to save ad.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (ad: MarketplaceAd) => {
    setEditId(ad.id);
    setTitle(ad.title);
    setSubtitle(ad.subtitle || '');
    setBadgeLabel(ad.badgeLabel || 'Sponsored');
    setCtaLabel(ad.ctaLabel || 'Shop Now');
    setImageUrl(ad.imageUrl || '');
    setPlacement(ad.placement || 'home_top');
    setTargetType(ad.targetType || 'deals');
    setTargetValue(ad.targetValue || '');
    setAccentTheme(ad.accentTheme || 'emerald_gold');
    setPriority(String(ad.priority ?? 20));
    setStartsAt(toLocalDt(ad.startsAtMs));
    setEndsAt(toLocalDt(ad.endsAtMs));
    setActive(ad.active !== false);
  };

  return (
    <div className="space-y-4 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#202C33] pb-2.5">
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-[#F5D67B]" />
          <div>
            <h3 className="text-sm font-bold text-white">
              {editId ? 'Edit Marketplace Ad' : 'Marketplace Admin Ads Manager'}
            </h3>
            <p className="text-[11px] text-[#8696A0]">
              Add sponsored ads with image upload, store/product/link targets, schedules, and real view &amp; click counts.
            </p>
          </div>
        </div>
        {editId && (
          <button
            type="button"
            onClick={resetForm}
            className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] text-[#8696A0]"
          >
            Cancel Edit
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Ad Title *</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Eid Mega Gadget Drop"
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#D4AF37]"
          />
        </label>
        <label className="space-y-1 sm:col-span-1 lg:col-span-2">
          <span className="text-[11px] text-[#8696A0]">Subtitle / Description</span>
          <input
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Free delivery on featured items this week"
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#D4AF37]"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Ad Placement</span>
          <select
            value={placement}
            onChange={(e) => setPlacement(e.target.value as MarketplaceAdPlacement)}
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          >
            <option value="home_top">Top (Below Hero / Story)</option>
            <option value="home_mid">Mid-Page Strip</option>
            <option value="inline_feed">Before Product Feed</option>
            <option value="home_bottom">Bottom Promo Slot</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Ad Label</span>
          <input
            value={badgeLabel}
            onChange={(e) => setBadgeLabel(e.target.value)}
            placeholder="Sponsored"
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Button Label</span>
          <input
            value={ctaLabel}
            onChange={(e) => setCtaLabel(e.target.value)}
            placeholder="Shop Now"
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Color Theme</span>
          <select
            value={accentTheme}
            onChange={(e) => setAccentTheme(e.target.value as MarketplaceAdTheme)}
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          >
            <option value="emerald_gold">Emerald &amp; Gold</option>
            <option value="sunset">Sunset Orange</option>
            <option value="midnight">Midnight Slate</option>
            <option value="crimson">Crimson Red</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Click Destination</span>
          <select
            value={targetType}
            onChange={(e) => {
              const next = e.target.value as MarketplaceAdTargetType;
              setTargetType(next);
              if (next === 'deals' || next === 'vouchers' || next === 'mall') setTargetValue(next);
              else if (next === 'category') setTargetValue(categories[0]?.id || '');
              else if (next === 'store') setTargetValue(approvedSellers[0]?.sellerId || '');
              else if (next === 'product') setTargetValue(activeProducts[0]?.id || '');
              else setTargetValue('');
            }}
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          >
            <option value="deals">Flash / Discount Deals</option>
            <option value="vouchers">Voucher Center</option>
            <option value="mall">Official Mall</option>
            <option value="product">Specific Product</option>
            <option value="store">Specific Store</option>
            <option value="category">Specific Category</option>
            <option value="external_url">External URL (https://)</option>
          </select>
        </label>

        {targetType === 'product' && (
          <label className="space-y-1">
            <span className="text-[11px] text-[#8696A0]">Select Product</span>
            <select
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            >
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (৳{p.sellingPriceBdt})
                </option>
              ))}
            </select>
          </label>
        )}
        {targetType === 'store' && (
          <label className="space-y-1">
            <span className="text-[11px] text-[#8696A0]">Select Store</span>
            <select
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            >
              {approvedSellers.map((s) => (
                <option key={s.sellerId} value={s.sellerId}>
                  {s.storeName}
                </option>
              ))}
            </select>
          </label>
        )}
        {targetType === 'category' && (
          <label className="space-y-1">
            <span className="text-[11px] text-[#8696A0]">Select Category</span>
            <select
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {targetType === 'external_url' && (
          <label className="space-y-1">
            <span className="text-[11px] text-[#8696A0]">External URL</span>
            <input
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              placeholder="https://example.com/offer"
              className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
          </label>
        )}

        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Priority (higher shows first)</span>
          <input
            type="number"
            min={0}
            max={999}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          />
        </label>

        <div className="space-y-1 sm:col-span-2">
          <span className="text-[11px] text-[#8696A0]">Ad Image (Upload or Paste URL)</span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://... or upload an image"
              className="min-w-0 flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D4AF37]/45 bg-[#0B141A] px-3 py-2 font-bold text-[#F5D67B] hover:bg-[#1A262E]">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploading ? 'Uploading...' : 'Upload'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handleImageUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">Start Schedule (optional)</span>
          <input
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] text-[#8696A0]">End Schedule (optional)</span>
          <input
            type="datetime-local"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
            className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
          />
        </label>
      </div>

      {imageUrl && (
        <div className="flex items-center gap-3 rounded-xl border border-[#2A3942] bg-[#0B141A] p-2.5">
          <img
            src={imageUrl}
            alt="Ad preview"
            className="h-14 w-24 rounded-lg border border-[#2A3942] object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold text-white">{title || 'Untitled Ad'}</p>
            <p className="text-[10.5px] text-[#8696A0]">
              {PLACEMENT_LABELS[placement]} · {badgeLabel || 'Sponsored'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setImageUrl('')}
            className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[10.5px] text-rose-300"
          >
            Remove
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>Ad Active</span>
        </label>
        <button
          type="button"
          disabled={saving || !title.trim()}
          onClick={() => void handleSaveAd()}
          className="rounded-xl bg-[#D4AF37] px-5 py-2 font-extrabold text-[#041A12] hover:bg-[#F5D67B] disabled:opacity-50"
        >
          {saving ? 'Saving...' : editId ? 'Save Ad Changes' : 'Publish Ad'}
        </button>
      </div>

      {/* Configured Ads List */}
      <div className="space-y-2 border-t border-[#202C33] pt-3">
        <h4 className="font-bold text-white">Active &amp; Saved Ads ({ads.length})</h4>
        {ads.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#2A3942] bg-[#0B141A] p-4 text-center text-[#8696A0]">
            No ads added yet. Create your first Marketplace ad above.
          </p>
        ) : (
          ads.map((ad) => (
            <div
              key={ad.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                {ad.imageUrl && (
                  <img
                    src={ad.imageUrl}
                    alt={ad.title}
                    className="h-11 w-16 shrink-0 rounded-lg border border-[#2A3942] object-cover"
                  />
                )}
                <div className="min-w-0">
                  <p className="truncate font-bold text-white">
                    {ad.title}{' '}
                    <span className="font-normal text-[#8696A0]">
                      · {PLACEMENT_LABELS[ad.placement] || ad.placement}
                    </span>
                  </p>
                  <p className="text-[10.5px] text-[#8696A0]">
                    <span className={ad.active ? 'font-bold text-[#32E36E]' : 'font-bold text-rose-300'}>
                      {ad.active ? 'LIVE' : 'PAUSED'}
                    </span>{' '}
                    · Priority {ad.priority} · {ad.targetType.replace(/_/g, ' ')}
                  </p>
                  <div className="mt-0.5 flex items-center gap-3 text-[10.5px] text-[#CBD5E1] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3 w-3 text-sky-300" /> {ad.impressionsCount || 0} views
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MousePointerClick className="h-3 w-3 text-[#F5D67B]" /> {ad.clicksCount || 0} clicks
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    const next = ads.map((x) => (x.id === ad.id ? { ...x, active: !x.active } : x));
                    await onSaveConfig({ ads: next });
                    onCatalogChanged?.();
                  }}
                  className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  {ad.active ? 'Pause' : 'Activate'}
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(ad)}
                  aria-label="Edit ad"
                  className="rounded-lg border border-[#2A3942] p-1.5 text-white"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const next = ads.filter((x) => x.id !== ad.id);
                    await onSaveConfig({ ads: next });
                    if (editId === ad.id) resetForm();
                    onCatalogChanged?.();
                  }}
                  aria-label="Delete ad"
                  className="rounded-lg border border-rose-500/40 p-1.5 text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
