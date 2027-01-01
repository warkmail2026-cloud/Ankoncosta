import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Check,
  ChevronRight,
  ClipboardCheck,
  CopyCheck,
  Eye,
  FolderPlus,
  Info,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AdminCategoryDefinitionOverride,
  AdminCategoryHubConfig,
  AdminDiscoveryReport,
  AdminSectionId,
  AppAnimationConfig,
  AppBrandingConfig,
  DiscoveredOptionItem,
  DiscoveredOptionStatus,
  DynamicIconName,
  FreeChatGlobalConfig,
  PetSystemConfig,
  ScreenTimeGlobalConfig,
  SleepModeGlobalConfig,
  SplashScreenConfig,
  SystemConfig,
} from '../types';
import { AdminOptionPreviewPage } from './AdminOptionPreviewPage';
import { DYNAMIC_ICON_OPTIONS } from '../services/dynamicUiService';
import { DynamicIcon } from '../components/DynamicIcon';
import { useBackOverlay } from '../contexts/NavigationContext';
import {
  ADMIN_BOX_CATEGORIES,
  getCategoryDefById,
  getCategoryIdForSection,
  resolveCategoryIdForLiveOption,
} from './adminCategoryRegistry';
import { AdminCategoryLogo } from './AdminCategoryLogo';
import {
  expandSmartSearchTokens,
  getGuideForAdminSection,
  getGuideForLiveOption,
  isSensitiveLiveOption,
  loadSavedGuideLang,
  saveGuideLang,
  scoreGuideSearch,
  type AdminGuideLang,
  type SettingGuideEntry,
} from './adminGuideKnowledge';
import {
  AdminSensitiveActionModal,
  AdminSmartGuideModal,
  GuideLangToggle,
  type SensitiveActionRequest,
} from './AdminSmartGuideModal';

export interface AdminNavPanelItem {
  id: AdminSectionId;
  label: string;
  subtitle: string;
  category: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export interface MergedAdminCategory {
  id: string;
  title: string;
  shortTitle: string;
  description: string;
  icon?: React.ComponentType<{ className?: string }>;
  iconName: DynamicIconName;
  isCustom: boolean;
  panels: AdminNavPanelItem[];
  settings: DiscoveredOptionItem[];
  subgroups: Array<{ name: string; items: DiscoveredOptionItem[] }>;
  alertCount: number;
  totalOptionCount: number;
}

interface AdminCategoryBoxDashboardProps {
  navItems: AdminNavPanelItem[];
  allOptions: DiscoveredOptionItem[];
  report: AdminDiscoveryReport;
  hubConfig: AdminCategoryHubConfig;
  selectedCategoryId: string | null;
  onSelectCategoryId: (categoryId: string | null) => void;
  canManageSettings: boolean;
  canManageFeatures: boolean;
  adminUid: string;
  onSaveHubConfig: (next: AdminCategoryHubConfig) => Promise<void>;
  onToggleOption: (option: DiscoveredOptionItem, nextEnabled: boolean) => Promise<void>;
  onOpenAdminSection: (sectionId: AdminSectionId, fromCategoryId?: string) => void;
  lang?: AdminGuideLang;
  onChangeLang?: (lang: AdminGuideLang) => void;
  onScrollToTop?: () => void;
  systemConfig?: SystemConfig;
  branding?: AppBrandingConfig;
  splashConfig?: SplashScreenConfig;
  animationConfig?: AppAnimationConfig;
  freeChatConfig?: FreeChatGlobalConfig;
  screenTimeConfig?: ScreenTimeGlobalConfig;
  sleepModeConfig?: SleepModeGlobalConfig;
  petSystemConfig?: PetSystemConfig;
}

const STATUS_META: Record<DiscoveredOptionStatus, { label: string; textClass: string }> = {
  active: { label: 'Active', textClass: 'text-[#25D366]' },
  inactive: { label: 'Inactive', textClass: 'text-[#8696A0]' },
  disabled: { label: 'Disabled', textClass: 'text-rose-400' },
  hidden: { label: 'Hidden', textClass: 'text-amber-400' },
  restricted: { label: 'Restricted', textClass: 'text-[#AEBAC1]' },
  broken: { label: 'Needs setup', textClass: 'text-amber-400' },
};

export function buildMergedAdminCategories(
  navItems: AdminNavPanelItem[],
  allOptions: DiscoveredOptionItem[],
  hubConfig: AdminCategoryHubConfig
): MergedAdminCategory[] {
  const customDefs = hubConfig.customCategories || [];
  const validIds = new Set<string>([
    ...ADMIN_BOX_CATEGORIES.map((c) => c.id),
    ...customDefs.map((c) => c.id),
  ]);

  const panelBuckets = new Map<string, AdminNavPanelItem[]>();
  const settingBuckets = new Map<string, DiscoveredOptionItem[]>();

  for (const id of validIds) {
    panelBuckets.set(id, []);
    settingBuckets.set(id, []);
  }

  // 1. Place every non-overview AdminSectionId panel exactly once (auto-fallback catches future sections)
  for (const item of navItems) {
    if (item.id === 'overview') continue;
    const catId = getCategoryIdForSection(item.id);
    const arr = panelBuckets.get(catId) || [];
    arr.push(item);
    panelBuckets.set(catId, arr);
  }

  // 2. Attach every non-section live toggle/setting without duplicating admin_section panels
  for (const opt of allOptions) {
    if (opt.source === 'admin_section') continue;
    const catId = resolveCategoryIdForLiveOption(opt, hubConfig, validIds);
    const arr = settingBuckets.get(catId) || [];
    arr.push(opt);
    settingBuckets.set(catId, arr);
  }

  const result: MergedAdminCategory[] = [];

  for (const def of ADMIN_BOX_CATEGORIES) {
    const override = hubConfig.categoryOverrides?.[def.id];
    const panels = panelBuckets.get(def.id) || [];
    const settings = [...(settingBuckets.get(def.id) || [])].sort((a, b) =>
      a.label.localeCompare(b.label)
    );
    const subMap = new Map<string, DiscoveredOptionItem[]>();
    for (const s of settings) {
      const subName = s.subcategory || 'General Settings';
      const list = subMap.get(subName) || [];
      list.push(s);
      subMap.set(subName, list);
    }
    const subgroups = Array.from(subMap.entries())
      .map(([name, items]) => ({ name, items }))
      .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));

