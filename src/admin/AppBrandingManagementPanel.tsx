import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  History,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  Maximize2,
  Palette,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  AnimationPageScope,
  AnimationRuleItem,
  AppAnimationConfig,
  AppBrandingConfig,
  AppNameAnimationStyle,
  BackgroundEffectStyle,
  BrandingSnapshotRecord,
  ButtonAnimationStyle,
  DEFAULT_APP_ANIMATION_CONFIG,
  DEFAULT_APP_BRANDING,
  DEFAULT_PAGE_BACKGROUND,
  DEFAULT_SPLASH_SCREEN_CONFIG,
  LogoAnimationStyle,
  LogoPositionMode,
  PageBackgroundConfig,
  PageTransitionStyle,
  SplashScreenConfig,
  SystemConfig,
} from '../types';
import {
  processAndroidLauncherIconFile,
  processAppDownloadLogoFile,
  saveAppBrandingToFirestore,
} from '../services/featureService';
import {
  getContrastRatio,
  processSplashLogoFile,
  sanitizeSplashConfig,
} from '../services/splashService';
import {
  createBrandingSnapshot,
  fetchBrandingSnapshots,
  saveBrandingAnimationsConfig,
  uploadBrandingMediaAsset,
} from '../services/brandingAnimationService';
import { auth } from '../firebase';
import { BrandLogo } from '../components/BrandLogo';
import { AnimatedAppName } from '../components/AnimatedAppName';
import { SplashScreen } from '../components/SplashScreen';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface AppBrandingManagementPanelProps {
  branding: AppBrandingConfig;
  systemConfig: SystemConfig;
  animationConfig?: AppAnimationConfig;
  onSaveAnimationConfig?: (nextConfig: AppAnimationConfig) => Promise<void>;
  onSaveSystemConfig: (nextConfig: SystemConfig) => Promise<void>;
  onAuditLog: (action: string, target: string, details: string) => Promise<void>;
}

const SPLASH_BG_PRESETS = [
  { label: 'Obsidian', hex: '#0B141A' },
  { label: 'Deep Slate', hex: '#0F172A' },
  { label: 'Forest Dark', hex: '#06281E' },
  { label: 'Midnight', hex: '#111827' },
  { label: 'Royal Indigo', hex: '#1E1B4B' },
  { label: 'Crisp White', hex: '#FFFFFF' },
];

const SPLASH_TEXT_PRESETS = [
  { label: 'Soft White', hex: '#E9EDEF' },
  { label: 'Emerald', hex: '#25D366' },
  { label: 'Gold', hex: '#FBBF24' },
  { label: 'Sky Cyan', hex: '#38BDF8' },
  { label: 'Ink Dark', hex: '#0F172A' },
];

