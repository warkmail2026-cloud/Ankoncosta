import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  FileText,
  Layout,
  MousePointerClick,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  BuiltinHomeSectionId,
  CustomPageRecord,
  DEFAULT_DYNAMIC_UI_CONFIG,
  DynamicIconName,
  DynamicUiConfig,
  DynamicUiItem,
  DynamicUiItemKind,
  DynamicUiPlacement,
  FeaturePermissionTier,
} from '../types';
import {
  deleteCustomPage,
  deleteDynamicUiItem,
  DYNAMIC_ICON_OPTIONS,
  saveCustomPage,
  saveDynamicUiConfig,
  saveDynamicUiItem,
} from '../services/dynamicUiService';
import { DynamicIcon } from '../components/DynamicIcon';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface DynamicUiManagementPanelProps {
  config: DynamicUiConfig;
  items: DynamicUiItem[];
  customPages: CustomPageRecord[];
  adminUid: string;
  canManage: boolean;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void> | void;
}

const SECTION_LABELS: Record<BuiltinHomeSectionId, { title: string; desc: string }> = {
  search_bar: { title: 'Search Bar', desc: 'Top search input in Chats view' },
  filter_chips: { title: 'Filter Chips', desc: 'All / Unread / Favorites / Groups pills' },
  archived_row: { title: 'Archived Chats Row', desc: 'Shortcut row when chats are archived' },
  announcement_banner: { title: 'Announcement & Maintenance Banner', desc: 'Admin notice card at top of Chats' },
  home_actions: { title: 'Dynamic Buttons Strip', desc: 'Admin-added horizontal action buttons' },
  home_top_sections: { title: 'Dynamic Homepage Sections', desc: 'Admin-added promo / highlight cards' },
  meta_ai_row: { title: 'NEXUS AI PRO Pinned Row', desc: 'Quick NEXUS AI PRO assistant conversation row' },
};

