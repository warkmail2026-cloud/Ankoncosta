import React, { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Plus,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AdminUser,
  CustomFeatureRecord,
  CustomPageRecord,
  DynamicDestinationType,
  DynamicIconName,
  FeatureCategoryKey,
  FeatureControlEntry,
  FeatureControlState,
  FeatureFlagsConfig,
  FeaturePermissionTier,
  FeatureVisibilityMode,
} from '../types';
import {
  deleteCustomFeature,
  FEATURE_CATALOG_META,
  FeatureMetaDescriptor,
  saveCustomFeature,
} from '../services/featureService';
import { DYNAMIC_ICON_OPTIONS } from '../services/dynamicUiService';
import { DynamicIcon } from '../components/DynamicIcon';
import { sendSmartAdminNotification } from '../services/smartNotificationService';

interface FeatureManagementPanelProps {
  flags: FeatureFlagsConfig;
  customFeatures?: CustomFeatureRecord[];
  customPages?: CustomPageRecord[];
  users?: AdminUser[];
  adminUid?: string;
  canManageFeatures: boolean;
  onSaveFlags: (next: FeatureFlagsConfig) => Promise<void>;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void> | void;
}

export const FeatureManagementPanel: React.FC<FeatureManagementPanelProps> = ({
  flags,
  customFeatures = [],
  customPages = [],
  users = [],
  adminUid = '',
  canManageFeatures,
  onSaveFlags,
  onAuditLog,
}) => {
  const [draft, setDraft] = useState<FeatureFlagsConfig>(flags);
  const [categoryFilter, setCategoryFilter] = useState<FeatureCategoryKey | 'all' | 'custom'>('all');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState('');
  const [errorToast, setErrorToast] = useState('');

  // Create / Edit Custom Feature Modal
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [editingCustom, setEditingCustom] = useState<CustomFeatureRecord | null>(null);
  const [cfLabel, setCfLabel] = useState('');
  const [cfKey, setCfKey] = useState('');
  const [cfCategory, setCfCategory] = useState<FeatureCategoryKey | 'custom'>('custom');
  const [cfDesc, setCfDesc] = useState('');
  const [cfIcon, setCfIcon] = useState<DynamicIconName>('Sparkles');
  const [cfState, setCfState] = useState<FeatureControlState>('enabled');
  const [cfPerm, setCfPerm] = useState<FeaturePermissionTier>('all');
  const [cfVis, setCfVis] = useState<FeatureVisibilityMode>('visible');
  const [cfDestType, setCfDestType] = useState<DynamicDestinationType>('none');
  const [cfDestVal, setCfDestVal] = useState('');
  const [cfAllowedUids, setCfAllowedUids] = useState<string[]>([]);
  const [cfHiddenUids, setCfHiddenUids] = useState<string[]>([]);
  const [cfSaving, setCfSaving] = useState(false);

  // User Visibility & Access Modal (for both Built-in & Custom features)
  const [userScopeTarget, setUserScopeTarget] = useState<{
    mode: 'builtin' | 'custom';
    title: string;
    meta?: FeatureMetaDescriptor;
    custom?: CustomFeatureRecord;
    allowedUids: string[];
    hiddenForUids: string[];
    userSearch: string;
  } | null>(null);

  React.useEffect(() => {
    setDraft(flags);
  }, [flags]);

  const categoryTabs: Array<{ id: FeatureCategoryKey | 'all' | 'custom'; label: string }> = [
    { id: 'all', label: `Built-in (${FEATURE_CATALOG_META.length})` },
    { id: 'custom', label: `Custom (${customFeatures.length})` },
    { id: 'chat', label: 'Chat (14)' },
    { id: 'calls', label: 'Calls (3)' },
    { id: 'status', label: 'Status (6)' },
    { id: 'social', label: 'Social (9)' },
    { id: 'offline', label: 'Offline (3)' },
    { id: 'nextgen', label: 'Next-Gen (10)' },
    { id: 'friendship', label: 'Friendship & AI (20)' },
  ];

  const filteredItems = useMemo(() => {
    if (categoryFilter === 'custom') return [];
    const q = search.trim().toLowerCase();
    return FEATURE_CATALOG_META.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, search]);

  const filteredCustom = useMemo(() => {
    if (categoryFilter !== 'all' && categoryFilter !== 'custom') {
      const q = search.trim().toLowerCase();
      return customFeatures.filter(
        (cf) =>
          cf.category === categoryFilter &&
          (!q ||
            cf.label.toLowerCase().includes(q) ||
            cf.description.toLowerCase().includes(q) ||
            cf.key.toLowerCase().includes(q))
      );
    }
    const q = search.trim().toLowerCase();
    return customFeatures.filter(
      (cf) =>
        !q ||
        cf.label.toLowerCase().includes(q) ||
        cf.description.toLowerCase().includes(q) ||
        cf.key.toLowerCase().includes(q)
    );
  }, [customFeatures, categoryFilter, search]);

  const stats = useMemo(() => {
    let enabled = 0;
    let suspended = 0;
    let disabled = 0;
    FEATURE_CATALOG_META.forEach((meta) => {
      const cat = draft[meta.category] as Record<string, FeatureControlEntry>;
      const entry = cat[meta.key];
      if (!entry || entry.state === 'enabled') enabled++;
      else if (entry.state === 'suspended') suspended++;
      else disabled++;
    });
    customFeatures.forEach((cf) => {
      if (cf.state === 'enabled') enabled++;
      else if (cf.state === 'suspended') suspended++;
      else disabled++;
    });
    return { enabled, suspended, disabled };
  }, [draft, customFeatures]);

  const notifySaved = (msg: string) => {
    setErrorToast('');
    setSavedToast(msg);
    window.setTimeout(() => setSavedToast(''), 3500);
  };

  const updateEntry = (meta: FeatureMetaDescriptor, patch: Partial<FeatureControlEntry>) => {
    setDraft((prev) => {
      const cat = prev[meta.category] as Record<string, FeatureControlEntry>;
      return {
        ...prev,
        [meta.category]: {
          ...cat,
          [meta.key]: {
            ...cat[meta.key],
            ...patch,
          },
        },
      };
    });
  };

  const handlePersist = async () => {
    if (!canManageFeatures || saving) return;
    setSaving(true);
    try {
      await onSaveFlags(draft);
      notifySaved('All feature controls & per-user visibility rules enforced.');
    } catch (err) {
      setErrorToast(err instanceof Error ? err.message : 'Unable to save feature flags.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkEnableAll = () => {
    setDraft((prev) => {
      const next = structuredClone(prev);
      FEATURE_CATALOG_META.forEach((meta) => {
        const cat = next[meta.category] as Record<string, FeatureControlEntry>;
        if (cat[meta.key]) {
          cat[meta.key].state = 'enabled';
          cat[meta.key].visibility = 'visible';
        }
      });
      return next;
    });
  };

  const openCreateCustomModal = (existing?: CustomFeatureRecord) => {
    setEditingCustom(existing || null);
    setCfLabel(existing?.label || '');
    setCfKey(existing?.key || '');
    setCfCategory(existing?.category || 'custom');
    setCfDesc(existing?.description || '');
    setCfIcon(existing?.iconName || 'Sparkles');
    setCfState(existing?.state || 'enabled');
    setCfPerm(existing?.permission || 'all');
    setCfVis(existing?.visibility || 'visible');
    setCfDestType(existing?.destinationType || 'none');
    setCfDestVal(existing?.destinationValue || '');
    setCfAllowedUids(existing?.allowedUids || []);
    setCfHiddenUids(existing?.hiddenForUids || []);
    setCustomModalOpen(true);
  };

  const handleSaveCustomFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFeatures || !cfLabel.trim() || cfSaving) return;
    setCfSaving(true);
    setErrorToast('');
    try {
      const id = await saveCustomFeature({
        id: editingCustom?.id,
        createdAtMs: editingCustom?.createdAtMs,
        createdByUid: editingCustom?.createdByUid || adminUid || 'admin',
        label: cfLabel.trim(),
        key:
          cfKey.trim().replace(/[^a-zA-Z0-9_]+/g, '_') ||
          cfLabel.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_'),
        category: cfCategory,
        description: cfDesc.trim(),
        iconName: cfIcon,
        state: cfState,
        permission: cfPerm,
        visibility: cfVis,
        allowedUids: cfAllowedUids,
        hiddenForUids: cfHiddenUids,
        destinationType: cfDestType,
        destinationValue: cfDestVal,
      });
      await onAuditLog?.(
        editingCustom ? 'update_custom_feature' : 'create_custom_feature',
        `custom_features/${id}`,
        `${cfLabel.trim()} (${cfState}, ${cfPerm})`
      );
      if (!editingCustom && cfState === 'enabled' && cfVis === 'visible' && adminUid) {
        void sendSmartAdminNotification({
          title: `New Feature: ${cfLabel.trim().slice(0, 80)}`,
          message:
            cfDesc.trim().slice(0, 400) ||
            `${cfLabel.trim()} is now available inside your NEXUS CHAT PRO app.`,
          priority: 'normal',
          targetMode: cfPerm === 'selected_users' && cfAllowedUids.length > 0 ? 'selected' : 'all',
          targetUids: cfPerm === 'selected_users' ? cfAllowedUids : [],
          adminUid,
          dispatchPush: true,
          category: 'admin',
          destination: { kind: 'notifications_center' },
        }).catch(() => {});
      }
      setCustomModalOpen(false);
      notifySaved(editingCustom ? 'Custom feature updated.' : 'New custom feature added and live!');
    } catch (err) {
      setErrorToast(err instanceof Error ? err.message : 'Failed to save custom feature.');
    } finally {
      setCfSaving(false);
    }
  };

  const handleDeleteCustom = async (cf: CustomFeatureRecord) => {
    if (!canManageFeatures) return;
    try {
      await deleteCustomFeature(cf.id);
      await onAuditLog?.('delete_custom_feature', `custom_features/${cf.id}`, `Deleted "${cf.label}"`);
      notifySaved(`Removed custom feature "${cf.label}".`);
    } catch (err) {
      setErrorToast(err instanceof Error ? err.message : 'Failed to delete custom feature.');
    }
  };

  const applyUserScopeSave = async () => {
    if (!userScopeTarget) return;
    if (userScopeTarget.mode === 'builtin' && userScopeTarget.meta) {
      updateEntry(userScopeTarget.meta, {
        allowedUids: userScopeTarget.allowedUids,
        hiddenForUids: userScopeTarget.hiddenForUids,
      });
      setUserScopeTarget(null);
      notifySaved('User visibility rules staged. Click "Save & Enforce Changes" to publish.');
    } else if (userScopeTarget.mode === 'custom' && userScopeTarget.custom) {
      const cf = userScopeTarget.custom;
      try {
        await saveCustomFeature({
          ...cf,
          allowedUids: userScopeTarget.allowedUids,
          hiddenForUids: userScopeTarget.hiddenForUids,
        });
        setUserScopeTarget(null);
        notifySaved(`Updated selected/hidden user access for "${cf.label}".`);
      } catch (err) {
        setErrorToast(
          err instanceof Error ? err.message : 'Failed to update custom feature user scope.'
        );
      }
    }
  };

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#25D366]" />
            <h2 className="text-base font-display font-bold">
              Dynamic Feature Management ({FEATURE_CATALOG_META.length} Core + {customFeatures.length} Custom)
            </h2>
          </div>
          <p className="text-xs text-[#8696A0] mt-1">
            Enable, disable, hide, add custom features, and control user-level visibility & access permissions in real time.
          </p>
          <div className="flex items-center gap-4 mt-2.5 text-xs tabular-nums">
            <span className="text-[#25D366] font-semibold">{stats.enabled} Enabled</span>
            <span className="text-amber-400 font-semibold">{stats.suspended} Suspended</span>
            <span className="text-rose-400 font-semibold">{stats.disabled} Disabled</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!canManageFeatures}
            onClick={() => openCreateCustomModal()}
            className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#25D366] flex items-center gap-1.5 disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Feature</span>
          </button>
          <button
            type="button"
            disabled={!canManageFeatures}
            onClick={handleBulkEnableAll}
            className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] disabled:opacity-40"
          >
            Enable All
          </button>
          <button
            type="button"
            disabled={!canManageFeatures || saving}
            onClick={() => void handlePersist()}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
          >
            <Sparkles className="w-4 h-4" />
            <span>{saving ? 'Enforcing...' : 'Save & Enforce Changes'}</span>
          </button>
        </div>
      </div>

      {savedToast && (
        <div className="rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 px-4 py-2.5 text-xs text-[#25D366] font-medium flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedToast}</span>
        </div>
      )}

      {errorToast && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300 font-medium">
          {errorToast}
        </div>
      )}

      {!canManageFeatures && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-2.5 text-xs text-amber-300 flex items-center gap-2">
          <Shield className="w-4 h-4 shrink-0" />
          <span>Read-only preview: your role does not have feature modification permissions.</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {categoryTabs.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap ${
                categoryFilter === cat.id
                  ? 'bg-[#25D366] text-[#0B141A] font-semibold'
                  : 'bg-[#111B21] border border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter features..."
            className="h-9 pl-9 pr-3 rounded-xl bg-[#111B21] border border-[#222E35] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
          />
        </div>
      </div>

      {/* Custom Dynamic Features Section */}
      {filteredCustom.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
              Custom Dynamic Features ({filteredCustom.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {filteredCustom.map((cf) => (
              <div
                key={cf.id}
                className="rounded-2xl bg-[#111B21] border border-[#25D366]/25 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                      <DynamicIcon name={cf.iconName} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#25D366]/15 text-[#25D366]">
                          custom · {cf.category}
                        </span>
                        <p className="text-sm font-semibold text-[#E9EDEF] truncate">{cf.label}</p>
                      </div>
                      <p className="text-xs text-[#8696A0] mt-1">{cf.description || 'Dynamic feature'}</p>
                      <p className="text-[11px] font-mono text-[#8696A0]/80 mt-0.5">
                        Key: {cf.key}
                        {cf.destinationType !== 'none' && ` → ${cf.destinationType}: ${cf.destinationValue}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!canManageFeatures}
                      onClick={() => openCreateCustomModal(cf)}
                      className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={!canManageFeatures}
                      onClick={() => void handleDeleteCustom(cf)}
                      aria-label="Delete custom feature"
                      className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#222E35]/80 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md font-semibold uppercase ${
                        cf.state === 'enabled'
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : cf.state === 'suspended'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {cf.state}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#202C33] text-[#E9EDEF]">
                      Access: {cf.permission.replace('_', ' ')}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#202C33] text-[#8696A0] flex items-center gap-1">
                      {cf.visibility === 'hidden' ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      {cf.visibility}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={!canManageFeatures}
                    onClick={() =>
                      setUserScopeTarget({
                        mode: 'custom',
                        title: cf.label,
                        custom: cf,
                        allowedUids: cf.allowedUids || [],
                        hiddenForUids: cf.hiddenForUids || [],
                        userSearch: '',
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#25D366] font-semibold flex items-center gap-1"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      Users ({cf.allowedUids.length} allow · {cf.hiddenForUids.length} hide)
                    </span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {categoryFilter === 'custom' && filteredCustom.length === 0 && (
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center space-y-3">
          <Sparkles className="w-8 h-8 text-[#25D366] mx-auto" />
          <p className="text-sm font-semibold text-[#E9EDEF]">No custom features yet</p>
          <p className="text-xs text-[#8696A0] max-w-md mx-auto">
            Create new custom features that appear as dynamic user shortcuts, restrict them to specific users, or toggle them globally without touching code.
          </p>
          {canManageFeatures && (
            <button
              type="button"
              onClick={() => openCreateCustomModal()}
              className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
            >
              + Create First Custom Feature
            </button>
          )}
        </div>
      )}

      {/* Built-in Feature Matrix Grid */}
      {filteredItems.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filteredItems.map((meta) => {
            const catObj = draft[meta.category] as Record<string, FeatureControlEntry>;
            const entry = catObj[meta.key];
            if (!entry) return null;
            const allowedCount = entry.allowedUids?.length || 0;
            const hiddenCount = entry.hiddenForUids?.length || 0;

            return (
              <div
                key={`${meta.category}.${meta.key}`}
                className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#202C33] text-[#8696A0]">
                        {meta.category}
                      </span>
                      <p className="text-sm font-semibold text-[#E9EDEF] truncate">{meta.label}</p>
                    </div>
                    <p className="text-xs text-[#8696A0] mt-1">{meta.description}</p>
                  </div>

                  <span
                    className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded-lg shrink-0 ${
                      entry.state === 'enabled'
                        ? 'bg-[#25D366]/15 text-[#25D366]'
                        : entry.state === 'suspended'
                          ? 'bg-amber-500/15 text-amber-400'
                          : 'bg-rose-500/15 text-rose-400'
                    }`}
                  >
                    {entry.state}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[11px] text-[#8696A0]">
                    State
                    <select
                      disabled={!canManageFeatures}
                      value={entry.state}
                      onChange={(e) =>
                        updateEntry(meta, { state: e.target.value as FeatureControlState })
                      }
                      className="mt-1 w-full h-8 px-2 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    >
                      <option value="enabled">Enabled</option>
                      <option value="suspended">Suspended</option>
                      <option value="disabled">Disabled</option>
                    </select>
                  </label>

                  <label className="text-[11px] text-[#8696A0]">
                    Permission
                    <select
                      disabled={!canManageFeatures}
                      value={entry.permission}
                      onChange={(e) =>
                        updateEntry(meta, { permission: e.target.value as FeaturePermissionTier })
                      }
                      className="mt-1 w-full h-8 px-2 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    >
                      <option value="all">All users</option>
                      <option value="verified_only">Verified only</option>
                      <option value="selected_users">Selected users</option>
                      <option value="admins_only">Admins only</option>
                    </select>
                  </label>

                  <label className="text-[11px] text-[#8696A0]">
                    Visibility
                    <select
                      disabled={!canManageFeatures}
                      value={entry.visibility}
                      onChange={(e) =>
                        updateEntry(meta, { visibility: e.target.value as FeatureVisibilityMode })
                      }
                      className="mt-1 w-full h-8 px-2 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    >
                      <option value="visible">Visible</option>
                      <option value="hidden">Hidden</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#222E35]/70">
                  {(meta.supportsLimit || meta.supportsMaxSize) ? (
                    <div className="flex items-center gap-3">
                      {meta.supportsLimit && (
                        <label className="text-[11px] text-[#8696A0] flex items-center gap-1.5">
                          <span>Limit</span>
                          <input
                            type="number"
                            min={1}
                            disabled={!canManageFeatures}
                            value={entry.dailyLimit ?? 100}
                            onChange={(e) =>
                              updateEntry(meta, { dailyLimit: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="w-16 h-7 px-1.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] text-right"
                          />
                        </label>
                      )}
                      {meta.supportsMaxSize && (
                        <label className="text-[11px] text-[#8696A0] flex items-center gap-1.5">
                          <span>Max MB</span>
                          <input
                            type="number"
                            min={1}
                            disabled={!canManageFeatures}
                            value={entry.maxSizeMb ?? 16}
                            onChange={(e) =>
                              updateEntry(meta, { maxSizeMb: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="w-16 h-7 px-1.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] text-right"
                          />
                        </label>
                      )}
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#8696A0]">
                      {allowedCount > 0 || hiddenCount > 0
                        ? `${allowedCount} selected · ${hiddenCount} hidden`
                        : 'Global user targeting'}
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={!canManageFeatures}
                    onClick={() =>
                      setUserScopeTarget({
                        mode: 'builtin',
                        title: meta.label,
                        meta,
                        allowedUids: entry.allowedUids || [],
                        hiddenForUids: entry.hiddenForUids || [],
                        userSearch: '',
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#53BDEB] flex items-center gap-1 disabled:opacity-40"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      User Access ({allowedCount}/{hiddenCount})
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Custom Feature Modal */}
      {customModalOpen && (
        <div
          onClick={() => setCustomModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleSaveCustomFeature(e)}
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 sm:p-6 space-y-4 custom-scrollbar"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">
                {editingCustom ? 'Edit Custom Feature' : 'Create Dynamic Feature'}
              </h3>
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Feature Name *</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={cfLabel}
                  onChange={(e) => setCfLabel(e.target.value)}
                  placeholder="e.g. Creator Hub"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Feature Key (alphanumeric_)</label>
                <input
                  type="text"
                  maxLength={64}
                  value={cfKey}
                  onChange={(e) => setCfKey(e.target.value)}
                  placeholder="creator_hub"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#8696A0] mb-1">Description</label>
              <input
                type="text"
                maxLength={300}
                value={cfDesc}
                onChange={(e) => setCfDesc(e.target.value)}
                placeholder="What this dynamic feature provides to users..."
                className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="text-[11px] text-[#8696A0]">
                Category
                <select
                  value={cfCategory}
                  onChange={(e) => setCfCategory(e.target.value as FeatureCategoryKey | 'custom')}
                  className="mt-1 w-full h-9 px-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="custom">Custom</option>
                  <option value="chat">Chat</option>
                  <option value="social">Social</option>
                  <option value="status">Status</option>
                  <option value="calls">Calls</option>
                  <option value="nextgen">Next-Gen</option>
                  <option value="friendship">Friendship &amp; AI</option>
                </select>
              </label>

              <label className="text-[11px] text-[#8696A0]">
                Icon
                <select
                  value={cfIcon}
                  onChange={(e) => setCfIcon(e.target.value as DynamicIconName)}
                  className="mt-1 w-full h-9 px-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  {DYNAMIC_ICON_OPTIONS.map((opt) => (
                    <option key={opt.name} value={opt.name}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[11px] text-[#8696A0]">
                State
                <select
                  value={cfState}
                  onChange={(e) => setCfState(e.target.value as FeatureControlState)}
                  className="mt-1 w-full h-9 px-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="enabled">Enabled</option>
                  <option value="suspended">Suspended</option>
                  <option value="disabled">Disabled</option>
                </select>
              </label>

              <label className="text-[11px] text-[#8696A0]">
                Visibility
                <select
                  value={cfVis}
                  onChange={(e) => setCfVis(e.target.value as FeatureVisibilityMode)}
                  className="mt-1 w-full h-9 px-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="visible">Visible</option>
                  <option value="hidden">Hidden</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[#8696A0]">
                Access Permission
                <select
                  value={cfPerm}
                  onChange={(e) => setCfPerm(e.target.value as FeaturePermissionTier)}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="all">All Users</option>
                  <option value="verified_only">Verified Accounts Only</option>
                  <option value="selected_users">Selected Users Only</option>
                  <option value="admins_only">Admins Only</option>
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Launch Destination
                <select
                  value={cfDestType}
                  onChange={(e) => {
                    const next = e.target.value as DynamicDestinationType;
                    setCfDestType(next);
                    if (next === 'tab') setCfDestVal('discover');
                    else if (next === 'custom_page' && customPages[0]) setCfDestVal(customPages[0].id);
                    else setCfDestVal('');
                  }}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="none">Feature Flag Only (No Shortcut)</option>
                  <option value="custom_page">Open Custom Page</option>
                  <option value="tab">Switch App Tab</option>
                  <option value="notifications">Open Notification Inbox</option>
                  <option value="feedback">Open Feedback Form</option>
                  <option value="settings">Open Settings</option>
                  <option value="profile">Open Profile</option>
                  <option value="external_url">Open HTTPS Link</option>
                </select>
              </label>
            </div>

            {cfDestType === 'tab' && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Target Tab</label>
                <select
                  value={cfDestVal || 'chats'}
                  onChange={(e) => setCfDestVal(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="chats">Chats</option>
                  <option value="updates">Updates / Stories</option>
                  <option value="discover">Discover</option>
                  <option value="tiktok">Videos</option>
                  <option value="communities">Communities</option>
                  <option value="calls">Calls</option>
                </select>
              </div>
            )}

            {cfDestType === 'custom_page' && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Select Custom Page</label>
                <select
                  value={cfDestVal}
                  onChange={(e) => setCfDestVal(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="">-- Choose custom page --</option>
                  {customPages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {cfDestType === 'external_url' && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">External URL (https://)</label>
                <input
                  type="url"
                  value={cfDestVal}
                  onChange={(e) => setCfDestVal(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cfSaving || !cfLabel.trim()}
                className="px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold disabled:opacity-40"
              >
                {cfSaving ? 'Saving...' : editingCustom ? 'Save Feature' : 'Create Feature'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Selected Users / Visibility Modal */}
      {userScopeTarget && (
        <div
          onClick={() => setUserScopeTarget(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-display font-bold">
                  User Visibility & Access: {userScopeTarget.title}
                </h3>
                <p className="text-xs text-[#8696A0]">
                  Include users for Selected Users access, or hide this feature specifically from certain accounts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUserScopeTarget(null)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userScopeTarget.userSearch}
                onChange={(e) =>
                  setUserScopeTarget((prev) => (prev ? { ...prev, userSearch: e.target.value } : null))
                }
                placeholder="Search users by name or @handle..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar max-h-72">
              {users
                .filter((u) => {
                  const q = userScopeTarget.userSearch.trim().toLowerCase();
                  if (!q) return true;
                  return u.name.toLowerCase().includes(q) || u.handle.toLowerCase().includes(q);
                })
                .map((u) => {
                  const isAllowed = userScopeTarget.allowedUids.includes(u.id);
                  const isHidden = userScopeTarget.hiddenForUids.includes(u.id);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#E9EDEF] truncate">{u.name}</p>
                        <p className="text-[11px] text-[#8696A0] truncate">{u.handle}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setUserScopeTarget((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    allowedUids: isAllowed
                                      ? prev.allowedUids.filter((id) => id !== u.id)
                                      : [...prev.allowedUids, u.id],
                                  }
                                : null
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                            isAllowed
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
                          }`}
                        >
                          {isAllowed ? 'Selected ✓' : 'Allow'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setUserScopeTarget((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    hiddenForUids: isHidden
                                      ? prev.hiddenForUids.filter((id) => id !== u.id)
                                      : [...prev.hiddenForUids, u.id],
                                  }
                                : null
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                            isHidden
                              ? 'bg-rose-500 text-white'
                              : 'bg-[#202C33] text-[#8696A0] hover:text-rose-400'
                          }`}
                        >
                          {isHidden ? 'Hidden ✓' : 'Hide'}
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#222E35]">
              <button
                type="button"
                onClick={() => setUserScopeTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void applyUserScopeSave()}
                className="px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold"
              >
                Apply Access Rules
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
