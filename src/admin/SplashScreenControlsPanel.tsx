import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
  Loader2,
  Maximize2,
  Palette,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_SPLASH_SCREEN_CONFIG,
  SplashAnimationType,
  SplashScreenConfig,
  SystemConfig,
} from '../types';
import {
  getContrastRatio,
  processSplashLogoFile,
  sanitizeSplashConfig,
  SPLASH_ANIMATION_OPTIONS,
} from '../services/splashService';
import { SplashScreen } from '../components/SplashScreen';

interface SplashScreenControlsPanelProps {
  systemConfig: SystemConfig;
  onSaveSystemConfig: (nextConfig: SystemConfig) => Promise<void>;
  onAuditLog: (action: string, target: string, details: string) => Promise<void>;
}

const BG_COLOR_PRESETS = [
  { label: 'Obsidian', hex: '#0B141A' },
  { label: 'Deep Slate', hex: '#0F172A' },
  { label: 'Forest Dark', hex: '#06281E' },
  { label: 'Midnight', hex: '#111827' },
  { label: 'Crisp White', hex: '#FFFFFF' },
  { label: 'Soft Cloud', hex: '#F1F5F9' },
];

const TEXT_COLOR_PRESETS = [
  { label: 'Soft White', hex: '#E9EDEF' },
  { label: 'Emerald', hex: '#25D366' },
  { label: 'Gold', hex: '#FBBF24' },
  { label: 'Sky Cyan', hex: '#38BDF8' },
  { label: 'Ink Dark', hex: '#0F172A' },
];