export const DynamicUiManagementPanel: React.FC<DynamicUiManagementPanelProps> = ({
  config,
  items,
  customPages,
  adminUid,
  canManage,
  onAuditLog,
}) => {
  const [subTab, setSubTab] = useState<'sections' | 'items' | 'pages'>('sections');
  const [cfgDraft, setCfgDraft] = useState<DynamicUiConfig>(config || DEFAULT_DYNAMIC_UI_CONFIG);
  const [savingCfg, setSavingCfg] = useState(false);
  const [toast, setToast] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'item' | 'page';
    id: string;
    label: string;
  } | null>(null);
  const [deletingTarget, setDeletingTarget] = useState(false);

  // Dynamic Button / Menu / Home Section form
  const [editItemId, setEditItemId] = useState<string | null>(null);
  const [itemKind, setItemKind] = useState<DynamicUiItemKind>('button');
  const [itemPlacement, setItemPlacement] = useState<DynamicUiPlacement>('home_actions');
  const [itemLabel, setItemLabel] = useState('');
  const [itemSubtitle, setItemSubtitle] = useState('');
  const [itemIcon, setItemIcon] = useState<DynamicIconName>('Sparkles');
  const [itemBadge, setItemBadge] = useState('');
  const [itemActionType, setItemActionType] = useState<DynamicUiItem['actionType']>('tab');
  const [itemActionTarget, setItemActionTarget] = useState('discover');
  const [itemPerm, setItemPerm] = useState<FeaturePermissionTier>('all');
  const [itemOrder, setItemOrder] = useState(0);
  const [savingItem, setSavingItem] = useState(false);

  // Custom Page Builder form
  const [editPageId, setEditPageId] = useState<string | null>(null);
  const [pageTitle, setPageTitle] = useState('');
  const [pageSlug, setPageSlug] = useState('');
  const [pageSubtitle, setPageSubtitle] = useState('');
  const [pageBody, setPageBody] = useState('');
  const [pageIcon, setPageIcon] = useState<DynamicIconName>('BookOpen');
  const [pageCtaLabel, setPageCtaLabel] = useState('');
  const [pageCtaType, setPageCtaType] = useState<NonNullable<CustomPageRecord['ctaActionType']>>('tab');
  const [pageCtaTarget, setPageCtaTarget] = useState('chats');
  const [pagePublished, setPagePublished] = useState(true);
  const [pagePerm, setPagePerm] = useState<FeaturePermissionTier>('all');
  const [savingPage, setSavingPage] = useState(false);

  useEffect(() => {
    setCfgDraft(config || DEFAULT_DYNAMIC_UI_CONFIG);
  }, [config]);

  const showToast = (msg: string) => {
    setErrMsg('');
    setToast(msg);
    window.setTimeout(() => setToast(''), 3000);
  };

  const moveSection = (index: number, dir: -1 | 1) => {
    const nextOrder = [...cfgDraft.sectionOrder];
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= nextOrder.length) return;
    [nextOrder[index], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[index]];
    setCfgDraft({ ...cfgDraft, sectionOrder: nextOrder });
  };

  const toggleSectionFlag = (id: BuiltinHomeSectionId) => {
    const map: Record<BuiltinHomeSectionId, keyof DynamicUiConfig> = {
      search_bar: 'showSearchBar',
      filter_chips: 'showFilterChips',
      archived_row: 'showArchivedRow',
      announcement_banner: 'showAnnouncementBanner',
      home_actions: 'showCustomActions',
      home_top_sections: 'showCustomActions',
      meta_ai_row: 'showMetaAiRow',
    };
    const key = map[id];
    setCfgDraft((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isSectionVisible = (id: BuiltinHomeSectionId): boolean => {
    switch (id) {
      case 'search_bar':
        return cfgDraft.showSearchBar !== false;
      case 'filter_chips':
        return cfgDraft.showFilterChips !== false;
      case 'archived_row':
        return cfgDraft.showArchivedRow !== false;
      case 'announcement_banner':
        return cfgDraft.showAnnouncementBanner !== false;
      case 'home_actions':
      case 'home_top_sections':
        return cfgDraft.showCustomActions !== false;
      case 'meta_ai_row':
        return cfgDraft.showMetaAiRow !== false;
      default:
        return true;
    }
  };

  const handleSaveLayout = async () => {
    if (!canManage || savingCfg) return;
    setSavingCfg(true);
    try {
      await saveDynamicUiConfig(cfgDraft);
      await onAuditLog?.('update_dynamic_ui_layout', 'app_config/dynamic_ui', 'Updated homepage sections visibility & order');
      showToast('Homepage layout & section order synced cleanly!');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save layout config.');
    } finally {
      setSavingCfg(false);
    }
  };

  const resetItemForm = () => {
    setEditItemId(null);
    setItemKind('button');
    setItemPlacement('home_actions');
    setItemLabel('');
    setItemSubtitle('');
    setItemIcon('Sparkles');
    setItemBadge('');
    setItemActionType('tab');
    setItemActionTarget('discover');
    setItemPerm('all');
    setItemOrder(items.length);
  };

  const handleSaveUiItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !itemLabel.trim() || savingItem) return;
    setSavingItem(true);
    setErrMsg('');
    try {
      const id = await saveDynamicUiItem({
        id: editItemId || undefined,
        kind: itemKind,
        placement: itemPlacement,
        label: itemLabel.trim(),
        subtitle: itemSubtitle.trim(),
        iconName: itemIcon,
        badgeText: itemBadge.trim(),
        actionType: itemActionType,
        actionTarget: itemActionTarget,
        visible: true,
        order: itemOrder,
        permission: itemPerm,
        allowedUids: [],
      });
      await onAuditLog?.(
        editItemId ? 'update_dynamic_ui_item' : 'create_dynamic_ui_item',
        `dynamic_ui_items/${id}`,
        `${itemLabel.trim()} (${itemPlacement} -> ${itemActionType})`
      );
      resetItemForm();
      showToast('Dynamic UI element saved & live!');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save UI element.');
    } finally {
      setSavingItem(false);
    }
  };

  const resetPageForm = () => {
    setEditPageId(null);
    setPageTitle('');
    setPageSlug('');
    setPageSubtitle('');
    setPageBody('');
    setPageIcon('BookOpen');
    setPageCtaLabel('');
    setPageCtaType('tab');
    setPageCtaTarget('chats');
    setPagePublished(true);
    setPagePerm('all');
  };

  const handleSaveCustomPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !pageTitle.trim() || !pageBody.trim() || savingPage) return;
    setSavingPage(true);
    setErrMsg('');
    try {
      const id = await saveCustomPage({
        id: editPageId || undefined,
        slug: pageSlug.trim() || undefined,
        title: pageTitle.trim(),
        subtitle: pageSubtitle.trim(),
        body: pageBody.trim(),
        iconName: pageIcon,
        ctaLabel: pageCtaLabel.trim() || undefined,
        ctaActionType: pageCtaLabel.trim() ? pageCtaType : undefined,
        ctaTarget: pageCtaLabel.trim() ? pageCtaTarget : undefined,
        published: pagePublished,
        permission: pagePerm,
        allowedUids: [],
        createdByUid: adminUid || 'admin',
      });
      await onAuditLog?.(
        editPageId ? 'update_custom_page' : 'create_custom_page',
        `custom_pages/${id}`,
        `Saved custom page "${pageTitle.trim()}"`
      );
      resetPageForm();
      showToast('Custom page published! Link it from any Dynamic Button or Menu item.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save custom page.');
    } finally {
      setSavingPage(false);
    }
  };

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Header & Sub-Tabs */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Layout className="w-5 h-5 text-[#25D366]" />
            <h2 className="text-base font-display font-bold">Dynamic UI & Custom Pages Builder</h2>
          </div>
          <p className="text-xs text-[#8696A0] mt-1">
            Control homepage sections, add custom buttons and overflow menu items, edit icons/destinations, and publish new in-app pages.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#0B141A] p-1 rounded-xl border border-[#222E35] shrink-0">
          {[
            { id: 'sections' as const, label: 'Homepage Sections', icon: Layout },
            { id: 'items' as const, label: `Buttons & Menus (${items.length})`, icon: MousePointerClick },
            { id: 'pages' as const, label: `Custom Pages (${customPages.length})`, icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  subTab === tab.id ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {toast && (
        <div className="rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 px-4 py-2.5 text-xs text-[#25D366] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {errMsg && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
          {errMsg}
        </div>
      )}

      {/* SUBTAB 1: HOMEPAGE SECTIONS */}
      {subTab === 'sections' && (
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4 max-w-3xl">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Homepage Sections & Order</h3>
              <p className="text-xs text-[#8696A0]">
                Reorder or show/hide blocks in the user home (Chats) view while keeping your app theme untouched.
              </p>
            </div>
            <button
              type="button"
              disabled={!canManage || savingCfg}
              onClick={() => void handleSaveLayout()}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold disabled:opacity-40"
            >
              {savingCfg ? 'Saving...' : 'Save Layout'}
            </button>
          </div>

          <div className="space-y-2">
            {cfgDraft.sectionOrder.map((secId, idx) => {
              const info = SECTION_LABELS[secId] || { title: secId, desc: 'Homepage section' };
              const visible = isSectionVisible(secId);
              return (
                <div
                  key={secId}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#E9EDEF]">{info.title}</p>
                    <p className="text-[11px] text-[#8696A0]">{info.desc}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, -1)}
                      aria-label="Move up"
                      className="p-1.5 rounded-lg bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF] disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === cfgDraft.sectionOrder.length - 1}
                      onClick={() => moveSection(idx, 1)}
                      aria-label="Move down"
                      className="p-1.5 rounded-lg bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF] disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSectionFlag(secId)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 ${
                        visible
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{visible ? 'Visible' : 'Hidden'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBTAB 2: DYNAMIC BUTTONS & MENUS */}
      {subTab === 'items' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={(e) => void handleSaveUiItem(e)}
            className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF]">
                {editItemId ? 'Edit UI Element' : 'Add Dynamic Button, Menu or Section'}
              </h3>
              {editItemId && (
                <button
                  type="button"
                  onClick={resetItemForm}
                  className="text-xs text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-[#8696A0]">
                Type
                <select
                  value={itemKind}
                  onChange={(e) => {
                    const k = e.target.value as DynamicUiItemKind;
                    setItemKind(k);
                    if (k === 'menu_item') setItemPlacement('overflow_menu');
                    else if (k === 'home_section') setItemPlacement('home_top_sections');
                    else setItemPlacement('home_actions');
                  }}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="button">Quick Action Button</option>
                  <option value="home_section">Homepage Section Card</option>
                  <option value="menu_item">Overflow Menu Item</option>
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Icon
                <select
                  value={itemIcon}
                  onChange={(e) => setItemIcon(e.target.value as DynamicIconName)}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  {DYNAMIC_ICON_OPTIONS.map((opt) => (
                    <option key={opt.name} value={opt.name}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Label *</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={itemLabel}
                  onChange={(e) => setItemLabel(e.target.value)}
                  placeholder="e.g. Community Guide"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Badge (optional)</label>
                <input
                  type="text"
                  maxLength={24}
                  value={itemBadge}
                  onChange={(e) => setItemBadge(e.target.value)}
                  placeholder="NEW"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                />
              </div>
            </div>

            {itemKind === 'home_section' && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Subtitle / Description</label>
                <input
                  type="text"
                  maxLength={160}
                  value={itemSubtitle}
                  onChange={(e) => setItemSubtitle(e.target.value)}
                  placeholder="Short description shown on the homepage card"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-[#8696A0]">
                Destination Type
                <select
                  value={itemActionType}
                  onChange={(e) => {
                    const next = e.target.value as DynamicUiItem['actionType'];
                    setItemActionType(next);
                    if (next === 'tab') setItemActionTarget('discover');
                    else if (next === 'custom_page' && customPages[0]) setItemActionTarget(customPages[0].id);
                    else setItemActionTarget('');
                  }}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="tab">App Tab</option>
                  <option value="custom_page">Custom Page</option>
                  <option value="notifications">Notifications Inbox</option>
                  <option value="feedback">Feedback Center</option>
                  <option value="settings">Settings</option>
                  <option value="profile">Profile</option>
                  <option value="external_url">External URL (HTTPS)</option>
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Audience
                <select
                  value={itemPerm}
                  onChange={(e) => setItemPerm(e.target.value as FeaturePermissionTier)}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="all">All Users</option>
                  <option value="verified_only">Verified Only</option>
                  <option value="admins_only">Admins Only</option>
                </select>
              </label>
            </div>

            {itemActionType === 'tab' && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Tab Destination</label>
                <select
                  value={itemActionTarget || 'chats'}
                  onChange={(e) => setItemActionTarget(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="chats">Chats</option>
                  <option value="updates">Updates</option>
                  <option value="discover">Discover</option>
                  <option value="tiktok">Videos</option>
                  <option value="communities">Communities</option>
                  <option value="calls">Calls</option>
                </select>
              </div>
            )}

            {itemActionType === 'custom_page' && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Custom Page</label>
                <select
                  value={itemActionTarget}
                  onChange={(e) => setItemActionTarget(e.target.value)}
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

            {itemActionType === 'external_url' && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">HTTPS Destination URL</label>
                <input
                  type="url"
                  required
                  value={itemActionTarget}
                  onChange={(e) => setItemActionTarget(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={!canManage || savingItem || !itemLabel.trim()}
              className="w-full h-10 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              <span>{savingItem ? 'Saving...' : editItemId ? 'Update Element' : 'Add UI Element'}</span>
            </button>
          </form>

          <div className="space-y-3">
            {items.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                No dynamic buttons, menus, or homepage sections added yet.
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                      <DynamicIcon name={item.iconName} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-[#E9EDEF] truncate">{item.label}</p>
                        {item.badgeText && (
                          <span className="px-1.5 py-0.5 rounded bg-[#25D366]/20 text-[#25D366] text-[10px] font-bold">
                            {item.badgeText}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8696A0] truncate">
                        {item.placement} · → {item.actionType}: {item.actionTarget || 'default'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={async () => {
                        setErrMsg('');
                        try {
                          await saveDynamicUiItem({ ...item, visible: !item.visible });
                        } catch (err) {
                          setErrMsg(
                            err instanceof Error ? err.message : 'Failed to toggle item visibility.'
                          );
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                        item.visible ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {item.visible ? 'Shown' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() => {
                        setEditItemId(item.id);
                        setItemKind(item.kind);
                        setItemPlacement(item.placement);
                        setItemLabel(item.label);
                        setItemSubtitle(item.subtitle || '');
                        setItemIcon(item.iconName);
                        setItemBadge(item.badgeText || '');
                        setItemActionType(item.actionType);
                        setItemActionTarget(item.actionTarget);
                        setItemPerm(item.permission);
                        setItemOrder(item.order);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#202C33] text-[11px] font-semibold text-[#E9EDEF]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() =>
                        setPendingDelete({
                          kind: 'item',
                          id: item.id,
                          label: item.label || item.id,
                        })
                      }
                      aria-label={`Delete ${item.label || 'dynamic item'}`}
                      className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: CUSTOM PAGES BUILDER */}
      {subTab === 'pages' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={(e) => void handleSaveCustomPage(e)}
            className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF]">
                {editPageId ? 'Edit Custom Page' : 'Create New Custom Page'}
              </h3>
              {editPageId && (
                <button
                  type="button"
                  onClick={resetPageForm}
                  className="text-xs text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  New page
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Page Title *</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={pageTitle}
                  onChange={(e) => setPageTitle(e.target.value)}
                  placeholder="e.g. Community Guidelines"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">Icon</label>
                <select
                  value={pageIcon}
                  onChange={(e) => setPageIcon(e.target.value as DynamicIconName)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  {DYNAMIC_ICON_OPTIONS.map((opt) => (
                    <option key={opt.name} value={opt.name}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#8696A0] mb-1">Subtitle</label>
              <input
                type="text"
                maxLength={200}
                value={pageSubtitle}
                onChange={(e) => setPageSubtitle(e.target.value)}
                placeholder="Summary header shown under the title"
                className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#8696A0] mb-1">Page Content *</label>
              <textarea
                rows={5}
                required
                maxLength={8000}
                value={pageBody}
                onChange={(e) => setPageBody(e.target.value)}
                placeholder="Write paragraphs separated by blank lines..."
                className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                maxLength={40}
                value={pageCtaLabel}
                onChange={(e) => setPageCtaLabel(e.target.value)}
                placeholder="CTA Label (optional)"
                className="h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <select
                value={pageCtaType}
                onChange={(e) => setPageCtaType(e.target.value as NonNullable<CustomPageRecord['ctaActionType']>)}
                className="h-9 px-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="tab">Switch Tab</option>
                <option value="feedback">Open Feedback</option>
                <option value="settings">Open Settings</option>
                <option value="external_url">HTTPS URL</option>
              </select>
              <input
                type="text"
                value={pageCtaTarget}
                onChange={(e) => setPageCtaTarget(e.target.value)}
                placeholder="Target (e.g. chats or https://...)"
                className="h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-[#E9EDEF]">
                <input
                  type="checkbox"
                  checked={pagePublished}
                  onChange={(e) => setPagePublished(e.target.checked)}
                  className="accent-[#25D366]"
                />
                <span>Published & visible to users</span>
              </label>

              <select
                value={pagePerm}
                onChange={(e) => setPagePerm(e.target.value as FeaturePermissionTier)}
                className="h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="all">All users</option>
                <option value="verified_only">Verified only</option>
                <option value="admins_only">Admins only</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={!canManage || savingPage || !pageTitle.trim() || !pageBody.trim()}
              className="w-full h-10 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold disabled:opacity-40"
            >
              {savingPage ? 'Publishing...' : editPageId ? 'Update Custom Page' : 'Publish Custom Page'}
            </button>
          </form>

          <div className="space-y-3">
            {customPages.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                No custom pages created yet. Create one to attach to any dynamic button or menu item.
              </div>
            ) : (
              customPages.map((pg) => (
                <div
                  key={pg.id}
                  className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                        <DynamicIcon name={pg.iconName} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#E9EDEF] truncate">{pg.title}</p>
                        <p className="text-[11px] font-mono text-[#8696A0] truncate">
                          /{pg.slug} · {pg.published ? 'Published' : 'Draft'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditPageId(pg.id);
                          setPageTitle(pg.title);
                          setPageSlug(pg.slug);
                          setPageSubtitle(pg.subtitle);
                          setPageBody(pg.body);
                          setPageIcon(pg.iconName);
                          setPageCtaLabel(pg.ctaLabel || '');
                          setPageCtaType(pg.ctaActionType || 'tab');
                          setPageCtaTarget(pg.ctaTarget || '');
                          setPagePublished(pg.published);
                          setPagePerm(pg.permission);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] text-[11px] font-semibold text-[#E9EDEF]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() =>
                          setPendingDelete({
                            kind: 'page',
                            id: pg.id,
                            label: pg.title || pg.slug,
                          })
                        }
                        aria-label={`Delete ${pg.title || 'custom page'}`}
                        className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400 disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-[#8696A0] line-clamp-2">{pg.subtitle || pg.body}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <AdminConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.kind === 'page' ? 'Delete Custom Page' : 'Delete Dynamic UI Element'}
        description={`Remove "${pendingDelete?.label || ''}" from live configuration? Users will immediately lose access to this element.`}
        confirmLabel="Delete"
        tone="danger"
        busy={deletingTarget}
        onCancel={() => !deletingTarget && setPendingDelete(null)}
        onConfirm={async () => {
          if (!pendingDelete) return;
          setDeletingTarget(true);
          setErrMsg('');
          try {
            if (pendingDelete.kind === 'page') {
              await deleteCustomPage(pendingDelete.id);
              await onAuditLog?.('delete_custom_page', `custom_pages/${pendingDelete.id}`, `Deleted custom page "${pendingDelete.label}"`);
              if (editPageId === pendingDelete.id) resetPageForm();
              setToast(`Deleted custom page "${pendingDelete.label}".`);
            } else {
              await deleteDynamicUiItem(pendingDelete.id);
              await onAuditLog?.('delete_dynamic_ui_item', `dynamic_ui_items/${pendingDelete.id}`, `Deleted UI element "${pendingDelete.label}"`);
              if (editItemId === pendingDelete.id) resetItemForm();
              setToast(`Deleted UI item "${pendingDelete.label}".`);
            }
            window.setTimeout(() => setToast(''), 3000);
            setPendingDelete(null);
          } catch (err) {
            setErrMsg(err instanceof Error ? err.message : 'Unable to delete item.');
          } finally {
            setDeletingTarget(false);
          }
        }}
      />
    </div>
  );
};
