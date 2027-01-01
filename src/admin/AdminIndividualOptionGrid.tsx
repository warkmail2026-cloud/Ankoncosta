import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FolderCog,
  Grid3X3,
  Info,
  Layers,
  Loader2,
  Power,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { clearAdminDraft, loadAdminDraft, saveAdminDraft } from './adminDraftStore';
import type {
  AdminCategoryHubConfig,
  AdminDiscoveryReport,
  AdminSectionId,
  AppAnimationConfig,
  AppBrandingConfig,
  DiscoveredOptionItem,
  DiscoveredOptionStatus,
  FeatureFlagsConfig,
  FreeChatGlobalConfig,
  PetSystemConfig,
  PetXpConfig,
  ScreenTimeGlobalConfig,
  SleepModeGlobalConfig,
  SplashScreenConfig,
  SystemConfig,
} from '../types';
import { AdminOptionPreviewPage } from './AdminOptionPreviewPage';
import { useBackOverlay } from '../contexts/NavigationContext';
import { ADMIN_BOX_CATEGORIES } from './adminCategoryRegistry';
import { AdminCategoryLogo } from './AdminCategoryLogo';
import {
  expandSmartSearchTokens,
  isSensitiveLiveOption,
  type AdminGuideLang,
} from './adminGuideKnowledge';
import {
  AdminSensitiveActionModal,
  GuideLangToggle,
  type SensitiveActionRequest,
} from './AdminSmartGuideModal';
import type { AdminNavPanelItem } from './AdminCategoryBoxDashboard';
import {
  buildIndividualAdminBoxes,
  type IndividualAdminBoxItem,
  type IndividualOptionTypeTag,
} from './adminIndividualOptionIndex';

type SortMode = 'category' | 'name_asc' | 'name_desc' | 'status_active' | 'switches_first';
type ViewLayoutMode = 'grouped' | 'flat';
type StatusFilter = 'all' | 'active' | 'off' | 'setup';

const PINNED_BOXES_KEY = 'cwf_admin_pinned_boxes_v1';
const RECENT_BOXES_KEY = 'cwf_admin_recent_boxes_v1';

function loadStringArrayStorage(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveStringArrayStorage(key: string, items: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage limits
  }
}

interface EditableFieldDef {
  target: 'system' | 'screen_time' | 'sleep_mode' | 'pet_xp';
  key: string;
  inputType: 'number' | 'text' | 'time';
  labelBn: string;
  labelEn: string;
  min?: number;
  max?: number;
  unit?: string;
}

const EDITABLE_FIELD_MAP: Record<string, EditableFieldDef> = {
  'system:maxUploadSizeMb': {
    target: 'system',
    key: 'maxUploadSizeMb',
    inputType: 'number',
    labelBn: 'সর্বোচ্চ ফাইল আপলোড সাইজ',
    labelEn: 'Max Upload Size',
    min: 1,
    max: 500,
    unit: 'MB',
  },
  'system:messageRetentionDays': {
    target: 'system',
    key: 'messageRetentionDays',
    inputType: 'number',
    labelBn: 'মেসেজ সংরক্ষণের দিন (0 = আজীবন)',
    labelEn: 'Message Retention (0 = forever)',
    min: 0,
    max: 3650,
    unit: 'days',
  },
  'system:adminSessionTimeoutMin': {
    target: 'system',
    key: 'adminSessionTimeoutMin',
    inputType: 'number',
    labelBn: 'অ্যাডমিন সেশন টাইমআউট',
    labelEn: 'Admin Session Timeout',
    min: 5,
    max: 1440,
    unit: 'min',
  },
  'system:passwordMinLength': {
    target: 'system',
    key: 'passwordMinLength',
    inputType: 'number',
    labelBn: 'পাসওয়ার্ডের সর্বনিম্ন দৈর্ঘ্য',
    labelEn: 'Minimum Password Length',
    min: 6,
    max: 64,
    unit: 'chars',
  },
  'system:publicBackendUrl': {
    target: 'system',
    key: 'publicBackendUrl',
    inputType: 'text',
    labelBn: 'পাবলিক ব্যাকএন্ড URL',
    labelEn: 'Public Backend URL',
  },
  'screen_time:defaultDailyLimitMinutes': {
    target: 'screen_time',
    key: 'defaultDailyLimitMinutes',
    inputType: 'number',
    labelBn: 'ডিফল্ট দৈনিক স্ক্রিন টাইম সীমা',
    labelEn: 'Default Daily Screen Time Limit',
    min: 5,
    max: 1440,
    unit: 'min',
  },
  'screen_time:minAllowedMinutes': {
    target: 'screen_time',
    key: 'minAllowedMinutes',
    inputType: 'number',
    labelBn: 'সর্বনিম্ন অনুমোদিত সময়',
    labelEn: 'Minimum Allowed Duration',
    min: 5,
    max: 240,
    unit: 'min',
  },
  'screen_time:maxAllowedMinutes': {
    target: 'screen_time',
    key: 'maxAllowedMinutes',
    inputType: 'number',
    labelBn: 'সর্বোচ্চ অনুমোদিত সময়',
    labelEn: 'Maximum Allowed Duration',
    min: 15,
    max: 1440,
    unit: 'min',
  },
  'screen_time:warningBeforeMinutes': {
    target: 'screen_time',
    key: 'warningBeforeMinutes',
    inputType: 'number',
    labelBn: 'লগআউটের কত মিনিট আগে সতর্কবার্তা দেখাবে',
    labelEn: 'Warning Lead Time',
    min: 1,
    max: 60,
    unit: 'min',
  },
  'screen_time:timezone': {
    target: 'screen_time',
    key: 'timezone',
    inputType: 'text',
    labelBn: 'দৈনিক রিসেট টাইমজোন (যেমন Asia/Dhaka)',
    labelEn: 'Daily Reset Timezone',
  },
  'sleep_mode:defaultBedtime': {
    target: 'sleep_mode',
    key: 'defaultBedtime',
    inputType: 'time',
    labelBn: 'ডিফল্ট বেডটাইম (ঘুমানোর সময়)',
    labelEn: 'Default Bedtime',
  },
  'sleep_mode:defaultWakeTime': {
    target: 'sleep_mode',
    key: 'defaultWakeTime',
    inputType: 'time',
    labelBn: 'ডিফল্ট ওয়েক-আপ (জেগে ওঠার সময়)',
    labelEn: 'Default Wake-Up Time',
  },
  'pet_xp:messageXp': {
    target: 'pet_xp',
    key: 'messageXp',
    inputType: 'number',
    labelBn: 'প্রতি যোগ্য চ্যাট মেসেজে XP',
    labelEn: 'Eligible Message XP',
    min: 0,
    max: 20,
    unit: 'XP',
  },
  'pet_xp:replyBonusXp': {
    target: 'pet_xp',
    key: 'replyBonusXp',
    inputType: 'number',
    labelBn: 'অর্থবহ রিপ্লাই বোনাস XP',
    labelEn: 'Meaningful Reply Bonus XP',
    min: 0,
    max: 20,
    unit: 'XP',
  },
  'pet_xp:twoWayBonusXp': {
    target: 'pet_xp',
    key: 'twoWayBonusXp',
    inputType: 'number',
    labelBn: 'টু-ওয়ে কথোপকথন বোনাস XP',
    labelEn: 'Two-Way Conversation Bonus XP',
    min: 0,
    max: 25,
    unit: 'XP',
  },
  'pet_xp:firstFriendBonusXp': {
    target: 'pet_xp',
    key: 'firstFriendBonusXp',
    inputType: 'number',
    labelBn: 'নতুন বন্ধুর সাথে প্রথম চ্যাট বোনাস XP',
    labelEn: 'First New Friend Chat Bonus XP',
    min: 0,
    max: 30,
    unit: 'XP',
  },
  'pet_xp:dailyChatBonusXp': {
    target: 'pet_xp',
    key: 'dailyChatBonusXp',
    inputType: 'number',
    labelBn: 'দৈনিক চ্যাট অ্যাক্টিভিটি বোনাস XP',
    labelEn: 'Daily Chat Activity Bonus XP',
    min: 0,
    max: 30,
    unit: 'XP',
  },
  'pet_xp:minMessageLength': {
    target: 'pet_xp',
    key: 'minMessageLength',
    inputType: 'number',
    labelBn: 'XP পেতে সর্বনিম্ন মেসেজ দৈর্ঘ্য',
    labelEn: 'Min Message Length',
    min: 1,
    max: 50,
    unit: 'chars',
  },
  'pet_xp:chatXpCooldownSec': {
    target: 'pet_xp',
    key: 'chatXpCooldownSec',
    inputType: 'number',
    labelBn: 'চ্যাট XP কুলডাউন সময়',
    labelEn: 'Chat XP Cooldown',
    min: 2,
    max: 300,
    unit: 'sec',
  },
  'pet_xp:duplicateWindowSec': {
    target: 'pet_xp',
    key: 'duplicateWindowSec',
    inputType: 'number',
    labelBn: 'একই মেসেজ পুনরাবৃত্তি ব্লক সময়',
    labelEn: 'Duplicate Message Window',
    min: 10,
    max: 3600,
    unit: 'sec',
  },
  'pet_xp:burstWindowSec': {
    target: 'pet_xp',
    key: 'burstWindowSec',
    inputType: 'number',
    labelBn: 'দ্রুত স্প্যাম বার্স্ট শনাক্তকরণ সময়',
    labelEn: 'Burst Detection Window',
    min: 5,
    max: 120,
    unit: 'sec',
  },
  'pet_xp:burstMaxMessages': {
    target: 'pet_xp',
    key: 'burstMaxMessages',
    inputType: 'number',
    labelBn: 'বার্স্ট উইন্ডোতে সর্বোচ্চ মেসেজ সংখ্যা',
    labelEn: 'Max Burst Messages',
    min: 2,
    max: 30,
    unit: 'msgs',
  },
  'pet_xp:touchXp': {
    target: 'pet_xp',
    key: 'touchXp',
    inputType: 'number',
    labelBn: 'সাধারণ স্পর্শে XP পুরস্কার',
    labelEn: 'Normal Touch XP',
    min: 0,
    max: 50,
    unit: 'XP',
  },
  'pet_xp:feedXp': {
    target: 'pet_xp',
    key: 'feedXp',
    inputType: 'number',
    labelBn: 'দৈনিক পেট কেয়ার (খাওয়ানো) XP',
    labelEn: 'Daily Pet Care XP',
    min: 0,
    max: 100,
    unit: 'XP',
  },
  'pet_xp:dailyLoginXp': {
    target: 'pet_xp',
    key: 'dailyLoginXp',
    inputType: 'number',
    labelBn: 'দৈনিক লগইন XP পুরস্কার',
    labelEn: 'Daily Login XP',
    min: 0,
    max: 100,
    unit: 'XP',
  },
  'pet_xp:dailyMissionXp': {
    target: 'pet_xp',
    key: 'dailyMissionXp',
    inputType: 'number',
    labelBn: 'দৈনিক মিশন XP পুরস্কার',
    labelEn: 'Daily Mission XP',
    min: 0,
    max: 200,
    unit: 'XP',
  },
  'pet_xp:achievementXp': {
    target: 'pet_xp',
    key: 'achievementXp',
    inputType: 'number',
    labelBn: 'অ্যাচিভমেন্ট XP পুরস্কার',
    labelEn: 'Achievement XP',
    min: 0,
    max: 300,
    unit: 'XP',
  },
  'pet_xp:xpCooldownSec': {
    target: 'pet_xp',
    key: 'xpCooldownSec',
    inputType: 'number',
    labelBn: 'অ্যান্টি-স্প্যাম কুলডাউন সময়',
    labelEn: 'Anti-Spam Cooldown',
    min: 1,
    max: 300,
    unit: 'sec',
  },
  'pet_xp:dailyXpLimit': {
    target: 'pet_xp',
    key: 'dailyXpLimit',
    inputType: 'number',
    labelBn: 'দৈনিক সর্বোচ্চ XP সীমা',
    labelEn: 'Daily XP Limit',
    min: 10,
    max: 5000,
    unit: 'XP',
  },
};