export const SplashScreenControlsPanel: React.FC<SplashScreenControlsPanelProps> = ({
  systemConfig,
  onSaveSystemConfig,
  onAuditLog,
}) => {
  const initial = sanitizeSplashConfig(systemConfig.splashConfig);
  const [draft, setDraft] = useState<SplashScreenConfig>(initial);
  const [replayKey, setReplayKey] = useState(1);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveToast, setSaveToast] = useState('');
  const [saveError, setSaveError] = useState('');
  const [fullscreenPreview, setFullscreenPreview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(sanitizeSplashConfig(systemConfig.splashConfig));
  }, [systemConfig.splashConfig]);

  const savedNormalized = sanitizeSplashConfig(systemConfig.splashConfig);
  const hasUnsavedChanges =
    draft.enabled !== savedNormalized.enabled ||
    draft.brandName.trim() !== savedNormalized.brandName.trim() ||
    draft.textColor.toLowerCase() !== savedNormalized.textColor.toLowerCase() ||
    draft.backgroundColor.toLowerCase() !== savedNormalized.backgroundColor.toLowerCase() ||
    draft.logoUrl.trim() !== savedNormalized.logoUrl.trim() ||
    draft.animation !== savedNormalized.animation ||
    Math.abs(draft.animationSpeed - savedNormalized.animationSpeed) > 0.01 ||
    draft.durationMs !== savedNormalized.durationMs ||
    (draft.loadingStyle || 'bar') !== (savedNormalized.loadingStyle || 'bar') ||
    (draft.loadingText || '').trim() !== (savedNormalized.loadingText || '').trim() ||
    (draft.tapToSkip !== false) !== (savedNormalized.tapToSkip !== false) ||
    (draft.showProgressIndicator !== false) !== (savedNormalized.showProgressIndicator !== false) ||
    (draft.bgEffect || 'glow') !== (savedNormalized.bgEffect || 'glow') ||
    (draft.customBgImageUrl || '').trim() !== (savedNormalized.customBgImageUrl || '').trim();

  const contrastRatio = getContrastRatio(draft.textColor, draft.backgroundColor);

  const handleSelectLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError('');
    setUploadingLogo(true);
    try {
      const dataUrl = await processSplashLogoFile(file);
      setDraft((prev) => ({ ...prev, logoUrl: dataUrl }));
      setReplayKey((k) => k + 1);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async () => {
    setSaveError('');
    setSaving(true);
    try {
      const cleanSplash = sanitizeSplashConfig(draft);
      const nextConfig: SystemConfig = {
        ...systemConfig,
        splashConfig: {
          ...cleanSplash,
          updatedAtMs: Date.now(),
        },
      };
      await onSaveSystemConfig(nextConfig);
      await onAuditLog(
        'save_splash_controls',
        'app_config/system',
        `enabled=${cleanSplash.enabled}, brand="${cleanSplash.brandName}", anim=${cleanSplash.animation}, loader=${cleanSplash.loadingStyle || 'bar'}, tapToSkip=${cleanSplash.tapToSkip !== false}, speed=${cleanSplash.animationSpeed}x, duration=${cleanSplash.durationMs}ms`
      );
      setDraft(cleanSplash);
      setSaveToast('Splash settings saved & synced to Firestore.');
      window.setTimeout(() => setSaveToast(''), 3000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save splash configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setLogoError('');
    setSaveError('');
    setDraft({ ...DEFAULT_SPLASH_SCREEN_CONFIG });
    setReplayKey((k) => k + 1);
    setSaveToast('Defaults loaded into draft — click Save Splash Settings to publish.');
    window.setTimeout(() => setSaveToast(''), 3500);
  };

  return (
    <div className="max-w-6xl space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Configuration Controls */}
        <div className="lg:col-span-7 xl:col-span-8 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-6">
          {/* Header + Master Enable/Disable Switch */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#222E35]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                  App Splash Screen Controls
                </h2>
                <p className="text-xs text-[#8696A0]">
                  Customize startup branding, colors, uploaded logo, animation style, speed, and duration.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-xs font-medium text-[#8696A0]">
                {draft.enabled ? 'Enabled' : 'Disabled'}
              </span>
              <button
                type="button"
                role="switch"
                aria-label="Enable custom splash screen branding"
                aria-checked={draft.enabled}
                onClick={() => {
                  setDraft((p) => ({ ...p, enabled: !p.enabled }));
                  setReplayKey((k) => k + 1);
                }}
                className={`relative w-12 h-6 rounded-full transition-colors ${
                  draft.enabled ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    draft.enabled ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* 1. Brand Name Input */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="splash-brand-name-input"
                className="text-xs font-semibold text-[#E9EDEF]"
              >
                Brand Name Input
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[#8696A0]">
                {draft.brandName.length}/60
              </span>
            </div>
            <input
              id="splash-brand-name-input"
              type="text"
              maxLength={60}
              value={draft.brandName}
              onChange={(e) => setDraft((p) => ({ ...p, brandName: e.target.value }))}
              placeholder="e.g. NEXUS"
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] focus:border-[#25D366] focus:outline-none text-sm text-[#E9EDEF]"
            />
            <p className="text-[11px] text-[#8696A0] mt-1">
              Displayed at the bottom of the startup splash screen as &ldquo;from {draft.brandName.trim() || 'NEXUS'}&rdquo;.
            </p>
          </div>

          {/* 2 & 3. Text & Background Color Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Background Color Picker */}
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="splash-bg-color-input"
                  className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                >
                  <Palette className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Background Color</span>
                </label>
                <span className="text-[11px] font-mono uppercase text-[#8696A0]">
                  {draft.backgroundColor}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="splash-bg-color-input"
                  type="color"
                  aria-label="Splash background color picker"
                  value={/^#[0-9a-fA-F]{6}$/.test(draft.backgroundColor) ? draft.backgroundColor : '#0B141A'}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, backgroundColor: e.target.value.toUpperCase() }))
                  }
                  className="w-11 h-10 rounded-lg bg-transparent border border-[#2A3942] cursor-pointer p-0.5 shrink-0"
                />
                <input
                  type="text"
                  maxLength={9}
                  aria-label="Splash background hex value"
                  value={draft.backgroundColor}
                  onChange={(e) => setDraft((p) => ({ ...p, backgroundColor: e.target.value }))}
                  placeholder="#0B141A"
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {BG_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    title={preset.label}
                    onClick={() => setDraft((p) => ({ ...p, backgroundColor: preset.hex }))}
                    className={`w-6 h-6 rounded-md border transition-transform hover:scale-110 ${
                      draft.backgroundColor.toUpperCase() === preset.hex
                        ? 'border-[#25D366] ring-1 ring-[#25D366]'
                        : 'border-[#2A3942]'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  />
                ))}
              </div>
            </div>

            {/* Text Color Picker */}
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="splash-text-color-input"
                  className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                >
                  <Palette className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Text Color</span>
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
                  id="splash-text-color-input"
                  type="color"
                  aria-label="Splash text color picker"
                  value={/^#[0-9a-fA-F]{6}$/.test(draft.textColor) ? draft.textColor : '#E9EDEF'}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, textColor: e.target.value.toUpperCase() }))
                  }
                  className="w-11 h-10 rounded-lg bg-transparent border border-[#2A3942] cursor-pointer p-0.5 shrink-0"
                />
                <input
                  type="text"
                  maxLength={9}
                  aria-label="Splash text hex value"
                  value={draft.textColor}
                  onChange={(e) => setDraft((p) => ({ ...p, textColor: e.target.value }))}
                  placeholder="#E9EDEF"
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {TEXT_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    title={preset.label}
                    onClick={() => setDraft((p) => ({ ...p, textColor: preset.hex }))}
                    className={`w-6 h-6 rounded-md border transition-transform hover:scale-110 ${
                      draft.textColor.toUpperCase() === preset.hex
                        ? 'border-[#25D366] ring-1 ring-[#25D366]'
                        : 'border-[#2A3942]'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* 4. Logo Upload & Custom URL */}
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#E9EDEF]">Splash Screen Logo</p>
                <p className="text-[11px] text-[#8696A0]">
                  Upload PNG, JPG, WebP, or SVG (auto-optimized with transparency for instant cached startup) or paste a URL.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectLogoFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 disabled:opacity-50"
                >
                  {uploadingLogo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingLogo ? 'Processing...' : 'Upload Logo'}</span>
                </button>
                {draft.logoUrl !== '/pwa-512x512.png' && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, logoUrl: '/pwa-512x512.png' }));
                      setLogoError('');
                      setReplayKey((k) => k + 1);
                    }}
                    className="p-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    title="Use default app logo"
                    aria-label="Reset to default logo"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#8696A0]" />
                  </button>
                )}
              </div>
            </div>

            {logoError && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
                {logoError}
              </p>
            )}

            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-xl border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden p-1.5"
                style={{ backgroundColor: draft.backgroundColor }}
              >
                <img
                  src={draft.logoUrl || '/pwa-512x512.png'}
                  alt="Logo thumbnail"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = '/pwa-512x512.png';
                  }}
                  className="w-full h-full object-contain"
                />
              </div>
              <input
                type="text"
                aria-label="Splash logo URL"
                value={draft.logoUrl.startsWith('data:') ? '(Uploaded custom logo image)' : draft.logoUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '(Uploaded custom logo image)') return;
                  setDraft((p) => ({ ...p, logoUrl: val }));
                }}
                placeholder="/pwa-512x512.png or https://example.com/logo.png"
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
            </div>
          </div>

          {/* 5. Animation Selector (8 Options) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E9EDEF]">Animation Selector</span>
              <span className="text-[11px] text-[#8696A0]">8 GPU-accelerated presets</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SPLASH_ANIMATION_OPTIONS.map((opt) => {
                const selected = draft.animation === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, animation: opt.id as SplashAnimationType }));
                      setReplayKey((k) => k + 1);
                    }}
                    className={`text-left p-2.5 rounded-xl border transition-colors ${
                      selected
                        ? 'bg-[#25D366]/15 border-[#25D366] text-[#E9EDEF]'
                        : 'bg-[#0B141A] border-[#222E35] hover:border-[#2A3942] text-[#8696A0]'
                    }`}
                  >
                    <p
                      className={`text-xs font-semibold truncate ${
                        selected ? 'text-[#25D366]' : 'text-[#E9EDEF]'
                      }`}
                    >
                      {opt.label}
                    </p>
                    <p className="text-[10px] text-[#8696A0] mt-0.5 line-clamp-2">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6 & 7. Animation Speed & Splash Duration Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="splash-speed-slider"
                  className="text-xs font-semibold text-[#E9EDEF]"
                >
                  Animation Speed
                </label>
                <span className="text-xs font-mono font-bold tabular-nums text-[#25D366]">
                  {draft.animationSpeed.toFixed(1)}x
                </span>
              </div>
              <input
                id="splash-speed-slider"
                type="range"
                min={0.5}
                max={2.5}
                step={0.1}
                value={draft.animationSpeed}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, animationSpeed: Number(e.target.value) }));
                  setReplayKey((k) => k + 1);
                }}
                className="w-full accent-[#25D366] cursor-pointer"
              />
              <div className="flex items-center gap-1.5">
                {[
                  { label: 'Slow 0.6x', val: 0.6 },
                  { label: 'Normal 1.0x', val: 1.0 },
                  { label: 'Fast 1.8x', val: 1.8 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, animationSpeed: preset.val }));
                      setReplayKey((k) => k + 1);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-medium border ${
                      Math.abs(draft.animationSpeed - preset.val) < 0.05
                        ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                        : 'bg-[#202C33] border-[#2A3942] text-[#8696A0]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="splash-duration-slider"
                  className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                >
                  <Timer className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>App Entry Loading Time</span>
                </label>
                <span className="text-xs font-mono font-bold tabular-nums text-[#25D366]">
                  {!draft.enabled ? '0.0s (Instant)' : `${(draft.durationMs / 1000).toFixed(1)}s`}
                </span>
              </div>
              <input
                id="splash-duration-slider"
                type="range"
                min={500}
                max={5000}
                step={50}
                value={draft.durationMs}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, enabled: true, durationMs: Number(e.target.value) }));
                  setReplayKey((k) => k + 1);
                }}
                className="w-full accent-[#25D366] cursor-pointer"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraft((p) => ({ ...p, enabled: false }));
                    setReplayKey((k) => k + 1);
                  }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold border ${
                    !draft.enabled
                      ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                      : 'bg-[#202C33] border-[#2A3942] text-[#8696A0]'
                  }`}
                >
                  Instant (0s)
                </button>
                {[500, 750, 1200, 2200, 3500].map((ms) => (
                  <button
                    key={ms}
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, enabled: true, durationMs: ms }));
                      setReplayKey((k) => k + 1);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono border ${
                      draft.enabled && draft.durationMs === ms
                        ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                        : 'bg-[#202C33] border-[#2A3942] text-[#8696A0]'
                    }`}
                  >
                    {(ms / 1000).toFixed(1)}s
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 8. Loading Indicator, Progress % & Background Effect */}
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#E9EDEF]">
                Loading Indicator &amp; Splash Background
              </span>
              <label className="flex items-center gap-2 text-[11px] text-[#E9EDEF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showProgressIndicator !== false}
                  onChange={(e) => {
                    setDraft((p) => ({ ...p, showProgressIndicator: e.target.checked }));
                    setReplayKey((k) => k + 1);
                  }}
                  className="accent-[#25D366]"
                />
                <span>Show Real Loading %</span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'bar', label: 'Progress Bar' },
                  { id: 'spinner', label: 'Spinner' },
                  { id: 'dots', label: 'Bouncing Dots' },
                  { id: 'pulse-ring', label: 'Pulse Ring' },
                  { id: 'orbit', label: 'Dual Orbit' },
                  { id: 'skeleton-shimmer', label: 'Skeleton' },
                  { id: 'none', label: 'Hidden' },
                ] as const
              ).map((item) => {
                const active = (draft.loadingStyle || 'bar') === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, loadingStyle: item.id }));
                      setReplayKey((k) => k + 1);
                    }}
                    className={`px-2.5 py-2 rounded-xl border text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                        : 'bg-[#111B21] border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="text-xs text-[#8696A0]">
                Custom Loading Caption (Optional)
                <input
                  type="text"
                  maxLength={80}
                  value={draft.loadingText || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, loadingText: e.target.value }))}
                  placeholder="e.g. Connecting end-to-end encryption..."
                  className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </label>

              <div className="flex items-end">
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.tapToSkip !== false}
                  onClick={() => setDraft((p) => ({ ...p, tapToSkip: !(p.tapToSkip !== false) }))}
                  className="w-full h-10 px-3 rounded-xl bg-[#111B21] border border-[#222E35] flex items-center justify-between gap-2 text-left"
                >
                  <span className="text-xs font-medium text-[#E9EDEF]">Allow Tap-to-Skip Splash</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      draft.tapToSkip !== false
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'bg-[#202C33] text-[#8696A0]'
                    }`}
                  >
                    {draft.tapToSkip !== false ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="text-xs text-[#8696A0]">
                Background Effect
                <select
                  value={draft.bgEffect || 'glow'}
                  onChange={(e) => {
                    setDraft((p) => ({
                      ...p,
                      bgEffect: e.target.value as SplashScreenConfig['bgEffect'],
                    }));
                    setReplayKey((k) => k + 1);
                  }}
                  className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="glow">Ambient Glow</option>
                  <option value="gradient-wave">Gradient Wave</option>
                  <option value="particles">Floating Particles</option>
                  <option value="none">Solid Background Only</option>
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Custom Splash Background Image URL
                <input
                  type="url"
                  value={draft.customBgImageUrl || ''}
                  onChange={(e) => {
                    setDraft((p) => ({ ...p, customBgImageUrl: e.target.value }));
                    setReplayKey((k) => k + 1);
                  }}
                  placeholder="https://example.com/splash-bg.jpg"
                  className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </label>
            </div>
          </div>

          {/* 10. Save & Reset Footer */}
          {saveError && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
              {saveError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#222E35]">
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                disabled={saving}
                onClick={handleReset}
                className="px-3.5 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#8696A0]" />
                <span>Reset Defaults</span>
              </button>

              {saveToast ? (
                <span className="text-xs font-medium text-[#25D366] flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  {saveToast}
                </span>
              ) : hasUnsavedChanges ? (
                <span className="text-xs text-amber-400 font-medium">Unsaved changes</span>
              ) : (
                <span className="text-xs text-[#8696A0]">Synced with SystemConfig</span>
              )}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] disabled:opacity-50 flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving...' : 'Save Splash Settings'}</span>
            </button>
          </div>
        </div>

        {/* 9. Right: Live Real-Time Preview */}
        <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-4 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#25D366]" />
              <h3 className="text-sm font-display font-bold text-[#E9EDEF]">Live Preview</h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setReplayKey((k) => k + 1)}
                className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF] flex items-center gap-1"
              >
                <Play className="w-3 h-3 text-[#25D366]" />
                <span>Replay</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setReplayKey((k) => k + 1);
                  setFullscreenPreview(true);
                }}
                aria-label="Open fullscreen splash preview"
                className="p-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {!draft.enabled && (
            <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
              Custom Splash Branding is currently disabled. Users will see instant default boot.
            </p>
          )}

          {/* Mobile Viewport Frame */}
          <div className="mx-auto w-full max-w-[270px] aspect-[9/16] rounded-[28px] border-[5px] border-[#2A3942] overflow-hidden shadow-2xl relative bg-[#0B141A]">
            <SplashScreen config={draft} isPreview replayKey={replayKey} />
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#8696A0] pt-1">
            <span>Animation: {SPLASH_ANIMATION_OPTIONS.find((a) => a.id === draft.animation)?.label}</span>
            <span className="font-mono tabular-nums">
              {draft.animationSpeed.toFixed(1)}x · {(draft.durationMs / 1000).toFixed(1)}s
            </span>
          </div>
        </div>
      </div>

      {/* Fullscreen Preview Overlay */}
      {fullscreenPreview && (
        <div className="fixed inset-0 z-[120]">
          <SplashScreen config={draft} replayKey={replayKey} />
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
              onClick={() => setFullscreenPreview(false)}
              className="px-3.5 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 hover:bg-black/80"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close Preview</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
