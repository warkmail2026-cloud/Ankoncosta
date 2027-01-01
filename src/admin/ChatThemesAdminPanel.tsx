import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Check,
  Crown,
  Eye,
  EyeOff,
  Flag,
  Gauge,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Users,
} from 'lucide-react';
import {
  BUILT_IN_WALLPAPERS,
  DEFAULT_CHAT_THEMES_ADMIN_CONFIG,
  DEFAULT_NEXUS_CHAT_THEMES,
  NEXUS_THEME_CATEGORIES,
  THEME_ANIMATION_OPTIONS,
  THEME_FONT_OPTIONS,
  fetchThemeReports,
  fetchThemeUsageAnalytics,
  mergeThemeCatalog,
  saveChatThemesCatalog,
  saveChatThemesConfig,
  subscribeChatThemesCatalog,
  subscribeChatThemesConfig,
  updateThemeReportStatus,
  uploadThemeWallpaperAsset,
  type ChatThemesAdminConfig,
  type NexusChatThemeItem,
  type NexusThemeAnimationId,
  type NexusThemeCategory,
  type NexusThemeFontId,
  type ThemeReportRecord,
  type ThemeUsageAnalyticsSnapshot,
} from '../services/chatThemesService';
import { ChatThemeEffectsLayer } from '../components/chat/ChatThemeEffectsLayer';

type ThemeAdminBoxId =
  | 'system_settings'
  | 'free_manager'
  | 'vip_manager'
  | 'upload_center'
  | 'wallpaper_manager'
  | 'gradient_manager'
  | 'animated_manager'
  | 'font_manager'
  | 'pricing_xp'
  | 'user_permissions'
  | 'shared_settings'
  | 'usage_analytics'
  | 'theme_reports'
  | 'storage_monitor'
  | 'performance_monitor';

interface BoxMeta {
  id: ThemeAdminBoxId;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  switchKey: keyof ChatThemesAdminConfig;
}

const ADMIN_BOXES: BoxMeta[] = [
  {
    id: 'system_settings',
    title: 'Theme System Settings',
    subtitle: 'Master switch, defaults & maintenance banner',
    icon: Settings,
    switchKey: 'systemEnabled',
  },
  {
    id: 'free_manager',
    title: 'Free Theme Manager',
    subtitle: 'Enable/disable & preview built-in free themes',
    icon: Palette,
    switchKey: 'freeThemesEnabled',
  },
  {
    id: 'vip_manager',
    title: 'VIP Theme Manager',
    subtitle: 'Manage premium VIP themes & subscription gate',
    icon: Crown,
    switchKey: 'vipThemesEnabled',
  },
  {
    id: 'upload_center',
    title: 'Theme Upload Center',
    subtitle: 'Create, preview, publish & upload custom themes',
    icon: Upload,
    switchKey: 'uploadsEnabled',
  },
  {
    id: 'wallpaper_manager',
    title: 'Wallpaper Manager',
    subtitle: 'Built-in wallpapers & gallery upload rules',
    icon: ImageIcon,
    switchKey: 'wallpapersEnabled',
  },
  {
    id: 'gradient_manager',
    title: 'Gradient Theme Manager',
    subtitle: 'Control multi-tone gradient backgrounds',
    icon: Layers,
    switchKey: 'gradientsEnabled',
  },
  {
    id: 'animated_manager',
    title: 'Animated Theme Manager',
    subtitle: 'Toggle GPU-safe background animations',
    icon: Sparkles,
    switchKey: 'animatedThemesEnabled',
  },
  {
    id: 'font_manager',
    title: 'Custom Font Manager',
    subtitle: 'Enable or restrict conversation font families',
    icon: Type,
    switchKey: 'customFontsEnabled',
  },
  {
    id: 'pricing_xp',
    title: 'Theme Pricing & XP',
    subtitle: 'VIP subscription requirements & XP unlock copy',
    icon: Lock,
    switchKey: 'pricingEnabled',
  },
  {
    id: 'user_permissions',
    title: 'User Theme Permissions',
    subtitle: 'Bubble, header, text size & emoji edit rights',
    icon: ShieldCheck,
    switchKey: 'permissionsEnabled',
  },
  {
    id: 'shared_settings',
    title: 'Shared Theme Settings',
    subtitle: 'Participant approval & group shared themes',
    icon: Users,
    switchKey: 'sharedThemesEnabled',
  },
  {
    id: 'usage_analytics',
    title: 'Theme Usage Analytics',
    subtitle: 'Live Firestore aggregation of active themes',
    icon: BarChart3,
    switchKey: 'analyticsEnabled',
  },
  {
    id: 'theme_reports',
    title: 'Theme Reports',
    subtitle: 'Inspect & resolve user-reported theme issues',
    icon: Flag,
    switchKey: 'reportsEnabled',
  },
  {
    id: 'storage_monitor',
    title: 'Theme Storage Monitor',
    subtitle: 'Asset size tracking & warning thresholds',
    icon: HardDrive,
    switchKey: 'storageMonitorEnabled',
  },
  {
    id: 'performance_monitor',
    title: 'Theme Performance Monitor',
    subtitle: 'Low-end fallback, particle cap & offline cache',
    icon: Gauge,
    switchKey: 'performanceMonitorEnabled',
  },
];

