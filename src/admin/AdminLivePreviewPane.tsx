import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Compass,
  Crown,
  Eye,
  EyeOff,
  Headphones,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Monitor,
  Palette,
  Phone,
  Play,
  Radio,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tablet,
  Timer,
  Undo2,
  Upload,
  Users,
  Video,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  AiSupportAssistantConfig,
  Announcement,
  AppAnimationConfig,
  AppBrandingConfig,
  ChatCustomizationPrefs,
  CustomFeatureRecord,
  DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG,
  DEFAULT_APP_ANIMATION_CONFIG,
  DEFAULT_APP_LOADING_CONTROL,
  DEFAULT_CHAT_CUSTOMIZATION,
  DEFAULT_DYNAMIC_UI_CONFIG,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_FREE_CHAT_CONFIG,
  DEFAULT_GLOBAL_ANIMATION_SLOTS,
  DynamicUiConfig,
  DynamicUiItem,
  ExperienceCenterConfig,
  FeatureFlagsConfig,
  FreeChatGlobalConfig,
  GlobalAnimationSlotKey,
  SplashScreenConfig,
  SystemConfig,
  WelcomeNoticeConfig,
} from '../types';
import {
  CHAT_THEME_GALLERY,
  pickRandomChatTheme,
  resolveChatThemeAppearance,
} from '../services/experienceCenterService';
import { normalizeGlobalAnimationSlots } from '../services/brandingAnimationService';
import { sanitizeSplashConfig } from '../services/splashService';
import { previewWelcomeVoice, stopWelcomeVoicePreview } from '../services/welcomeVoiceService';
import { BrandLogo } from '../components/BrandLogo';
import { AnimatedAppName } from '../components/AnimatedAppName';
import { BackgroundLoadingBadge } from '../components/NexusLoader';
import { SplashScreen } from '../components/SplashScreen';
import { VerifiedBadge, VipBadge } from '../components/VerifiedBadge';

export type PreviewDeviceId =
  | 'small_android'
  | 'standard_android'
  | 'large_android'
  | 'tablet'
  | 'desktop';

export type PreviewScreenId =
  | 'inbox'
  | 'tabs'
  | 'thread'
  | 'splash'
  | 'auth'
  | 'notifications'
  | 'animations'
  | 'users'
  | 'games'
  | 'subscription'
  | 'payment'
  | 'ai_support'
  | 'branding'
  | 'audio'
  | 'theme'
  | 'system';

export interface LivePreviewDraftBundle {
  branding: AppBrandingConfig;
  splashConfig: SplashScreenConfig;
  animationConfig: AppAnimationConfig;
  systemConfig: SystemConfig;
  featureFlags: FeatureFlagsConfig;
  freeChatConfig: FreeChatGlobalConfig;
  chatCustomization: ChatCustomizationPrefs;
  welcomeNotice?: WelcomeNoticeConfig;
}

interface AdminLivePreviewPaneProps {
  branding: AppBrandingConfig;
  splashConfig: SplashScreenConfig;
  animationConfig: AppAnimationConfig;
  systemConfig: SystemConfig;
  featureFlags?: FeatureFlagsConfig;
  freeChatConfig?: FreeChatGlobalConfig;
  aiSupportConfig?: AiSupportAssistantConfig;
  dynamicUiConfig?: DynamicUiConfig;
  dynamicUiItems?: DynamicUiItem[];
  customFeatures?: CustomFeatureRecord[];
  announcements?: Announcement[];
  experienceConfig?: ExperienceCenterConfig;
  welcomeNotice?: WelcomeNoticeConfig;
  initialScreen?: PreviewScreenId;
  canPublish?: boolean;
  onPublishDraft: (draft: LivePreviewDraftBundle) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

const DEVICE_PRESETS: Array<{
  id: PreviewDeviceId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  icon: 'phone' | 'tablet' | 'desktop';
}> = [
  { id: 'small_android', label: 'Small Android (320px)', shortLabel: '320px', width: 320, height: 568, icon: 'phone' },
  { id: 'standard_android', label: 'Standard Android (375px)', shortLabel: '375px', width: 375, height: 667, icon: 'phone' },
  { id: 'large_android', label: 'Large Android (412px)', shortLabel: '412px', width: 412, height: 732, icon: 'phone' },
  { id: 'tablet', label: 'Tablet (768px)', shortLabel: '768px', width: 768, height: 600, icon: 'tablet' },
  { id: 'desktop', label: 'Desktop (1280px)', shortLabel: '1280px', width: 1280, height: 740, icon: 'desktop' },
];

const SCREEN_TABS: Array<{ id: PreviewScreenId; label: string }> = [
  { id: 'inbox', label: 'Chats Inbox' },
  { id: 'tabs', label: 'Features & Tabs' },
  { id: 'thread', label: 'Chat Thread' },
  { id: 'users', label: 'User Profile' },
  { id: 'games', label: 'Games & Arcade' },
  { id: 'subscription', label: 'Subscription Plan' },
  { id: 'payment', label: 'Payment Gateway' },
  { id: 'ai_support', label: 'AI Support Chat' },
  { id: 'branding', label: 'Branding & Splash' },
  { id: 'audio', label: 'Audio & Voice' },
  { id: 'theme', label: 'Live Theme' },
  { id: 'system', label: 'System Config' },
  { id: 'splash', label: 'Splash & Entry' },
  { id: 'auth', label: 'Auth Gate' },
  { id: 'notifications', label: 'Notice & Voice' },
  { id: 'animations', label: 'Animations' },
];

const LOCAL_DRAFT_STORAGE_KEY = 'nexus_admin_live_preview_draft_v2';

function buildInitialBundle(props: {
  branding: AppBrandingConfig;
  splashConfig: SplashScreenConfig;
  animationConfig: AppAnimationConfig;
  systemConfig: SystemConfig;
  featureFlags?: FeatureFlagsConfig;
  freeChatConfig?: FreeChatGlobalConfig;
  experienceConfig?: ExperienceCenterConfig;
  welcomeNotice?: WelcomeNoticeConfig;
}): LivePreviewDraftBundle {
  return {
    branding: props.branding,
    splashConfig: sanitizeSplashConfig(props.splashConfig || props.systemConfig.splashConfig),
    animationConfig: props.animationConfig || DEFAULT_APP_ANIMATION_CONFIG,
    systemConfig: props.systemConfig,
    featureFlags: props.featureFlags || DEFAULT_FEATURE_FLAGS,
    freeChatConfig: props.freeChatConfig || DEFAULT_FREE_CHAT_CONFIG,
    chatCustomization:
      props.experienceConfig?.defaultChatCustomization || DEFAULT_CHAT_CUSTOMIZATION,
    welcomeNotice: props.welcomeNotice,
  };
}

function summarizeBundleDiff(
  live: LivePreviewDraftBundle,
  draft: LivePreviewDraftBundle
): string[] {
  const changes: string[] = [];
  if (live.branding.appName !== draft.branding.appName) {
    changes.push(`App Name: "${live.branding.appName}" -> "${draft.branding.appName}"`);
  }
  if (live.branding.accentColor !== draft.branding.accentColor) {
    changes.push(`Accent Color: ${live.branding.accentColor} -> ${draft.branding.accentColor}`);
  }
  if (
    JSON.stringify(live.branding.enabledModules || {}) !==
    JSON.stringify(draft.branding.enabledModules || {})
  ) {
    changes.push('Updated Branding Module Visibility');
  }
  if (live.splashConfig.enabled !== draft.splashConfig.enabled) {
    changes.push(`Entry Splash: ${draft.splashConfig.enabled ? 'Enabled' : 'Instant 0s (Skipped)'}`);
  }
  if (live.splashConfig.durationMs !== draft.splashConfig.durationMs) {
    changes.push(`Entry Duration: ${live.splashConfig.durationMs}ms`);
  }
  if (live.splashConfig.animation !== draft.splashConfig.animation) {
    changes.push(`Splash Animation: ${draft.splashConfig.animation}`);
  }
  if (live.splashConfig.backgroundColor !== draft.splashConfig.backgroundColor) {
    changes.push(`Splash Background: ${draft.splashConfig.backgroundColor}`);
  }
  if (live.animationConfig.enabled !== draft.animationConfig.enabled) {
    changes.push(`Global Animations: ${draft.animationConfig.enabled ? 'ON' : 'OFF'}`);
  }
  if (
    live.animationConfig.globalBackground.effect !== draft.animationConfig.globalBackground.effect
  ) {
    changes.push(`Background Effect: ${draft.animationConfig.globalBackground.effect}`);
  }
  if (
    JSON.stringify(live.animationConfig.loadingControl || {}) !==
    JSON.stringify(draft.animationConfig.loadingControl || {})
  ) {
    const lc = draft.animationConfig.loadingControl || DEFAULT_APP_LOADING_CONTROL;
    changes.push(
      `Corner Background Logo: ${lc.cornerLogoEnabled !== false ? `ON (${lc.cornerPosition})` : 'OFF'}`
    );
  }
  if (
    JSON.stringify(live.animationConfig.globalAnimations || {}) !==
    JSON.stringify(draft.animationConfig.globalAnimations || {})
  ) {
    changes.push('Updated 14-Slot UI Animations');
  }
  if (live.systemConfig.maintenanceMode !== draft.systemConfig.maintenanceMode) {
    changes.push(`Maintenance Mode: ${draft.systemConfig.maintenanceMode ? 'ON' : 'OFF'}`);
  }
  if (live.systemConfig.enableDiscoverTab !== draft.systemConfig.enableDiscoverTab) {
    changes.push(`Discover Tab: ${draft.systemConfig.enableDiscoverTab !== false ? 'Enabled' : 'Disabled'}`);
  }
  if (live.systemConfig.enableCommunitiesTab !== draft.systemConfig.enableCommunitiesTab) {
    changes.push(`Communities Tab: ${draft.systemConfig.enableCommunitiesTab !== false ? 'Enabled' : 'Disabled'}`);
  }
  if (live.systemConfig.enableTikTokTab !== draft.systemConfig.enableTikTokTab) {
    changes.push(`Reels / Videos Tab: ${draft.systemConfig.enableTikTokTab !== false ? 'Enabled' : 'Disabled'}`);
  }
  if (live.systemConfig.allowNewRegistrations !== draft.systemConfig.allowNewRegistrations) {
    changes.push(`New Registrations: ${draft.systemConfig.allowNewRegistrations !== false ? 'Open' : 'Closed'}`);
  }
  if (live.systemConfig.welcomeVoiceEnabled !== draft.systemConfig.welcomeVoiceEnabled) {
    changes.push(`Welcome Voice: ${draft.systemConfig.welcomeVoiceEnabled !== false ? 'ON' : 'OFF'}`);
  }
  if (live.freeChatConfig.freeChatEnabled !== draft.freeChatConfig.freeChatEnabled) {
    changes.push(`Free Chat Mode: ${draft.freeChatConfig.freeChatEnabled ? 'Enabled' : 'Disabled'}`);
  }
  if (JSON.stringify(live.featureFlags) !== JSON.stringify(draft.featureFlags)) {
    changes.push('Updated Global Feature Flags');
  }
  if (JSON.stringify(live.chatCustomization) !== JSON.stringify(draft.chatCustomization)) {
    changes.push(
      `Chat Theme: ${draft.chatCustomization.presetThemeId || 'custom'} (${draft.chatCustomization.bubbleStyle})`
    );
  }
  return changes;
}

export const AdminLivePreviewPane: React.FC<AdminLivePreviewPaneProps> = ({
  branding,
  splashConfig,
  animationConfig,
  systemConfig,
  featureFlags = DEFAULT_FEATURE_FLAGS,
  freeChatConfig = DEFAULT_FREE_CHAT_CONFIG,
  aiSupportConfig = DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG,
  dynamicUiConfig = DEFAULT_DYNAMIC_UI_CONFIG,
  dynamicUiItems = [],
  customFeatures = [],
  announcements = [],
  experienceConfig,
  welcomeNotice,
  initialScreen = 'inbox',
  canPublish = true,
  onPublishDraft,
  onToast,
}) => {
  const liveBundle = useMemo(
    () =>
      buildInitialBundle({
        branding,
        splashConfig,
        animationConfig,
        systemConfig,
        featureFlags,
        freeChatConfig,
        experienceConfig,
        welcomeNotice,
      }),
    [
      branding,
      splashConfig,
      animationConfig,
      systemConfig,
      featureFlags,
      freeChatConfig,
      experienceConfig,
      welcomeNotice,
    ]
  );

  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [deviceId, setDeviceId] = useState<PreviewDeviceId>('standard_android');
  const [screenId, setScreenId] = useState<PreviewScreenId>(initialScreen);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [replayNonce, setReplayNonce] = useState(1);
  const [simulateBgLoading, setSimulateBgLoading] = useState(true);
  const [testingVoice, setTestingVoice] = useState(false);

  const [draft, setDraft] = useState<LivePreviewDraftBundle>(liveBundle);
  const [undoStack, setUndoStack] = useState<LivePreviewDraftBundle[]>([]);
  const [redoStack, setRedoStack] = useState<LivePreviewDraftBundle[]>([]);
  const [hasLocalEdits, setHasLocalEdits] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savedLocalAt, setSavedLocalAt] = useState<number | null>(null);

