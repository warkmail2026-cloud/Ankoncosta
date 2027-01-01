import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Crown,
  Dumbbell,
  Flag,
  Gamepad2,
  Gift,
  Home,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_PET_UNIVERSE_CONFIG,
  PET_RARITY_META,
  getMergedAccessoriesCatalog,
  getMergedGiftCatalog,
  getMergedHouseCatalog,
  getMergedMiniGameDefs,
  getMergedMissionsCatalog,
  getMergedMysteryBoxes,
  getMergedMysteryTiers,
  getMergedPersonalities,
  getMergedPetCatalog,
  getResolvedAbilitiesForPet,
} from '../services/petUniverseCatalog';
import { PET_SPECIES_META } from '../services/friendshipHubService';
import { uploadPetAssetAdmin } from '../services/petSystemService';
import {
  fetchPetAdminControlOverview,
  inspectPetAdminUser,
  previewPetAdminXpCurve,
  runPetAdminGlobalReset,
  runPetAdminUserAction,
  searchPetAdminUsers,
  type PetAdminOverviewAnalytics,
  type PetAdminUserRow,
} from '../services/petUniverseService';
import type {
  PetAbilityDefinition,
  PetAbilityEffectKind,
  PetAbilityType,
  PetAccessoryCategory,
  PetAdminAuditLogEntry,
  PetAdminMissionDef,
  PetCatalogItem,
  PetEvolutionStageId,
  PetGiftCatalogItem,
  PetGiftCategory,
  PetHouseCatalogItem,
  PetHouseItemType,
  PetHouseRoomCategory,
  PetMiniGameAdminDef,
  PetMysteryBoxDef,
  PetMysteryRewardTier,
  PetPersonalityDef,
  PetRaceFormat,
  PetRarity,
  PetSystemConfig,
  PetUniverseAccessoryItem,
  PetUniverseConfig,
  VirtualPetSpecies,
} from '../types';

export type PetUniverseAdminBoxId =
  | 'sec_a_global'
  | 'sec_b_store'
  | 'sec_c_abilities'
  | 'sec_de_xp_evo'
  | 'sec_f_minigames'
  | 'sec_g_racing'
  | 'sec_h_social_gifts'
  | 'sec_i_fashion_house'
  | 'sec_j_missions'
  | 'sec_k_mystery'
  | 'sec_l_personality'
  | 'sec_m_users'
  | 'sec_n_analytics';

