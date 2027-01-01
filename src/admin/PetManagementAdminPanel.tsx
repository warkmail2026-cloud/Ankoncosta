import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PetUniverseAdminModules } from './PetUniverseAdminModules';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Download,
  Eye,
  Film,
  FolderOpen,
  Hand,
  History,
  Image as ImageIcon,
  Loader2,
  Move,
  Palette,
  PawPrint,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_PET_SYSTEM_CONFIG,
  type PetAccessoryCatalogItem,
  type PetAnimationIntensity,
  type PetAnimationPack,
  type PetAnimationState,
  type PetAssetKind,
  type PetAssetRecord,
  type PetConfigHistoryEntry,
  type PetEvolutionStageConfig,
  type PetSystemConfig,
  type PetUserStatsRecord,
  type PetXpConfig,
  type PetXpProfileRecord,
  type PetXpTransactionRecord,
  type UserPetOverride,
  type VirtualPetSpecies,
} from '../types';
import { PET_SPECIES_META } from '../services/friendshipHubService';
import {
  adminAdjustPetXpTransaction,
  fetchAllPetXpProfilesAdmin,
  fetchPetXpTransactionsAdmin,
  getEffectiveAccessoriesCatalog,
  getEffectiveEvolutionStages,
  getEffectiveXpConfig,
  getEvolutionStageForLevel,
  getPetDateKey,
  getTotalXpRequiredForLevel,
  getXpNeededForLevel,
} from '../services/petProgressionService';
import {
  addExternalPetAssetAdmin,
  deletePetAssetAdmin,
  deleteUserPetOverrideAdmin,
  fetchAllPetUserStatsAdmin,
  fetchAllUserPetOverridesAdmin,
  fetchPetAssetsAdmin,
  fetchPetConfigHistoryAdmin,
  playPetSound,
  resetUserPetStatsAdmin,
  savePetSystemConfigAdmin,
  saveUserPetOverrideAdmin,
  subscribePetSystemConfig,
  uploadPetAssetAdmin,
  type PetSoundEvent,
} from '../services/petSystemService';
import { LiveAnimatedPet } from '../components/LiveAnimatedPet';
import { previewPetAdminXpCurve } from '../services/petUniverseService';

interface PetManagementAdminPanelProps {
  onAuditLog?: (action: string, target: string, summary: string) => void;
}

type PetAdminBoxId =
  | 'general'
  | 'appearance'
  | 'animation'
  | 'movement'
  | 'touch'
  | 'sound'
  | 'users'
  | 'stats'
  | 'assets'
  | 'xp'
  | 'levels'
  | 'evolution'
  | 'xp_analytics';

const ANIMATION_STATES: Array<{ id: PetAnimationState; label: string }> = [
  { id: 'idle', label: 'Idle' },
  { id: 'walking', label: 'Walking' },
  { id: 'jumping', label: 'Jumping' },
  { id: 'sleeping', label: 'Sleeping' },
  { id: 'happy', label: 'Happy' },
  { id: 'dragging', label: 'Dragging' },
];

const SOUND_EVENTS: Array<{ id: PetSoundEvent; label: string; toggleKey?: keyof PetSystemConfig }> = [
  { id: 'tap', label: 'Tap Reaction', toggleKey: 'soundOnTap' },
  { id: 'feed', label: 'Feed Treat', toggleKey: 'soundOnFeed' },
  { id: 'play', label: 'Play Game', toggleKey: 'soundOnPlay' },
  { id: 'jump', label: 'Playful Jump', toggleKey: 'soundOnJump' },
  { id: 'sleep', label: 'Sleep / Nap', toggleKey: 'soundOnSleep' },
  { id: 'levelup', label: 'Level Up', toggleKey: 'soundOnLevelUp' },
];