interface ChatThemesAdminPanelProps {
  adminUid: string;
  hasAdminPermission?: boolean;
  onNotify?: (msg: string, isError?: boolean) => void;
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const MobileThemePreviewFrame: React.FC<{
  theme: NexusChatThemeItem;
  maxParticles?: number;
}> = ({ theme, maxParticles = 12 }) => (
  <div className="rounded-2xl overflow-hidden border border-white/15 shadow-xl bg-[#0B141A] max-w-[300px] w-full">
    <div
      className="px-3 py-2 flex items-center justify-between border-b border-white/10"
      style={{ background: theme.headerColor || '#1F2C34' }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
          style={{ backgroundColor: theme.accentColor || '#25D366' }}
        >
          {theme.previewEmoji || '💬'}
        </span>
        <div className="min-w-0">
          <p
            className="text-xs font-bold truncate"
            style={{ color: theme.headerTextColor || '#FFFFFF' }}
          >
            {theme.name}
          </p>
          <p className="text-[10px] opacity-75 text-white">
            {theme.category} · {theme.tier.toUpperCase()}
          </p>
        </div>
      </div>
      <span
        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${
          theme.published ? 'bg-emerald-500/25 text-emerald-200' : 'bg-amber-500/25 text-amber-200'
        }`}
      >
        {theme.published ? 'Live' : 'Draft'}
      </span>
    </div>
    <div
      className="relative h-40 px-3 py-2.5 flex flex-col justify-end gap-2 overflow-hidden"
      style={{
        background: theme.backgroundCss || theme.backgroundColor || '#0B141A',
      }}
    >
      {theme.wallpaperUrl && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: `url("${theme.wallpaperUrl}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            opacity: (theme.wallpaperOpacity ?? 95) / 100,
            filter: `brightness(${theme.wallpaperBrightness ?? 100}%)`,
          }}
        />
      )}
      <ChatThemeEffectsLayer
        effect={theme.animationEffect || 'none'}
        accentColor={theme.accentColor || '#25D366'}
        maxParticles={maxParticles}
      />
      <div className="relative z-10 flex justify-start">
        <div
          className="px-2.5 py-1.5 rounded-2xl rounded-tl-xs text-[11px] max-w-[80%] shadow-xs"
          style={{
            backgroundColor: theme.receivedBubbleColor || '#202C33',
            color: theme.receivedTextColor || (theme.isLight ? '#111B21' : '#E9EDEF'),
          }}
        >
          Preview incoming bubble {theme.previewEmoji}
        </div>
      </div>
      <div className="relative z-10 flex justify-end">
        <div
          className="px-2.5 py-1.5 rounded-2xl rounded-tr-xs text-[11px] max-w-[80%] shadow-xs"
          style={{
            backgroundColor: theme.sentBubbleColor || '#005C4B',
            color: theme.sentTextColor || (theme.isLight ? '#111B21' : '#FFFFFF'),
          }}
        >
          Outgoing reply looks crisp!
        </div>
      </div>
    </div>
  </div>
);