export const AppBrandingManagementPanel: React.FC<AppBrandingManagementPanelProps> = ({
  branding,
  systemConfig,
  animationConfig,
  onSaveAnimationConfig,
  onSaveSystemConfig,
  onAuditLog,
}) => {
  const [brandDraft, setBrandDraft] = useState<AppBrandingConfig>(branding);
  const [splashDraft, setSplashDraft] = useState<SplashScreenConfig>(
    sanitizeSplashConfig(systemConfig.splashConfig)
  );
  const [animDraft, setAnimDraft] = useState<AppAnimationConfig>(
    animationConfig || DEFAULT_APP_ANIMATION_CONFIG
  );
  const [studioTab, setStudioTab] = useState<
    'identity' | 'logo_anim' | 'backgrounds' | 'animations' | 'history'
  >('identity');
  const [bgTargetScope, setBgTargetScope] = useState<'global' | AnimationPageScope>('global');
  const [snapshots, setSnapshots] = useState<BrandingSnapshotRecord[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [uploadingBgAsset, setUploadingBgAsset] = useState(false);

  const [adaptiveSafeZone, setAdaptiveSafeZone] = useState(true);
  const [showCompanyFields, setShowCompanyFields] = useState(false);

  const [uploadingAppLogo, setUploadingAppLogo] = useState(false);
  const [uploadingAndroidIcon, setUploadingAndroidIcon] = useState(false);
  const [uploadingSplashLogo, setUploadingSplashLogo] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const [saving, setSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [saveToast, setSaveToast] = useState('');
  const [saveError, setSaveError] = useState('');

  const [previewTab, setPreviewTab] = useState<'android' | 'splash' | 'animations'>('android');
  const [replayKey, setReplayKey] = useState(1);
  const [fullscreenSplash, setFullscreenSplash] = useState(false);

  const appLogoRef = useRef<HTMLInputElement | null>(null);
  const androidIconRef = useRef<HTMLInputElement | null>(null);
  const splashLogoRef = useRef<HTMLInputElement | null>(null);
  const bgAssetRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setBrandDraft(branding);
  }, [branding]);

  useEffect(() => {
    setSplashDraft(sanitizeSplashConfig(systemConfig.splashConfig));
  }, [systemConfig.splashConfig]);

  useEffect(() => {
    if (animationConfig) setAnimDraft(animationConfig);
  }, [animationConfig]);

  const loadSnapshotHistory = async () => {
    setLoadingSnapshots(true);
    try {
      const list = await fetchBrandingSnapshots(20);
      setSnapshots(list);
    } catch {
      // ignore non-fatal history load errors
    } finally {
      setLoadingSnapshots(false);
    }
  };

  useEffect(() => {
    if (studioTab === 'history') {
      void loadSnapshotHistory();
    }
  }, [studioTab]);

  const savedSplash = sanitizeSplashConfig(systemConfig.splashConfig);
  const hasUnsavedChanges =
    (brandDraft.appName || '').trim() !== (branding.appName || '').trim() ||
    (brandDraft.tagline || '').trim() !== (branding.tagline || '').trim() ||
    (brandDraft.logoUrl || '').trim() !== (branding.logoUrl || '').trim() ||
    (brandDraft.androidIconUrl || '').trim() !== (branding.androidIconUrl || '').trim() ||
    (brandDraft.companyName || '').trim() !== (branding.companyName || '').trim() ||
    (brandDraft.companyTagline || '').trim() !== (branding.companyTagline || '').trim() ||
    (brandDraft.brandingSubtitle || '').trim() !== (branding.brandingSubtitle || '').trim() ||
    (brandDraft.developerName || '').trim() !== (branding.developerName || '').trim() ||
    (brandDraft.footerText || '').trim() !== (branding.footerText || '').trim() ||
    (brandDraft.companyLogoUrl || '').trim() !== (branding.companyLogoUrl || '').trim() ||
    splashDraft.enabled !== savedSplash.enabled ||
    splashDraft.brandName.trim() !== savedSplash.brandName.trim() ||
    splashDraft.backgroundColor.toLowerCase() !== savedSplash.backgroundColor.toLowerCase() ||
    splashDraft.textColor.toLowerCase() !== savedSplash.textColor.toLowerCase() ||
    splashDraft.logoUrl.trim() !== savedSplash.logoUrl.trim() ||
    splashDraft.animation !== savedSplash.animation ||
    JSON.stringify(animDraft) !== JSON.stringify(animationConfig || DEFAULT_APP_ANIMATION_CONFIG);

  const effectiveAndroidIcon =
    (brandDraft.androidIconUrl || '').trim() || (brandDraft.logoUrl || '').trim() || '/pwa-192x192.png';
  const contrastRatio = getContrastRatio(splashDraft.textColor, splashDraft.backgroundColor);

  const handleUploadAppLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadingAppLogo(true);
    try {
      const pngUrl = await processAppDownloadLogoFile(file);
      setBrandDraft((p) => ({ ...p, logoUrl: pngUrl }));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to optimize selected app logo.');
    } finally {
      setUploadingAppLogo(false);
    }
  };

  const handleUploadAndroidIcon = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadingAndroidIcon(true);
    try {
      const pngUrl = await processAndroidLauncherIconFile(file, {
        adaptiveSafeZone,
        backdropHex: adaptiveSafeZone ? '#0B141A' : undefined,
      });
      setBrandDraft((p) => ({ ...p, androidIconUrl: pngUrl }));
      setPreviewTab('android');
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to process selected Android icon.'
      );
    } finally {
      setUploadingAndroidIcon(false);
    }
  };

  const handleUploadSplashLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadingSplashLogo(true);
    try {
      const dataUrl = await processSplashLogoFile(file);
      setSplashDraft((p) => ({ ...p, logoUrl: dataUrl }));
      setPreviewTab('splash');
      setReplayKey((k) => k + 1);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to process splash logo.');
    } finally {
      setUploadingSplashLogo(false);
    }
  };

  const handleSaveAll = async () => {
    setSaveError('');
    setUploadError('');
    setSaving(true);
    try {
      const cleanAppName = (brandDraft.appName || '').trim().slice(0, 60) || 'NEXUS CHAT PRO';
      const cleanSplash = sanitizeSplashConfig({
        ...splashDraft,
        updatedAtMs: Date.now(),
      });
      const nextBranding: AppBrandingConfig = {
        ...brandDraft,
        appName: cleanAppName,
      };
      const nextSystemConfig: SystemConfig = {
        ...systemConfig,
        appName: cleanAppName,
        splashConfig: cleanSplash,
      };

      await saveAppBrandingToFirestore(nextBranding);
      await onSaveSystemConfig(nextSystemConfig);
      if (onSaveAnimationConfig) {
        await onSaveAnimationConfig(animDraft);
      } else {
        await saveBrandingAnimationsConfig(animDraft);
      }
      await createBrandingSnapshot({
        label: `${cleanAppName} · Logo:${animDraft.logo.style} · BG:${animDraft.globalBackground.effect}`,
        branding: nextBranding,
        splashConfig: cleanSplash,
        animationConfig: animDraft,
        createdByEmail: auth.currentUser?.email || undefined,
      }).catch(() => {});
      await onAuditLog(
        'save_app_branding_management',
        'app_config/branding+system+splash+animations',
        `appName="${cleanAppName}", logoAnim=${animDraft.logo.style}, btnAnim=${animDraft.buttons.style}, pageAnim=${animDraft.pageTransition.style}`
      );

      setBrandDraft(nextBranding);
      setSplashDraft(cleanSplash);
      setSaveToast('All branding, splash & animation settings saved and synced live.');
      window.setTimeout(() => setSaveToast(''), 3800);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save branding settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDynamicBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadingBgAsset(true);
    try {
      const uid = auth.currentUser?.uid || 'admin';
      const url = await uploadBrandingMediaAsset(uid, file, 'bg');
      setAnimDraft((prev) => {
        if (bgTargetScope === 'global') {
          return {
            ...prev,
            globalBackground: { ...prev.globalBackground, imageUrl: url },
          };
        }
        const cur = prev.pageBackgrounds?.[bgTargetScope] || { ...DEFAULT_PAGE_BACKGROUND };
        return {
          ...prev,
          pageBackgrounds: {
            ...prev.pageBackgrounds,
            [bgTargetScope]: { ...cur, imageUrl: url },
          },
        };
      });
      setPreviewTab('animations');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload background image.');
    } finally {
      setUploadingBgAsset(false);
    }
  };

  const handleRollbackSnapshot = async (snap: BrandingSnapshotRecord) => {
    setSaveError('');
    setRollingBackId(snap.id);
    try {
      const cleanSplash = sanitizeSplashConfig({ ...snap.splashConfig, updatedAtMs: Date.now() });
      const nextBranding: AppBrandingConfig = {
        ...DEFAULT_APP_BRANDING,
        ...snap.branding,
      };
      const nextSys: SystemConfig = {
        ...systemConfig,
        appName: nextBranding.appName || systemConfig.appName,
        splashConfig: cleanSplash,
      };
      await saveAppBrandingToFirestore(nextBranding);
      await onSaveSystemConfig(nextSys);
      if (onSaveAnimationConfig) {
        await onSaveAnimationConfig(snap.animationConfig);
      } else {
        await saveBrandingAnimationsConfig(snap.animationConfig);
      }
      setBrandDraft(nextBranding);
      setSplashDraft(cleanSplash);
      setAnimDraft(snap.animationConfig);
      await onAuditLog('rollback_branding_snapshot', snap.id, `Rolled back to "${snap.label}"`);
      setSaveToast(`Rolled back to snapshot: ${snap.label}`);
      window.setTimeout(() => setSaveToast(''), 3800);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to rollback snapshot.');
    } finally {
      setRollingBackId(null);
    }
  };

  const handleResetAllDefaults = async () => {
    setSaveError('');
    setUploadError('');
    setSaving(true);
    try {
      const nextBranding: AppBrandingConfig = {
        ...DEFAULT_APP_BRANDING,
        enabledModules: brandDraft.enabledModules,
      };
      const cleanSplash = sanitizeSplashConfig({
        ...DEFAULT_SPLASH_SCREEN_CONFIG,
        updatedAtMs: Date.now(),
      });
      const nextSystemConfig: SystemConfig = {
        ...systemConfig,
        appName: DEFAULT_APP_BRANDING.appName,
        splashConfig: cleanSplash,
      };
      await saveAppBrandingToFirestore(nextBranding);
      await onSaveSystemConfig(nextSystemConfig);
      if (onSaveAnimationConfig) {
        await onSaveAnimationConfig({ ...DEFAULT_APP_ANIMATION_CONFIG });
      } else {
        await saveBrandingAnimationsConfig({ ...DEFAULT_APP_ANIMATION_CONFIG });
      }
      await onAuditLog(
        'reset_app_branding_management',
        'app_config/branding+system+splash+animations',
        'Reset App Name, Logos, Splash, and Animation controls to defaults'
      );
      setBrandDraft(nextBranding);
      setSplashDraft(cleanSplash);
      setAnimDraft({ ...DEFAULT_APP_ANIMATION_CONFIG });
      setReplayKey((k) => k + 1);
      setSaveToast('All branding & animation settings reset to defaults.');
      window.setTimeout(() => setSaveToast(''), 3200);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to reset branding settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-6xl space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Unified App Branding Controls */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-5">
          {/* Core App Identity: App Name, App Logo, Android Home Screen Icon */}
          <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#222E35]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                    App Branding Management
                  </h2>
                  <p className="text-xs text-[#8696A0]">
                    Control App Name, App Logo, Android Home Screen Icon, Splash Logo, Background &amp; Bottom Text from one place.
                  </p>
                </div>
              </div>

              {hasUnsavedChanges ? (
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-300">
                  Unsaved changes
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-full bg-[#25D366]/10 border border-[#25D366]/25 text-[11px] font-semibold text-[#25D366] flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Synced live
                </span>
              )}
            </div>

            {/* Branding & Animation Studio Sub-Navigation */}
            <div className="flex flex-wrap items-center gap-1.5 bg-[#0B141A] border border-[#222E35] p-1.5 rounded-2xl">
              {(
                [
                  { id: 'identity', label: 'Identity & Logos', icon: Building2 },
                  { id: 'logo_anim', label: 'Logo Animation', icon: Sparkles },
                  { id: 'backgrounds', label: 'Dynamic Backgrounds', icon: ImageIcon },
                  { id: 'animations', label: 'Animation Center', icon: Wand2 },
                  { id: 'history', label: 'History & Rollback', icon: History },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = studioTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStudioTab(tab.id);
                      if (tab.id !== 'identity' && tab.id !== 'history') {
                        setPreviewTab('animations');
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#111B21]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {studioTab === 'identity' && (
              <>
            {/* 1. App Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="branding-app-name" className="text-xs font-semibold text-[#E9EDEF]">
                    App Name
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-[#8696A0]">
                    {(brandDraft.appName || '').length}/60
                  </span>
                </div>
                <input
                  id="branding-app-name"
                  type="text"
                  maxLength={60}
                  value={brandDraft.appName ?? ''}
                  onChange={(e) => setBrandDraft((p) => ({ ...p, appName: e.target.value }))}
                  placeholder="e.g. NEXUS CHAT X"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] focus:border-[#25D366] focus:outline-none text-sm text-[#E9EDEF]"
                />
                <p className="text-[11px] text-[#8696A0] mt-1">
                  Updates browser title, Login header, PWA install prompt &amp; notifications.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="branding-app-tagline" className="text-xs font-semibold text-[#E9EDEF]">
                    App Tagline / Description
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-[#8696A0]">
                    {(brandDraft.tagline || '').length}/160
                  </span>
                </div>
                <input
                  id="branding-app-tagline"
                  type="text"
                  maxLength={160}
                  value={brandDraft.tagline ?? ''}
                  onChange={(e) => setBrandDraft((p) => ({ ...p, tagline: e.target.value }))}
                  placeholder="Private Messaging & Social Platform"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] focus:border-[#25D366] focus:outline-none text-sm text-[#E9EDEF]"
                />
                <p className="text-[11px] text-[#8696A0] mt-1">
                  Shown in PWA manifest description &amp; browser metadata.
                </p>
              </div>
            </div>

            {uploadError && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
                {uploadError}
              </p>
            )}

            {/* 2. App Logo & 3. Android Home Screen App Icon */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* App Logo */}
              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#E9EDEF]">App Logo</p>
                    <p className="text-[11px] text-[#8696A0]">
                      In-app header, Login bar, tab favicon &amp; share branding.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={appLogoRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadAppLogo}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingAppLogo}
                      onClick={() => appLogoRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {uploadingAppLogo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{uploadingAppLogo ? 'Optimizing...' : 'Upload'}</span>
                    </button>
                    {brandDraft.logoUrl !== '/pwa-192x192.png' && (
                      <button
                        type="button"
                        onClick={() => setBrandDraft((p) => ({ ...p, logoUrl: '/pwa-192x192.png' }))}
                        className="p-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#8696A0]"
                        title="Reset App Logo to default"
                        aria-label="Reset App Logo to default"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-[#111B21] border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden p-1.5">
                    <BrandLogo
                      size={38}
                      src={brandDraft.logoUrl}
                      alt={brandDraft.appName || 'App Logo'}
                    />
                  </div>
                  <input
                    type="text"
                    aria-label="App Logo URL"
                    value={
                      brandDraft.logoUrl?.startsWith('data:')
                        ? '(Uploaded custom App Logo PNG)'
                        : brandDraft.logoUrl ?? ''
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === '(Uploaded custom App Logo PNG)') return;
                      setBrandDraft((p) => ({ ...p, logoUrl: v }));
                    }}
                    placeholder="/pwa-192x192.png or https://example.com/logo.png"
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                  />
                </div>
              </div>

              {/* Android Home Screen App Icon */}
              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-[#25D366]" />
                      <span>Android Home Screen Icon</span>
                    </p>
                    <p className="text-[11px] text-[#8696A0]">
                      Manifest 192/512px &amp; maskable launcher icon (defaults to App Logo if empty).
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={androidIconRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadAndroidIcon}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingAndroidIcon}
                      onClick={() => androidIconRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {uploadingAndroidIcon ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{uploadingAndroidIcon ? 'Optimizing...' : 'Upload'}</span>
                    </button>
                    {Boolean((brandDraft.androidIconUrl || '').trim()) && (
                      <button
                        type="button"
                        onClick={() => setBrandDraft((p) => ({ ...p, androidIconUrl: '' }))}
                        className="p-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#8696A0]"
                        title="Clear custom Android icon (fall back to App Logo)"
                        aria-label="Clear custom Android icon"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-[14px] bg-[#111B21] border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden p-1">
                    <BrandLogo
                      size={40}
                      src={effectiveAndroidIcon}
                      alt={`${brandDraft.appName || 'App'} Android Icon`}
                    />
                  </div>
                  <input
                    type="text"
                    aria-label="Android Home Screen Icon URL"
                    value={
                      brandDraft.androidIconUrl?.startsWith('data:')
                        ? '(Uploaded Android Launcher PNG)'
                        : brandDraft.androidIconUrl ?? ''
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === '(Uploaded Android Launcher PNG)') return;
                      setBrandDraft((p) => ({ ...p, androidIconUrl: v }));
                    }}
                    placeholder="Empty = uses App Logo automatically"
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="inline-flex items-center gap-2 text-[11px] text-[#8696A0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adaptiveSafeZone}
                      onChange={(e) => setAdaptiveSafeZone(e.target.checked)}
                      className="rounded accent-[#25D366]"
                    />
                    <span>Android adaptive maskable safe-zone padding</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setBrandDraft((p) => ({ ...p, androidIconUrl: p.logoUrl || '/pwa-192x192.png' }))
                    }
                    className="text-[11px] font-medium text-[#25D366] hover:underline"
                  >
                    Copy App Logo
                  </button>
                </div>
              </div>
            </div>

            {/* Honest Android PWA WebAPK / Home Screen Icon Behavior Info */}
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 flex items-start gap-2.5 text-[11px] text-[#8696A0] leading-relaxed">
              <Info className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-[#E9EDEF]">Android Home Screen Update Behavior: </span>
                Saving clears server &amp; Service Worker manifest/icon caches immediately so new installs and browser install prompts use the updated icon &amp; name right away. For PWAs already added to an Android home screen, Chrome/Android WebAPK updates launcher icons lazily in the background—reinstalling from Chrome (&ldquo;Install app&rdquo; / &ldquo;Add to Home screen&rdquo;) refreshes an existing launcher icon immediately.
              </div>
            </div>
            {/* 4, 5, 6, 7. Splash Screen Controls */}
            <div className="pt-5 border-t border-[#222E35] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#222E35]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
                    Splash Screen Branding
                  </h3>
                  <p className="text-xs text-[#8696A0]">
                    Enable/disable startup splash, upload Splash Logo, pick Background Color, and edit bottom splash text.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-xs font-medium text-[#8696A0]">
                  {splashDraft.enabled ? 'Splash Enabled' : 'Splash Disabled'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Enable or disable Splash Screen"
                  aria-checked={splashDraft.enabled}
                  onClick={() => {
                    setSplashDraft((p) => ({ ...p, enabled: !p.enabled }));
                    setPreviewTab('splash');
                    setReplayKey((k) => k + 1);
                  }}
                  className={`relative w-12 h-6 rounded-full transition-colors ${
                    splashDraft.enabled ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                      splashDraft.enabled ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Splash Bottom Text + Splash Logo */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="branding-splash-text" className="text-xs font-semibold text-[#E9EDEF]">
                    Splash Bottom Text
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-[#8696A0]">
                    {splashDraft.brandName.length}/60
                  </span>
                </div>
                <input
                  id="branding-splash-text"
                  type="text"
                  maxLength={60}
                  value={splashDraft.brandName}
                  onChange={(e) => {
                    setSplashDraft((p) => ({ ...p, brandName: e.target.value }));
                    setPreviewTab('splash');
                  }}
                  placeholder="e.g. FROM ANKON"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] focus:border-[#25D366] focus:outline-none text-sm text-[#E9EDEF]"
                />
                <p className="text-[11px] text-[#8696A0] mt-1">
                  Supports formats like &ldquo;FROM ANKON&rdquo; or &ldquo;NEXUS&rdquo;.
                </p>
              </div>

              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E9EDEF]">Splash Screen Logo</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={splashLogoRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadSplashLogo}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingSplashLogo}
                      onClick={() => splashLogoRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[11px] font-bold text-[#0B141A] flex items-center gap-1 disabled:opacity-50"
                    >
                      {uploadingSplashLogo ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Upload className="w-3 h-3" />
                      )}
                      <span>{uploadingSplashLogo ? 'Processing...' : 'Upload'}</span>
                    </button>
                    {splashDraft.logoUrl !== '/pwa-512x512.png' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSplashDraft((p) => ({ ...p, logoUrl: '/pwa-512x512.png' }));
                          setReplayKey((k) => k + 1);
                        }}
                        className="p-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#8696A0]"
                        title="Reset Splash Logo"
                        aria-label="Reset Splash Logo"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-10 h-10 rounded-lg border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden p-1"
                    style={{ backgroundColor: splashDraft.backgroundColor }}
                  >
                    <BrandLogo
                      size={30}
                      src={splashDraft.logoUrl}
                      alt={splashDraft.brandName || 'Splash Logo'}
                    />
                  </div>
                  <input
                    type="text"
                    aria-label="Splash Logo URL"
                    value={
                      splashDraft.logoUrl.startsWith('data:')
                        ? '(Uploaded custom Splash PNG)'
                        : splashDraft.logoUrl
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === '(Uploaded custom Splash PNG)') return;
                      setSplashDraft((p) => ({ ...p, logoUrl: v }));
                    }}
                    placeholder="/pwa-512x512.png or https://example.com/splash.png"
                    className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                  />
                </div>
                {brandDraft.logoUrl && brandDraft.logoUrl.length <= 240000 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSplashDraft((p) => ({ ...p, logoUrl: brandDraft.logoUrl }));
                      setPreviewTab('splash');
                      setReplayKey((k) => k + 1);
                    }}
                    className="text-[11px] font-medium text-[#25D366] hover:underline"
                  >
                    Use App Logo for Splash
                  </button>
                )}
              </div>
            </div>

            {/* Splash Background & Text Color Pickers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="branding-splash-bg"
                    className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                  >
                    <Palette className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>Splash Background</span>
                  </label>
                  <span className="text-[11px] font-mono uppercase text-[#8696A0]">
                    {splashDraft.backgroundColor}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="branding-splash-bg"
                    type="color"
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(splashDraft.backgroundColor)
                        ? splashDraft.backgroundColor
                        : '#0B141A'
                    }
                    onChange={(e) => {
                      setSplashDraft((p) => ({
                        ...p,
                        backgroundColor: e.target.value.toUpperCase(),
                      }));
                      setPreviewTab('splash');
                    }}
                    className="w-11 h-10 rounded-lg bg-transparent border border-[#2A3942] cursor-pointer p-0.5 shrink-0"
                  />
                  <input
                    type="text"
                    maxLength={9}
                    aria-label="Splash Background Hex"
                    value={splashDraft.backgroundColor}
                    onChange={(e) =>
                      setSplashDraft((p) => ({ ...p, backgroundColor: e.target.value }))
                    }
                    className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SPLASH_BG_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      onClick={() => {
                        setSplashDraft((p) => ({ ...p, backgroundColor: preset.hex }));
                        setPreviewTab('splash');
                      }}
                      className={`w-6 h-6 rounded-md border transition-transform hover:scale-110 ${
                        splashDraft.backgroundColor.toUpperCase() === preset.hex
                          ? 'border-[#25D366] ring-1 ring-[#25D366]'
                          : 'border-[#2A3942]'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="branding-splash-text-color"
                    className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                  >
                    <Palette className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>Splash Text Color</span>
                  </label>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      contrastRatio >= 4.5
                        ? 'text-[#25D366]'
                        : contrastRatio >= 3
                        ? 'text-amber-400'
                        : 'text-rose-400'
                    }`}
                  >
                    Contrast {contrastRatio}:1
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="branding-splash-text-color"
                    type="color"
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(splashDraft.textColor)
                        ? splashDraft.textColor
                        : '#E9EDEF'
                    }
                    onChange={(e) => {
                      setSplashDraft((p) => ({
                        ...p,
                        textColor: e.target.value.toUpperCase(),
                      }));
                      setPreviewTab('splash');
                    }}
                    className="w-11 h-10 rounded-lg bg-transparent border border-[#2A3942] cursor-pointer p-0.5 shrink-0"
                  />
                  <input
                    type="text"
                    maxLength={9}
                    aria-label="Splash Text Hex"
                    value={splashDraft.textColor}
                    onChange={(e) =>
                      setSplashDraft((p) => ({ ...p, textColor: e.target.value }))
                    }
                    className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SPLASH_TEXT_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      onClick={() => {
                        setSplashDraft((p) => ({ ...p, textColor: preset.hex }));
                        setPreviewTab('splash');
                      }}
                      className={`w-6 h-6 rounded-md border transition-transform hover:scale-110 ${
                        splashDraft.textColor.toUpperCase() === preset.hex
                          ? 'border-[#25D366] ring-1 ring-[#25D366]'
                          : 'border-[#2A3942]'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Optional Company & Footer Identity Accordion */}
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowCompanyFields((prev) => !prev)}
                className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-[#E9EDEF] hover:bg-[#111B21]/60 transition-colors"
              >
                <span>Company Identity &amp; Footer Credits (Optional)</span>
                {showCompanyFields ? (
                  <ChevronUp className="w-4 h-4 text-[#8696A0]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#8696A0]" />
                )}
              </button>

              {showCompanyFields && (
                <div className="px-4 pb-4 pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3.5 border-t border-[#222E35]">
                  <label className="text-xs text-[#8696A0]">
                    Company Name
                    <input
                      type="text"
                      value={brandDraft.companyName ?? ''}
                      onChange={(e) =>
                        setBrandDraft((p) => ({ ...p, companyName: e.target.value }))
                      }
                      className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </label>
                  <label className="text-xs text-[#8696A0]">
                    Company Tagline
                    <input
                      type="text"
                      value={brandDraft.companyTagline ?? ''}
                      onChange={(e) =>
                        setBrandDraft((p) => ({ ...p, companyTagline: e.target.value }))
                      }
                      className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </label>
                  <label className="text-xs text-[#8696A0]">
                    Branding Subtitle
                    <input
                      type="text"
                      value={brandDraft.brandingSubtitle ?? ''}
                      onChange={(e) =>
                        setBrandDraft((p) => ({ ...p, brandingSubtitle: e.target.value }))
                      }
                      className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </label>
                  <label className="text-xs text-[#8696A0]">
                    Developer / Owner Name
                    <input
                      type="text"
                      value={brandDraft.developerName ?? ''}
                      onChange={(e) =>
                        setBrandDraft((p) => ({ ...p, developerName: e.target.value }))
                      }
                      className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </label>
                  <label className="text-xs text-[#8696A0]">
                    Footer Text
                    <input
                      type="text"
                      value={brandDraft.footerText ?? ''}
                      onChange={(e) =>
                        setBrandDraft((p) => ({ ...p, footerText: e.target.value }))
                      }
                      className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </label>
                  <label className="text-xs text-[#8696A0]">
                    Company Logo URL
                    <input
                      type="url"
                      value={brandDraft.companyLogoUrl ?? ''}
                      onChange={(e) =>
                        setBrandDraft((p) => ({ ...p, companyLogoUrl: e.target.value }))
                      }
                      placeholder="https://example.com/company-logo.png"
                      className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                    />
                  </label>
                </div>
              )}
            </div>
            </div>
              </>
            )}

            {/* TAB 2: LOGO ANIMATION STUDIO */}
            {studioTab === 'logo_anim' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35]">
                  <div>
                    <p className="text-xs font-semibold text-[#E9EDEF]">Enable App Logo Animation</p>
                    <p className="text-[11px] text-[#8696A0]">
                      Applies GPU-accelerated motion effects to your App Logo across headers and auth screens.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={animDraft.logo.enabled}
                    onClick={() =>
                      setAnimDraft((p) => ({
                        ...p,
                        logo: { ...p.logo, enabled: !p.logo.enabled },
                      }))
                    }
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                      animDraft.logo.enabled
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'bg-[#202C33] text-[#E9EDEF] border border-[#2A3942]'
                    }`}
                  >
                    {animDraft.logo.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#E9EDEF] mb-2">Logo Effect Style</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { id: 'none', label: 'Static (None)' },
                        { id: 'pulse', label: 'Pulse' },
                        { id: 'float', label: 'Gentle Float' },
                        { id: 'breathe', label: 'Breathe' },
                        { id: 'glow', label: 'Emerald Glow' },
                        { id: 'bounce', label: 'Soft Bounce' },
                        { id: 'spin-slow', label: 'Slow Orbit' },
                      ] as Array<{ id: LogoAnimationStyle; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setAnimDraft((p) => ({
                            ...p,
                            logo: { ...p.logo, style: opt.id },
                          }))
                        }
                        className={`p-2.5 rounded-xl border text-xs font-semibold text-left ${
                          animDraft.logo.style === opt.id
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#0B141A] border-[#222E35] text-[#E9EDEF]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#8696A0]">Logo Size Scale</span>
                      <span className="font-mono text-[#25D366] font-bold">
                        {animDraft.logo.sizeScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.7}
                      max={1.5}
                      step={0.05}
                      value={animDraft.logo.sizeScale}
                      onChange={(e) =>
                        setAnimDraft((p) => ({
                          ...p,
                          logo: { ...p.logo, sizeScale: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-[#25D366]"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#8696A0]">Animation Speed</span>
                      <span className="font-mono text-[#25D366] font-bold">
                        {animDraft.logo.speed.toFixed(1)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.1}
                      value={animDraft.logo.speed}
                      onChange={(e) =>
                        setAnimDraft((p) => ({
                          ...p,
                          logo: { ...p.logo, speed: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-[#25D366]"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-1.5">
                    <span className="text-xs text-[#8696A0] block">Logo Alignment</span>
                    <select
                      value={animDraft.logo.position}
                      onChange={(e) =>
                        setAnimDraft((p) => ({
                          ...p,
                          logo: { ...p.logo, position: e.target.value as LogoPositionMode },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    >
                      <option value="left">Left Aligned (Standard)</option>
                      <option value="center">Centered</option>
                      <option value="floating">Floating Emblem</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: DYNAMIC BACKGROUNDS */}
            {studioTab === 'backgrounds' && (() => {
              const activeBg: PageBackgroundConfig =
                bgTargetScope === 'global'
                  ? animDraft.globalBackground
                  : animDraft.pageBackgrounds?.[bgTargetScope] || { ...DEFAULT_PAGE_BACKGROUND };

              const patchActiveBg = (patch: Partial<PageBackgroundConfig>) => {
                setAnimDraft((prev) => {
                  if (bgTargetScope === 'global') {
                    return { ...prev, globalBackground: { ...prev.globalBackground, ...patch } };
                  }
                  const cur = prev.pageBackgrounds?.[bgTargetScope] || { ...DEFAULT_PAGE_BACKGROUND };
                  return {
                    ...prev,
                    pageBackgrounds: {
                      ...prev.pageBackgrounds,
                      [bgTargetScope]: { ...cur, ...patch },
                    },
                  };
                });
              };

              return (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#E9EDEF]">Target Page Scope</p>
                      <p className="text-[11px] text-[#8696A0]">
                        Configure a global dynamic backdrop or customize individual pages.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'global', label: 'Global' },
                          { id: 'auth', label: 'Login/SignUp' },
                          { id: 'chats', label: 'Chats' },
                          { id: 'updates', label: 'Updates' },
                          { id: 'discover', label: 'Discover' },
                          { id: 'communities', label: 'Communities' },
                          { id: 'settings', label: 'Settings' },
                          { id: 'profile', label: 'Profile' },
                        ] as const
                      ).map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setBgTargetScope(sc.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                            bgTargetScope === sc.id
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'bg-[#0B141A] border border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(
                      [
                        { id: 'none', label: 'Default Clean' },
                        { id: 'gradient-wave', label: 'Gradient Wave' },
                        { id: 'particles', label: 'Moving Particles' },
                        { id: 'floating-orbs', label: 'Floating Orbs' },
                        { id: 'stars', label: 'Twinkle Stars' },
                      ] as Array<{ id: BackgroundEffectStyle; label: string }>
                    ).map((eff) => (
                      <button
                        key={eff.id}
                        type="button"
                        onClick={() => patchActiveBg({ effect: eff.id })}
                        className={`p-2.5 rounded-xl border text-xs font-semibold ${
                          activeBg.effect === eff.id
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#0B141A] border-[#222E35] text-[#E9EDEF]'
                        }`}
                      >
                        {eff.label}
                      </button>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#E9EDEF]">
                        Custom Background Image ({bgTargetScope})
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          ref={bgAssetRef}
                          type="file"
                          accept="image/*"
                          onChange={handleUploadDynamicBg}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingBgAsset}
                          onClick={() => bgAssetRef.current?.click()}
                          className="px-3 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
                        >
                          {uploadingBgAsset ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>{uploadingBgAsset ? 'Uploading...' : 'Upload Image'}</span>
                        </button>
                        {activeBg.imageUrl && (
                          <button
                            type="button"
                            onClick={() => patchActiveBg({ imageUrl: '' })}
                            className="p-1.5 rounded-lg bg-[#202C33] text-rose-400"
                            title="Clear background image"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="url"
                      value={activeBg.imageUrl || ''}
                      onChange={(e) => patchActiveBg({ imageUrl: e.target.value })}
                      placeholder="Or paste background image URL (https://...)"
                      className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                    />
                    <input
                      type="text"
                      value={activeBg.gradientCss || ''}
                      onChange={(e) => patchActiveBg({ gradientCss: e.target.value })}
                      placeholder="Optional CSS gradient (e.g. linear-gradient(135deg, rgba(37,211,102,0.2), transparent))"
                      className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-1.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#8696A0]">Blur</span>
                        <span className="font-mono text-[#25D366]">{activeBg.blurPx}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={24}
                        step={1}
                        value={activeBg.blurPx}
                        onChange={(e) => patchActiveBg({ blurPx: Number(e.target.value) })}
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                    <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-1.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#8696A0]">Opacity</span>
                        <span className="font-mono text-[#25D366]">
                          {Math.round(activeBg.opacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={activeBg.opacity}
                        onChange={(e) => patchActiveBg({ opacity: Number(e.target.value) })}
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                    <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-1.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#8696A0]">Speed</span>
                        <span className="font-mono text-[#25D366]">{activeBg.speed.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={2.5}
                        step={0.25}
                        value={activeBg.speed}
                        onChange={(e) => patchActiveBg({ speed: Number(e.target.value) })}
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                    <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-1.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#8696A0]">Intensity</span>
                        <span className="font-mono text-[#25D366]">{activeBg.intensity}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={10}
                        value={activeBg.intensity}
                        onChange={(e) => patchActiveBg({ intensity: Number(e.target.value) })}
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* TAB 4: ANIMATION CONTROL CENTER */}
            {studioTab === 'animations' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#E9EDEF]">Master Animations</p>
                      <p className="text-[10px] text-[#8696A0]">Global enable/disable</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAnimDraft((p) => ({ ...p, enabled: !p.enabled }))}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        animDraft.enabled
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#E9EDEF]'
                      }`}
                    >
                      {animDraft.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#E9EDEF]">Lightweight Android</p>
                      <p className="text-[10px] text-[#8696A0]">Reduces blur &amp; particles</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAnimDraft((p) => ({ ...p, lightweightMode: !p.lightweightMode }))
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        animDraft.lightweightMode
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#E9EDEF]'
                      }`}
                    >
                      {animDraft.lightweightMode ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#E9EDEF]">Respect Reduced Motion</p>
                      <p className="text-[10px] text-[#8696A0]">Honor OS accessibility</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAnimDraft((p) => ({
                          ...p,
                          respectReducedMotion: !p.respectReducedMotion,
                        }))
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        animDraft.respectReducedMotion
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#202C33] text-[#E9EDEF]'
                      }`}
                    >
                      {animDraft.respectReducedMotion ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                {/* Button & Page Transitions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#E9EDEF]">
                        Button Hover &amp; Tap Motion
                      </span>
                      <input
                        type="checkbox"
                        checked={animDraft.buttons.enabled}
                        onChange={(e) =>
                          setAnimDraft((p) => ({
                            ...p,
                            buttons: { ...p.buttons, enabled: e.target.checked },
                          }))
                        }
                        className="accent-[#25D366]"
                      />
                    </div>
                    <select
                      value={animDraft.buttons.style}
                      onChange={(e) =>
                        setAnimDraft((p) => ({
                          ...p,
                          buttons: { ...p.buttons, style: e.target.value as ButtonAnimationStyle },
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    >
                      <option value="smooth-lift">Smooth Lift + Tap Press</option>
                      <option value="glow">Emerald Hover Glow</option>
                      <option value="spring">Elastic Spring Click</option>
                      <option value="float">Soft Hover Float</option>
                      <option value="ripple">Subtle Flash Press</option>
                      <option value="none">No Extra Motion</option>
                    </select>
                    <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                      <span>Duration: {animDraft.buttons.durationMs}ms</span>
                      <input
                        type="range"
                        min={100}
                        max={600}
                        step={20}
                        value={animDraft.buttons.durationMs}
                        onChange={(e) =>
                          setAnimDraft((p) => ({
                            ...p,
                            buttons: { ...p.buttons, durationMs: Number(e.target.value) },
                          }))
                        }
                        className="w-36 accent-[#25D366]"
                      />
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#E9EDEF]">
                        Page &amp; Tab Transitions
                      </span>
                      <input
                        type="checkbox"
                        checked={animDraft.pageTransition.enabled}
                        onChange={(e) =>
                          setAnimDraft((p) => ({
                            ...p,
                            pageTransition: { ...p.pageTransition, enabled: e.target.checked },
                          }))
                        }
                        className="accent-[#25D366]"
                      />
                    </div>
                    <select
                      value={animDraft.pageTransition.style}
                      onChange={(e) =>
                        setAnimDraft((p) => ({
                          ...p,
                          pageTransition: {
                            ...p.pageTransition,
                            style: e.target.value as PageTransitionStyle,
                          },
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    >
                      <option value="smooth-up">Smooth Rise Up</option>
                      <option value="fade">Crossfade</option>
                      <option value="slide">Slide In</option>
                      <option value="zoom">Subtle Zoom Reveal</option>
                      <option value="none">Instant (No Transition)</option>
                    </select>
                    <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                      <span>Duration: {animDraft.pageTransition.durationMs}ms</span>
                      <input
                        type="range"
                        min={120}
                        max={600}
                        step={20}
                        value={animDraft.pageTransition.durationMs}
                        onChange={(e) =>
                          setAnimDraft((p) => ({
                            ...p,
                            pageTransition: {
                              ...p.pageTransition,
                              durationMs: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-36 accent-[#25D366]"
                      />
                    </div>
                  </div>
                </div>

                {/* App Name Global Text Animation */}
                <div className="p-4 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#E9EDEF]">
                        App Name Text Animation (All App Headings)
                      </p>
                      <p className="text-[11px] text-[#8696A0]">
                        Applies Slider, Push, Fade, Bounce, Wave, Typewriter, or Shimmer to your App Name everywhere.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={animDraft.appNameAnim?.enabled !== false}
                      onChange={(e) =>
                        setAnimDraft((p) => ({
                          ...p,
                          appNameAnim: {
                            style: p.appNameAnim?.style || 'slide',
                            speed: p.appNameAnim?.speed ?? 1,
                            direction: p.appNameAnim?.direction || 'left',
                            enabled: e.target.checked,
                          },
                        }))
                      }
                      className="accent-[#25D366]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#8696A0] mb-1">Animation Effect</label>
                      <select
                        value={animDraft.appNameAnim?.style || 'none'}
                        onChange={(e) =>
                          setAnimDraft((p) => ({
                            ...p,
                            appNameAnim: {
                              enabled: e.target.value !== 'none',
                              speed: p.appNameAnim?.speed ?? 1,
                              direction: p.appNameAnim?.direction || 'left',
                              style: e.target.value as AppNameAnimationStyle,
                            },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                      >
                        <option value="none">None (Static)</option>
                        <option value="slide">Slider (Smooth Loop)</option>
                        <option value="push">Push Reveal</option>
                        <option value="fade">Soft Fade Pulse</option>
                        <option value="bounce">Bounce</option>
                        <option value="zoom">Zoom Pulse</option>
                        <option value="glow">Emerald Neon Glow</option>
                        <option value="pulse">Rhythmic Pulse</option>
                        <option value="wave">Wave Float</option>
                        <option value="flip">3D Flip</option>
                        <option value="typewriter">Typewriter Reveal</option>
                        <option value="shimmer">Gradient Shimmer</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[#8696A0] mb-1">Direction</label>
                      <select
                        value={animDraft.appNameAnim?.direction || 'left'}
                        onChange={(e) =>
                          setAnimDraft((p) => ({
                            ...p,
                            appNameAnim: {
                              enabled: p.appNameAnim?.enabled ?? true,
                              style: p.appNameAnim?.style || 'slide',
                              speed: p.appNameAnim?.speed ?? 1,
                              direction: e.target.value as 'left' | 'right' | 'up' | 'down',
                            },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                      >
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                        <option value="up">Up</option>
                        <option value="down">Down</option>
                      </select>
                    </div>

                    <div className="flex flex-col justify-center">
                      <div className="flex items-center justify-between text-[11px] text-[#8696A0] mb-1">
                        <span>Speed</span>
                        <span className="font-mono text-[#25D366]">
                          {(animDraft.appNameAnim?.speed ?? 1).toFixed(2)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={3}
                        step={0.25}
                        value={animDraft.appNameAnim?.speed ?? 1}
                        onChange={(e) =>
                          setAnimDraft((p) => ({
                            ...p,
                            appNameAnim: {
                              enabled: p.appNameAnim?.enabled ?? true,
                              style: p.appNameAnim?.style || 'slide',
                              direction: p.appNameAnim?.direction || 'left',
                              speed: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full accent-[#25D366]"
                      />
                    </div>
                  </div>
                </div>

                {/* Custom Component Animation Rules */}
                <div className="p-4 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[#E9EDEF]">
                        Custom Component Animation Rules ({animDraft.rules.length})
                      </p>
                      <p className="text-[11px] text-[#8696A0]">
                        Add targeted motion rules for cards, headers, notifications, or badges.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const newRule: AnimationRuleItem = {
                          id: `rule_${Date.now()}`,
                          name: `Rule ${animDraft.rules.length + 1}`,
                          enabled: true,
                          targetScope: 'global',
                          targetComponent: 'cards',
                          style: 'fade',
                          durationMs: 280,
                          speed: 1,
                          direction: 'up',
                          intensity: 60,
                        };
                        setAnimDraft((p) => ({ ...p, rules: [...p.rules, newRule] }));
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Animation</span>
                    </button>
                  </div>

                  {animDraft.rules.length === 0 ? (
                    <p className="text-xs text-[#8696A0]">
                      No custom override rules added yet. Click &quot;Add Animation&quot; to customize specific components.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {animDraft.rules.map((rule) => (
                        <div
                          key={rule.id}
                          className="p-3 rounded-xl bg-[#111B21] border border-[#222E35] grid grid-cols-2 sm:grid-cols-5 gap-2 items-center"
                        >
                          <input
                            type="text"
                            value={rule.name}
                            onChange={(e) =>
                              setAnimDraft((p) => ({
                                ...p,
                                rules: p.rules.map((r) =>
                                  r.id === rule.id ? { ...r, name: e.target.value } : r
                                ),
                              }))
                            }
                            className="h-8 px-2.5 rounded-lg bg-[#202C33] text-xs text-[#E9EDEF]"
                          />
                          <select
                            value={rule.targetComponent}
                            onChange={(e) =>
                              setAnimDraft((p) => ({
                                ...p,
                                rules: p.rules.map((r) =>
                                  r.id === rule.id
                                    ? {
                                        ...r,
                                        targetComponent: e.target.value as AnimationRuleItem['targetComponent'],
                                      }
                                    : r
                                ),
                              }))
                            }
                            className="h-8 px-2 rounded-lg bg-[#202C33] text-xs text-[#E9EDEF]"
                          >
                            <option value="logo">Logo</option>
                            <option value="cards">Cards</option>
                            <option value="buttons">Buttons</option>
                            <option value="headers">Headers</option>
                            <option value="notifications">Notifications</option>
                          </select>
                          <select
                            value={rule.direction}
                            onChange={(e) =>
                              setAnimDraft((p) => ({
                                ...p,
                                rules: p.rules.map((r) =>
                                  r.id === rule.id
                                    ? {
                                        ...r,
                                        direction: e.target.value as AnimationRuleItem['direction'],
                                      }
                                    : r
                                ),
                              }))
                            }
                            className="h-8 px-2 rounded-lg bg-[#202C33] text-xs text-[#E9EDEF]"
                          >
                            <option value="up">Up</option>
                            <option value="down">Down</option>
                            <option value="left">Left</option>
                            <option value="right">Right</option>
                            <option value="center">Center</option>
                          </select>
                          <input
                            type="number"
                            min={100}
                            max={2000}
                            step={20}
                            value={rule.durationMs}
                            onChange={(e) =>
                              setAnimDraft((p) => ({
                                ...p,
                                rules: p.rules.map((r) =>
                                  r.id === rule.id
                                    ? { ...r, durationMs: Number(e.target.value) || 260 }
                                    : r
                                ),
                              }))
                            }
                            className="h-8 px-2 rounded-lg bg-[#202C33] text-xs text-[#E9EDEF]"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={(e) =>
                                setAnimDraft((p) => ({
                                  ...p,
                                  rules: p.rules.map((r) =>
                                    r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                                  ),
                                }))
                              }
                              className="accent-[#25D366]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setAnimDraft((p) => ({
                                  ...p,
                                  rules: p.rules.filter((r) => r.id !== rule.id),
                                }))
                              }
                              className="p-1 text-rose-400 hover:bg-rose-500/10 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 5: SNAPSHOT HISTORY & 1-CLICK ROLLBACK */}
            {studioTab === 'history' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-[#E9EDEF]">
                      Branding &amp; Animation Snapshot History
                    </p>
                    <p className="text-[11px] text-[#8696A0]">
                      Every publish creates a point-in-time snapshot you can restore in one click.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadSnapshotHistory()}
                    className="px-3 py-1.5 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
                  >
                    Refresh
                  </button>
                </div>

                {loadingSnapshots ? (
                  <div className="py-8 flex items-center justify-center text-xs text-[#8696A0] gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                    <span>Loading saved branding snapshots...</span>
                  </div>
                ) : snapshots.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#0B141A] border border-[#222E35] text-center text-xs text-[#8696A0]">
                    No snapshots saved yet. Click &quot;Save All Branding Settings&quot; to record your first rollback point.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                            {snap.label}
                          </p>
                          <p className="text-[10px] text-[#8696A0]">
                            {new Date(snap.createdAtMs).toLocaleString()}
                            {snap.createdByEmail ? ` · by ${snap.createdByEmail}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={rollingBackId === snap.id}
                          onClick={() => void handleRollbackSnapshot(snap)}
                          className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#25D366] hover:text-[#0B141A] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 shrink-0"
                        >
                          {rollingBackId === snap.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          <span>Rollback</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {saveError && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
                {saveError}
              </p>
            )}

            {/* Save / Reset Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#222E35]">
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmResetOpen(true)}
                  className="px-3.5 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#8696A0]" />
                  <span>Reset Defaults</span>
                </button>

                {saveToast && (
                  <span className="text-xs font-medium text-[#25D366] flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    {saveToast}
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={saving || uploadingAppLogo || uploadingAndroidIcon || uploadingSplashLogo}
                onClick={() => void handleSaveAll()}
                className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{saving ? 'Saving & Syncing...' : 'Save All Branding Settings'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Live Android Home Screen & Splash Screen Preview */}
        <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-4 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#25D366]" />
              <h3 className="text-sm font-display font-bold text-[#E9EDEF]">Live Device Preview</h3>
            </div>
            <div className="flex items-center gap-1 bg-[#0B141A] border border-[#222E35] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setPreviewTab('android')}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  previewTab === 'android'
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                Icon
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewTab('splash');
                  setReplayKey((k) => k + 1);
                }}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  previewTab === 'splash'
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                Splash
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewTab('animations');
                  setReplayKey((k) => k + 1);
                }}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  previewTab === 'animations'
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                Live FX
              </button>
            </div>
          </div>

          {previewTab === 'animations' ? (
            <div className="space-y-3">
              <div className="mx-auto w-full max-w-[270px] aspect-[9/16] rounded-[28px] border-[5px] border-[#2A3942] overflow-hidden shadow-2xl relative bg-[#0B141A] p-4 flex flex-col justify-between">
                {animDraft.globalBackground.imageUrl && (
                  <img
                    src={animDraft.globalBackground.imageUrl}
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover"
                    style={{
                      opacity: animDraft.globalBackground.opacity,
                      filter:
                        animDraft.globalBackground.blurPx > 0
                          ? `blur(${animDraft.globalBackground.blurPx}px)`
                          : undefined,
                    }}
                  />
                )}
                {animDraft.globalBackground.effect === 'gradient-wave' && (
                  <div
                    className="cwf-bg-gradient-wave absolute inset-0"
                    style={{
                      opacity: animDraft.globalBackground.opacity,
                      background:
                        animDraft.globalBackground.gradientCss ||
                        'radial-gradient(circle at 25% 30%, rgba(37,211,102,0.32), transparent 55%)',
                    }}
                  />
                )}
                <div className="relative z-10 flex items-center justify-between border-b border-white/10 pb-2">
                  <div className="flex items-center gap-2">
                    <BrandLogo
                      size={28}
                      src={brandDraft.logoUrl}
                      alt={brandDraft.appName}
                      animationStyle={animDraft.logo.enabled ? animDraft.logo.style : 'none'}
                      speed={animDraft.logo.speed}
                      sizeScale={animDraft.logo.sizeScale}
                    />
                    <AnimatedAppName
                      name={brandDraft.appName || 'NEXUS CHAT PRO'}
                      styleOverride={
                        animDraft.enabled && animDraft.appNameAnim?.enabled !== false
                          ? animDraft.appNameAnim?.style || 'none'
                          : 'none'
                      }
                      speedOverride={animDraft.appNameAnim?.speed ?? 1}
                      directionOverride={animDraft.appNameAnim?.direction || 'left'}
                      className="text-xs font-bold text-[#E9EDEF] truncate"
                    />
                  </div>
                  <span className="text-[10px] text-[#25D366] font-mono">
                    {animDraft.pageTransition.style}
                  </span>
                </div>

                <div key={`anim-prev-${replayKey}`} className="relative z-10 space-y-2.5 my-auto animate-tab-enter">
                  <div className="p-3 rounded-2xl bg-[#111B21]/90 border border-[#222E35] text-xs text-[#E9EDEF]">
                    <p className="font-semibold">Live Animation Sandbox</p>
                    <p className="text-[10px] text-[#8696A0] mt-0.5">
                      Logo: {animDraft.logo.style} · BG: {animDraft.globalBackground.effect}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplayKey((k) => k + 1)}
                    className="w-full py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
                  >
                    Test Button ({animDraft.buttons.style})
                  </button>
                </div>

                <div className="relative z-10 text-[10px] text-center text-[#8696A0]">
                  {animDraft.lightweightMode ? 'Lightweight Android Mode' : 'Full GPU Motion'}
                </div>
              </div>
            </div>
          ) : previewTab === 'android' ? (
            <div className="space-y-4">
              {/* Mock Android Home Launcher Preview */}
              <div className="mx-auto w-full max-w-[270px] aspect-[9/16] rounded-[28px] border-[5px] border-[#2A3942] overflow-hidden shadow-2xl relative bg-gradient-to-b from-[#0F2027] via-[#0B141A] to-[#081014] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#8696A0]">
                  <span>9:41</span>
                  <span>5G · PWA</span>
                </div>

                {/* Android App Icon Grid Showcase */}
                <div className="my-auto space-y-5">
                  <div className="text-center space-y-2">
                    <p className="text-[10px] uppercase tracking-widest text-[#8696A0]">
                      Android Adaptive Icon
                    </p>
                    <div className="w-16 h-16 mx-auto rounded-full bg-[#111B21] border border-white/15 shadow-lg overflow-hidden flex items-center justify-center p-1">
                      <BrandLogo
                        size={52}
                        src={effectiveAndroidIcon}
                        alt={brandDraft.appName || 'App'}
                      />
                    </div>
                    <p className="text-xs font-medium text-[#E9EDEF] truncate px-3">
                      {brandDraft.appName || 'NEXUS CHAT PRO'}
                    </p>
                  </div>

                  {/* Mask Shape Variants */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <div className="w-10 h-10 rounded-full bg-[#111B21] border border-white/10 overflow-hidden flex items-center justify-center">
                        <BrandLogo size={32} src={effectiveAndroidIcon} alt="Circle mask" />
                      </div>
                      <span className="text-[9px] text-[#8696A0]">Circle</span>
                    </div>
                    <div className="flex flex-col items-center gap-1">
                      <div className="w-10 h-10 rounded-[12px] bg-[#111B21] border border-white/10 overflow-hidden flex items-center justify-center">
                        <BrandLogo size={32} src={effectiveAndroidIcon} alt="Squircle mask" />
                      </div>
                      <span className="text-[9px] text-[#8696A0]">Squircle</span>
                    </div>
                    <div className="flex flex-col items-center gap-1">
                      <div className="w-10 h-10 rounded-lg bg-[#111B21] border border-white/10 overflow-hidden flex items-center justify-center">
                        <BrandLogo size={32} src={effectiveAndroidIcon} alt="Square mask" />
                      </div>
                      <span className="text-[9px] text-[#8696A0]">Square</span>
                    </div>
                  </div>
                </div>

                {/* Browser Install Bar Mock */}
                <div className="rounded-xl bg-[#111B21]/95 border border-[#222E35] p-2.5 flex items-center gap-2.5">
                  <BrandLogo
                    size={26}
                    src={brandDraft.logoUrl}
                    alt={brandDraft.appName || 'App'}
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-[#E9EDEF] truncate">
                      {brandDraft.appName || 'NEXUS CHAT PRO'}
                    </p>
                    <p className="text-[9px] text-[#8696A0] truncate">Install Web App</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[#25D366] text-[9px] font-bold text-[#0B141A]">
                    Install
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                {!splashDraft.enabled ? (
                  <span className="text-[11px] text-amber-300">Splash currently disabled</span>
                ) : (
                  <span className="text-[11px] text-[#8696A0]">
                    Bottom: {splashDraft.brandName || 'NEXUS'}
                  </span>
                )}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReplayKey((k) => k + 1)}
                    className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF] flex items-center gap-1"
                  >
                    <Play className="w-3 h-3 text-[#25D366]" />
                    <span>Replay</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReplayKey((k) => k + 1);
                      setFullscreenSplash(true);
                    }}
                    aria-label="Open fullscreen splash preview"
                    className="p-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="mx-auto w-full max-w-[270px] aspect-[9/16] rounded-[28px] border-[5px] border-[#2A3942] overflow-hidden shadow-2xl relative bg-[#0B141A]">
                <SplashScreen config={splashDraft} isPreview replayKey={replayKey} />
              </div>
            </div>
          )}
        </div>
      </div>

      {fullscreenSplash && (
        <div className="fixed inset-0 z-[120]">
          <SplashScreen config={splashDraft} replayKey={replayKey} />
          <div className="fixed top-4 right-4 z-[130] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReplayKey((k) => k + 1)}
              className="px-3.5 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 hover:bg-black/80"
            >
              <Play className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Replay</span>
            </button>
            <button
              type="button"
              onClick={() => setFullscreenSplash(false)}
              className="px-3.5 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 hover:bg-black/80"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close Preview</span>
            </button>
          </div>
        </div>
      )}

      <AdminConfirmDialog
        open={confirmResetOpen}
        title="Reset Branding & Animation Defaults"
        description="Reset app name, custom logos, splash screen configuration, and global animations back to factory defaults? This updates Firestore immediately."
        confirmLabel="Reset to Defaults"
        tone="warning"
        busy={saving}
        onCancel={() => !saving && setConfirmResetOpen(false)}
        onConfirm={async () => {
          await handleResetAllDefaults();
          setConfirmResetOpen(false);
        }}
      />
    </div>
  );
};