interface ControlSectionMeta {
  id: PetUniverseAdminBoxId;
  code: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const PET_CONTROL_CENTER_SECTIONS: ControlSectionMeta[] = [
  { id: 'sec_a_global', code: 'A', title: 'Global Pet Control', subtitle: 'Master switches, freeze, maintenance & reset', icon: ShieldCheck },
  { id: 'sec_b_store', code: 'B', title: 'Pet Store Control', subtitle: 'CRUD pets, XP pricing, caps & uploads', icon: Store },
  { id: 'sec_c_abilities', code: 'C', title: 'Pet Ability Control', subtitle: '5-tier abilities, cooldowns & XP upgrades', icon: Zap },
  { id: 'sec_de_xp_evo', code: 'D·E', title: 'XP Curve & Evolution', subtitle: 'Curve impact preview & 4 stage controls', icon: TrendingUp },
  { id: 'sec_f_minigames', code: 'F', title: 'Mini Game Control', subtitle: '6 games, XP rewards & anti-cheat alerts', icon: Gamepad2 },
  { id: 'sec_g_racing', code: 'G', title: 'Pet Racing Control', subtitle: 'Race formats, rewards, caps & speed weights', icon: Dumbbell },
  { id: 'sec_h_social_gifts', code: 'H', title: 'Friendship & Gifts', subtitle: 'Max friends, XP rules & gift catalog CRUD', icon: Gift },
  { id: 'sec_i_fashion_house', code: 'I', title: 'Fashion & House', subtitle: 'Accessories & furniture CRUD + theme', icon: Home },
  { id: 'sec_j_missions', code: 'J', title: 'Daily Missions', subtitle: 'Daily/weekly goals, metrics & rewards CRUD', icon: Flag },
  { id: 'sec_k_mystery', code: 'K', title: 'Mystery Rewards', subtitle: 'Boxes, drop odds (100% check) & vault', icon: Sparkles },
  { id: 'sec_l_personality', code: 'L', title: 'AI Personalities', subtitle: 'Custom personalities, Gemini & limits', icon: MessageSquare },
  { id: 'sec_m_users', code: 'M', title: 'User Pet Control', subtitle: 'Inspector, 12 actions & audit logs', icon: Users },
  { id: 'sec_n_analytics', code: 'N', title: 'Pet Analytics', subtitle: 'Owners, store XP, popular pets & flags', icon: BarChart3 },
];

const RARITIES: PetRarity[] = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythical', 'Secret'];
const ABILITY_TYPES: PetAbilityType[] = ['passive', 'active', 'special', 'exclusive', 'evolution'];
const EFFECT_KINDS: PetAbilityEffectKind[] = [
  'pet_xp_bonus_pct',
  'mini_game_bonus_pct',
  'race_speed_boost',
  'care_mood_boost',
  'mystery_luck_boost',
  'friendship_xp_bonus',
  'aura_burst',
  'custom',
];

const AdminSwitch: React.FC<{
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, desc, checked, onChange }) => (
  <label className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#182229] border border-[#22303A] cursor-pointer hover:border-[#2A3942]">
    <div className="min-w-0">
      <p className="text-xs font-semibold text-[#E9EDEF] truncate">{label}</p>
      {desc && <p className="text-[10px] text-[#8696A0] leading-snug">{desc}</p>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={(e) => {
        e.preventDefault();
        onChange(!checked);
      }}
      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${checked ? 'bg-[#25D366]' : 'bg-[#2A3942]'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  </label>
);

interface PetUniverseAdminModulesProps {
  config: PetSystemConfig;
  onSaveConfig: (next: PetSystemConfig, message: string) => Promise<void>;
  onJumpBox?: (box: 'xp' | 'levels' | 'evolution') => void;
}

export const PetUniverseAdminModules: React.FC<PetUniverseAdminModulesProps> = ({
  config,
  onSaveConfig,
  onJumpBox,
}) => {
  const [activeSection, setActiveSection] = useState<PetUniverseAdminBoxId | null>(null);
  const [uCfg, setUCfg] = useState<PetUniverseConfig>(() => ({
    ...DEFAULT_PET_UNIVERSE_CONFIG,
    ...(config.universeConfig || {}),
  }));
  const [saving, setSaving] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Server Overview & Analytics + Audit Logs (Sections F, G, K, M, N)
  const [analytics, setAnalytics] = useState<PetAdminOverviewAnalytics | null>(null);
  const [auditLogs, setAuditLogs] = useState<PetAdminAuditLogEntry[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Section A: Protected Global Reset
  const [resetOpen, setResetOpen] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  // Section B: Pet Store CRUD
  const [storeSearch, setStoreSearch] = useState('');
  const [editingPetId, setEditingPetId] = useState<string | null>(null);
  const [petDraft, setPetDraft] = useState<{
    name: string;
    species: VirtualPetSpecies;
    categoryGroup: string;
    rarity: PetRarity;
    emoji: string;
    priceXp: number;
    collectionValue: number;
    requiredUserLevel: number;
    purchaseLimitPerUser: number;
    baseSpeed: number;
    specialAbility: string;
    imageUrl: string;
    description: string;
  }>({
    name: '',
    species: 'cat',
    categoryGroup: 'Fantasy',
    rarity: 'Epic',
    emoji: '🐾',
    priceXp: 650,
    collectionValue: 750,
    requiredUserLevel: 3,
    purchaseLimitPerUser: 1,
    baseSpeed: 95,
    specialAbility: 'Starlight Focus (+8% XP)',
    imageUrl: '',
    description: '',
  });
  const [uploadingPetImg, setUploadingPetImg] = useState(false);
  const petImgInputRef = useRef<HTMLInputElement>(null);

  // Section C: 5-Tier Ability Control
  const [abilityPetFilter, setAbilityPetFilter] = useState<string>('global');
  const [abilityDraft, setAbilityDraft] = useState<{
    name: string;
    description: string;
    abilityType: PetAbilityType;
    emoji: string;
    unlockLevel: number;
    cooldownSec: number;
    upgradeCostXp: number;
    maxUpgradeLevel: number;
    effectKind: PetAbilityEffectKind;
    baseValue: number;
    perUpgradeValue: number;
    durationSec: number;
    maxEffectLimit: number;
  }>({
    name: '',
    description: '',
    abilityType: 'active',
    emoji: '⚡',
    unlockLevel: 3,
    cooldownSec: 180,
    upgradeCostXp: 75,
    maxUpgradeLevel: 5,
    effectKind: 'pet_xp_bonus_pct',
    baseValue: 8,
    perUpgradeValue: 3,
    durationSec: 600,
    maxEffectLimit: 25,
  });

  // Section D·E: Curve impact preview
  const [xpImpact, setXpImpact] = useState<{
    trackedUsers: number;
    levelIncreaseCount: number;
    levelDecreaseCount: number;
    stageShiftCount: number;
    milestones: Array<{ level: number; currentTotalXp: number; proposedTotalXp: number }>;
  } | null>(null);
  const [xpImpactBusy, setXpImpactBusy] = useState(false);

  // Section H: Gift Catalog draft
  const [giftDraft, setGiftDraft] = useState<Omit<PetGiftCatalogItem, 'id' | 'enabled'>>({
    name: '',
    emoji: '🎁',
    category: 'toy',
    priceXp: 35,
    friendshipXpBonus: 25,
  });

  // Section I: Fashion & House subtab & drafts
  const [fashionHouseTab, setFashionHouseTab] = useState<'accessories' | 'house'>('accessories');
  const [accDraft, setAccDraft] = useState<{
    name: string;
    emoji: string;
    category: PetAccessoryCategory;
    rarity: PetRarity;
    priceXp: number;
    minLevel: number;
    imageUrl: string;
  }>({
    name: '',
    emoji: '👑',
    category: 'crown',
    rarity: 'Rare',
    priceXp: 240,
    minLevel: 5,
    imageUrl: '',
  });
  const [houseDraft, setHouseDraft] = useState<{
    name: string;
    emoji: string;
    type: PetHouseItemType;
    roomCategory: PetHouseRoomCategory | 'any';
    rarity: PetRarity;
    priceXp: number;
    imageUrl: string;
  }>({
    name: '',
    emoji: '🛋️',
    type: 'furniture',
    roomCategory: 'living_room',
    rarity: 'Rare',
    priceXp: 160,
    imageUrl: '',
  });
  const [uploadingItemImg, setUploadingItemImg] = useState(false);
  const itemImgInputRef = useRef<HTMLInputElement>(null);

  // Section J: Mission Draft
  const [missionDraft, setMissionDraft] = useState<Omit<PetAdminMissionDef, 'id' | 'enabled'>>({
    title: '',
    description: '',
    emoji: '🎯',
    frequency: 'daily',
    metric: 'care_any',
    target: 3,
    rewardXp: 35,
    difficulty: 'medium',
  });

  // Section K: Mystery Box & Tier Drafts
  const [boxDraft, setBoxDraft] = useState<Omit<PetMysteryBoxDef, 'id' | 'enabled'>>({
    name: '',
    emoji: '🎁',
    rarity: 'Epic',
    costXp: 180,
    description: '',
  });
  const [tierDraft, setTierDraft] = useState<Omit<PetMysteryRewardTier, 'id' | 'enabled'>>({
    label: '',
    emoji: '💎',
    rarity: 'Epic',
    weightPct: 10,
    coinsMin: 60,
    coinsMax: 120,
    xpBonus: 45,
    unlocksAccessoryId: '',
    unlocksPetId: '',
  });

  // Section L: Custom Personality Draft
  const [persDraft, setPersDraft] = useState({
    label: '',
    emoji: '✨',
    description: '',
    traitsCsv: 'Warm, Witty, Loyal',
    happyLine: 'Everything feels brighter hanging out with you! ✨',
    specialLine: 'Special companion sparkle activated! 🌟',
  });

  // Section M: Individual User Pet Control
  const [userQuery, setUserQuery] = useState('');
  const [userRows, setUserRows] = useState<PetAdminUserRow[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedUid, setSelectedUid] = useState('');
  const [inspectedUser, setInspectedUser] = useState<Awaited<ReturnType<typeof inspectPetAdminUser>> | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [grantPetCatalogId, setGrantPetCatalogId] = useState('cat_mochi');
  const [grantItemKind, setGrantItemKind] = useState<'accessory' | 'house_item'>('accessory');
  const [grantItemId, setGrantItemId] = useState('hat_wizard');
  const [exactXpInput, setExactXpInput] = useState('500');
  const [exactLevelInput, setExactLevelInput] = useState('10');
  const [targetStageInput, setTargetStageInput] = useState<PetEvolutionStageId>('advanced');
  const [actionReason, setActionReason] = useState('Admin Control Center adjustment');

  useEffect(() => {
    setUCfg({
      ...DEFAULT_PET_UNIVERSE_CONFIG,
      ...(config.universeConfig || {}),
    });
  }, [config.universeConfig]);

  const showBanner = (text: string, tone: 'ok' | 'err' = 'ok') => {
    setBannerMsg({ text, tone });
    window.setTimeout(() => setBannerMsg((c) => (c?.text === text ? null : c)), 4500);
  };

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await fetchPetAdminControlOverview();
      setAnalytics(res.analytics);
      setAuditLogs(res.auditLogs || []);
    } catch {
      // keep existing UI intact if unauthorized / offline
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadUsersList = useCallback(async (q = '') => {
    setSearchingUsers(true);
    try {
      const list = await searchPetAdminUsers(q);
      setUserRows(list);
    } catch {
      setUserRows([]);
    } finally {
      setSearchingUsers(false);
    }
  }, []);

  const openInspector = useCallback(async (uid: string) => {
    if (!uid) return;
    setSelectedUid(uid);
    setInspectLoading(true);
    try {
      const detail = await inspectPetAdminUser(uid);
      setInspectedUser(detail);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to inspect user.', 'err');
    } finally {
      setInspectLoading(false);
    }
  }, []);

  useEffect(() => {
    if (
      activeSection === 'sec_n_analytics' ||
      activeSection === 'sec_f_minigames' ||
      activeSection === 'sec_g_racing' ||
      activeSection === 'sec_k_mystery' ||
      activeSection === 'sec_m_users'
    ) {
      void loadOverview();
    }
    if (activeSection === 'sec_m_users') {
      void loadUsersList(userQuery);
    }
  }, [activeSection, loadOverview, loadUsersList, userQuery]);

  const saveUniverse = async (nextUniverse: PetUniverseConfig, msg: string) => {
    setSaving(true);
    try {
      await onSaveConfig({ ...config, universeConfig: nextUniverse }, msg);
      setUCfg(nextUniverse);
      showBanner(msg, 'ok');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to save settings.', 'err');
    } finally {
      setSaving(false);
    }
  };

  // Merged dynamic catalogs
  const allCatalogPets = useMemo(() => getMergedPetCatalog(uCfg, true), [uCfg]);
  const filteredCatalogPets = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return allCatalogPets;
    return allCatalogPets.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.species.toLowerCase().includes(q) ||
        (p.categoryGroup || '').toLowerCase().includes(q) ||
        p.rarity.toLowerCase().includes(q)
    );
  }, [allCatalogPets, storeSearch]);

  const resolvedAbilities = useMemo(
    () => getResolvedAbilitiesForPet(abilityPetFilter, uCfg, true),
    [abilityPetFilter, uCfg]
  );

  const miniGameDefs = useMemo(() => getMergedMiniGameDefs(uCfg), [uCfg]);
  const giftCatalog = useMemo(() => getMergedGiftCatalog(uCfg, true), [uCfg]);
  const missionsCatalog = useMemo(() => getMergedMissionsCatalog(uCfg, true), [uCfg]);
  const accessoriesCatalog = useMemo(() => getMergedAccessoriesCatalog(uCfg, true), [uCfg]);
  const houseCatalog = useMemo(() => getMergedHouseCatalog(uCfg, true), [uCfg]);
  const mysteryBoxes = useMemo(() => getMergedMysteryBoxes(uCfg, true), [uCfg]);
  const mysteryTiers = useMemo(() => getMergedMysteryTiers(uCfg, true), [uCfg]);
  const personalitiesList = useMemo(() => getMergedPersonalities(uCfg, true), [uCfg]);

  const totalEnabledOdds = useMemo(
    () =>
      mysteryTiers
        .filter((t) => t.enabled !== false)
        .reduce((sum, t) => sum + Math.max(0, Number(t.weightPct || 0)), 0),
    [mysteryTiers]
  );

  const activeMeta = PET_CONTROL_CENTER_SECTIONS.find((s) => s.id === activeSection);

  // Handlers
  const handleUploadPetImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPetImg(true);
    try {
      const asset = await uploadPetAssetAdmin({
        file,
        displayName: petDraft.name || file.name,
        speciesTag: petDraft.species,
        stateTag: 'default',
      });
      setPetDraft((p) => ({ ...p, imageUrl: asset.url }));
      showBanner('Uploaded Pet Store artwork cleanly!', 'ok');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Image upload failed.', 'err');
    } finally {
      setUploadingPetImg(false);
      if (petImgInputRef.current) petImgInputRef.current.value = '';
    }
  };

  const handleUploadItemImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingItemImg(true);
    try {
      const asset = await uploadPetAssetAdmin({
        file,
        displayName: file.name,
        speciesTag: 'all',
        stateTag: 'default',
      });
      if (fashionHouseTab === 'accessories') {
        setAccDraft((p) => ({ ...p, imageUrl: asset.url }));
      } else {
        setHouseDraft((p) => ({ ...p, imageUrl: asset.url }));
      }
      showBanner('Uploaded item artwork!', 'ok');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Upload failed.', 'err');
    } finally {
      setUploadingItemImg(false);
      if (itemImgInputRef.current) itemImgInputRef.current.value = '';
    }
  };

  const handleAddCustomPet = async () => {
    if (!petDraft.name.trim()) return;
    const item: PetCatalogItem = {
      id: `custom_pet_${Date.now()}`,
      name: petDraft.name.trim(),
      species: petDraft.species,
      categoryGroup: petDraft.categoryGroup.trim() || 'Fantasy',
      rarity: petDraft.rarity,
      description: petDraft.description.trim() || `${petDraft.rarity} ${petDraft.species} companion`,
      emoji: petDraft.emoji || '🐾',
      imageUrl: petDraft.imageUrl.trim() || undefined,
      priceCoins: Math.max(0, Math.round(petDraft.priceXp)),
      allowXpPurchase: true,
      priceXp: Math.max(0, Math.round(petDraft.priceXp)),
      collectionValue: Math.max(0, Math.round(petDraft.collectionValue)),
      requiredUserLevel: Math.max(1, Math.round(petDraft.requiredUserLevel)),
      purchaseLimitPerUser: Math.max(0, Math.round(petDraft.purchaseLimitPerUser)),
      baseSpeed: Math.max(50, Math.min(140, Math.round(petDraft.baseSpeed))),
      defaultPersonality: 'friendly',
      specialAbility: petDraft.specialAbility.trim() || 'Companion Synergy',
      enabled: true,
      createdAtMs: Date.now(),
    };
    const next: PetUniverseConfig = {
      ...uCfg,
      customCatalogPets: [item, ...(uCfg.customCatalogPets || [])],
    };
    await saveUniverse(next, `Added "${item.name}" to Pet Store!`);
    setPetDraft((p) => ({ ...p, name: '', description: '', imageUrl: '' }));
  };

  const patchCatalogPet = (petId: string, patch: Partial<PetCatalogItem>) => {
    const isCustom = (uCfg.customCatalogPets || []).some((c) => c.id === petId);
    if (isCustom) {
      setUCfg((prev) => ({
        ...prev,
        customCatalogPets: (prev.customCatalogPets || []).map((c) => (c.id === petId ? { ...c, ...patch } : c)),
      }));
    } else {
      setUCfg((prev) => ({
        ...prev,
        storeCatalogOverrides: {
          ...(prev.storeCatalogOverrides || {}),
          [petId]: { ...(prev.storeCatalogOverrides?.[petId] || {}), ...patch },
        },
      }));
    }
  };

  const handleDeleteCatalogPet = async (petId: string) => {
    const isCustom = (uCfg.customCatalogPets || []).some((c) => c.id === petId);
    const next: PetUniverseConfig = isCustom
      ? {
          ...uCfg,
          customCatalogPets: (uCfg.customCatalogPets || []).filter((c) => c.id !== petId),
        }
      : {
          ...uCfg,
          deletedCatalogPetIds: Array.from(new Set([...(uCfg.deletedCatalogPetIds || []), petId])),
        };
    await saveUniverse(next, `Removed catalog pet (${petId})`);
  };

  const handleAddCustomAbility = async () => {
    if (!abilityDraft.name.trim()) return;
    const def: PetAbilityDefinition = {
      id: `ab_custom_${Date.now()}`,
      petCatalogId: abilityPetFilter || 'global',
      name: abilityDraft.name.trim(),
      description: abilityDraft.description.trim() || 'Custom Admin-crafted ability tier.',
      abilityType: abilityDraft.abilityType,
      emoji: abilityDraft.emoji || '⚡',
      unlockLevel: Math.max(1, Math.round(abilityDraft.unlockLevel)),
      cooldownSec: abilityDraft.abilityType === 'passive' || abilityDraft.abilityType === 'evolution'
        ? 0
        : Math.max(0, Math.round(abilityDraft.cooldownSec)),
      upgradeCostXp: Math.max(10, Math.round(abilityDraft.upgradeCostXp)),
      maxUpgradeLevel: Math.max(1, Math.min(10, Math.round(abilityDraft.maxUpgradeLevel))),
      effectConfig: {
        kind: abilityDraft.effectKind,
        baseValue: Math.max(1, Math.round(abilityDraft.baseValue)),
        perUpgradeValue: Math.max(0, Math.round(abilityDraft.perUpgradeValue)),
        durationSec: Math.max(60, Math.round(abilityDraft.durationSec)),
      },
      maxEffectLimit: Math.max(1, Math.round(abilityDraft.maxEffectLimit)),
      enabled: true,
    };
    const next: PetUniverseConfig = {
      ...uCfg,
      customAbilities: [def, ...(uCfg.customAbilities || [])],
    };
    await saveUniverse(next, `Added ability "${def.name}" (${def.abilityType})!`);
    setAbilityDraft((d) => ({ ...d, name: '', description: '' }));
  };

  const patchAbility = (abId: string, patch: Partial<PetAbilityDefinition>) => {
    const isCustom = (uCfg.customAbilities || []).some((a) => a.id === abId);
    if (isCustom) {
      setUCfg((prev) => ({
        ...prev,
        customAbilities: (prev.customAbilities || []).map((a) => (a.id === abId ? { ...a, ...patch } : a)),
      }));
    } else {
      setUCfg((prev) => ({
        ...prev,
        abilityOverrides: {
          ...(prev.abilityOverrides || {}),
          [abId]: { ...(prev.abilityOverrides?.[abId] || {}), ...patch },
        },
      }));
    }
  };

  const handleDeleteAbility = async (abId: string) => {
    const isCustom = (uCfg.customAbilities || []).some((a) => a.id === abId);
    const next: PetUniverseConfig = isCustom
      ? { ...uCfg, customAbilities: (uCfg.customAbilities || []).filter((a) => a.id !== abId) }
      : { ...uCfg, deletedAbilityIds: Array.from(new Set([...(uCfg.deletedAbilityIds || []), abId])) };
    await saveUniverse(next, `Removed ability (${abId})`);
  };

  const handleExecuteUserAction = async (payload: Record<string, unknown>) => {
    if (!selectedUid) return;
    setActionBusy(true);
    try {
      const res = await runPetAdminUserAction(selectedUid, {
        ...payload,
        reason: actionReason.trim() || 'Admin Control Center update',
      });
      showBanner(res.audit.summary, 'ok');
      await openInspector(selectedUid);
      void loadUsersList(userQuery);
      void loadOverview();
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Admin user action failed.', 'err');
    } finally {
      setActionBusy(false);
    }
  };

  const handleExecuteGlobalReset = async () => {
    setResetBusy(true);
    try {
      const res = await runPetAdminGlobalReset(resetPhrase.trim());
      setResetOpen(false);
      setResetPhrase('');
      showBanner(`Global reset completed across ${res.resetUsers} accounts.`, 'ok');
      void loadOverview();
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Reset failed.', 'err');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="space-y-4 pt-5 border-t border-[#22303A]">
      {/* Control Center Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-extrabold text-[#E9EDEF] flex items-center gap-2">
            <Crown className="w-4 h-4 text-[#25D366]" />
            <span>NEXUS PET CONTROL CENTER (Sections A–N)</span>
          </h4>
          <p className="text-[11px] text-[#8696A0]">
            Complete production control over Pet Store, 5-Tier Abilities, Games, Racing, Rewards, Users &amp; Analytics.
          </p>
        </div>
        {activeSection && (
          <button
            type="button"
            onClick={() => setActiveSection(null)}
            className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Sections (A–N)</span>
          </button>
        )}
      </div>

      {bannerMsg && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            bannerMsg.tone === 'ok'
              ? 'bg-[#25D366]/15 border-[#25D366]/35 text-[#25D366]'
              : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {bannerMsg.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            {bannerMsg.text}
          </span>
          <button type="button" onClick={() => setBannerMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* A–N Compact 3-Column Section Grid */}
      {!activeSection && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {PET_CONTROL_CENTER_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className="p-3 rounded-2xl bg-[#111B21] hover:bg-[#182229] border border-[#22303A] hover:border-[#25D366]/50 text-left flex items-start gap-2.5 transition-colors"
              >
                <span className="w-8 h-8 rounded-xl bg-[#25D366]/12 text-[#25D366] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-extrabold text-[#E9EDEF] truncate">
                    <span className="text-[#25D366] mr-1">{sec.code}.</span>
                    {sec.title}
                  </p>
                  <p className="text-[10px] text-[#8696A0] line-clamp-1 mt-0.5">{sec.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* ACTIVE SECTION PANEL */}
      {activeSection && activeMeta && (
        <div className="p-4 rounded-2xl bg-[#111B21] border border-[#25D366]/30 space-y-4 text-xs text-[#E9EDEF]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div>
              <h5 className="text-sm font-extrabold flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#25D366]/15 text-[#25D366] text-[11px] font-mono">
                  {activeMeta.code}
                </span>
                <span>{activeMeta.title}</span>
              </h5>
              <p className="text-[11px] text-[#8696A0]">{activeMeta.subtitle}</p>
            </div>
            {activeSection !== 'sec_m_users' && activeSection !== 'sec_n_analytics' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveUniverse(uCfg, `${activeMeta.title} saved live!`)}
                className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] font-extrabold flex items-center gap-1.5 disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save &amp; Publish</span>
              </button>
            )}
          </div>

          {/* SECTION A: GLOBAL PET CONTROL */}
          {activeSection === 'sec_a_global' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                <AdminSwitch label="Pet Shop Enabled" checked={uCfg.petShopEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petShopEnabled: v }))} />
                <AdminSwitch label="Allow Account XP Purchases" checked={uCfg.allowXpPetPurchase} onChange={(v) => setUCfg((p) => ({ ...p, allowXpPetPurchase: v }))} />
                <AdminSwitch label="Pause Store Purchases" checked={Boolean(uCfg.storePurchasesPaused)} onChange={(v) => setUCfg((p) => ({ ...p, storePurchasesPaused: v }))} />
                <AdminSwitch label="Pet Collection Enabled" checked={uCfg.petCollectionEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petCollectionEnabled: v }))} />
                <AdminSwitch label="5-Tier Abilities Enabled" checked={uCfg.abilitiesSystemEnabled !== false} onChange={(v) => setUCfg((p) => ({ ...p, abilitiesSystemEnabled: v }))} />
                <AdminSwitch label="Pet Evolution Enabled" checked={uCfg.petEvolutionEnabled !== false} onChange={(v) => setUCfg((p) => ({ ...p, petEvolutionEnabled: v }))} />
                <AdminSwitch label="Care System (Feed/Sleep/Hug)" checked={uCfg.careSystemEnabled} onChange={(v) => setUCfg((p) => ({ ...p, careSystemEnabled: v }))} />
                <AdminSwitch label="Mini Games Zone" checked={uCfg.miniGamesEnabled} onChange={(v) => setUCfg((p) => ({ ...p, miniGamesEnabled: v }))} />
                <AdminSwitch label="Pet Racing Arena" checked={uCfg.petRacingEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petRacingEnabled: v }))} />
                <AdminSwitch label="Friendships Enabled" checked={uCfg.petFriendshipEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petFriendshipEnabled: v }))} />
                <AdminSwitch label="Visits & Gifts" checked={uCfg.petVisitAndGiftEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petVisitAndGiftEnabled: v }))} />
                <AdminSwitch label="Daily/Weekly Missions" checked={uCfg.missionsEnabled} onChange={(v) => setUCfg((p) => ({ ...p, missionsEnabled: v }))} />
                <AdminSwitch label="Mystery Reward Boxes" checked={uCfg.mysteryBoxEnabled} onChange={(v) => setUCfg((p) => ({ ...p, mysteryBoxEnabled: v }))} />
                <AdminSwitch label="Pet House Decor" checked={uCfg.petHouseEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petHouseEnabled: v }))} />
                <AdminSwitch label="Fashion Show & Leaderboard" checked={uCfg.fashionShowEnabled} onChange={(v) => setUCfg((p) => ({ ...p, fashionShowEnabled: v, leaderboardEnabled: v }))} />
                <AdminSwitch label="AI Personality System" checked={uCfg.aiPersonalityEnabled} onChange={(v) => setUCfg((p) => ({ ...p, aiPersonalityEnabled: v }))} />
                <AdminSwitch label="Allow Multiple Pet Ownership" checked={Boolean(uCfg.allowMultiplePetOwnership)} onChange={(v) => setUCfg((p) => ({ ...p, allowMultiplePetOwnership: v }))} />
                <AdminSwitch label="Global Maintenance Mode" desc="Pauses Pet Hub for maintenance" checked={Boolean(uCfg.globalMaintenanceMode)} onChange={(v) => setUCfg((p) => ({ ...p, globalMaintenanceMode: v }))} />
                <AdminSwitch label="Emergency Activity Freeze" desc="Blocks XP spending & games immediately" checked={Boolean(uCfg.emergencyFreeze)} onChange={(v) => setUCfg((p) => ({ ...p, emergencyFreeze: v }))} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-[#182229] space-y-1">
                  <label className="text-[11px] font-semibold text-[#AEBAC1]">Max Owned Pets / User</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={uCfg.maxOwnedPetsPerUser ?? 24}
                    onChange={(e) => setUCfg((p) => ({ ...p, maxOwnedPetsPerUser: Math.max(1, Number(e.target.value) || 1) }))}
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-white"
                  />
                </div>
                <div className="p-3 rounded-xl bg-[#182229] space-y-1 sm:col-span-2">
                  <label className="text-[11px] font-semibold text-[#AEBAC1]">Global Announcement Banner (User Hub)</label>
                  <input
                    type="text"
                    value={uCfg.announcementBanner || ''}
                    onChange={(e) => setUCfg((p) => ({ ...p, announcementBanner: e.target.value }))}
                    placeholder="e.g. Weekend Secret Pet Vault is OPEN!"
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-white"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#182229] space-y-1">
                <label className="text-[11px] font-semibold text-[#AEBAC1]">Maintenance Notice Message</label>
                <input
                  type="text"
                  value={uCfg.maintenanceMessage || ''}
                  onChange={(e) => setUCfg((p) => ({ ...p, maintenanceMessage: e.target.value }))}
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-rose-300">Danger Zone · Protected Global Pet Reset</p>
                  <p className="text-[10.5px] text-rose-200/80">
                    Resets all Pet Universe user progress, scores, mystery history &amp; Pet XP. Requires typed confirmation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setResetOpen((v) => !v)}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 font-bold"
                >
                  {resetOpen ? 'Cancel Reset' : 'Global Reset...'}
                </button>
              </div>

              {resetOpen && (
                <div className="p-3.5 rounded-xl bg-[#0B141A] border border-rose-500/45 space-y-2.5">
                  <p className="text-xs text-rose-300 font-semibold">
                    Type exact phrase <code className="px-1.5 py-0.5 rounded bg-rose-500/20 text-white">RESET PET UNIVERSE</code> to confirm:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={resetPhrase}
                      onChange={(e) => setResetPhrase(e.target.value)}
                      placeholder="RESET PET UNIVERSE"
                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-[#111B21] border border-rose-500/40 text-white"
                    />
                    <button
                      type="button"
                      disabled={resetBusy || resetPhrase.trim() !== 'RESET PET UNIVERSE'}
                      onClick={() => void handleExecuteGlobalReset()}
                      className="h-9 px-4 rounded-lg bg-rose-600 text-white font-bold disabled:opacity-45"
                    >
                      {resetBusy ? 'Resetting...' : 'Execute Global Reset'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION B: PET STORE CONTROL */}
          {activeSection === 'sec_b_store' && (
            <div className="space-y-4">
              {/* Create Unlimited Custom Pet */}
              <div className="p-3.5 rounded-xl bg-[#182229] border border-[#22303A] space-y-2.5">
                <p className="text-xs font-bold text-[#25D366] flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5" /> Create Unlimited Custom Pet
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={petDraft.name}
                    onChange={(e) => setPetDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Pet Name (e.g. Celestial Wolf)"
                    className="h-9 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                  <select
                    value={petDraft.species}
                    onChange={(e) => setPetDraft((p) => ({ ...p, species: e.target.value as VirtualPetSpecies }))}
                    className="h-9 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  >
                    {PET_SPECIES_META.map((sp) => (
                      <option key={sp.id} value={sp.id}>{sp.label}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={petDraft.categoryGroup}
                    onChange={(e) => setPetDraft((p) => ({ ...p, categoryGroup: e.target.value }))}
                    placeholder="Category (Cats, Dragons...)"
                    className="h-9 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  <select
                    value={petDraft.rarity}
                    onChange={(e) => setPetDraft((p) => ({ ...p, rarity: e.target.value as PetRarity }))}
                    className="h-9 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  >
                    {RARITIES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={petDraft.priceXp}
                    onChange={(e) => setPetDraft((p) => ({ ...p, priceXp: Number(e.target.value) || 0 }))}
                    placeholder="Price XP"
                    className="h-9 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={petDraft.requiredUserLevel}
                    onChange={(e) => setPetDraft((p) => ({ ...p, requiredUserLevel: Number(e.target.value) || 1 }))}
                    placeholder="Req Lv"
                    className="h-9 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                  <input
                    type="number"
                    min={50}
                    max={140}
                    value={petDraft.baseSpeed}
                    onChange={(e) => setPetDraft((p) => ({ ...p, baseSpeed: Number(e.target.value) || 90 }))}
                    placeholder="Speed"
                    className="h-9 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                  <input
                    type="text"
                    value={petDraft.emoji}
                    onChange={(e) => setPetDraft((p) => ({ ...p, emoji: e.target.value.slice(0, 4) }))}
                    placeholder="Emoji"
                    className="h-9 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                  <input
                    type="number"
                    min={0}
                    value={petDraft.collectionValue}
                    onChange={(e) => setPetDraft((p) => ({ ...p, collectionValue: Number(e.target.value) || 0 }))}
                    placeholder="Col Val"
                    className="h-9 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={petDraft.imageUrl}
                    onChange={(e) => setPetDraft((p) => ({ ...p, imageUrl: e.target.value }))}
                    placeholder="Optional Custom Image / SVG / GIF URL"
                    className="flex-1 min-w-[180px] h-9 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                  />
                  <input ref={petImgInputRef} type="file" accept="image/*,.svg,.gif" onChange={(e) => void handleUploadPetImage(e)} className="hidden" />
                  <button
                    type="button"
                    disabled={uploadingPetImg}
                    onClick={() => petImgInputRef.current?.click()}
                    className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] font-semibold flex items-center gap-1"
                  >
                    {uploadingPetImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-[#25D366]" />}
                    <span>Upload Art</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving || !petDraft.name.trim()}
                    onClick={() => void handleAddCustomPet()}
                    className="h-9 px-4 rounded-lg bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                  >
                    Add Pet
                  </button>
                </div>
                <input
                  type="text"
                  value={petDraft.description}
                  onChange={(e) => setPetDraft((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Short description / lore..."
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942]"
                />
              </div>

              {/* Search & Edit All Store Pets */}
              <div className="flex items-center justify-between gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={storeSearch}
                    onChange={(e) => setStoreSearch(e.target.value)}
                    placeholder={`Search ${allCatalogPets.length} store pets...`}
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#182229] border border-[#22303A]"
                  />
                </div>
              </div>

              <div className="space-y-2 max-h-[28rem] overflow-y-auto custom-scrollbar pr-1">
                {filteredCatalogPets.map((item) => {
                  const rm = PET_RARITY_META[item.rarity] || PET_RARITY_META.Common;
                  const isEditing = editingPetId === item.id;
                  return (
                    <div key={item.id} className="p-3 rounded-xl bg-[#182229] border border-[#22303A] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-xs flex items-center gap-1.5 truncate">
                            <span>{item.emoji}</span>
                            <span>{item.name}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[9.5px] ${rm.bg} ${rm.color}`}>{item.rarity}</span>
                            {item.releasePaused && <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9.5px]">PAUSED</span>}
                          </p>
                          <p className="text-[10.5px] text-[#8696A0]">
                            Price: <strong className="text-[#25D366]">{item.priceXp ?? item.priceCoins} XP</strong> · Req Lv.{item.requiredUserLevel || 1} · Speed {item.baseSpeed || 80} · Cat: {item.categoryGroup || item.species}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => patchCatalogPet(item.id, { enabled: item.enabled === false })}
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border ${
                              item.enabled === false
                                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                                : 'bg-[#25D366]/15 border-[#25D366]/35 text-[#25D366]'
                            }`}
                          >
                            {item.enabled === false ? 'OFF' : 'ON'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPetId(isEditing ? null : item.id)}
                            className="px-2 py-1 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[10.5px] font-semibold"
                          >
                            {isEditing ? 'Close' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCatalogPet(item.id)}
                            className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditing && (
                        <div className="pt-2 border-t border-[#22303A] grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px]">
                          <div>
                            <label className="text-[#8696A0]">Price (Account XP)</label>
                            <input
                              type="number"
                              min={0}
                              value={item.priceXp ?? item.priceCoins}
                              onChange={(e) => {
                                const v = Math.max(0, Number(e.target.value) || 0);
                                patchCatalogPet(item.id, { priceXp: v, priceCoins: v });
                              }}
                              className="w-full h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942] text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[#8696A0]">Rarity</label>
                            <select
                              value={item.rarity}
                              onChange={(e) => patchCatalogPet(item.id, { rarity: e.target.value as PetRarity })}
                              className="w-full h-8 px-1.5 rounded bg-[#0B141A] border border-[#2A3942] text-white"
                            >
                              {RARITIES.map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[#8696A0]">Req Level</label>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={item.requiredUserLevel || 1}
                              onChange={(e) => patchCatalogPet(item.id, { requiredUserLevel: Math.max(1, Number(e.target.value) || 1) })}
                              className="w-full h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942] text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[#8696A0]">Base Speed</label>
                            <input
                              type="number"
                              min={50}
                              max={140}
                              value={item.baseSpeed || 80}
                              onChange={(e) => patchCatalogPet(item.id, { baseSpeed: Math.max(50, Number(e.target.value) || 80) })}
                              className="w-full h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942] text-white"
                            />
                          </div>
                          <div className="col-span-2">
                            <label className="text-[#8696A0]">Custom Image URL</label>
                            <input
                              type="text"
                              value={item.imageUrl || ''}
                              onChange={(e) => patchCatalogPet(item.id, { imageUrl: e.target.value })}
                              placeholder="https://..."
                              className="w-full h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942] text-white"
                            />
                          </div>
                          <div className="col-span-2 flex flex-wrap items-center gap-3 pt-4">
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(item.releasePaused)}
                                onChange={(e) => patchCatalogPet(item.id, { releasePaused: e.target.checked })}
                                className="accent-amber-400"
                              />
                              <span>Pause Release</span>
                            </label>
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(item.featured)}
                                onChange={(e) => patchCatalogPet(item.id, { featured: e.target.checked })}
                                className="accent-[#25D366]"
                              />
                              <span>Featured</span>
                            </label>
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(item.allowMultipleOwnership)}
                                onChange={(e) => patchCatalogPet(item.id, { allowMultipleOwnership: e.target.checked })}
                                className="accent-[#25D366]"
                              />
                              <span>Multi-Own</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SECTION C: PET ABILITY CONTROL (5-TIER SYSTEM) */}
          {activeSection === 'sec_c_abilities' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <AdminSwitch
                  label="Abilities System Active"
                  checked={uCfg.abilitiesSystemEnabled !== false}
                  onChange={(v) => setUCfg((p) => ({ ...p, abilitiesSystemEnabled: v }))}
                />
                <div className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                  <span>Global Bonus Cap (%)</span>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={uCfg.maxGlobalAbilityBonusPct ?? 45}
                    onChange={(e) => setUCfg((p) => ({ ...p, maxGlobalAbilityBonusPct: Math.max(5, Number(e.target.value) || 45) }))}
                    className="w-20 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#182229] flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">Select Pet Scope to Manage Abilities:</span>
                <select
                  value={abilityPetFilter}
                  onChange={(e) => setAbilityPetFilter(e.target.value)}
                  className="h-9 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] min-w-[200px]"
                >
                  <option value="global">Global Shared Abilities</option>
                  {allCatalogPets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.emoji} {p.name} ({p.rarity})
                    </option>
                  ))}
                </select>
              </div>

              {/* Add Custom Ability Form */}
              <div className="p-3.5 rounded-xl bg-[#182229] border border-[#22303A] space-y-2">
                <p className="font-bold text-[#25D366] flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5" /> Add New Ability Tier ({abilityPetFilter === 'global' ? 'Global' : abilityPetFilter})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={abilityDraft.name}
                    onChange={(e) => setAbilityDraft((d) => ({ ...d, name: e.target.value }))}
                    placeholder="Ability Name"
                    className="h-8 px-2.5 rounded bg-[#0B141A] border border-[#2A3942] sm:col-span-2"
                  />
                  <select
                    value={abilityDraft.abilityType}
                    onChange={(e) => setAbilityDraft((d) => ({ ...d, abilityType: e.target.value as PetAbilityType }))}
                    className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                  >
                    {ABILITY_TYPES.map((t) => (
                      <option key={t} value={t}>Tier: {t}</option>
                    ))}
                  </select>
                  <select
                    value={abilityDraft.effectKind}
                    onChange={(e) => setAbilityDraft((d) => ({ ...d, effectKind: e.target.value as PetAbilityEffectKind }))}
                    className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                  >
                    {EFFECT_KINDS.map((k) => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[10.5px]">
                  <input type="number" min={1} value={abilityDraft.unlockLevel} onChange={(e) => setAbilityDraft((d) => ({ ...d, unlockLevel: Number(e.target.value) || 1 }))} placeholder="Unlock Lv" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={0} value={abilityDraft.cooldownSec} onChange={(e) => setAbilityDraft((d) => ({ ...d, cooldownSec: Number(e.target.value) || 0 }))} placeholder="Cooldown s" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={10} value={abilityDraft.upgradeCostXp} onChange={(e) => setAbilityDraft((d) => ({ ...d, upgradeCostXp: Number(e.target.value) || 50 }))} placeholder="Upgrade XP" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={1} value={abilityDraft.baseValue} onChange={(e) => setAbilityDraft((d) => ({ ...d, baseValue: Number(e.target.value) || 5 }))} placeholder="Base %" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={1} value={abilityDraft.maxEffectLimit} onChange={(e) => setAbilityDraft((d) => ({ ...d, maxEffectLimit: Number(e.target.value) || 25 }))} placeholder="Cap %" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <button
                    type="button"
                    disabled={saving || !abilityDraft.name.trim()}
                    onClick={() => void handleAddCustomAbility()}
                    className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Existing Resolved Abilities */}
              <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar pr-1">
                {resolvedAbilities.length === 0 ? (
                  <p className="text-[#8696A0] py-4 text-center">No abilities scoped here yet. Pick a pet above or add one.</p>
                ) : (
                  resolvedAbilities.map((ab) => (
                    <div key={ab.id} className="p-3 rounded-xl bg-[#182229] border border-[#22303A] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-xs">
                            {ab.emoji} {ab.name} <span className="uppercase text-[10px] text-[#25D366]">[{ab.abilityType}]</span>
                          </p>
                          <p className="text-[10.5px] text-[#8696A0]">{ab.description}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => patchAbility(ab.id, { enabled: ab.enabled === false })}
                            className={`px-2 py-1 rounded text-[10px] font-bold border ${
                              ab.enabled === false ? 'border-rose-500/40 text-rose-300' : 'border-[#25D366]/40 text-[#25D366]'
                            }`}
                          >
                            {ab.enabled === false ? 'OFF' : 'ON'}
                          </button>
                          <button type="button" onClick={() => void handleDeleteAbility(ab.id)} className="p-1.5 rounded bg-rose-500/15 text-rose-300">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px]">
                        <div>
                          <label className="text-[#8696A0]">Unlock Lv</label>
                          <input
                            type="number"
                            min={1}
                            value={ab.unlockLevel}
                            onChange={(e) => patchAbility(ab.id, { unlockLevel: Math.max(1, Number(e.target.value) || 1) })}
                            className="w-full h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                          />
                        </div>
                        <div>
                          <label className="text-[#8696A0]">Cooldown (s)</label>
                          <input
                            type="number"
                            min={0}
                            value={ab.cooldownSec}
                            onChange={(e) => patchAbility(ab.id, { cooldownSec: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                          />
                        </div>
                        <div>
                          <label className="text-[#8696A0]">Upgrade XP</label>
                          <input
                            type="number"
                            min={10}
                            value={ab.upgradeCostXp}
                            onChange={(e) => patchAbility(ab.id, { upgradeCostXp: Math.max(10, Number(e.target.value) || 50) })}
                            className="w-full h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                          />
                        </div>
                        <div>
                          <label className="text-[#8696A0]">Base Val</label>
                          <input
                            type="number"
                            min={1}
                            value={ab.effectConfig.baseValue}
                            onChange={(e) => patchAbility(ab.id, { effectConfig: { ...ab.effectConfig, baseValue: Math.max(1, Number(e.target.value) || 1) } })}
                            className="w-full h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                          />
                        </div>
                        <div>
                          <label className="text-[#8696A0]">Max Limit</label>
                          <input
                            type="number"
                            min={1}
                            value={ab.maxEffectLimit}
                            onChange={(e) => patchAbility(ab.id, { maxEffectLimit: Math.max(1, Number(e.target.value) || 20) })}
                            className="w-full h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942]"
                          />
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* SECTION D·E: XP CURVE & EVOLUTION CONTROL */}
          {activeSection === 'sec_de_xp_evo' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button type="button" onClick={() => onJumpBox?.('xp')} className="p-3 rounded-xl bg-[#182229] hover:border-[#25D366]/50 border border-[#22303A] text-left">
                  <p className="font-bold text-[#25D366]">10. Chat XP &amp; Anti-Spam →</p>
                  <p className="text-[10.5px] text-[#8696A0]">Daily Cap: {config.xpConfig?.dailyXpLimit ?? 120} XP</p>
                </button>
                <button type="button" onClick={() => onJumpBox?.('levels')} className="p-3 rounded-xl bg-[#182229] hover:border-[#25D366]/50 border border-[#22303A] text-left">
                  <p className="font-bold text-[#25D366]">11. Level Curve Management →</p>
                  <p className="text-[10.5px] text-[#8696A0]">Max Level: {config.xpConfig?.maxLevel ?? 50} ({config.xpConfig?.progressionSpeedMultiplier ?? 1}x)</p>
                </button>
                <button type="button" onClick={() => onJumpBox?.('evolution')} className="p-3 rounded-xl bg-[#182229] hover:border-[#25D366]/50 border border-[#22303A] text-left">
                  <p className="font-bold text-[#25D366]">12. Evolution Stages Editor →</p>
                  <p className="text-[10.5px] text-[#8696A0]">{(config.evolutionStages || []).length} configured stages</p>
                </button>
              </div>
              <div className="p-3.5 rounded-xl bg-[#182229] border border-[#22303A] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold">Run Live XP Curve Impact Analysis</p>
                  <button
                    type="button"
                    disabled={xpImpactBusy}
                    onClick={async () => {
                      setXpImpactBusy(true);
                      try {
                        setXpImpact(await previewPetAdminXpCurve(config));
                      } finally {
                        setXpImpactBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-50"
                  >
                    {xpImpactBusy ? 'Checking...' : 'Calculate Impact'}
                  </button>
                </div>
                {xpImpact && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2 rounded bg-[#0B141A]">Users: <strong>{xpImpact.trackedUsers}</strong></div>
                    <div className="p-2 rounded bg-[#0B141A] text-[#25D366]">Level Ups: <strong>+{xpImpact.levelIncreaseCount}</strong></div>
                    <div className="p-2 rounded bg-[#0B141A] text-amber-300">Level Downs: <strong>{xpImpact.levelDecreaseCount}</strong></div>
                    <div className="p-2 rounded bg-[#0B141A] text-sky-300">Stage Shifts: <strong>{xpImpact.stageShiftCount}</strong></div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION F: MINI GAME CONTROL */}
          {activeSection === 'sec_f_minigames' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <AdminSwitch label="Mini Games Enabled" checked={uCfg.miniGamesEnabled} onChange={(v) => setUCfg((p) => ({ ...p, miniGamesEnabled: v }))} />
                <div className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                  <span>Daily Cap</span>
                  <input type="number" min={1} max={100} value={uCfg.dailyMiniGameCap} onChange={(e) => setUCfg((p) => ({ ...p, dailyMiniGameCap: Number(e.target.value) || 25 }))} className="w-16 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                </div>
                <div className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                  <span>Max XP / Play</span>
                  <input type="number" min={5} max={150} value={uCfg.miniGameCoinRewardCap} onChange={(e) => setUCfg((p) => ({ ...p, miniGameCoinRewardCap: Number(e.target.value) || 45 }))} className="w-16 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                </div>
                <div className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                  <span>Cooldown (s)</span>
                  <input type="number" min={0} max={120} value={uCfg.miniGameCooldownSec ?? 5} onChange={(e) => setUCfg((p) => ({ ...p, miniGameCooldownSec: Number(e.target.value) || 5 }))} className="w-16 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {miniGameDefs.map((mg) => {
                  const updateGame = (patch: Partial<PetMiniGameAdminDef>) => {
                    const nextList = miniGameDefs.map((x) => (x.id === mg.id ? { ...x, ...patch } : x));
                    setUCfg((p) => ({ ...p, miniGameDefs: nextList }));
                  };
                  return (
                    <div key={mg.id} className="p-3 rounded-xl bg-[#182229] border border-[#22303A] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold">{mg.emoji} {mg.name}</span>
                        <input type="checkbox" checked={mg.enabled} onChange={(e) => updateGame({ enabled: e.target.checked })} className="accent-[#25D366] w-4 h-4" />
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                        <select value={mg.difficulty} onChange={(e) => updateGame({ difficulty: e.target.value as PetMiniGameAdminDef['difficulty'] })} className="h-7 px-1.5 rounded bg-[#0B141A] border border-[#2A3942]">
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                        </select>
                        <input type="number" min={1} value={mg.baseXpReward} onChange={(e) => updateGame({ baseXpReward: Number(e.target.value) || 10 })} title="Base XP" className="h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                        <input type="number" min={50} value={mg.maxPlausibleScore} onChange={(e) => updateGame({ maxPlausibleScore: Number(e.target.value) || 500 })} title="Anti-Cheat Score Ceiling" className="h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Suspicious Scores Anti-Cheat Feed */}
              <div className="p-3 rounded-xl bg-[#182229] border border-rose-500/25 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-rose-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" /> Anti-Cheat Suspicious Score Alerts ({analytics?.suspiciousScoresCount ?? 0})
                  </p>
                  <button type="button" onClick={() => void loadOverview()} className="text-[11px] text-[#25D366] flex items-center gap-1">
                    <RefreshCw className={`w-3 h-3 ${loadingOverview ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                </div>
                {(analytics?.suspiciousScores || []).slice(0, 6).map((sc) => (
                  <div key={sc.id} className="p-2 rounded-lg bg-[#0B141A] flex items-center justify-between text-[11px]">
                    <span className="truncate">{sc.displayName} · {sc.gameId} · Score {sc.score} ({sc.durationSec}s)</span>
                    <span className="text-rose-300 font-semibold shrink-0">{sc.flagReason}</span>
                  </div>
                ))}
                {(analytics?.suspiciousScores || []).length === 0 && (
                  <p className="text-[11px] text-[#8696A0]">No suspicious scores flagged.</p>
                )}
              </div>
            </div>
          )}

          {/* SECTION G: PET RACING CONTROL */}
          {activeSection === 'sec_g_racing' && (
            <div className="space-y-4">
              {(() => {
                const rc = uCfg.raceConfig || DEFAULT_PET_UNIVERSE_CONFIG.raceConfig!;
                const patchRc = (patch: Partial<typeof rc>) =>
                  setUCfg((p) => ({ ...p, raceConfig: { ...(p.raceConfig || DEFAULT_PET_UNIVERSE_CONFIG.raceConfig!), ...patch } }));
                const toggleFormat = (fmt: PetRaceFormat) => {
                  const exists = rc.allowedFormats.includes(fmt);
                  const next = exists ? rc.allowedFormats.filter((f) => f !== fmt) : [...rc.allowedFormats, fmt];
                  patchRc({ allowedFormats: next.length > 0 ? next : ['solo_sprint'] });
                };
                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <AdminSwitch label="Pet Racing Enabled" checked={uCfg.petRacingEnabled} onChange={(v) => { setUCfg((p) => ({ ...p, petRacingEnabled: v })); patchRc({ enabled: v }); }} />
                      <div className="p-2.5 rounded-xl bg-[#182229] flex flex-wrap items-center gap-2">
                        {(['solo_sprint', 'friend_duel', 'grand_prix'] as PetRaceFormat[]).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => toggleFormat(fmt)}
                            className={`px-2 py-1 rounded text-[10.5px] font-bold border ${
                              rc.allowedFormats.includes(fmt) ? 'bg-[#25D366]/20 border-[#25D366] text-[#25D366]' : 'bg-[#0B141A] border-[#2A3942] text-[#8696A0]'
                            }`}
                          >
                            {fmt}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="p-2.5 rounded-xl bg-[#182229]">
                        <label className="text-[#8696A0]">1st Place XP</label>
                        <input type="number" min={5} value={rc.winXpReward} onChange={(e) => patchRc({ winXpReward: Number(e.target.value) || 45 })} className="w-full h-8 px-2 mt-1 rounded bg-[#0B141A] border border-[#2A3942]" />
                      </div>
                      <div className="p-2.5 rounded-xl bg-[#182229]">
                        <label className="text-[#8696A0]">2nd Place XP</label>
                        <input type="number" min={0} value={rc.runnerUpXpReward} onChange={(e) => patchRc({ runnerUpXpReward: Number(e.target.value) || 25 })} className="w-full h-8 px-2 mt-1 rounded bg-[#0B141A] border border-[#2A3942]" />
                      </div>
                      <div className="p-2.5 rounded-xl bg-[#182229]">
                        <label className="text-[#8696A0]">Daily Race Cap</label>
                        <input type="number" min={1} value={rc.dailyRaceLimit} onChange={(e) => patchRc({ dailyRaceLimit: Number(e.target.value) || 12 })} className="w-full h-8 px-2 mt-1 rounded bg-[#0B141A] border border-[#2A3942]" />
                      </div>
                      <div className="p-2.5 rounded-xl bg-[#182229]">
                        <label className="text-[#8696A0]">Speed Weight</label>
                        <input type="number" step="0.1" min={0.5} max={2.5} value={rc.speedAttrWeight} onChange={(e) => patchRc({ speedAttrWeight: Number(e.target.value) || 1 })} className="w-full h-8 px-2 mt-1 rounded bg-[#0B141A] border border-[#2A3942]" />
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          )}

          {/* SECTION H: FRIENDSHIP & GIFT CONTROL */}
          {activeSection === 'sec_h_social_gifts' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <AdminSwitch label="Pet Friendships" checked={uCfg.petFriendshipEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petFriendshipEnabled: v }))} />
                <AdminSwitch label="Visits & Gifts" checked={uCfg.petVisitAndGiftEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petVisitAndGiftEnabled: v }))} />
                <div className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                  <span>Max Friends</span>
                  <input type="number" min={1} max={200} value={uCfg.maxFriendsPerPet ?? 50} onChange={(e) => setUCfg((p) => ({ ...p, maxFriendsPerPet: Number(e.target.value) || 50 }))} className="w-16 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                </div>
              </div>

              {/* Add Gift Item */}
              <div className="p-3 rounded-xl bg-[#182229] grid grid-cols-2 sm:grid-cols-6 gap-2">
                <input type="text" value={giftDraft.name} onChange={(e) => setGiftDraft((g) => ({ ...g, name: e.target.value }))} placeholder="Gift Name" className="col-span-2 h-8 px-2.5 rounded bg-[#0B141A] border border-[#2A3942]" />
                <input type="text" value={giftDraft.emoji} onChange={(e) => setGiftDraft((g) => ({ ...g, emoji: e.target.value.slice(0, 4) }))} placeholder="Emoji" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                <select value={giftDraft.category} onChange={(e) => setGiftDraft((g) => ({ ...g, category: e.target.value as PetGiftCategory }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                  {(['food', 'toy', 'accessory', 'decor', 'event'] as PetGiftCategory[]).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input type="number" min={5} value={giftDraft.priceXp} onChange={(e) => setGiftDraft((g) => ({ ...g, priceXp: Number(e.target.value) || 20 }))} placeholder="XP Cost" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                <button
                  type="button"
                  disabled={!giftDraft.name.trim()}
                  onClick={() => {
                    const nextGift: PetGiftCatalogItem = { id: `gift_${Date.now()}`, ...giftDraft, enabled: true };
                    setUCfg((p) => ({ ...p, giftCatalog: [nextGift, ...giftCatalog] }));
                    setGiftDraft((g) => ({ ...g, name: '' }));
                  }}
                  className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                >
                  Add Gift
                </button>
              </div>

              <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar">
                {giftCatalog.map((g) => (
                  <div key={g.id} className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                    <span className="font-semibold">{g.emoji} {g.name} ({g.category}) · {g.priceXp} XP · +{g.friendshipXpBonus} Bond</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={g.enabled}
                        onChange={(e) => setUCfg((p) => ({ ...p, giftCatalog: giftCatalog.map((x) => (x.id === g.id ? { ...x, enabled: e.target.checked } : x)) }))}
                        className="accent-[#25D366]"
                      />
                      <button
                        type="button"
                        onClick={() => setUCfg((p) => ({ ...p, giftCatalog: giftCatalog.filter((x) => x.id !== g.id) }))}
                        className="text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION I: PET FASHION & HOUSE CONTROL */}
          {activeSection === 'sec_i_fashion_house' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <AdminSwitch label="Accessories Shop" checked={uCfg.accessoriesShopEnabled} onChange={(v) => setUCfg((p) => ({ ...p, accessoriesShopEnabled: v }))} />
                <AdminSwitch label="Pet House Store" checked={uCfg.petHouseEnabled} onChange={(v) => setUCfg((p) => ({ ...p, petHouseEnabled: v }))} />
                <input
                  type="text"
                  value={uCfg.fashionWeeklyTheme}
                  onChange={(e) => setUCfg((p) => ({ ...p, fashionWeeklyTheme: e.target.value }))}
                  placeholder="Weekly Runway Theme"
                  className="h-10 px-3 rounded-xl bg-[#182229] border border-[#22303A]"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFashionHouseTab('accessories')}
                  className={`px-3 py-1.5 rounded-lg font-bold border ${fashionHouseTab === 'accessories' ? 'bg-[#25D366] text-[#0B141A] border-[#25D366]' : 'bg-[#182229] border-[#22303A]'}`}
                >
                  Accessories ({accessoriesCatalog.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFashionHouseTab('house')}
                  className={`px-3 py-1.5 rounded-lg font-bold border ${fashionHouseTab === 'house' ? 'bg-[#25D366] text-[#0B141A] border-[#25D366]' : 'bg-[#182229] border-[#22303A]'}`}
                >
                  House Decor ({houseCatalog.length})
                </button>
                <input ref={itemImgInputRef} type="file" accept="image/*,.svg" onChange={(e) => void handleUploadItemImage(e)} className="hidden" />
                <button type="button" onClick={() => itemImgInputRef.current?.click()} className="ml-auto px-3 py-1.5 rounded-lg bg-[#182229] border border-[#2A3942] flex items-center gap-1">
                  {uploadingItemImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-[#25D366]" />}
                  <span>Upload Item Art</span>
                </button>
              </div>

              {fashionHouseTab === 'accessories' ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-[#182229] grid grid-cols-2 sm:grid-cols-6 gap-2">
                    <input type="text" value={accDraft.name} onChange={(e) => setAccDraft((a) => ({ ...a, name: e.target.value }))} placeholder="Accessory Name" className="col-span-2 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                    <select value={accDraft.category} onChange={(e) => setAccDraft((a) => ({ ...a, category: e.target.value as PetAccessoryCategory }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                      {(['hat', 'crown', 'glasses', 'clothes', 'wings', 'shoes', 'background', 'aura', 'effect'] as PetAccessoryCategory[]).map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input type="number" min={10} value={accDraft.priceXp} onChange={(e) => setAccDraft((a) => ({ ...a, priceXp: Number(e.target.value) || 80 }))} placeholder="XP" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                    <input type="number" min={1} value={accDraft.minLevel} onChange={(e) => setAccDraft((a) => ({ ...a, minLevel: Number(e.target.value) || 1 }))} placeholder="Min Lv" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                    <button
                      type="button"
                      disabled={!accDraft.name.trim()}
                      onClick={() => {
                        const newAcc: PetUniverseAccessoryItem = {
                          id: `acc_${Date.now()}`,
                          name: accDraft.name.trim(),
                          emoji: accDraft.emoji || '🎀',
                          imageUrl: accDraft.imageUrl || undefined,
                          category: accDraft.category,
                          rarity: accDraft.rarity,
                          priceCoins: accDraft.priceXp,
                          priceXp: accDraft.priceXp,
                          minLevel: accDraft.minLevel,
                          description: 'Custom Admin Fashion piece',
                          enabled: true,
                        };
                        setUCfg((p) => ({ ...p, customAccessories: [newAcc, ...(p.customAccessories || [])] }));
                        setAccDraft((a) => ({ ...a, name: '', imageUrl: '' }));
                      }}
                      className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                    >
                      Add
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar">
                    {accessoriesCatalog.map((acc) => (
                      <div key={acc.id} className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{acc.emoji} {acc.name} ({acc.category}) · {acc.priceXp ?? acc.priceCoins} XP · Lv.{acc.minLevel}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="checkbox"
                            checked={acc.enabled}
                            onChange={(e) =>
                              setUCfg((p) => ({
                                ...p,
                                accessoryOverrides: { ...(p.accessoryOverrides || {}), [acc.id]: { ...(p.accessoryOverrides?.[acc.id] || {}), enabled: e.target.checked } },
                              }))
                            }
                            className="accent-[#25D366]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setUCfg((p) => ({
                                ...p,
                                customAccessories: (p.customAccessories || []).filter((x) => x.id !== acc.id),
                                deletedAccessoryIds: Array.from(new Set([...(p.deletedAccessoryIds || []), acc.id])),
                              }))
                            }
                            className="text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-[#182229] grid grid-cols-2 sm:grid-cols-6 gap-2">
                    <input type="text" value={houseDraft.name} onChange={(e) => setHouseDraft((h) => ({ ...h, name: e.target.value }))} placeholder="Decor Name" className="col-span-2 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                    <select value={houseDraft.type} onChange={(e) => setHouseDraft((h) => ({ ...h, type: e.target.value as PetHouseItemType }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                      {(['furniture', 'bed', 'toy', 'plant', 'lamp', 'wallpaper', 'floor', 'window', 'background', 'decoration'] as PetHouseItemType[]).map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <select value={houseDraft.roomCategory} onChange={(e) => setHouseDraft((h) => ({ ...h, roomCategory: e.target.value as PetHouseRoomCategory | 'any' }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                      {(['any', 'living_room', 'bedroom', 'playground', 'garden', 'fantasy_room', 'seasonal_room'] as const).map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <input type="number" min={10} value={houseDraft.priceXp} onChange={(e) => setHouseDraft((h) => ({ ...h, priceXp: Number(e.target.value) || 80 }))} placeholder="XP" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                    <button
                      type="button"
                      disabled={!houseDraft.name.trim()}
                      onClick={() => {
                        const newHouse: PetHouseCatalogItem = {
                          id: `house_${Date.now()}`,
                          name: houseDraft.name.trim(),
                          emoji: houseDraft.emoji || '🪴',
                          imageUrl: houseDraft.imageUrl || undefined,
                          type: houseDraft.type,
                          roomCategory: houseDraft.roomCategory,
                          rarity: houseDraft.rarity,
                          priceCoins: houseDraft.priceXp,
                          priceXp: houseDraft.priceXp,
                          widthPct: 16,
                          heightPct: 16,
                          enabled: true,
                        };
                        setUCfg((p) => ({ ...p, customHouseItems: [newHouse, ...(p.customHouseItems || [])] }));
                        setHouseDraft((h) => ({ ...h, name: '', imageUrl: '' }));
                      }}
                      className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                    >
                      Add
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar">
                    {houseCatalog.map((hi) => (
                      <div key={hi.id} className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{hi.emoji} {hi.name} ({hi.roomCategory}) · {hi.priceXp ?? hi.priceCoins} XP</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="checkbox"
                            checked={hi.enabled}
                            onChange={(e) =>
                              setUCfg((p) => ({
                                ...p,
                                houseItemOverrides: { ...(p.houseItemOverrides || {}), [hi.id]: { ...(p.houseItemOverrides?.[hi.id] || {}), enabled: e.target.checked } },
                              }))
                            }
                            className="accent-[#25D366]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setUCfg((p) => ({
                                ...p,
                                customHouseItems: (p.customHouseItems || []).filter((x) => x.id !== hi.id),
                                deletedHouseItemIds: Array.from(new Set([...(p.deletedHouseItemIds || []), hi.id])),
                              }))
                            }
                            className="text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION J: DAILY MISSIONS CONTROL */}
          {activeSection === 'sec_j_missions' && (
            <div className="space-y-4">
              <AdminSwitch label="Missions System Enabled" checked={uCfg.missionsEnabled} onChange={(v) => setUCfg((p) => ({ ...p, missionsEnabled: v }))} />

              <div className="p-3 rounded-xl bg-[#182229] space-y-2">
                <p className="font-bold text-[#25D366]">Create Mission</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input type="text" value={missionDraft.title} onChange={(e) => setMissionDraft((m) => ({ ...m, title: e.target.value }))} placeholder="Mission Title" className="h-8 px-2.5 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="text" value={missionDraft.description} onChange={(e) => setMissionDraft((m) => ({ ...m, description: e.target.value }))} placeholder="Description" className="h-8 px-2.5 rounded bg-[#0B141A] border border-[#2A3942] sm:col-span-2" />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <select value={missionDraft.frequency} onChange={(e) => setMissionDraft((m) => ({ ...m, frequency: e.target.value as 'daily' | 'weekly' }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                  <select value={missionDraft.metric} onChange={(e) => setMissionDraft((m) => ({ ...m, metric: e.target.value as PetAdminMissionDef['metric'] }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                    {(['care_any', 'feed', 'play', 'hug', 'sleep', 'minigame', 'race', 'gift', 'ability'] as const).map((mt) => <option key={mt} value={mt}>{mt}</option>)}
                  </select>
                  <input type="number" min={1} value={missionDraft.target} onChange={(e) => setMissionDraft((m) => ({ ...m, target: Number(e.target.value) || 1 }))} placeholder="Target" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={5} value={missionDraft.rewardXp} onChange={(e) => setMissionDraft((m) => ({ ...m, rewardXp: Number(e.target.value) || 25 }))} placeholder="Reward XP" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <button
                    type="button"
                    disabled={!missionDraft.title.trim()}
                    onClick={() => {
                      const nextM: PetAdminMissionDef = { id: `m_${Date.now()}`, ...missionDraft, enabled: true };
                      setUCfg((p) => ({ ...p, customMissions: [nextM, ...missionsCatalog] }));
                      setMissionDraft((m) => ({ ...m, title: '', description: '' }));
                    }}
                    className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                  >
                    Add Mission
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar">
                {missionsCatalog.map((m) => (
                  <div key={m.id} className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold truncate">{m.emoji} {m.title} [{m.frequency.toUpperCase()}]</p>
                      <p className="text-[10.5px] text-[#8696A0]">Metric: {m.metric} · Target: {m.target} · +{m.rewardXp} Pet XP</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input type="checkbox" checked={m.enabled} onChange={(e) => setUCfg((p) => ({ ...p, customMissions: missionsCatalog.map((x) => (x.id === m.id ? { ...x, enabled: e.target.checked } : x)) }))} className="accent-[#25D366]" />
                      <button type="button" onClick={() => setUCfg((p) => ({ ...p, customMissions: missionsCatalog.filter((x) => x.id !== m.id) }))} className="text-rose-300">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION K: MYSTERY REWARD CONTROL */}
          {activeSection === 'sec_k_mystery' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <AdminSwitch label="Mystery Vault Enabled" checked={uCfg.mysteryBoxEnabled} onChange={(v) => setUCfg((p) => ({ ...p, mysteryBoxEnabled: v }))} />
                <div className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between">
                  <span>Daily Cap</span>
                  <input type="number" min={1} max={20} value={uCfg.dailyMysteryBoxLimit} onChange={(e) => setUCfg((p) => ({ ...p, dailyMysteryBoxLimit: Number(e.target.value) || 3 }))} className="w-16 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                </div>
                <div className={`p-2.5 rounded-xl border font-bold flex items-center justify-between ${Math.abs(totalEnabledOdds - 100) < 0.1 ? 'bg-[#25D366]/10 border-[#25D366]/35 text-[#25D366]' : 'bg-amber-500/15 border-amber-400/35 text-amber-300'}`}>
                  <span>Sum of Odds: {Math.round(totalEnabledOdds)}%</span>
                  <span className="text-[10px]">{Math.abs(totalEnabledOdds - 100) < 0.1 ? 'VALID' : 'TARGET 100%'}</span>
                </div>
              </div>

              {/* Mystery Boxes CRUD */}
              <div className="p-3 rounded-xl bg-[#182229] space-y-2">
                <p className="font-bold">Mystery Boxes ({mysteryBoxes.length})</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input type="text" value={boxDraft.name} onChange={(e) => setBoxDraft((b) => ({ ...b, name: e.target.value }))} placeholder="Box Name" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={0} value={boxDraft.costXp} onChange={(e) => setBoxDraft((b) => ({ ...b, costXp: Number(e.target.value) || 0 }))} placeholder="XP Cost" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <select value={boxDraft.rarity} onChange={(e) => setBoxDraft((b) => ({ ...b, rarity: e.target.value as PetRarity }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                    {RARITIES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={!boxDraft.name.trim()}
                    onClick={() => {
                      const nb: PetMysteryBoxDef = { id: `box_${Date.now()}`, ...boxDraft, enabled: true };
                      setUCfg((p) => ({ ...p, mysteryBoxes: [...mysteryBoxes, nb] }));
                      setBoxDraft((b) => ({ ...b, name: '' }));
                    }}
                    className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                  >
                    Add Box
                  </button>
                </div>
                {mysteryBoxes.map((b) => (
                  <div key={b.id} className="p-2 rounded bg-[#0B141A] flex items-center justify-between gap-2">
                    <span>{b.emoji} {b.name} · {b.costXp === 0 ? 'FREE' : `${b.costXp} XP`} ({b.rarity})</span>
                    <div className="flex items-center gap-2">
                      <input type="checkbox" checked={b.enabled} onChange={(e) => setUCfg((p) => ({ ...p, mysteryBoxes: mysteryBoxes.map((x) => (x.id === b.id ? { ...x, enabled: e.target.checked } : x)) }))} className="accent-[#25D366]" />
                      <button type="button" onClick={() => setUCfg((p) => ({ ...p, mysteryBoxes: mysteryBoxes.filter((x) => x.id !== b.id) }))} className="text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Drop Tiers CRUD */}
              <div className="p-3 rounded-xl bg-[#182229] space-y-2">
                <p className="font-bold">Reward Drop Table &amp; Probabilities</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <input type="text" value={tierDraft.label} onChange={(e) => setTierDraft((t) => ({ ...t, label: e.target.value }))} placeholder="Tier Label" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={1} max={100} value={tierDraft.weightPct} onChange={(e) => setTierDraft((t) => ({ ...t, weightPct: Number(e.target.value) || 5 }))} placeholder="Odds %" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="number" min={0} value={tierDraft.xpBonus} onChange={(e) => setTierDraft((t) => ({ ...t, xpBonus: Number(e.target.value) || 20 }))} placeholder="Pet XP" className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <select value={tierDraft.unlocksPetId || ''} onChange={(e) => setTierDraft((t) => ({ ...t, unlocksPetId: e.target.value }))} className="h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                    <option value="">No Pet Unlock</option>
                    {allCatalogPets.map((cp) => <option key={cp.id} value={cp.id}>Pet: {cp.name}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={!tierDraft.label.trim()}
                    onClick={() => {
                      const nt: PetMysteryRewardTier = { id: `tier_${Date.now()}`, ...tierDraft, enabled: true };
                      setUCfg((p) => ({ ...p, mysteryRewardTable: [...mysteryTiers, nt] }));
                      setTierDraft((t) => ({ ...t, label: '' }));
                    }}
                    className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                  >
                    Add Tier
                  </button>
                </div>
                {mysteryTiers.map((t) => (
                  <div key={t.id} className="p-2 rounded bg-[#0B141A] flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate">{t.emoji} {t.label} ({t.rarity}) · <strong>{t.weightPct}%</strong> · +{t.xpBonus} Pet XP</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={t.weightPct}
                        onChange={(e) =>
                          setUCfg((p) => ({
                            ...p,
                            mysteryRewardTable: mysteryTiers.map((x) => (x.id === t.id ? { ...x, weightPct: Number(e.target.value) || 1 } : x)),
                          }))
                        }
                        className="w-14 h-7 px-1.5 rounded bg-[#182229] border border-[#2A3942]"
                      />
                      <button type="button" onClick={() => setUCfg((p) => ({ ...p, mysteryRewardTable: mysteryTiers.filter((x) => x.id !== t.id) }))} className="text-rose-300">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION L: PET AI PERSONALITY CONTROL */}
          {activeSection === 'sec_l_personality' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <AdminSwitch label="AI Personality Active" checked={uCfg.aiPersonalityEnabled} onChange={(v) => setUCfg((p) => ({ ...p, aiPersonalityEnabled: v }))} />
                <AdminSwitch label="Gemini Dialogue Enabled" checked={uCfg.aiGeminiDialogueEnabled} onChange={(v) => setUCfg((p) => ({ ...p, aiGeminiDialogueEnabled: v }))} />
                <div className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between">
                  <span>Daily AI Calls Cap</span>
                  <input type="number" min={1} max={200} value={uCfg.aiDailyLimitPerUser ?? 25} onChange={(e) => setUCfg((p) => ({ ...p, aiDailyLimitPerUser: Number(e.target.value) || 25 }))} className="w-16 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                </div>
              </div>
              <input
                type="text"
                value={uCfg.aiFallbackDialogue || ''}
                onChange={(e) => setUCfg((p) => ({ ...p, aiFallbackDialogue: e.target.value }))}
                placeholder="Global Safe Fallback Dialogue"
                className="w-full h-9 px-3 rounded-xl bg-[#182229] border border-[#22303A]"
              />

              {/* Add Custom Personality */}
              <div className="p-3 rounded-xl bg-[#182229] space-y-2">
                <p className="font-bold text-[#25D366]">Add Custom Personality Archetype</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input type="text" value={persDraft.label} onChange={(e) => setPersDraft((p) => ({ ...p, label: e.target.value }))} placeholder="Name (e.g. Royal Sage)" className="h-8 px-2.5 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <input type="text" value={persDraft.traitsCsv} onChange={(e) => setPersDraft((p) => ({ ...p, traitsCsv: e.target.value }))} placeholder="Traits CSV" className="h-8 px-2.5 rounded bg-[#0B141A] border border-[#2A3942]" />
                  <button
                    type="button"
                    disabled={!persDraft.label.trim()}
                    onClick={() => {
                      const newPers: PetPersonalityDef = {
                        id: `pers_${Date.now()}`,
                        label: persDraft.label.trim(),
                        emoji: persDraft.emoji || '✨',
                        description: persDraft.description.trim() || 'Custom personality crafted by Admin.',
                        traits: persDraft.traitsCsv.split(',').map((t) => t.trim()).filter(Boolean),
                        dialogues: {
                          happy: [persDraft.happyLine],
                          hungry: ['Could use a quick snack break! 🍓'],
                          sleepy: ['Restful starlight nap time… 💤'],
                          excited: ['Ready for an adventure! ⚡'],
                          interaction: ['Thank you for caring! 💚'],
                          special: [persDraft.specialLine],
                        },
                        enabled: true,
                      };
                      setUCfg((p) => ({ ...p, customPersonalities: [newPers, ...(p.customPersonalities || [])] }));
                      setPersDraft((p) => ({ ...p, label: '', description: '' }));
                    }}
                    className="h-8 rounded bg-[#25D366] text-[#0B141A] font-extrabold disabled:opacity-45"
                  >
                    Add Personality
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto custom-scrollbar">
                {personalitiesList.map((pr) => (
                  <div key={String(pr.id)} className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold truncate">{pr.emoji} {pr.label}</p>
                      <p className="text-[10px] text-[#8696A0] truncate">{pr.traits.join(' · ')}</p>
                    </div>
                    <span className="text-[10px] text-[#25D366] font-bold">{pr.enabled ? 'ON' : 'OFF'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION M: INDIVIDUAL USER PET CONTROL */}
          {activeSection === 'sec_m_users' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Search user by name, email, or UID..."
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#182229] border border-[#22303A]"
                  />
                </div>
                <button type="button" onClick={() => void loadUsersList(userQuery)} className="px-3 h-9 rounded-xl bg-[#25D366] text-[#0B141A] font-extrabold">
                  {searchingUsers ? 'Searching...' : 'Search'}
                </button>
              </div>

              <div className="space-y-1.5 max-h-52 overflow-y-auto custom-scrollbar">
                {userRows.map((u) => (
                  <div key={u.uid} className="p-2.5 rounded-xl bg-[#182229] flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold truncate">
                        {u.displayName} <span className="text-[#25D366]">Lv.{u.petLevel}</span> ({u.ownedPetsCount} pets · {u.equippedPetName})
                        {u.suspended && <span className="ml-1.5 text-rose-400">[SUSPENDED]</span>}
                      </p>
                      <p className="text-[10px] text-[#8696A0] font-mono truncate">{u.uid} · {u.petXp} Pet XP</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void openInspector(u.uid)}
                      className="px-3 py-1 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 text-[#25D366] font-bold"
                    >
                      Inspect
                    </button>
                  </div>
                ))}
              </div>

              {inspectLoading && <p className="text-[#8696A0] flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-[#25D366]" /> Loading User Inspector...</p>}

              {inspectedUser && !inspectLoading && (
                <div className="p-3.5 rounded-xl bg-[#182229] border border-[#25D366]/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                    <div>
                      <p className="font-extrabold text-sm">Inspector: {inspectedUser.universeProfile.displayName || selectedUid}</p>
                      <p className="text-[10.5px] text-[#8696A0]">
                        Account XP: <strong className="text-[#25D366]">{inspectedUser.accountXp?.xpAvailable ?? '—'}</strong> · Pet Lv.{inspectedUser.petXpProfile.level} ({inspectedUser.petXpProfile.totalXp} XP) · Owned Pets: {inspectedUser.universeProfile.ownedPets.length}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {inspectedUser.universeProfile.suspended ? (
                        <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'restore_pet_access' })} className="px-2.5 py-1 rounded bg-[#25D366] text-[#0B141A] font-bold">
                          Restore Access
                        </button>
                      ) : (
                        <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'suspend_pet_access' })} className="px-2.5 py-1 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-bold">
                          Suspend Access
                        </button>
                      )}
                      <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'reset_progression' })} className="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold">
                        Reset Progression
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="Audit log reason for admin action..."
                    className="w-full h-8 px-2.5 rounded bg-[#0B141A] border border-[#2A3942]"
                  />

                  {/* Grant Pet / Set XP / Set Level / Stage / Items */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex gap-1.5">
                      <select value={grantPetCatalogId} onChange={(e) => setGrantPetCatalogId(e.target.value)} className="flex-1 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                        {allCatalogPets.map((c) => <option key={c.id} value={c.id}>Grant: {c.name}</option>)}
                      </select>
                      <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'grant_pet', catalogId: grantPetCatalogId })} className="px-3 h-8 rounded bg-[#25D366] text-[#0B141A] font-bold">
                        Grant
                      </button>
                    </div>

                    <div className="flex gap-1.5">
                      <select value={grantItemKind} onChange={(e) => setGrantItemKind(e.target.value as 'accessory' | 'house_item')} className="h-8 px-1.5 rounded bg-[#0B141A] border border-[#2A3942]">
                        <option value="accessory">Accessory</option>
                        <option value="house_item">House</option>
                      </select>
                      <select value={grantItemId} onChange={(e) => setGrantItemId(e.target.value)} className="flex-1 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]">
                        {(grantItemKind === 'accessory' ? accessoriesCatalog : houseCatalog).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                      <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'grant_item', itemKind: grantItemKind, itemId: grantItemId })} className="px-2.5 h-8 rounded bg-[#25D366] text-[#0B141A] font-bold">
                        +Item
                      </button>
                      <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'remove_item', itemKind: grantItemKind, itemId: grantItemId })} className="px-2 h-8 rounded bg-rose-500/20 text-rose-300 font-bold">
                        -Item
                      </button>
                    </div>

                    <div className="flex gap-1.5">
                      <input type="number" min={0} value={exactXpInput} onChange={(e) => setExactXpInput(e.target.value)} className="w-24 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                      <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'set_pet_xp', valueNum: Number(exactXpInput) || 0 })} className="flex-1 h-8 rounded bg-[#0B141A] border border-[#2A3942] font-bold">
                        Set Pet XP
                      </button>
                    </div>

                    <div className="flex gap-1.5">
                      <input type="number" min={1} max={100} value={exactLevelInput} onChange={(e) => setExactLevelInput(e.target.value)} className="w-16 h-8 px-2 rounded bg-[#0B141A] border border-[#2A3942]" />
                      <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'set_pet_level', valueNum: Number(exactLevelInput) || 1 })} className="px-2.5 h-8 rounded bg-[#0B141A] border border-[#2A3942] font-bold">
                        Set Lv
                      </button>
                      <select value={targetStageInput} onChange={(e) => setTargetStageInput(e.target.value as PetEvolutionStageId)} className="flex-1 h-8 px-1.5 rounded bg-[#0B141A] border border-[#2A3942]">
                        {(['baby', 'advanced', 'elite', 'legendary'] as PetEvolutionStageId[]).map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                      <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'set_evolution_stage', stageId: targetStageInput })} className="px-2.5 h-8 rounded bg-[#25D366]/20 text-[#25D366] font-bold">
                        Stage
                      </button>
                    </div>
                  </div>

                  {/* Owned Pets with Remove & Ability Lock/Unlock */}
                  <div className="space-y-1.5">
                    <p className="text-[10.5px] font-bold text-[#8696A0]">Owned Companions &amp; Abilities</p>
                    {inspectedUser.universeProfile.ownedPets.map((op) => {
                      const petAbs = getResolvedAbilitiesForPet(op.catalogId, uCfg, true);
                      return (
                        <div key={op.instanceId} className="p-2 rounded-lg bg-[#0B141A] space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-bold">{op.nickname} ({op.species} · {op.rarity})</span>
                            <button type="button" disabled={actionBusy} onClick={() => void handleExecuteUserAction({ action: 'remove_pet', petInstanceId: op.instanceId })} className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                              Remove Pet
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {petAbs.map((ab) => {
                              const locked = (op.lockedAbilityIds || []).includes(ab.id);
                              return (
                                <button
                                  key={ab.id}
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() =>
                                    void handleExecuteUserAction({
                                      action: locked ? 'unlock_ability' : 'lock_ability',
                                      petInstanceId: op.instanceId,
                                      abilityId: ab.id,
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded text-[10px] border ${
                                    locked ? 'bg-rose-500/15 border-rose-500/35 text-rose-300' : 'bg-[#25D366]/15 border-[#25D366]/35 text-[#25D366]'
                                  }`}
                                >
                                  {locked ? 'Unlock ' : 'Lock '} {ab.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Audit Logs */}
              <div className="p-3 rounded-xl bg-[#182229] space-y-1.5">
                <p className="font-bold text-xs flex items-center gap-1.5"><ScrollText className="w-3.5 h-3.5 text-[#25D366]" /> Recent Admin Audit Logs ({auditLogs.length})</p>
                {auditLogs.slice(0, 8).map((log) => (
                  <div key={log.id} className="p-2 rounded bg-[#0B141A] flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="truncate"><strong className="text-[#25D366]">{log.action}</strong> · {log.summary}</span>
                    <span className="text-[#8696A0] shrink-0">{new Date(log.createdAtMs).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION N: PET ANALYTICS DASHBOARD */}
          {activeSection === 'sec_n_analytics' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="font-bold text-[#25D366]">Live Server Analytics</p>
                <button type="button" onClick={() => void loadOverview()} className="px-2.5 py-1 rounded-lg bg-[#182229] flex items-center gap-1 text-[11px]">
                  <RefreshCw className={`w-3 h-3 ${loadingOverview ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>
              {analytics ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { k: 'Pet Owners', v: analytics.totalOwners },
                      { k: 'Pets Owned', v: analytics.totalPetsOwned },
                      { k: 'Store XP Spent', v: analytics.totalStoreXpSpent.toLocaleString() },
                      { k: 'Avg Pet Lv', v: `Lv.${analytics.avgPetLevel}` },
                      { k: 'Mini-Games', v: analytics.totalMiniGamePlays },
                      { k: 'Races Logged', v: analytics.totalRacesRecorded },
                      { k: 'Mystery Boxes', v: analytics.totalMysteryBoxesOpened },
                      { k: 'Suspicious Flags', v: analytics.suspiciousScoresCount },
                    ].map((card) => (
                      <div key={card.k} className="p-3 rounded-xl bg-[#182229] border border-[#22303A]">
                        <p className="text-[10px] text-[#8696A0]">{card.k}</p>
                        <p className="text-lg font-extrabold text-[#25D366]">{card.v}</p>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-[#182229] space-y-1.5">
                      <p className="font-bold">Most Popular Pets</p>
                      {analytics.popularPets.map((pp) => (
                        <div key={pp.catalogId} className="flex justify-between text-[11px]">
                          <span>{pp.name} ({pp.rarity})</span>
                          <strong className="text-[#25D366]">{pp.count}</strong>
                        </div>
                      ))}
                    </div>
                    <div className="p-3 rounded-xl bg-[#182229] space-y-1.5">
                      <p className="font-bold">Top Used / Upgraded Abilities</p>
                      {analytics.mostUsedAbilities.map((ab) => (
                        <div key={ab.abilityId} className="flex justify-between text-[11px]">
                          <span className="truncate">{ab.abilityId}</span>
                          <span className="text-[#25D366] font-mono shrink-0">{ab.uses} uses · {ab.upgrades} upg</span>
                        </div>
                      ))}
                      {analytics.mostUsedAbilities.length === 0 && <p className="text-[#8696A0] text-[11px]">No ability activations recorded yet.</p>}
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-[#8696A0] text-center py-4">Loading server metrics...</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