export const ChatThemesAdminPanel: React.FC<ChatThemesAdminPanelProps> = ({
  adminUid,
  hasAdminPermission = true,
  onNotify,
}) => {
  const [config, setConfig] = useState<ChatThemesAdminConfig>(DEFAULT_CHAT_THEMES_ADMIN_CONFIG);
  const [customThemes, setCustomThemes] = useState<NexusChatThemeItem[]>([]);
  const [activeBox, setActiveBox] = useState<ThemeAdminBoxId | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; error?: boolean } | null>(null);

  // Analytics & reports
  const [analytics, setAnalytics] = useState<ThemeUsageAnalyticsSnapshot | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [reports, setReports] = useState<ThemeReportRecord[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);

  // Theme Preview Modal / Editor
  const [previewTheme, setPreviewTheme] = useState<NexusChatThemeItem | null>(null);
  const [newTheme, setNewTheme] = useState<NexusChatThemeItem>({
    id: `custom_${Date.now()}`,
    name: '',
    category: 'Classic',
    tier: 'free',
    xpCost: 0,
    description: '',
    previewEmoji: '🎨',
    published: false,
    backgroundColor: '#0B141A',
    backgroundCss: 'linear-gradient(160deg, #0B141A 0%, #162B3A 100%)',
    headerColor: '#1F2C34',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#202C33',
    accentColor: '#25D366',
    fontStyle: 'default',
    emojiStyle: 'native',
    animationEffect: 'none',
    wallpaperOpacity: 95,
    wallpaperBrightness: 100,
  });
  const [uploadingWp, setUploadingWp] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const u1 = subscribeChatThemesConfig(setConfig);
    const u2 = subscribeChatThemesCatalog(setCustomThemes);
    return () => {
      u1();
      u2();
    };
  }, []);

  const catalog = useMemo(() => mergeThemeCatalog(customThemes), [customThemes]);

  const notify = useCallback(
    (msg: string, error = false) => {
      setFeedback({ msg, error });
      onNotify?.(msg, error);
    },
    [onNotify]
  );

  const persistConfig = async (next: ChatThemesAdminConfig, successMsg = 'Settings saved!') => {
    if (!hasAdminPermission) {
      notify('Admin permission required to modify theme settings.', true);
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveChatThemesConfig(next, adminUid);
      setConfig(saved);
      notify(successMsg);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBoxSwitch = async (meta: BoxMeta) => {
    const current = Boolean(config[meta.switchKey]);
    const next = { ...config, [meta.switchKey]: !current } as ChatThemesAdminConfig;
    await persistConfig(next, `${meta.title} ${!current ? 'enabled' : 'disabled'}.`);
  };

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const snap = await fetchThemeUsageAnalytics();
      setAnalytics(snap);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load analytics.', true);
    } finally {
      setLoadingAnalytics(false);
    }
  }, [notify]);

  const loadReports = useCallback(async () => {
    setLoadingReports(true);
    try {
      const list = await fetchThemeReports();
      setReports(list);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load theme reports.', true);
    } finally {
      setLoadingReports(false);
    }
  }, [notify]);

  useEffect(() => {
    if (activeBox === 'usage_analytics' || activeBox === 'storage_monitor') {
      void loadAnalytics();
    }
    if (activeBox === 'theme_reports') {
      void loadReports();
    }
  }, [activeBox, loadAnalytics, loadReports]);

  const handleUploadNewThemeWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingWp(true);
    try {
      const res = await uploadThemeWallpaperAsset({
        file,
        uid: adminUid,
        maxSizeMb: config.maxUploadSizeMb,
      });
      setNewTheme((p) => ({
        ...p,
        wallpaperUrl: res.url,
        estimatedBytes: res.bytes,
      }));
      notify(
        res.usedFallback
          ? 'Wallpaper compressed locally (Storage fallback).'
          : 'Wallpaper uploaded to Storage!'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Wallpaper upload failed.', true);
    } finally {
      setUploadingWp(false);
    }
  };

  const handleSaveCustomTheme = async (publishNow: boolean) => {
    if (!hasAdminPermission) {
      notify('Admin permission required.', true);
      return;
    }
    if (!newTheme.name.trim()) {
      notify('Please enter a unique theme name.', true);
      return;
    }
    setSaving(true);
    try {
      const item: NexusChatThemeItem = {
        ...newTheme,
        id: newTheme.id || `custom_${Date.now()}`,
        name: newTheme.name.trim(),
        description: newTheme.description.trim() || `${newTheme.category} theme`,
        published: publishNow,
        isBuiltIn: false,
        updatedAtMs: Date.now(),
        updatedByUid: adminUid,
      };
      const existsIdx = customThemes.findIndex((t) => t.id === item.id);
      const nextList =
        existsIdx >= 0
          ? customThemes.map((t, i) => (i === existsIdx ? item : t))
          : [item, ...customThemes];
      await saveChatThemesCatalog(nextList, adminUid);
      setCustomThemes(nextList);
      setNewTheme({
        ...newTheme,
        id: `custom_${Date.now()}`,
        name: '',
        description: '',
        wallpaperUrl: '',
        estimatedBytes: 0,
      });
      notify(publishNow ? `Published "${item.name}"!` : `Saved "${item.name}" as draft.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save custom theme.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublishCustom = async (theme: NexusChatThemeItem) => {
    setSaving(true);
    try {
      const nextList = customThemes.map((t) =>
        t.id === theme.id ? { ...t, published: !t.published, updatedAtMs: Date.now() } : t
      );
      await saveChatThemesCatalog(nextList, adminUid);
      setCustomThemes(nextList);
      notify(`"${theme.name}" ${!theme.published ? 'published' : 'unpublished'}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustomTheme = async (theme: NexusChatThemeItem) => {
    setSaving(true);
    try {
      const nextList = customThemes.filter((t) => t.id !== theme.id);
      await saveChatThemesCatalog(nextList, adminUid);
      setCustomThemes(nextList);
      notify(`Removed "${theme.name}" from catalog (existing chats stay safe).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', true);
    } finally {
      setSaving(false);
    }
  };

  const toggleIdInArray = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const storageTotalBytes = useMemo(() => {
    const catalogBytes = customThemes.reduce((sum, t) => sum + (t.estimatedBytes || 0), 0);
    return catalogBytes + (analytics?.estimatedWallpaperBytes || 0);
  }, [customThemes, analytics]);

  const activeBoxMeta = ADMIN_BOXES.find((b) => b.id === activeBox) || null;

  return (
    <div className="space-y-4 text-[#E9EDEF]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Palette className="w-5 h-5 text-[#25D366]" />
            NEXUS Chat Themes Admin Center
          </h2>
          <p className="text-xs text-[#8696A0]">
            15 independent control boxes · Changes sync instantly to all apps with offline caching.
          </p>
        </div>
        {activeBox && (
          <button
            type="button"
            onClick={() => {
              setActiveBox(null);
              setFeedback(null);
            }}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All 15 Boxes
          </button>
        )}
      </div>

      {!hasAdminPermission && (
        <div className="px-3 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 font-semibold">
          Read-only view: Admin permission is required to save theme changes.
        </div>
      )}

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold ${
            feedback.error
              ? 'bg-rose-500/15 border border-rose-500/35 text-rose-200'
              : 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-200'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {/* 15 Separate Control Boxes Grid */}
      {!activeBox && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ADMIN_BOXES.map((meta, idx) => {
            const Icon = meta.icon;
            const enabled = Boolean(config[meta.switchKey]);
            return (
              <div
                key={meta.id}
                className="rounded-2xl bg-[#111B21] border border-[#22313A] hover:border-[#25D366]/50 p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        enabled
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : 'bg-white/5 text-[#8696A0]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#8696A0]">
                        Box {idx + 1} / 15
                      </p>
                      <h3 className="text-sm font-bold text-white truncate">{meta.title}</h3>
                      <p className="text-[11px] text-[#8696A0] leading-snug mt-0.5">
                        {meta.subtitle}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving || !hasAdminPermission}
                    onClick={() => void handleToggleBoxSwitch(meta)}
                    aria-label={`Toggle ${meta.title}`}
                    className={`w-10 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                      enabled ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                        enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-white/5">
                  <span
                    className={`text-[10px] font-bold ${
                      enabled ? 'text-[#25D366]' : 'text-[#8696A0]'
                    }`}
                  >
                    {enabled ? 'Enabled' : 'Disabled'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveBox(meta.id)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white"
                  >
                    Configure →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Individual Box Configuration Screen */}
      {activeBox && activeBoxMeta && (
        <div className="rounded-2xl bg-[#111B21] border border-[#22313A] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
            <div>
              <h3 className="text-base font-bold text-white">{activeBoxMeta.title}</h3>
              <p className="text-xs text-[#8696A0]">{activeBoxMeta.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving || !hasAdminPermission}
                onClick={() => void handleToggleBoxSwitch(activeBoxMeta)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                  config[activeBoxMeta.switchKey]
                    ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                    : 'bg-white/10 text-[#AEB8BF]'
                }`}
              >
                {config[activeBoxMeta.switchKey] ? 'Enabled' : 'Disabled'}
              </button>
              <button
                type="button"
                disabled={saving || !hasAdminPermission}
                onClick={() => void persistConfig(config)}
                className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save
              </button>
            </div>
          </div>

          {/* 1. Theme System Settings */}
          {activeBox === 'system_settings' && (
            <div className="space-y-3">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229] text-xs">
                <span className="font-semibold">Allow Individual Per-Chat Themes</span>
                <input
                  type="checkbox"
                  checked={config.allowIndividualChatThemes}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, allowIndividualChatThemes: e.target.checked }))
                  }
                  className="accent-[#25D366]"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">Default Theme Preset</span>
                <select
                  value={config.defaultThemeId}
                  onChange={(e) => setConfig((p) => ({ ...p, defaultThemeId: e.target.value }))}
                  className="w-full h-9 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                >
                  {catalog.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.category} · {t.tier})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">Optional Maintenance Banner</span>
                <input
                  type="text"
                  value={config.maintenanceBanner}
                  onChange={(e) => setConfig((p) => ({ ...p, maintenanceBanner: e.target.value }))}
                  placeholder="Leave blank to hide notice..."
                  className="w-full h-9 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                />
              </label>
              <button
                type="button"
                onClick={() => void persistConfig(DEFAULT_CHAT_THEMES_ADMIN_CONFIG, 'Reset to defaults!')}
                className="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset All Config Defaults
              </button>
            </div>
          )}

          {/* 2. Free Theme Manager */}
          {activeBox === 'free_manager' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {catalog
                .filter((t) => t.tier === 'free')
                .map((t) => {
                  const disabled = config.disabledFreeThemeIds.includes(t.id);
                  return (
                    <div
                      key={t.id}
                      className="p-3 rounded-xl bg-[#182229] border border-white/10 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">
                          {t.previewEmoji} {t.name}
                        </p>
                        <p className="text-[10px] text-[#8696A0]">{t.category}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewTheme(t)}
                          className="p-1.5 rounded-lg bg-white/10 text-white"
                          title="Preview Theme"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((p) => ({
                              ...p,
                              disabledFreeThemeIds: toggleIdInArray(p.disabledFreeThemeIds, t.id),
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                            disabled ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {disabled ? 'Hidden' : 'Active'}
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          {/* 3. VIP Theme Manager */}
          {activeBox === 'vip_manager' && (
            <div className="space-y-3">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229] text-xs">
                <span className="font-semibold">Require Active VIP Subscription for VIP Themes</span>
                <input
                  type="checkbox"
                  checked={config.requireActiveSubscriptionForVip}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, requireActiveSubscriptionForVip: e.target.checked }))
                  }
                  className="accent-[#25D366]"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {catalog
                  .filter((t) => t.tier === 'vip')
                  .map((t) => {
                    const disabled = config.disabledVipThemeIds.includes(t.id);
                    return (
                      <div
                        key={t.id}
                        className="p-3 rounded-xl bg-[#182229] border border-amber-400/20 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate flex items-center gap-1">
                            <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                            {t.previewEmoji} {t.name}
                          </p>
                          <p className="text-[10px] text-[#8696A0]">
                            {t.category} · {t.xpCost || config.defaultVipXpPrice} XP ref
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewTheme(t)}
                            className="p-1.5 rounded-lg bg-white/10 text-white"
                            title="Preview Theme"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfig((p) => ({
                                ...p,
                                disabledVipThemeIds: toggleIdInArray(p.disabledVipThemeIds, t.id),
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                              disabled ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {disabled ? 'Hidden' : 'Active'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* 4. Theme Upload Center */}
          {activeBox === 'upload_center' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2.5 text-xs">
                  <input
                    type="text"
                    value={newTheme.name}
                    onChange={(e) => setNewTheme((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Theme name (e.g. Emerald Dusk)"
                    className="w-full h-9 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={newTheme.category}
                      onChange={(e) =>
                        setNewTheme((p) => ({ ...p, category: e.target.value as NexusThemeCategory }))
                      }
                      className="h-9 px-2 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                    >
                      {NEXUS_THEME_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newTheme.tier}
                      onChange={(e) =>
                        setNewTheme((p) => ({ ...p, tier: e.target.value as 'free' | 'vip' }))
                      }
                      className="h-9 px-2 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                    >
                      <option value="free">Free</option>
                      <option value="vip">VIP</option>
                    </select>
                    <input
                      type="text"
                      value={newTheme.previewEmoji}
                      onChange={(e) => setNewTheme((p) => ({ ...p, previewEmoji: e.target.value.slice(0, 4) }))}
                      placeholder="Emoji"
                      className="h-9 px-2 rounded-xl bg-[#182229] border border-[#2A3942] text-center text-white"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        ['headerColor', 'Header'],
                        ['backgroundColor', 'BG'],
                        ['sentBubbleColor', 'Sent'],
                        ['receivedBubbleColor', 'Recv'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#182229]">
                        <span className="text-[10px] text-[#8696A0]">{lbl}</span>
                        <input
                          type="color"
                          value={newTheme[k]}
                          onChange={(e) =>
                            setNewTheme((p) => ({
                              ...p,
                              [k]: e.target.value,
                              ...(k === 'backgroundColor' ? { backgroundCss: e.target.value } : {}),
                            }))
                          }
                          className="w-8 h-6 bg-transparent border-0 cursor-pointer"
                        />
                      </label>
                    ))}
                  </div>
                  <select
                    value={newTheme.animationEffect || 'none'}
                    onChange={(e) =>
                      setNewTheme((p) => ({
                        ...p,
                        animationEffect: e.target.value as NexusThemeAnimationId,
                      }))
                    }
                    className="w-full h-9 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                  >
                    {THEME_ANIMATION_OPTIONS.map((a) => (
                      <option key={a.id} value={a.id}>
                        Animation: {a.label}
                      </option>
                    ))}
                  </select>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadNewThemeWallpaper}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingWp}
                    onClick={() => uploadInputRef.current?.click()}
                    className="w-full h-9 rounded-xl bg-white/10 hover:bg-white/15 font-semibold flex items-center justify-center gap-2"
                  >
                    {uploadingWp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    {newTheme.wallpaperUrl ? 'Replace Wallpaper Asset' : 'Upload Theme Wallpaper'}
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveCustomTheme(false)}
                      className="flex-1 h-9 rounded-xl bg-white/10 hover:bg-white/15 font-bold"
                    >
                      Save Draft
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveCustomTheme(true)}
                      className="flex-1 h-9 rounded-xl bg-[#25D366] text-[#0B141A] font-extrabold flex items-center justify-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      Publish Live
                    </button>
                  </div>
                </div>
                <div className="flex flex-col items-center justify-center gap-2">
                  <p className="text-[11px] font-semibold text-[#8696A0]">
                    Test Live Before Publishing
                  </p>
                  <MobileThemePreviewFrame
                    theme={{ ...newTheme, name: newTheme.name || 'New Theme Preview' }}
                    maxParticles={config.maxParticleCount}
                  />
                </div>
              </div>

              {customThemes.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-white/10">
                  <p className="text-xs font-bold">Uploaded Custom Themes ({customThemes.length})</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {customThemes.map((ct) => (
                      <div
                        key={ct.id}
                        className="p-2.5 rounded-xl bg-[#182229] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">
                            {ct.previewEmoji} {ct.name}
                          </p>
                          <p className="text-[10px] text-[#8696A0]">
                            {ct.category} · {ct.tier} · {ct.published ? 'Published' : 'Unpublished'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewTheme(ct)}
                            className="p-1.5 rounded-lg bg-white/10"
                            title="Preview"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTogglePublishCustom(ct)}
                            className="p-1.5 rounded-lg bg-white/10"
                            title={ct.published ? 'Unpublish' : 'Publish'}
                          >
                            {ct.published ? <EyeOff className="w-3.5 h-3.5 text-amber-300" /> : <Check className="w-3.5 h-3.5 text-emerald-300" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomTheme(ct)}
                            className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300"
                            title="Remove"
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

          {/* 5. Wallpaper Manager */}
          {activeBox === 'wallpaper_manager' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                  <span>Allow Gallery Upload</span>
                  <input
                    type="checkbox"
                    checked={config.allowCustomGalleryUpload}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, allowCustomGalleryUpload: e.target.checked }))
                    }
                    className="accent-[#25D366]"
                  />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                  <span>Allow Built-in Wallpapers</span>
                  <input
                    type="checkbox"
                    checked={config.allowBuiltInWallpapers}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, allowBuiltInWallpapers: e.target.checked }))
                    }
                    className="accent-[#25D366]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span>Max Wallpaper Upload Size: {config.maxUploadSizeMb} MB</span>
                <input
                  type="range"
                  min={1}
                  max={15}
                  value={config.maxUploadSizeMb}
                  onChange={(e) => setConfig((p) => ({ ...p, maxUploadSizeMb: Number(e.target.value) }))}
                  className="w-full accent-[#25D366]"
                />
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {BUILT_IN_WALLPAPERS.map((wp) => {
                  const disabled = config.disabledWallpaperIds.includes(wp.id);
                  return (
                    <button
                      key={wp.id}
                      type="button"
                      onClick={() =>
                        setConfig((p) => ({
                          ...p,
                          disabledWallpaperIds: toggleIdInArray(p.disabledWallpaperIds, wp.id),
                        }))
                      }
                      className={`h-14 rounded-xl p-2 flex items-end justify-between border text-left ${
                        disabled ? 'opacity-40 border-rose-500' : 'border-white/15'
                      }`}
                      style={{ background: wp.backgroundCss }}
                    >
                      <span className="text-[11px] font-bold text-white drop-shadow">{wp.name}</span>
                      <span className="text-[9px] font-bold px-1 rounded bg-black/50 text-white">
                        {disabled ? 'OFF' : 'ON'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. Gradient Theme Manager */}
          {activeBox === 'gradient_manager' && (
            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                <span className="font-semibold">Allow Custom Gradient Wallpapers</span>
                <input
                  type="checkbox"
                  checked={config.allowCustomGradients}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, allowCustomGradients: e.target.checked }))
                  }
                  className="accent-[#25D366]"
                />
              </label>
              <p className="text-[#8696A0]">
                Built-in gradient presets across Classic, Nature, Neon, Minimal, Luxury, Gaming, Animated, and Seasonal themes remain active whenever Gradient Theme Manager is enabled.
              </p>
            </div>
          )}

          {/* 7. Animated Theme Manager */}
          {activeBox === 'animated_manager' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {THEME_ANIMATION_OPTIONS.filter((a) => a.id !== 'none').map((a) => {
                const disabled = config.disabledAnimations.includes(a.id);
                return (
                  <div
                    key={a.id}
                    className="p-3 rounded-xl bg-[#182229] flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold">{a.label}</p>
                      <p className="text-[10px] text-[#8696A0]">{a.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((p) => ({
                          ...p,
                          disabledAnimations: toggleIdInArray(
                            p.disabledAnimations,
                            a.id
                          ) as NexusThemeAnimationId[],
                        }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                        disabled ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {disabled ? 'Disabled' : 'Enabled'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* 8. Custom Font Manager */}
          {activeBox === 'font_manager' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {THEME_FONT_OPTIONS.map((f) => {
                const disabled = config.disabledFonts.includes(f.id);
                return (
                  <div
                    key={f.id}
                    className="p-3 rounded-xl bg-[#182229] flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold" style={{ fontFamily: f.cssFamily }}>
                        {f.label}
                      </p>
                      <p className="text-[10px] text-[#8696A0]" style={{ fontFamily: f.cssFamily }}>
                        {f.sample}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((p) => ({
                          ...p,
                          disabledFonts: toggleIdInArray(
                            p.disabledFonts,
                            f.id
                          ) as NexusThemeFontId[],
                        }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                        disabled ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {disabled ? 'Blocked' : 'Allowed'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* 9. Theme Pricing & XP */}
          {activeBox === 'pricing_xp' && (
            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                <span>Require Active VIP Badge / Subscription</span>
                <input
                  type="checkbox"
                  checked={config.vipBadgeRequired}
                  onChange={(e) => setConfig((p) => ({ ...p, vipBadgeRequired: e.target.checked }))}
                  className="accent-[#25D366]"
                />
              </label>
              <label className="block space-y-1">
                <span>Reference VIP XP Value (display only; never deducts fake XP)</span>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={config.defaultVipXpPrice}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, defaultVipXpPrice: Number(e.target.value) || 0 }))
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                />
              </label>
              <label className="block space-y-1">
                <span>Unlock Notice Shown to Free Users</span>
                <input
                  type="text"
                  value={config.xpUnlockNotice}
                  onChange={(e) => setConfig((p) => ({ ...p, xpUnlockNotice: e.target.value }))}
                  className="w-full h-9 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white"
                />
              </label>
            </div>
          )}

          {/* 10. User Theme Permissions */}
          {activeBox === 'user_permissions' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['allowBubbleColorChange', 'Bubble Color Editing'],
                  ['allowHeaderColorChange', 'Chat Header Color Editing'],
                  ['allowTextSizeChange', 'Custom Text Size'],
                  ['allowEmojiStyleChange', 'Emoji Style Selection'],
                  ['allowFreeUsersCustomColors', 'Allow Free Users Custom Colors'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(config[key])}
                    onChange={(e) => setConfig((p) => ({ ...p, [key]: e.target.checked }))}
                    className="accent-[#25D366]"
                  />
                </label>
              ))}
            </div>
          )}

          {/* 11. Shared Theme Settings */}
          {activeBox === 'shared_settings' && (
            <div className="space-y-2 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                <span>Require Other Participant Approval</span>
                <input
                  type="checkbox"
                  checked={config.requirePeerApprovalForShared}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, requirePeerApprovalForShared: e.target.checked }))
                  }
                  className="accent-[#25D366]"
                />
              </label>
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                <span>Allow Shared Themes in Group Chats</span>
                <input
                  type="checkbox"
                  checked={config.allowGroupsSharedTheme}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, allowGroupsSharedTheme: e.target.checked }))
                  }
                  className="accent-[#25D366]"
                />
              </label>
            </div>
          )}

          {/* 12. Theme Usage Analytics */}
          {activeBox === 'usage_analytics' && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <p className="text-[#8696A0]">
                  Real Firestore aggregation across `user_experience` (sample cap 120 users).
                </p>
                <button
                  type="button"
                  disabled={loadingAnalytics}
                  onClick={() => void loadAnalytics()}
                  className="px-2.5 py-1 rounded-lg bg-white/10 flex items-center gap-1 font-semibold"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingAnalytics ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
              {analytics ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-3 rounded-xl bg-[#182229]">
                      <p className="text-[10px] text-[#8696A0]">Sampled Users</p>
                      <p className="text-lg font-extrabold">{analytics.sampledUsers}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#182229]">
                      <p className="text-[10px] text-[#8696A0]">Custom Chats</p>
                      <p className="text-lg font-extrabold">{analytics.totalPerChatCustomizations}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#182229]">
                      <p className="text-[10px] text-[#8696A0]">Custom Wallpapers</p>
                      <p className="text-lg font-extrabold">{analytics.customWallpaperCount}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#182229]">
                      <p className="text-[10px] text-[#8696A0]">Est. Storage</p>
                      <p className="text-lg font-extrabold">{formatBytes(analytics.estimatedWallpaperBytes)}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="font-bold">Top Selected Themes</p>
                    {Object.entries(analytics.themeCounts)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 8)
                      .map(([id, cnt]) => {
                        const found = catalog.find((t) => t.id === id);
                        return (
                          <div key={id} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#182229]">
                            <span>{found?.name || id}</span>
                            <span className="font-bold text-[#25D366]">{cnt}</span>
                          </div>
                        );
                      })}
                    {Object.keys(analytics.themeCounts).length === 0 && (
                      <p className="text-[#8696A0]">No per-chat theme selections recorded yet.</p>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-[#8696A0] py-4 text-center">
                  {loadingAnalytics ? 'Loading real usage stats...' : 'Tap Refresh to query live usage.'}
                </p>
              )}
            </div>
          )}

          {/* 13. Theme Reports */}
          {activeBox === 'theme_reports' && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <p className="text-[#8696A0]">Live theme issue reports from `/reports` collection.</p>
                <button
                  type="button"
                  disabled={loadingReports}
                  onClick={() => void loadReports()}
                  className="px-2.5 py-1 rounded-lg bg-white/10 flex items-center gap-1 font-semibold"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingReports ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
              {reports.length === 0 ? (
                <p className="text-[#8696A0] py-6 text-center">
                  {loadingReports ? 'Loading reports...' : 'No theme reports submitted yet.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {reports.map((rep) => (
                    <div key={rep.id} className="p-3 rounded-xl bg-[#182229] flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold truncate">{rep.themeName || rep.themeId || 'Chat Theme'}</p>
                        <p className="text-[11px] text-[#AEB8BF]">{rep.reason}</p>
                        <p className="text-[10px] text-[#8696A0]">
                          By {rep.reporterName} · Status: {rep.status}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateThemeReportStatus(rep.id, 'Resolved');
                            void loadReports();
                            notify('Report marked resolved.');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[10px] font-bold"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateThemeReportStatus(rep.id, 'Dismissed');
                            void loadReports();
                            notify('Report dismissed.');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white/10 text-[#AEB8BF] text-[10px] font-bold"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 14. Theme Storage Monitor */}
          {activeBox === 'storage_monitor' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="p-3 rounded-xl bg-[#182229]">
                  <p className="text-[10px] text-[#8696A0]">Estimated Total Footprint</p>
                  <p className="text-lg font-extrabold">{formatBytes(storageTotalBytes)}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#182229]">
                  <p className="text-[10px] text-[#8696A0]">Built-in Themes</p>
                  <p className="text-lg font-extrabold">{DEFAULT_NEXUS_CHAT_THEMES.length}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#182229]">
                  <p className="text-[10px] text-[#8696A0]">Uploaded Themes</p>
                  <p className="text-lg font-extrabold">{customThemes.length}</p>
                </div>
              </div>
              <label className="block space-y-1">
                <span>Warning Threshold: {config.storageWarningThresholdMb} MB</span>
                <input
                  type="range"
                  min={10}
                  max={1000}
                  step={10}
                  value={config.storageWarningThresholdMb}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, storageWarningThresholdMb: Number(e.target.value) }))
                  }
                  className="w-full accent-[#25D366]"
                />
              </label>
            </div>
          )}

          {/* 15. Theme Performance Monitor */}
          {activeBox === 'performance_monitor' && (
            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                <span className="flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#25D366]" />
                  Auto Reduced-Motion Fallback on Low-End Devices
                </span>
                <input
                  type="checkbox"
                  checked={config.forceReducedMotionOnLowEnd}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, forceReducedMotionOnLowEnd: e.target.checked }))
                  }
                  className="accent-[#25D366]"
                />
              </label>
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#182229]">
                <span>Enable Offline LocalStorage Theme Cache</span>
                <input
                  type="checkbox"
                  checked={config.enableOfflineCache}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, enableOfflineCache: e.target.checked }))
                  }
                  className="accent-[#25D366]"
                />
              </label>
              <label className="block space-y-1">
                <span>Max Animated Particle Count: {config.maxParticleCount}</span>
                <input
                  type="range"
                  min={4}
                  max={36}
                  value={config.maxParticleCount}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, maxParticleCount: Number(e.target.value) }))
                  }
                  className="w-full accent-[#25D366]"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* Admin Theme Preview Modal */}
      {previewTheme && (
        <div
          className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewTheme(null)}
        >
          <div
            className="bg-[#111B21] border border-[#22313A] rounded-3xl p-4 flex flex-col items-center gap-3 max-w-sm w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-bold text-white">Admin Mobile Theme Preview</p>
            <MobileThemePreviewFrame theme={previewTheme} maxParticles={config.maxParticleCount} />
            <button
              type="button"
              onClick={() => setPreviewTheme(null)}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
            >
              Close Preview
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