    const alertCount = panels.reduce((sum, p) => sum + (p.badge || 0), 0);
    const rawTitle = override?.name || def.title;
    result.push({
      id: def.id,
      title: rawTitle,
      shortTitle: override?.name ? override.name : def.shortTitle,
      description: override?.description || def.description,
      icon: override?.iconName ? undefined : def.icon,
      iconName: override?.iconName || def.iconName,
      isCustom: false,
      panels,
      settings,
      subgroups,
      alertCount,
      totalOptionCount: panels.length + settings.length,
    });
  }

  for (const cc of customDefs) {
    const panels = panelBuckets.get(cc.id) || [];
    const settings = [...(settingBuckets.get(cc.id) || [])].sort((a, b) =>
      a.label.localeCompare(b.label)
    );
    const subMap = new Map<string, DiscoveredOptionItem[]>();
    for (const s of settings) {
      const subName = s.subcategory || 'Custom Settings';
      const list = subMap.get(subName) || [];
      list.push(s);
      subMap.set(subName, list);
    }
    const subgroups = Array.from(subMap.entries())
      .map(([name, items]) => ({ name, items }))
      .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));

    result.push({
      id: cc.id,
      title: cc.name,
      shortTitle: cc.name,
      description: cc.description || 'Custom admin category',
      iconName: cc.iconName || 'Layers',
      isCustom: true,
      panels,
      settings,
      subgroups,
      alertCount: panels.reduce((sum, p) => sum + (p.badge || 0), 0),
      totalOptionCount: panels.length + settings.length,
    });
  }

  return result;
}

