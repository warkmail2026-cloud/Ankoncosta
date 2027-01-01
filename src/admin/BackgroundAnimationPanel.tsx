import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Eye,
  EyeOff,
  Gauge,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  MousePointerClick,
  Palette,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  AnimationPageScope,
  AppAnimationConfig,
  AppBrandingConfig,
  AppLoaderStyle,
  AppNameAnimationStyle,
  BackgroundEffectStyle,
  ButtonAnimationStyle,
  DEFAULT_APP_ANIMATION_CONFIG,
  DEFAULT_APP_LOADING_CONTROL,
  DEFAULT_GLOBAL_ANIMATION_SLOTS,
  DEFAULT_MICRO_INTERACTION_CONTROL,
  DEFAULT_MOTION_SYSTEM_CONFIG,
  DEFAULT_PAGE_BACKGROUND,
  DEFAULT_SPLASH_SCREEN_CONFIG,
  GlobalAnimationSlotConfig,
  GlobalAnimationSlotKey,
  GlobalAnimationSlotStyle,
  LogoAnimationStyle,
  MotionSystemConfig,
  PageBackgroundConfig,
  PageTransitionStyle,
  SplashLoadingStyle,
  SystemConfig,
} from '../types';
import {
  normalizeGlobalAnimationSlots,
  normalizeMotionSystemConfig,
  saveBrandingAnimationsConfig,
  saveMotionSystemViaBackend,
  uploadBrandingMediaAsset,
} from '../services/brandingAnimationService';
import { sanitizeSplashConfig } from '../services/splashService';
import { BrandLogo } from '../components/BrandLogo';
import { AnimatedAppName } from '../components/AnimatedAppName';
import { BackgroundLoadingBadge, NexusLoader } from '../components/NexusLoader';
import { useNavigation } from '../contexts/NavigationContext';
import { MotionOverrideProvider, triggerDrawWinToast } from '../motion/MotionContext';
import {
  DrawWinCheckmark,
  EaseOutSurface,
  LiftDragHandle,
  LiftReorderList,
  PullResistanceContainer,
  RollingNumber,
  SinkSpringButton,
} from '../motion/motionPrimitives';

interface BackgroundAnimationPanelProps {
  animationConfig: AppAnimationConfig;
  branding: AppBrandingConfig;
  systemConfig?: SystemConfig;
  onSaveSystemConfig?: (next: SystemConfig) => Promise<void>;
  onSaveAnimationConfig: (next: AppAnimationConfig) => Promise<void>;
  onAuditLog: (action: string, target: string, details: string) => Promise<void>;
}

type ControlCenterTab = 'motion' | 'loading' | 'slots' | 'interactions' | 'brand' | 'background';
type PreviewPhoneMode = 'motion' | 'loader' | 'interactive' | 'app';

const LOADER_STYLE_OPTIONS: Array<{
  id: AppLoaderStyle;
  label: string;
  desc: string;
}> = [
  { id: 'spinner', label: 'Cyber Spinner', desc: 'Dual-tone rotating ring' },
  { id: 'dots', label: 'Bouncing Dots', desc: 'Rhythmic 3-dot wave' },
  { id: 'pulse-ring', label: 'Pulse Radar', desc: 'Expanding sonar rings' },
  { id: 'orbit', label: 'Dual Orbit', desc: 'Counter-rotating gyro rings' },
  { id: 'bar', label: 'Sweep Bar', desc: 'Linear laser shimmer bar' },
  { id: 'skeleton', label: 'Skeleton Shimmer', desc: 'Card & text placeholder sweep' },
];

const SPLASH_LOADER_OPTIONS: Array<{ id: SplashLoadingStyle; label: string }> = [
  { id: 'bar', label: 'Progress Bar' },
  { id: 'spinner', label: 'Spinner' },
  { id: 'dots', label: 'Dots' },
  { id: 'pulse-ring', label: 'Pulse Ring' },
  { id: 'orbit', label: 'Dual Orbit' },
  { id: 'skeleton-shimmer', label: 'Skeleton' },
  { id: 'none', label: 'Hidden' },
];

const EFFECT_OPTIONS: Array<{
  id: BackgroundEffectStyle;
  label: string;
  desc: string;
}> = [
  { id: 'none', label: 'Off (None)', desc: 'Clean solid app surface' },
  { id: 'gradient-wave', label: 'Gradient Wave', desc: 'Flowing ambient wave motion' },
  { id: 'particles', label: 'Floating Particles', desc: 'Rising glowing emerald orbs' },
  { id: 'floating-orbs', label: 'Floating Objects', desc: 'Soft geometric blurred shapes' },
  { id: 'stars', label: 'Starfield Glow', desc: 'Subtle drifting night stars' },
];

const PAGE_SCOPES: Array<{ id: AnimationPageScope; label: string }> = [
  { id: 'global', label: 'All Screens (Global)' },
  { id: 'chats', label: 'Chats List' },
  { id: 'auth', label: 'Login & Auth' },
  { id: 'updates', label: 'Updates & Stories' },
  { id: 'discover', label: 'Discover Feed' },
  { id: 'communities', label: 'Communities' },
  { id: 'settings', label: 'Settings' },
  { id: 'profile', label: 'Profile' },
];

const GRADIENT_PRESETS: Array<{ label: string; css: string }> = [
  {
    label: 'Emerald Aurora',
    css: 'radial-gradient(circle at 20% 25%, rgba(37,211,102,0.34), transparent 52%), radial-gradient(circle at 80% 75%, rgba(0,168,132,0.28), transparent 58%)',
  },
  {
    label: 'Ocean Midnight',
    css: 'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.3), transparent 52%), radial-gradient(circle at 82% 80%, rgba(99,102,241,0.26), transparent 58%)',
  },
  {
    label: 'Royal Sunset',
    css: 'radial-gradient(circle at 25% 25%, rgba(244,114,182,0.26), transparent 52%), radial-gradient(circle at 75% 75%, rgba(251,146,60,0.24), transparent 56%)',
  },
  {
    label: 'Cyber Neon',
    css: 'linear-gradient(135deg, rgba(16,185,129,0.22) 0%, rgba(59,130,246,0.22) 50%, rgba(168,85,247,0.22) 100%)',
  },
];

const GLOBAL_SLOT_LABELS: Array<{ key: GlobalAnimationSlotKey; label: string; target: string }> = [
  { key: 'loginAnim', label: 'Login Screen', target: 'Auth sign-in card entrance' },
  { key: 'signupAnim', label: 'Signup Screen', target: 'Registration form transition' },
  { key: 'loadingAnim', label: 'Loading Indicator', target: 'Spinner / loader container reveal' },
  { key: 'pageTransition', label: 'Page Transitions', target: 'Main tabs & view switching' },
  { key: 'buttonAnim', label: 'Button Press', target: 'Hover & tap response on buttons' },
  { key: 'chatOpenAnim', label: 'Chat Thread Open', target: 'Opening a conversation thread' },
  { key: 'messageAnim', label: 'Message Send/Receive', target: 'Chat bubbles enter animation' },
  { key: 'notificationAnim', label: 'Notifications', target: 'In-app toast & alert banners' },
  { key: 'themeSelectAnim', label: 'Theme Selection', target: 'Chat Studio & wallpaper cards' },
  { key: 'menuAnim', label: 'Floating Menus', target: 'Dropdowns, popovers & quick menus' },
  { key: 'profileAnim', label: 'Profile View', target: 'Opening user profile screen' },
  { key: 'settingsAnim', label: 'Settings View', target: 'Opening settings & categories' },
  { key: 'adminDashboardAnim', label: 'Admin Dashboard', target: 'Admin panel section changes' },
  { key: 'modalAnim', label: 'Modals & Dialogs', target: 'Popups, QR scanner & confirm dialogs' },
];

const SLOT_STYLE_OPTIONS: Array<{ value: GlobalAnimationSlotStyle; label: string }> = [
  { value: 'none', label: 'None (Instant)' },
  { value: 'fade', label: 'Smooth Fade' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'zoom', label: 'Crisp Zoom' },
  { value: 'spring-pop', label: 'Spring Pop' },
  { value: 'bounce-funny', label: 'Funny Bouncy' },
  { value: 'glow-pulse', label: 'Glow Pulse' },
];

const BUTTON_STYLE_OPTIONS: Array<{ value: ButtonAnimationStyle; label: string }> = [
  { value: 'smooth-lift', label: 'Smooth Lift' },
  { value: 'spring', label: 'Tactile Spring' },
  { value: 'glow', label: 'Neon Glow' },
  { value: 'float', label: 'Soft Float' },
  { value: 'ripple', label: 'Click Ripple' },
  { value: 'none', label: 'None (Flat)' },
];

const LOGO_STYLE_OPTIONS: Array<{ value: LogoAnimationStyle; label: string }> = [
  { value: 'none', label: 'Static (None)' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'float', label: 'Float' },
  { value: 'spin-slow', label: 'Slow Spin' },
  { value: 'glow', label: 'Neon Glow' },
  { value: 'bounce', label: 'Bounce' },
  { value: 'breathe', label: 'Breathe' },
];

