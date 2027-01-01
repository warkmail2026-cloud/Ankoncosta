import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Lock, Sparkles, Zap } from 'lucide-react';
import type { PetCatalogItem, PetSystemConfig, PetUniverseUserProfile } from '../../types';
import {
  ensurePetUniverseProfileInitialized,
  equipOwnedPetInstance,
  fetchAccountXpSummary,
  fetchUniverseProfileFromServer,
  purchasePetWithAccountXpServer,
  resolveCatalogList,
  subscribePetUniverseProfile,
  toggleFavoriteOwnedPet,
} from '../../services/petUniverseService';
import { getResolvedAbilitiesForPet, PET_RARITY_META } from '../../services/petUniverseCatalog';
import { fetchPetXpProfile } from '../../services/petProgressionService';
import { resolvePetArtworkUrl } from '../../services/petStoreArtwork';
import { LiveAnimatedPet } from '../LiveAnimatedPet';

interface ViewProps {
  uid: string;
  petConfig?: PetSystemConfig;
  initialTab?: 'collection' | 'shop' | 'wallet';
  onNotice?: (msg: string) => void;
}

export const PetShopAndInventoryView: React.FC<ViewProps> = ({
  uid,
  petConfig,
  initialTab = 'shop',
  onNotice,
}) => {
  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [accountXpAvailable, setAccountXpAvailable] = useState<number>(0);
  const [accountLevel, setAccountLevel] = useState<number>(1);
  const [petLevel, setPetLevel] = useState<number>(1);
  const [catalog, setCatalog] = useState<PetCatalogItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<'collection' | 'shop' | 'wallet'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [rarityFilter, setRarityFilter] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void ensurePetUniverseProfileInitialized(uid);
    const unsubProf = subscribePetUniverseProfile(uid, undefined, (p) => active && setProfile(p));
    setCatalog(resolveCatalogList(petConfig));
    void fetchUniverseProfileFromServer()
      .then((res) => {
        if (!active) return;
        setProfile(res.profile);
        setAccountXpAvailable(res.xpSummary.xpAvailable);
        setAccountLevel(res.xpSummary.level || 1);
        if (res.petXpProfile?.level) setPetLevel(res.petXpProfile.level);
      })
      .catch(() => {});
    void fetchPetXpProfile(uid)
      .then((xp) => active && xp?.level && setPetLevel(xp.level))
      .catch(() => {});
    const onXpEvt = (e: Event) => {
      const rem = (e as CustomEvent<{ xpRemaining?: number }>).detail?.xpRemaining;
      if (typeof rem === 'number') setAccountXpAvailable(rem);
      else void fetchAccountXpSummary().then((s) => active && setAccountXpAvailable(s.xpAvailable)).catch(() => {});
    };
    window.addEventListener('nexus:account-xp-updated', onXpEvt);
    return () => {
      active = false;
      unsubProf();
      window.removeEventListener('nexus:account-xp-updated', onXpEvt);
    };
  }, [uid, petConfig]);

  const handleBuyWithXp = async (item: PetCatalogItem) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const res = await purchasePetWithAccountXpServer({
        catalogId: item.id,
        equipNow: true,
      });
      setProfile(res.profile);
      setAccountXpAvailable(res.xpRemaining);
      onNotice?.(`Adopted ${res.adoptedPet.nickname} for ${res.xpSpent.toLocaleString()} Account XP!`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not adopt pet.');
    } finally {
      setBusyId(null);
    }
  };

  const uCfg = petConfig?.universeConfig;
  const effectiveLevel = Math.max(accountLevel, petLevel);
  const ownedPets = profile?.ownedPets || [];
  const ownedCatalogIds = useMemo(() => new Set(ownedPets.map((p) => p.catalogId)), [ownedPets]);

  const categoryOptions = useMemo(() => {
    const s = new Set<string>();
    for (const c of catalog) {
      if (c.categoryGroup) s.add(c.categoryGroup);
    }
    return ['All', ...Array.from(s)];
  }, [catalog]);

  const collectionValueTotal = useMemo(() => {
    const map = new Map(catalog.map((c) => [c.id, c.collectionValue]));
    return ownedPets.reduce((s, p) => s + (map.get(p.catalogId) || 100), 0);
  }, [catalog, ownedPets]);

  const purchaseHistory = profile?.purchaseHistory || [];

  return (
    <div className="space-y-4">
      {/* Account XP Bar */}
      <div className="p-3.5 rounded-2xl bg-[#111B21] border border-[#25D366]/30 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center">
            <Zap className="w-4 h-4" />
          </span>
          <div>
            <p className="text-[11px] text-[#8696A0]">Account XP Balance (Pet Store)</p>
            <p className="text-sm font-bold text-[#E9EDEF] tabular-nums">
              {accountXpAvailable.toLocaleString()} XP · Value: {collectionValueTotal.toLocaleString()} pts
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('collection')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'collection' ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#AEBAC1]'
            }`}
          >
            My Pets ({ownedPets.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('shop')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'shop' ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#AEBAC1]'
            }`}
          >
            XP Pet Store
          </button>
          <button
            type="button"
            onClick={() => setTab('wallet')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'wallet' ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#AEBAC1]'
            }`}
          >
            XP Ledger ({purchaseHistory.length})
          </button>
        </div>
      </div>

      {tab === 'collection' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ownedPets.map((pet) => {
            const isEquipped = pet.instanceId === profile?.equippedPetId;
            const rMeta = PET_RARITY_META[pet.rarity] || PET_RARITY_META.Common;
            const abilities = getResolvedAbilitiesForPet(pet.catalogId, uCfg);
            return (
              <div
                key={pet.instanceId}
                className={`p-3.5 rounded-2xl bg-[#111B21] border ${
                  isEquipped ? 'border-[#25D366]' : 'border-[#2A3942]'
                } flex items-center gap-3.5`}
              >
                <div className="w-16 h-16 rounded-2xl bg-[#182229] border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden">
                  {resolvePetArtworkUrl(pet.catalogId, pet.imageUrl) ? (
                    <img
                      src={resolvePetArtworkUrl(pet.catalogId, pet.imageUrl)}
                      alt={pet.nickname}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <LiveAnimatedPet species={pet.species} size={52} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h5 className="text-xs font-bold text-[#E9EDEF] truncate">{pet.nickname}</h5>
                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-semibold ${rMeta.bg} ${rMeta.color} border ${rMeta.border}`}>
                      {pet.rarity}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8696A0] capitalize mt-0.5">
                    {pet.species} · {abilities.length} abilities · {pet.serialCode || 'STARTER'}
                  </p>
                  <div className="flex items-center gap-2 mt-2">
                    {isEquipped ? (
                      <span className="px-2.5 py-1 rounded-lg bg-[#25D366]/20 text-[#25D366] text-[10.5px] font-bold flex items-center gap-1">
                        <Check className="w-3 h-3" /> Equipped
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void equipOwnedPetInstance(uid, pet.instanceId)}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-[10.5px] font-semibold"
                      >
                        Equip
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void toggleFavoriteOwnedPet(uid, pet.instanceId)}
                      className={`px-2 py-1 rounded-lg text-[10.5px] font-medium ${
                        pet.isFavorite ? 'text-rose-400 bg-rose-500/15' : 'text-[#8696A0] bg-[#202C33]'
                      }`}
                    >
                      {pet.isFavorite ? '♥ Favorite' : '♡'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'shop' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pets by name, category, or ability..."
              className="flex-1 min-w-[160px] h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] placeholder-[#8696A0]"
            />
            <select
              value={rarityFilter}
              onChange={(e) => setRarityFilter(e.target.value)}
              aria-label="Filter by rarity"
              className="h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
            >
              {['All', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythical', 'Secret'].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
            {categoryOptions.map((c) => {
              const count =
                c === 'All'
                  ? catalog.length
                  : catalog.filter((item) => (item.categoryGroup?.trim() || 'Other Companions') === c).length;
              const active = categoryFilter === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategoryFilter(c)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-[#25D366] text-[#0B141A] border-[#25D366]'
                      : 'bg-[#111B21] text-[#AEBAC1] border-[#2A3942] hover:border-[#25D366]/50'
                  }`}
                >
                  {c} <span className={active ? 'opacity-80' : 'opacity-60'}>({count})</span>
                </button>
              );
            })}
          </div>
          {(() => {
            const q = searchQuery.trim().toLowerCase();
            const filtered = catalog.filter((item) => {
              if (rarityFilter !== 'All' && item.rarity !== rarityFilter) return false;
              const itemCat = item.categoryGroup?.trim() || 'Other Companions';
              if (categoryFilter !== 'All' && itemCat !== categoryFilter) return false;
              if (!q) return true;
              return (
                item.name.toLowerCase().includes(q) ||
                item.species.toLowerCase().includes(q) ||
                itemCat.toLowerCase().includes(q) ||
                (item.description || '').toLowerCase().includes(q)
              );
            });
            const grouped = new Map<string, PetCatalogItem[]>();
            for (const item of filtered) {
              const cat = item.categoryGroup?.trim() || 'Other Companions';
              const list = grouped.get(cat);
              if (list) list.push(item);
              else grouped.set(cat, [item]);
            }
            if (filtered.length === 0) {
              return (
                <div className="p-6 rounded-2xl bg-[#111B21] border border-[#2A3942] text-center text-xs text-[#8696A0]">
                  No pets match this category or filter.
                </div>
              );
            }
            return (
              <div className="space-y-4">
                {Array.from(grouped.entries()).map(([category, items]) => (
                  <section key={category} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <span className="w-1.5 h-3.5 rounded-full bg-[#25D366]" />
                        <h5 className="text-[11px] font-bold uppercase tracking-wider text-[#E9EDEF]">
                          {category}
                        </h5>
                        <span className="px-2 py-0.5 rounded-full bg-[#202C33] text-[10px] font-semibold text-[#8696A0]">
                          {items.length}
                        </span>
                      </div>
                      {categoryFilter === 'All' && (
                        <button
                          type="button"
                          onClick={() => setCategoryFilter(category)}
                          className="text-[10.5px] font-semibold text-[#25D366] hover:underline"
                        >
                          View only
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {items.map((item) => {
                        const owned = ownedCatalogIds.has(item.id);
                        const multiAllowed = Boolean(uCfg?.allowMultiplePetOwnership || item.allowMultipleOwnership);
                        const priceXp = Math.max(0, Math.round(item.priceXp ?? item.priceCoins ?? 0));
                        const reqLv = Math.max(1, item.requiredUserLevel || 1);
                        const canAfford = accountXpAvailable >= priceXp;
                        const meetsLv = effectiveLevel >= reqLv;
                        const rMeta = PET_RARITY_META[item.rarity] || PET_RARITY_META.Common;
                        const busy = busyId === item.id;
                        const abilities = getResolvedAbilitiesForPet(item.id, uCfg);

                        return (
                          <div
                            key={item.id}
                            className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex flex-col justify-between gap-3"
                          >
                            <div className="flex items-start gap-3">
                              <div className="w-16 h-16 rounded-xl bg-[#182229] border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden">
                                {resolvePetArtworkUrl(item.id, item.imageUrl) ? (
                                  <img
                                    src={resolvePetArtworkUrl(item.id, item.imageUrl)}
                                    alt={item.name}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <LiveAnimatedPet species={item.species} size={50} />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <h5 className="text-xs font-bold text-[#E9EDEF] truncate">{item.name}</h5>
                                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-semibold ${rMeta.bg} ${rMeta.color} border ${rMeta.border}`}>
                                    {item.rarity}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#8696A0] line-clamp-2 mt-1">{item.description}</p>
                                <p className="text-[10px] text-[#25D366] mt-1 truncate">
                                  {abilities.length} Tiers · {abilities[0]?.name} / {abilities[2]?.name}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-[#2A3942]">
                              <span className="text-xs font-bold text-amber-300 tabular-nums">
                                {priceXp === 0 ? 'Starter Free' : `⚡ ${priceXp.toLocaleString()} XP`}
                              </span>
                              {owned && !multiAllowed ? (
                                <span className="px-3 py-1.5 rounded-xl bg-[#25D366]/20 text-[#25D366] text-xs font-semibold flex items-center gap-1">
                                  <Check className="w-3.5 h-3.5" /> Owned
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy || !canAfford || !meetsLv || Boolean(item.releasePaused)}
                                  onClick={() => void handleBuyWithXp(item)}
                                  className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  {busy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : !meetsLv ? (
                                    <Lock className="w-3.5 h-3.5" />
                                  ) : (
                                    <Sparkles className="w-3.5 h-3.5" />
                                  )}
                                  <span>{!meetsLv ? `Lv.${reqLv}` : !canAfford ? 'Need XP' : 'Adopt (XP)'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {tab === 'wallet' && (
        <div className="space-y-2">
          {purchaseHistory.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#111B21] border border-[#2A3942] text-center text-xs text-[#8696A0]">
              No Account XP store purchases recorded yet.
            </div>
          ) : (
            purchaseHistory.map((tx) => (
              <div
                key={tx.id}
                className="p-3 rounded-xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between text-xs"
              >
                <div>
                  <p className="font-semibold text-[#E9EDEF]">{tx.itemName}</p>
                  <p className="text-[10px] text-[#8696A0]">{new Date(tx.purchasedAtMs).toLocaleString()}</p>
                </div>
                <span className="font-mono font-bold text-rose-400">
                  -{(tx.costXp ?? tx.costCoins ?? 0).toLocaleString()} XP
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