const STATUS_DOT: Record<DiscoveredOptionStatus, string> = {
  active: 'bg-[#25D366]',
  inactive: 'bg-[#8696A0]',
  disabled: 'bg-rose-400',
  hidden: 'bg-amber-400',
  restricted: 'bg-slate-400',
  broken: 'bg-amber-400',
};

const STATUS_TEXT: Record<DiscoveredOptionStatus, { en: string; bn: string; cls: string }> = {
  active: { en: 'Active', bn: 'চালু', cls: 'text-[#25D366]' },
  inactive: { en: 'Inactive', bn: 'নিষ্ক্রিয়', cls: 'text-[#8696A0]' },
  disabled: { en: 'Off', bn: 'বন্ধ', cls: 'text-rose-400' },
  hidden: { en: 'Hidden', bn: 'লুকানো', cls: 'text-amber-300' },
  restricted: { en: 'Restricted', bn: 'সীমিত', cls: 'text-slate-300' },
  broken: { en: 'Setup', bn: 'সেটআপ', cls: 'text-amber-300' },
};

const TYPE_CHIPS: Array<{ id: 'all' | IndividualOptionTypeTag; en: string; bn: string }> = [
  { id: 'all', en: 'All', bn: 'সব' },
  { id: 'switch', en: 'Live Switches', bn: 'লাইভ সুইচ' },
  { id: 'panel', en: 'Admin Panels', bn: 'প্যানেল' },
  { id: 'feature', en: 'Features', bn: 'ফিচার' },
  { id: 'ai', en: 'AI Modules', bn: 'AI মডিউল' },
  { id: 'game', en: 'Games', bn: 'গেমস' },
  { id: 'expansion', en: 'Expansion', bn: 'এক্সপানশন' },
  { id: 'config', en: 'Configs', bn: 'কনফিগ' },
  { id: 'user_screen', en: 'User Screens', bn: 'ইউজার স্ক্রিন' },
];

interface AdminIndividualOptionGridProps {
  navItems: AdminNavPanelItem[];
  allOptions: DiscoveredOptionItem[];
  report: AdminDiscoveryReport;
  hubConfig: AdminCategoryHubConfig;
  systemConfig: SystemConfig;
  branding?: AppBrandingConfig;
  splashConfig?: SplashScreenConfig;
  animationConfig?: AppAnimationConfig;
  featureFlags?: FeatureFlagsConfig;
  freeChatConfig?: FreeChatGlobalConfig;
  screenTimeConfig?: ScreenTimeGlobalConfig;
  sleepModeConfig?: SleepModeGlobalConfig;
  petSystemConfig?: PetSystemConfig;
  externalCategoryId?: string | null;
  onExternalCategoryChange?: (categoryId: string | null) => void;
  canManageSettings: boolean;
  canManageFeatures: boolean;
  lang: AdminGuideLang;
  onChangeLang: (lang: AdminGuideLang) => void;
  onToggleOption: (option: DiscoveredOptionItem, nextEnabled: boolean) => Promise<void>;
  onSaveSystemConfig?: (next: SystemConfig) => Promise<void>;
  onUpdateSystemConfigLocal?: (next: SystemConfig) => void;
  onSaveScreenTimeConfig?: (patch: Partial<ScreenTimeGlobalConfig>) => Promise<void>;
  onSaveSleepModeConfig?: (patch: Partial<SleepModeGlobalConfig>) => Promise<void>;
  onSavePetSystemConfig?: (next: PetSystemConfig) => Promise<void>;
  onOpenAdminSection: (sectionId: AdminSectionId) => void;
  onOpenCategoryManager?: () => void;
  onScrollToTop?: () => void;
  onFocusModeChange?: (active: boolean) => void;
}