  const viewportHostRef = useRef<HTMLDivElement | null>(null);
  const [hostWidth, setHostWidth] = useState(360);

  useEffect(() => {
    setScreenId(initialScreen);
  }, [initialScreen]);

  // Keep preview synchronized with live Firestore changes whenever no conflicting local sandbox tweaks exist
  useEffect(() => {
    if (!hasLocalEdits) {
      setDraft(liveBundle);
    }
  }, [liveBundle, hasLocalEdits]);

  useEffect(() => {
    const el = viewportHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && Number.isFinite(w)) setHostWidth(w);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [previewEnabled, fullscreenOpen]);

  const diffList = useMemo(() => summarizeBundleDiff(liveBundle, draft), [liveBundle, draft]);

  const commitDraftMutation = (updater: (prev: LivePreviewDraftBundle) => LivePreviewDraftBundle) => {
    setDraft((prev) => {
      const next = updater(prev);
      setUndoStack((u) => [...u.slice(-19), prev]);
      setRedoStack([]);
      setHasLocalEdits(true);
      return next;
    });
    setReplayNonce((n) => n + 1);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, draft]);
    setDraft(previous);
    setHasLocalEdits(summarizeBundleDiff(liveBundle, previous).length > 0);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, draft]);
    setDraft(next);
    setHasLocalEdits(true);
  };

  const handleReset = () => {
    setUndoStack((u) => [...u.slice(-19), draft]);
    setRedoStack([]);
    setDraft(liveBundle);
    setHasLocalEdits(false);
    setReplayNonce((n) => n + 1);
    onToast?.('Preview synced back to live Firebase state.');
  };

  const handleSaveLocalDraft = () => {
    try {
      localStorage.setItem(LOCAL_DRAFT_STORAGE_KEY, JSON.stringify(draft));
      setSavedLocalAt(Date.now());
      onToast?.('Preview draft saved locally (click Publish Live to push to all users).');
    } catch {
      onToast?.('Could not store draft in localStorage.', true);
    }
  };

  const handleLoadLocalDraft = () => {
    try {
      const raw = localStorage.getItem(LOCAL_DRAFT_STORAGE_KEY);
      if (!raw) {
        onToast?.('No saved preview draft found.', true);
        return;
      }
      const parsed = JSON.parse(raw) as Partial<LivePreviewDraftBundle>;
      commitDraftMutation((prev) => ({
        branding: parsed.branding ? { ...prev.branding, ...parsed.branding } : prev.branding,
        splashConfig: parsed.splashConfig
          ? sanitizeSplashConfig(parsed.splashConfig)
          : prev.splashConfig,
        animationConfig: parsed.animationConfig
          ? { ...prev.animationConfig, ...parsed.animationConfig }
          : prev.animationConfig,
        systemConfig: parsed.systemConfig
          ? { ...prev.systemConfig, ...parsed.systemConfig }
          : prev.systemConfig,
        featureFlags: parsed.featureFlags || prev.featureFlags,
        freeChatConfig: parsed.freeChatConfig || prev.freeChatConfig,
        chatCustomization: parsed.chatCustomization
          ? { ...prev.chatCustomization, ...parsed.chatCustomization }
          : prev.chatCustomization,
        welcomeNotice: parsed.welcomeNotice || prev.welcomeNotice,
      }));
      onToast?.('Saved preview draft loaded into Live Sandbox.');
    } catch {
      onToast?.('Failed to parse saved preview draft.', true);
    }
  };

  const handleConfirmPublish = async () => {
    if (!canPublish || publishing) return;
    setPublishing(true);
    try {
      await onPublishDraft(draft);
      setHasLocalEdits(false);
      setUndoStack([]);
      setRedoStack([]);
      setConfirmOpen(false);
      onToast?.('All Admin Preview changes published live to Firebase!');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to publish draft changes.', true);
    } finally {
      setPublishing(false);
    }
  };

  const selectedDevice = DEVICE_PRESETS.find((d) => d.id === deviceId) || DEVICE_PRESETS[1];
  const availableScaleWidth = Math.max(
    240,
    (fullscreenOpen ? Math.min(window.innerWidth - 64, 1280) : hostWidth) - 16
  );
  const scale = Math.min(1, availableScaleWidth / selectedDevice.width);
  const scaledHeight = Math.round(selectedDevice.height * scale);

  const themeAppearance = resolveChatThemeAppearance(draft.chatCustomization);
  const accent = draft.branding.accentColor || '#25D366';
  const slots = normalizeGlobalAnimationSlots(draft.animationConfig.globalAnimations);
  const bgEffect = draft.animationConfig.enabled
    ? draft.animationConfig.globalBackground.effect
    : 'none';

  // Live Feature States resolved identically to production App.tsx
  const discoverActive =
    draft.systemConfig.enableDiscoverTab !== false &&
    draft.featureFlags.social.discover?.state !== 'disabled' &&
    draft.branding.enabledModules?.discover !== false;
  const communitiesActive =
    draft.systemConfig.enableCommunitiesTab !== false &&
    draft.featureFlags.social.communities?.state !== 'disabled' &&
    draft.branding.enabledModules?.communities !== false;
  const storiesActive =
    draft.featureFlags.status.imageStories?.state !== 'disabled' &&
    draft.branding.enabledModules?.updates !== false;
  const videosActive =
    draft.systemConfig.enableTikTokTab !== false &&
    draft.featureFlags.social.tiktokFeed?.state !== 'disabled' &&
    draft.branding.enabledModules?.tiktok !== false;
  const callsActive =
    (draft.featureFlags.calls.voiceCalls?.state !== 'disabled' ||
      draft.featureFlags.calls.videoCalls?.state !== 'disabled') &&
    draft.branding.enabledModules?.calls !== false;
  const freeChatActive = Boolean(draft.freeChatConfig.freeChatEnabled);
  const voiceNotesActive = draft.featureFlags.chat.voiceMessages?.state !== 'disabled';
  const verifiedBadgesActive = draft.featureFlags.social.userProfiles?.state !== 'disabled';
  const vaultActive = draft.featureFlags.nextgen.privateChatVault?.state !== 'disabled';
  const pollsActive = draft.featureFlags.nextgen.smartGroupPolls?.state !== 'disabled';
  const disappearingActive = draft.featureFlags.chat.messageDeletion?.state !== 'disabled';
  const cornerLoadingConfig =
    draft.animationConfig.loadingControl || DEFAULT_APP_LOADING_CONTROL;

  const activeAnnouncement = announcements.find((a) => a.active);
  const activeCustomFeaturesCount = customFeatures.filter((f) => f.state === 'enabled').length;
  const customHomeWidgets = dynamicUiItems.filter(
    (item) => item.visible && item.placement === 'home_top_sections'
  );

  const renderDeviceScreen = () => {
    const bubbleRadiusClass =
      draft.chatCustomization.cornerStyle === 'sharp'
        ? 'rounded-md'
        : draft.chatCustomization.cornerStyle === 'soft'
          ? 'rounded-3xl'
          : 'rounded-2xl';
    const bubbleGlassClass =
      draft.chatCustomization.bubbleStyle === 'glass'
        ? 'backdrop-blur-md border border-white/15'
        : draft.chatCustomization.bubbleStyle === 'pill'
          ? 'rounded-full px-4'
          : draft.chatCustomization.bubbleStyle === 'minimal'
            ? 'border border-white/10'
            : '';

    const bottomTabs: Array<{ label: string; icon: React.ReactNode; active?: boolean }> = [
      { label: 'Chats', icon: <MessageSquare className="w-3.5 h-3.5" />, active: true },
      ...(storiesActive ? [{ label: 'Updates', icon: <Radio className="w-3.5 h-3.5" /> }] : []),
      ...(communitiesActive ? [{ label: 'Groups', icon: <Users className="w-3.5 h-3.5" /> }] : []),
      ...(discoverActive ? [{ label: 'Discover', icon: <Compass className="w-3.5 h-3.5" /> }] : []),
      ...(videosActive ? [{ label: 'Reels', icon: <Video className="w-3.5 h-3.5" /> }] : []),
      ...(callsActive ? [{ label: 'Calls', icon: <Phone className="w-3.5 h-3.5" /> }] : []),
    ];

    return (
      <div
        key={`${screenId}_${replayNonce}`}
        className="relative w-full h-full flex flex-col overflow-hidden bg-[#0B141A] text-[#E9EDEF] select-none"
      >
        {/* Corner App Logo during Simulated Background Loading */}
        <BackgroundLoadingBadge
          isPreview
          active={simulateBgLoading && screenId !== 'splash'}
          config={cornerLoadingConfig}
          logoUrl={draft.branding.logoUrl}
          appName={draft.branding.appName || 'NEXUS CHAT PRO'}
        />

        {/* Simulated Ambient Effect Layer */}
        {bgEffect !== 'none' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
            style={{ opacity: draft.animationConfig.globalBackground.opacity ?? 0.35 }}
          >
            {bgEffect === 'gradient-wave' && (
              <div
                className="w-full h-full animate-pulse"
                style={{
                  background:
                    draft.animationConfig.globalBackground.gradientCss ||
                    `radial-gradient(circle at 20% 25%, ${accent}44, transparent 55%), radial-gradient(circle at 80% 75%, #00A88438, transparent 60%)`,
                }}
              />
            )}
            {(bgEffect === 'floating-orbs' || bgEffect === 'particles' || bgEffect === 'stars') && (
              <div className="relative w-full h-full">
                {[12, 34, 58, 78, 90].map((leftPct, idx) => (
                  <span
                    key={leftPct}
                    className={`absolute rounded-full ${
                      bgEffect === 'stars'
                        ? 'w-1.5 h-1.5 bg-white/80 animate-ping'
                        : 'w-12 h-12 blur-md animate-bounce'
                    }`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${(idx * 19 + 12) % 80}%`,
                      backgroundColor: bgEffect === 'stars' ? '#E2E8F0' : accent,
                      animationDuration: `${Math.max(1.2, 3.2 / (draft.animationConfig.globalBackground.speed || 1))}s`,
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Screen 1: Real WhatsApp-Style Chats Inbox reflecting real feature toggles */}
        {screenId === 'inbox' && (
          <div className="relative z-10 flex flex-col h-full">
            <div className="h-12 px-3 bg-[#111B21]/95 border-b border-[#222E35] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <BrandLogo size={24} src={draft.branding.logoUrl} alt={draft.branding.appName} />
                <AnimatedAppName
                  name={draft.branding.appName || 'NEXUS CHAT PRO'}
                  as="span"
                  className="text-xs font-bold truncate"
                />
              </div>
              <div className="flex items-center gap-2 text-[10px]">
                <span className="font-semibold" style={{ color: accent }}>
                  {draft.systemConfig.welcomeVoiceEnabled !== false ? 'Voice ON' : 'Synced'}
                </span>
              </div>
            </div>

            {draft.systemConfig.maintenanceMode ? (
              <div className="px-3 py-1.5 bg-amber-500/20 border-b border-amber-500/40 text-[10px] text-amber-200 font-medium">
                {draft.systemConfig.maintenanceTitle || 'Scheduled Maintenance'}:{' '}
                {draft.systemConfig.maintenanceMessage || 'Upgrade in progress.'}
              </div>
            ) : (
              activeAnnouncement && (
                <div className="px-3 py-1.5 bg-sky-500/15 border-b border-sky-500/30 text-[10px] text-sky-200 truncate">
                  {activeAnnouncement.title}: {activeAnnouncement.message}
                </div>
              )
            )}

            <div className="flex-1 overflow-y-auto scroll-gpu-list">
              {dynamicUiConfig.showSearchBar !== false && (
                <div className="px-3 pt-2 pb-1.5">
                  <div className="h-8 rounded-full bg-[#202C33] px-3 flex items-center gap-2 text-[11px] text-[#8696A0]">
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span>Search chats...</span>
                  </div>
                </div>
              )}

              {dynamicUiConfig.showFilterChips !== false && (
                <div className="px-3 pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {['All', 'Unread', 'Favorites', 'Groups'].map((chip, idx) => (
                    <span
                      key={chip}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                        idx === 0 ? 'bg-[#005C4B] text-[#E7FCE3]' : 'bg-[#202C33] text-[#8696A0]'
                      }`}
                    >
                      {chip}
                    </span>
                  ))}
                </div>
              )}

              {freeChatActive && (
                <div className="flex items-center gap-3 px-3 hover:bg-[#202C33]/55">
                  <div className="w-10 h-10 rounded-full bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366] shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0 py-2.5 border-b border-[#222E35]/80">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">NEXUS FREE CHAT</span>
                      <span className="text-[9px] font-semibold" style={{ color: accent }}>
                        Low Data
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[#8696A0] truncate">
                      Lightweight text · Offline nearby P2P
                    </p>
                  </div>
                </div>
              )}

              {dynamicUiConfig.showMetaAiRow !== false && (
                <div className="flex items-center gap-3 px-3 hover:bg-[#202C33]/55">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#25D366] to-[#53BDEB] flex items-center justify-center text-[#0B141A] text-xs font-bold shrink-0">
                    AI
                  </div>
                  <div className="flex-1 min-w-0 py-2.5 border-b border-[#222E35]/80">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold inline-flex items-center gap-1">
                        NEXUS AI PRO
                        {verifiedBadgesActive && <VerifiedBadge size="xs" />}
                      </span>
                      <span className="text-[10px] text-[#8696A0] tabular-nums">11:42</span>
                    </div>
                    <p className="text-[10.5px] text-[#8696A0] truncate">
                      Ask NEXUS AI PRO anything
                    </p>
                  </div>
                </div>
              )}

              {aiSupportConfig.aiSupportEnabled !== false && (
                <div className="flex items-center gap-3 px-3 hover:bg-[#202C33]/55">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#00A884] to-[#6366F1] flex items-center justify-center text-white shrink-0">
                    <Headphones className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0 py-2.5 border-b border-[#222E35]/80">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">
                        {aiSupportConfig.assistantName || 'NEXUS Support AI'}
                      </span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#00A884]/20 text-[#25D366]">
                        {aiSupportConfig.assistantBadge || 'Official'}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[#8696A0] truncate">
                      24/7 Smart App Support &amp; Admin Help
                    </p>
                  </div>
                </div>
              )}

              {[
                {
                  name: 'Amina Rahman',
                  msg: voiceNotesActive ? 'Voice note (0:14) · Check live config!' : 'Check live config!',
                  time: '12:08',
                  unread: 2,
                  verified: true,
                  receipt: true,
                  locked: false,
                },
                {
                  name: 'Design Squad',
                  msg: 'WhatsApp chat row spacing looks crisp!',
                  time: '10:15',
                  unread: 5,
                  verified: false,
                  receipt: false,
                  locked: vaultActive,
                },
              ].map((row) => (
                <div key={row.name} className="flex items-center gap-3 px-3 hover:bg-[#202C33]/55">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-[#0B141A] shrink-0"
                    style={{ backgroundColor: accent }}
                  >
                    {row.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0 py-2.5 border-b border-[#222E35]/80">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold inline-flex items-center gap-1 truncate">
                        {row.name}
                        {row.verified && verifiedBadgesActive && <VerifiedBadge size="xs" />}
                      </span>
                      <span
                        className="text-[10px] tabular-nums shrink-0 font-semibold"
                        style={{ color: row.unread > 0 ? accent : '#8696A0' }}
                      >
                        {row.time}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1 mt-0.5">
                      <span className="text-[10.5px] text-[#8696A0] truncate inline-flex items-center gap-1">
                        {row.receipt && <CheckCheck className="w-3 h-3 text-[#53BDEB] shrink-0" />}
                        {row.msg}
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {row.locked && <Lock className="w-2.5 h-2.5 text-[#8696A0]" />}
                        {row.unread > 0 && (
                          <span
                            className="min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold text-[#0B141A] flex items-center justify-center tabular-nums"
                            style={{ backgroundColor: accent }}
                          >
                            {row.unread}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              ))}

              {customHomeWidgets.slice(0, 2).map((w) => (
                <div
                  key={w.id}
                  className="mx-3 my-2 px-2.5 py-2 rounded-xl bg-[#111B21] border border-[#222E35] text-[10px] text-[#AEBAC1]"
                >
                  <strong className="text-[#E9EDEF]">{w.label}:</strong> {w.subtitle || 'Active dynamic widget'}
                </div>
              ))}
            </div>

            <div
              className="h-12 px-1 bg-[#111B21] border-t border-[#222E35] grid text-[9px] text-[#8696A0] shrink-0"
              style={{ gridTemplateColumns: `repeat(${bottomTabs.length}, minmax(0, 1fr))` }}
            >
              {bottomTabs.map((t) => (
                <div
                  key={t.label}
                  className="flex flex-col items-center justify-center gap-0.5 font-semibold"
                  style={{ color: t.active ? accent : undefined }}
                >
                  {t.icon}
                  <span className="truncate max-w-full px-0.5">{t.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Screen 2: Live Activated Features & Modules Matrix (Interactive) */}
        {screenId === 'tabs' && (
          <div className="relative z-10 flex-1 p-3 space-y-2.5 overflow-y-auto scroll-gpu-list">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#E9EDEF]">Live Feature &amp; Module States</p>
                <p className="text-[10px] text-[#8696A0]">Tap any item to test toggle in preview</p>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#25D366]/15 text-[#25D366] text-[10px] font-bold">
                {activeCustomFeaturesCount} Custom
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {[
                {
                  key: 'discover',
                  label: 'Discover Tab',
                  active: discoverActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      systemConfig: { ...prev.systemConfig, enableDiscoverTab: !discoverActive },
                    })),
                },
                {
                  key: 'communities',
                  label: 'Communities',
                  active: communitiesActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      systemConfig: { ...prev.systemConfig, enableCommunitiesTab: !communitiesActive },
                    })),
                },
                {
                  key: 'videos',
                  label: 'Reels / Videos',
                  active: videosActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      systemConfig: { ...prev.systemConfig, enableTikTokTab: !videosActive },
                    })),
                },
                {
                  key: 'freeChat',
                  label: 'Free Chat P2P',
                  active: freeChatActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      freeChatConfig: { ...prev.freeChatConfig, freeChatEnabled: !freeChatActive },
                    })),
                },
                {
                  key: 'stories',
                  label: 'Stories / Status',
                  active: storiesActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      featureFlags: {
                        ...prev.featureFlags,
                        status: {
                          ...prev.featureFlags.status,
                          imageStories: {
                            ...prev.featureFlags.status.imageStories,
                            state: storiesActive ? 'disabled' : 'enabled',
                          },
                        },
                      },
                    })),
                },
                {
                  key: 'calls',
                  label: 'Voice & Video Calls',
                  active: callsActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      featureFlags: {
                        ...prev.featureFlags,
                        calls: {
                          ...prev.featureFlags.calls,
                          voiceCalls: {
                            ...prev.featureFlags.calls.voiceCalls,
                            state: callsActive ? 'disabled' : 'enabled',
                          },
                        },
                      },
                    })),
                },
                {
                  key: 'voiceNotes',
                  label: 'Voice Messages',
                  active: voiceNotesActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      featureFlags: {
                        ...prev.featureFlags,
                        chat: {
                          ...prev.featureFlags.chat,
                          voiceMessages: {
                            ...prev.featureFlags.chat.voiceMessages,
                            state: voiceNotesActive ? 'disabled' : 'enabled',
                          },
                        },
                      },
                    })),
                },
                {
                  key: 'vault',
                  label: 'Private Vault Lock',
                  active: vaultActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      featureFlags: {
                        ...prev.featureFlags,
                        nextgen: {
                          ...prev.featureFlags.nextgen,
                          privateChatVault: {
                            ...prev.featureFlags.nextgen.privateChatVault,
                            state: vaultActive ? 'disabled' : 'enabled',
                          },
                        },
                      },
                    })),
                },
                {
                  key: 'polls',
                  label: 'Chat Polls',
                  active: pollsActive,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      featureFlags: {
                        ...prev.featureFlags,
                        nextgen: {
                          ...prev.featureFlags.nextgen,
                          smartGroupPolls: {
                            ...prev.featureFlags.nextgen.smartGroupPolls,
                            state: pollsActive ? 'disabled' : 'enabled',
                          },
                        },
                      },
                    })),
                },
                {
                  key: 'welcomeVoice',
                  label: 'Welcome Voice',
                  active: draft.systemConfig.welcomeVoiceEnabled !== false,
                  toggle: () =>
                    commitDraftMutation((prev) => ({
                      ...prev,
                      systemConfig: {
                        ...prev.systemConfig,
                        welcomeVoiceEnabled: prev.systemConfig.welcomeVoiceEnabled === false,
                      },
                    })),
                },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.toggle}
                  className={`p-2 rounded-xl border text-left transition-colors ${
                    item.active
                      ? 'bg-[#111B21] border-[#25D366]/45 text-[#E9EDEF]'
                      : 'bg-[#0B141A]/80 border-[#222E35] text-[#8696A0] opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] font-semibold truncate">{item.label}</span>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        item.active ? 'bg-[#25D366]' : 'bg-rose-500/70'
                      }`}
                    />
                  </div>
                  <p className="text-[9.5px] font-mono mt-0.5" style={{ color: item.active ? accent : '#8696A0' }}>
                    {item.active ? 'ACTIVE' : 'DISABLED'}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Screen 3: Chat Thread */}
        {screenId === 'thread' && (
          <div className="relative z-10 flex flex-col h-full" style={themeAppearance.containerStyle}>
            <div className="h-12 px-3 bg-[#111B21]/90 backdrop-blur-sm border-b border-[#222E35] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-[#0B141A]"
                  style={{ backgroundColor: accent }}
                >
                  NX
                </div>
                <div>
                  <p className="text-xs font-semibold leading-tight inline-flex items-center gap-1">
                    Amina Rahman
                    {verifiedBadgesActive && <VerifiedBadge size="xs" />}
                  </p>
                  <p className="text-[10px]" style={{ color: accent }}>
                    online {disappearingActive ? '· timer ready' : ''}
                  </p>
                </div>
              </div>
              <span className="text-[10px] text-[#8696A0]">
                {themeAppearance.preset?.name || 'Custom Theme'}
              </span>
            </div>

            <div className="flex-1 p-3 space-y-2.5 overflow-y-auto scroll-gpu-list">
              <div className="flex justify-start">
                <div
                  className={`max-w-[78%] px-3 py-2 text-xs shadow-sm ${bubbleRadiusClass} ${bubbleGlassClass}`}
                  style={{
                    backgroundColor: themeAppearance.receivedBubbleColor || '#202C33',
                    color: themeAppearance.isLightTheme ? '#0F172A' : '#E9EDEF',
                  }}
                >
                  Hey! Testing {draft.chatCustomization.bubbleStyle} bubbles &amp; live toggles!
                  <div className="text-[9px] opacity-70 mt-1 text-right tabular-nums">12:04</div>
                </div>
              </div>
              <div className="flex justify-end cwf-slot-demo-spring-pop">
                <div
                  className={`max-w-[78%] px-3 py-2 text-xs shadow-sm ${bubbleRadiusClass} ${bubbleGlassClass}`}
                  style={{
                    backgroundColor: themeAppearance.sentBubbleColor || '#005C4B',
                    color: themeAppearance.isLightTheme ? '#0F172A' : '#E9EDEF',
                  }}
                >
                  Polls: {pollsActive ? 'ON' : 'OFF'} · Voice: {voiceNotesActive ? 'ON' : 'OFF'}
                  <div className="text-[9px] opacity-75 mt-1 text-right tabular-nums">12:05 ✓✓</div>
                </div>
              </div>
            </div>

            <div className="p-2 bg-[#111B21]/90 border-t border-[#222E35] flex items-center gap-2">
              <div className="flex-1 h-8 px-3 rounded-full bg-[#202C33] text-[11px] text-[#8696A0] flex items-center justify-between">
                <span>Type a message...</span>
                {disappearingActive && <Timer className="w-3 h-3 text-[#25D366]" />}
              </div>
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#0B141A]"
                style={{ backgroundColor: accent }}
              >
                <Send className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>
        )}

        {/* Screen 4: Authentic Live Splash & Entry Timing */}
        {screenId === 'splash' && (
          <div className="relative z-10 flex-1 flex flex-col overflow-hidden">
            {draft.splashConfig.enabled ? (
              <SplashScreen
                config={draft.splashConfig}
                isPreview
                replayKey={replayNonce}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-[#0B141A]">
                <BrandLogo
                  size={44}
                  src={draft.branding.logoUrl}
                  alt={draft.branding.appName}
                />
                <p className="text-sm font-bold mt-3 text-[#25D366]">Instant Entry (0s)</p>
                <p className="text-[11px] text-[#8696A0] mt-1">
                  Splash screen skipped — users enter chats immediately.
                </p>
              </div>
            )}
            <BackgroundLoadingBadge
              isPreview
              active={simulateBgLoading}
              config={cornerLoadingConfig}
              logoUrl={draft.branding.logoUrl}
              appName={draft.branding.appName || 'NEXUS CHAT PRO'}
            />
          </div>
        )}

        {/* Screen 5: Login / Signup reflecting Registration policy */}
        {screenId === 'auth' && (
          <div className="relative z-10 flex-1 flex items-center justify-center p-4">
            <div className="w-full max-w-[270px] rounded-2xl bg-[#111B21]/95 border border-[#222E35] p-4 space-y-3 shadow-xl cwf-slot-demo-slide-up">
              <div className="flex items-center gap-2">
                <BrandLogo size={28} src={draft.branding.logoUrl} alt={draft.branding.appName} />
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{draft.branding.appName}</p>
                  <p className="text-[10px] text-[#8696A0] truncate">{draft.branding.tagline}</p>
                </div>
              </div>
              <div className="flex gap-1.5 text-[10px] font-semibold">
                <span
                  className="flex-1 py-1 rounded-lg text-center text-[#0B141A]"
                  style={{ backgroundColor: accent }}
                >
                  Sign In
                </span>
                {draft.systemConfig.allowNewRegistrations !== false ? (
                  <span className="flex-1 py-1 rounded-lg text-center bg-[#202C33] text-[#E9EDEF]">
                    Sign Up Open
                  </span>
                ) : (
                  <span className="flex-1 py-1 rounded-lg text-center bg-rose-500/15 text-rose-300">
                    Sign Up Closed
                  </span>
                )}
              </div>
              <div className="space-y-2">
                <div className="h-8 rounded-lg bg-[#202C33] border border-[#2A3942] px-2.5 flex items-center text-[11px] text-[#8696A0]">
                  Email or Username
                </div>
                <div className="h-8 rounded-lg bg-[#202C33] border border-[#2A3942] px-2.5 flex items-center text-[11px] text-[#8696A0]">
                  ••••••••••
                </div>
                <div
                  className="h-8 rounded-lg flex items-center justify-center text-xs font-bold text-[#0B141A]"
                  style={{ backgroundColor: accent }}
                >
                  Sign In ({slots.loginAnim.style})
                </div>
              </div>
              {draft.systemConfig.requireEmailVerification !== false && (
                <p className="text-[9.5px] text-center text-[#53BDEB]">
                  Email verification required for new accounts
                </p>
              )}
            </div>
          </div>
        )}

        {/* Screen 6: Notifications, Welcome Notice & Live Welcome Voice */}
        {screenId === 'notifications' && (
          <div className="relative z-10 flex-1 p-3 space-y-3 overflow-y-auto scroll-gpu-list">
            <div className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3 flex items-start gap-2.5 cwf-slot-demo-slide-up">
              <Bell className="w-4 h-4 shrink-0 mt-0.5" style={{ color: accent }} />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#E9EDEF]">Welcome Voice System</p>
                <p className="text-[11px] text-[#8696A0] mt-0.5">
                  Status: {draft.systemConfig.welcomeVoiceEnabled !== false ? 'Enabled' : 'Disabled'} ·{' '}
                  {draft.systemConfig.welcomeVoiceMode === 'url' ? 'Custom URL' : draft.systemConfig.welcomeVoiceLang || 'en-US'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (testingVoice) {
                      stopWelcomeVoicePreview();
                      setTestingVoice(false);
                      return;
                    }
                    setTestingVoice(true);
                    void previewWelcomeVoice(draft.systemConfig, { displayName: 'Admin' }).then(
                      (res) => {
                        setTestingVoice(false);
                        if (!res.ok) onToast?.(res.message || 'Voice preview failed.', true);
                      }
                    );
                  }}
                  className="mt-2 px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[10.5px] font-semibold text-[#53BDEB] inline-flex items-center gap-1"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>{testingVoice ? 'Playing...' : 'Test Welcome Voice'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#25D366]/35 p-3.5 space-y-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: accent }} />
                <p className="text-xs font-bold">
                  {draft.welcomeNotice?.title || `Welcome to ${draft.branding.appName || 'NEXUS CHAT PRO'}`}
                </p>
              </div>
              <p className="text-[11px] text-[#AEBAC1] leading-relaxed">
                {draft.welcomeNotice?.message ||
                  'Real-time encrypted messaging, offline queueing, and 72h Unlimited Chat.'}
              </p>
              <div
                className="inline-block px-3 py-1 rounded-lg text-[10px] font-bold text-[#0B141A]"
                style={{ backgroundColor: accent }}
              >
                {draft.welcomeNotice?.ctaLabel || 'Got It'}
              </div>
            </div>
          </div>
        )}

        {/* Screen 7: Animations & Corner Loader Showcase */}
        {screenId === 'animations' && (
          <div className="relative z-10 flex-1 p-3 space-y-2 overflow-y-auto scroll-gpu-list">
            <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
              <span>Master: {draft.animationConfig.enabled ? 'ON' : 'OFF'}</span>
              <span>Corner Logo: {cornerLoadingConfig.cornerLogoEnabled !== false ? cornerLoadingConfig.cornerPosition : 'OFF'}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(DEFAULT_GLOBAL_ANIMATION_SLOTS) as GlobalAnimationSlotKey[])
                .slice(0, 8)
                .map((slotKey) => {
                  const s = slots[slotKey];
                  const demoClass =
                    s.enabled && s.style !== 'none' ? `cwf-slot-demo-${s.style}` : '';
                  return (
                    <div
                      key={`${slotKey}_${replayNonce}`}
                      className={`p-2 rounded-xl bg-[#111B21]/90 border border-[#222E35] ${demoClass}`}
                    >
                      <p className="text-[10px] font-semibold text-[#E9EDEF] truncate">
                        {slotKey.replace('Anim', '')}
                      </p>
                      <p className="text-[9px] font-mono" style={{ color: accent }}>
                        {s.enabled ? `${s.style} · ${s.durationMs}ms` : 'Disabled'}
                      </p>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {screenId === 'users' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-4 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">User Profile &amp; Verified Badge Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-blue-500/20 text-blue-400">Live Draft</span>
            </div>
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 text-center space-y-3">
              <div className="w-16 h-16 rounded-full bg-[#1877F2] mx-auto flex items-center justify-center text-white text-xl font-bold shadow-lg">
                NX
              </div>
              <div>
                <h4 className="font-bold text-white text-sm flex items-center justify-center gap-1.5">
                  Nexus Admin User <VerifiedBadge size="sm" /> <VipBadge size="sm" />
                </h4>
                <p className="text-[11px] text-[#8696A0]">@nexus_admin · Active Subscriber</p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-left text-[11px] bg-[#0B141A] p-3 rounded-xl border border-[#222E35]">
                <div><span className="text-[#8696A0]">Status:</span> <span className="text-emerald-400 font-bold">Verified VIP</span></div>
                <div><span className="text-[#8696A0]">Plan:</span> <span className="text-amber-400 font-bold">VIP Elite</span></div>
              </div>
            </div>
          </div>
        )}

        {screenId === 'games' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">Games &amp; Arcade Hub Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400">Dynamic Studio</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3 space-y-2">
                <span className="text-2xl">🚀</span>
                <p className="text-xs font-bold text-white">Cosmic Meteor Dodger</p>
                <p className="text-[10px] text-[#8696A0]">Arcade · High Score: 2,450</p>
              </div>
              <div className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3 space-y-2">
                <span className="text-2xl">🎱</span>
                <p className="text-xs font-bold text-white">8 Ball Pool Arena</p>
                <p className="text-[10px] text-[#8696A0]">Sports · Online PvP</p>
              </div>
            </div>
          </div>
        )}

        {screenId === 'subscription' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">Subscription Plan Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-400">Pricing Matrix</span>
            </div>
            <div className="rounded-2xl bg-gradient-to-br from-[#111B21] to-[#182229] border border-amber-500/40 p-4 space-y-3 text-center">
              <Crown className="w-8 h-8 text-amber-400 mx-auto" />
              <h4 className="font-bold text-white text-sm">VIP Elite Membership</h4>
              <p className="text-lg font-extrabold text-emerald-400">BDT ৳499 <span className="text-xs text-[#8696A0]">/ 30 days</span></p>
              <div className="text-left text-[11px] space-y-1 bg-[#0B141A] p-3 rounded-xl border border-[#222E35]">
                <p className="text-emerald-400">✓ Official Verified Badge &amp; VIP Frame</p>
                <p className="text-emerald-400">✓ Unlimited AI Chat &amp; 60 Daily Images</p>
                <p className="text-emerald-400">✓ Priority Voice &amp; Video Calls</p>
              </div>
            </div>
          </div>
        )}

        {screenId === 'payment' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">Payment Gateway &amp; bKash/Nagad Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-pink-500/20 text-pink-400">PGW Ready</span>
            </div>
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center text-xs font-bold">
                <div className="p-2 rounded-xl bg-pink-500/20 text-pink-400 border border-pink-500/40">bKash</div>
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/40">Nagad</div>
                <div className="p-2 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/40">Card</div>
              </div>
              <div className="space-y-2 text-[11px]">
                <p className="text-[#8696A0]">Send exact BDT ৳299 to Merchant Account:</p>
                <div className="p-2.5 rounded-xl bg-[#0B141A] font-mono text-white text-center font-bold">01700000000</div>
              </div>
            </div>
          </div>
        )}

        {screenId === 'ai_support' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">AI Support &amp; Meta AI Chat Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-purple-500/20 text-purple-400">Nexus AI Powered</span>
            </div>
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-3 space-y-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[#202C33] text-white">Hello! How can I assist you with your Nexus Chat Pro experience today?</div>
              <div className="p-2.5 rounded-xl bg-[#005C4B] text-[#E7FCE3] ml-auto max-w-[80%]">Tell me about VIP benefits!</div>
            </div>
          </div>
        )}

        {screenId === 'branding' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto text-center">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3 text-left">
              <span className="text-xs font-bold text-white">App Branding &amp; Splash Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400">Identity</span>
            </div>
            <div className="py-6 space-y-3">
              <BrandLogo size={48} src={draft.branding.logoUrl} alt={draft.branding.appName} className="mx-auto" />
              <AnimatedAppName name={draft.branding.appName || 'NEXUS CHAT PRO'} as="h3" className="text-base font-bold text-white" />
              <p className="text-xs text-[#8696A0]">{draft.branding.tagline || 'Real-time private messaging'}</p>
            </div>
          </div>
        )}

        {screenId === 'audio' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">Audio Controls &amp; Welcome Voice Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/20 text-sky-400">TTS Active</span>
            </div>
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 text-center space-y-3">
              <Volume2 className="w-8 h-8 text-sky-400 mx-auto" />
              <p className="text-xs font-bold text-white">Welcome Voice Audio Synthesis</p>
              <button
                type="button"
                onClick={() => void previewWelcomeVoice(draft.systemConfig, { displayName: 'Admin' })}
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold"
              >
                Test Voice Greeting
              </button>
            </div>
          </div>
        )}

        {screenId === 'theme' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">Live Theme &amp; Bubble Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400">Customization</span>
            </div>
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
              <div className="p-3 rounded-2xl bg-[#202C33] text-white text-xs">Incoming message bubble preview</div>
              <div className="p-3 rounded-2xl bg-[#005C4B] text-[#E7FCE3] text-xs ml-auto">Outgoing message bubble preview</div>
            </div>
          </div>
        )}

        {screenId === 'system' && (
          <div className="relative z-10 flex flex-col h-full p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#222E35] pb-3">
              <span className="text-xs font-bold text-white">System Configuration Preview</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-400">Security &amp; Mode</span>
            </div>
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-2 text-xs">
              <p className="text-slate-300">Maintenance Mode: <span className={draft.systemConfig.maintenanceMode ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>{draft.systemConfig.maintenanceMode ? 'ACTIVE' : 'OFF'}</span></p>
              <p className="text-slate-300">New Registrations: <span className="text-emerald-400 font-bold">Open</span></p>
              <p className="text-slate-300">Passkey Security: <span className="text-emerald-400 font-bold">Enabled (WebAuthn)</span></p>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPreviewFrame = () => (
    <div className="space-y-3">
      {/* Screen Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {SCREEN_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setScreenId(tab.id);
              setReplayNonce((n) => n + 1);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              screenId === tab.id
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Responsive Device Presets + BG Loading Simulator + Replay */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {DEVICE_PRESETS.map((preset) => {
            const active = deviceId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                onClick={() => setDeviceId(preset.id)}
                className={`px-2 py-1 rounded-lg text-[10.5px] font-mono font-semibold inline-flex items-center gap-1 transition-colors ${
                  active
                    ? 'bg-[#005C4B] text-[#25D366] border border-[#25D366]/40'
                    : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                {preset.icon === 'phone' && <Smartphone className="w-3 h-3" />}
                {preset.icon === 'tablet' && <Tablet className="w-3 h-3" />}
                {preset.icon === 'desktop' && <Monitor className="w-3 h-3" />}
                <span>{preset.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSimulateBgLoading((v) => !v)}
            title="Simulate background loading to preview corner logo"
            className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors ${
              simulateBgLoading
                ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/35'
                : 'bg-[#202C33] text-[#8696A0]'
            }`}
          >
            <Loader2 className={`w-3 h-3 ${simulateBgLoading ? 'animate-spin' : ''}`} />
            <span>BG Logo</span>
          </button>
          <button
            type="button"
            onClick={() => setReplayNonce((n) => n + 1)}
            className="px-2 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[10.5px] font-semibold text-[#53BDEB] inline-flex items-center gap-1"
          >
            <Play className="w-3 h-3" />
            <span>Replay</span>
          </button>
        </div>
      </div>

      {/* Scaled Viewport Frame */}
      <div
        ref={viewportHostRef}
        className="w-full rounded-2xl bg-[#070D11] border border-[#222E35] p-2 flex flex-col items-center justify-center overflow-hidden"
      >
        <div
          style={{
            width: `${Math.round(selectedDevice.width * scale)}px`,
            height: `${scaledHeight}px`,
          }}
          className="relative overflow-hidden rounded-xl border border-[#2A3942] shadow-2xl"
        >
          <div
            style={{
              width: `${selectedDevice.width}px`,
              height: `${selectedDevice.height}px`,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            {renderDeviceScreen()}
          </div>
        </div>
        <p className="text-[10px] text-[#8696A0] font-mono mt-1.5 tabular-nums">
          {selectedDevice.label} · {Math.round(scale * 100)}% scale
        </p>
      </div>

      {/* Interactive Draft Control Sandbox */}
      <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#E9EDEF] flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#25D366]" />
            <span>Real-Time Control Studio</span>
          </span>
          {diffList.length > 0 ? (
            <span className="text-[10px] font-mono text-amber-400">
              {diffList.length} unpublished
            </span>
          ) : (
            <span className="text-[10px] font-mono text-[#25D366]">Synced with Live</span>
          )}
        </div>

        {/* Fast Feature & Entry Quick Toggles */}
        <div className="flex flex-wrap gap-1.5">
          {[
            {
              label: `Discover: ${discoverActive ? 'ON' : 'OFF'}`,
              active: discoverActive,
              onClick: () =>
                commitDraftMutation((prev) => ({
                  ...prev,
                  systemConfig: { ...prev.systemConfig, enableDiscoverTab: !discoverActive },
                })),
            },
            {
              label: `Free Chat: ${freeChatActive ? 'ON' : 'OFF'}`,
              active: freeChatActive,
              onClick: () =>
                commitDraftMutation((prev) => ({
                  ...prev,
                  freeChatConfig: { ...prev.freeChatConfig, freeChatEnabled: !freeChatActive },
                })),
            },
            {
              label: `Corner Logo: ${cornerLoadingConfig.cornerLogoEnabled !== false ? cornerLoadingConfig.cornerPosition : 'OFF'}`,
              active: cornerLoadingConfig.cornerLogoEnabled !== false,
              onClick: () => {
                const positions: Array<'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'> = [
                  'top-right',
                  'top-left',
                  'bottom-right',
                  'bottom-left',
                ];
                commitDraftMutation((prev) => {
                  const cur = prev.animationConfig.loadingControl || DEFAULT_APP_LOADING_CONTROL;
                  if (cur.cornerLogoEnabled === false) {
                    return {
                      ...prev,
                      animationConfig: {
                        ...prev.animationConfig,
                        loadingControl: { ...cur, cornerLogoEnabled: true, cornerPosition: 'top-right' },
                      },
                    };
                  }
                  const idx = positions.indexOf(cur.cornerPosition || 'top-right');
                  if (idx === positions.length - 1) {
                    return {
                      ...prev,
                      animationConfig: {
                        ...prev.animationConfig,
                        loadingControl: { ...cur, cornerLogoEnabled: false },
                      },
                    };
                  }
                  return {
                    ...prev,
                    animationConfig: {
                      ...prev.animationConfig,
                      loadingControl: { ...cur, cornerLogoEnabled: true, cornerPosition: positions[idx + 1] },
                    },
                  };
                });
              },
            },
            {
              label: `Welcome Voice: ${draft.systemConfig.welcomeVoiceEnabled !== false ? 'ON' : 'OFF'}`,
              active: draft.systemConfig.welcomeVoiceEnabled !== false,
              onClick: () =>
                commitDraftMutation((prev) => ({
                  ...prev,
                  systemConfig: {
                    ...prev.systemConfig,
                    welcomeVoiceEnabled: prev.systemConfig.welcomeVoiceEnabled === false,
                  },
                })),
            },
            {
              label: `Maintenance: ${draft.systemConfig.maintenanceMode ? 'ON' : 'OFF'}`,
              active: draft.systemConfig.maintenanceMode,
              onClick: () =>
                commitDraftMutation((prev) => ({
                  ...prev,
                  systemConfig: {
                    ...prev.systemConfig,
                    maintenanceMode: !prev.systemConfig.maintenanceMode,
                  },
                })),
            },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.onClick}
              className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                btn.active
                  ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/35'
                  : 'bg-[#202C33] text-[#8696A0] border border-[#2A3942]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {/* App Entry Time Presets inside Live Preview */}
        <div className="flex items-center justify-between gap-1.5 bg-[#111B21] rounded-lg px-2 py-1.5 border border-[#222E35]">
          <span className="text-[10px] text-[#8696A0] shrink-0">Entry Time:</span>
          <div className="flex items-center gap-1 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => {
                commitDraftMutation((prev) => ({
                  ...prev,
                  splashConfig: { ...prev.splashConfig, enabled: false },
                }));
                setScreenId('splash');
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                !draft.splashConfig.enabled
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-[#202C33] text-[#8696A0]'
              }`}
            >
              0s
            </button>
            {[500, 750, 1200, 2200].map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => {
                  commitDraftMutation((prev) => ({
                    ...prev,
                    splashConfig: { ...prev.splashConfig, enabled: true, durationMs: ms },
                  }));
                  setScreenId('splash');
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${
                  draft.splashConfig.enabled && draft.splashConfig.durationMs === ms
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#202C33] text-[#8696A0]'
                }`}
              >
                {ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`}
              </button>
            ))}
          </div>
        </div>

        {/* Visual Customization Tweaks */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const rnd = pickRandomChatTheme();
              commitDraftMutation((prev) => ({
                ...prev,
                chatCustomization: {
                  ...prev.chatCustomization,
                  presetThemeId: rnd.id,
                  category: rnd.category,
                  customBgColor: '',
                  customWallpaperUrl: '',
                  sentBubbleColor: rnd.sentBubbleColor,
                  receivedBubbleColor: rnd.receivedBubbleColor,
                },
              }));
              setScreenId('thread');
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#E9EDEF] text-left truncate inline-flex items-center gap-1.5"
          >
            <Palette className="w-3 h-3 text-[#25D366] shrink-0" />
            <span className="truncate">Random Theme</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const nextEffects: Array<AppAnimationConfig['globalBackground']['effect']> = [
                'none',
                'gradient-wave',
                'particles',
                'floating-orbs',
                'stars',
              ];
              const idx = nextEffects.indexOf(draft.animationConfig.globalBackground.effect);
              const nextEffect = nextEffects[(idx + 1) % nextEffects.length];
              commitDraftMutation((prev) => ({
                ...prev,
                animationConfig: {
                  ...prev.animationConfig,
                  enabled: nextEffect !== 'none' ? true : prev.animationConfig.enabled,
                  globalBackground: {
                    ...prev.animationConfig.globalBackground,
                    effect: nextEffect,
                  },
                },
              }));
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#E9EDEF] text-left truncate"
          >
            BG: {draft.animationConfig.globalBackground.effect}
          </button>

          <label className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-[11px] text-[#E9EDEF] flex items-center justify-between gap-2">
            <span>Accent</span>
            <input
              type="color"
              value={draft.branding.accentColor || '#25D366'}
              onChange={(e) => {
                const val = e.target.value;
                commitDraftMutation((prev) => ({
                  ...prev,
                  branding: { ...prev.branding, accentColor: val },
                }));
              }}
              className="w-6 h-5 bg-transparent border-0 cursor-pointer"
            />
          </label>

          <select
            aria-label="Draft animation slot preset"
            value=""
            onChange={(e) => {
              const mode = e.target.value as 'crisp' | 'funny' | 'minimal';
              if (!mode) return;
              const base = normalizeGlobalAnimationSlots(DEFAULT_GLOBAL_ANIMATION_SLOTS);
              (Object.keys(base) as GlobalAnimationSlotKey[]).forEach((k) => {
                if (mode === 'funny') {
                  base[k] = { enabled: true, style: 'bounce-funny', speed: 1.15, durationMs: 320 };
                } else if (mode === 'minimal') {
                  base[k] = { enabled: true, style: 'fade', speed: 0.9, durationMs: 220 };
                }
              });
              commitDraftMutation((prev) => ({
                ...prev,
                animationConfig: { ...prev.animationConfig, enabled: true, globalAnimations: base },
              }));
              setScreenId('animations');
            }}
            className="px-2 py-1.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
          >
            <option value="">Slot Preset...</option>
            <option value="crisp">Crisp Default (14 slots)</option>
            <option value="funny">Funny Bouncy (14 slots)</option>
            <option value="minimal">Minimal Calm (14 slots)</option>
          </select>
        </div>

        {/* Theme quick selector */}
        <select
          aria-label="Draft default chat theme"
          value={draft.chatCustomization.presetThemeId || 'nexus_obsidian'}
          onChange={(e) => {
            const preset = CHAT_THEME_GALLERY.find((t) => t.id === e.target.value);
            if (!preset) return;
            commitDraftMutation((prev) => ({
              ...prev,
              chatCustomization: {
                ...prev.chatCustomization,
                presetThemeId: preset.id,
                category: preset.category,
                customBgColor: '',
                customWallpaperUrl: '',
                sentBubbleColor: preset.sentBubbleColor,
                receivedBubbleColor: preset.receivedBubbleColor,
              },
            }));
            setScreenId('thread');
          }}
          className="w-full h-8 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-[11px] text-[#E9EDEF]"
        >
          {CHAT_THEME_GALLERY.map((t) => (
            <option key={t.id} value={t.id}>
              {t.category}: {t.name}
            </option>
          ))}
        </select>

        {/* Undo / Redo / Reset / Save Draft / Publish */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Undo preview edit"
            className="px-2 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] disabled:opacity-40 text-[11px] text-[#E9EDEF] inline-flex items-center gap-1"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Redo preview edit"
            className="px-2 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] disabled:opacity-40 text-[11px] text-[#E9EDEF] inline-flex items-center gap-1"
          >
            <Redo2 className="w-3.5 h-3.5" />
            <span>Redo</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Reset to live Firestore state"
            className="px-2 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] text-[#8696A0] hover:text-[#E9EDEF] inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={handleSaveLocalDraft}
            className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#53BDEB] inline-flex items-center gap-1"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            onClick={handleLoadLocalDraft}
            className="px-2 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] text-[#AEBAC1] inline-flex items-center gap-1"
          >
            <Upload className="w-3 h-3" />
            <span>Load</span>
          </button>
        </div>

        {savedLocalAt && (
          <p className="text-[10px] text-[#8696A0]">
            Draft saved at {new Date(savedLocalAt).toLocaleTimeString()}
          </p>
        )}

        <button
          type="button"
          disabled={!canPublish || diffList.length === 0 || publishing}
          onClick={() => setConfirmOpen(true)}
          className="w-full h-9 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-45 text-[#0B141A] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <Check className="w-4 h-4" />
          <span>
            {diffList.length > 0
              ? `Publish ${diffList.length} Draft Change(s) Live`
              : 'Synced Live (Toggle any option above to Preview & Publish)'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-display font-bold text-[#E9EDEF] truncate">
              Live App Preview &amp; Control
            </h3>
            <p className="text-[11px] text-[#8696A0] truncate">
              Real feature flags &amp; config · Save Draft &amp; Publish Live
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setPreviewEnabled((v) => !v)}
            aria-pressed={previewEnabled}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
              previewEnabled
                ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/35'
                : 'bg-[#202C33] text-[#8696A0] border border-[#2A3942]'
            }`}
          >
            {previewEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{previewEnabled ? 'ON' : 'OFF'}</span>
          </button>

          {previewEnabled && (
            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              aria-label="Open fullscreen live preview"
              className="p-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {previewEnabled ? (
        renderPreviewFrame()
      ) : (
        <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
          Live Preview is paused. Toggle <strong className="text-[#E9EDEF]">ON</strong> above to
          inspect live features, test entry splash &amp; corner loader, and publish changes.
        </div>
      )}

      {/* Fullscreen Preview Modal */}
      {fullscreenOpen && (
        <div
          onClick={() => setFullscreenOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl max-h-[92dvh] overflow-y-auto scroll-gpu-list rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#25D366]" />
                <h3 className="text-base font-display font-bold text-[#E9EDEF]">
                  Fullscreen Live Preview &amp; Draft Studio
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                aria-label="Close fullscreen preview"
                className="p-2 rounded-full bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderPreviewFrame()}
          </div>
        </div>
      )}

      {/* Publish Confirmation Diff Modal */}
      {confirmOpen && (
        <div
          onClick={() => !publishing && setConfirmOpen(false)}
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#111B21] border border-[#2A3942] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-display font-bold text-[#E9EDEF]">
                  Publish Changes to Live App?
                </h3>
                <p className="text-xs text-[#8696A0]">
                  These changes will persist in Firebase and update every active user immediately.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 max-h-52 overflow-y-auto space-y-1.5">
              {diffList.map((line) => (
                <p key={line} className="text-xs text-[#E9EDEF] flex items-start gap-2">
                  <span className="text-[#25D366] shrink-0">•</span>
                  <span>{line}</span>
                </p>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={publishing}
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#202C33] text-xs font-semibold text-[#8696A0]"
              >
                Keep as Draft
              </button>
              <button
                type="button"
                disabled={publishing}
                onClick={() => void handleConfirmPublish()}
                className="px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {publishing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{publishing ? 'Publishing...' : 'Confirm & Publish'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