const ToggleRow: React.FC<{
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, desc, checked, onChange }) => (
  <label className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl bg-[#0B141A]/60 border border-[#22303A] hover:border-[#2A3942] cursor-pointer transition-colors">
    <div className="min-w-0">
      <p className="text-xs font-semibold text-[#E9EDEF]">{label}</p>
      {desc && <p className="text-[11px] text-[#8696A0] mt-0.5 leading-snug">{desc}</p>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={(e) => {
        e.preventDefault();
        onChange(!checked);
      }}
      className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-[#25D366]' : 'bg-[#2A3942]'
      }`}
    >
      <span
        className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  </label>
);

const SliderRow: React.FC<{
  label: string;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}> = ({ label, valueLabel, value, min, max, step, onChange }) => (
  <div className="p-3 rounded-xl bg-[#0B141A]/60 border border-[#22303A] space-y-2">
    <div className="flex items-center justify-between text-xs">
      <span className="font-semibold text-[#E9EDEF]">{label}</span>
      <span className="font-mono text-[#25D366] tabular-nums">{valueLabel}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#25D366] cursor-pointer"
    />
  </div>
);

export const PetManagementAdminPanel: React.FC<PetManagementAdminPanelProps> = ({ onAuditLog }) => {
  const [activeBox, setActiveBox] = useState<PetAdminBoxId>('general');
  const [config, setConfig] = useState<PetSystemConfig>(DEFAULT_PET_SYSTEM_CONFIG);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live preview state inside Animation Studio & Appearance
  const [previewState, setPreviewState] = useState<PetAnimationState>('idle');
  const [previewBurst, setPreviewBurst] = useState(0);

  // History & Rollback
  const [history, setHistory] = useState<PetConfigHistoryEntry[]>([]);

  // Animation Packs Editor
  const [newPackName, setNewPackName] = useState('');
  const [newPackDesc, setNewPackDesc] = useState('');
  const [editingPackId, setEditingPackId] = useState<string>('');

  // User Pet Management
  const [overrides, setOverrides] = useState<UserPetOverride[]>([]);
  const [stats, setStats] = useState<PetUserStatsRecord[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [newOverrideUid, setNewOverrideUid] = useState('');
  const [newOverrideName, setNewOverrideName] = useState('');
  const [newOverrideEmail, setNewOverrideEmail] = useState('');
  const [newOverrideSpecies, setNewOverrideSpecies] = useState<VirtualPetSpecies | ''>('');
  const [newOverrideEnabled, setNewOverrideEnabled] = useState(true);
  const [userBusyUid, setUserBusyUid] = useState('');

  // Asset Management
  const [assets, setAssets] = useState<PetAssetRecord[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [assetNameDraft, setAssetNameDraft] = useState('');
  const [assetSpeciesTag, setAssetSpeciesTag] = useState<VirtualPetSpecies | 'all'>('all');
  const [assetStateTag, setAssetStateTag] = useState<PetAnimationState | 'default'>('default');
  const [assetKindOverride, setAssetKindOverride] = useState<'auto' | PetAssetKind>('auto');
  const [spriteCols, setSpriteCols] = useState(4);
  const [spriteFrames, setSpriteFrames] = useState(4);
  const [spriteFps, setSpriteFps] = useState(8);
  const [externalUrl, setExternalUrl] = useState('');
  const [externalName, setExternalName] = useState('');
  const [externalKind, setExternalKind] = useState<PetAssetKind>('image');
  const [copiedUrl, setCopiedUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // XP Progression & Analytics state
  const [xpProfiles, setXpProfiles] = useState<PetXpProfileRecord[]>([]);
  const [xpTransactions, setXpTransactions] = useState<PetXpTransactionRecord[]>([]);
  const [xpTxFilter, setXpTxFilter] = useState<'all' | 'approved' | 'flagged_spam' | 'admin'>('all');
  const [levelSearch, setLevelSearch] = useState('');
  const [xpAdjustUid, setXpAdjustUid] = useState('');
  const [xpAdjustDelta, setXpAdjustDelta] = useState('50');
  const [xpAdjustReason, setXpAdjustReason] = useState('');
  const [historyUserUid, setHistoryUserUid] = useState('');
  const [confirmResetUid, setConfirmResetUid] = useState<string | null>(null);
  const [xpPreviewLoading, setXpPreviewLoading] = useState(false);
  const [xpPreviewData, setXpPreviewData] = useState<{
    trackedUsers: number;
    levelIncreaseCount: number;
    levelDecreaseCount: number;
    stageShiftCount: number;
    milestones: Array<{ level: number; currentTotalXp: number; proposedTotalXp: number }>;
  } | null>(null);

  const handleRunXpCurvePreview = async () => {
    setXpPreviewLoading(true);
    setError(null);
    try {
      const res = await previewPetAdminXpCurve(config);
      setXpPreviewData(res);
      flashNotice(`Calculated curve impact across ${res.trackedUsers} Pet profiles.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview XP curve impact.');
    } finally {
      setXpPreviewLoading(false);
    }
  };

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((c) => (c === msg ? null : c)), 3500);
  };

  const loadAuxData = useCallback(async () => {
    try {
      const [histList, ovList, statList, assetList, profList, txList] = await Promise.all([
        fetchPetConfigHistoryAdmin().catch(() => []),
        fetchAllUserPetOverridesAdmin().catch(() => []),
        fetchAllPetUserStatsAdmin().catch(() => []),
        fetchPetAssetsAdmin().catch(() => []),
        fetchAllPetXpProfilesAdmin().catch(() => []),
        fetchPetXpTransactionsAdmin(150).catch(() => []),
      ]);
      setHistory(histList);
      setOverrides(ovList);
      setStats(statList);
      setAssets(assetList);
      setXpProfiles(profList);
      setXpTransactions(txList);
    } catch (err) {
      console.warn('[PetAdmin] Aux data load warning:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribePetSystemConfig((cfg) => {
      setConfig((prev) => {
        if (dirty) return prev;
        return cfg;
      });
      setLoading(false);
    });
    void loadAuxData();
    return () => unsub();
  }, [dirty, loadAuxData]);

  const patchConfig = <K extends keyof PetSystemConfig>(key: K, val: PetSystemConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: val }));
    setDirty(true);
  };

  const xpCfg = useMemo(() => getEffectiveXpConfig(config), [config]);
  const evolutionStages = useMemo(() => getEffectiveEvolutionStages(config), [config]);
  const accessoriesCatalog = useMemo(() => getEffectiveAccessoriesCatalog(config), [config]);

  const patchXpConfig = <K extends keyof PetXpConfig>(key: K, val: PetXpConfig[K]) => {
    setConfig((prev) => ({
      ...prev,
      xpConfig: {
        ...getEffectiveXpConfig(prev),
        [key]: val,
      },
    }));
    setDirty(true);
  };

  const patchEvolutionStage = (index: number, patch: Partial<PetEvolutionStageConfig>) => {
    setConfig((prev) => {
      const stages = getEffectiveEvolutionStages(prev).map((s, idx) =>
        idx === index ? { ...s, ...patch } : s
      );
      return { ...prev, evolutionStages: stages };
    });
    setDirty(true);
  };

  const patchAccessoryItem = (id: string, patch: Partial<PetAccessoryCatalogItem>) => {
    setConfig((prev) => {
      const catalog = getEffectiveAccessoriesCatalog(prev).map((item) =>
        item.id === id ? { ...item, ...patch } : item
      );
      return { ...prev, evolutionAccessories: catalog };
    });
    setDirty(true);
  };

  const setLevelOverride = (level: number, rawVal: string) => {
    const trimmed = rawVal.trim();
    setConfig((prev) => {
      const nextOverrides = { ...(prev.levelXpOverrides || {}) };
      if (!trimmed) {
        delete nextOverrides[String(level)];
      } else {
        const parsed = Math.max(10, Math.min(50000, Math.round(Number(trimmed))));
        if (Number.isFinite(parsed)) {
          nextOverrides[String(level)] = parsed;
        }
      }
      return { ...prev, levelXpOverrides: nextOverrides };
    });
    setDirty(true);
  };

  const handlePublish = async (label = 'Published update from Pet Control Center', overrideCfg?: PetSystemConfig) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await savePetSystemConfigAdmin(overrideCfg || config, {
        publish: true,
        saveHistoryLabel: label,
      });
      setConfig(saved);
      setDirty(false);
      flashNotice(`Published Pet System v${saved.version} live to all users!`);
      onAuditLog?.(
        'publish_pet_config',
        'app_config/pet_system_config',
        `Published v${saved.version} (enabled=${saved.enabled}, species=${saved.defaultSpecies}, size=${saved.petSizePx}px)`
      );
      void loadAuxData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish pet configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (entry: PetConfigHistoryEntry) => {
    await handlePublish(`Rolled back to v${entry.version}`, entry.configSnapshot);
  };

  const handleResetDefaults = () => {
    setConfig({
      ...DEFAULT_PET_SYSTEM_CONFIG,
      version: config.version,
      animationPacks: config.animationPacks,
    });
    setDirty(true);
    flashNotice('Reset settings to defaults. Click Save & Publish to apply.');
  };

  const handleAddAnimationPack = () => {
    const cleanName = newPackName.trim();
    if (!cleanName) return;
    const pack: PetAnimationPack = {
      id: `pack_${Date.now()}`,
      name: cleanName.slice(0, 64),
      description: newPackDesc.trim().slice(0, 220) || 'Custom animation pack',
      species: 'all',
      published: false,
      defaultIdleState: config.defaultIdleState,
      states: {},
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    setConfig((prev) => ({
      ...prev,
      animationPacks: [...prev.animationPacks, pack],
      activePackId: pack.id,
    }));
    setEditingPackId(pack.id);
    setNewPackName('');
    setNewPackDesc('');
    setDirty(true);
    flashNotice(`Added pack "${pack.name}". Attach assets below and publish!`);
  };

  const handleTogglePackPublished = (packId: string) => {
    setConfig((prev) => ({
      ...prev,
      animationPacks: prev.animationPacks.map((p) =>
        p.id === packId ? { ...p, published: !p.published, updatedAtMs: Date.now() } : p
      ),
    }));
    setDirty(true);
  };

  const handleDeletePack = (packId: string) => {
    if (packId === 'nexus-rig-classic') return;
    setConfig((prev) => {
      const remaining = prev.animationPacks.filter((p) => p.id !== packId);
      return {
        ...prev,
        animationPacks: remaining,
        activePackId: prev.activePackId === packId ? remaining[0]?.id || 'nexus-rig-classic' : prev.activePackId,
      };
    });
    setDirty(true);
  };

  const handleUpdatePackStateAsset = (
    packId: string,
    stateKey: PetAnimationState,
    assetUrl: string,
    kind: PetAssetKind,
    sprite?: { columns?: number; frames?: number; fps?: number }
  ) => {
    setConfig((prev) => ({
      ...prev,
      animationPacks: prev.animationPacks.map((p) => {
        if (p.id !== packId) return p;
        const nextStates = { ...p.states };
        if (!assetUrl) {
          delete nextStates[stateKey];
        } else {
          nextStates[stateKey] = {
            assetUrl,
            kind,
            spriteColumns: sprite?.columns,
            spriteFrames: sprite?.frames,
            spriteFps: sprite?.fps,
          };
        }
        return { ...p, states: nextStates, updatedAtMs: Date.now() };
      }),
    }));
    setDirty(true);
  };

  const handleUploadAssetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadPct(0);
    setError(null);
    try {
      const rec = await uploadPetAssetAdmin({
        file,
        displayName: assetNameDraft || file.name,
        speciesTag: assetSpeciesTag,
        stateTag: assetStateTag,
        kindOverride: assetKindOverride === 'auto' ? undefined : assetKindOverride,
        spriteColumns: assetKindOverride === 'sprite' ? spriteCols : undefined,
        spriteFrames: assetKindOverride === 'sprite' ? spriteFrames : undefined,
        spriteFps: assetKindOverride === 'sprite' ? spriteFps : undefined,
        onProgress: setUploadPct,
      });
      setAssets((prev) => [rec, ...prev]);
      setAssetNameDraft('');
      flashNotice(`Uploaded "${rec.name}" to ${rec.provider.toUpperCase()} storage.`);
      onAuditLog?.('upload_pet_asset', rec.id, `Uploaded pet asset ${rec.name} (${rec.kind})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Asset upload failed.');
    } finally {
      setUploading(false);
      setUploadPct(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddExternalAsset = async () => {
    if (!externalUrl.trim()) return;
    setError(null);
    try {
      const rec = await addExternalPetAssetAdmin({
        name: externalName || 'External Pet Asset',
        url: externalUrl,
        kind: externalKind,
        speciesTag: assetSpeciesTag,
        stateTag: assetStateTag,
        spriteColumns: externalKind === 'sprite' ? spriteCols : undefined,
        spriteFrames: externalKind === 'sprite' ? spriteFrames : undefined,
        spriteFps: externalKind === 'sprite' ? spriteFps : undefined,
      });
      setAssets((prev) => [rec, ...prev]);
      setExternalUrl('');
      setExternalName('');
      flashNotice(`Added external asset "${rec.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid external asset URL.');
    }
  };

  const handleApplyAssetToDefault = (asset: PetAssetRecord) => {
    setConfig((prev) => ({
      ...prev,
      customDefaultAssetUrl: asset.url,
      customDefaultAssetKind: asset.kind,
    }));
    setDirty(true);
    flashNotice(`Applied "${asset.name}" as default character. Click Save & Publish!`);
  };

  const handleApplyAssetToState = (asset: PetAssetRecord, targetState: PetAnimationState) => {
    setConfig((prev) => ({
      ...prev,
      activeStateOverrides: {
        ...prev.activeStateOverrides,
        [targetState]: {
          assetUrl: asset.url,
          kind: asset.kind,
          spriteColumns: asset.spriteColumns,
          spriteFrames: asset.spriteFrames,
          spriteFps: asset.spriteFps,
        },
      },
    }));
    setDirty(true);
    setPreviewState(targetState);
    flashNotice(`Assigned "${asset.name}" to ${targetState} animation state!`);
  };

  const handleDeleteAsset = async (asset: PetAssetRecord) => {
    try {
      await deletePetAssetAdmin(asset);
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
      flashNotice(`Deleted asset "${asset.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete asset.');
    }
  };

  const handleSaveUserOverride = async (ov: UserPetOverride) => {
    setUserBusyUid(ov.uid);
    try {
      await saveUserPetOverrideAdmin(ov);
      setOverrides((prev) => {
        const exists = prev.some((x) => x.uid === ov.uid);
        return exists ? prev.map((x) => (x.uid === ov.uid ? ov : x)) : [ov, ...prev];
      });
      flashNotice(`Updated Pet rules for ${ov.displayName || ov.uid}`);
      onAuditLog?.('update_user_pet_override', ov.uid, `enabled=${ov.enabled}, species=${ov.assignedSpecies || 'default'}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save user override.');
    } finally {
      setUserBusyUid('');
    }
  };

  const handleAddUserOverride = async () => {
    if (!newOverrideUid.trim()) {
      setError('Enter a User UID to configure.');
      return;
    }
    await handleSaveUserOverride({
      uid: newOverrideUid.trim(),
      displayName: newOverrideName.trim() || undefined,
      email: newOverrideEmail.trim() || undefined,
      enabled: newOverrideEnabled,
      assignedSpecies: newOverrideSpecies,
      updatedAtMs: Date.now(),
    });
    setNewOverrideUid('');
    setNewOverrideName('');
    setNewOverrideEmail('');
    setNewOverrideSpecies('');
  };

  const handleResetUser = async (uid: string, displayName?: string, email?: string) => {
    setUserBusyUid(uid);
    try {
      await deleteUserPetOverrideAdmin(uid).catch(() => undefined);
      await resetUserPetStatsAdmin(uid).catch(() => undefined);
      const resetProf = await adminAdjustPetXpTransaction({
        targetUid: uid,
        targetDisplayName: displayName,
        targetEmail: email,
        deltaXp: 0,
        resetAll: true,
        reason: 'Admin reset pet progression & stats',
        config,
      }).catch(() => null);
      setOverrides((prev) => prev.filter((o) => o.uid !== uid));
      setStats((prev) => prev.filter((s) => s.uid !== uid));
      if (resetProf) {
        setXpProfiles((prev) => prev.map((p) => (p.uid === uid ? resetProf : p)));
      }
      setConfirmResetUid(null);
      flashNotice(`Reset pet override, stats & XP progression for ${displayName || uid}.`);
      onAuditLog?.('reset_user_pet_progression', uid, `Reset XP, level, stats & override for ${displayName || uid}`);
      void loadAuxData();
    } finally {
      setUserBusyUid('');
    }
  };

  const handleAdminAdjustXp = async (
    uid: string,
    deltaXp: number,
    displayName?: string,
    email?: string,
    reason?: string
  ) => {
    if (!uid || !Number.isFinite(deltaXp) || deltaXp === 0) return;
    setUserBusyUid(uid);
    setError(null);
    try {
      const updated = await adminAdjustPetXpTransaction({
        targetUid: uid,
        targetDisplayName: displayName,
        targetEmail: email,
        deltaXp: Math.round(deltaXp),
        reason: reason?.trim() || (deltaXp > 0 ? 'Admin bonus XP' : 'Admin XP deduction'),
        config,
      });
      setXpProfiles((prev) => {
        const exists = prev.some((p) => p.uid === uid);
        return exists ? prev.map((p) => (p.uid === uid ? updated : p)) : [updated, ...prev];
      });
      setXpAdjustUid('');
      setXpAdjustReason('');
      flashNotice(
        `${deltaXp > 0 ? 'Added' : 'Deducted'} ${Math.abs(Math.round(deltaXp))} XP for ${displayName || uid}. Now Lv.${updated.level} (${updated.totalXp} XP).`
      );
      onAuditLog?.(
        deltaXp > 0 ? 'admin_add_pet_xp' : 'admin_deduct_pet_xp',
        uid,
        `${deltaXp > 0 ? '+' : ''}${Math.round(deltaXp)} XP -> ${updated.totalXp} XP (Lv.${updated.level})${reason ? ` · ${reason}` : ''}`
      );
      void loadAuxData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to adjust user Pet XP.');
    } finally {
      setUserBusyUid('');
    }
  };

  // Merge user directory from overrides + stats + xpProfiles
  const mergedUsers = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string;
        displayName: string;
        email: string;
        override?: UserPetOverride;
        stat?: PetUserStatsRecord;
        xpProfile?: PetXpProfileRecord;
      }
    >();
    overrides.forEach((ov) => {
      map.set(ov.uid, {
        uid: ov.uid,
        displayName: ov.displayName || ov.email || ov.uid.slice(0, 8),
        email: ov.email || '',
        override: ov,
      });
    });
    stats.forEach((st) => {
      const existing = map.get(st.uid);
      map.set(st.uid, {
        uid: st.uid,
        displayName: existing?.displayName || st.displayName || st.petName || st.uid.slice(0, 8),
        email: existing?.email || st.email || '',
        override: existing?.override,
        stat: st,
        xpProfile: existing?.xpProfile,
      });
    });
    xpProfiles.forEach((pf) => {
      const existing = map.get(pf.uid);
      map.set(pf.uid, {
        uid: pf.uid,
        displayName: existing?.displayName || pf.displayName || pf.petName || pf.uid.slice(0, 8),
        email: existing?.email || pf.email || '',
        override: existing?.override,
        stat: existing?.stat,
        xpProfile: pf,
      });
    });
    const list = Array.from(map.values());
    const q = userSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.uid.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.stat?.petName || '').toLowerCase().includes(q) ||
        (u.xpProfile?.petName || '').toLowerCase().includes(q)
    );
  }, [overrides, stats, xpProfiles, userSearch]);

  const xpAnalytics = useMemo(() => {
    const today = getPetDateKey();
    let totalXpAll = 0;
    let todayXpAll = 0;
    const stageCounts: Record<string, number> = {
      baby: 0,
      growing: 0,
      advanced: 0,
      teen: 0,
      adult: 0,
      legendary: 0,
    };
    xpProfiles.forEach((p) => {
      totalXpAll += Math.max(0, Number(p.totalXp || 0));
      if (p.dailyDateKey === today) {
        todayXpAll += Math.max(0, Number(p.dailyXpEarned || 0));
      }
      const st = getEvolutionStageForLevel(p.level || 1, config).id;
      stageCounts[st] = (stageCounts[st] || 0) + 1;
    });
    const flaggedCount = xpTransactions.filter((t) => t.status === 'flagged_spam').length;
    return {
      totalXpAll,
      todayXpAll,
      activeProfiles: xpProfiles.length,
      flaggedCount,
      stageCounts,
    };
  }, [xpProfiles, xpTransactions, config]);

  const filteredXpTransactions = useMemo(() => {
    if (xpTxFilter === 'all') return xpTransactions;
    if (xpTxFilter === 'admin') {
      return xpTransactions.filter(
        (t) => t.source === 'admin_add' || t.source === 'admin_deduct' || t.source === 'admin_reset'
      );
    }
    return xpTransactions.filter((t) => t.status === xpTxFilter);
  }, [xpTransactions, xpTxFilter]);

  const handleExportXpCsv = () => {
    const header = ['Time', 'UID', 'Name', 'Source', 'DeltaXP', 'NewXP', 'NewLevel', 'Status', 'Reason'];
    const rows = filteredXpTransactions.map((t) => [
      new Date(t.createdAtMs).toISOString(),
      t.uid,
      (t.displayName || t.petName || '').replace(/,/g, ' '),
      t.source,
      String(t.xpDelta),
      String(t.newXp),
      String(t.newLevel),
      t.status,
      (t.reason || '').replace(/,/g, ' '),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-pet-xp-ledger-${getPetDateKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const aggStats = useMemo(() => {
    let taps = 0;
    let drags = 0;
    let feeds = 0;
    let plays = 0;
    let naps = 0;
    let hugs = 0;
    const speciesCount: Record<string, number> = {};
    stats.forEach((s) => {
      taps += s.tapsCount || 0;
      drags += s.dragsCount || 0;
      feeds += s.feedCount || 0;
      plays += s.playCount || 0;
      naps += s.napCount || 0;
      hugs += s.hugCount || 0;
      speciesCount[s.species] = (speciesCount[s.species] || 0) + 1;
    });
    return {
      activeUsers: stats.length,
      totalInteractions: taps + drags + feeds + plays + naps + hugs,
      taps,
      drags,
      feeds,
      plays,
      naps,
      hugs,
      speciesCount,
    };
  }, [stats]);

  const controlBoxes: Array<{
    id: PetAdminBoxId;
    title: string;
    subtitle: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'general',
      title: '1. General Settings',
      subtitle: 'Global enable, DM/group visibility & policies',
      badge: config.enabled ? 'ACTIVE' : 'OFF',
      icon: Settings2,
    },
    {
      id: 'appearance',
      title: '2. Pet Appearance',
      subtitle: 'Character, size, opacity, badges & glow',
      badge: `${config.petSizePx}px`,
      icon: Palette,
    },
    {
      id: 'animation',
      title: '3. Animation Studio',
      subtitle: 'Live preview, packs, publish & rollback',
      badge: `v${config.version}`,
      icon: Film,
    },
    {
      id: 'movement',
      title: '4. Movement Control',
      subtitle: 'Dragging, wander, default pos & bounds',
      badge: config.allowFreeMove ? 'FREE' : 'LOCKED',
      icon: Move,
    },
    {
      id: 'touch',
      title: '5. Touch Interaction',
      subtitle: 'Tap reactions, haptics & quick care strip',
      badge: config.touchReactionsEnabled ? 'ON' : 'OFF',
      icon: Hand,
    },
    {
      id: 'sound',
      title: '6. Sound Settings',
      subtitle: 'Audio toggle, volume & sound cue tester',
      badge: config.soundEnabled ? `${Math.round(config.soundVolume * 100)}%` : 'MUTED',
      icon: Volume2,
    },
    {
      id: 'users',
      title: '7. User Pet Management',
      subtitle: 'Per-user enable, assign species & resets',
      badge: `${mergedUsers.length} users`,
      icon: Users,
    },
    {
      id: 'stats',
      title: '8. Pet Statistics',
      subtitle: 'Active users, taps, drags & care counts',
      badge: `${aggStats.totalInteractions} hits`,
      icon: BarChart3,
    },
    {
      id: 'assets',
      title: '9. Asset Management',
      subtitle: 'Upload images, GIFs, SVGs, sprites & audio',
      badge: `${assets.length} files`,
      icon: FolderOpen,
    },
    {
      id: 'xp',
      title: '10. Chat XP & Anti-Spam',
      subtitle: 'Chat message rewards, cooldown & daily limits',
      badge: xpCfg.chatXpEnabled ? `${xpCfg.dailyXpLimit}/d` : 'OFF',
      icon: Zap,
    },
    {
      id: 'levels',
      title: '11. Level Management',
      subtitle: `${xpCfg.maxLevel}-level XP curve, speed & stage ranges`,
      badge: `1–${xpCfg.maxLevel}`,
      icon: TrendingUp,
    },
    {
      id: 'evolution',
      title: '12. Pet Evolution',
      subtitle: `Preview ${evolutionStages.length} stages, assets & accessories`,
      badge: `${evolutionStages.length} stages`,
      icon: Crown,
    },
    {
      id: 'xp_analytics',
      title: '13. XP History & Analytics',
      subtitle: 'Totals, level spread, spam flags & ledger',
      badge: `${xpTransactions.length} tx`,
      icon: ScrollText,
    },
  ];

  const activePack =
    config.animationPacks.find((p) => p.id === (editingPackId || config.activePackId)) ||
    config.animationPacks[0];

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center gap-3 text-sm text-[#AEBAC1]">
        <Loader2 className="w-5 h-5 animate-spin text-[#25D366]" />
        <span>Loading Pet Management &amp; Control Center...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Action Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#22303A]">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366] shrink-0">
            <PawPrint className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#E9EDEF] flex items-center gap-2">
              <span>Pet Management &amp; Control Center</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  config.enabled
                    ? 'bg-[#25D366]/20 text-[#25D366]'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {config.enabled ? 'LIVE' : 'DISABLED'}
              </span>
            </h2>
            <p className="text-xs text-[#8696A0]">
              Chat-only TikTok-style animated Pet · v{config.version} · Syncs live via Firebase without app reinstall
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dirty && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-300">
              Unsaved changes
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadAuxData()}
            className="min-h-[38px] px-3 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="min-h-[38px] px-3 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#AEBAC1] flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Defaults</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handlePublish()}
            className="min-h-[38px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save &amp; Publish Live</span>
          </button>
        </div>
      </div>

      {/* Notices */}
      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 text-xs font-semibold text-[#25D366] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs font-semibold text-rose-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 9 Categorized Control Boxes Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {controlBoxes.map((box) => {
          const Icon = box.icon;
          const active = activeBox === box.id;
          return (
            <button
              key={box.id}
              type="button"
              onClick={() => setActiveBox(box.id)}
              className={`text-left p-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                active
                  ? 'bg-[#25D366]/12 border-[#25D366] shadow-[0_0_0_1px_rgba(37,211,102,0.2)]'
                  : 'bg-[#182229] border-[#22303A] hover:border-[#2A3942]'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  active ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#0B141A] text-[#25D366]'
                }`}
              >
                <Icon className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#E9EDEF] truncate">{box.title}</p>
                  <span className="px-1.5 py-0.5 rounded bg-[#0B141A] text-[10px] font-mono text-[#25D366] shrink-0">
                    {box.badge}
                  </span>
                </div>
                <p className="text-[11px] text-[#8696A0] mt-0.5 line-clamp-1">{box.subtitle}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Control Box Panel */}
      <div className="rounded-2xl bg-[#182229] border border-[#22303A] p-4 sm:p-5 space-y-4">
        {/* BOX 1: GENERAL SETTINGS */}
        {activeBox === 'general' && (
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-[#25D366]" />
              <span>1. General Settings</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <ToggleRow
                label="Enable Pet System Globally"
                desc="Master switch. Pet only renders inside Chat Conversation screen."
                checked={config.enabled}
                onChange={(v) => patchConfig('enabled', v)}
              />
              <ToggleRow
                label="Allow Users to Adopt Pets"
                desc="Let chat participants adopt and level up a shared companion."
                checked={config.allowAdoption}
                onChange={(v) => patchConfig('allowAdoption', v)}
              />
              <ToggleRow
                label="Require Adoption Before Floating"
                desc="If ON, pet floats only in chats where a shared pet is adopted."
                checked={config.requireAdoptionToFloat}
                onChange={(v) => patchConfig('requireAdoptionToFloat', v)}
              />
              <ToggleRow
                label="Show in 1:1 Direct Chats"
                desc="Display the interactive floating pet inside direct conversations."
                checked={config.showInDirectChats}
                onChange={(v) => patchConfig('showInDirectChats', v)}
              />
              <ToggleRow
                label="Show in Group Chats"
                desc="Display the interactive floating pet inside group threads."
                checked={config.showInGroupChats}
                onChange={(v) => patchConfig('showInGroupChats', v)}
              />
              <ToggleRow
                label="Allow Users to Hide Locally"
                desc="Show a Hide button in the quick tap strip for individual chats."
                checked={config.allowUserHideLocally}
                onChange={(v) => patchConfig('allowUserHideLocally', v)}
              />
              <ToggleRow
                label="Enforce Admin Restrictions"
                desc="Prevent users from overriding locked species, bounds, or disabled status."
                checked={config.enforceAdminRestrictions}
                onChange={(v) => patchConfig('enforceAdminRestrictions', v)}
              />
              <ToggleRow
                label="Enable XP System"
                desc="Turn XP earning on or off across all chats globally."
                checked={xpCfg.xpEnabled}
                onChange={(v) => patchXpConfig('xpEnabled', v)}
              />
              <ToggleRow
                label="Enable Level Progression"
                desc="Allow pets to level up from Lv.1 up to the configured max level."
                checked={xpCfg.levelProgressionEnabled}
                onChange={(v) => patchXpConfig('levelProgressionEnabled', v)}
              />
            </div>
            <SliderRow
              label="Maximum Pet Level"
              valueLabel={`Level ${xpCfg.maxLevel}`}
              value={xpCfg.maxLevel}
              min={10}
              max={100}
              step={1}
              onChange={(v) => patchXpConfig('maxLevel', v)}
            />
            <div className="p-3 rounded-xl bg-[#25D366]/10 border border-[#25D366]/25 text-[11.5px] text-[#A7F3D0]">
              Strict Placement Guarantee: The floating Pet is architecturally mounted ONLY inside the Chat Conversation viewport (`ChatThreadView`). It never renders on Home, Chat List, Discover, or outside chat.
            </div>
          </div>
        )}

        {/* BOX 2: PET APPEARANCE */}
        {activeBox === 'appearance' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#25D366]" />
              <span>2. Pet Appearance</span>
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-[#AEBAC1] mb-2">Default Character Species</p>
                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                    {PET_SPECIES_META.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => {
                          patchConfig('defaultSpecies', sp.id);
                          patchConfig('customDefaultAssetUrl', '');
                        }}
                        className={`p-2 rounded-xl border text-center transition-all ${
                          config.defaultSpecies === sp.id && !config.customDefaultAssetUrl
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#0B141A] border-[#22303A] text-[#AEBAC1] hover:border-[#2A3942]'
                        }`}
                      >
                        <div className="flex justify-center">
                          <LiveAnimatedPet species={sp.id} size={36} glowEnabled={false} />
                        </div>
                        <p className="text-[10px] font-semibold mt-1 truncate">{sp.label}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-[#0B141A]/60 border border-[#22303A] space-y-1.5">
                    <label className="text-xs font-semibold text-[#E9EDEF]">Default Pet Name</label>
                    <input
                      type="text"
                      maxLength={32}
                      value={config.defaultName}
                      onChange={(e) => patchConfig('defaultName', e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white focus:outline-none focus:border-[#25D366]"
                    />
                  </div>
                  <div className="p-3 rounded-xl bg-[#0B141A]/60 border border-[#22303A] space-y-1.5">
                    <label className="text-xs font-semibold text-[#E9EDEF]">Custom Default Asset URL</label>
                    <input
                      type="text"
                      value={config.customDefaultAssetUrl}
                      onChange={(e) => patchConfig('customDefaultAssetUrl', e.target.value)}
                      placeholder="Optional (leave blank for Live Rig)"
                      className="w-full h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white focus:outline-none focus:border-[#25D366]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <SliderRow
                    label="Pet Size"
                    valueLabel={`${config.petSizePx} px`}
                    value={config.petSizePx}
                    min={44}
                    max={120}
                    step={2}
                    onChange={(v) => patchConfig('petSizePx', v)}
                  />
                  <SliderRow
                    label="Opacity"
                    valueLabel={`${Math.round(config.opacity * 100)}%`}
                    value={config.opacity}
                    min={0.5}
                    max={1}
                    step={0.05}
                    onChange={(v) => patchConfig('opacity', v)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ToggleRow
                    label="Show Name Badge"
                    checked={config.showNameBadge}
                    onChange={(v) => patchConfig('showNameBadge', v)}
                  />
                  <ToggleRow
                    label="Show Equipped Accessory"
                    checked={config.showEquippedAccessory}
                    onChange={(v) => patchConfig('showEquippedAccessory', v)}
                  />
                  <ToggleRow
                    label="Show Mood Tooltip on Tap"
                    checked={config.showMoodTooltipOnTap}
                    onChange={(v) => patchConfig('showMoodTooltipOnTap', v)}
                  />
                  <ToggleRow
                    label="Allow Users to Choose Species"
                    checked={config.allowUserSpeciesChoice}
                    onChange={(v) => patchConfig('allowUserSpeciesChoice', v)}
                  />
                  <ToggleRow
                    label="Ambient Character Glow"
                    checked={config.glowEnabled}
                    onChange={(v) => patchConfig('glowEnabled', v)}
                  />
                </div>
              </div>

              {/* Live Character Preview */}
              <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 flex flex-col items-center justify-center gap-3 min-h-[220px]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8696A0]">
                  Live Appearance Preview
                </span>
                <div style={{ opacity: config.opacity }}>
                  <LiveAnimatedPet
                    species={config.defaultSpecies}
                    state={previewState}
                    size={config.petSizePx}
                    animationSpeed={config.animationSpeed}
                    intensity={config.animationIntensity}
                    blinkingEnabled={config.blinkingEnabled}
                    breathingEnabled={config.breathingEnabled}
                    headTiltEnabled={config.headTiltEnabled}
                    glowEnabled={config.glowEnabled}
                    customAssetUrl={config.customDefaultAssetUrl}
                    customAssetKind={config.customDefaultAssetKind}
                    particleBurstKey={previewBurst}
                  />
                </div>
                {config.showNameBadge && (
                  <span className="px-2 py-0.5 rounded-full bg-black/70 border border-white/15 text-[10px] font-semibold text-white">
                    {config.defaultName || 'Mochi'} · Lv.1
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPreviewState('happy');
                    setPreviewBurst((k) => k + 1);
                    window.setTimeout(() => setPreviewState('idle'), 1600);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/35 text-[11px] font-semibold text-[#25D366]"
                >
                  Trigger Reaction
                </button>
              </div>
            </div>
          </div>
        )}

        {/* BOX 3: ANIMATION STUDIO */}
        {activeBox === 'animation' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Film className="w-4 h-4 text-[#25D366]" />
              <span>3. Animation Studio</span>
            </h3>

            {/* Live State Preview Stage */}
            <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 flex flex-col sm:flex-row items-center gap-5">
              <div className="w-32 h-32 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-center shrink-0">
                <LiveAnimatedPet
                  species={config.defaultSpecies}
                  state={previewState}
                  size={84}
                  animationSpeed={config.animationSpeed}
                  intensity={config.animationIntensity}
                  blinkingEnabled={config.blinkingEnabled}
                  breathingEnabled={config.breathingEnabled}
                  headTiltEnabled={config.headTiltEnabled}
                  glowEnabled={config.glowEnabled}
                  customAssetUrl={config.customDefaultAssetUrl}
                  customAssetKind={config.customDefaultAssetKind}
                  stateAssetOverride={config.activeStateOverrides[previewState] || activePack?.states?.[previewState]}
                  particleBurstKey={previewBurst}
                />
              </div>
              <div className="flex-1 space-y-2.5 w-full">
                <p className="text-xs font-semibold text-[#E9EDEF]">
                  Preview Animation State: <span className="text-[#25D366] uppercase">{previewState}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ANIMATION_STATES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setPreviewState(st.id);
                        if (st.id === 'happy') setPreviewBurst((k) => k + 1);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        previewState === st.id
                          ? 'bg-[#25D366] border-[#25D366] text-[#0B141A]'
                          : 'bg-[#182229] border-[#2A3942] text-[#AEBAC1] hover:text-white'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-[#8696A0]">Intensity:</span>
                  {(['subtle', 'normal', 'lively'] as PetAnimationIntensity[]).map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => patchConfig('animationIntensity', lv)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize border ${
                        config.animationIntensity === lv
                          ? 'bg-[#25D366]/20 border-[#25D366] text-[#25D366]'
                          : 'bg-[#182229] border-[#22303A] text-[#8696A0]'
                      }`}
                    >
                      {lv}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Individual Animation Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <ToggleRow label="Natural Blinking" checked={config.blinkingEnabled} onChange={(v) => patchConfig('blinkingEnabled', v)} />
              <ToggleRow label="Realistic Breathing" checked={config.breathingEnabled} onChange={(v) => patchConfig('breathingEnabled', v)} />
              <ToggleRow label="Head Tilt & Ears" checked={config.headTiltEnabled} onChange={(v) => patchConfig('headTiltEnabled', v)} />
              <ToggleRow label="Walking Animation" checked={config.walkingEnabled} onChange={(v) => patchConfig('walkingEnabled', v)} />
              <ToggleRow label="Jumping Animation" checked={config.jumpingEnabled} onChange={(v) => patchConfig('jumpingEnabled', v)} />
              <ToggleRow label="Sleeping Animation" checked={config.sleepingEnabled} onChange={(v) => patchConfig('sleepingEnabled', v)} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <SliderRow
                label="Animation Speed"
                valueLabel={`${config.animationSpeed.toFixed(1)}x`}
                value={config.animationSpeed}
                min={0.5}
                max={2.0}
                step={0.1}
                onChange={(v) => patchConfig('animationSpeed', v)}
              />
              <SliderRow
                label="Idle Sleep Timeout"
                valueLabel={`${config.idleSleepTimeoutSec}s`}
                value={config.idleSleepTimeoutSec}
                min={10}
                max={300}
                step={5}
                onChange={(v) => patchConfig('idleSleepTimeoutSec', v)}
              />
              <div className="p-3 rounded-xl bg-[#0B141A]/60 border border-[#22303A] space-y-1.5">
                <label className="text-xs font-semibold text-[#E9EDEF]">Default Idle State</label>
                <select
                  value={config.defaultIdleState}
                  onChange={(e) => patchConfig('defaultIdleState', e.target.value as PetAnimationState)}
                  className="w-full h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                >
                  {ANIMATION_STATES.filter((s) => s.id !== 'dragging').map((st) => (
                    <option key={st.id} value={st.id}>{st.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Animation Packs Manager */}
            <div className="rounded-2xl bg-[#0B141A]/70 border border-[#22303A] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-[#E9EDEF] uppercase tracking-wider">
                  Animation Packs ({config.animationPacks.length})
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="New pack name..."
                    value={newPackName}
                    onChange={(e) => setNewPackName(e.target.value)}
                    className="h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                  />
                  <input
                    type="text"
                    placeholder="Short description..."
                    value={newPackDesc}
                    onChange={(e) => setNewPackDesc(e.target.value)}
                    className="h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddAnimationPack}
                    className="h-8 px-3 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Pack
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {config.animationPacks.map((pack) => {
                  const isActive = config.activePackId === pack.id;
                  return (
                    <div
                      key={pack.id}
                      className={`p-3 rounded-xl border space-y-2 ${
                        isActive ? 'bg-[#25D366]/10 border-[#25D366]/45' : 'bg-[#111B21] border-[#22303A]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-2">
                            <span>{pack.name}</span>
                            {isActive && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#25D366]/20 text-[#25D366]">ACTIVE</span>}
                            <span className={`text-[10px] px-1.5 py-0.5 rounded ${pack.published ? 'bg-sky-500/20 text-sky-300' : 'bg-amber-500/20 text-amber-300'}`}>
                              {pack.published ? 'PUBLISHED' : 'DRAFT'}
                            </span>
                          </p>
                          <p className="text-[11px] text-[#8696A0]">{pack.description}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              patchConfig('activePackId', pack.id);
                              setEditingPackId(pack.id);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
                          >
                            {isActive ? 'Editing' : 'Select'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePackPublished(pack.id)}
                            className="px-2.5 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-[11px] font-semibold text-[#25D366]"
                          >
                            {pack.published ? 'Unpublish' : 'Publish'}
                          </button>
                          {pack.id !== 'nexus-rig-classic' && (
                            <button
                              type="button"
                              onClick={() => handleDeletePack(pack.id)}
                              className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {editingPackId === pack.id && (
                        <div className="pt-2 border-t border-[#22303A] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {ANIMATION_STATES.map((st) => (
                            <div key={st.id} className="space-y-1">
                              <label className="text-[10.5px] font-semibold text-[#AEBAC1]">{st.label} Asset URL</label>
                              <input
                                type="text"
                                placeholder="Use Live Rig default"
                                value={pack.states[st.id]?.assetUrl || ''}
                                onChange={(e) =>
                                  handleUpdatePackStateAsset(pack.id, st.id, e.target.value, pack.states[st.id]?.kind || 'image')
                                }
                                className="w-full h-8 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-white"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Publish Rollback History */}
            <div className="rounded-2xl bg-[#0B141A]/70 border border-[#22303A] p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-[#E9EDEF] uppercase tracking-wider flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Version History &amp; Rollback ({history.length})</span>
              </h4>
              {history.length === 0 ? (
                <p className="text-xs text-[#8696A0]">No saved versions yet. Publish a change to create a rollback snapshot.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {history.map((h) => (
                    <div key={h.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#111B21] border border-[#22303A] text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#E9EDEF] truncate">
                          v{h.version} · {h.label}
                        </p>
                        <p className="text-[10.5px] text-[#8696A0]">
                          {new Date(h.createdAtMs).toLocaleString()} {h.savedByEmail ? `· ${h.savedByEmail}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleRollback(h)}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-[11px] font-semibold text-amber-300 shrink-0"
                      >
                        Rollback
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* BOX 4: MOVEMENT CONTROL */}
        {activeBox === 'movement' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Move className="w-4 h-4 text-[#25D366]" />
              <span>4. Movement Control &amp; Boundaries</span>
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ToggleRow
                    label="Allow Dragging"
                    desc="Enable smooth touch/finger dragging inside chat."
                    checked={config.dragEnabled}
                    onChange={(v) => patchConfig('dragEnabled', v)}
                  />
                  <ToggleRow
                    label="Allow Free Movement"
                    desc="If OFF, pet remains locked at default position."
                    checked={config.allowFreeMove}
                    onChange={(v) => patchConfig('allowFreeMove', v)}
                  />
                  <ToggleRow
                    label="Autonomous Playful Wander"
                    desc="Pet occasionally walks or hops inside allowed bounds."
                    checked={config.autonomousWanderEnabled}
                    onChange={(v) => patchConfig('autonomousWanderEnabled', v)}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <SliderRow
                    label="Movement Speed"
                    valueLabel={`${config.movementSpeed.toFixed(1)}x`}
                    value={config.movementSpeed}
                    min={0.4}
                    max={2.0}
                    step={0.1}
                    onChange={(v) => patchConfig('movementSpeed', v)}
                  />
                  <SliderRow
                    label="Wander Frequency"
                    valueLabel={`Every ${config.wanderIntervalSec}s`}
                    value={config.wanderIntervalSec}
                    min={6}
                    max={60}
                    step={2}
                    onChange={(v) => patchConfig('wanderIntervalSec', v)}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <SliderRow
                    label="Default Position X"
                    valueLabel={`${Math.round(config.defaultPosition.xPct)}%`}
                    value={config.defaultPosition.xPct}
                    min={config.allowedBounds.minX}
                    max={config.allowedBounds.maxX}
                    step={1}
                    onChange={(v) => patchConfig('defaultPosition', { ...config.defaultPosition, xPct: v })}
                  />
                  <SliderRow
                    label="Default Position Y"
                    valueLabel={`${Math.round(config.defaultPosition.yPct)}%`}
                    value={config.defaultPosition.yPct}
                    min={config.allowedBounds.minY}
                    max={config.allowedBounds.maxY}
                    step={1}
                    onChange={(v) => patchConfig('defaultPosition', { ...config.defaultPosition, yPct: v })}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <SliderRow
                    label="Min X"
                    valueLabel={`${config.allowedBounds.minX}%`}
                    value={config.allowedBounds.minX}
                    min={2}
                    max={45}
                    step={1}
                    onChange={(v) => patchConfig('allowedBounds', { ...config.allowedBounds, minX: v })}
                  />
                  <SliderRow
                    label="Max X"
                    valueLabel={`${config.allowedBounds.maxX}%`}
                    value={config.allowedBounds.maxX}
                    min={55}
                    max={98}
                    step={1}
                    onChange={(v) => patchConfig('allowedBounds', { ...config.allowedBounds, maxX: v })}
                  />
                  <SliderRow
                    label="Min Y"
                    valueLabel={`${config.allowedBounds.minY}%`}
                    value={config.allowedBounds.minY}
                    min={2}
                    max={45}
                    step={1}
                    onChange={(v) => patchConfig('allowedBounds', { ...config.allowedBounds, minY: v })}
                  />
                  <SliderRow
                    label="Max Y"
                    valueLabel={`${config.allowedBounds.maxY}%`}
                    value={config.allowedBounds.maxY}
                    min={55}
                    max={98}
                    step={1}
                    onChange={(v) => patchConfig('allowedBounds', { ...config.allowedBounds, maxY: v })}
                  />
                </div>
              </div>

              {/* Mini Chat Viewport Boundary Visualizer */}
              <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-3 flex flex-col gap-2">
                <span className="text-[11px] font-semibold text-[#8696A0] text-center">
                  Chat Safe-Zone Boundary Map
                </span>
                <div className="relative flex-1 min-h-[210px] rounded-xl bg-[#111B21] border border-[#2A3942] overflow-hidden">
                  <div className="h-6 bg-[#182229] border-b border-[#22303A] flex items-center px-2 text-[9px] text-[#8696A0]">
                    Chat Header (protected)
                  </div>
                  <div className="absolute inset-x-0 top-6 bottom-7">
                    <div
                      className="absolute border-2 border-dashed border-[#25D366]/65 bg-[#25D366]/8 rounded-lg"
                      style={{
                        left: `${config.allowedBounds.minX}%`,
                        right: `${100 - config.allowedBounds.maxX}%`,
                        top: `${config.allowedBounds.minY}%`,
                        bottom: `${100 - config.allowedBounds.maxY}%`,
                      }}
                    />
                    <div
                      className="absolute -translate-x-1/2 -translate-y-1/2"
                      style={{
                        left: `${config.defaultPosition.xPct}%`,
                        top: `${config.defaultPosition.yPct}%`,
                      }}
                    >
                      <LiveAnimatedPet species={config.defaultSpecies} size={34} glowEnabled={false} />
                    </div>
                  </div>
                  <div className="absolute inset-x-0 bottom-0 h-7 bg-[#182229] border-t border-[#22303A] flex items-center px-2 text-[9px] text-[#8696A0]">
                    Input &amp; Send (protected)
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* BOX 5: TOUCH INTERACTION */}
        {activeBox === 'touch' && (
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Hand className="w-4 h-4 text-[#25D366]" />
              <span>5. Touch Interaction</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <ToggleRow
                label="Enable Touch Reactions"
                desc="Master toggle for tapping, poking, and reacting."
                checked={config.touchReactionsEnabled}
                onChange={(v) => patchConfig('touchReactionsEnabled', v)}
              />
              <ToggleRow
                label="Tap-to-React Animation"
                desc="Pet jumps or wiggles happily when tapped."
                checked={config.tapReactionEnabled}
                onChange={(v) => patchConfig('tapReactionEnabled', v)}
              />
              <ToggleRow
                label="Double-Tap Opens Pet Room"
                desc="Double tap opens care stats, rename, and accessories."
                checked={config.doubleTapOpensRoom}
                onChange={(v) => patchConfig('doubleTapOpensRoom', v)}
              />
              <ToggleRow
                label="Show Quick Care Strip on Tap"
                desc="Compact Feed / Play / Sleep / Hug / Room bar."
                checked={config.showQuickActionsOnTap}
                onChange={(v) => patchConfig('showQuickActionsOnTap', v)}
              />
              <ToggleRow
                label="Haptic Vibration Feedback"
                desc="Light tactile pulse on Android devices."
                checked={config.hapticFeedbackEnabled}
                onChange={(v) => patchConfig('hapticFeedbackEnabled', v)}
              />
              <ToggleRow
                label="Drag Lift Physics"
                desc="Eyes track finger direction while dangling in the air."
                checked={config.dragLiftPhysicsEnabled}
                onChange={(v) => patchConfig('dragLiftPhysicsEnabled', v)}
              />
              <ToggleRow
                label="Heart & Sparkle Particle Bursts"
                desc="Cute floating reactions when interacting."
                checked={config.particleBurstEnabled}
                onChange={(v) => patchConfig('particleBurstEnabled', v)}
              />
            </div>
          </div>
        )}

        {/* BOX 6: SOUND SETTINGS */}
        {activeBox === 'sound' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#25D366]" />
              <span>6. Sound Settings</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <ToggleRow
                label="Enable Pet Sounds Globally"
                desc="Uses lightweight synthesized audio (zero extra bandwidth)."
                checked={config.soundEnabled}
                onChange={(v) => patchConfig('soundEnabled', v)}
              />
              <SliderRow
                label="Sound Volume"
                valueLabel={`${Math.round(config.soundVolume * 100)}%`}
                value={config.soundVolume}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => patchConfig('soundVolume', v)}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {SOUND_EVENTS.map((ev) => (
                <div key={ev.id} className="p-3 rounded-xl bg-[#0B141A]/60 border border-[#22303A] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {ev.toggleKey && (
                      <input
                        type="checkbox"
                        checked={Boolean(config[ev.toggleKey])}
                        onChange={(e) => patchConfig(ev.toggleKey!, e.target.checked as never)}
                        className="accent-[#25D366] w-4 h-4"
                      />
                    )}
                    <span className="text-xs font-semibold text-[#E9EDEF]">{ev.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => playPetSound(ev.id, config, true)}
                    className="px-2.5 py-1 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[11px] font-semibold text-[#25D366]"
                  >
                    Test
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* BOX 7: USER PET MANAGEMENT */}
        {activeBox === 'users' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#25D366]" />
              <span>7. User Pet Management</span>
            </h3>

            {/* Add Individual Override Form */}
            <div className="p-3.5 rounded-xl bg-[#0B141A]/70 border border-[#22303A] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
              <input
                type="text"
                placeholder="User UID *"
                value={newOverrideUid}
                onChange={(e) => setNewOverrideUid(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
              />
              <input
                type="text"
                placeholder="Display Name"
                value={newOverrideName}
                onChange={(e) => setNewOverrideName(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
              />
              <input
                type="email"
                placeholder="Email"
                value={newOverrideEmail}
                onChange={(e) => setNewOverrideEmail(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
              />
              <select
                value={newOverrideSpecies}
                onChange={(e) => setNewOverrideSpecies(e.target.value as VirtualPetSpecies | '')}
                className="h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
              >
                <option value="">Default Species</option>
                {PET_SPECIES_META.map((sp) => (
                  <option key={sp.id} value={sp.id}>{sp.label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setNewOverrideEnabled((v) => !v)}
                className={`h-9 rounded-lg border text-xs font-semibold ${
                  newOverrideEnabled
                    ? 'bg-[#25D366]/15 border-[#25D366]/40 text-[#25D366]'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                }`}
              >
                {newOverrideEnabled ? 'Enabled' : 'Disabled'}
              </button>
              <button
                type="button"
                onClick={() => void handleAddUserOverride()}
                className="h-9 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold"
              >
                Save Rule
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search users by name, UID, email, or pet name..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#0B141A] border border-[#22303A] text-xs text-white focus:outline-none focus:border-[#25D366]"
              />
            </div>

            {mergedUsers.length === 0 ? (
              <p className="text-xs text-[#8696A0] py-4 text-center">
                No users have interacted with a Pet or received overrides yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
                {mergedUsers.map((u) => {
                  const enabled = u.override ? u.override.enabled !== false : true;
                  const xpDisabled = Boolean(u.override?.xpDisabled);
                  const assignedSpecies = u.override?.assignedSpecies || '';
                  const lv = u.xpProfile?.level ?? u.stat?.level ?? 1;
                  const totalXp = u.xpProfile?.totalXp ?? 0;
                  const stage = getEvolutionStageForLevel(lv, config);
                  const isAdjusting = xpAdjustUid === u.uid;
                  const isConfirmingReset = confirmResetUid === u.uid;
                  return (
                    <div
                      key={u.uid}
                      className="p-3 rounded-xl bg-[#0B141A]/75 border border-[#22303A] space-y-2.5"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#E9EDEF] truncate">
                            {u.displayName}{' '}
                            <span className="text-[#25D366] font-semibold">
                              · Lv.{lv} {stage.emoji} {stage.name} · {totalXp.toLocaleString()} XP
                            </span>
                            {u.stat && (
                              <span className="text-[#8696A0] font-normal">
                                {' '}
                                ({u.stat.totalInteractions} hits)
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] font-mono text-[#8696A0] truncate">
                            {u.uid} {u.email ? `· ${u.email}` : ''}
                            {xpDisabled && (
                              <span className="ml-2 text-amber-300 font-sans font-semibold">
                                [XP PAUSED]
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <select
                            disabled={userBusyUid === u.uid}
                            value={assignedSpecies}
                            onChange={(e) =>
                              void handleSaveUserOverride({
                                uid: u.uid,
                                displayName: u.displayName,
                                email: u.email,
                                enabled,
                                xpDisabled,
                                assignedSpecies: e.target.value as VirtualPetSpecies | '',
                                updatedAtMs: Date.now(),
                              })
                            }
                            className="h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[11px] text-white"
                          >
                            <option value="">Default Species</option>
                            {PET_SPECIES_META.map((sp) => (
                              <option key={sp.id} value={sp.id}>Assign: {sp.label}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={userBusyUid === u.uid}
                            onClick={() =>
                              void handleSaveUserOverride({
                                uid: u.uid,
                                displayName: u.displayName,
                                email: u.email,
                                enabled,
                                xpDisabled: !xpDisabled,
                                assignedSpecies: assignedSpecies as VirtualPetSpecies | '',
                                updatedAtMs: Date.now(),
                              })
                            }
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border ${
                              !xpDisabled
                                ? 'bg-[#182229] border-[#2A3942] text-[#25D366]'
                                : 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                            }`}
                          >
                            {xpDisabled ? 'XP Off' : 'XP On'}
                          </button>
                          <button
                            type="button"
                            disabled={userBusyUid === u.uid}
                            onClick={() => setXpAdjustUid(isAdjusting ? '' : u.uid)}
                            className="h-8 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[11px] font-semibold text-sky-300"
                          >
                            +/- XP
                          </button>
                          <button
                            type="button"
                            onClick={() => setHistoryUserUid(historyUserUid === u.uid ? '' : u.uid)}
                            className="h-8 px-2.5 rounded-lg bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[11px] font-semibold text-[#AEBAC1] flex items-center gap-1"
                          >
                            <History className="w-3 h-3" />
                            <span>History</span>
                          </button>
                          <button
                            type="button"
                            disabled={userBusyUid === u.uid}
                            onClick={() =>
                              void handleSaveUserOverride({
                                uid: u.uid,
                                displayName: u.displayName,
                                email: u.email,
                                enabled: !enabled,
                                xpDisabled,
                                assignedSpecies: assignedSpecies as VirtualPetSpecies | '',
                                updatedAtMs: Date.now(),
                              })
                            }
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border ${
                              enabled
                                ? 'bg-[#25D366]/15 border-[#25D366]/35 text-[#25D366]'
                                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                            }`}
                          >
                            {enabled ? 'Active' : 'Disabled'}
                          </button>
                          {isConfirmingReset ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={userBusyUid === u.uid}
                                onClick={() => void handleResetUser(u.uid, u.displayName, u.email)}
                                className="h-8 px-2.5 rounded-lg bg-rose-500 text-white text-[11px] font-bold"
                              >
                                Confirm Reset
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmResetUid(null)}
                                className="h-8 px-2 rounded-lg bg-[#182229] text-[#AEBAC1] text-[11px]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={userBusyUid === u.uid}
                              onClick={() => setConfirmResetUid(u.uid)}
                              className="h-8 px-2.5 rounded-lg bg-[#182229] hover:bg-rose-500/20 border border-[#2A3942] text-[11px] font-semibold text-[#AEBAC1] hover:text-rose-300"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>

                      {isAdjusting && (
                        <div className="pt-2 border-t border-[#22303A] flex flex-wrap items-center gap-2">
                          <input
                            type="number"
                            value={xpAdjustDelta}
                            onChange={(e) => setXpAdjustDelta(e.target.value)}
                            placeholder="Amount (e.g. 50)"
                            className="w-28 h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                          />
                          <input
                            type="text"
                            value={xpAdjustReason}
                            onChange={(e) => setXpAdjustReason(e.target.value)}
                            placeholder="Audit reason required..."
                            className="flex-1 min-w-[160px] h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={userBusyUid === u.uid || !xpAdjustReason.trim()}
                            onClick={() =>
                              void handleAdminAdjustXp(
                                u.uid,
                                Math.abs(Number(xpAdjustDelta || 0)),
                                u.displayName,
                                u.email,
                                xpAdjustReason
                              )
                            }
                            className="h-8 px-3 rounded-lg bg-[#25D366] text-[#0B141A] text-[11px] font-bold disabled:opacity-45"
                          >
                            + Add XP
                          </button>
                          <button
                            type="button"
                            disabled={userBusyUid === u.uid || !xpAdjustReason.trim()}
                            onClick={() =>
                              void handleAdminAdjustXp(
                                u.uid,
                                -Math.abs(Number(xpAdjustDelta || 0)),
                                u.displayName,
                                u.email,
                                xpAdjustReason
                              )
                            }
                            className="h-8 px-3 rounded-lg bg-rose-500/20 border border-rose-400/35 text-rose-300 text-[11px] font-bold disabled:opacity-45"
                          >
                            - Deduct XP
                          </button>
                        </div>
                      )}

                      {historyUserUid === u.uid && (
                        <div className="pt-2 border-t border-[#22303A] space-y-1.5">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#8696A0]">
                            Recent User XP History
                          </p>
                          {xpTransactions.filter((t) => t.uid === u.uid).length === 0 ? (
                            <p className="text-[11px] text-[#8696A0]">No XP transactions logged for this user yet.</p>
                          ) : (
                            xpTransactions
                              .filter((t) => t.uid === u.uid)
                              .slice(0, 8)
                              .map((tx) => (
                                <div
                                  key={tx.id}
                                  className="flex items-center justify-between gap-2 text-[11px] text-[#AEBAC1] bg-[#111B21] px-2.5 py-1.5 rounded-lg border border-[#22303A]"
                                >
                                  <span className="truncate">
                                    {tx.reason || tx.source} · {new Date(tx.createdAtMs).toLocaleDateString()}
                                  </span>
                                  <span
                                    className={`font-mono font-bold shrink-0 ${
                                      tx.status === 'revoked'
                                        ? 'text-rose-400'
                                        : tx.xpDelta >= 0
                                          ? 'text-[#25D366]'
                                          : 'text-amber-300'
                                    }`}
                                  >
                                    {tx.status === 'revoked' ? 'revoked' : `${tx.xpDelta >= 0 ? '+' : ''}${tx.xpDelta} XP`} (Lv.{tx.newLevel})
                                  </span>
                                </div>
                              ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* BOX 8: PET STATISTICS */}
        {activeBox === 'stats' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#25D366]" />
              <span>8. Pet Usage Statistics</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'Active Pet Users', val: aggStats.activeUsers, tone: 'text-[#25D366]' },
                { label: 'Total Interactions', val: aggStats.totalInteractions, tone: 'text-sky-300' },
                { label: 'Taps & Hugs', val: aggStats.taps + aggStats.hugs, tone: 'text-pink-300' },
                { label: 'Finger Drags', val: aggStats.drags, tone: 'text-amber-300' },
                { label: 'Feed Actions', val: aggStats.feeds, tone: 'text-orange-300' },
                { label: 'Play Actions', val: aggStats.plays, tone: 'text-rose-300' },
                { label: 'Sleep / Naps', val: aggStats.naps, tone: 'text-indigo-300' },
                { label: 'Custom Assets', val: assets.length, tone: 'text-emerald-300' },
              ].map((kpi) => (
                <div key={kpi.label} className="p-3.5 rounded-xl bg-[#0B141A]/70 border border-[#22303A]">
                  <p className="text-[11px] text-[#8696A0]">{kpi.label}</p>
                  <p className={`text-xl font-bold tabular-nums mt-1 ${kpi.tone}`}>{kpi.val}</p>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-2.5">
              <p className="text-xs font-bold text-[#E9EDEF]">Species Distribution</p>
              <div className="space-y-2">
                {PET_SPECIES_META.map((sp) => {
                  const cnt = aggStats.speciesCount[sp.id] || 0;
                  const pct = aggStats.activeUsers > 0 ? Math.round((cnt / aggStats.activeUsers) * 100) : 0;
                  return (
                    <div key={sp.id} className="flex items-center gap-3 text-xs">
                      <span className="w-20 font-semibold text-[#E9EDEF] truncate">{sp.label}</span>
                      <div className="flex-1 h-2 rounded-full bg-[#182229] overflow-hidden">
                        <div className="h-full bg-[#25D366] transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-16 text-right font-mono text-[#8696A0] tabular-nums">{cnt} ({pct}%)</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* BOX 9: ASSET MANAGEMENT */}
        {activeBox === 'assets' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[#25D366]" />
              <span>9. Asset Management (Firebase Storage + R2 Failover)</span>
            </h3>

            {/* Upload Form */}
            <div className="p-4 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <input
                  type="text"
                  placeholder="Asset label (optional)"
                  value={assetNameDraft}
                  onChange={(e) => setAssetNameDraft(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                />
                <select
                  value={assetKindOverride}
                  onChange={(e) => setAssetKindOverride(e.target.value as 'auto' | PetAssetKind)}
                  className="h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                >
                  <option value="auto">Auto-detect Type</option>
                  <option value="image">Image (PNG/WebP)</option>
                  <option value="gif">Animated GIF</option>
                  <option value="svg">Vector SVG</option>
                  <option value="sprite">Sprite Sheet</option>
                  <option value="audio">Sound / Audio</option>
                  <option value="lottie_json">Lottie JSON</option>
                </select>
                <select
                  value={assetSpeciesTag}
                  onChange={(e) => setAssetSpeciesTag(e.target.value as VirtualPetSpecies | 'all')}
                  className="h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                >
                  <option value="all">All Species</option>
                  {PET_SPECIES_META.map((sp) => (
                    <option key={sp.id} value={sp.id}>{sp.label}</option>
                  ))}
                </select>
                <select
                  value={assetStateTag}
                  onChange={(e) => setAssetStateTag(e.target.value as PetAnimationState | 'default')}
                  className="h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                >
                  <option value="default">Default Character</option>
                  {ANIMATION_STATES.map((st) => (
                    <option key={st.id} value={st.id}>{st.label}</option>
                  ))}
                </select>
              </div>

              {assetKindOverride === 'sprite' && (
                <div className="grid grid-cols-3 gap-2">
                  <input type="number" min={1} max={32} value={spriteCols} onChange={(e) => setSpriteCols(Number(e.target.value))} placeholder="Columns" className="h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white" />
                  <input type="number" min={1} max={128} value={spriteFrames} onChange={(e) => setSpriteFrames(Number(e.target.value))} placeholder="Frames" className="h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white" />
                  <input type="number" min={1} max={60} value={spriteFps} onChange={(e) => setSpriteFps(Number(e.target.value))} placeholder="FPS" className="h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white" />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.svg,.gif,.json,audio/*"
                  onChange={(e) => void handleUploadAssetFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center gap-2 disabled:opacity-60"
                >
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>{uploading ? `Uploading ${uploadPct}%...` : 'Upload Asset File'}</span>
                </button>
                <span className="text-[11px] text-[#8696A0]">Max 15 MB · PNG, WebP, GIF, SVG, Sprite, Audio, JSON</span>
              </div>

              <div className="pt-2 border-t border-[#22303A] flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="External asset name..."
                  value={externalName}
                  onChange={(e) => setExternalName(e.target.value)}
                  className="h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                />
                <input
                  type="url"
                  placeholder="https://... external image/gif/svg URL"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  className="flex-1 min-w-[200px] h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                />
                <select
                  value={externalKind}
                  onChange={(e) => setExternalKind(e.target.value as PetAssetKind)}
                  className="h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
                >
                  <option value="image">Image</option>
                  <option value="gif">GIF</option>
                  <option value="svg">SVG</option>
                  <option value="sprite">Sprite</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleAddExternalAsset()}
                  className="h-8 px-3 rounded-lg bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#25D366]"
                >
                  Add URL
                </button>
              </div>
            </div>

            {/* Asset Library Grid */}
            {assets.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#8696A0] flex flex-col items-center gap-2">
                <ImageIcon className="w-8 h-8 opacity-40" />
                <span>No custom assets uploaded yet. The built-in 60 FPS Nexus Live Rig is active.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {assets.map((asset) => (
                  <div key={asset.id} className="p-3 rounded-xl bg-[#0B141A]/75 border border-[#22303A] space-y-2">
                    <div className="h-24 rounded-lg bg-[#111B21] border border-[#1E2A32] flex items-center justify-center overflow-hidden">
                      {asset.kind === 'audio' ? (
                        <Volume2 className="w-8 h-8 text-[#25D366]" />
                      ) : asset.kind === 'lottie_json' ? (
                        <Sparkles className="w-8 h-8 text-[#25D366]" />
                      ) : (
                        <img src={asset.url} alt={asset.name} className="h-full w-full object-contain p-1" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#E9EDEF] truncate">{asset.name}</p>
                      <p className="text-[10.5px] text-[#8696A0]">
                        {asset.kind.toUpperCase()} · {asset.provider.toUpperCase()}
                        {asset.sizeBytes ? ` · ${Math.round(asset.sizeBytes / 1024)} KB` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {asset.kind !== 'audio' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleApplyAssetToDefault(asset)}
                            className="px-2 py-1 rounded-lg bg-[#25D366]/15 text-[#25D366] text-[10.5px] font-semibold flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> Default
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleApplyAssetToState(
                                asset,
                                asset.stateTag && asset.stateTag !== 'default' ? asset.stateTag : previewState
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-sky-500/15 text-sky-300 text-[10.5px] font-semibold"
                          >
                            Set {asset.stateTag && asset.stateTag !== 'default' ? asset.stateTag : previewState}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(asset.url);
                          setCopiedUrl(asset.id);
                          window.setTimeout(() => setCopiedUrl(''), 1500);
                        }}
                        className="px-2 py-1 rounded-lg bg-[#182229] text-[#AEBAC1] text-[10.5px] font-semibold flex items-center gap-1"
                      >
                        {copiedUrl === asset.id ? <Check className="w-3 h-3 text-[#25D366]" /> : <Copy className="w-3 h-3" />}
                        URL
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAsset(asset)}
                        className="p-1 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* BOX 10: CHAT-BASED PET XP & ANTI-SPAM MANAGEMENT */}
        {activeBox === 'xp' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#25D366]" />
              <span>10. Chat-Based Pet XP &amp; Anti-Spam Guards</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <ToggleRow
                label="Enable Chat-Based XP Earning"
                desc="Award verified Pet XP from genuine chat messages, replies & 2-way conversations."
                checked={xpCfg.chatXpEnabled !== false}
                onChange={(v) => patchXpConfig('chatXpEnabled', v)}
              />
              <ToggleRow
                label="Enable Level Rewards & Celebrations"
                desc="Unlock accessories, evolution stages & level-up celebration effects."
                checked={xpCfg.levelRewardsEnabled !== false}
                onChange={(v) => patchXpConfig('levelRewardsEnabled', v)}
              />
              <ToggleRow
                label="Enable XP Master Switch"
                desc="Global switch for all Pet XP & mission claims."
                checked={xpCfg.xpEnabled}
                onChange={(v) => patchXpConfig('xpEnabled', v)}
              />
              <ToggleRow
                label="Special Event Bonus Active"
                desc="Show a live event banner in Pet Room and enable special event XP."
                checked={xpCfg.specialEventActive}
                onChange={(v) => patchXpConfig('specialEventActive', v)}
              />
            </div>

            {xpCfg.specialEventActive && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/35 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-amber-300">Event Label</label>
                  <input
                    type="text"
                    maxLength={64}
                    value={xpCfg.specialEventLabel}
                    onChange={(e) => patchXpConfig('specialEventLabel', e.target.value)}
                    placeholder="Weekend Bonus Event"
                    className="w-full h-9 px-3 rounded-lg bg-[#111B21] border border-amber-400/30 text-xs text-white"
                  />
                </div>
                <SliderRow
                  label="Special Event Bonus XP"
                  valueLabel={`+${xpCfg.specialEventXp} XP`}
                  value={xpCfg.specialEventXp}
                  min={0}
                  max={30}
                  step={1}
                  onChange={(v) => patchXpConfig('specialEventXp', v)}
                />
              </div>
            )}

            <p className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
              Chat-Based Pet XP Rewards (Server Validated)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <SliderRow label="Eligible Chat Message" valueLabel={`+${xpCfg.messageXp} XP`} value={xpCfg.messageXp} min={0} max={20} step={1} onChange={(v) => patchXpConfig('messageXp', v)} />
              <SliderRow label="Meaningful Reply Bonus" valueLabel={`+${xpCfg.replyBonusXp} XP`} value={xpCfg.replyBonusXp} min={0} max={20} step={1} onChange={(v) => patchXpConfig('replyBonusXp', v)} />
              <SliderRow label="Two-Way Conversation Bonus" valueLabel={`+${xpCfg.twoWayBonusXp} XP`} value={xpCfg.twoWayBonusXp} min={0} max={25} step={1} onChange={(v) => patchXpConfig('twoWayBonusXp', v)} />
              <SliderRow label="First New Friend Chat" valueLabel={`+${xpCfg.firstFriendBonusXp} XP`} value={xpCfg.firstFriendBonusXp} min={0} max={30} step={1} onChange={(v) => patchXpConfig('firstFriendBonusXp', v)} />
              <SliderRow label="Daily Chat Activity Bonus" valueLabel={`+${xpCfg.dailyChatBonusXp} XP`} value={xpCfg.dailyChatBonusXp} min={0} max={30} step={1} onChange={(v) => patchXpConfig('dailyChatBonusXp', v)} />
            </div>

            <p className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Chat Anti-Spam &amp; Abuse Protection
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <SliderRow label="Min Message Length" valueLabel={`${xpCfg.minMessageLength} chars`} value={xpCfg.minMessageLength} min={1} max={50} step={1} onChange={(v) => patchXpConfig('minMessageLength', v)} />
              <SliderRow label="Chat Message Cooldown" valueLabel={`${xpCfg.chatXpCooldownSec}s`} value={xpCfg.chatXpCooldownSec} min={2} max={300} step={1} onChange={(v) => patchXpConfig('chatXpCooldownSec', v)} />
              <SliderRow label="Duplicate Text Window" valueLabel={`${xpCfg.duplicateWindowSec}s`} value={xpCfg.duplicateWindowSec} min={10} max={3600} step={10} onChange={(v) => patchXpConfig('duplicateWindowSec', v)} />
              <SliderRow label="Burst Detection Window" valueLabel={`${xpCfg.burstWindowSec}s`} value={xpCfg.burstWindowSec} min={5} max={120} step={1} onChange={(v) => patchXpConfig('burstWindowSec', v)} />
              <SliderRow label="Max Burst Messages" valueLabel={`${xpCfg.burstMaxMessages} msgs`} value={xpCfg.burstMaxMessages} min={2} max={30} step={1} onChange={(v) => patchXpConfig('burstMaxMessages', v)} />
              <SliderRow label="Daily XP Limit" valueLabel={`${xpCfg.dailyXpLimit} XP/day`} value={xpCfg.dailyXpLimit} min={10} max={1000} step={10} onChange={(v) => patchXpConfig('dailyXpLimit', v)} />
              <SliderRow label="Max XP Per Event" valueLabel={`${xpCfg.maxXpPerAction} XP`} value={xpCfg.maxXpPerAction} min={1} max={30} step={1} onChange={(v) => patchXpConfig('maxXpPerAction', v)} />
            </div>

            <p className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Care &amp; Mission Bonuses (0 = Disabled for Taps/Care)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <SliderRow label="Pet Tap (Keep 0 for Chat-Only)" valueLabel={`+${xpCfg.touchXp} XP`} value={xpCfg.touchXp} min={0} max={10} step={1} onChange={(v) => patchXpConfig('touchXp', v)} />
              <SliderRow label="Daily Pet Care" valueLabel={`+${xpCfg.feedXp} XP`} value={xpCfg.feedXp} min={0} max={30} step={1} onChange={(v) => patchXpConfig('feedXp', v)} />
              <SliderRow label="Daily Login" valueLabel={`+${xpCfg.dailyLoginXp} XP`} value={xpCfg.dailyLoginXp} min={0} max={30} step={1} onChange={(v) => patchXpConfig('dailyLoginXp', v)} />
              <SliderRow label="Daily Mission" valueLabel={`+${xpCfg.dailyMissionXp} XP`} value={xpCfg.dailyMissionXp} min={0} max={30} step={1} onChange={(v) => patchXpConfig('dailyMissionXp', v)} />
              <SliderRow label="Achievement" valueLabel={`+${xpCfg.achievementXp} XP`} value={xpCfg.achievementXp} min={0} max={30} step={1} onChange={(v) => patchXpConfig('achievementXp', v)} />
              <SliderRow label="Daily Streak Bonus" valueLabel={`+${xpCfg.streakBonusXp} XP`} value={xpCfg.streakBonusXp} min={0} max={30} step={1} onChange={(v) => patchXpConfig('streakBonusXp', v)} />
            </div>

            <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] text-[11.5px] text-[#AEBAC1]">
              Server-Verified Security: Chat XP is computed exclusively by server transactions (deduplicated per <span className="text-[#25D366] font-semibold">messageId</span>, revoked on delete, capped at <span className="text-[#25D366] font-semibold">+1 Level</span> per event). Firestore rules block direct client writes to XP &amp; level fields.
            </div>
          </div>
        )}

        {/* BOX 11: LEVEL MANAGEMENT */}
        {activeBox === 'levels' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#25D366]" />
              <span>11. Level Progression Management (Lv.1–{xpCfg.maxLevel})</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <SliderRow
                label="Maximum Level Cap"
                valueLabel={`Level ${xpCfg.maxLevel}`}
                value={xpCfg.maxLevel}
                min={10}
                max={100}
                step={1}
                onChange={(v) => patchXpConfig('maxLevel', v)}
              />
              <SliderRow
                label="Progression Speed Multiplier"
                valueLabel={`${xpCfg.progressionSpeedMultiplier.toFixed(2)}x`}
                value={xpCfg.progressionSpeedMultiplier}
                min={0.5}
                max={2.5}
                step={0.05}
                onChange={(v) => patchXpConfig('progressionSpeedMultiplier', v)}
              />
            </div>

            {/* Section D: Live XP Curve Impact Preview */}
            <div className="rounded-2xl bg-[#0B141A]/75 border border-[#22303A] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                    XP Curve Impact Preview (Before Publishing)
                  </p>
                  <p className="text-[11px] text-[#8696A0]">
                    Simulate how your draft curve affects active Pet levels &amp; evolution milestones.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={xpPreviewLoading}
                  onClick={() => void handleRunXpCurvePreview()}
                  className="h-9 px-3.5 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-xs font-bold text-[#25D366] flex items-center gap-1.5 disabled:opacity-50"
                >
                  {xpPreviewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TrendingUp className="w-3.5 h-3.5" />}
                  <span>Preview Curve Impact</span>
                </button>
              </div>
              {xpPreviewData && (
                <div className="space-y-3 pt-2 border-t border-[#22303A]">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-xl bg-[#111B21] border border-[#22303A]">
                      <p className="text-[10px] text-[#8696A0]">Tracked Profiles</p>
                      <p className="text-base font-extrabold text-white">{xpPreviewData.trackedUsers}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#111B21] border border-[#22303A]">
                      <p className="text-[10px] text-[#8696A0]">Would Level Up</p>
                      <p className="text-base font-extrabold text-[#25D366]">+{xpPreviewData.levelIncreaseCount}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#111B21] border border-[#22303A]">
                      <p className="text-[10px] text-[#8696A0]">Would Level Down</p>
                      <p className="text-base font-extrabold text-amber-300">{xpPreviewData.levelDecreaseCount}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#111B21] border border-[#22303A]">
                      <p className="text-[10px] text-[#8696A0]">Stage Shifts</p>
                      <p className="text-base font-extrabold text-sky-300">{xpPreviewData.stageShiftCount}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {xpPreviewData.milestones.map((m) => (
                      <div key={m.level} className="p-2 rounded-lg bg-[#111B21] border border-[#22303A] text-[11px]">
                        <p className="font-bold text-[#E9EDEF]">Lv.{m.level}</p>
                        <p className="text-[#8696A0]">Now: {m.currentTotalXp.toLocaleString()}</p>
                        <p className="text-[#25D366] font-mono font-bold">New: {m.proposedTotalXp.toLocaleString()}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Editable Evolution Stage Level Ranges */}
            <div className="rounded-2xl bg-[#0B141A]/70 border border-[#22303A] p-4 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF]">
                Evolution Stage Boundaries
              </p>
              <div className="space-y-2">
                {evolutionStages.map((stage, idx) => (
                  <div
                    key={stage.id}
                    className="p-2.5 rounded-xl bg-[#111B21] border border-[#22303A] grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                  >
                    <div className="sm:col-span-3 flex items-center gap-2">
                      <span className="text-lg">{stage.emoji}</span>
                      <input
                        type="text"
                        value={stage.name}
                        onChange={(e) => patchEvolutionStage(idx, { name: e.target.value })}
                        className="w-full h-8 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs font-semibold text-white"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center gap-1 text-[11px] text-[#8696A0]">
                      <span>Min</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={stage.minLevel}
                        onChange={(e) => patchEvolutionStage(idx, { minLevel: Number(e.target.value) })}
                        className="w-16 h-8 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center gap-1 text-[11px] text-[#8696A0]">
                      <span>Max</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={stage.maxLevel}
                        onChange={(e) => patchEvolutionStage(idx, { maxLevel: Number(e.target.value) })}
                        className="w-16 h-8 px-2 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        value={stage.description}
                        onChange={(e) => patchEvolutionStage(idx, { description: e.target.value })}
                        placeholder="Stage description..."
                        className="w-full h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#AEBAC1]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 100-Level Custom XP Override Table */}
            <div className="rounded-2xl bg-[#0B141A]/70 border border-[#22303A] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF]">
                  Per-Level XP Requirements (Lv.2 – Lv.{xpCfg.maxLevel})
                </p>
                <input
                  type="text"
                  value={levelSearch}
                  onChange={(e) => setLevelSearch(e.target.value)}
                  placeholder="Filter level (e.g. 25)..."
                  className="h-8 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white sm:w-48"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-80 overflow-y-auto pr-1">
                {Array.from({ length: Math.max(0, xpCfg.maxLevel - 1) }, (_, i) => i + 2)
                  .filter((lv) => !levelSearch.trim() || String(lv).includes(levelSearch.trim()))
                  .map((lv) => {
                    const needed = getXpNeededForLevel(lv, config);
                    const total = getTotalXpRequiredForLevel(lv, config);
                    const hasOverride = config.levelXpOverrides?.[String(lv)] !== undefined;
                    const st = getEvolutionStageForLevel(lv, config);
                    return (
                      <div
                        key={lv}
                        className={`p-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                          hasOverride
                            ? 'bg-[#25D366]/10 border-[#25D366]/35'
                            : 'bg-[#111B21] border-[#22303A]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#E9EDEF]">
                            Lv.{lv} <span className="text-[10px] opacity-80">{st.emoji}</span>
                          </p>
                          <p className="text-[10px] text-[#8696A0] tabular-nums">
                            Total: {total.toLocaleString()} XP
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min={10}
                            max={50000}
                            value={hasOverride ? config.levelXpOverrides?.[String(lv)] : ''}
                            placeholder={String(needed)}
                            onChange={(e) => setLevelOverride(lv, e.target.value)}
                            className="w-20 h-7 px-2 rounded bg-[#0B141A] border border-[#2A3942] text-[11px] font-mono text-[#25D366] text-right"
                          />
                          {hasOverride && (
                            <button
                              type="button"
                              onClick={() => setLevelOverride(lv, '')}
                              title="Reset to curve default"
                              className="p-1 text-[#8696A0] hover:text-white"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        )}

        {/* BOX 12: PET EVOLUTION */}
        {activeBox === 'evolution' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <Crown className="w-4 h-4 text-[#25D366]" />
              <span>12. Pet Evolution Stages &amp; Unlockable Accessories</span>
            </h3>

            <ToggleRow
              label="Enable Level Rewards & Evolution Unlocks"
              desc="Unlock evolution stages, aura rings & wardrobe accessories as pets level up."
              checked={xpCfg.levelRewardsEnabled !== false}
              onChange={(v) => patchXpConfig('levelRewardsEnabled', v)}
            />

            {/* Live Side-by-Side Preview of Evolution Stages */}
            <div
              className={`grid gap-2.5 ${
                evolutionStages.length <= 3
                  ? 'grid-cols-1 sm:grid-cols-3'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5'
              }`}
            >
              {evolutionStages.map((stage, idx) => (
                <div
                  key={stage.id}
                  className="p-3 rounded-2xl bg-[#0B141A] border border-[#22303A] flex flex-col items-center gap-2 text-center"
                >
                  <span className="text-[11px] font-bold text-[#E9EDEF]">
                    {stage.emoji} {stage.name}
                  </span>
                  <span className="text-[10px] font-mono text-[#25D366]">
                    Lv.{stage.minLevel}–{stage.maxLevel}
                  </span>
                  <div className="h-20 flex items-center justify-center">
                    <LiveAnimatedPet
                      species={config.defaultSpecies}
                      state={stage.id === 'legendary' ? 'happy' : 'idle'}
                      size={56}
                      evolutionStage={stage.id}
                      evolutionAuraColor={stage.auraColor}
                      evolutionScaleFactor={stage.scaleFactor}
                      customAssetUrl={stage.customAssetUrl || config.customDefaultAssetUrl || ''}
                      customAssetKind={config.customDefaultAssetKind}
                      glowEnabled={config.glowEnabled}
                    />
                  </div>
                  <input
                    type="text"
                    value={stage.customAssetUrl || ''}
                    onChange={(e) => patchEvolutionStage(idx, { customAssetUrl: e.target.value })}
                    placeholder="Custom stage asset URL"
                    className="w-full h-7 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[10px] text-white"
                  />
                  {assets.filter((a) => a.kind !== 'audio').length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) {
                          patchEvolutionStage(idx, { customAssetUrl: e.target.value });
                        }
                      }}
                      className="w-full h-7 px-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[10px] text-[#AEBAC1]"
                    >
                      <option value="">Pick uploaded asset...</option>
                      {assets
                        .filter((a) => a.kind !== 'audio')
                        .map((a) => (
                          <option key={a.id} value={a.url}>{a.name}</option>
                        ))}
                    </select>
                  )}
                  <div className="w-full grid grid-cols-2 gap-1.5 pt-1 text-left">
                    <div>
                      <label className="text-[9.5px] text-[#8696A0]">XP Unlock Cost</label>
                      <input
                        type="number"
                        min={0}
                        value={stage.xpCost ?? 0}
                        onChange={(e) => patchEvolutionStage(idx, { xpCost: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-full h-7 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[10px] text-[#25D366] font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[9.5px] text-[#8696A0]">Reward XP</label>
                      <input
                        type="number"
                        min={0}
                        value={stage.rewardXp ?? 0}
                        onChange={(e) => patchEvolutionStage(idx, { rewardXp: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-full h-7 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[10px] text-sky-300 font-mono"
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    value={stage.unlockedAbilityName || ''}
                    onChange={(e) => patchEvolutionStage(idx, { unlockedAbilityName: e.target.value })}
                    placeholder="Unlocked ability perk..."
                    className="w-full h-7 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[10px] text-white"
                  />
                  <div className="w-full flex items-center justify-between gap-2 pt-0.5">
                    <input
                      type="text"
                      value={stage.animationEffect || ''}
                      onChange={(e) => patchEvolutionStage(idx, { animationEffect: e.target.value })}
                      placeholder="Aura/FX tag"
                      className="flex-1 min-w-0 h-7 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[10px] text-[#AEBAC1]"
                    />
                    <label className="flex items-center gap-1 text-[10px] text-[#E9EDEF] shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stage.enabled !== false}
                        onChange={(e) => patchEvolutionStage(idx, { enabled: e.target.checked })}
                        className="accent-[#25D366]"
                      />
                      <span>On</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>

            {/* Unlockable Accessories Catalog */}
            <div className="rounded-2xl bg-[#0B141A]/70 border border-[#22303A] p-4 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#E9EDEF]">
                Unlockable Accessories by Level
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {accessoriesCatalog.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-[#111B21] border border-[#22303A] flex items-center justify-between gap-2"
                  >
                    <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) => patchAccessoryItem(item.id, { enabled: e.target.checked })}
                        className="accent-[#25D366] w-4 h-4 shrink-0"
                      />
                      <span className="text-xs font-semibold text-[#E9EDEF] truncate">
                        {item.emoji} {item.label}
                      </span>
                    </label>
                    <div className="flex items-center gap-1 shrink-0 text-[10.5px] text-[#8696A0]">
                      <span>Lv.</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={item.unlockLevel}
                        onChange={(e) =>
                          patchAccessoryItem(item.id, {
                            unlockLevel: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                          })
                        }
                        className="w-12 h-7 px-1.5 rounded bg-[#0B141A] border border-[#2A3942] text-xs font-mono text-[#25D366] text-right"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* BOX 13: XP HISTORY & ANALYTICS */}
        {activeBox === 'xp_analytics' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
                <ScrollText className="w-4 h-4 text-[#25D366]" />
                <span>13. XP History &amp; Analytics</span>
              </h3>
              <button
                type="button"
                onClick={handleExportXpCsv}
                className="h-8 px-3 rounded-lg bg-[#0B141A] hover:bg-[#111B21] border border-[#2A3942] text-[11px] font-semibold text-[#25D366] flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'Total XP Earned', val: xpAnalytics.totalXpAll.toLocaleString(), tone: 'text-[#25D366]' },
                { label: "Today's XP", val: xpAnalytics.todayXpAll.toLocaleString(), tone: 'text-sky-300' },
                { label: 'Tracked Profiles', val: xpAnalytics.activeProfiles, tone: 'text-emerald-300' },
                { label: 'Flagged Spam Events', val: xpAnalytics.flaggedCount, tone: xpAnalytics.flaggedCount > 0 ? 'text-rose-300' : 'text-[#AEBAC1]' },
              ].map((kpi) => (
                <div key={kpi.label} className="p-3.5 rounded-xl bg-[#0B141A]/70 border border-[#22303A]">
                  <p className="text-[11px] text-[#8696A0]">{kpi.label}</p>
                  <p className={`text-xl font-bold tabular-nums mt-1 ${kpi.tone}`}>{kpi.val}</p>
                </div>
              ))}
            </div>

            {/* Level Distribution Across 5 Evolution Stages */}
            <div className="p-4 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-2.5">
              <p className="text-xs font-bold text-[#E9EDEF]">Level Distribution by Evolution Stage</p>
              <div className="space-y-2">
                {evolutionStages.map((stage) => {
                  const cnt = xpAnalytics.stageCounts[stage.id] || 0;
                  const pct =
                    xpAnalytics.activeProfiles > 0
                      ? Math.round((cnt / xpAnalytics.activeProfiles) * 100)
                      : 0;
                  return (
                    <div key={stage.id} className="flex items-center gap-3 text-xs">
                      <span className="w-32 font-semibold text-[#E9EDEF] truncate">
                        {stage.emoji} {stage.name}
                      </span>
                      <div className="flex-1 h-2 rounded-full bg-[#182229] overflow-hidden">
                        <div
                          className="h-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: stage.auraColor }}
                        />
                      </div>
                      <span className="w-16 text-right font-mono text-[#8696A0] tabular-nums">
                        {cnt} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Filterable Transaction Ledger */}
            <div className="p-4 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#E9EDEF]">
                  Transaction Ledger ({filteredXpTransactions.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    { id: 'all', label: 'All' },
                    { id: 'approved', label: 'Approved' },
                    { id: 'flagged_spam', label: 'Spam Flags' },
                    { id: 'admin', label: 'Admin Actions' },
                  ] as const).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setXpTxFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                        xpTxFilter === tab.id
                          ? 'bg-[#25D366]/20 border-[#25D366] text-[#25D366]'
                          : 'bg-[#111B21] border-[#22303A] text-[#8696A0]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredXpTransactions.length === 0 ? (
                <p className="text-xs text-[#8696A0] py-4 text-center">
                  No XP transactions match this filter yet.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                  {filteredXpTransactions.map((tx) => {
                    const isSpam = tx.status === 'flagged_spam';
                    const isAdmin =
                      tx.source === 'admin_add' ||
                      tx.source === 'admin_deduct' ||
                      tx.source === 'admin_reset';
                    return (
                      <div
                        key={tx.id}
                        className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                          isSpam
                            ? 'bg-rose-500/10 border-rose-500/30'
                            : isAdmin
                              ? 'bg-sky-500/10 border-sky-400/30'
                              : 'bg-[#111B21] border-[#22303A]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-[#E9EDEF] flex items-center gap-1.5 truncate">
                            {isSpam ? (
                              <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            ) : isAdmin ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                            ) : null}
                            <span className="truncate">
                              {tx.displayName || tx.petName || tx.uid.slice(0, 8)} · {tx.source}
                            </span>
                          </p>
                          <p className="text-[10px] text-[#8696A0] truncate">
                            {tx.reason || tx.status} · {new Date(tx.createdAtMs).toLocaleString()}
                          </p>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <p
                            className={
                              tx.xpDelta > 0
                                ? 'text-[#25D366] font-bold'
                                : tx.xpDelta < 0
                                  ? 'text-rose-300 font-bold'
                                  : 'text-[#8696A0]'
                            }
                          >
                            {tx.xpDelta > 0 ? `+${tx.xpDelta}` : tx.xpDelta} XP
                          </p>
                          <p className="text-[10px] text-[#8696A0]">Lv.{tx.newLevel}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* NEXUS PET CONTROL CENTER (Sections A–N) */}
      <PetUniverseAdminModules
        config={config}
        onSaveConfig={async (next, msg) => {
          await handlePublish(msg, next);
        }}
        onJumpBox={(box) => setActiveBox(box)}
      />
    </div>
  );
};
