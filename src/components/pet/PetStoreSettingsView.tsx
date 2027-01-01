import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CreditCard,
  Crown,
  Gamepad2,
  Heart,
  Loader2,
  Lock,
  Pencil,
  Search,
  Sparkles,
  Store,
  X,
  Zap,
} from 'lucide-react';
import type {
  NexusBankAccount,
  NexusBankCard,
  OwnedPetInstance,
  PetAbilityType,
  PetAnimationState,
  PetCatalogItem,
  PetPersonalityId,
  PetRarity,
  PetSystemConfig,
  PetUniverseUserProfile,
  PetXpProfile,
} from '../../types';
import {
  ensurePetUniverseProfileInitialized,
  equipOwnedPetInstance,
  fetchAccountXpSummary,
  fetchUniverseProfileFromServer,
  purchasePetWithAccountXpServer,
  purchasePetWithBankCardServer,
  renameOwnedPetInstance,
  resolveCatalogList,
  subscribePetUniverseProfile,
  toggleFavoriteOwnedPet,
} from '../../services/petUniverseService';
import {
  getResolvedAbilitiesForPet,
  PET_PERSONALITIES,
  PET_RARITY_META,
} from '../../services/petUniverseCatalog';
import { fetchPetXpProfile } from '../../services/petProgressionService';
import { subscribePetSystemConfig } from '../../services/petSystemService';
import { resolvePetArtworkUrl } from '../../services/petStoreArtwork';
import { fetchNexusBankWorkspace } from '../../services/nexusBankService';
import { LiveAnimatedPet } from '../LiveAnimatedPet';
import { PetUniverseHub } from './PetUniverseHub';

interface PetStoreSettingsViewProps {
  uid: string;
  userName?: string;
  petConfig?: PetSystemConfig;
  onNotice?: (type: 'ok' | 'err', msg: string) => void;
}

const RARITY_FILTERS: Array<'All' | PetRarity> = [
  'All',
  'Common',
  'Uncommon',
  'Rare',
  'Epic',
  'Legendary',
  'Mythical',
  'Secret',
];

const TIER_LABELS: Record<PetAbilityType, string> = {
  passive: 'Passive',
  active: 'Active',
  special: 'Special',
  exclusive: 'Exclusive',
  evolution: 'Evolution',
};

