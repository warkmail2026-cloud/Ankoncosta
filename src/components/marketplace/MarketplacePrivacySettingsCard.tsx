import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type {
  MarketplaceProfileVisibility,
  MarketplaceShoppingCollection,
} from '../../types/marketplace';
import {
  DEFAULT_MARKETPLACE_VISIBILITY,
  fetchMyMarketplaceVisibility,
  saveMyMarketplaceVisibility,
} from '../../services/marketplaceIdentityService';

const TOGGLE_ITEMS: Array<{
  key: keyof MarketplaceProfileVisibility;
  label: string;
  desc: string;
}> = [
  {
    key: 'showBuyerBadge',
    label: 'Show Buyer Badge',
    desc: 'Display clickable BUYER badge next to your name across profiles and chats.',
  },
  {
    key: 'showSellerBadge',
    label: 'Show Seller Badge',
    desc: 'Display VERIFIED SELLER badge when approved. Hiding never revokes verification.',
  },
  {
    key: 'showStoreOnPublicProfile',
    label: 'Show Store on Public Profile',
    desc: 'Show your Marketplace store section on your personal social profile.',
  },
  {
    key: 'showProductsOnPublicProfile',
    label: 'Show Products on Public Profile',
    desc: 'Allow visitors to browse your active products from your profile & store link.',
  },
  {
    key: 'showPublicReviews',
    label: 'Show Public Reviews',
    desc: 'Show your published product reviews on your Public Buyer Profile & store.',
  },
  {
    key: 'showStoreFollowers',
    label: 'Show Store Followers',
    desc: 'Display follower count on your public seller store and profile summary.',
  },
  {
    key: 'showShoppingCollections',
    label: 'Show Shopping Collections',
    desc: 'Show public shopping collections you created on your Buyer Profile.',
  },
];

export const MarketplacePrivacySettingsCard: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');
  const [visibility, setVisibility] = useState<MarketplaceProfileVisibility>(
    DEFAULT_MARKETPLACE_VISIBILITY
  );
  const [publicBio, setPublicBio] = useState('');
  const [interestsInput, setInterestsInput] = useState('');
  const [collections, setCollections] = useState<MarketplaceShoppingCollection[]>([]);
  const [newColTitle, setNewColTitle] = useState('');

  useEffect(() => {
    let alive = true;
    fetchMyMarketplaceVisibility()
      .then((res) => {
        if (!alive) return;
        setVisibility(res.visibility);
        setPublicBio(res.publicBio || '');
        setInterestsInput((res.shoppingInterests || []).join(', '));
        setCollections(res.collections || []);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'Unable to load privacy controls.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const flashSaved = (text = 'Marketplace visibility saved.') => {
    setSavedNotice(text);
    setTimeout(() => setSavedNotice((cur) => (cur === text ? '' : cur)), 2800);
  };

  const handleToggle = async (key: keyof MarketplaceProfileVisibility) => {
    const prev = visibility;
    const next = { ...visibility, [key]: !visibility[key] };
    setVisibility(next);
    setError('');
    try {
      await saveMyMarketplaceVisibility({ visibility: next });
      flashSaved();
    } catch (err) {
      setVisibility(prev);
      setError(err instanceof Error ? err.message : 'Failed to save toggle.');
    }
  };

  const handleSaveDetails = async () => {
    setSaving(true);
    setError('');
    try {
      const interests = interestsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      const res = await saveMyMarketplaceVisibility({
        visibility,
        publicBio,
        shoppingInterests: interests,
        collections,
      });
      setCollections(res.collections || []);
      flashSaved('Public Buyer Profile & visibility updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCollection = () => {
    const title = newColTitle.trim();
    if (!title) return;
    setCollections((prev) => [
      ...prev,
      {
        id: `mcol_${Date.now().toString(36)}`,
        title: title.slice(0, 60),
        description: '',
        productIds: [],
        isPublic: true,
        createdAtMs: Date.now(),
      },
    ]);
    setNewColTitle('');
  };

  return (
    <div className="mt-4 rounded-2xl border border-[#25D366]/25 bg-white p-4 shadow-sm dark:border-[#24323B] dark:bg-[#111B21]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#25D366]/15 text-[#25D366]">
            <Eye className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Marketplace Profile Visibility
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
              Control what others see about your Buyer & Seller identity.
            </p>
          </div>
        </div>
        {savedNotice && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#25D366]/15 px-2.5 py-1 text-[10px] font-bold text-emerald-700 dark:text-[#25D366]">
            <CheckCircle2 className="h-3 w-3" /> Saved
          </span>
        )}
      </div>

      {error && (
        <p className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-500">
          {error}
        </p>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-[#0B141A]" />
      ) : (
        <div className="space-y-4">
          {/* 7 real ON/OFF controls */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 dark:divide-[#202C33] dark:border-[#202C33]">
            {TOGGLE_ITEMS.map((item) => {
              const enabled = visibility[item.key];
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      {item.label}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">
                      {item.desc}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => void handleToggle(item.key)}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                      enabled ? 'bg-[#25D366]' : 'bg-slate-300 dark:bg-[#2A3942]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        enabled ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Public Buyer Bio & Interests */}
          <div className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-[#202C33] dark:bg-[#0B141A]/60">
            <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              <ShoppingBag className="h-3.5 w-3.5 text-sky-500" /> Public Buyer Bio & Interests
            </p>
            <textarea
              value={publicBio}
              onChange={(e) => setPublicBio(e.target.value)}
              rows={2}
              maxLength={320}
              placeholder="Share what products or categories you enjoy discovering..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#25D366] dark:border-[#2A3942] dark:bg-[#111B21]"
            />
            <input
              value={interestsInput}
              onChange={(e) => setInterestsInput(e.target.value)}
              placeholder="Interests (comma separated, e.g. Gadgets, Fashion, Gaming)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#25D366] dark:border-[#2A3942] dark:bg-[#111B21]"
            />

            {/* Collections */}
            <div className="pt-1 space-y-2">
              <div className="flex gap-2">
                <input
                  value={newColTitle}
                  onChange={(e) => setNewColTitle(e.target.value)}
                  placeholder="New shopping collection title"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-[#25D366] dark:border-[#2A3942] dark:bg-[#111B21]"
                />
                <button
                  type="button"
                  onClick={handleAddCollection}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white dark:bg-[#202C33]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
              {collections.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-[#24323B] dark:bg-[#111B21]"
                >
                  <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                    {c.title}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCollections((prev) =>
                          prev.map((x) =>
                            x.id === c.id ? { ...x, isPublic: !x.isPublic } : x
                          )
                        )
                      }
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        c.isPublic
                          ? 'bg-[#25D366]/15 text-emerald-700 dark:text-[#25D366]'
                          : 'bg-slate-200 text-slate-600 dark:bg-[#202C33] dark:text-[#8696A0]'
                      }`}
                    >
                      {c.isPublic ? 'Public' : 'Private'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCollections((prev) => prev.filter((x) => x.id !== c.id))
                      }
                      className="text-slate-400 hover:text-rose-500"
                      aria-label="Delete collection"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveDetails()}
              className="w-full rounded-xl bg-[#25D366] py-2 text-xs font-bold text-[#0B141A] transition hover:brightness-105 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Bio, Interests & Collections'}
            </button>
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-2.5 text-[10px] text-slate-500 dark:bg-[#0B141A] dark:text-[#8696A0]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#25D366]" />
            <span>
              Hiding a badge or store section never revokes seller verification or deletes your store. Private orders, addresses, payments, and messages are always protected.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