export const AdminIndividualOptionGrid: React.FC<AdminIndividualOptionGridProps> = ({
  navItems,
  allOptions,
  report,
  hubConfig,
  systemConfig,
  branding,
  splashConfig,
  animationConfig,
  featureFlags,
  freeChatConfig,
  screenTimeConfig,
  sleepModeConfig,
  petSystemConfig,
  externalCategoryId,
  onExternalCategoryChange,
  canManageSettings,
  canManageFeatures,
  lang,
  onChangeLang,
  onToggleOption,
  onSaveSystemConfig,
  onUpdateSystemConfigLocal,
  onSaveScreenTimeConfig,
  onSaveSleepModeConfig,
  onSavePetSystemConfig,
  onOpenAdminSection,
  onOpenCategoryManager,
  onScrollToTop,
  onFocusModeChange,
}) => {
  const isBn = lang === 'bn';
  const canEdit = canManageSettings || canManageFeatures;

  const [query, setQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(externalCategoryId || 'all');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<'all' | IndividualOptionTypeTag>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('category');
  const [layoutMode, setLayoutMode] = useState<ViewLayoutMode>('grouped');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadStringArrayStorage(PINNED_BOXES_KEY));
  const [recentIds, setRecentIds] = useState<string[]>(() => loadStringArrayStorage(RECENT_BOXES_KEY));

  const [activeBox, setActiveBox] = useState<IndividualAdminBoxItem | null>(null);
  const [detailTab, setDetailTab] = useState<'guide' | 'preview'>('guide');
  const [pressedBoxId, setPressedBoxId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [inlineDraftValue, setInlineDraftValue] = useState('');
  const [savingInline, setSavingInline] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; error?: boolean } | null>(null);
  const [sensitiveReq, setSensitiveReq] = useState<SensitiveActionRequest | null>(null);

  const savedGridScrollTopRef = useRef<number | null>(null);
  const wasBoxOpenRef = useRef(false);
  const isBoxOpen = Boolean(activeBox);

  useBackOverlay(isBoxOpen, () => setActiveBox(null), 'admin-individual-option-sheet');

  useEffect(() => {
    setSelectedCategoryId(externalCategoryId || 'all');
    setSelectedSubcategory('ALL');
  }, [externalCategoryId]);

  useEffect(() => {
    onFocusModeChange?.(isBoxOpen);
  }, [isBoxOpen, onFocusModeChange]);

  useEffect(() => {
    return () => {
      onFocusModeChange?.(false);
    };
  }, [onFocusModeChange]);

  // Only scroll to top when explicitly opening a detail sheet (not on re-renders,
  // filter/category/search changes, or Firebase updates). Restore the exact saved
  // scrollTop when closing back to the option grid.
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('[data-admin-scroll-container="true"]');
    if (isBoxOpen && !wasBoxOpenRef.current) {
      wasBoxOpenRef.current = true;
      if (scroller) {
        const raf = window.requestAnimationFrame(() => {
          scroller.scrollTop = 0;
        });
        return () => window.cancelAnimationFrame(raf);
      }
      return;
    }
    if (!isBoxOpen && wasBoxOpenRef.current) {
      wasBoxOpenRef.current = false;
      const restoreTo = savedGridScrollTopRef.current;
      savedGridScrollTopRef.current = null;
      if (scroller && restoreTo !== null) {
        const raf = window.requestAnimationFrame(() => {
          scroller.scrollTop = restoreTo;
        });
        return () => window.cancelAnimationFrame(raf);
      }
    }
  }, [isBoxOpen]);

  const handleCategoryFilterChange = (nextVal: string) => {
    setSelectedCategoryId(nextVal);
    setSelectedSubcategory('ALL');
    onExternalCategoryChange?.(nextVal === 'all' ? null : nextVal);
  };

  const togglePinBox = (boxId: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(boxId) ? prev.filter((id) => id !== boxId) : [boxId, ...prev].slice(0, 16);
      saveStringArrayStorage(PINNED_BOXES_KEY, next);
      return next;
    });
  };

  const recordRecentBox = (boxId: string) => {
    setRecentIds((prev) => {
      const next = [boxId, ...prev.filter((id) => id !== boxId)].slice(0, 6);
      saveStringArrayStorage(RECENT_BOXES_KEY, next);
      return next;
    });
  };

  const showToast = (msg: string, error = false) => {
    setFeedback({ msg, error });
    window.setTimeout(() => {
      setFeedback((cur) => (cur?.msg === msg ? null : cur));
    }, 3200);
  };

  // Build deduplicated array: ONE ADMIN OPTION = ONE SEPARATE BOX
  const allBoxes = useMemo(
    () => buildIndividualAdminBoxes(navItems, allOptions, hubConfig),
    [navItems, allOptions, hubConfig]
  );

  // Sync activeBox state if underlying option updated live after a Firestore toggle
  useEffect(() => {
    if (!activeBox) return;
    const fresh = allBoxes.find((b) => b.id === activeBox.id);
    if (
      fresh &&
      (fresh.enabledValue !== activeBox.enabledValue ||
        fresh.status !== activeBox.status ||
        fresh.shortEn !== activeBox.shortEn)
    ) {
      setActiveBox(fresh);
    }
  }, [allBoxes, activeBox]);

  // Seed inline editor input when opening any editable field box (restoring unsaved draft if any)
  useEffect(() => {
    if (!activeBox) {
      setInlineDraftValue('');
      return;
    }
    const def = EDITABLE_FIELD_MAP[activeBox.id];
    if (!def) {
      setInlineDraftValue('');
      return;
    }
    const savedDraft = loadAdminDraft<string>(`opt:${activeBox.id}`);
    if (typeof savedDraft === 'string') {
      setInlineDraftValue(savedDraft);
      return;
    }
    let val: unknown;
    if (def.target === 'system') {
      val = systemConfig[def.key as keyof SystemConfig];
    } else if (def.target === 'screen_time') {
      val = screenTimeConfig?.[def.key as keyof ScreenTimeGlobalConfig];
    } else if (def.target === 'sleep_mode') {
      val = sleepModeConfig?.[def.key as keyof SleepModeGlobalConfig];
    } else if (def.target === 'pet_xp') {
      val = petSystemConfig?.xpConfig?.[def.key as keyof PetXpConfig];
    }
    setInlineDraftValue(val === undefined || val === null ? '' : String(val));
  }, [activeBox, systemConfig, screenTimeConfig, sleepModeConfig, petSystemConfig]);

  const categoryOrderMap = useMemo(() => {
    const m = new Map<string, number>();
    ADMIN_BOX_CATEGORIES.forEach((c, idx) => m.set(c.id, idx));
    return m;
  }, []);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of allBoxes) {
      map.set(b.categoryId, (map.get(b.categoryId) || 0) + 1);
    }
    return map;
  }, [allBoxes]);

  const categoryOptions = useMemo(() => {
    const list: Array<{ id: string; title: string; count: number }> = [];
    const seenTitles = new Set<string>();
    for (const cat of ADMIN_BOX_CATEGORIES) {
      const ov = hubConfig.categoryOverrides?.[cat.id];
      const count = categoryCounts.get(cat.id) || 0;
      const title = (ov?.name || (isBn ? cat.titleBn : cat.title)).trim();
      const norm = title.toLowerCase();
      if (count > 0 && !seenTitles.has(norm)) {
        seenTitles.add(norm);
        list.push({ id: cat.id, title, count });
      }
    }
    for (const cc of hubConfig.customCategories || []) {
      const count = categoryCounts.get(cc.id) || 0;
      const title = cc.name.trim();
      const norm = title.toLowerCase();
      if (count > 0 && !seenTitles.has(norm)) {
        seenTitles.add(norm);
        list.push({ id: cc.id, title, count });
      }
    }
    return list;
  }, [hubConfig, categoryCounts, isBn]);

  const typeCounts = useMemo(() => {
    const map: Record<string, number> = { all: allBoxes.length };
    for (const b of allBoxes) {
      map[b.typeTag] = (map[b.typeTag] || 0) + 1;
    }
    return map;
  }, [allBoxes]);

  const filteredBoxes = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const expandedTokens = trimmed ? expandSmartSearchTokens(trimmed) : [];

    const matched = allBoxes.filter((b) => {
      if (selectedCategoryId !== 'all' && b.categoryId !== selectedCategoryId) return false;
      if (typeFilter !== 'all' && b.typeTag !== typeFilter) return false;
      if (statusFilter === 'active' && b.status !== 'active') return false;
      if (
        statusFilter === 'off' &&
        b.status !== 'disabled' &&
        b.status !== 'inactive' &&
        b.status !== 'hidden'
      ) {
        return false;
      }
      if (statusFilter === 'setup' && b.status !== 'broken' && b.status !== 'restricted') {
        return false;
      }
      if (!trimmed) return true;
      if (b.searchText.includes(trimmed)) return true;
      return expandedTokens.some((tok) => tok.length >= 2 && b.searchText.includes(tok));
    });

    const sorted = [...matched].sort((a, b) => {
      if (sortMode === 'name_asc') return a.title.localeCompare(b.title);
      if (sortMode === 'name_desc') return b.title.localeCompare(a.title);
      if (sortMode === 'status_active') {
        const score = (s: DiscoveredOptionStatus) => (s === 'active' ? 0 : s === 'broken' ? 1 : 2);
        return score(a.status) - score(b.status) || a.title.localeCompare(b.title);
      }
      if (sortMode === 'switches_first') {
        const aSw = a.toggleable ? 0 : a.kind === 'panel' ? 1 : 2;
        const bSw = b.toggleable ? 0 : b.kind === 'panel' ? 1 : 2;
        return aSw - bSw || a.title.localeCompare(b.title);
      }
      const orderA = categoryOrderMap.get(a.categoryId) ?? 999;
      const orderB = categoryOrderMap.get(b.categoryId) ?? 999;
      if (orderA !== orderB) return orderA - orderB;
      const catCmp = a.categoryTitle.localeCompare(b.categoryTitle);
      if (catCmp !== 0) return catCmp;
      if (a.kind !== b.kind) return a.kind === 'panel' ? -1 : 1;
      return a.title.localeCompare(b.title);
    });

    return sorted;
  }, [allBoxes, query, selectedCategoryId, typeFilter, statusFilter, sortMode, categoryOrderMap]);

  const groupedSections = useMemo(() => {
    const map = new Map<string, { id: string; title: string; items: IndividualAdminBoxItem[] }>();
    for (const b of filteredBoxes) {
      const existing = map.get(b.categoryId);
      if (existing) {
        existing.items.push(b);
      } else {
        map.set(b.categoryId, { id: b.categoryId, title: b.categoryTitle, items: [b] });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const oa = categoryOrderMap.get(a.id) ?? 999;
      const ob = categoryOrderMap.get(b.id) ?? 999;
      if (oa !== ob) return oa - ob;
      return a.title.localeCompare(b.title);
    });
  }, [filteredBoxes, categoryOrderMap]);

  const pinnedBoxes = useMemo(() => {
    const byId = new Map(allBoxes.map((b) => [b.id, b]));
    return pinnedIds.map((id) => byId.get(id)).filter((b): b is IndividualAdminBoxItem => Boolean(b));
  }, [allBoxes, pinnedIds]);

  const recentBoxes = useMemo(() => {
    const byId = new Map(allBoxes.map((b) => [b.id, b]));
    return recentIds.map((id) => byId.get(id)).filter((b): b is IndividualAdminBoxItem => Boolean(b));
  }, [allBoxes, recentIds]);

  const performToggle = async (opt: DiscoveredOptionItem, nextVal: boolean) => {
    setTogglingId(opt.id);
    try {
      await onToggleOption(opt, nextVal);
      showToast(
        isBn
          ? `"${opt.label}" ${nextVal ? 'চালু (ON)' : 'বন্ধ (OFF)'} করা হয়েছে।`
          : `"${opt.label}" turned ${nextVal ? 'ON' : 'OFF'}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update setting.', true);
    } finally {
      setTogglingId(null);
    }
  };

  const requestToggle = (opt: DiscoveredOptionItem) => {
    if (!canEdit || !opt.toggleable || togglingId === opt.id) return;
    const nextVal = !opt.enabledValue;
    if (isSensitiveLiveOption(opt)) {
      setSensitiveReq({
        titleBn: `"${opt.label}" ${nextVal ? 'চালু (ON)' : 'বন্ধ (OFF)'} করবেন?`,
        titleEn: `Turn "${opt.label}" ${nextVal ? 'ON' : 'OFF'}?`,
        targetLabel: `${opt.label} → ${nextVal ? 'ON' : 'OFF'}`,
        descriptionBn: `আপনি "${opt.label}" ${nextVal ? 'চালু' : 'বন্ধ'} করতে যাচ্ছেন।`,
        descriptionEn: `You are about to turn "${opt.label}" ${nextVal ? 'ON' : 'OFF'}.`,
        warningBn: 'এটি একটি গুরুত্বপূর্ণ সিস্টেম সেটিংস যা সাথে সাথে কার্যকর হবে।',
        warningEn: 'This affects live platform behavior immediately.',
        sourcePath: opt.sourcePath,
        severity: 'high',
        onConfirm: async () => {
          await performToggle(opt, nextVal);
        },
      });
      return;
    }
    void performToggle(opt, nextVal);
  };

  const handleSaveInlineField = async (def: EditableFieldDef) => {
    if (!canManageSettings || savingInline) return;
    setSavingInline(true);
    try {
      const parsedVal =
        def.inputType === 'number'
          ? Math.max(def.min ?? 0, Math.min(def.max ?? 999999, Number(inlineDraftValue) || 0))
          : inlineDraftValue.trim();

      if (def.target === 'system') {
        const nextSys: SystemConfig = { ...systemConfig, [def.key]: parsedVal };
        onUpdateSystemConfigLocal?.(nextSys);
        if (onSaveSystemConfig) {
          await onSaveSystemConfig(nextSys);
        }
      } else if (def.target === 'screen_time' && onSaveScreenTimeConfig) {
        await onSaveScreenTimeConfig({ [def.key]: parsedVal } as Partial<ScreenTimeGlobalConfig>);
      } else if (def.target === 'sleep_mode' && onSaveSleepModeConfig) {
        await onSaveSleepModeConfig({ [def.key]: parsedVal } as Partial<SleepModeGlobalConfig>);
      } else if (def.target === 'pet_xp' && petSystemConfig && onSavePetSystemConfig) {
        const nextXp = { ...(petSystemConfig.xpConfig || {}), [def.key]: parsedVal };
        await onSavePetSystemConfig({ ...petSystemConfig, xpConfig: nextXp as PetXpConfig });
      }
      clearAdminDraft(`opt:${activeBox?.id || ''}`);
      showToast(isBn ? 'সেটিংস সফলভাবে সেভ হয়েছে।' : 'Setting saved to Firestore.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save setting.', true);
    } finally {
      setSavingInline(false);
    }
  };

  const hasActiveFilters =
    query.trim().length > 0 || selectedCategoryId !== 'all' || typeFilter !== 'all' || statusFilter !== 'all';

  const handleBoxClick = (box: IndividualAdminBoxItem, initialTab: 'guide' | 'preview' = 'guide') => {
    const scroller = document.querySelector<HTMLElement>('[data-admin-scroll-container="true"]');
    if (scroller && !activeBox) {
      savedGridScrollTopRef.current = scroller.scrollTop;
    }
    setPressedBoxId(box.id);
    window.setTimeout(() => {
      setPressedBoxId((cur) => (cur === box.id ? null : cur));
    }, 180);
    recordRecentBox(box.id);
    setDetailTab(initialTab);
    setActiveBox(box);
  };

  const renderBoxCard = (box: IndividualAdminBoxItem) => {
    const Icon = box.icon;
    const st = STATUS_TEXT[box.status];
    const isPressed = pressedBoxId === box.id;
    const isPinned = pinnedIds.includes(box.id);
    return (
      <div
        key={box.id}
        role="button"
        tabIndex={0}
        onClick={() => handleBoxClick(box)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleBoxClick(box);
          }
        }}
        className={`group cursor-pointer text-left w-full rounded-2xl border p-3 flex flex-col justify-between gap-2 transition-all duration-150 ease-out hover:-translate-y-0.5 hover:shadow-[0_6px_20px_-8px_rgba(37,211,102,0.28)] active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]/60 ${
          isPressed
            ? 'bg-[#192832] border-[#25D366] scale-[0.97]'
            : 'bg-[#111B21] hover:bg-[#16232B] border-[#22303A] hover:border-[#25D366]/55'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <span
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${box.iconToneClass}`}
          >
            <Icon className="w-4.5 h-4.5" />
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {typeof box.badge === 'number' && box.badge > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9.5px] font-bold tabular-nums leading-none">
                {box.badge > 99 ? '99+' : box.badge}
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleBoxClick(box, 'preview');
              }}
              aria-label={isBn ? `${box.title} প্রিভিউ পেজ` : `Open preview page for ${box.title}`}
              title={isBn ? 'অপশন প্রিভিউ পেজ দেখুন' : 'Option Preview Page'}
              className="p-1 rounded-lg text-[#8696A0] hover:text-[#25D366] hover:bg-[#25D366]/15 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePinBox(box.id);
              }}
              aria-label={isPinned ? 'Unpin option' : 'Pin to favorites'}
              title={isPinned ? (isBn ? 'ফেভারিট থেকে সরান' : 'Unpin') : (isBn ? 'ফেভারিটে পিন করুন' : 'Pin to quick access')}
              className={`p-1 rounded-lg transition-colors ${
                isPinned
                  ? 'text-amber-300 bg-amber-500/15'
                  : 'text-[#667781] opacity-75 hover:opacity-100 hover:text-amber-300'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-300' : ''}`} />
            </button>
            <span
              className={`w-2 h-2 rounded-full ${STATUS_DOT[box.status]}`}
              title={isBn ? st.bn : st.en}
            />
          </div>
        </div>

        <div className="min-w-0 space-y-1">
          <p className="text-[12.5px] font-semibold text-[#E9EDEF] leading-snug line-clamp-2 group-hover:text-white">
            {box.title}
          </p>
          <p className="text-[10.5px] text-[#8696A0] leading-snug line-clamp-2">
            {isBn ? box.shortBn : box.shortEn}
          </p>
        </div>

        <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[9.5px]">
          <span className="text-[#667781] truncate">
            {isBn ? box.typeLabelBn : box.typeLabelEn}
          </span>
          {box.kind === 'panel' && box.targetAdminSection ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                recordRecentBox(box.id);
                onOpenAdminSection(box.targetAdminSection!);
              }}
              className="px-2 py-0.5 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366] text-[#25D366] hover:text-[#0B141A] font-bold inline-flex items-center gap-0.5 transition-colors shrink-0"
            >
              <span>{isBn ? 'খুলুন' : 'Open'}</span>
              <ArrowRight className="w-2.5 h-2.5" />
            </button>
          ) : (
            <span className={`font-semibold shrink-0 ${st.cls}`}>
              {box.toggleable
                ? box.enabledValue
                  ? 'ON'
                  : 'OFF'
                : isBn
                  ? st.bn
                  : st.en}
            </span>
          )}
        </div>
      </div>
    );
  };

  const activeBoxIndex = useMemo(
    () => (activeBox ? filteredBoxes.findIndex((b) => b.id === activeBox.id) : -1),
    [activeBox, filteredBoxes]
  );

  if (activeBox) {
    const prevBox = activeBoxIndex > 0 ? filteredBoxes[activeBoxIndex - 1] : null;
    const nextBox =
      activeBoxIndex >= 0 && activeBoxIndex + 1 < filteredBoxes.length
        ? filteredBoxes[activeBoxIndex + 1]
        : null;
    return (
      <div className="space-y-4 scroll-mt-4 animate-fade-in">
        {/* Top Back Navigation Bar */}
        <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-3.5 sm:p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveBox(null)}
              aria-label={isBn ? 'সব অপশন বক্সে ফিরুন' : 'Back to all option boxes'}
              className="w-10 h-10 rounded-xl bg-[#19252C] hover:bg-[#22323B] text-[#E9EDEF] flex items-center justify-center shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${activeBox.iconToneClass}`}
            >
              <activeBox.icon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-1.5 py-0.5 rounded bg-[#182229] text-[10px] font-semibold text-[#AEBAC1]">
                  {activeBox.categoryTitle}
                </span>
                <span className={`text-[10px] font-bold ${STATUS_TEXT[activeBox.status].cls}`}>
                  ● {isBn ? STATUS_TEXT[activeBox.status].bn : STATUS_TEXT[activeBox.status].en}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-[#E9EDEF] leading-snug truncate mt-0.5">
                {activeBox.title}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => togglePinBox(activeBox.id)}
              aria-label={pinnedIds.includes(activeBox.id) ? 'Unpin option' : 'Pin option'}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
                pinnedIds.includes(activeBox.id)
                  ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                  : 'bg-[#182229] hover:bg-[#202C33] border-[#2A3942] text-[#AEBAC1]'
              }`}
            >
              <Star className={`w-4 h-4 ${pinnedIds.includes(activeBox.id) ? 'fill-amber-300' : ''}`} />
            </button>
            <GuideLangToggle lang={lang} onChangeLang={onChangeLang} compact />
            <button
              type="button"
              disabled={!prevBox}
              onClick={() => prevBox && setActiveBox(prevBox)}
              aria-label="Previous option"
              className="w-9 h-9 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[#AEBAC1] disabled:opacity-35 flex items-center justify-center"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!nextBox}
              onClick={() => nextBox && setActiveBox(nextBox)}
              aria-label="Next option"
              className="w-9 h-9 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[#AEBAC1] disabled:opacity-35 flex items-center justify-center"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border flex items-center gap-2 ${
              feedback.error
                ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                : 'bg-[#25D366]/10 border-[#25D366]/35 text-emerald-200'
            }`}
          >
            {feedback.error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
            <span>{feedback.msg}</span>
          </div>
        )}

        {/* Mode Switch Tabs: Details & Controls vs Dedicated Preview Page */}
        <div className="flex items-center gap-2 rounded-2xl bg-[#111B21] border border-[#22303A] p-1.5">
          <button
            type="button"
            onClick={() => setDetailTab('guide')}
            className={`flex-1 h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              detailTab === 'guide'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'text-[#AEBAC1] hover:text-white hover:bg-[#182229]'
            }`}
          >
            <Info className="w-3.5 h-3.5" />
            <span>{isBn ? 'বিস্তারিত ও কন্ট্রোল' : 'Details & Controls'}</span>
          </button>
          <button
            type="button"
            onClick={() => setDetailTab('preview')}
            className={`flex-1 h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              detailTab === 'preview'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'text-[#AEBAC1] hover:text-white hover:bg-[#182229]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{isBn ? 'আলাদা প্রিভিউ পেজ' : 'Option Preview Page'}</span>
          </button>
        </div>

        {detailTab === 'preview' ? (
          <AdminOptionPreviewPage
            lang={lang}
            box={activeBox}
            systemConfig={systemConfig}
            branding={branding}
            splashConfig={splashConfig}
            animationConfig={animationConfig}
            featureFlags={featureFlags}
            freeChatConfig={freeChatConfig}
            screenTimeConfig={screenTimeConfig}
            sleepModeConfig={sleepModeConfig}
            petSystemConfig={petSystemConfig}
            canToggle={Boolean(activeBox.rawOption?.toggleable && canEdit)}
            toggling={togglingId === activeBox.id}
            onToggleLive={() => activeBox.rawOption && requestToggle(activeBox.rawOption)}
            onOpenFullSection={(target) => {
              setActiveBox(null);
              onOpenAdminSection(target);
            }}
          />
        ) : (
        <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-4 sm:p-5 space-y-4">
          {activeBox.rawOption?.toggleable && (
            <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
                  <Power className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>{isBn ? 'লাইভ সুইচ কন্ট্রোল' : 'Live Control Switch'}</span>
                </p>
                <p className="text-[11px] text-[#8696A0] mt-0.5">
                  {activeBox.enabledValue
                    ? isBn
                      ? 'এখন চালু (ON) আছে — চাপলে বন্ধ হবে'
                      : 'Currently ON — tap to turn OFF'
                    : isBn
                      ? 'এখন বন্ধ (OFF) আছে — চাপলে চালু হবে'
                      : 'Currently OFF — tap to turn ON'}
                </p>
              </div>
              <button
                type="button"
                disabled={!canEdit || togglingId === activeBox.id}
                onClick={() => activeBox.rawOption && requestToggle(activeBox.rawOption)}
                className={`min-w-[82px] h-10 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 ${
                  activeBox.enabledValue
                    ? 'bg-[#25D366] text-[#0B141A] hover:bg-[#1EBE5D]'
                    : 'bg-[#0B141A] border border-[#2A3942] text-[#AEBAC1] hover:text-white'
                }`}
              >
                {togglingId === activeBox.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : activeBox.enabledValue ? (
                  'ON'
                ) : (
                  'OFF'
                )}
              </button>
            </div>
          )}

          {EDITABLE_FIELD_MAP[activeBox.id] && (() => {
            const def = EDITABLE_FIELD_MAP[activeBox.id];
            return (
              <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-3.5 space-y-2.5">
                <label className="text-xs font-bold text-[#E9EDEF] block">
                  {isBn ? def.labelBn : def.labelEn}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type={def.inputType}
                    value={inlineDraftValue}
                    min={def.min}
                    max={def.max}
                    onChange={(e) => {
                      setInlineDraftValue(e.target.value);
                      saveAdminDraft(`opt:${activeBox.id}`, e.target.value);
                    }}
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-sm text-[#E9EDEF] outline-none"
                  />
                  {def.unit && (
                    <span className="text-xs text-[#8696A0] font-semibold shrink-0">{def.unit}</span>
                  )}
                  <button
                    type="button"
                    disabled={!canManageSettings || savingInline}
                    onClick={() => void handleSaveInlineField(def)}
                    className="h-10 px-3.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    {savingInline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>{isBn ? 'সেভ' : 'Save'}</span>
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-3.5 space-y-2">
            <p className="text-xs font-bold text-[#25D366] flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5" />
              <span>{isBn ? 'সহজ বাংলায় বুঝুন' : 'What this option does'}</span>
            </p>
            <p className="text-[13px] text-[#E9EDEF] leading-relaxed">
              {isBn ? activeBox.guide.whatBn : activeBox.guide.whatEn}
            </p>
            <p className="text-[11.5px] text-[#8696A0] leading-relaxed">
              {isBn ? activeBox.guide.howItWorksBn : activeBox.guide.howItWorksEn}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-emerald-500/[0.07] border border-emerald-500/25 p-3 space-y-1">
              <p className="text-[11px] font-bold text-[#25D366]">
                {isBn ? 'ON করলে কী হবে' : 'When turned ON'}
              </p>
              <p className="text-[11.5px] text-[#D1D7DB] leading-snug">
                {isBn ? activeBox.guide.onEffectBn : activeBox.guide.onEffectEn}
              </p>
            </div>
            <div className="rounded-2xl bg-rose-500/[0.07] border border-rose-500/25 p-3 space-y-1">
              <p className="text-[11px] font-bold text-rose-300">
                {isBn ? 'OFF করলে কী হবে' : 'When turned OFF'}
              </p>
              <p className="text-[11.5px] text-[#D1D7DB] leading-snug">
                {isBn ? activeBox.guide.offEffectBn : activeBox.guide.offEffectEn}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#182229] border border-[#22303A] p-3.5 space-y-2 text-[11.5px] text-[#AEBAC1]">
            <p>
              <strong className="text-[#E9EDEF]">
                {isBn ? 'কখন ব্যবহার করবেন: ' : 'When to use: '}
              </strong>
              {isBn ? activeBox.guide.whenToUseBn : activeBox.guide.whenToUseEn}
            </p>
            <p>
              <strong className="text-[#E9EDEF]">
                {isBn ? 'সহজ উদাহরণ: ' : 'Example: '}
              </strong>
              {isBn ? activeBox.guide.exampleBn : activeBox.guide.exampleEn}
            </p>
          </div>

          {(activeBox.guide.warningBn || activeBox.guide.warningEn) && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-3.5 flex items-start gap-2.5 text-amber-200 text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
              <p className="leading-snug">
                {isBn ? activeBox.guide.warningBn : activeBox.guide.warningEn}
              </p>
            </div>
          )}

          <div className="text-[10.5px] text-[#667781] font-mono break-all px-1">
            {activeBox.sourcePath}
          </div>

          <div className="flex items-center gap-2 pt-1">
            {activeBox.targetAdminSection && (
              <button
                type="button"
                onClick={() => {
                  const target = activeBox.targetAdminSection!;
                  setActiveBox(null);
                  onOpenAdminSection(target);
                }}
                className="flex-1 min-h-[46px] rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>
                  {activeBox.kind === 'panel'
                    ? isBn
                      ? 'প্যানেল খুলুন'
                      : 'Open Full Panel'
                    : isBn
                      ? 'সম্পূর্ণ কন্ট্রোল খুলুন'
                      : 'Open Full Controls'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveBox(null)}
              className={`min-h-[46px] px-4 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#AEBAC1] inline-flex items-center justify-center gap-1.5 ${
                activeBox.targetAdminSection ? '' : 'flex-1'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isBn ? 'পেছনে যান' : 'Back'}</span>
            </button>
          </div>
        </div>
        )}

        <AdminSensitiveActionModal
          request={sensitiveReq}
          lang={lang}
          onClose={() => setSensitiveReq(null)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3.5 scroll-mt-4">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm sm:text-base font-bold text-[#E9EDEF] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#25D366]" />
              <span>
                {isBn ? 'প্রতিটি অ্যাডমিন অপশনের আলাদা বক্স' : 'All Admin Options — Individual Boxes'}
              </span>
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 border border-[#25D366]/35 text-[10.5px] font-bold text-[#25D366] tabular-nums">
              {allBoxes.length} {isBn ? 'টি বক্স' : 'boxes'}
            </span>
          </div>
          <p className="text-[11px] text-[#8696A0]">
            {isBn
              ? `১টি অপশন = ১টি আলাদা বক্স · ${report.duplicateClusters.length === 0 ? 'কোনো ডুপ্লিকেট নেই' : `${report.duplicateClusters.length} ওভারল্যাপ শনাক্ত`} · যেকোনো বক্সে ক্লিক করে সরাসরি সেটিংস ও ব্যাখ্যা দেখুন`
              : `One option = one separate box · Live auto-discovery across panels, switches, games, AI, Screen Time, Sleep Mode & Pet XP`}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <GuideLangToggle lang={lang} onChangeLang={onChangeLang} />
          <div className="inline-flex rounded-xl bg-[#0B141A] border border-[#22303A] p-0.5">
            <button
              type="button"
              onClick={() => setLayoutMode('grouped')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                layoutMode === 'grouped'
                  ? 'bg-[#25D366]/20 text-[#25D366]'
                  : 'text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
              title={isBn ? 'বিভাগ অনুযায়ী সাজিয়ে দেখান' : 'Group by heading'}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{isBn ? 'গ্রুপ' : 'Grouped'}</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('flat')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                layoutMode === 'flat'
                  ? 'bg-[#25D366]/20 text-[#25D366]'
                  : 'text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
              title={isBn ? 'সব বক্স একসাথে দেখান' : 'Flat grid'}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              <span>{isBn ? 'সব বক্স' : 'All'}</span>
            </button>
          </div>
          {onOpenCategoryManager && (
            <button
              type="button"
              onClick={onOpenCategoryManager}
              className="h-8 px-2.5 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[11px] font-semibold text-[#AEBAC1] hover:text-white inline-flex items-center gap-1.5 transition-colors"
            >
              <FolderCog className="w-3.5 h-3.5 text-[#25D366]" />
              <span>{isBn ? 'ক্যাটাগরি' : 'Manage'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {feedback && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border flex items-center gap-2 ${
            feedback.error
              ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
              : 'bg-[#25D366]/10 border-[#25D366]/35 text-emerald-200'
          }`}
        >
          {feedback.error ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <Check className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Search + Category + Status + Sort Controls */}
      <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-3 space-y-2.5">
        <div className="flex flex-col md:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isBn
                  ? 'যেকোনো অপশন বাংলা বা ইংরেজিতে খুঁজুন (যেমন: পেমেন্ট, পেট, স্লিপ, passkey, block)...'
                  : 'Search any option in English or Bangla (e.g., sleep, pet, payment, passkey, block)...'
              }
              className="w-full h-10 pl-9 pr-8 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-xs sm:text-[13px] text-[#E9EDEF] placeholder-[#667781] outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="p-1 rounded-lg text-[#8696A0] hover:text-white absolute right-2 top-1/2 -translate-y-1/2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 md:flex gap-2 shrink-0 w-full md:w-auto">
            <select
              value={selectedCategoryId}
              onChange={(e) => handleCategoryFilterChange(e.target.value)}
              aria-label="Filter by category"
              className="w-full md:w-auto min-w-0 h-10 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-[11px] font-medium text-[#E9EDEF] outline-none"
            >
              <option value="all">
                {isBn ? `সব বিভাগ (${allBoxes.length})` : `All Sections (${allBoxes.length})`}
              </option>
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.count})
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by status"
              className="w-full md:w-auto min-w-0 h-10 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-[11px] font-medium text-[#E9EDEF] outline-none"
            >
              <option value="all">{isBn ? 'সব স্ট্যাটাস' : 'All Status'}</option>
              <option value="active">{isBn ? 'চালু (Active)' : 'Active / ON'}</option>
              <option value="off">{isBn ? 'বন্ধ (Off)' : 'Inactive / OFF'}</option>
              <option value="setup">{isBn ? 'সেটআপ প্রয়োজন' : 'Needs Setup'}</option>
            </select>

            <div className="relative flex items-center xs:col-span-2 sm:col-span-1 min-w-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#8696A0] absolute left-2.5 pointer-events-none hidden sm:block" />
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort options"
                className="w-full min-w-0 h-10 pl-2.5 sm:pl-7 pr-2 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-[11px] font-medium text-[#E9EDEF] outline-none"
              >
                <option value="category">{isBn ? 'বিভাগ অনুযায়ী' : 'By Section'}</option>
                <option value="switches_first">{isBn ? 'লাইভ সুইচ আগে' : 'Switches First'}</option>
                <option value="status_active">{isBn ? 'চালু আগে' : 'Active First'}</option>
                <option value="name_asc">{isBn ? 'নাম (A → Z)' : 'Name (A → Z)'}</option>
                <option value="name_desc">{isBn ? 'নাম (Z → A)' : 'Name (Z → A)'}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Scrollable Type Filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-0.5 no-scrollbar">
          {TYPE_CHIPS.map((chip) => {
            const count = typeCounts[chip.id] || 0;
            if (chip.id !== 'all' && count === 0) return null;
            const active = typeFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setTypeFilter(chip.id)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'bg-[#25D366]/18 border-[#25D366]/55 text-[#25D366]'
                    : 'bg-[#0B141A] border-[#22303A] text-[#AEBAC1] hover:text-white'
                }`}
              >
                {isBn ? chip.bn : chip.en}{' '}
                <span className="opacity-70 tabular-nums">{count}</span>
              </button>
            );
          })}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                handleCategoryFilterChange('all');
                setTypeFilter('all');
                setStatusFilter('all');
              }}
              className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold text-rose-300 hover:bg-rose-500/10"
            >
              {isBn ? 'রিসেট' : 'Reset'}
            </button>
          )}
        </div>
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between px-1 text-[11px] text-[#8696A0]">
        <span>
          {isBn
            ? `${filteredBoxes.length} টি আলাদা অপশন বক্স দেখানো হচ্ছে (মোট ${allBoxes.length})`
            : `Showing ${filteredBoxes.length} of ${allBoxes.length} individual option boxes`}
        </span>
      </div>

      {/* Individual Option Boxes Grid */}
      {filteredBoxes.length === 0 ? (
        <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-[#E9EDEF]">
            {isBn ? 'কোনো অপশন খুঁজে পাওয়া যায়নি' : 'No matching options found'}
          </p>
          <p className="text-xs text-[#8696A0]">
            {isBn
              ? 'অন্য কোনো বাংলা বা ইংরেজি শব্দ দিয়ে চেষ্টা করুন অথবা ফিল্টার রিসেট করুন।'
              : 'Try another English/Bangla keyword or reset your filters.'}
          </p>
        </div>
      ) : layoutMode === 'grouped' && sortMode === 'category' && selectedCategoryId === 'all' && !query.trim() && typeFilter === 'all' && statusFilter === 'all' ? (
        <div className="space-y-3.5">
          {/* Quick-access row for the most-used admin sections */}
          <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-0.5 no-scrollbar">
            {(
              [
                { id: 'users', label: isBn ? 'ইউজার' : 'Users' },
                { id: 'marketplace_admin', label: isBn ? 'মার্কেটপ্লেস' : 'Marketplace' },
                { id: 'plan_payments', label: isBn ? 'পেমেন্ট' : 'Payments' },
                { id: 'maintenance', label: isBn ? 'মেইনটেন্যান্স' : 'Maintenance' },
                { id: 'notifications_admin', label: isBn ? 'নোটিফিকেশন' : 'Notifications' },
                { id: 'app_updates', label: isBn ? 'আপডেট' : 'Updates' },
                { id: 'security_center', label: isBn ? 'সিকিউরিটি' : 'Security' },
                { id: 'nexus_ai_admin', label: isBn ? 'AI অ্যাডমিন' : 'AI Admin' },
                { id: 'screen_time_admin', label: isBn ? 'স্ক্রিন টাইম' : 'Screen Time' },
                { id: 'sleep_mode_admin', label: isBn ? 'স্লিপ মোড' : 'Sleep Mode' },
              ] as Array<{ id: AdminSectionId; label: string }>
            ).map((q) => {
              const target = navItems.find((n) => n.id === q.id);
              if (!target) return null;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onOpenAdminSection(q.id)}
                  className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-[#111B21] hover:bg-[#19262E] border border-[#22303A] hover:border-[#25D366]/55 text-[11px] font-semibold text-[#E9EDEF] transition-colors"
                >
                  <span>{q.label}</span>
                  {typeof target.badge === 'number' && target.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9.5px] font-bold tabular-nums leading-none">
                      {target.badge > 99 ? '99+' : target.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Pinned Favorites (shown whenever admin pinned any option) */}
          {pinnedBoxes.length > 0 && (
            <div className="rounded-2xl bg-[#111B21] border border-amber-500/25 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5 fill-amber-300" />
                  <span>{isBn ? 'পিন করা পছন্দের অপশন' : 'Pinned Shortcuts'}</span>
                </span>
                <span className="text-[10px] text-[#8696A0] tabular-nums">{pinnedBoxes.length}</span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-0.5 no-scrollbar">
                {pinnedBoxes.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      b.kind === 'panel' && b.targetAdminSection
                        ? onOpenAdminSection(b.targetAdminSection)
                        : handleBoxClick(b)
                    }
                    className="shrink-0 h-8 px-3 rounded-xl bg-[#182229] hover:bg-[#202E37] border border-[#2A3942] hover:border-amber-400/50 text-[11px] font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Star className="w-3 h-3 text-amber-300 fill-amber-300 shrink-0" />
                    <span className="truncate max-w-[160px]">{b.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Recently Used */}
          {recentBoxes.length > 0 && pinnedBoxes.length === 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-0.5 no-scrollbar text-[11px]">
              <span className="shrink-0 inline-flex items-center gap-1 text-[#8696A0] font-semibold pr-1">
                <Clock className="w-3 h-3 text-[#25D366]" />
                <span>{isBn ? 'সম্প্রতি:' : 'Recent:'}</span>
              </span>
              {recentBoxes.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() =>
                    b.kind === 'panel' && b.targetAdminSection
                      ? onOpenAdminSection(b.targetAdminSection)
                      : handleBoxClick(b)
                  }
                  className="shrink-0 h-7 px-2.5 rounded-lg bg-[#111B21] hover:bg-[#19262E] border border-[#22303A] text-[#AEBAC1] hover:text-white font-medium transition-colors"
                >
                  {b.title}
                </button>
              ))}
            </div>
          )}

          {/* Informative Bilingual Category Cards */}
          <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
            {groupedSections.map((group) => {
              const alertSum = group.items.reduce((s, it) => s + (it.badge || 0), 0);
              const catMeta = ADMIN_BOX_CATEGORIES.find((c) => c.id === group.id);
              const hasOverride = Boolean(hubConfig.categoryOverrides?.[group.id]?.name);
              const displayTitle = hasOverride
                ? group.title
                : isBn
                  ? catMeta?.titleBn || group.title
                  : catMeta?.title || group.title;
              const displayDesc = isBn
                ? catMeta?.descriptionBn || catMeta?.description || ''
                : catMeta?.description || '';
              const highlights = isBn ? catMeta?.highlightsBn : catMeta?.highlightsEn;
              const panelCount = group.items.filter((i) => i.kind === 'panel').length;
              const switchCount = group.items.filter((i) => i.toggleable).length;

              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => handleCategoryFilterChange(group.id)}
                  className="group relative rounded-2xl bg-[#111B21] hover:bg-[#18252E] border border-[#22303A] hover:border-[#25D366]/60 p-3.5 text-left flex flex-col justify-between gap-2.5 transition-all active:scale-[0.98]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <AdminCategoryLogo categoryId={group.id} size="md" />
                    <div className="flex items-center gap-1.5 shrink-0">
                      {alertSum > 0 && (
                        <span className="animate-badge-pop inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[#EF4444] px-1.5 text-[10px] font-bold leading-none text-white shadow-sm tabular-nums">
                          {alertSum > 99 ? '99+' : alertSum}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-[#667781] group-hover:text-[#25D366] group-hover:translate-x-0.5 transition-all" />
                    </div>
                  </div>

                  <div className="space-y-1 min-w-0">
                    <h3 className="text-[13.5px] font-bold text-[#E9EDEF] group-hover:text-white leading-snug line-clamp-1">
                      {displayTitle}
                    </h3>
                    {displayDesc && (
                      <p className="text-[11px] text-[#8696A0] leading-snug line-clamp-2">
                        {displayDesc}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1 pt-0.5 border-t border-[#1E2B33]">
                    {highlights && highlights.length > 0 && (
                      <p className="text-[10.5px] font-medium text-[#25D366]/90 truncate">
                        {highlights.join(' · ')}
                      </p>
                    )}
                    <p className="text-[10px] text-[#667781] tabular-nums">
                      {isBn
                        ? `${panelCount} প্যানেল · ${switchCount} সুইচ · মোট ${group.items.length}`
                        : `${panelCount} panels · ${switchCount} switches · ${group.items.length} total`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setLayoutMode('flat')}
            className="w-full h-10 rounded-xl bg-[#111B21] hover:bg-[#19262E] border border-[#22303A] hover:border-[#25D366]/55 text-xs font-semibold text-[#25D366] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>
              {isBn
                ? `সব ${allBoxes.length} টি আলাদা অপশন বক্স একসাথে দেখুন`
                : `View all ${allBoxes.length} individual option boxes`}
            </span>
          </button>
        </div>
      ) : layoutMode === 'grouped' && sortMode === 'category' ? (
        <div className="space-y-5">
          {selectedCategoryId !== 'all' && (() => {
            const catMeta = ADMIN_BOX_CATEGORIES.find((c) => c.id === selectedCategoryId);
            const activeGroup = groupedSections[0];
            const items = activeGroup?.items || [];
            const panels = items.filter((b) => b.kind === 'panel');
            const optionItems = items.filter((b) => b.kind !== 'panel');
            const subcategories = Array.from(
              new Set(optionItems.map((i) => i.subcategory).filter(Boolean))
            );
            const visibleOptions =
              selectedSubcategory === 'ALL' || selectedSubcategory === 'PANELS_ONLY'
                ? optionItems
                : optionItems.filter((i) => i.subcategory === selectedSubcategory);

            // Group remaining switches/settings cleanly by subcategory when there are multiple
            const optionSubMap = new Map<string, IndividualAdminBoxItem[]>();
            for (const optItem of visibleOptions) {
              const sub = optItem.subcategory || (isBn ? 'অন্যান্য সেটিংস' : 'General Settings');
              const arr = optionSubMap.get(sub) || [];
              arr.push(optItem);
              optionSubMap.set(sub, arr);
            }
            const optionGroups = Array.from(optionSubMap.entries());

            return (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleCategoryFilterChange('all')}
                        className="h-9 px-3 rounded-xl bg-[#182229] hover:bg-[#202E37] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 shrink-0"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>{isBn ? 'সব ক্যাটাগরি' : 'All Categories'}</span>
                      </button>
                      <AdminCategoryLogo categoryId={selectedCategoryId} size="sm" />
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-[#E9EDEF] truncate">
                          {isBn ? catMeta?.titleBn || activeGroup?.title : activeGroup?.title || catMeta?.title}
                        </h3>
                        <p className="text-[11px] text-[#8696A0] line-clamp-1">
                          {isBn ? catMeta?.descriptionBn || catMeta?.description : catMeta?.description}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#8696A0] tabular-nums">
                      {isBn
                        ? `${panels.length} প্যানেল · ${optionItems.length} সেটিংস`
                        : `${panels.length} panels · ${optionItems.length} settings`}
                    </span>
                  </div>

                  {/* Quick Subcategory Filter Chips inside large categories */}
                  {(panels.length > 0 && optionItems.length > 0) || subcategories.length > 1 ? (
                    <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-0.5 no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setSelectedSubcategory('ALL')}
                        className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          selectedSubcategory === 'ALL'
                            ? 'bg-[#25D366]/18 border-[#25D366]/55 text-[#25D366]'
                            : 'bg-[#0B141A] border-[#22303A] text-[#AEBAC1] hover:text-white'
                        }`}
                      >
                        {isBn ? `সব (${items.length})` : `All (${items.length})`}
                      </button>
                      {panels.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedSubcategory('PANELS_ONLY')}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                            selectedSubcategory === 'PANELS_ONLY'
                              ? 'bg-[#25D366]/18 border-[#25D366]/55 text-[#25D366]'
                              : 'bg-[#0B141A] border-[#22303A] text-[#AEBAC1] hover:text-white'
                          }`}
                        >
                          {isBn ? `মূল প্যানেল (${panels.length})` : `Main Panels (${panels.length})`}
                        </button>
                      )}
                      {subcategories.map((sub) => {
                        const subCount = optionItems.filter((o) => o.subcategory === sub).length;
                        return (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => setSelectedSubcategory(sub)}
                            className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                              selectedSubcategory === sub
                                ? 'bg-[#25D366]/18 border-[#25D366]/55 text-[#25D366]'
                                : 'bg-[#0B141A] border-[#22303A] text-[#AEBAC1] hover:text-white'
                            }`}
                          >
                            {sub} ({subCount})
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {/* Section 1: Main Control Panels (with 1-click Open button) */}
                {(selectedSubcategory === 'ALL' || selectedSubcategory === 'PANELS_ONLY') &&
                  panels.length > 0 && (
                    <section className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <h4 className="text-xs font-bold text-[#25D366] uppercase tracking-wider">
                          {isBn
                            ? `মূল কন্ট্রোল প্যানেল (${panels.length})`
                            : `Main Control Panels (${panels.length})`}
                        </h4>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-2.5">
                        {panels.map(renderBoxCard)}
                      </div>
                    </section>
                  )}

                {/* Section 2: Live Switches & Settings neatly grouped by Subcategory */}
                {selectedSubcategory !== 'PANELS_ONLY' &&
                  optionGroups.map(([subTitle, subItems]) => (
                    <section key={subTitle} className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <h4 className="text-xs font-bold text-[#AEBAC1]">
                          {subTitle}{' '}
                          <span className="text-[#667781] tabular-nums">({subItems.length})</span>
                        </h4>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-2.5">
                        {subItems.map(renderBoxCard)}
                      </div>
                    </section>
                  ))}
              </div>
            );
          })()}

          {selectedCategoryId === 'all' &&
            groupedSections.map((group) => (
              <section key={group.id} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="text-xs sm:text-sm font-bold text-[#E9EDEF] flex items-center gap-2.5">
                    <AdminCategoryLogo categoryId={group.id} size="sm" />
                    <span>{group.title}</span>
                  </h3>
                  <span className="text-[10.5px] font-semibold text-[#8696A0] tabular-nums">
                    {group.items.length} {isBn ? 'টি বক্স' : 'items'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-2.5">
                  {group.items.map(renderBoxCard)}
                </div>
              </section>
            ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-2.5">
          {filteredBoxes.map(renderBoxCard)}
        </div>
      )}

      {/* Sensitive Action Confirmation */}
      <AdminSensitiveActionModal
        request={sensitiveReq}
        lang={lang}
        onClose={() => setSensitiveReq(null)}
      />
    </div>
  );
};