const PetArtworkThumb: React.FC<{
  item: {
    id?: string;
    catalogId?: string;
    name: string;
    species: PetCatalogItem['species'];
    imageUrl?: string;
  };
  size?: number;
  previewState?: PetAnimationState;
  forceAnimated?: boolean;
}> = ({ item, size = 64, previewState = 'idle', forceAnimated = false }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedUrl = resolvePetArtworkUrl(item.catalogId || item.id, item.imageUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (!forceAnimated && resolvedUrl && !imgFailed) {
    return (
      <img
        src={resolvedUrl}
        alt={item.name}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover select-none"
      />
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center">
      <LiveAnimatedPet species={item.species} state={previewState} size={size} />
    </div>
  );
};

export const PetStoreSettingsView: React.FC<PetStoreSettingsViewProps> = ({
  uid,
  userName,
  petConfig: externalConfig,
  onNotice,
}) => {
  const [liveConfig, setLiveConfig] = useState<PetSystemConfig | undefined>(externalConfig);
  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [accountXpAvailable, setAccountXpAvailable] = useState<number>(0);
  const [accountLevel, setAccountLevel] = useState<number>(1);
  const [petXpProfile, setPetXpProfile] = useState<PetXpProfile | null>(null);
  const [activeTab, setActiveTab] = useState<'unique' | 'all' | 'owned' | 'history'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [rarityFilter, setRarityFilter] = useState<'All' | PetRarity>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [adoptedCelebration, setAdoptedCelebration] = useState<string | null>(null);

  // Preview & Adopt modal state
  const [selectedItem, setSelectedItem] = useState<PetCatalogItem | null>(null);
  const [customNickname, setCustomNickname] = useState('');
  const [chosenPersonality, setChosenPersonality] = useState<PetPersonalityId>('friendly');
  const [previewMode, setPreviewMode] = useState<'art' | 'live'>('art');
  const [previewAnimState, setPreviewAnimState] = useState<PetAnimationState>('idle');
  const [paymentMode, setPaymentMode] = useState<'xp' | 'bank_card'>('xp');
  const [bankAccount, setBankAccount] = useState<NexusBankAccount | null>(null);
  const [userCards, setUserCards] = useState<NexusBankCard[]>([]);

  // Inline rename state in My Pets tab
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Full Pet Universe Hub launcher
  const [hubOpen, setHubOpen] = useState(false);

  const notify = (type: 'ok' | 'err', text: string) => {
    setBannerMsg({ type, text });
    onNotice?.(type, text);
  };

  useEffect(() => {
    if (externalConfig) {
      setLiveConfig(externalConfig);
      return;
    }
    const unsubCfg = subscribePetSystemConfig((cfg) => setLiveConfig(cfg));
    return () => unsubCfg();
  }, [externalConfig]);

  useEffect(() => {
    if (!uid) return;
    let mounted = true;
    void ensurePetUniverseProfileInitialized(uid, userName).catch(() => {});
    const unsubProf = subscribePetUniverseProfile(uid, userName, (p) => {
      if (mounted) setProfile(p);
    });
    void fetchUniverseProfileFromServer()
      .then((res) => {
        if (!mounted) return;
        setProfile(res.profile);
        setAccountXpAvailable(res.xpSummary.xpAvailable);
        setAccountLevel(res.xpSummary.level || 1);
        if (res.petXpProfile) setPetXpProfile(res.petXpProfile);
      })
      .catch(() => {});
    void fetchNexusBankWorkspace()
      .then((ws) => {
        if (!mounted) return;
        setBankAccount(ws.account);
        setUserCards(ws.cards || []);
      })
      .catch(() => {});
    void fetchPetXpProfile(uid)
      .then((xp: PetXpProfile | null) => {
        if (mounted && xp) setPetXpProfile(xp);
      })
      .catch(() => {});
    const handleXpEvt = (e: Event) => {
      const rem = (e as CustomEvent<{ xpRemaining?: number }>).detail?.xpRemaining;
      if (typeof rem === 'number') setAccountXpAvailable(rem);
      else void fetchAccountXpSummary().then((s) => mounted && setAccountXpAvailable(s.xpAvailable)).catch(() => {});
    };
    window.addEventListener('nexus:account-xp-updated', handleXpEvt);
    return () => {
      mounted = false;
      unsubProf();
      window.removeEventListener('nexus:account-xp-updated', handleXpEvt);
    };
  }, [uid, userName]);

  const catalog = useMemo(() => resolveCatalogList(liveConfig), [liveConfig]);
  const uCfg = liveConfig?.universeConfig;
  const shopEnabled =
    uCfg?.petShopEnabled !== false &&
    uCfg?.allowXpPetPurchase !== false &&
    !uCfg?.storePurchasesPaused &&
    !uCfg?.globalMaintenanceMode &&
    !uCfg?.emergencyFreeze;

  const ownedPets = profile?.ownedPets || [];
  const ownedCatalogIds = useMemo(() => new Set(ownedPets.map((p) => p.catalogId)), [ownedPets]);
  const effectiveUserLevel = Math.max(accountLevel, petXpProfile?.level || 1);

  const categoryStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of catalog) {
      const cat = item.categoryGroup?.trim() || 'Other Companions';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [catalog]);

  const categoryOptions = useMemo(
    () => ['All', ...categoryStats.map((c) => c.name)],
    [categoryStats]
  );

  const collectionValueTotal = useMemo(() => {
    const byId = new Map(catalog.map((c) => [c.id, c]));
    return ownedPets.reduce((acc, owned) => {
      const cat = byId.get(owned.catalogId);
      if (cat?.collectionValue) return acc + cat.collectionValue;
      const mult = PET_RARITY_META[owned.rarity]?.valueMultiplier || 1;
      return acc + Math.round(60 * mult);
    }, 0);
  }, [catalog, ownedPets]);

  const equippedPet: OwnedPetInstance | undefined = useMemo(
    () => ownedPets.find((p) => p.instanceId === profile?.equippedPetId) || ownedPets[0],
    [ownedPets, profile?.equippedPetId]
  );

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (activeTab === 'unique' && !item.isUniqueStore && !item.featured && !item.isSecret) {
        return false;
      }
      if (rarityFilter !== 'All' && item.rarity !== rarityFilter) return false;
      const itemCat = item.categoryGroup?.trim() || 'Other Companions';
      if (categoryFilter !== 'All' && itemCat !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.species.toLowerCase().includes(q) ||
        itemCat.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.specialAbility.toLowerCase().includes(q)
      );
    });
  }, [catalog, activeTab, rarityFilter, categoryFilter, searchQuery]);

  const groupedCatalog = useMemo(() => {
    const map = new Map<string, PetCatalogItem[]>();
    for (const item of filteredCatalog) {
      const cat = item.categoryGroup?.trim() || 'Other Companions';
      const list = map.get(cat);
      if (list) list.push(item);
      else map.set(cat, [item]);
    }
    return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
  }, [filteredCatalog]);

  const selectedAbilities = useMemo(
    () => (selectedItem ? getResolvedAbilitiesForPet(selectedItem.id, uCfg) : []),
    [selectedItem, uCfg]
  );

  const openAdoptModal = (item: PetCatalogItem) => {
    setSelectedItem(item);
    setCustomNickname(item.name);
    setChosenPersonality(item.defaultPersonality);
    setPreviewMode(resolvePetArtworkUrl(item.id, item.imageUrl) ? 'art' : 'live');
    setPreviewAnimState('happy');
    setPaymentMode('xp');
  };

  const handleConfirmPurchase = async () => {
    if (!selectedItem || busyId || !uid) return;
    setBusyId(selectedItem.id);
    try {
      if (paymentMode === 'bank_card') {
        const res = await purchasePetWithBankCardServer({
          catalogId: selectedItem.id,
          customNickname,
          equipNow: true,
        });
        setProfile(res.profile);
        if (bankAccount) {
          setBankAccount({ ...bankAccount, balance: res.bankAccount.balance });
        }
        setAdoptedCelebration(`Welcome ${res.adoptedPet.nickname}! Adopted for ${selectedPriceCredits} NXC via NEXUS Bank Card.`);
        notify(
          'ok',
          `Adopted ${res.adoptedPet.nickname} (${res.adoptedPet.serialCode || selectedItem.name}) using your NEXUS Bank Card!`
        );
        setSelectedItem(null);
        return;
      }

      const res = await purchasePetWithAccountXpServer({
        catalogId: selectedItem.id,
        customNickname,
        equipNow: true,
      });
      setProfile(res.profile);
      setAccountXpAvailable(res.xpRemaining);
      setAdoptedCelebration(`Welcome ${res.adoptedPet.nickname}! Adopted for ${res.xpSpent.toLocaleString()} Account XP.`);
      notify(
        'ok',
        `Adopted ${res.adoptedPet.nickname} (${res.adoptedPet.serialCode || selectedItem.name}) using ${res.xpSpent.toLocaleString()} Account XP!`
      );
      setSelectedItem(null);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not complete pet adoption.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEquipPet = async (pet: OwnedPetInstance) => {
    if (!uid) return;
    setBusyId(pet.instanceId);
    try {
      await equipOwnedPetInstance(uid, pet.instanceId);
      notify('ok', `${pet.nickname} is now your active companion.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not equip companion.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveRename = async (pet: OwnedPetInstance) => {
    if (!uid) return;
    setBusyId(pet.instanceId);
    try {
      await renameOwnedPetInstance(uid, pet.instanceId, renameDraft);
      setRenamingId(null);
      notify('ok', 'Pet nickname updated.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not rename pet.');
    } finally {
      setBusyId(null);
    }
  };

  const selectedPriceXp = selectedItem ? Math.max(0, Math.round(selectedItem.priceXp ?? selectedItem.priceCoins ?? 0)) : 0;
  const selectedPriceCredits = selectedItem ? Math.max(1, Math.round(selectedItem.priceCoins || selectedItem.priceXp || 100)) : 100;
  const activeCard = userCards.find((c) => c.isDefault) || userCards[0] || null;
  const canAffordCurrent =
    paymentMode === 'bank_card'
      ? (bankAccount?.balance || 0) >= selectedPriceCredits
      : accountXpAvailable >= selectedPriceXp;
  const selectedReqLv = selectedItem ? Math.max(1, selectedItem.requiredUserLevel || 1) : 1;
  const selectedOwnedCount = selectedItem ? ownedPets.filter((p) => p.catalogId === selectedItem.id).length : 0;
  const selectedMultiAllowed = Boolean(uCfg?.allowMultiplePetOwnership || selectedItem?.allowMultipleOwnership);
  const selectedAtLimit = selectedItem
    ? selectedOwnedCount >= (selectedMultiAllowed ? Math.max(1, selectedItem.purchaseLimitPerUser || 5) : 1)
    : false;
  const purchaseHistory = profile?.purchaseHistory || [];

  return (
    <div className="space-y-4 p-3 sm:p-4 pb-8">
      {/* Admin Global Announcement Banner if set */}
      {uCfg?.announcementBanner && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs font-medium text-amber-700 dark:text-amber-300">
          {uCfg.announcementBanner}
        </div>
      )}

      {/* Adoption Celebration Banner */}
      {adoptedCelebration && (
        <div className="px-4 py-3 rounded-xl bg-[#25D366]/15 border border-[#25D366]/45 text-xs font-bold text-emerald-700 dark:text-[#6EE7B7] flex items-center justify-between gap-2 animate-fade-in">
          <span className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 shrink-0" />
            {adoptedCelebration}
          </span>
          <button type="button" onClick={() => setAdoptedCelebration(null)} aria-label="Close celebration">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inline Feedback Alert */}
      {bannerMsg && (
        <div
          role={bannerMsg.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            bannerMsg.type === 'ok'
              ? 'bg-[#25D366]/10 border-[#25D366]/35 text-emerald-700 dark:text-[#6EE7B7]'
              : 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            aria-label="Dismiss notice"
            className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Store Wallet & Active Companion Summary */}
      <div className="rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] overflow-hidden shrink-0">
              {equippedPet ? (
                <PetArtworkThumb
                  item={{
                    catalogId: equippedPet.catalogId,
                    name: equippedPet.nickname,
                    species: equippedPet.species,
                    imageUrl: equippedPet.imageUrl,
                  }}
                  size={44}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#25D366]">
                  <Store className="w-5 h-5" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                NEXUS XP Pet Store
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                {equippedPet
                  ? `Active: ${equippedPet.nickname} · ${equippedPet.rarity} · Lv.${petXpProfile?.level || 1}`
                  : 'Adopt unique companions using Account XP'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setHubOpen(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Gamepad2 className="w-4 h-4" />
            <span>Open Pet Universe 2.0</span>
          </button>
        </div>

        {/* Separated Economy Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-100 dark:border-[#202C33]">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Account XP (Store)</p>
            <p className="text-base font-bold text-amber-600 dark:text-amber-300 tabular-nums mt-0.5 flex items-center gap-1">
              <Zap className="w-4 h-4 shrink-0" />
              <span>{accountXpAvailable.toLocaleString()} XP</span>
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Pet Level &amp; XP</p>
            <p className="text-base font-bold text-sky-600 dark:text-sky-300 tabular-nums mt-0.5">
              Lv.{petXpProfile?.level || 1} ({(petXpProfile?.totalXp || 0).toLocaleString()} XP)
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Unique Pets Owned</p>
            <p className="text-base font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums mt-0.5">
              {ownedPets.length} / {catalog.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">Collection Value</p>
            <p className="text-base font-bold text-[#25D366] tabular-nums mt-0.5">
              {collectionValueTotal.toLocaleString()} pts
            </p>
          </div>
        </div>
      </div>

      {/* Store Sub-Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] overflow-x-auto max-w-full">
          {(
            [
              { id: 'unique', label: 'Unique Exclusives' },
              { id: 'all', label: `All Pets (${catalog.length})` },
              { id: 'owned', label: `My Pets (${ownedPets.length})` },
              { id: 'history', label: `XP History (${purchaseHistory.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeTab === t.id
                  ? 'bg-white dark:bg-[#25D366] text-slate-900 dark:text-[#0B141A] shadow-sm'
                  : 'text-slate-600 dark:text-[#AEBAC1] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {!shopEnabled && (activeTab === 'unique' || activeTab === 'all') && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
          {uCfg?.maintenanceMessage || 'Pet Store purchases are temporarily paused by Admin. Your existing companions remain safely in My Pets.'}
        </div>
      )}

      {/* Catalog Views (Unique Exclusives or Full Store) */}
      {(activeTab === 'unique' || activeTab === 'all') && (
        <div className="space-y-3">
          {/* Search + Category + Rarity Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 text-slate-400 dark:text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search pets, categories or abilities..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] text-xs text-slate-900 dark:text-[#E9EDEF] placeholder-slate-400 dark:placeholder-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]/50"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="h-10 px-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] text-xs font-medium text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]/50"
            >
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  Category: {c}
                </option>
              ))}
            </select>

            <select
              value={rarityFilter}
              onChange={(e) => setRarityFilter(e.target.value as 'All' | PetRarity)}
              aria-label="Filter by rarity"
              className="h-10 px-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] text-xs font-medium text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]/50"
            >
              {RARITY_FILTERS.map((r) => (
                <option key={r} value={r}>
                  Rarity: {r}
                </option>
              ))}
            </select>
          </div>

          {/* Clickable Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
            {categoryOptions.map((c) => {
              const count =
                c === 'All'
                  ? catalog.length
                  : categoryStats.find((s) => s.name === c)?.count || 0;
              const active = categoryFilter === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategoryFilter(c)}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-[#25D366] text-[#0B141A] border-[#25D366]'
                      : 'bg-white dark:bg-[#111B21] text-slate-600 dark:text-[#AEBAC1] border-slate-200 dark:border-[#22303A] hover:border-[#25D366]/50'
                  }`}
                >
                  {c} <span className={active ? 'opacity-80' : 'opacity-60'}>({count})</span>
                </button>
              );
            })}
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">No pets match this filter</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setRarityFilter('All');
                  setCategoryFilter('All');
                  setActiveTab('all');
                }}
                className="mt-2 px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold"
              >
                Show All Companions
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {groupedCatalog.map(({ category, items }) => (
                <section key={category} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-1.5 h-4 rounded-full bg-[#25D366] shrink-0" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-[#E9EDEF] truncate">
                        {category}
                      </h4>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1F2C33] text-[10px] font-semibold text-slate-600 dark:text-[#8696A0]">
                        {items.length} {items.length === 1 ? 'pet' : 'pets'}
                      </span>
                    </div>
                    {categoryFilter === 'All' && (
                      <button
                        type="button"
                        onClick={() => setCategoryFilter(category)}
                        className="text-[11px] font-semibold text-[#25D366] hover:underline shrink-0"
                      >
                        View only
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {items.map((item) => {
                      const isOwned = ownedCatalogIds.has(item.id);
                      const priceXp = Math.max(0, Math.round(item.priceXp ?? item.priceCoins ?? 0));
                      const reqLv = Math.max(1, item.requiredUserLevel || 1);
                      const canAfford = accountXpAvailable >= priceXp;
                      const meetsLv = effectiveUserLevel >= reqLv;
                      const isScheduledFuture = Boolean(item.scheduledReleaseAtMs && item.scheduledReleaseAtMs > Date.now());
                      const rMeta = PET_RARITY_META[item.rarity] || PET_RARITY_META.Common;

                      return (
                        <div
                          key={item.id}
                          className={`rounded-2xl bg-white dark:bg-[#111B21] border ${
                            isOwned
                              ? 'border-[#25D366]/55'
                              : item.isUniqueStore
                                ? 'border-amber-500/35 dark:border-amber-400/30'
                                : 'border-slate-200 dark:border-[#22303A]'
                          } overflow-hidden flex flex-col justify-between transition-colors`}
                        >
                          <button
                            type="button"
                            onClick={() => openAdoptModal(item)}
                            className="text-left group focus-visible:outline-none"
                          >
                            <div className="relative h-40 w-full bg-slate-100 dark:bg-[#0D161C] border-b border-slate-200 dark:border-[#202C33] overflow-hidden flex items-center justify-center">
                              <PetArtworkThumb item={item} size={92} previewState="happy" />
                              {isScheduledFuture && (
                                <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-slate-900/85 text-amber-300 text-[10px] font-bold">
                                  Releases {new Date(item.scheduledReleaseAtMs!).toLocaleDateString()}
                                </span>
                              )}
                            </div>

                            <div className="p-4 pb-2 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <h4 className="text-[15px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate group-hover:text-[#25D366] transition-colors">
                                  {item.name}
                                </h4>
                                <span className={`text-xs font-semibold shrink-0 ${rMeta.color}`}>
                                  {item.rarity}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
                                <span>{item.categoryGroup || item.species}</span>
                                <span aria-hidden="true">·</span>
                                <span>Req Lv.{reqLv}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">+{item.collectionValue} value</span>
                              </div>

                              <p className="text-xs text-slate-600 dark:text-[#AEBAC1] line-clamp-2 leading-relaxed pt-0.5">
                                {item.description}
                              </p>
                              <p className="text-[11px] text-emerald-700 dark:text-[#6EE7B7] font-medium truncate">
                                5-Tier Abilities · {item.specialAbility}
                              </p>
                            </div>
                          </button>

                          <div className="px-4 py-3 mt-1 border-t border-slate-100 dark:border-[#202C33] flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                              {priceXp === 0 ? 'Starter Free' : `${priceXp.toLocaleString()} XP`}
                            </span>

                            {isOwned && !uCfg?.allowMultiplePetOwnership && !item.allowMultipleOwnership ? (
                              <button
                                type="button"
                                onClick={() => setActiveTab('owned')}
                                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#25D366]/15 text-emerald-700 dark:text-[#25D366] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Owned</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openAdoptModal(item)}
                                className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                                  shopEnabled && canAfford && meetsLv && !isScheduledFuture && !item.releasePaused
                                    ? 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A]'
                                    : 'bg-slate-100 dark:bg-[#1F2C33] text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                                }`}
                              >
                                {!meetsLv ? <Lock className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                                <span>
                                  {item.releasePaused
                                    ? 'Paused'
                                    : !meetsLv
                                      ? `Lv.${reqLv}`
                                      : canAfford
                                        ? 'Adopt with XP'
                                        : 'Inspect'}
                                </span>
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
          )}
        </div>
      )}

      {/* Owned Unique Pets Collection */}
      {activeTab === 'owned' && (
        <div className="space-y-3">
          {ownedPets.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">No companions yet</p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                Browse the Store to adopt companions with Account XP.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ownedPets.map((pet) => {
                const isEquipped = pet.instanceId === equippedPet?.instanceId;
                const isEditing = renamingId === pet.instanceId;
                const busy = busyId === pet.instanceId;
                const rMeta = PET_RARITY_META[pet.rarity] || PET_RARITY_META.Common;

                return (
                  <div
                    key={pet.instanceId}
                    className={`p-3.5 rounded-2xl bg-white dark:bg-[#111B21] border ${
                      isEquipped ? 'border-[#25D366]' : 'border-slate-200 dark:border-[#22303A]'
                    } flex gap-3.5 items-start`}
                  >
                    <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] overflow-hidden shrink-0">
                      <PetArtworkThumb
                        item={{
                          catalogId: pet.catalogId,
                          name: pet.nickname,
                          species: pet.species,
                          imageUrl: pet.imageUrl,
                        }}
                        size={52}
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={renameDraft}
                            maxLength={32}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-[#1F2C33] border border-slate-300 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                            aria-label="New pet name"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSaveRename(pet)}
                            className="h-8 px-2.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-semibold shrink-0"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="h-8 px-2 rounded-lg bg-slate-200 dark:bg-[#202C33] text-xs text-slate-600 dark:text-[#AEBAC1] shrink-0"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h5 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                              {pet.nickname}
                            </h5>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(pet.instanceId);
                                setRenameDraft(pet.nickname);
                              }}
                              aria-label="Rename pet"
                              className="p-1 rounded-md text-slate-400 hover:text-[#25D366]"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </div>
                          <span className={`text-[11px] font-semibold shrink-0 ${rMeta.color}`}>
                            {pet.rarity}
                          </span>
                        </div>
                      )}

                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0] capitalize truncate">
                        {pet.species} · {pet.personality}
                        {pet.serialCode ? ` · ${pet.serialCode}` : ''}
                      </p>

                      {pet.specialAbility && (
                        <p className="text-[11px] text-emerald-700 dark:text-[#6EE7B7] truncate">
                          {pet.specialAbility}
                        </p>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        {isEquipped ? (
                          <span className="px-2.5 py-1 rounded-lg bg-[#25D366]/15 text-emerald-700 dark:text-[#25D366] text-[11px] font-semibold inline-flex items-center gap-1">
                            <Crown className="w-3 h-3" /> Equipped
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleEquipPet(pet)}
                            className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-slate-800 dark:text-[#E9EDEF] text-[11px] font-semibold"
                          >
                            Equip
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void toggleFavoriteOwnedPet(uid, pet.instanceId)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 ${
                            pet.isFavorite
                              ? 'text-rose-500 bg-rose-500/10'
                              : 'text-slate-500 dark:text-[#8696A0] bg-slate-100 dark:bg-[#202C33]'
                          }`}
                        >
                          <Heart className="w-3 h-3" />
                          <span>{pet.isFavorite ? 'Favorite' : 'Like'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* XP Purchase History Tab */}
      {activeTab === 'history' && (
        <div className="space-y-2">
          {purchaseHistory.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] text-center text-xs text-slate-500 dark:text-[#8696A0]">
              No XP store purchases yet. Adopt your next companion using Account XP!
            </div>
          ) : (
            purchaseHistory.map((p) => (
              <div
                key={p.id}
                className="p-3.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                    {p.itemName} ({p.kind.replace('_', ' ')})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    {new Date(p.purchasedAtMs).toLocaleString()}
                  </p>
                </div>
                <span className="font-mono font-bold tabular-nums shrink-0 text-rose-500 dark:text-rose-400">
                  -{(p.costXp ?? p.costCoins ?? 0).toLocaleString()} XP
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Interactive Adoption & 5-Tier Ability Preview Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyId) setSelectedItem(null);
          }}
        >
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#0B141A] border border-slate-200 dark:border-[#2A3942] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col safe-bottom">
            <div className="px-4 py-3.5 bg-slate-50 dark:bg-[#111B21] border-b border-slate-200 dark:border-[#2A3942] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                  {selectedItem.name}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                  {selectedItem.rarity} · {selectedItem.categoryGroup || selectedItem.species} · Req Lv.{selectedReqLv}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !busyId && setSelectedItem(null)}
                aria-label="Close preview"
                className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-slate-500 dark:text-[#8696A0] hover:bg-slate-200 dark:hover:bg-[#202C33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Showcase Stage */}
              <div className="rounded-2xl bg-slate-100 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] overflow-hidden">
                <div className="h-48 w-full flex items-center justify-center relative bg-slate-900">
                  <PetArtworkThumb
                    item={selectedItem}
                    size={120}
                    previewState={previewAnimState}
                    forceAnimated={previewMode === 'live' || !resolvePetArtworkUrl(selectedItem.id, selectedItem.imageUrl)}
                  />
                </div>
                <div className="p-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-[#202C33]">
                  {resolvePetArtworkUrl(selectedItem.id, selectedItem.imageUrl) ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('art')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                          previewMode === 'art'
                            ? 'bg-[#25D366] text-[#0B141A]'
                            : 'bg-slate-200 dark:bg-[#202C33] text-slate-700 dark:text-[#AEBAC1]'
                        }`}
                      >
                        Portrait
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('live')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                          previewMode === 'live'
                            ? 'bg-[#25D366] text-[#0B141A]'
                            : 'bg-slate-200 dark:bg-[#202C33] text-slate-700 dark:text-[#AEBAC1]'
                        }`}
                      >
                        Live Rig
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-500 dark:text-[#8696A0]">
                      Animated Rig Preview
                    </span>
                  )}

                  {(previewMode === 'live' || !resolvePetArtworkUrl(selectedItem.id, selectedItem.imageUrl)) && (
                    <div className="flex items-center gap-1">
                      {(['idle', 'happy', 'playing', 'jumping'] as PetAnimationState[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setPreviewAnimState(st)}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-medium capitalize ${
                            previewAnimState === st
                              ? 'bg-[#25D366]/20 text-[#25D366]'
                              : 'text-slate-500 dark:text-[#8696A0]'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <p className="text-xs text-slate-700 dark:text-[#E9EDEF] leading-relaxed">
                {selectedItem.lore || selectedItem.description}
              </p>

              {/* 5-Tier Ability Preview */}
              <div className="space-y-1.5">
                <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                  5 Unique Abilities
                </h5>
                <div className="space-y-1.5">
                  {selectedAbilities.map((ab) => (
                    <div
                      key={ab.id}
                      className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                          {ab.emoji} {ab.name} ({TIER_LABELS[ab.abilityType]})
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-[#8696A0] truncate">
                          {ab.description}
                        </p>
                      </div>
                      <span className="text-[10px] font-mono text-[#25D366] shrink-0">Lv.{ab.unlockLevel}</span>
                    </div>
                  ))}
                </div>
              </div>

              {!selectedAtLimit && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-[#202C33]">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#AEBAC1] mb-1">
                      Companion Nickname
                    </label>
                    <input
                      type="text"
                      maxLength={32}
                      value={customNickname}
                      onChange={(e) => setCustomNickname(e.target.value)}
                      placeholder={selectedItem.name}
                      className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#AEBAC1] mb-1">
                      Starting Personality
                    </label>
                    <select
                      value={chosenPersonality}
                      onChange={(e) => setChosenPersonality(e.target.value as PetPersonalityId)}
                      className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                    >
                      {PET_PERSONALITIES.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} — {p.description.slice(0, 24)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Dual Payment Method Toggle */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-[#202C33]">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#AEBAC1]">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMode('xp')}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                      paymentMode === 'xp'
                        ? 'bg-[#25D366]/15 border-[#25D366] text-slate-900 dark:text-white'
                        : 'bg-slate-50 dark:bg-[#111B21] border-slate-200 dark:border-[#22303A] text-slate-600 dark:text-[#8696A0]'
                    }`}
                  >
                    <Zap className="w-4 h-4 text-amber-500 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-none">Account XP</p>
                      <p className="text-[10px] opacity-75 mt-0.5 truncate">{accountXpAvailable.toLocaleString()} XP Avail</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('bank_card')}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                      paymentMode === 'bank_card'
                        ? 'bg-[#25D366]/15 border-[#25D366] text-slate-900 dark:text-white'
                        : 'bg-slate-50 dark:bg-[#111B21] border-slate-200 dark:border-[#22303A] text-slate-600 dark:text-[#8696A0]'
                    }`}
                  >
                    <CreditCard className="w-4 h-4 text-[#25D366] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-none">Bank Card</p>
                      <p className="text-[10px] opacity-75 mt-0.5 truncate">
                        {bankAccount ? `${bankAccount.balance.toLocaleString()} NXC` : 'Card Balance'}
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Payment Summary & Balance Verification */}
              {paymentMode === 'bank_card' ? (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[#25D366]" />
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-[#E9EDEF]">
                          {activeCard
                            ? `NEXUS ${activeCard.category.toUpperCase()} CARD (•• ${activeCard.last4})`
                            : 'NEXUS Virtual Card'}
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-[#8696A0]">
                          Status: <span className="text-[#25D366] font-semibold">{activeCard?.status?.toUpperCase() || 'ACTIVE'}</span> &bull; Balance: <strong className="text-white font-mono">{bankAccount ? `${bankAccount.balance.toLocaleString()} NXC` : '0 NXC'}</strong>
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-slate-500 dark:text-[#8696A0]">Card Price</p>
                      <p className="font-bold text-[#25D366] font-mono tabular-nums">
                        {selectedPriceCredits.toLocaleString()} NXC
                      </p>
                    </div>
                  </div>
                  {(bankAccount?.balance || 0) < selectedPriceCredits && (
                    <p className="text-[11px] text-rose-500 dark:text-rose-300">
                      Insufficient NEXUS Bank Card balance — need {(selectedPriceCredits - (bankAccount?.balance || 0)).toLocaleString()} more NXC. Add Money in NEXUS Bank or switch to XP.
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-slate-500 dark:text-[#8696A0]">Your Account XP</p>
                      <p className="font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums">
                        {accountXpAvailable.toLocaleString()} XP
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-slate-500 dark:text-[#8696A0]">Adoption Price</p>
                      <p className="font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                        {selectedPriceXp.toLocaleString()} XP
                      </p>
                    </div>
                  </div>
                  {accountXpAvailable < selectedPriceXp && (
                    <p className="text-[11px] text-rose-500 dark:text-rose-300">
                      Insufficient Account XP — need {(selectedPriceXp - accountXpAvailable).toLocaleString()} more Account XP (earn via daily streaks, bank rewards &amp; mini-games).
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50 dark:bg-[#111B21] border-t border-slate-200 dark:border-[#2A3942] flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => setSelectedItem(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-200 dark:bg-[#202C33] text-slate-800 dark:text-[#E9EDEF] text-xs font-semibold"
              >
                Cancel
              </button>

              {selectedAtLimit ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItem(null);
                    setActiveTab('owned');
                  }}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#25D366]/20 text-emerald-700 dark:text-[#25D366] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Already Owned</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={
                    !shopEnabled ||
                    Boolean(busyId) ||
                    !canAffordCurrent ||
                    effectiveUserLevel < selectedReqLv ||
                    Boolean(selectedItem.releasePaused)
                  }
                  onClick={() => void handleConfirmPurchase()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {busyId === selectedItem.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {effectiveUserLevel < selectedReqLv
                      ? `Requires Lv.${selectedReqLv}`
                      : paymentMode === 'bank_card'
                        ? `Confirm Adopt · ${selectedPriceCredits.toLocaleString()} NXC`
                        : `Confirm Adopt · ${selectedPriceXp.toLocaleString()} XP`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Pet Universe 2.0 Modal */}
      <PetUniverseHub
        open={hubOpen}
        onClose={() => setHubOpen(false)}
        uid={uid}
        userName={userName}
        petConfig={liveConfig}
        initialSection="main"
        onNotice={(msg) => notify('ok', msg)}
      />
    </div>
  );
};