const NAME_STYLE_OPTIONS: Array<{ value: AppNameAnimationStyle; label: string }> = [
  { value: 'none', label: 'Static (None)' },
  { value: 'fade', label: 'Fade' },
  { value: 'slide', label: 'Slide Glide' },
  { value: 'push', label: 'Push Carousel' },
  { value: 'bounce', label: 'Bounce' },
  { value: 'zoom', label: 'Zoom' },
  { value: 'glow', label: 'Neon Glow' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'wave', label: 'Wave Skew' },
  { value: 'flip', label: '3D Tilt' },
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'shimmer', label: 'Cyber Shimmer' },
];

const PAGE_TRANSITION_OPTIONS: Array<{ value: PageTransitionStyle; label: string }> = [
  { value: 'fade', label: 'Smooth Fade' },
  { value: 'slide', label: 'Slide Horizontally' },
  { value: 'zoom', label: 'Crisp Zoom' },
  { value: 'smooth-up', label: 'Slide Upward' },
  { value: 'none', label: 'Instant (None)' },
];

const ACCENT_PRESETS = ['#25D366', '#53BDEB', '#38BDF8', '#A855F7', '#FBBF24', '#F472B6', '#E9EDEF'];

export const BackgroundAnimationPanel: React.FC<BackgroundAnimationPanelProps> = ({
  animationConfig,
  branding,
  systemConfig,
  onSaveSystemConfig,
  onSaveAnimationConfig,
  onAuditLog,
}) => {
  const nav = useNavigation();
  const [draft, setDraft] = useState<AppAnimationConfig>(animationConfig);
  const [splashDraft, setSplashDraft] = useState(() =>
    sanitizeSplashConfig(systemConfig?.splashConfig || DEFAULT_SPLASH_SCREEN_CONFIG)
  );
  const [splashDirty, setSplashDirty] = useState(false);

  const [activeTab, setActiveTab] = useState<ControlCenterTab>('motion');
  const [previewMode, setPreviewMode] = useState<PreviewPhoneMode>('motion');
  const [scope, setScope] = useState<AnimationPageScope>('global');
  const [slotSearch, setSlotSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [previewSlotKey, setPreviewSlotKey] = useState<GlobalAnimationSlotKey | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [heartPopNonce, setHeartPopNonce] = useState(0);
  const [demoRollValue, setDemoRollValue] = useState(1248);
  const [demoLiftItems, setDemoLiftItems] = useState([
    { id: 'c1', title: 'Pinned: Product Design Sync', tag: '01' },
    { id: 'c2', title: 'Pinned: VIP Lounge Thread', tag: '02' },
    { id: 'c3', title: 'Pinned: Family Check-in', tag: '03' },
  ]);
  const [demoEaseOpen, setDemoEaseOpen] = useState(true);
  const [demoEaseNonce, setDemoEaseNonce] = useState(0);
  const [demoWinNonce, setDemoWinNonce] = useState(1);
  const [demoPullCount, setDemoPullCount] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(animationConfig);
  }, [animationConfig]);

  useEffect(() => {
    if (systemConfig?.splashConfig) {
      setSplashDraft(sanitizeSplashConfig(systemConfig.splashConfig));
      setSplashDirty(false);
    }
  }, [systemConfig?.splashConfig]);

  const draftMotion: MotionSystemConfig = useMemo(() => {
    const normalized = normalizeMotionSystemConfig(draft.motionSystem);
    return {
      ...normalized,
      masterEnabled: Boolean(draft.enabled && normalized.masterEnabled),
      respectReducedMotion: Boolean(draft.respectReducedMotion && normalized.respectReducedMotion),
    };
  }, [draft.motionSystem, draft.enabled, draft.respectReducedMotion]);

  const updateMotionRoot = (patch: Partial<MotionSystemConfig>) => {
    setDraft((prev) => {
      const cur = normalizeMotionSystemConfig(prev.motionSystem);
      const nextMotion = normalizeMotionSystemConfig({ ...cur, ...patch });
      return {
        ...prev,
        enabled:
          typeof patch.masterEnabled === 'boolean' ? patch.masterEnabled : prev.enabled,
        respectReducedMotion:
          typeof patch.respectReducedMotion === 'boolean'
            ? patch.respectReducedMotion
            : prev.respectReducedMotion,
        motionSystem: nextMotion,
      };
    });
  };

  const updatePrinciple = <K extends keyof MotionSystemConfig['principles']>(
    key: K,
    patch: Partial<MotionSystemConfig['principles'][K]>
  ) => {
    setDraft((prev) => {
      const cur = normalizeMotionSystemConfig(prev.motionSystem);
      const nextPrinciples = {
        ...cur.principles,
        [key]: { ...cur.principles[key], ...patch },
      };
      return {
        ...prev,
        motionSystem: normalizeMotionSystemConfig({
          ...cur,
          principles: nextPrinciples,
        }),
      };
    });
  };

  const loadingCtrl = useMemo(
    () => ({ ...DEFAULT_APP_LOADING_CONTROL, ...(draft.loadingControl || {}) }),
    [draft.loadingControl]
  );

  const interCtrl = useMemo(
    () => ({ ...DEFAULT_MICRO_INTERACTION_CONTROL, ...(draft.interactionControl || {}) }),
    [draft.interactionControl]
  );

  const resolvedSlots = useMemo(
    () => normalizeGlobalAnimationSlots(draft.globalAnimations),
    [draft.globalAnimations]
  );

  const filteredSlots = useMemo(() => {
    const q = slotSearch.trim().toLowerCase();
    if (!q) return GLOBAL_SLOT_LABELS;
    return GLOBAL_SLOT_LABELS.filter(
      (s) =>
        s.label.toLowerCase().includes(q) ||
        s.target.toLowerCase().includes(q) ||
        s.key.toLowerCase().includes(q)
    );
  }, [slotSearch]);

  const updateLoading = (patch: Partial<typeof DEFAULT_APP_LOADING_CONTROL>) => {
    setDraft((prev) => ({
      ...prev,
      loadingControl: {
        ...DEFAULT_APP_LOADING_CONTROL,
        ...(prev.loadingControl || {}),
        ...patch,
      },
    }));
  };

  const updateInteraction = (patch: Partial<typeof DEFAULT_MICRO_INTERACTION_CONTROL>) => {
    setDraft((prev) => ({
      ...prev,
      interactionControl: {
        ...DEFAULT_MICRO_INTERACTION_CONTROL,
        ...(prev.interactionControl || {}),
        ...patch,
      },
    }));
  };

  const updateSlot = (key: GlobalAnimationSlotKey, patch: Partial<GlobalAnimationSlotConfig>) => {
    setDraft((prev) => {
      const base = normalizeGlobalAnimationSlots(prev.globalAnimations);
      return {
        ...prev,
        globalAnimations: {
          ...base,
          [key]: { ...base[key], ...patch },
        },
      };
    });
  };

  const applySlotsPreset = (mode: 'cyber' | 'crisp' | 'funny' | 'calm' | 'zero') => {
    const base = normalizeGlobalAnimationSlots(DEFAULT_GLOBAL_ANIMATION_SLOTS);
    const next = { ...base };
    (Object.keys(next) as GlobalAnimationSlotKey[]).forEach((k) => {
      if (mode === 'cyber') {
        next[k] = {
          enabled: true,
          style: k.includes('modal') || k.includes('notification') ? 'glow-pulse' : 'spring-pop',
          speed: 1.15,
          durationMs: 240,
        };
      } else if (mode === 'funny') {
        next[k] = { enabled: true, style: 'bounce-funny', speed: 1.15, durationMs: 320 };
      } else if (mode === 'calm') {
        next[k] = { enabled: true, style: 'fade', speed: 0.85, durationMs: 260 };
      } else if (mode === 'zero') {
        next[k] = { enabled: false, style: 'none', speed: 1, durationMs: 120 };
      } else {
        next[k] = { ...DEFAULT_GLOBAL_ANIMATION_SLOTS[k] };
      }
    });
    setDraft((p) => ({ ...p, globalAnimations: next }));
    setPreviewNonce((n) => n + 1);
  };

  const currentBg: PageBackgroundConfig =
    scope === 'global'
      ? draft.globalBackground || { ...DEFAULT_PAGE_BACKGROUND }
      : draft.pageBackgrounds?.[scope] || { ...DEFAULT_PAGE_BACKGROUND };

  const updateScopedBg = (patch: Partial<PageBackgroundConfig>) => {
    setDraft((prev) => {
      if (scope === 'global') {
        return {
          ...prev,
          globalBackground: { ...prev.globalBackground, ...patch },
        };
      }
      const existing = prev.pageBackgrounds?.[scope] || { ...DEFAULT_PAGE_BACKGROUND };
      return {
        ...prev,
        pageBackgrounds: {
          ...prev.pageBackgrounds,
          [scope]: { ...existing, ...patch },
        },
      };
    });
  };

  const handleUploadBgImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      const uid = auth.currentUser?.uid || 'admin';
      const url = await uploadBrandingMediaAsset(uid, file, 'bg');
      updateScopedBg({ imageUrl: url });
      setToast('Background image ready — click Save to apply for all users.');
      window.setTimeout(() => setToast(''), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    setError('');
    setSaving(true);
    try {
      const next: AppAnimationConfig = {
        ...draft,
        enabled: Boolean(draftMotion.masterEnabled),
        respectReducedMotion: Boolean(draftMotion.respectReducedMotion),
        motionSystem: draftMotion,
        loadingControl: loadingCtrl,
        interactionControl: {
          ...interCtrl,
          globalSpeedMultiplier: draftMotion.speedMultiplier,
        },
        updatedAtMs: Date.now(),
      };
      const verifiedMotion = await saveMotionSystemViaBackend(next);
      next.motionSystem = verifiedMotion;
      if (onSaveAnimationConfig) {
        await onSaveAnimationConfig(next);
      } else {
        await saveBrandingAnimationsConfig(next);
      }

      if (splashDirty && systemConfig && onSaveSystemConfig) {
        const cleanSplash = sanitizeSplashConfig(splashDraft);
        await onSaveSystemConfig({
          ...systemConfig,
          splashConfig: {
            ...cleanSplash,
            updatedAtMs: Date.now(),
          },
        });
        setSplashDirty(false);
      }

      await onAuditLog(
        'save_loading_and_animation_controls',
        'app_config/branding_animations',
        `master=${verifiedMotion.masterEnabled}, speed=${verifiedMotion.speedMultiplier}x, intensity=${verifiedMotion.intensity}x, loader=${loadingCtrl.loaderStyle}, bgEffect=${currentBg.effect}`
      );
      setToast('Six-principle motion & loading configuration synced live!');
      triggerDrawWinToast('Motion settings saved & synced live!');
      window.setTimeout(() => setToast(''), 3400);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save animation configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetAll = async () => {
    setError('');
    setSaving(true);
    try {
      const next: AppAnimationConfig = {
        ...DEFAULT_APP_ANIMATION_CONFIG,
        motionSystem: {
          ...DEFAULT_MOTION_SYSTEM_CONFIG,
          principles: {
            sinkSpring: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.sinkSpring },
            pullResistance: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.pullResistance },
            rollingDigits: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.rollingDigits },
            liftReorder: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.liftReorder },
            easeOutNav: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.easeOutNav },
            drawWinSuccess: { ...DEFAULT_MOTION_SYSTEM_CONFIG.principles.drawWinSuccess },
          },
        },
        updatedAtMs: Date.now(),
      };
      setDraft(next);
      await saveMotionSystemViaBackend(next);
      if (onSaveAnimationConfig) {
        await onSaveAnimationConfig(next);
      } else {
        await saveBrandingAnimationsConfig(next);
      }
      if (systemConfig && onSaveSystemConfig) {
        const cleanSplash = sanitizeSplashConfig(DEFAULT_SPLASH_SCREEN_CONFIG);
        await onSaveSystemConfig({
          ...systemConfig,
          splashConfig: {
            ...cleanSplash,
            updatedAtMs: Date.now(),
          },
        });
        setSplashDraft(cleanSplash);
        setSplashDirty(false);
      }
      await onAuditLog(
        'reset_loading_and_animation_controls',
        'app_config/branding_animations',
        'Reset six-principle motion engine, loading indicators, UI slots, and backgrounds to defaults'
      );
      setToast('All motion & animation controls reset to defaults.');
      triggerDrawWinToast('Motion controls reset to defaults.');
      window.setTimeout(() => setToast(''), 2800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset animation settings.');
    } finally {
      setSaving(false);
    }
  };

  const TABS: Array<{
    id: ControlCenterTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'motion', label: '6-Principle Motion', icon: Sparkles },
    { id: 'loading', label: 'App Loading & Splash', icon: Loader2 },
    { id: 'slots', label: '14 UI Slots', icon: Layers },
    { id: 'interactions', label: 'Buttons & Micro-FX', icon: MousePointerClick },
    { id: 'brand', label: 'Logo, Name & Pages', icon: Type },
    { id: 'background', label: 'Background FX', icon: Wand2 },
  ];

  const activeNameAnim = draft.appNameAnim || {
    enabled: false,
    style: 'none' as AppNameAnimationStyle,
    direction: 'left' as const,
    speed: 1,
  };

  return (
    <div className="max-w-6xl space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Controls Column */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5">
            {/* Master Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#222E35]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                    App Loading &amp; Anything Animation Control
                  </h2>
                  <p className="text-xs text-[#8696A0]">
                    Control startup splash, skeleton loaders, all 14 screen transitions, buttons, ripples, icons, logos, and background FX live.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={draftMotion.masterEnabled}
                onClick={() => updateMotionRoot({ masterEnabled: !draftMotion.masterEnabled })}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold transition-colors shrink-0 ${
                  draftMotion.masterEnabled
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#202C33] text-[#8696A0] border border-[#2A3942]'
                }`}
              >
                {draftMotion.masterEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{draftMotion.masterEnabled ? 'Global Motion ON' : 'All Motion OFF'}</span>
              </button>
            </div>

            {/* Sub-Tabs Navigation */}
            <div className="flex flex-wrap gap-1.5 border-b border-[#222E35] pb-3.5">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(t.id);
                      if (t.id === 'motion') setPreviewMode('motion');
                      else if (t.id === 'loading') setPreviewMode('loader');
                      else if (t.id === 'interactions' || t.id === 'slots') setPreviewMode('interactive');
                      else setPreviewMode('app');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                        : 'bg-[#0B141A] border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  nav.navigate({ surface: 'admin-dashboard', adminSection: 'chat_list_animations' })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border bg-gradient-to-r from-[#25D366]/20 to-[#00A884]/20 border-[#25D366]/50 text-[#25D366] hover:bg-[#25D366]/30 transition-colors ml-auto"
                title="Open WhatsApp-style Chat List Animations Manager"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Chat List Animations &rarr;</span>
              </button>
            </div>

            {/* TAB 0: 6-PRINCIPLE MOTION ENGINE CONTROL + LIVE INTERACTIVE PREVIEWS */}
            {activeTab === 'motion' && (
              <div className="space-y-4">
                {/* Master Speed, Intensity, Reduced Motion Controls */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5">
                        <Gauge className="w-3.5 h-3.5 text-[#25D366]" />
                        Speed Multiplier
                      </span>
                      <span className="text-xs font-mono font-bold text-[#25D366] tabular-nums">
                        {draftMotion.speedMultiplier.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="2.0"
                      step="0.05"
                      value={draftMotion.speedMultiplier}
                      onChange={(e) =>
                        updateMotionRoot({ speedMultiplier: Number(e.target.value) })
                      }
                      className="w-full accent-[#25D366]"
                    />
                    <div className="flex justify-between text-[10px] text-[#8696A0]">
                      <span>0.5x Smooth</span>
                      <span>1.0x Studio</span>
                      <span>2.0x Snappy</span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-[#38BDF8]" />
                        Motion Intensity
                      </span>
                      <span className="text-xs font-mono font-bold text-[#38BDF8] tabular-nums">
                        {draftMotion.intensity.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.25"
                      max="1.5"
                      step="0.05"
                      value={draftMotion.intensity}
                      onChange={(e) => updateMotionRoot({ intensity: Number(e.target.value) })}
                      className="w-full accent-[#38BDF8]"
                    />
                    <div className="flex justify-between text-[10px] text-[#8696A0]">
                      <span>0.25 Subtle</span>
                      <span>1.0 Balanced</span>
                      <span>1.5 Bold</span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 flex flex-col justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#E9EDEF]">OS Reduced Motion</p>
                      <p className="text-[11px] text-[#8696A0]">
                        Respect device accessibility reduced-motion setting automatically.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draftMotion.respectReducedMotion}
                      onClick={() =>
                        updateMotionRoot({
                          respectReducedMotion: !draftMotion.respectReducedMotion,
                        })
                      }
                      className={`w-full py-2 rounded-lg text-xs font-bold transition-colors ${
                        draftMotion.respectReducedMotion
                          ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {draftMotion.respectReducedMotion ? 'Honoring Device Pref' : 'Ignored (Override)'}
                    </button>
                  </div>
                </div>

                {/* 6 Interactive Principle Control + Real Component Cards */}
                <MotionOverrideProvider motionSystem={draftMotion}>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {/* 01 · Sink, then spring */}
                    <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-[#25D366]">
                            01 · SCALE {Math.round(draftMotion.principles.sinkSpring.pressScale * 100)}% · SPRINGS BACK
                          </span>
                          <h3 className="text-sm font-bold text-[#E9EDEF]">Sink, then spring.</h3>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftMotion.principles.sinkSpring.enabled}
                          onClick={() =>
                            updatePrinciple('sinkSpring', {
                              enabled: !draftMotion.principles.sinkSpring.enabled,
                            })
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                            draftMotion.principles.sinkSpring.enabled
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {draftMotion.principles.sinkSpring.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] text-[#8696A0]">
                          Press scale ({draftMotion.principles.sinkSpring.pressScale.toFixed(2)})
                        </span>
                        <input
                          type="range"
                          min="0.90"
                          max="0.98"
                          step="0.01"
                          value={draftMotion.principles.sinkSpring.pressScale}
                          onChange={(e) =>
                            updatePrinciple('sinkSpring', { pressScale: Number(e.target.value) })
                          }
                          className="w-32 accent-[#25D366]"
                        />
                      </div>
                      <div className="pt-1 flex items-center gap-2">
                        <SinkSpringButton
                          onClick={() => setPreviewNonce((n) => n + 1)}
                          className="flex-1 min-h-[44px] rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold shadow-md"
                        >
                          Press &amp; Release Button (Live Sink)
                        </SinkSpringButton>
                      </div>
                    </div>

                    {/* 02 · Resist the pull */}
                    <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-[#38BDF8]">
                            02 · FINGER 100% → LIST {Math.round(draftMotion.principles.pullResistance.ratio * 100)}%
                          </span>
                          <h3 className="text-sm font-bold text-[#E9EDEF]">Resist the pull.</h3>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftMotion.principles.pullResistance.enabled}
                          onClick={() =>
                            updatePrinciple('pullResistance', {
                              enabled: !draftMotion.principles.pullResistance.enabled,
                            })
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                            draftMotion.principles.pullResistance.enabled
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {draftMotion.principles.pullResistance.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] text-[#8696A0]">
                          Resistance ratio ({Math.round(draftMotion.principles.pullResistance.ratio * 100)}%)
                        </span>
                        <input
                          type="range"
                          min="0.20"
                          max="0.55"
                          step="0.01"
                          value={draftMotion.principles.pullResistance.ratio}
                          onChange={(e) =>
                            updatePrinciple('pullResistance', { ratio: Number(e.target.value) })
                          }
                          className="w-32 accent-[#38BDF8]"
                        />
                      </div>
                      <PullResistanceContainer
                        onRefresh={async () => {
                          setDemoPullCount((c) => c + 1);
                        }}
                        className="h-24 rounded-xl bg-[#111B21] border border-[#222E35] overflow-y-auto px-3 py-2"
                      >
                        <div className="space-y-1.5 text-[11px] text-[#8696A0]">
                          <p className="text-[#E9EDEF] font-semibold">
                            Touch &amp; drag down inside this box (refreshed {demoPullCount}x)
                          </p>
                          <p>List yields at {Math.round(draftMotion.principles.pullResistance.ratio * 100)}% then springs home.</p>
                        </div>
                      </PullResistanceContainer>
                    </div>

                    {/* 03 · Roll, don't jump */}
                    <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                            03 · DIGITS ROLL · {draftMotion.principles.rollingDigits.staggerMs} MS APART
                          </span>
                          <h3 className="text-sm font-bold text-[#E9EDEF]">Roll, don&apos;t jump.</h3>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftMotion.principles.rollingDigits.enabled}
                          onClick={() =>
                            updatePrinciple('rollingDigits', {
                              enabled: !draftMotion.principles.rollingDigits.enabled,
                            })
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                            draftMotion.principles.rollingDigits.enabled
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {draftMotion.principles.rollingDigits.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-[11px] text-[#8696A0]">
                        <span>Roll Duration ({draftMotion.principles.rollingDigits.durationMs}ms)</span>
                        <input
                          type="range"
                          min="250"
                          max="950"
                          step="25"
                          value={draftMotion.principles.rollingDigits.durationMs}
                          onChange={(e) =>
                            updatePrinciple('rollingDigits', { durationMs: Number(e.target.value) })
                          }
                          className="w-32 accent-amber-400"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-[#111B21] border border-[#222E35] px-3 py-2.5">
                        <div className="text-2xl font-display font-bold text-[#25D366]">
                          <RollingNumber
                            value={demoRollValue}
                            format={(n) => Math.round(n).toLocaleString()}
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <SinkSpringButton
                            onClick={() => setDemoRollValue((v) => v + 1)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-xs font-bold text-[#E9EDEF]"
                          >
                            +1
                          </SinkSpringButton>
                          <SinkSpringButton
                            onClick={() => setDemoRollValue((v) => v + 285)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#25D366]/20 text-xs font-bold text-[#25D366]"
                          >
                            +285
                          </SinkSpringButton>
                        </div>
                      </div>
                    </div>

                    {/* 04 · Lift, then make room */}
                    <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-purple-400">
                            04 · LIFT {Math.round(draftMotion.principles.liftReorder.liftScale * 100)}% · SLIDE {draftMotion.principles.liftReorder.slideMs} MS
                          </span>
                          <h3 className="text-sm font-bold text-[#E9EDEF]">Lift, then make room.</h3>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftMotion.principles.liftReorder.enabled}
                          onClick={() =>
                            updatePrinciple('liftReorder', {
                              enabled: !draftMotion.principles.liftReorder.enabled,
                            })
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                            draftMotion.principles.liftReorder.enabled
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {draftMotion.principles.liftReorder.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <LiftReorderList
                        items={demoLiftItems}
                        onReorder={setDemoLiftItems}
                        keyExtractor={(i) => i.id}
                        className="space-y-1.5"
                        renderItem={(item) => (
                          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#111B21] border border-[#222E35] px-3 py-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <LiftDragHandle />
                              <span className="text-xs font-medium text-[#E9EDEF] truncate">
                                {item.title}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-[#8696A0]">{item.tag}</span>
                          </div>
                        )}
                      />
                    </div>

                    {/* 05 · Fast, then slow */}
                    <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                            05 · EASE-OUT · {draftMotion.principles.easeOutNav.durationMs} MS
                          </span>
                          <h3 className="text-sm font-bold text-[#E9EDEF]">Fast, then slow.</h3>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftMotion.principles.easeOutNav.enabled}
                          onClick={() =>
                            updatePrinciple('easeOutNav', {
                              enabled: !draftMotion.principles.easeOutNav.enabled,
                            })
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                            draftMotion.principles.easeOutNav.enabled
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {draftMotion.principles.easeOutNav.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-[11px] text-[#8696A0]">
                        <span>Ease-Out Duration ({draftMotion.principles.easeOutNav.durationMs}ms)</span>
                        <input
                          type="range"
                          min="180"
                          max="600"
                          step="10"
                          value={draftMotion.principles.easeOutNav.durationMs}
                          onChange={(e) =>
                            updatePrinciple('easeOutNav', { durationMs: Number(e.target.value) })
                          }
                          className="w-32 accent-[#25D366]"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <SinkSpringButton
                          onClick={() => {
                            setDemoEaseOpen(true);
                            setDemoEaseNonce((n) => n + 1);
                          }}
                          className="px-3 py-2 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
                        >
                          Replay Ease-Out Card
                        </SinkSpringButton>
                        {demoEaseOpen && (
                          <EaseOutSurface
                            key={demoEaseNonce}
                            direction="left"
                            className="flex-1 rounded-xl bg-[#111B21] border border-[#25D366]/35 px-3 py-2 text-xs text-[#E9EDEF]"
                          >
                            Fast launch → velvet settle
                          </EaseOutSurface>
                        )}
                      </div>
                    </div>

                    {/* 06 · Draw the win */}
                    <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-[#25D366]">
                            06 · CIRCLE, THEN TICK · {draftMotion.principles.drawWinSuccess.durationMs} MS
                          </span>
                          <h3 className="text-sm font-bold text-[#E9EDEF]">Draw the win.</h3>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftMotion.principles.drawWinSuccess.enabled}
                          onClick={() =>
                            updatePrinciple('drawWinSuccess', {
                              enabled: !draftMotion.principles.drawWinSuccess.enabled,
                            })
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                            draftMotion.principles.drawWinSuccess.enabled
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {draftMotion.principles.drawWinSuccess.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-[11px] text-[#8696A0]">
                        <span>Draw Duration ({draftMotion.principles.drawWinSuccess.durationMs}ms)</span>
                        <input
                          type="range"
                          min="250"
                          max="800"
                          step="10"
                          value={draftMotion.principles.drawWinSuccess.durationMs}
                          onChange={(e) =>
                            updatePrinciple('drawWinSuccess', { durationMs: Number(e.target.value) })
                          }
                          className="w-32 accent-[#25D366]"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-[#111B21] border border-[#222E35] px-3 py-2">
                        <DrawWinCheckmark
                          playKey={demoWinNonce}
                          size={34}
                          label="Verified Completion"
                        />
                        <SinkSpringButton
                          onClick={() => setDemoWinNonce((n) => n + 1)}
                          className="px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold"
                        >
                          Replay Win
                        </SinkSpringButton>
                      </div>
                    </div>
                  </div>
                </MotionOverrideProvider>
              </div>
            )}

            {/* TAB 1: APP LOADING & SPLASH */}
            {activeTab === 'loading' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#E9EDEF]">Global App Loader Style</p>
                    <p className="text-[11px] text-[#8696A0]">
                      Controls route suspense loaders, lazy view placeholders, and live shimmer skeletons across the app.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={loadingCtrl.enabled}
                    onClick={() => updateLoading({ enabled: !loadingCtrl.enabled })}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                      loadingCtrl.enabled
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'bg-[#202C33] text-[#8696A0]'
                    }`}
                  >
                    {loadingCtrl.enabled ? 'Loader Anim ON' : 'Loader Static'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {LOADER_STYLE_OPTIONS.map((opt) => {
                    const selected = loadingCtrl.loaderStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          updateLoading({ loaderStyle: opt.id });
                          setPreviewMode('loader');
                        }}
                        className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-2.5 ${
                          selected
                            ? 'bg-[#25D366]/12 border-[#25D366] text-[#E9EDEF]'
                            : 'bg-[#0B141A] border-[#222E35] text-[#8696A0] hover:border-[#2A3942]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="text-xs font-bold text-[#E9EDEF]">{opt.label}</span>
                          {selected && <Check className="w-3.5 h-3.5 text-[#25D366]" />}
                        </div>
                        <div className="h-10 flex items-center justify-center rounded-lg bg-[#111B21]/90 border border-white/5 px-2">
                          <NexusLoader
                            compact
                            styleOverride={opt.id}
                            accentColorOverride={loadingCtrl.accentColor}
                            textOverride=""
                          />
                        </div>
                        <p className="text-[10px] text-[#8696A0]">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Skeleton, Speed, Accent & Caption */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#E9EDEF]">Skeleton Shimmer</span>
                      <button
                        type="button"
                        onClick={() => updateLoading({ skeletonShimmer: !loadingCtrl.skeletonShimmer })}
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          loadingCtrl.skeletonShimmer
                            ? 'bg-[#25D366] text-[#0B141A]'
                            : 'bg-[#202C33] text-[#8696A0]'
                        }`}
                      >
                        {loadingCtrl.skeletonShimmer ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                      <span>Shimmer Sweep Speed</span>
                      <span className="font-mono text-[#25D366] font-bold">
                        {loadingCtrl.skeletonSpeed.toFixed(1)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.1}
                      value={loadingCtrl.skeletonSpeed}
                      onChange={(e) => updateLoading({ skeletonSpeed: Number(e.target.value) })}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#E9EDEF]">Loader Accent Color</span>
                      <span className="text-[11px] font-mono text-[#8696A0]">
                        {loadingCtrl.accentColor}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(loadingCtrl.accentColor) ? loadingCtrl.accentColor : '#25D366'}
                        onChange={(e) => updateLoading({ accentColor: e.target.value.toUpperCase() })}
                        className="w-10 h-9 rounded-lg bg-transparent border border-[#2A3942] cursor-pointer p-0.5 shrink-0"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {ACCENT_PRESETS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => updateLoading({ accentColor: hex })}
                            className={`w-6 h-6 rounded-md border ${
                              loadingCtrl.accentColor.toUpperCase() === hex
                                ? 'border-white ring-1 ring-[#25D366]'
                                : 'border-[#2A3942]'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <label className="block rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-1.5">
                  <span className="text-xs font-semibold text-[#E9EDEF]">
                    Global Loading Caption Text
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    value={loadingCtrl.loadingText}
                    onChange={(e) => updateLoading({ loadingText: e.target.value })}
                    placeholder="Loading NEXUS CHAT PRO..."
                    className="w-full h-10 px-3 rounded-xl bg-[#111B21] border border-[#222E35] text-xs text-[#E9EDEF]"
                  />
                </label>

                {/* Corner App Logo During Background Loading */}
                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#E9EDEF]">
                        Corner App Logo During Background Loading
                      </p>
                      <p className="text-[11px] text-[#8696A0]">
                        Displays your animated app logo subtly in the corner whenever background data or sync tasks run.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={loadingCtrl.cornerLogoEnabled !== false}
                      onClick={() =>
                        updateLoading({ cornerLogoEnabled: loadingCtrl.cornerLogoEnabled === false })
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        loadingCtrl.cornerLogoEnabled !== false
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {loadingCtrl.cornerLogoEnabled !== false ? 'Corner Logo ON' : 'Corner Logo OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="block text-[11px] text-[#8696A0] mb-1.5">Corner Position</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'top-right', label: 'Top Right' },
                            { id: 'top-left', label: 'Top Left' },
                            { id: 'bottom-right', label: 'Bottom Right' },
                            { id: 'bottom-left', label: 'Bottom Left' },
                          ] as const
                        ).map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() => {
                              updateLoading({ cornerPosition: pos.id, cornerLogoEnabled: true });
                              setPreviewMode('app');
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                              (loadingCtrl.cornerPosition || 'top-right') === pos.id
                                ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                                : 'bg-[#111B21] border-[#222E35] text-[#8696A0]'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="text-[11px] text-[#8696A0]">
                      Corner Sync Label (Optional)
                      <input
                        type="text"
                        maxLength={32}
                        value={loadingCtrl.cornerLabel ?? 'Syncing...'}
                        onChange={(e) => updateLoading({ cornerLabel: e.target.value })}
                        placeholder="Syncing..."
                        className="mt-1.5 w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#222E35] text-xs text-[#E9EDEF]"
                      />
                    </label>
                  </div>
                </div>

                {/* Startup Splash Quick Control Bridge */}
                {systemConfig && onSaveSystemConfig && (
                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#E9EDEF]">
                          App Entry Loading Time &amp; Startup Splash
                        </p>
                        <p className="text-[11px] text-[#8696A0]">
                          Control how long the entry animation shows before opening the app (synced with Firestore).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSplashDraft((p) => ({ ...p, enabled: !p.enabled }));
                          setSplashDirty(true);
                        }}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                          splashDraft.enabled
                            ? 'bg-[#25D366] text-[#0B141A]'
                            : 'bg-[#202C33] text-[#8696A0]'
                        }`}
                      >
                        {splashDraft.enabled ? 'Entry Splash ON' : 'Instant Entry (0s)'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#8696A0]">Entry Splash Time</span>
                          <span className="font-mono font-bold text-[#25D366]">
                            {!splashDraft.enabled
                              ? '0.0s (Instant)'
                              : `${(splashDraft.durationMs / 1000).toFixed(2)}s`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={500}
                          max={5000}
                          step={50}
                          value={splashDraft.durationMs}
                          onChange={(e) => {
                            setSplashDraft((p) => ({
                              ...p,
                              enabled: true,
                              durationMs: Number(e.target.value),
                            }));
                            setSplashDirty(true);
                          }}
                          className="w-full accent-[#25D366]"
                        />
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSplashDraft((p) => ({ ...p, enabled: false }));
                              setSplashDirty(true);
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                              !splashDraft.enabled
                                ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                                : 'bg-[#111B21] border-[#222E35] text-[#8696A0]'
                            }`}
                          >
                            0s
                          </button>
                          {[500, 750, 1200, 2200, 3500].map((ms) => (
                            <button
                              key={ms}
                              type="button"
                              onClick={() => {
                                setSplashDraft((p) => ({ ...p, enabled: true, durationMs: ms }));
                                setSplashDirty(true);
                              }}
                              className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                                splashDraft.enabled && splashDraft.durationMs === ms
                                  ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                                  : 'bg-[#111B21] border-[#222E35] text-[#8696A0]'
                              }`}
                            >
                              {(ms / 1000).toFixed(1)}s
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 bg-[#111B21] rounded-xl px-3 py-2 border border-[#222E35]">
                        <span className="text-xs text-[#E9EDEF]">Tap-to-Skip Splash</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSplashDraft((p) => ({ ...p, tapToSkip: !(p.tapToSkip !== false) }));
                            setSplashDirty(true);
                          }}
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            splashDraft.tapToSkip !== false
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {splashDraft.tapToSkip !== false ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {SPLASH_LOADER_OPTIONS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSplashDraft((p) => ({ ...p, loadingStyle: item.id }));
                            setSplashDirty(true);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            (splashDraft.loadingStyle || 'bar') === item.id
                              ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                              : 'bg-[#111B21] border-[#222E35] text-[#8696A0]'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: ALL 14 UI & SCREEN SLOTS ("ANYTHING") */}
            {activeTab === 'slots' && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={slotSearch}
                      onChange={(e) => setSlotSearch(e.target.value)}
                      placeholder="Filter UI slots (e.g. login, modal, chat, profile)..."
                      className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] focus:border-[#25D366] focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applySlotsPreset('cyber')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#53BDEB]/15 border border-[#53BDEB]/40 text-[11px] font-semibold text-[#53BDEB]"
                    >
                      Cyber Pro
                    </button>
                    <button
                      type="button"
                      onClick={() => applySlotsPreset('funny')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 text-[11px] font-semibold text-[#25D366]"
                    >
                      Funny Bouncy
                    </button>
                    <button
                      type="button"
                      onClick={() => applySlotsPreset('crisp')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                    >
                      Crisp Default
                    </button>
                    <button
                      type="button"
                      onClick={() => applySlotsPreset('calm')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
                    >
                      Minimal Calm
                    </button>
                    <button
                      type="button"
                      onClick={() => applySlotsPreset('zero')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300"
                    >
                      Zero Motion
                    </button>
                  </div>
                </div>

                {previewSlotKey && (
                  <div className="p-3 rounded-xl bg-[#0B141A] border border-[#25D366]/40 flex items-center justify-between gap-3">
                    <div
                      key={previewNonce}
                      className={`px-3 py-1.5 rounded-lg bg-[#005C4B] text-xs text-[#E9EDEF] font-medium cwf-slot-demo-${resolvedSlots[previewSlotKey].style}`}
                    >
                      Playing: {GLOBAL_SLOT_LABELS.find((s) => s.key === previewSlotKey)?.label} (
                      {resolvedSlots[previewSlotKey].style})
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewNonce((n) => n + 1)}
                      className="px-2.5 py-1 rounded-lg bg-[#202C33] text-[11px] text-[#25D366] font-semibold flex items-center gap-1"
                    >
                      <Play className="w-3 h-3" />
                      Replay
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredSlots.map((slot) => {
                    const cfg = resolvedSlots[slot.key];
                    return (
                      <div
                        key={slot.key}
                        className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                              {slot.label}
                            </p>
                            <p className="text-[10px] text-[#8696A0] truncate">{slot.target}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewSlotKey(slot.key);
                                setPreviewNonce((n) => n + 1);
                                setPreviewMode('interactive');
                              }}
                              className="px-2 py-0.5 rounded bg-[#202C33] text-[10px] text-[#8696A0] hover:text-[#25D366]"
                            >
                              Test
                            </button>
                            <button
                              type="button"
                              onClick={() => updateSlot(slot.key, { enabled: !cfg.enabled })}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                cfg.enabled
                                  ? 'bg-[#25D366] text-[#0B141A]'
                                  : 'bg-[#202C33] text-[#8696A0]'
                              }`}
                            >
                              {cfg.enabled ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 items-center">
                          <select
                            value={cfg.style}
                            disabled={!cfg.enabled}
                            onChange={(e) =>
                              updateSlot(slot.key, {
                                style: e.target.value as GlobalAnimationSlotStyle,
                              })
                            }
                            className="col-span-1 h-7 px-1.5 rounded-lg bg-[#111B21] border border-[#222E35] text-[11px] text-[#E9EDEF] disabled:opacity-50"
                          >
                            {SLOT_STYLE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <div className="col-span-1 flex items-center gap-1">
                            <input
                              type="range"
                              min={0.5}
                              max={2.5}
                              step={0.1}
                              value={cfg.speed}
                              onChange={(e) =>
                                updateSlot(slot.key, { speed: Number(e.target.value) })
                              }
                              className="w-full accent-[#25D366]"
                            />
                            <span className="text-[10px] font-mono text-[#8696A0] w-7 text-right">
                              {cfg.speed.toFixed(1)}x
                            </span>
                          </div>
                          <div className="col-span-1 flex items-center gap-1">
                            <input
                              type="range"
                              min={80}
                              max={800}
                              step={20}
                              value={cfg.durationMs}
                              onChange={(e) =>
                                updateSlot(slot.key, { durationMs: Number(e.target.value) })
                              }
                              className="w-full accent-[#25D366]"
                            />
                            <span className="text-[10px] font-mono text-[#8696A0] w-9 text-right">
                              {cfg.durationMs}ms
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 3: BUTTONS, RIPPLES & MICRO-FX */}
            {activeTab === 'interactions' && (
              <div className="space-y-4">
                {/* Global Speed Multiplier */}
                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Gauge className="w-4 h-4 text-[#53BDEB]" />
                      <div>
                        <p className="text-xs font-bold text-[#E9EDEF]">Global Motion Speed Multiplier</p>
                        <p className="text-[11px] text-[#8696A0]">
                          Scales every UI slot, ripple wave, and skeleton shimmer speed simultaneously.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-[#25D366]">
                        {interCtrl.globalSpeedMultiplier.toFixed(2)}x
                      </span>
                      {Math.abs(interCtrl.globalSpeedMultiplier - 1) > 0.01 && (
                        <button
                          type="button"
                          onClick={() => updateInteraction({ globalSpeedMultiplier: 1 })}
                          className="text-[10px] px-2 py-0.5 rounded bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]"
                        >
                          1.0x
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.05}
                    value={interCtrl.globalSpeedMultiplier}
                    onChange={(e) =>
                      updateInteraction({ globalSpeedMultiplier: Number(e.target.value) })
                    }
                    className="w-full accent-[#53BDEB] cursor-pointer"
                  />
                </div>

                {/* Button Interaction Style */}
                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#E9EDEF]">Global Button Interactions</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          buttons: { ...p.buttons, enabled: !p.buttons.enabled },
                        }))
                      }
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        draft.buttons.enabled
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {draft.buttons.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {BUTTON_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            buttons: { ...p.buttons, style: opt.value },
                          }))
                        }
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                          draft.buttons.style === opt.value
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#111B21] border-[#222E35] text-[#8696A0]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                    <span>Button Transition Duration</span>
                    <span className="font-mono text-[#25D366] font-bold">
                      {draft.buttons.durationMs}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={480}
                    step={10}
                    value={draft.buttons.durationMs}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        buttons: { ...p.buttons, durationMs: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#25D366]"
                  />
                </div>

                {/* Click Ripples */}
                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-[#E9EDEF]">Global Touch &amp; Click Ripples</p>
                      <p className="text-[11px] text-[#8696A0]">
                        Shows fluid radial ripple waves whenever tapping buttons, tabs, or cards.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateInteraction({ ripplesEnabled: !interCtrl.ripplesEnabled })}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        interCtrl.ripplesEnabled
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {interCtrl.ripplesEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="text-[11px] text-[#8696A0]">Ripple Tint Color</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(interCtrl.rippleColor) ? interCtrl.rippleColor : '#25D366'}
                          onChange={(e) =>
                            updateInteraction({ rippleColor: e.target.value.toUpperCase() })
                          }
                          className="w-9 h-8 rounded bg-transparent border border-[#2A3942] cursor-pointer p-0.5"
                        />
                        {ACCENT_PRESETS.slice(0, 5).map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => updateInteraction({ rippleColor: hex })}
                            className={`w-6 h-6 rounded-md border ${
                              interCtrl.rippleColor.toUpperCase() === hex
                                ? 'border-white ring-1 ring-[#25D366]'
                                : 'border-[#2A3942]'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#8696A0]">Ripple Duration</span>
                        <span className="font-mono text-[#25D366] font-bold">
                          {interCtrl.rippleDurationMs}ms
                        </span>
                      </div>
                      <input
                        type="range"
                        min={200}
                        max={900}
                        step={20}
                        value={interCtrl.rippleDurationMs}
                        onChange={(e) =>
                          updateInteraction({ rippleDurationMs: Number(e.target.value) })
                        }
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                  </div>
                </div>

                {/* Individual Micro-FX Switches */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        key: 'iconHoverEnabled',
                        title: 'Icon Hover & Tap Animations',
                        desc: 'Animated search, bell, send, phone & QR icons',
                      },
                      {
                        key: 'badgePulseEnabled',
                        title: 'Badge & Online Pulse FX',
                        desc: 'Unread counter pop & live online glow ring',
                      },
                      {
                        key: 'likeHeartBurst',
                        title: 'Like & Reaction Heart Burst',
                        desc: 'Expressive pop on likes & emoji reactions',
                      },
                      {
                        key: 'cardStaggerEnabled',
                        title: 'Card & Section Reveal FX',
                        desc: 'Smooth staggered reveal for lists & drawers',
                      },
                      {
                        key: 'messageSendEffect',
                        title: 'Chat Message Send/Receive FX',
                        desc: 'Bubble slide & pop when sending messages',
                      },
                    ] as const
                  ).map((item) => {
                    const enabled = interCtrl[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => updateInteraction({ [item.key]: !enabled })}
                        className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#E9EDEF] truncate">{item.title}</p>
                          <p className="text-[10.5px] text-[#8696A0] truncate">{item.desc}</p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            enabled ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {enabled ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 4: LOGO, APP NAME & PAGE TRANSITIONS */}
            {activeTab === 'brand' && (
              <div className="space-y-4">
                {/* Brand Logo Animation */}
                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#E9EDEF]">Global Brand Logo Animation</p>
                      <p className="text-[11px] text-[#8696A0]">
                        Applies across navigation headers, login screen, and admin top bar.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          logo: { ...p.logo, enabled: !p.logo.enabled },
                        }))
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        draft.logo.enabled
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {draft.logo.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {LOGO_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            logo: { ...p.logo, style: opt.value },
                          }))
                        }
                        className={`px-2.5 py-2 rounded-xl border text-xs font-semibold ${
                          draft.logo.style === opt.value
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#111B21] border-[#222E35] text-[#8696A0]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#8696A0]">Logo Scale</span>
                        <span className="font-mono text-[#25D366] font-bold">
                          {draft.logo.sizeScale.toFixed(2)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.7}
                        max={1.5}
                        step={0.05}
                        value={draft.logo.sizeScale}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            logo: { ...p.logo, sizeScale: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#8696A0]">Logo Speed</span>
                        <span className="font-mono text-[#25D366] font-bold">
                          {draft.logo.speed.toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.5}
                        step={0.1}
                        value={draft.logo.speed}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            logo: { ...p.logo, speed: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                  </div>
                </div>

                {/* App Name Animation */}
                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#E9EDEF]">Animated App Name Effect</p>
                      <p className="text-[11px] text-[#8696A0]">
                        Applies to {branding.appName || 'NEXUS CHAT PRO'} headers &amp; splash lockup.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          appNameAnim: { ...activeNameAnim, enabled: !activeNameAnim.enabled },
                        }))
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        activeNameAnim.enabled
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {activeNameAnim.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="text-[11px] text-[#8696A0]">
                      Effect Style
                      <select
                        value={activeNameAnim.style}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            appNameAnim: {
                              ...activeNameAnim,
                              style: e.target.value as AppNameAnimationStyle,
                            },
                          }))
                        }
                        className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#222E35] text-xs text-[#E9EDEF]"
                      >
                        {NAME_STYLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-[11px] text-[#8696A0]">
                      Direction
                      <select
                        value={activeNameAnim.direction}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            appNameAnim: {
                              ...activeNameAnim,
                              direction: e.target.value as 'left' | 'right' | 'up' | 'down',
                            },
                          }))
                        }
                        className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#222E35] text-xs text-[#E9EDEF]"
                      >
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                        <option value="up">Up</option>
                        <option value="down">Down</option>
                      </select>
                    </label>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#8696A0]">Name Speed</span>
                        <span className="font-mono text-[#25D366] font-bold">
                          {activeNameAnim.speed.toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.5}
                        step={0.1}
                        value={activeNameAnim.speed}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            appNameAnim: { ...activeNameAnim, speed: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[#25D366] mt-2"
                      />
                    </div>
                  </div>
                </div>

                {/* Page Transition */}
                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#E9EDEF]">Global Page Transition Engine</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          pageTransition: {
                            ...p.pageTransition,
                            enabled: !p.pageTransition.enabled,
                          },
                        }))
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        draft.pageTransition.enabled
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {draft.pageTransition.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {PAGE_TRANSITION_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            pageTransition: { ...p.pageTransition, style: opt.value },
                          }))
                        }
                        className={`px-2 py-2 rounded-xl border text-[11px] font-semibold ${
                          draft.pageTransition.style === opt.value
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#111B21] border-[#222E35] text-[#8696A0]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                    <span>Transition Duration</span>
                    <span className="font-mono text-[#25D366] font-bold">
                      {draft.pageTransition.durationMs}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={120}
                    max={600}
                    step={20}
                    value={draft.pageTransition.durationMs}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        pageTransition: { ...p.pageTransition, durationMs: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#25D366]"
                  />
                </div>
              </div>
            )}

            {/* TAB 5: BACKGROUND FX & PERFORMANCE */}
            {activeTab === 'background' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#E9EDEF]">
                    Target Screen / Scope
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {PAGE_SCOPES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setScope(item.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border ${
                          scope === item.id
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#0B141A] border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#E9EDEF]">
                    Animated Background Effect
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {EFFECT_OPTIONS.map((opt) => {
                      const selected = currentBg.effect === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateScopedBg({ effect: opt.id })}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            selected
                              ? 'bg-[#25D366]/12 border-[#25D366] text-[#E9EDEF]'
                              : 'bg-[#0B141A] border-[#222E35] text-[#8696A0] hover:border-[#2A3942] hover:text-[#E9EDEF]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#E9EDEF]">{opt.label}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-[#25D366]" />}
                          </div>
                          <p className="text-[11px] text-[#8696A0] mt-0.5">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#E9EDEF]">Background Speed</span>
                      <span className="font-mono font-bold text-[#25D366]">
                        {currentBg.speed.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={3}
                      step={0.05}
                      value={currentBg.speed}
                      onChange={(e) => updateScopedBg({ speed: Number(e.target.value) })}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#E9EDEF]">Visibility / Opacity</span>
                      <span className="font-mono font-bold text-[#25D366]">
                        {Math.round(currentBg.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      step={1}
                      value={Math.round(currentBg.opacity * 100)}
                      onChange={(e) => updateScopedBg({ opacity: Number(e.target.value) / 100 })}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#E9EDEF]">Particle / Object Density</span>
                      <span className="font-mono font-bold text-[#25D366]">
                        {currentBg.intensity}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={currentBg.intensity}
                      onChange={(e) => updateScopedBg({ intensity: Number(e.target.value) })}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#E9EDEF]">Backdrop Blur</span>
                      <span className="font-mono font-bold text-[#25D366]">{currentBg.blurPx}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={currentBg.blurPx}
                      onChange={(e) => updateScopedBg({ blurPx: Number(e.target.value) })}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-[#25D366]" />
                      <span>Ambient Gradient Layer</span>
                    </span>
                    {currentBg.gradientCss && (
                      <button
                        type="button"
                        onClick={() => updateScopedBg({ gradientCss: '' })}
                        className="text-[11px] text-rose-400 hover:underline"
                      >
                        Clear gradient
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {GRADIENT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          updateScopedBg({
                            gradientCss: preset.css,
                            effect:
                              currentBg.effect === 'none' ? 'gradient-wave' : currentBg.effect,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] hover:border-[#25D366] text-[11px] font-medium text-[#E9EDEF]"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={currentBg.gradientCss}
                    onChange={(e) => updateScopedBg({ gradientCss: e.target.value })}
                    placeholder="Optional CSS gradient (e.g. radial-gradient(...))"
                    className="w-full h-10 px-3.5 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-mono text-[#E9EDEF]"
                  />
                </div>

                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#25D366]" />
                      <span>Custom Background Image</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleUploadBgImage}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {uploading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
                        ) : (
                          <Upload className="w-3.5 h-3.5 text-[#25D366]" />
                        )}
                        <span>{uploading ? 'Processing...' : 'Upload Image'}</span>
                      </button>
                      {currentBg.imageUrl && (
                        <button
                          type="button"
                          onClick={() => updateScopedBg({ imageUrl: '' })}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 text-xs font-semibold flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="url"
                    value={currentBg.imageUrl}
                    onChange={(e) => updateScopedBg({ imageUrl: e.target.value })}
                    placeholder="Paste https:// image URL or upload an image file above"
                    className="w-full h-10 px-3.5 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-mono text-[#E9EDEF]"
                  />
                </div>
              </div>
            )}

            {/* Shared Android Performance & Accessibility Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setDraft((p) => ({ ...p, lightweightMode: !p.lightweightMode }))}
                className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3 text-left"
              >
                <div>
                  <p className="text-xs font-semibold text-[#E9EDEF]">Lightweight Android Mode</p>
                  <p className="text-[11px] text-[#8696A0]">
                    Reduces blur &amp; particle load on low-end phones
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    draft.lightweightMode
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-[#202C33] text-[#8696A0]'
                  }`}
                >
                  {draft.lightweightMode ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setDraft((p) => ({ ...p, respectReducedMotion: !p.respectReducedMotion }))
                }
                className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3 text-left"
              >
                <div>
                  <p className="text-xs font-semibold text-[#E9EDEF]">Respect System Motion Prefs</p>
                  <p className="text-[11px] text-[#8696A0]">Honors OS prefers-reduced-motion</p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    draft.respectReducedMotion
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-[#202C33] text-[#8696A0]'
                  }`}
                >
                  {draft.respectReducedMotion ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                {error}
              </div>
            )}

            {/* Save Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#222E35]">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleResetAll()}
                  className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#8696A0]" />
                  <span>Reset All Defaults</span>
                </button>
                {toast && (
                  <span className="text-xs font-medium text-[#25D366] flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>{toast}</span>
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] disabled:opacity-50 flex items-center gap-1.5"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{saving ? 'Saving...' : 'Save All Loading & Animations'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Live User View Preview Column */}
        <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-4 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#25D366]" />
              <h3 className="text-sm font-display font-bold text-[#E9EDEF]">Live Simulator</h3>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[#0B141A] p-0.5 border border-[#222E35]">
              {(
                [
                  { id: 'motion', label: '6-Motion' },
                  { id: 'loader', label: 'Loader' },
                  { id: 'interactive', label: 'UI FX' },
                  { id: 'app', label: 'Screen' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPreviewMode(m.id)}
                  className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors ${
                    previewMode === m.id
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'text-[#8696A0] hover:text-[#E9EDEF]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div
            style={
              {
                '--cwf-bg-speed': String(currentBg.speed || 1),
                '--cwf-ripple-color': interCtrl.rippleColor,
                '--cwf-ripple-dur': `${interCtrl.rippleDurationMs}ms`,
                '--cwf-skeleton-dur': `${Math.round(
                  1350 / (Math.max(0.5, loadingCtrl.skeletonSpeed) * interCtrl.globalSpeedMultiplier)
                )}ms`,
              } as React.CSSProperties
            }
            className="mx-auto w-full max-w-[270px] aspect-[9/16] rounded-[28px] border-[5px] border-[#2A3942] overflow-hidden shadow-2xl relative bg-[#0B141A] flex flex-col"
          >
            {/* Preview Image Layer */}
            {currentBg.imageUrl && (
              <img
                src={currentBg.imageUrl}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
                style={{
                  opacity: draft.enabled ? currentBg.opacity : 0.1,
                  filter: currentBg.blurPx > 0 ? `blur(${currentBg.blurPx}px)` : undefined,
                  transform: currentBg.blurPx > 0 ? 'scale(1.06)' : undefined,
                }}
              />
            )}

            {/* Preview Gradient Layer */}
            {draft.enabled && (currentBg.gradientCss || currentBg.effect === 'gradient-wave') && (
              <div
                className={
                  currentBg.effect === 'gradient-wave'
                    ? 'cwf-bg-gradient-wave absolute -inset-6'
                    : 'absolute inset-0'
                }
                style={{
                  opacity: currentBg.opacity * 0.85,
                  background:
                    currentBg.gradientCss ||
                    'radial-gradient(circle at 20% 25%, rgba(37,211,102,0.34), transparent 52%), radial-gradient(circle at 80% 70%, rgba(0,168,132,0.28), transparent 58%)',
                }}
              />
            )}

            {/* Preview Particles / Stars */}
            {draft.enabled &&
              (currentBg.effect === 'particles' || currentBg.effect === 'stars') && (
                <div className="pointer-events-none absolute inset-0">
                  {[15, 35, 58, 78, 90].map((x, idx) => (
                    <span
                      key={idx}
                      className={`cwf-bg-particle absolute rounded-full ${
                        currentBg.effect === 'stars' ? 'bg-white' : 'bg-[#25D366]'
                      }`}
                      style={{
                        left: `${x}%`,
                        top: `${20 + idx * 14}%`,
                        width: currentBg.effect === 'stars' ? 3 : 6,
                        height: currentBg.effect === 'stars' ? 3 : 6,
                        opacity: currentBg.opacity,
                        animationDelay: `${idx * 0.4}s`,
                      }}
                    />
                  ))}
                </div>
              )}

            {/* Preview Floating Objects */}
            {draft.enabled && currentBg.effect === 'floating-orbs' && (
              <div className="pointer-events-none absolute inset-0">
                <div
                  className="cwf-bg-float-obj absolute top-8 left-4 w-16 h-16 rounded-2xl border border-[#25D366]/30 bg-[#25D366]/15"
                  style={{ opacity: currentBg.opacity }}
                />
                <div
                  className="cwf-bg-float-obj absolute bottom-16 right-4 w-20 h-20 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/15"
                  style={{ opacity: currentBg.opacity, animationDelay: '1.1s' }}
                />
              </div>
            )}

            {/* Top Mock Header with Live BrandLogo & AnimatedAppName */}
            <div className="relative z-10 flex items-center gap-2 px-4 py-3 bg-[#111B21]/85 backdrop-blur-[2px] border-b border-white/10">
              <BrandLogo
                size={24}
                src={branding.logoUrl}
                alt={branding.appName}
                animationStyle={draft.enabled && draft.logo.enabled ? draft.logo.style : 'none'}
                speed={draft.logo.speed}
                sizeScale={draft.logo.sizeScale}
              />
              <AnimatedAppName
                name={branding.appName || 'NEXUS CHAT PRO'}
                as="span"
                styleOverride={
                  draft.enabled && activeNameAnim.enabled ? activeNameAnim.style : 'none'
                }
                directionOverride={activeNameAnim.direction}
                speedOverride={activeNameAnim.speed}
                className="text-xs font-bold text-[#E9EDEF] truncate"
              />
            </div>

            {/* Simulator Viewport Body */}
            <div className="relative z-10 flex-1 p-3.5 flex flex-col justify-between overflow-hidden">
              {previewMode === 'motion' && (
                <MotionOverrideProvider motionSystem={draftMotion}>
                  <PullResistanceContainer
                    onRefresh={async () => {
                      setDemoRollValue((v) => v + 5);
                      setDemoWinNonce((n) => n + 1);
                    }}
                    className="flex-1 overflow-y-auto space-y-2.5 pr-0.5"
                  >
                    <EaseOutSurface
                      key={`m_${demoEaseNonce}`}
                      className="rounded-xl bg-[#111B21]/90 border border-white/10 p-2.5 flex items-center justify-between"
                    >
                      <div>
                        <p className="text-[10px] text-[#8696A0]">Live Unread Counter</p>
                        <p className="text-lg font-bold text-[#25D366]">
                          <RollingNumber value={demoRollValue} />
                        </p>
                      </div>
                      <DrawWinCheckmark playKey={demoWinNonce} size={28} />
                    </EaseOutSurface>
                    <LiftReorderList
                      items={demoLiftItems}
                      onReorder={setDemoLiftItems}
                      keyExtractor={(i) => `sim_${i.id}`}
                      className="space-y-1.5"
                      renderItem={(item) => (
                        <div className="rounded-xl bg-[#111B21]/85 border border-white/5 px-2.5 py-2 flex items-center gap-2 text-[11px] text-[#E9EDEF]">
                          <LiftDragHandle />
                          <span className="truncate">{item.title}</span>
                        </div>
                      )}
                    />
                    <SinkSpringButton
                      onClick={() => {
                        setDemoRollValue((v) => v + 12);
                        setDemoWinNonce((n) => n + 1);
                        setDemoEaseNonce((n) => n + 1);
                      }}
                      className="w-full py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
                    >
                      Run Combined Motion Test
                    </SinkSpringButton>
                  </PullResistanceContainer>
                </MotionOverrideProvider>
              )}

              {previewMode === 'loader' && (
                <div className="my-auto space-y-5">
                  <div className="p-4 rounded-2xl bg-[#111B21]/85 border border-white/10 flex flex-col items-center justify-center min-h-[120px]">
                    <NexusLoader config={loadingCtrl} />
                  </div>
                  <div className="p-3 rounded-2xl bg-[#111B21]/80 border border-white/5 space-y-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8696A0]">
                      Skeleton Card Preview
                    </p>
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-full shrink-0 ${
                          loadingCtrl.skeletonShimmer ? 'nx-skeleton' : 'bg-[#202C33]'
                        }`}
                      />
                      <div className="flex-1 space-y-1.5">
                        <div
                          className={`h-2.5 rounded-full w-3/4 ${
                            loadingCtrl.skeletonShimmer ? 'nx-skeleton' : 'bg-[#202C33]'
                          }`}
                        />
                        <div
                          className={`h-2 rounded-full w-1/2 ${
                            loadingCtrl.skeletonShimmer ? 'nx-skeleton' : 'bg-[#202C33]'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {previewMode === 'interactive' && (
                <div className="my-auto space-y-3">
                  <div
                    key={previewNonce}
                    className={`p-3 rounded-2xl bg-[#111B21]/90 border border-[#25D366]/35 ${
                      previewSlotKey
                        ? `cwf-slot-demo-${resolvedSlots[previewSlotKey].style}`
                        : 'cwf-slot-demo-spring-pop'
                    }`}
                  >
                    <p className="text-[11px] font-bold text-[#25D366]">
                      {previewSlotKey
                        ? GLOBAL_SLOT_LABELS.find((s) => s.key === previewSlotKey)?.label
                        : 'Live Slot Preview'}
                    </p>
                    <p className="text-[10px] text-[#8696A0] mt-0.5">
                      Style: {previewSlotKey ? resolvedSlots[previewSlotKey].style : 'spring-pop'} ·{' '}
                      {interCtrl.globalSpeedMultiplier.toFixed(2)}x
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewNonce((n) => n + 1)}
                    className="w-full py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold shadow-lg"
                  >
                    Tap to Test Ripple &amp; Button FX
                  </button>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#111B21]/85 border border-white/10">
                    <span className="text-[11px] text-[#E9EDEF]">Heart Reaction FX</span>
                    <button
                      type="button"
                      onClick={() => setHeartPopNonce((n) => n + 1)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-400 text-xs font-bold"
                    >
                      <Heart
                        key={heartPopNonce}
                        className={`w-3.5 h-3.5 fill-rose-400 ${
                          interCtrl.likeHeartBurst && heartPopNonce > 0 ? 'nx-like-burst' : ''
                        }`}
                      />
                      <span>Like</span>
                    </button>
                  </div>
                </div>
              )}

              {previewMode === 'app' && (
                <div className="space-y-2.5 pt-1">
                  <div className="p-2.5 rounded-2xl bg-[#111B21]/75 backdrop-blur-[2px] border border-white/5 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-[#25D366]/20 text-[#25D366] flex items-center justify-center text-xs font-bold">
                      A
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-[#E9EDEF] truncate">Alex Morgan</p>
                      <p className="text-[10px] text-[#8696A0] truncate">
                        All loading &amp; UI FX active!
                      </p>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded-full bg-[#25D366] text-[#0B141A] text-[9px] font-bold ${
                        interCtrl.badgePulseEnabled ? 'animate-badge-pop' : ''
                      }`}
                    >
                      2
                    </span>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-[#111B21]/75 backdrop-blur-[2px] border border-white/5 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center text-xs font-bold">
                      N
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-[#E9EDEF] truncate">NEXUS PRO</p>
                      <p className="text-[10px] text-[#8696A0] truncate">
                        Speed: {interCtrl.globalSpeedMultiplier.toFixed(2)}x · GPU smooth
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[10px] text-[#8696A0]">
                <span className="flex items-center gap-1">
                  <Activity className="w-3 h-3 text-[#25D366]" />
                  <span>{loadingCtrl.loaderStyle}</span>
                </span>
                <span className="font-mono">
                  {interCtrl.globalSpeedMultiplier.toFixed(1)}x · {currentBg.effect}
                </span>
              </div>
            </div>

            {/* Simulated Background Corner Logo Loading */}
            <BackgroundLoadingBadge
              active={loadingCtrl.cornerLogoEnabled !== false}
              config={loadingCtrl}
              logoUrl={branding.logoUrl}
              appName={branding.appName || 'NEXUS CHAT PRO'}
              isPreview
            />
          </div>
        </div>
      </div>
    </div>
  );
};