export const AdminCategoryBoxDashboard: React.FC<AdminCategoryBoxDashboardProps> = ({
  navItems,
  allOptions,
  report,
  hubConfig,
  selectedCategoryId,
  onSelectCategoryId,
  canManageSettings,
  canManageFeatures,
  adminUid,
  onSaveHubConfig,
  onToggleOption,
  onOpenAdminSection,
  lang: controlledLang,
  onChangeLang,
  onScrollToTop,
  systemConfig,
  branding,
  splashConfig,
  animationConfig,
  freeChatConfig,
  screenTimeConfig,
  sleepModeConfig,
  petSystemConfig,
}) => {
  const canEditCategories = canManageSettings || canManageFeatures;

  const savedCatScrollTopRef = useRef<number | null>(null);
  const prevCatIdRef = useRef<string | null>(selectedCategoryId);

  useEffect(() => {
    const prev = prevCatIdRef.current;
    if (prev === selectedCategoryId) return;
    prevCatIdRef.current = selectedCategoryId;
    const scroller = document.querySelector<HTMLElement>('[data-admin-scroll-container="true"]');
    if (!scroller) return;

    if (!prev && selectedCategoryId) {
      // Entering a category detail view from the grid — remember where the user was.
      savedCatScrollTopRef.current = scroller.scrollTop;
      const raf = window.requestAnimationFrame(() => {
        scroller.scrollTop = 0;
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (prev && !selectedCategoryId && savedCatScrollTopRef.current !== null) {
      const restoreTo = savedCatScrollTopRef.current;
      savedCatScrollTopRef.current = null;
      const raf = window.requestAnimationFrame(() => {
        scroller.scrollTop = restoreTo;
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [selectedCategoryId]);

  const [internalLang, setInternalLang] = useState<AdminGuideLang>(() => loadSavedGuideLang());
  const guideLang = controlledLang ?? internalLang;
  const isBn = guideLang === 'bn';

  const handleGuideLangChange = (next: AdminGuideLang) => {
    saveGuideLang(next);
    if (onChangeLang) {
      onChangeLang(next);
    } else {
      setInternalLang(next);
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [detailFilter, setDetailFilter] = useState<string>('ALL');
  const [togglingOptionId, setTogglingOptionId] = useState<string | null>(null);
  const [movingOptionId, setMovingOptionId] = useState<string | null>(null);
  const [savingHub, setSavingHub] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [categoryModal, setCategoryModal] = useState<{
    mode: 'edit' | 'create';
    id: string;
    name: string;
    description: string;
    iconName: DynamicIconName;
    isCustom: boolean;
  } | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [guideTarget, setGuideTarget] = useState<{
    entry: SettingGuideEntry;
    icon?: React.ComponentType<{ className?: string }>;
    categoryLabel?: string;
    panelId?: AdminSectionId;
    categoryId?: string;
    option?: DiscoveredOptionItem;
  } | null>(null);
  const [sensitiveRequest, setSensitiveRequest] = useState<SensitiveActionRequest | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    panel?: AdminNavPanelItem;
    option?: DiscoveredOptionItem;
    categoryId?: string;
  } | null>(null);
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const categories = useMemo(
    () => buildMergedAdminCategories(navItems, allOptions, hubConfig),
    [navItems, allOptions, hubConfig]
  );

  const selectedCategory = useMemo(
    () => (selectedCategoryId ? categories.find((c) => c.id === selectedCategoryId) || null : null),
    [categories, selectedCategoryId]
  );

  // Scroll & highlight target setting/panel when jumped to from Smart Search
  useEffect(() => {
    if (!highlightedItemId || !selectedCategory) return;
    const raf = window.requestAnimationFrame(() => {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(highlightedItemId)
          : highlightedItemId.replace(/"/g, '\\"');
      const el = document.querySelector(`[data-guide-item-id="${escaped}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedItemId(null);
      highlightTimerRef.current = null;
    }, 2600);
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [highlightedItemId, selectedCategory]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useBackOverlay(
    Boolean(selectedCategory) && !categoryModal && !showReportModal && !guideTarget && !sensitiveRequest,
    () => {
      onSelectCategoryId(null);
      setDetailFilter('ALL');
      setSearchQuery('');
    },
    'admin-cat-detail'
  );
  useBackOverlay(Boolean(categoryModal), () => setCategoryModal(null), 'admin-cat-editor');
  useBackOverlay(showReportModal, () => setShowReportModal(false), 'admin-discovery-report');

  const notify = (msg: string, isError = false) => {
    setFeedback({ msg, isError });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.msg === msg ? null : prev));
    }, 3500);
  };

  const queryNorm = searchQuery.trim().toLowerCase();
  const smartTokens = useMemo(() => expandSmartSearchTokens(searchQuery), [searchQuery]);

  // Dashboard-wide natural-language Smart Search across categories, panels & live settings
  const matchingCategories = useMemo(() => {
    if (!queryNorm) return categories;
    return categories.filter((cat) => {
      const catDef = getCategoryDefById(cat.id);
      const catHay = [
        cat.title,
        cat.shortTitle,
        cat.description,
        catDef?.titleBn || '',
        catDef?.shortTitleBn || '',
        catDef?.descriptionBn || '',
        ...(catDef?.highlightsEn || []),
        ...(catDef?.highlightsBn || []),
        ...(catDef?.keywords || []),
      ]
        .join(' ')
        .toLowerCase();
      if (catHay.includes(queryNorm) || smartTokens.some((tok) => catHay.includes(tok))) {
        return true;
      }
      if (
        cat.panels.some((p) => {
          const guide = getGuideForAdminSection(p.id, p.label);
          return scoreGuideSearch(smartTokens, searchQuery, guide, `${p.subtitle} ${p.id}`) > 0;
        })
      ) {
        return true;
      }
      return cat.settings.some((s) => {
        const guide = getGuideForLiveOption(s);
        return (
          scoreGuideSearch(smartTokens, searchQuery, guide, `${s.description} ${s.key} ${s.subcategory}`) > 0
        );
      });
    });
  }, [categories, queryNorm, smartTokens, searchQuery]);

  const globalMatchingPanels = useMemo(() => {
    if (!queryNorm) return [];
    const hits: Array<{
      panel: AdminNavPanelItem;
      category: MergedAdminCategory;
      guide: SettingGuideEntry;
      score: number;
    }> = [];
    for (const cat of categories) {
      for (const panel of cat.panels) {
        const guide = getGuideForAdminSection(panel.id, panel.label);
        const score = scoreGuideSearch(
          smartTokens,
          searchQuery,
          guide,
          `${panel.subtitle} ${panel.id} ${cat.title}`
        );
        if (score > 0) {
          hits.push({ panel, category: cat, guide, score });
        }
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, 24);
  }, [categories, queryNorm, smartTokens, searchQuery]);

  const globalMatchingSettings = useMemo(() => {
    if (!queryNorm) return [];
    const hits: Array<{
      option: DiscoveredOptionItem;
      category: MergedAdminCategory;
      guide: SettingGuideEntry;
      score: number;
    }> = [];
    for (const cat of categories) {
      for (const opt of cat.settings) {
        const guide = getGuideForLiveOption(opt);
        const score = scoreGuideSearch(
          smartTokens,
          searchQuery,
          guide,
          `${opt.description} ${opt.key} ${opt.subcategory} ${cat.title}`
        );
        if (score > 0) {
          hits.push({ option: opt, category: cat, guide, score });
        }
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, 32);
  }, [categories, queryNorm, smartTokens, searchQuery]);

  // Detail-view filtered panels & settings (with natural-language support)
  const filteredPanels = useMemo(() => {
    if (!selectedCategory) return [];
    if (detailFilter !== 'ALL' && detailFilter !== 'PANELS') return [];
    if (!queryNorm) return selectedCategory.panels;
    return selectedCategory.panels.filter((p) => {
      const guide = getGuideForAdminSection(p.id, p.label);
      return scoreGuideSearch(smartTokens, searchQuery, guide, `${p.subtitle} ${p.id}`) > 0;
    });
  }, [selectedCategory, detailFilter, queryNorm, smartTokens, searchQuery]);

  const filteredSubgroups = useMemo(() => {
    if (!selectedCategory || detailFilter === 'PANELS') return [];
    return selectedCategory.subgroups
      .filter((sg) => detailFilter === 'ALL' || sg.name === detailFilter)
      .map((sg) => ({
        name: sg.name,
        items: queryNorm
          ? sg.items.filter((o) => {
              const guide = getGuideForLiveOption(o);
              return (
                scoreGuideSearch(smartTokens, searchQuery, guide, `${o.description} ${o.key}`) > 0
              );
            })
          : sg.items,
      }))
      .filter((sg) => sg.items.length > 0);
  }, [selectedCategory, detailFilter, queryNorm, smartTokens, searchQuery]);

  const jumpToItemInCategory = (categoryId: string, itemId: string) => {
    onSelectCategoryId(categoryId);
    setDetailFilter('ALL');
    setSearchQuery('');
    setHighlightedItemId(itemId);
  };

  const executeToggleItem = async (opt: DiscoveredOptionItem) => {
    if (!opt.toggleable || togglingOptionId) return;
    if (!canEditCategories) {
      notify(
        isBn
          ? 'এই সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।'
          : 'You do not have permission to change features or settings.',
        true
      );
      return;
    }
    const nextEnabled = !(opt.enabledValue ?? opt.status === 'active');
    setTogglingOptionId(opt.id);
    try {
      await onToggleOption(opt, nextEnabled);
      notify(
        isBn
          ? `${opt.label} এখন ${nextEnabled ? 'চালু (ON)' : 'বন্ধ (OFF)'} করা হয়েছে।`
          : `${opt.label} turned ${nextEnabled ? 'ON' : 'OFF'}.`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update setting.', true);
    } finally {
      setTogglingOptionId(null);
    }
  };

  const handleToggleItem = (opt: DiscoveredOptionItem) => {
    if (!opt.toggleable || togglingOptionId) return;
    if (!canEditCategories) {
      notify(
        isBn
          ? 'এই সেটিংস পরিবর্তন করার অনুমতি আপনার নেই।'
          : 'You do not have permission to change features or settings.',
        true
      );
      return;
    }
    if (isSensitiveLiveOption(opt)) {
      const nextEnabled = !(opt.enabledValue ?? opt.status === 'active');
      const guide = getGuideForLiveOption(opt);
      setSensitiveRequest({
        titleBn: nextEnabled ? 'গুরুত্বপূর্ণ সেটিংস চালু করবেন?' : 'গুরুত্বপূর্ণ সেটিংস বন্ধ করবেন?',
        titleEn: nextEnabled ? 'Enable sensitive setting?' : 'Disable sensitive setting?',
        targetLabel: opt.label,
        descriptionBn: nextEnabled ? guide.onEffectBn : guide.offEffectBn,
        descriptionEn: nextEnabled ? guide.onEffectEn : guide.offEffectEn,
        warningBn:
          guide.warningBn ||
          'এই পরিবর্তনটি সাথে সাথে সব ইউজার ও সিস্টেমে কার্যকর হবে। নিশ্চিত হয়ে এগিয়ে যান।',
        warningEn:
          guide.warningEn ||
          'This change takes effect immediately across connected clients. Confirm to proceed.',
        sourcePath: opt.sourcePath,
        confirmLabelBn: nextEnabled ? 'হ্যাঁ, চালু করুন' : 'হ্যাঁ, বন্ধ করুন',
        confirmLabelEn: nextEnabled ? 'Yes, turn ON' : 'Yes, turn OFF',
        severity: 'high',
        onConfirm: () => executeToggleItem(opt),
      });
      return;
    }
    void executeToggleItem(opt);
  };

  const handleMoveOption = async (optionId: string, targetCatId: string) => {
    if (!canEditCategories || savingHub) return;
    setMovingOptionId(optionId);
    setSavingHub(true);
    try {
      const next: AdminCategoryHubConfig = {
        ...hubConfig,
        optionCategoryMap: {
          ...(hubConfig.optionCategoryMap || {}),
          [optionId]: targetCatId,
        },
        updatedAtMs: Date.now(),
        updatedByUid: adminUid,
      };
      await onSaveHubConfig(next);
      const targetName = categories.find((c) => c.id === targetCatId)?.title || targetCatId;
      notify(`Moved to ${targetName}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to move setting.', true);
    } finally {
      setMovingOptionId(null);
      setSavingHub(false);
    }
  };

  const handleSaveCategoryModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryModal || !canEditCategories || savingHub) return;
    const cleanName = categoryModal.name.trim().slice(0, 48);
    if (!cleanName) {
      notify('Category name is required.', true);
      return;
    }
    setSavingHub(true);
    try {
      if (categoryModal.mode === 'create') {
        const newId = `custom_${cleanName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 28)}_${Date.now().toString(36).slice(-4)}`;
        const created: AdminCategoryDefinitionOverride = {
          id: newId,
          name: cleanName,
          description: categoryModal.description.trim().slice(0, 220) || 'Custom admin category',
          iconName: categoryModal.iconName,
          isCustom: true,
        };
        const next: AdminCategoryHubConfig = {
          ...hubConfig,
          customCategories: [...(hubConfig.customCategories || []), created],
          updatedAtMs: Date.now(),
          updatedByUid: adminUid,
        };
        await onSaveHubConfig(next);
        setCategoryModal(null);
        onSelectCategoryId(newId);
        notify(`Created category "${cleanName}".`);
      } else {
        const updatedDef: AdminCategoryDefinitionOverride = {
          id: categoryModal.id,
          name: cleanName,
          description: categoryModal.description.trim().slice(0, 220),
          iconName: categoryModal.iconName,
          isCustom: categoryModal.isCustom,
        };
        const nextCustom = categoryModal.isCustom
          ? (hubConfig.customCategories || []).map((c) =>
              c.id === categoryModal.id ? { ...c, ...updatedDef } : c
            )
          : hubConfig.customCategories || [];
        const next: AdminCategoryHubConfig = {
          ...hubConfig,
          customCategories: nextCustom,
          categoryOverrides: {
            ...(hubConfig.categoryOverrides || {}),
            [categoryModal.id]: updatedDef,
          },
          updatedAtMs: Date.now(),
          updatedByUid: adminUid,
        };
        await onSaveHubConfig(next);
        setCategoryModal(null);
        notify(`Updated category "${cleanName}".`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save category.', true);
    } finally {
      setSavingHub(false);
    }
  };

  const handleDeleteCustomCategory = async (catId: string, catName: string) => {
    if (!canEditCategories || savingHub) return;
    setSavingHub(true);
    try {
      const nextMap = { ...(hubConfig.optionCategoryMap || {}) };
      for (const [optId, mappedCat] of Object.entries(nextMap)) {
        if (mappedCat === catId) delete nextMap[optId];
      }
      const nextOverrides = { ...(hubConfig.categoryOverrides || {}) };
      delete nextOverrides[catId];
      const next: AdminCategoryHubConfig = {
        ...hubConfig,
        customCategories: (hubConfig.customCategories || []).filter((c) => c.id !== catId),
        categoryOverrides: nextOverrides,
        optionCategoryMap: nextMap,
        updatedAtMs: Date.now(),
        updatedByUid: adminUid,
      };
      await onSaveHubConfig(next);
      setCategoryModal(null);
      if (selectedCategoryId === catId) onSelectCategoryId(null);
      notify(`Deleted "${catName}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete category.', true);
    } finally {
      setSavingHub(false);
    }
  };

  const renderCategoryIcon = (cat: MergedAdminCategory, className = 'w-5 h-5') => {
    if (cat.icon) {
      const IconComp = cat.icon;
      return <IconComp className={className} />;
    }
    return <DynamicIcon name={cat.iconName} className={className} />;
  };

  const renderSettingRow = (
    opt: DiscoveredOptionItem,
    currentCatId: string,
    categoryLabel?: string,
    fromGlobalSearch = false
  ) => {
    const st = STATUS_META[opt.status];
    const isBusy = togglingOptionId === opt.id;
    const isMoving = movingOptionId === opt.id;
    const isOn = opt.enabledValue ?? opt.status === 'active';
    const guide = getGuideForLiveOption(opt);
    const guideItemId = `option:${opt.id}`;
    const isHighlighted = !fromGlobalSearch && highlightedItemId === guideItemId;
    const sensitive = isSensitiveLiveOption(opt);

    return (
      <div
        key={`${currentCatId}:${opt.id}`}
        data-guide-item-id={fromGlobalSearch ? undefined : guideItemId}
        className={`py-3 px-2 -mx-2 rounded-lg flex flex-col gap-2 border-b border-[#222E35] last:border-b-0 transition-colors ${
          isHighlighted ? 'nx-guide-highlight border border-[#25D366]/70' : 'border-transparent'
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <button
                type="button"
                onClick={() =>
                  setGuideTarget({
                    entry: guide,
                    categoryLabel: categoryLabel || selectedCategory?.title,
                    categoryId: currentCatId,
                    option: opt,
                  })
                }
                className="text-left text-[13px] font-semibold text-[#E9EDEF] hover:text-[#25D366] transition-colors break-words"
              >
                {opt.label}
              </button>
              <span className="text-[#4A5A63]" aria-hidden="true">·</span>
              <span className={`text-[11px] font-medium ${st.textClass}`}>{st.label}</span>
              {sensitive && (
                <>
                  <span className="text-[#4A5A63]" aria-hidden="true">·</span>
                  <span className="text-[10.5px] font-semibold text-amber-400">
                    {isBn ? 'গুরুত্বপূর্ণ' : 'Sensitive'}
                  </span>
                </>
              )}
              {categoryLabel && (
                <>
                  <span className="text-[#4A5A63]" aria-hidden="true">·</span>
                  <span className="text-[11px] text-[#8696A0]">{categoryLabel}</span>
                </>
              )}
            </div>
            {/* Short Bangla / English explanation beneath every setting */}
            <p className="text-[11.5px] text-[#8696A0] mt-0.5 leading-snug">
              {isBn ? guide.shortBn : guide.shortEn}
            </p>
            {opt.statusReason && (
              <p className="text-[11px] text-amber-400/90 mt-0.5">{opt.statusReason}</p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPreviewTarget({ option: opt, categoryId: currentCatId });
              }}
              aria-label={isBn ? `${opt.label} প্রিভিউ পেজ` : `Preview ${opt.label}`}
              title={isBn ? 'আলাদা প্রিভিউ পেজ' : 'Option Preview Page'}
              className="w-7 h-7 rounded-lg bg-[#19252C] hover:bg-[#25D366]/15 text-[#8696A0] hover:text-[#25D366] flex items-center justify-center transition-colors shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setGuideTarget({
                  entry: guide,
                  categoryLabel: categoryLabel || selectedCategory?.title,
                  categoryId: currentCatId,
                  option: opt,
                });
              }}
              aria-label={isBn ? `${opt.label} বিস্তারিত বুঝুন` : `Explain ${opt.label}`}
              title={isBn ? 'বিস্তারিত ব্যাখ্যা দেখুন' : 'View explanation'}
              className="w-7 h-7 rounded-lg bg-[#19252C] hover:bg-[#25D366]/15 text-[#8696A0] hover:text-[#25D366] flex items-center justify-center transition-colors shrink-0"
            >
              <Info className="w-3.5 h-3.5" />
            </button>

            {opt.toggleable && (
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                aria-label={`Toggle ${opt.label}`}
                disabled={!canEditCategories || isBusy}
                onClick={() => handleToggleItem(opt)}
                className={`relative w-10 h-5.5 rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] disabled:opacity-50 ${
                  isOn ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform duration-150 flex items-center justify-center ${
                    isOn ? 'translate-x-[18px]' : 'translate-x-0'
                  }`}
                >
                  {isBusy && <Loader2 className="w-2.5 h-2.5 text-[#0B141A] animate-spin" />}
                </span>
              </button>
            )}

            {fromGlobalSearch ? (
              <button
                type="button"
                onClick={() => jumpToItemInCategory(currentCatId, guideItemId)}
                className="h-8 px-2.5 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[11px] font-semibold text-[#25D366] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              >
                <span>{isBn ? 'দেখুন' : 'Locate'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              opt.targetAdminSection && (
                <button
                  type="button"
                  onClick={() => onOpenAdminSection(opt.targetAdminSection!, currentCatId)}
                  className="h-8 px-2.5 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[11px] font-semibold text-[#E9EDEF] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{isBn ? 'খুলুন' : 'Open'}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#25D366]" />
                </button>
              )
            )}
          </div>
        </div>

        {canEditCategories && !fromGlobalSearch && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#667781]">
            <span className="truncate font-mono">{opt.sourcePath}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <ArrowRightLeft className="w-3 h-3 text-[#667781]" />
              <select
                aria-label={`Move ${opt.label} to category`}
                value={currentCatId}
                disabled={isMoving || savingHub}
                onChange={(e) => void handleMoveOption(opt.id, e.target.value)}
                className="h-7 px-2 rounded-md bg-[#0B141A] border border-[#222E35] text-[11px] text-[#AEBAC1] focus:outline-none focus:border-[#25D366] max-w-[155px]"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Feedback banner */}
      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.isError
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
          }`}
        >
          <span>{feedback.msg}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* VIEW A: MAIN BOX CATEGORY DASHBOARD */}
      {!selectedCategory && (
        <div className="space-y-4">
          {/* Header Row + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                Admin Categories
              </h2>
              <p className="text-xs text-[#8696A0] tabular-nums">
                {categories.length} categories · {navItems.filter((n) => n.id !== 'overview').length} panels · {report.totalOptions} options discovered
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <GuideLangToggle lang={guideLang} onChangeLang={handleGuideLangChange} />
              <button
                type="button"
                onClick={() => setShowReportModal(true)}
                className="h-9 px-3 rounded-lg bg-[#111B21] hover:bg-[#19262E] border border-[#222E35] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[#25D366]" />
                <span>{isBn ? 'রিপোর্ট' : 'Scan Report'}</span>
                {report.brokenCount > 0 && (
                  <span className="text-[11px] font-semibold text-amber-400 tabular-nums">
                    ({report.brokenCount})
                  </span>
                )}
              </button>
              {canEditCategories && (
                <button
                  type="button"
                  onClick={() =>
                    setCategoryModal({
                      mode: 'create',
                      id: '',
                      name: '',
                      description: '',
                      iconName: 'Layers',
                      isCustom: true,
                    })
                  }
                  className="h-9 px-3 rounded-lg bg-[#25D366] hover:bg-[#1FB857] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'নতুন বক্স' : 'New Box'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Natural-Language Smart Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isBn
                  ? 'খুঁজুন: "User block কোথায়?", "Payment approve", "AI Companion"...'
                  : 'Ask or search: "Where to block user?", "AI Companion", "Payment"...'
              }
              aria-label="Search admin categories, tools and settings"
              className="w-full h-10 pl-9 pr-9 rounded-lg bg-[#111B21] border border-[#222E35] focus:border-[#25D366] text-[13px] text-[#E9EDEF] placeholder:text-[#667781] focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* 3-PER-ROW MOBILE BOX GRID (Facebook-style Dark + Subtle Green Accent) */}
          {matchingCategories.length === 0 ? (
            <div className="py-10 text-center rounded-xl bg-[#111B21] border border-[#222E35] space-y-1.5">
              <Search className="w-5 h-5 text-[#8696A0] mx-auto" />
              <p className="text-sm font-medium text-[#E9EDEF]">No matching categories</p>
              <p className="text-xs text-[#8696A0]">
                Try searching for Users, AI, Payments, Badges, Games or Firebase.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-2.5">
              {matchingCategories.map((cat) => {
                const catDef = getCategoryDefById(cat.id);
                const hasCustomName = Boolean(hubConfig.categoryOverrides?.[cat.id]?.name);
                const cardTitle =
                  isBn && catDef && !hasCustomName ? catDef.shortTitleBn : cat.shortTitle;
                return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    onSelectCategoryId(cat.id);
                    setDetailFilter('ALL');
                    setSearchQuery('');
                  }}
                  className="group relative min-h-[100px] sm:min-h-[108px] w-full rounded-xl bg-[#111B21] hover:bg-[#19262E] border border-[#222E35] hover:border-[#25D366]/50 px-2 py-3 flex flex-col items-center justify-center text-center gap-1.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
                >
                  {cat.alertCount > 0 && (
                    <span
                      aria-label={`${cat.alertCount} pending`}
                      className="animate-badge-pop absolute right-2 top-2 inline-flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[10px] font-bold leading-none text-white shadow-sm ring-2 ring-[#111B21] tabular-nums"
                    >
                      {cat.alertCount > 99 ? '99+' : cat.alertCount}
                    </span>
                  )}
                  <AdminCategoryLogo categoryId={cat.id} size="md" />

                  <span className="text-[12px] font-semibold text-[#E9EDEF] leading-tight line-clamp-2 w-full">
                    {cardTitle}
                  </span>

                  <span className="text-[11px] tabular-nums leading-none text-[#8696A0]">
                    {cat.totalOptionCount} {isBn ? 'টি' : cat.totalOptionCount === 1 ? 'opt' : 'opts'}
                  </span>
                </button>
                );
              })}
            </div>
          )}

          {/* Cross-Category Smart Search Matches (click locates & highlights inside its category) */}
          {queryNorm && (globalMatchingPanels.length > 0 || globalMatchingSettings.length > 0) && (
            <div className="space-y-4 pt-2">
              {globalMatchingPanels.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#8696A0]">
                    {isBn
                      ? `মিলে যাওয়া প্যানেল (${globalMatchingPanels.length})`
                      : `Matching Panels (${globalMatchingPanels.length})`}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {globalMatchingPanels.map(({ panel, category, guide }) => {
                      const PIcon = panel.icon;
                      return (
                        <div
                          key={panel.id}
                          className="rounded-xl bg-[#111B21] hover:bg-[#19262E] border border-[#222E35] px-3 py-2.5 flex items-start justify-between gap-2 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => jumpToItemInCategory(category.id, `panel:${panel.id}`)}
                            className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                          >
                            <span className="w-8 h-8 rounded-lg bg-[#25D366]/10 text-[#25D366] flex items-center justify-center shrink-0 mt-0.5">
                              <PIcon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold text-[#E9EDEF] truncate">
                                {panel.label}
                              </p>
                              <p className="text-[10.5px] font-medium text-[#25D366] truncate">
                                {category.title}
                              </p>
                              <p className="text-[11px] text-[#8696A0] line-clamp-2 mt-0.5 leading-snug">
                                {isBn ? guide.shortBn : guide.shortEn}
                              </p>
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0 pt-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setGuideTarget({
                                  entry: guide,
                                  icon: PIcon,
                                  categoryLabel: category.title,
                                  panelId: panel.id,
                                  categoryId: category.id,
                                });
                              }}
                              aria-label={isBn ? `${panel.label} ব্যাখ্যা দেখুন` : `Explain ${panel.label}`}
                              className="w-7 h-7 rounded-lg bg-[#19252C] hover:bg-[#25D366]/15 text-[#8696A0] hover:text-[#25D366] flex items-center justify-center transition-colors"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => jumpToItemInCategory(category.id, `panel:${panel.id}`)}
                              aria-label={isBn ? 'ক্যাটাগরিতে যান' : 'Locate in category'}
                              className="w-7 h-7 rounded-lg hover:bg-[#22323B] text-[#667781] hover:text-[#25D366] flex items-center justify-center"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {globalMatchingSettings.length > 0 && (
                <section className="rounded-xl bg-[#111B21] border border-[#222E35] px-4 py-2">
                  <h3 className="text-xs font-semibold text-[#8696A0] py-2 border-b border-[#222E35]">
                    {isBn
                      ? `মিলে যাওয়া সেটিংস (${globalMatchingSettings.length})`
                      : `Matching Settings (${globalMatchingSettings.length})`}
                  </h3>
                  {globalMatchingSettings.map(({ option, category }) =>
                    renderSettingRow(option, category.id, category.title, true)
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* VIEW B: DEDICATED CATEGORY PAGE */}
      {selectedCategory && (
        <div className="space-y-4">
          {/* Category Page Header */}
          <div className="rounded-xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  onSelectCategoryId(null);
                  setDetailFilter('ALL');
                  setSearchQuery('');
                }}
                aria-label="Back to all categories"
                className="w-10 h-10 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[#E9EDEF] flex items-center justify-center shrink-0 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              {(() => {
                const selDef = getCategoryDefById(selectedCategory.id);
                const selOverride = hubConfig.categoryOverrides?.[selectedCategory.id];
                const displayCatTitle =
                  isBn && selDef && !selOverride?.name ? selDef.titleBn : selectedCategory.title;
                const displayCatDesc =
                  isBn && selDef && !selOverride?.description
                    ? selDef.descriptionBn
                    : selectedCategory.description;
                return (
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AdminCategoryLogo categoryId={selectedCategory.id} size="sm" />
                      <h2 className="text-base font-display font-bold text-[#E9EDEF] truncate">
                        {displayCatTitle}
                      </h2>
                    </div>
                    <p className="text-xs text-[#8696A0] mt-0.5 leading-snug">
                      {displayCatDesc}
                    </p>
                    <p className="text-[11px] text-[#667781] tabular-nums mt-1">
                      {selectedCategory.panels.length}{' '}
                      {isBn
                        ? 'প্যানেল'
                        : selectedCategory.panels.length === 1
                          ? 'panel'
                          : 'panels'}{' '}
                      · {selectedCategory.settings.length}{' '}
                      {isBn
                        ? 'সেটিংস'
                        : selectedCategory.settings.length === 1
                          ? 'setting'
                          : 'settings'}
                      {selectedCategory.alertCount > 0 && (
                        <span className="text-rose-400 font-semibold">
                          {' '}
                          · {selectedCategory.alertCount} {isBn ? 'বাকি' : 'pending'}
                        </span>
                      )}
                    </p>
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
              <GuideLangToggle lang={guideLang} onChangeLang={handleGuideLangChange} compact />
              {canEditCategories && (
                <button
                  type="button"
                  onClick={() =>
                    setCategoryModal({
                      mode: 'edit',
                      id: selectedCategory.id,
                      name: selectedCategory.title,
                      description: selectedCategory.description,
                      iconName: selectedCategory.iconName,
                      isCustom: selectedCategory.isCustom,
                    })
                  }
                  className="h-8 px-3 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>{isBn ? 'এডিট' : 'Edit Category'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Search Within Category */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search inside ${selectedCategory.title}...`}
              aria-label={`Search inside ${selectedCategory.title}`}
              className="w-full h-10 pl-9 pr-9 rounded-lg bg-[#111B21] border border-[#222E35] focus:border-[#25D366] text-[13px] text-[#E9EDEF] placeholder:text-[#667781] focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear category search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Sub-section Filter Bar */}
          {(selectedCategory.subgroups.length > 0 || selectedCategory.panels.length > 0) && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setDetailFilter('ALL')}
                className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  detailFilter === 'ALL'
                    ? 'bg-[#25D366] text-[#0B141A] font-semibold'
                    : 'bg-[#111B21] border border-[#222E35] text-[#AEBAC1] hover:text-[#E9EDEF]'
                }`}
              >
                All ({selectedCategory.totalOptionCount})
              </button>
              {selectedCategory.panels.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDetailFilter('PANELS')}
                  className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    detailFilter === 'PANELS'
                      ? 'bg-[#25D366] text-[#0B141A] font-semibold'
                      : 'bg-[#111B21] border border-[#222E35] text-[#AEBAC1] hover:text-[#E9EDEF]'
                  }`}
                >
                  Panels ({selectedCategory.panels.length})
                </button>
              )}
              {selectedCategory.subgroups.map((sg) => (
                <button
                  key={sg.name}
                  type="button"
                  onClick={() => setDetailFilter(sg.name)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    detailFilter === sg.name
                      ? 'bg-[#25D366] text-[#0B141A] font-semibold'
                      : 'bg-[#111B21] border border-[#222E35] text-[#AEBAC1] hover:text-[#E9EDEF]'
                  }`}
                >
                  {sg.name} ({sg.items.length})
                </button>
              ))}
            </div>
          )}

          {/* Section 1: Management Panels with short guide + info trigger */}
          {filteredPanels.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold text-[#8696A0]">
                {isBn ? 'ম্যানেজমেন্ট প্যানেল' : 'Management Panels'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredPanels.map((panel) => {
                  const PIcon = panel.icon;
                  const guide = getGuideForAdminSection(panel.id, panel.label);
                  const guideItemId = `panel:${panel.id}`;
                  const isHighlighted = highlightedItemId === guideItemId;
                  return (
                    <div
                      key={panel.id}
                      data-guide-item-id={guideItemId}
                      className={`group min-h-[78px] w-full rounded-xl bg-[#111B21] hover:bg-[#19262E] border p-3.5 flex items-start justify-between gap-2 transition-colors ${
                        isHighlighted
                          ? 'nx-guide-highlight border-[#25D366]/80'
                          : 'border-[#222E35] hover:border-[#25D366]/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenAdminSection(panel.id, selectedCategory.id)}
                        className="flex items-start gap-3 min-w-0 flex-1 text-left focus-visible:outline-none"
                      >
                        <span className="w-9 h-9 rounded-lg bg-[#25D366]/10 text-[#25D366] flex items-center justify-center shrink-0 mt-0.5">
                          <PIcon className="w-[18px] h-[18px]" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-[13px] font-semibold text-[#E9EDEF] truncate">
                              {panel.label}
                            </p>
                            {panel.badge !== undefined && panel.badge > 0 && (
                              <span className="text-[11px] font-bold text-rose-400 tabular-nums shrink-0">
                                {panel.badge}
                              </span>
                            )}
                          </div>
                          <p className="text-[11.5px] text-[#8696A0] line-clamp-2 mt-0.5 leading-snug">
                            {isBn ? guide.shortBn : guide.shortEn}
                          </p>
                        </div>
                      </button>
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreviewTarget({ panel, categoryId: selectedCategory.id });
                          }}
                          aria-label={isBn ? `${panel.label} প্রিভিউ পেজ` : `Preview ${panel.label}`}
                          title={isBn ? 'আলাদা প্রিভিউ পেজ' : 'Option Preview Page'}
                          className="w-7 h-7 rounded-lg bg-[#19252C] hover:bg-[#25D366]/15 text-[#8696A0] hover:text-[#25D366] flex items-center justify-center transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setGuideTarget({
                              entry: guide,
                              icon: PIcon,
                              categoryLabel: selectedCategory.title,
                              panelId: panel.id,
                              categoryId: selectedCategory.id,
                            });
                          }}
                          aria-label={isBn ? `${panel.label} বিস্তারিত বুঝুন` : `Explain ${panel.label}`}
                          title={isBn ? 'বিস্তারিত ব্যাখ্যা দেখুন' : 'View explanation'}
                          className="w-7 h-7 rounded-lg bg-[#19252C] hover:bg-[#25D366]/15 text-[#8696A0] hover:text-[#25D366] flex items-center justify-center transition-colors"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAdminSection(panel.id, selectedCategory.id)}
                          aria-label={isBn ? `${panel.label} খুলুন` : `Open ${panel.label}`}
                          className="w-7 h-6 rounded-md text-[#667781] group-hover:text-[#25D366] flex items-center justify-center transition-colors"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 2: Grouped Live Settings & Switches */}
          {filteredSubgroups.map((sg) => (
            <section
              key={sg.name}
              className="rounded-xl bg-[#111B21] border border-[#222E35] px-4 py-1"
            >
              <div className="py-2.5 border-b border-[#222E35] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#E9EDEF]">{sg.name}</h3>
                <span className="text-[11px] text-[#667781] tabular-nums">
                  {sg.items.length} {sg.items.length === 1 ? 'setting' : 'settings'}
                </span>
              </div>
              {sg.items.map((opt) => renderSettingRow(opt, selectedCategory.id))}
            </section>
          ))}

          {filteredPanels.length === 0 && filteredSubgroups.length === 0 && (
            <div className="py-10 text-center rounded-xl bg-[#111B21] border border-[#222E35] space-y-1">
              <p className="text-sm font-medium text-[#E9EDEF]">No options found</p>
              <p className="text-xs text-[#8696A0]">
                {selectedCategory.isCustom
                  ? 'Move any live setting here using the category dropdown inside other categories.'
                  : `No items match "${searchQuery}" inside ${selectedCategory.title}.`}
              </p>
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: CREATE / EDIT CATEGORY */}
      {categoryModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => !savingHub && setCategoryModal(null)}
        >
          <form
            onSubmit={handleSaveCategoryModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl bg-[#111B21] border border-[#222E35] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-[#25D366]" />
                <span>
                  {categoryModal.mode === 'create'
                    ? 'Create Category Box'
                    : `Edit ${categoryModal.name}`}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setCategoryModal(null)}
                aria-label="Close modal"
                className="p-1 text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#AEBAC1] mb-1">
                  Category Name
                </label>
                <input
                  type="text"
                  maxLength={48}
                  required
                  value={categoryModal.name}
                  onChange={(e) =>
                    setCategoryModal((p) => (p ? { ...p, name: e.target.value } : null))
                  }
                  placeholder="e.g. Monetization"
                  className="w-full h-9 px-3 rounded-lg bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#AEBAC1] mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  maxLength={220}
                  value={categoryModal.description}
                  onChange={(e) =>
                    setCategoryModal((p) => (p ? { ...p, description: e.target.value } : null))
                  }
                  placeholder="Short description of settings in this category..."
                  className="w-full p-2.5 rounded-lg bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366] resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#AEBAC1] mb-1.5">
                  Icon
                </label>
                <div className="grid grid-cols-6 gap-1.5">
                  {DYNAMIC_ICON_OPTIONS.map((ico) => {
                    const selected = categoryModal.iconName === ico.name;
                    return (
                      <button
                        key={ico.name}
                        type="button"
                        title={ico.label}
                        onClick={() =>
                          setCategoryModal((p) => (p ? { ...p, iconName: ico.name } : null))
                        }
                        className={`h-9 rounded-lg border flex items-center justify-center transition-colors ${
                          selected
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#0B141A] border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
                        }`}
                      >
                        <DynamicIcon name={ico.name} className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#222E35]">
              {categoryModal.mode === 'edit' && categoryModal.isCustom ? (
                <button
                  type="button"
                  disabled={savingHub}
                  onClick={() => void handleDeleteCustomCategory(categoryModal.id, categoryModal.name)}
                  className="h-9 px-3 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <span className="text-[11px] text-[#667781]">Saved to Firestore</span>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCategoryModal(null)}
                  className="h-9 px-3 rounded-lg bg-[#19252C] text-xs font-medium text-[#E9EDEF]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingHub}
                  className="h-9 px-4 rounded-lg bg-[#25D366] hover:bg-[#1FB857] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {savingHub ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>{categoryModal.mode === 'create' ? 'Create' : 'Save'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 2: LIVE DISCOVERY SCAN REPORT */}
      {showReportModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowReportModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl bg-[#111B21] border border-[#222E35] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#222E35]">
              <div className="flex items-center gap-2.5">
                <ClipboardCheck className="w-5 h-5 text-[#25D366] shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-[#E9EDEF]">
                    Option Discovery &amp; Health Report
                  </h3>
                  <p className="text-xs text-[#8696A0]">
                    Live scan of all Admin panels, Feature Flags, Expansion, Games and System config
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                aria-label="Close report"
                className="p-1 text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-lg bg-[#0B141A] border border-[#222E35] p-3">
                <p className="text-[11px] text-[#8696A0]">Total Options</p>
                <p className="text-lg font-bold text-[#E9EDEF] tabular-nums mt-0.5">
                  {report.totalOptions}
                </p>
              </div>
              <div className="rounded-lg bg-[#0B141A] border border-[#222E35] p-3">
                <p className="text-[11px] text-[#8696A0]">Feature Flags</p>
                <p className="text-lg font-bold text-[#25D366] tabular-nums mt-0.5">
                  {report.totalFeatures}
                </p>
              </div>
              <div className="rounded-lg bg-[#0B141A] border border-[#222E35] p-3">
                <p className="text-[11px] text-[#8696A0]">Active Categories</p>
                <p className="text-lg font-bold text-[#E9EDEF] tabular-nums mt-0.5">
                  {categories.length}
                </p>
              </div>
              <div className="rounded-lg bg-[#0B141A] border border-[#222E35] p-3">
                <p className="text-[11px] text-[#8696A0]">Needs Setup</p>
                <p className="text-lg font-bold text-amber-400 tabular-nums mt-0.5">
                  {report.brokenCount}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
              {[
                { label: 'Active', val: report.activeCount, cls: 'text-[#25D366]' },
                { label: 'Inactive', val: report.inactiveCount, cls: 'text-[#AEBAC1]' },
                { label: 'Disabled', val: report.disabledCount, cls: 'text-rose-400' },
                { label: 'Hidden', val: report.hiddenCount, cls: 'text-amber-400' },
                { label: 'Restricted', val: report.restrictedCount, cls: 'text-[#E9EDEF]' },
                { label: 'Setup', val: report.brokenCount, cls: 'text-amber-400' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg bg-[#0B141A] border border-[#222E35] py-2 px-1"
                >
                  <p className={`text-sm font-bold tabular-nums ${stat.cls}`}>{stat.val}</p>
                  <p className="text-[10px] text-[#8696A0]">{stat.label}</p>
                </div>
              ))}
            </div>

            {report.duplicateClusters.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                  <CopyCheck className="w-4 h-4 text-amber-400" />
                  <span>Overlapping Controls ({report.duplicateClusters.length})</span>
                </p>
                <div className="divide-y divide-[#222E35] rounded-lg bg-[#0B141A] border border-[#222E35] max-h-48 overflow-y-auto px-3">
                  {report.duplicateClusters.map((dup) => (
                    <div key={dup.groupId} className="py-2.5 space-y-0.5">
                      <p className="text-xs font-semibold text-amber-300">{dup.topic}</p>
                      <p className="text-[11px] text-[#E9EDEF]">{dup.labels.join(' · ')}</p>
                      <p className="text-[11px] text-[#8696A0]">{dup.recommendation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report.brokenItems.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                  <Wrench className="w-4 h-4 text-amber-400" />
                  <span>Needs Configuration ({report.brokenItems.length})</span>
                </p>
                <div className="divide-y divide-[#222E35] rounded-lg bg-[#0B141A] border border-[#222E35] px-3">
                  {report.brokenItems.map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#E9EDEF] truncate">{b.label}</p>
                        <p className="text-[11px] text-[#8696A0]">
                          {b.statusReason || b.sourcePath}
                        </p>
                      </div>
                      {b.targetAdminSection && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowReportModal(false);
                            onOpenAdminSection(b.targetAdminSection!);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-xs font-medium text-[#25D366] shrink-0"
                        >
                          Configure
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 3: ANIMATED SMART SETTING EXPLANATION POPUP */}
      {(() => {
        const liveGuideOption = guideTarget?.option
          ? allOptions.find((o) => o.id === guideTarget.option!.id) || guideTarget.option
          : undefined;
        return (
          <AdminSmartGuideModal
            isOpen={Boolean(guideTarget)}
            entry={guideTarget?.entry || null}
            lang={guideLang}
            onChangeLang={handleGuideLangChange}
            onClose={() => setGuideTarget(null)}
            icon={guideTarget?.icon}
            categoryLabel={guideTarget?.categoryLabel}
            toggleState={
              liveGuideOption?.toggleable
                ? {
                    isOn: liveGuideOption.enabledValue ?? liveGuideOption.status === 'active',
                    toggleable: true,
                    busy: togglingOptionId === liveGuideOption.id,
                    disabled: !canEditCategories,
                    onToggle: () => handleToggleItem(liveGuideOption),
                  }
                : undefined
            }
            openSectionAction={
              guideTarget?.panelId
                ? {
                    label: isBn ? 'প্যানেল খুলুন' : 'Open Panel',
                    onOpen: () =>
                      onOpenAdminSection(guideTarget.panelId!, guideTarget.categoryId),
                  }
                : liveGuideOption?.targetAdminSection
                  ? {
                      label: isBn ? 'সংশ্লিষ্ট প্যানেল খুলুন' : 'Open Panel',
                      onOpen: () =>
                        onOpenAdminSection(
                          liveGuideOption.targetAdminSection!,
                          guideTarget?.categoryId
                        ),
                    }
                  : undefined
            }
          />
        );
      })()}

      {/* MODAL 4: ANIMATED SENSITIVE ACTION CONFIRMATION */}
      <AdminSensitiveActionModal
        request={sensitiveRequest}
        lang={guideLang}
        busy={Boolean(sensitiveRequest && togglingOptionId !== null)}
        onClose={() => setSensitiveRequest(null)}
      />

      {/* MODAL 5: DEDICATED PER-OPTION PREVIEW PAGE */}
      {previewTarget && (
        <div
          onClick={() => setPreviewTarget(null)}
          className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto custom-scrollbar"
          >
            <AdminOptionPreviewPage
              lang={guideLang}
              liveOption={
                previewTarget.option
                  ? allOptions.find((o) => o.id === previewTarget.option!.id) || previewTarget.option
                  : null
              }
              sectionId={previewTarget.panel?.id}
              sectionLabel={previewTarget.panel?.label}
              sectionSubtitle={previewTarget.panel?.subtitle}
              systemConfig={
                systemConfig ||
                ({
                  appName: 'NEXUS CHAT PRO',
                  maintenanceMode: false,
                } as SystemConfig)
              }
              branding={branding}
              splashConfig={splashConfig}
              animationConfig={animationConfig}
              freeChatConfig={freeChatConfig}
              screenTimeConfig={screenTimeConfig}
              sleepModeConfig={sleepModeConfig}
              petSystemConfig={petSystemConfig}
              canToggle={Boolean(previewTarget.option?.toggleable && canEditCategories)}
              toggling={Boolean(previewTarget.option && togglingOptionId === previewTarget.option.id)}
              onToggleLive={() => previewTarget.option && handleToggleItem(previewTarget.option)}
              onOpenFullSection={(secId) => {
                setPreviewTarget(null);
                onOpenAdminSection(secId, previewTarget.categoryId);
              }}
              onClose={() => setPreviewTarget(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
