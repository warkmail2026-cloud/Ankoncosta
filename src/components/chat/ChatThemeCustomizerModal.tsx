import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crown,
  Flag,
  Image as ImageIcon,
  Loader2,
  Lock,
  Palette,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  BUILT_IN_WALLPAPERS,
  NEXUS_THEME_CATEGORIES,
  THEME_ANIMATION_OPTIONS,
  THEME_EMOJI_STYLE_OPTIONS,
  THEME_FONT_OPTIONS,
  proposeSharedChatTheme,
  resolveExtendedChatTheme,
  respondSharedChatTheme,
  restoreDefaultSharedChatTheme,
  submitThemeIssueReport,
  uploadThemeWallpaperAsset,
  type ChatThemesAdminConfig,
  type NexusChatThemeItem,
  type NexusEmojiStyleId,
  type NexusThemeAnimationId,
  type NexusThemeCategory,
  type NexusThemeFontId,
  type SharedChatThemeRecord,
} from '../../services/chatThemesService';
import type { ChatCustomizationPrefs, PerChatUniversePrefs } from '../../types';
import { ChatThemeEffectsLayer } from './ChatThemeEffectsLayer';

type CustomizerTab = 'themes' | 'colors' | 'wallpaper' | 'typography' | 'shared';

export interface ChatThemeCustomizerModalProps {
  open: boolean;
  onClose: () => void;
  chatId: string;
  chatName: string;
  isGroup: boolean;
  currentUid: string;
  currentUserName: string;
  currentPrefs?: PerChatUniversePrefs;
  globalCustomization: ChatCustomizationPrefs;
  sharedTheme?: SharedChatThemeRecord | null;
  catalog: NexusChatThemeItem[];
  config: ChatThemesAdminConfig;
  isUserVip: boolean;
  onOpenSubscription?: () => void;
  onSave: (nextPrefs: PerChatUniversePrefs) => Promise<void> | void;
  onReset: () => Promise<void> | void;
}

const COLOR_SWATCHES = [
  '#005C4B',
  '#006AFF',
  '#4F46E5',
  '#9333EA',
  '#BE123C',
  '#C2410C',
  '#047857',
  '#0891B2',
  '#854D0E',
  '#202C33',
  '#1F2937',
  '#0B141A',
  '#140C2E',
  '#061A15',
  '#1E1118',
];

export const ChatThemeCustomizerModal: React.FC<ChatThemeCustomizerModalProps> = ({
  open,
  onClose,
  chatId,
  chatName,
  isGroup,
  currentUid,
  currentUserName,
  currentPrefs,
  globalCustomization,
  sharedTheme,
  catalog,
  config,
  isUserVip,
  onOpenSubscription,
  onSave,
  onReset,
}) => {
  const [tab, setTab] = useState<CustomizerTab>('themes');
  const [categoryFilter, setCategoryFilter] = useState<'All' | NexusThemeCategory>('All');
  const [draft, setDraft] = useState<PerChatUniversePrefs>({
    ...globalCustomization,
    chatId,
  });
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [sharedBusy, setSharedBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [feedback, setFeedback] = useState<{ msg: string; error?: boolean } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [reporting, setReporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft({
      ...globalCustomization,
      ...(currentPrefs || {}),
      chatId,
      wallpaperBrightness: currentPrefs?.wallpaperBrightness ?? 100,
      wallpaperOpacity: currentPrefs?.wallpaperOpacity ?? 100,
      fontStyle: currentPrefs?.fontStyle || 'default',
      emojiStyle: currentPrefs?.emojiStyle || 'native',
      animationEffect: currentPrefs?.animationEffect || 'none',
    });
    setFeedback(null);
    setReportOpen(false);
    setReportText('');
  }, [open, chatId, currentPrefs, globalCustomization]);

  const visibleThemes = useMemo(() => {
    return catalog.filter((t) => {
      if (!t.published) return false;
      if (t.tier === 'free') {
        if (!config.freeThemesEnabled || config.disabledFreeThemeIds.includes(t.id)) return false;
      } else {
        if (!config.vipThemesEnabled || config.disabledVipThemeIds.includes(t.id)) return false;
      }
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      return true;
    });
  }, [catalog, config, categoryFilter]);

  const visibleWallpapers = useMemo(() => {
    if (!config.wallpapersEnabled || !config.allowBuiltInWallpapers) return [];
    return BUILT_IN_WALLPAPERS.filter((w) => !config.disabledWallpaperIds.includes(w.id));
  }, [config]);

  const previewResolved = useMemo(
    () =>
      resolveExtendedChatTheme({
        prefs: draft,
        sharedTheme,
        catalog,
        config,
        forcePreviewAnimation: true,
      }),
    [draft, sharedTheme, catalog, config]
  );

  if (!open) return null;

  const canUseVip = !config.requireActiveSubscriptionForVip || isUserVip;
  const canCustomColors = !config.permissionsEnabled || config.allowFreeUsersCustomColors || isUserVip;

  const isThemeLocked = (t: NexusChatThemeItem): boolean => t.tier === 'vip' && !canUseVip;

  const handleSelectTheme = (t: NexusChatThemeItem) => {
    if (isThemeLocked(t)) {
      setFeedback({
        msg: `${t.name} is a VIP theme. ${config.xpUnlockNotice}`,
        error: true,
      });
      return;
    }
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      presetThemeId: t.id,
      customBgColor: '',
      customWallpaperUrl: t.wallpaperUrl || '',
      wallpaperBrightness: t.wallpaperBrightness ?? 100,
      wallpaperOpacity: t.wallpaperOpacity ?? 100,
      headerColor: t.headerColor,
      sentBubbleColor: t.sentBubbleColor,
      receivedBubbleColor: t.receivedBubbleColor,
      fontStyle: t.fontStyle || prev.fontStyle || 'default',
      emojiStyle: t.emojiStyle || prev.emojiStyle || 'native',
      animationEffect: t.animationEffect || 'none',
      useSharedTheme: false,
    }));
  };

  const handleUploadWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!config.wallpapersEnabled || !config.allowCustomGalleryUpload) {
      setFeedback({ msg: 'Custom wallpaper uploads are currently disabled by Admin.', error: true });
      return;
    }
    setUploading(true);
    setUploadPct(5);
    setFeedback(null);
    try {
      const res = await uploadThemeWallpaperAsset({
        file,
        uid: currentUid,
        maxSizeMb: config.maxUploadSizeMb,
        onProgress: setUploadPct,
      });
      setDraft((prev) => ({
        ...prev,
        customWallpaperUrl: res.url,
        wallpaperBrightness: 100,
        wallpaperOpacity: 95,
        useSharedTheme: false,
      }));
      setFeedback({
        msg: res.usedFallback
          ? 'Wallpaper optimized and applied locally (Storage fallback used).'
          : 'Wallpaper uploaded and ready to preview. Tap Apply to save.',
      });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Wallpaper upload failed.',
        error: true,
      });
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  };

  const handleApply = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSave({
        ...draft,
        chatId,
        updatedAtMs: Date.now(),
      });
      onClose();
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Failed to save theme.',
        error: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    setResetting(true);
    setFeedback(null);
    try {
      await onReset();
      onClose();
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Failed to reset theme.',
        error: true,
      });
    } finally {
      setResetting(false);
    }
  };

  const handleProposeShared = async () => {
    if (!config.sharedThemesEnabled) return;
    if (isGroup && !config.allowGroupsSharedTheme) {
      setFeedback({ msg: 'Shared themes are disabled for group chats.', error: true });
      return;
    }
    setSharedBusy(true);
    setFeedback(null);
    try {
      const matched = catalog.find((t) => t.id === draft.presetThemeId);
      await proposeSharedChatTheme({
        chatId,
        isGroup,
        proposerUid: currentUid,
        proposerName: currentUserName || 'You',
        requireApproval: config.requirePeerApprovalForShared,
        theme: {
          presetThemeId: draft.presetThemeId,
          themeName: matched?.name || 'Custom Theme',
          customBgColor: draft.customBgColor || undefined,
          customWallpaperUrl: draft.customWallpaperUrl || undefined,
          wallpaperBrightness: draft.wallpaperBrightness,
          wallpaperOpacity: draft.wallpaperOpacity,
          sentBubbleColor: draft.sentBubbleColor || undefined,
          receivedBubbleColor: draft.receivedBubbleColor || undefined,
          headerColor: draft.headerColor || undefined,
          fontStyle: draft.fontStyle,
          fontSize: draft.fontSize,
          emojiStyle: draft.emojiStyle,
          animationEffect: draft.animationEffect,
        },
      });
      setFeedback({
        msg: config.requirePeerApprovalForShared
          ? 'Shared theme proposal sent! Waiting for approval.'
          : 'Shared theme applied for this conversation.',
      });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Could not update shared theme.',
        error: true,
      });
    } finally {
      setSharedBusy(false);
    }
  };

  const handleRespondShared = async (accept: boolean) => {
    if (!sharedTheme) return;
    setSharedBusy(true);
    setFeedback(null);
    try {
      await respondSharedChatTheme({
        chatId,
        isGroup,
        existing: sharedTheme,
        responderUid: currentUid,
        responderName: currentUserName || 'User',
        accept,
      });
      setFeedback({ msg: accept ? 'Shared theme approved!' : 'Shared theme declined.' });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Failed to respond to shared theme.',
        error: true,
      });
    } finally {
      setSharedBusy(false);
    }
  };

  const handleRestoreSharedDefault = async () => {
    setSharedBusy(true);
    setFeedback(null);
    try {
      await restoreDefaultSharedChatTheme({ chatId, isGroup });
      setFeedback({ msg: 'Shared theme restored to default.' });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Could not restore shared theme.',
        error: true,
      });
    } finally {
      setSharedBusy(false);
    }
  };

  const handleSubmitReport = async () => {
    if (reportText.trim().length < 3) {
      setFeedback({ msg: 'Please describe the issue briefly (3+ characters).', error: true });
      return;
    }
    setReporting(true);
    try {
      const active = catalog.find((t) => t.id === draft.presetThemeId);
      await submitThemeIssueReport({
        reporterUid: currentUid,
        reporterName: currentUserName,
        themeId: draft.presetThemeId || 'custom',
        themeName: active?.name || 'Custom Theme',
        reason: reportText,
      });
      setReportText('');
      setReportOpen(false);
      setFeedback({ msg: 'Theme issue report submitted to Admin.' });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Could not submit report.',
        error: true,
      });
    } finally {
      setReporting(false);
    }
  };

  const selectedThemeMeta = catalog.find((t) => t.id === draft.presetThemeId);
  const emojiPreviewClass =
    previewResolved.emojiStyleId === 'large'
      ? 'text-[22px] leading-none align-middle'
      : previewResolved.emojiStyleId === 'compact'
        ? 'text-[13px] align-middle'
        : previewResolved.emojiStyleId === 'bouncy'
          ? 'text-[18px] inline-block animate-bounce align-middle'
          : 'text-[16px] align-middle';

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92dvh] sm:rounded-3xl rounded-t-3xl bg-[#0F171E] border border-[#23333D] shadow-2xl flex flex-col overflow-hidden text-[#E9EDEF] safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1E2C35] shrink-0">
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold flex items-center gap-2 truncate">
              <Palette className="w-4 h-4 text-[#25D366] shrink-0" />
              <span className="truncate">Chat Theme · {chatName}</span>
            </h2>
            <p className="text-[11px] text-[#8696A0] truncate">
              Applies only to this conversation. Changes save when you tap Apply.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {config.reportsEnabled && (
              <button
                type="button"
                onClick={() => setReportOpen((v) => !v)}
                aria-label="Report theme issue"
                className="p-2 rounded-full text-[#8696A0] hover:text-amber-300 hover:bg-white/5"
              >
                <Flag className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close theme customizer"
              className="p-2 rounded-full text-[#8696A0] hover:text-white hover:bg-white/5"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Live Theme Preview Stage */}
        <div className="px-4 pt-3 pb-2 shrink-0 border-b border-[#1E2C35] bg-[#0B1217]">
          <div className="rounded-2xl overflow-hidden border border-white/10 shadow-lg relative">
            {/* Preview Header */}
            <div
              className="flex items-center justify-between px-3 py-2 border-b border-white/10 transition-colors duration-200"
              style={
                Object.keys(previewResolved.headerStyle).length > 0
                  ? previewResolved.headerStyle
                  : { background: '#1F2C34' }
              }
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                  style={{ backgroundColor: previewResolved.accentColor }}
                >
                  {(chatName || 'C').charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p
                    className="text-xs font-semibold truncate"
                    style={{ color: previewResolved.headerTextColor || '#E9EDEF' }}
                  >
                    {chatName}
                  </p>
                  <p className="text-[10px] opacity-75">
                    {selectedThemeMeta?.name || 'Custom Theme'}
                    {previewResolved.animationEffect !== 'none'
                      ? ` · ${previewResolved.animationEffect.replace('_', ' ')}`
                      : ''}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-black/25 text-white/90">
                Live Preview
              </span>
            </div>

            {/* Preview Chat Body */}
            <div
              className="relative h-36 px-3 py-2.5 flex flex-col justify-end gap-2 overflow-hidden transition-colors duration-200"
              style={{
                backgroundColor: '#0B141A',
                ...previewResolved.containerStyle,
                fontFamily: previewResolved.fontFamilyCss,
              }}
            >
              {previewResolved.wallpaperImageStyle && (
                <>
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={previewResolved.wallpaperImageStyle}
                  />
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      backgroundColor: `rgba(8, 12, 16, ${previewResolved.wallpaperOverlayOpacity})`,
                    }}
                  />
                </>
              )}

              <ChatThemeEffectsLayer
                effect={previewResolved.animationEffect}
                accentColor={previewResolved.accentColor}
                maxParticles={Math.min(12, config.maxParticleCount)}
              />

              {/* Incoming Preview Bubble */}
              <div className="relative z-10 flex justify-start">
                <div
                  className={`max-w-[78%] rounded-2xl rounded-tl-xs px-3 py-1.5 shadow-sm ${previewResolved.textSizeClass}`}
                  style={{
                    backgroundColor: previewResolved.receivedBubbleColor || '#202C33',
                    color: previewResolved.receivedTextColor || (previewResolved.isLightTheme ? '#111B21' : '#E9EDEF'),
                  }}
                >
                  Hey! Loving this new theme look <span className={emojiPreviewClass}>✨</span>
                </div>
              </div>

              {/* Outgoing Preview Bubble */}
              <div className="relative z-10 flex justify-end">
                <div
                  className={`max-w-[78%] rounded-2xl rounded-tr-xs px-3 py-1.5 shadow-sm ${previewResolved.textSizeClass}`}
                  style={{
                    backgroundColor: previewResolved.sentBubbleColor || '#005C4B',
                    color: previewResolved.sentTextColor || (previewResolved.isLightTheme ? '#111B21' : '#FFFFFF'),
                  }}
                >
                  Looks crisp on this chat! <span className={emojiPreviewClass}>🔥</span>
                </div>
              </div>
            </div>
          </div>

          {config.maintenanceBanner && (
            <p className="mt-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-200">
              {config.maintenanceBanner}
            </p>
          )}
          {feedback && (
            <p
              className={`mt-2 px-2.5 py-1.5 rounded-xl text-[11px] font-medium ${
                feedback.error
                  ? 'bg-rose-500/15 border border-rose-500/30 text-rose-200'
                  : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-200'
              }`}
            >
              {feedback.msg}
            </p>
          )}
          {reportOpen && (
            <div className="mt-2 flex items-center gap-2">
              <input
                type="text"
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder="Describe contrast, bug, or display issue..."
                className="flex-1 h-8 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-white placeholder-[#8696A0]"
              />
              <button
                type="button"
                disabled={reporting}
                onClick={handleSubmitReport}
                className="h-8 px-3 rounded-xl bg-amber-500 text-black text-xs font-bold disabled:opacity-60"
              >
                {reporting ? 'Sending...' : 'Report'}
              </button>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-3 py-2 border-b border-[#1E2C35] overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: 'themes' as const, label: 'Themes', icon: Sparkles },
            { id: 'colors' as const, label: 'Colors', icon: Palette },
            { id: 'wallpaper' as const, label: 'Wallpaper', icon: ImageIcon },
            { id: 'typography' as const, label: 'Font & FX', icon: Type },
            { id: 'shared' as const, label: 'Shared', icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
                  active
                    ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                    : 'text-[#8696A0] hover:text-white hover:bg-white/5 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 custom-scrollbar space-y-4">
          {tab === 'themes' && (
            <div className="space-y-3">
              {/* 8 Category Chips */}
              <div className="flex flex-wrap items-center gap-1.5 pb-1">
                {(['All', ...NEXUS_THEME_CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                      categoryFilter === cat
                        ? 'bg-white text-[#0B141A] border-white'
                        : 'bg-[#182229] text-[#AEB8BF] border-[#2A3942] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {!canUseVip && config.vipThemesEnabled && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25">
                  <div className="text-[11px] text-amber-200 flex items-center gap-1.5 min-w-0">
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{config.xpUnlockNotice}</span>
                  </div>
                  {onOpenSubscription && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSubscription();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-400 text-[#111B21] text-[10px] font-bold shrink-0"
                    >
                      View VIP
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {visibleThemes.map((t) => {
                  const locked = isThemeLocked(t);
                  const selected = draft.presetThemeId === t.id && !draft.useSharedTheme;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTheme(t)}
                      className={`group text-left rounded-2xl p-2 border transition-all relative overflow-hidden ${
                        selected
                          ? 'border-[#25D366] ring-2 ring-[#25D366]/30 bg-[#16232B]'
                          : 'border-[#22313A] bg-[#141F26] hover:border-[#375160]'
                      }`}
                    >
                      <div
                        className="h-14 rounded-xl mb-2 relative overflow-hidden flex items-end justify-between p-1.5"
                        style={{ background: t.backgroundCss || t.backgroundColor }}
                      >
                        <span
                          className="w-5 h-3 rounded-full shadow-xs"
                          style={{ backgroundColor: t.receivedBubbleColor }}
                        />
                        <span className="text-base leading-none">{t.previewEmoji}</span>
                        <span
                          className="w-6 h-3 rounded-full shadow-xs"
                          style={{ backgroundColor: t.sentBubbleColor }}
                        />
                        {t.tier === 'vip' && (
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-amber-500/90 text-[#111] text-[9px] font-extrabold flex items-center gap-0.5">
                            {locked ? <Lock className="w-2.5 h-2.5" /> : <Crown className="w-2.5 h-2.5" />}
                            VIP
                          </span>
                        )}
                        {selected && (
                          <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-white truncate">{t.name}</p>
                      <p className="text-[10px] text-[#8696A0] truncate">
                        {t.category}
                        {t.animationEffect && t.animationEffect !== 'none' ? ' · Animated' : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
              {visibleThemes.length === 0 && (
                <p className="text-xs text-[#8696A0] text-center py-6">
                  No themes are currently enabled in this category.
                </p>
              )}
            </div>
          )}

          {tab === 'colors' && (
            <div className="space-y-4">
              {!canCustomColors && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-xs text-amber-200">
                  Custom color editing is restricted to VIP members by Admin.
                </div>
              )}

              {config.allowBubbleColorChange && (
                <>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold">Outgoing Message Bubble</label>
                      <input
                        type="color"
                        disabled={!canCustomColors}
                        value={draft.sentBubbleColor || '#005C4B'}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, sentBubbleColor: e.target.value, useSharedTheme: false }))
                        }
                        className="w-8 h-6 rounded border-0 bg-transparent cursor-pointer disabled:opacity-40"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_SWATCHES.map((c) => (
                        <button
                          key={`sent_${c}`}
                          type="button"
                          disabled={!canCustomColors}
                          onClick={() =>
                            setDraft((p) => ({ ...p, sentBubbleColor: c, useSharedTheme: false }))
                          }
                          className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 disabled:opacity-40 ${
                            draft.sentBubbleColor === c ? 'border-white scale-110' : 'border-transparent'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold">Incoming Message Bubble</label>
                      <input
                        type="color"
                        disabled={!canCustomColors}
                        value={draft.receivedBubbleColor || '#202C33'}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, receivedBubbleColor: e.target.value, useSharedTheme: false }))
                        }
                        className="w-8 h-6 rounded border-0 bg-transparent cursor-pointer disabled:opacity-40"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_SWATCHES.map((c) => (
                        <button
                          key={`recv_${c}`}
                          type="button"
                          disabled={!canCustomColors}
                          onClick={() =>
                            setDraft((p) => ({ ...p, receivedBubbleColor: c, useSharedTheme: false }))
                          }
                          className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 disabled:opacity-40 ${
                            draft.receivedBubbleColor === c ? 'border-white scale-110' : 'border-transparent'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}

              {config.allowHeaderColorChange && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold">Chat Header Color</label>
                    <input
                      type="color"
                      disabled={!canCustomColors}
                      value={draft.headerColor || '#1F2C34'}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, headerColor: e.target.value, useSharedTheme: false }))
                      }
                      className="w-8 h-6 rounded border-0 bg-transparent cursor-pointer disabled:opacity-40"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_SWATCHES.map((c) => (
                      <button
                        key={`hdr_${c}`}
                        type="button"
                        disabled={!canCustomColors}
                        onClick={() =>
                          setDraft((p) => ({ ...p, headerColor: c, useSharedTheme: false }))
                        }
                        className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 disabled:opacity-40 ${
                          draft.headerColor === c ? 'border-white scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold">Solid Chat Background</label>
                  <div className="flex items-center gap-2">
                    {draft.customBgColor && (
                      <button
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, customBgColor: '' }))}
                        className="text-[10px] text-[#8696A0] hover:text-white"
                      >
                        Clear
                      </button>
                    )}
                    <input
                      type="color"
                      disabled={!canCustomColors}
                      value={draft.customBgColor || '#0B141A'}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          customBgColor: e.target.value,
                          customWallpaperUrl: '',
                          useSharedTheme: false,
                        }))
                      }
                      className="w-8 h-6 rounded border-0 bg-transparent cursor-pointer disabled:opacity-40"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'wallpaper' && (
            <div className="space-y-4">
              {!config.wallpapersEnabled ? (
                <p className="text-xs text-[#8696A0] py-6 text-center">
                  Chat wallpapers are currently turned off by Admin.
                </p>
              ) : (
                <>
                  {/* Gallery Upload */}
                  {config.allowCustomGalleryUpload && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleUploadWallpaper}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-[#25D366] text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {uploading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            <span className="truncate">Uploading {uploadPct}%...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-4 h-4 shrink-0" />
                            <span className="truncate">Upload from Gallery (max {config.maxUploadSizeMb} MB)</span>
                          </>
                        )}
                      </button>
                      {draft.customWallpaperUrl && (
                        <button
                          type="button"
                          onClick={() => setDraft((p) => ({ ...p, customWallpaperUrl: '' }))}
                          className="h-10 px-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-1 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                  )}

                  {/* Brightness & Opacity Sliders */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-2xl bg-[#141F26] border border-[#22313A]">
                    <label className="space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="font-semibold">Brightness</span>
                        <span className="text-[#8696A0]">{draft.wallpaperBrightness ?? 100}%</span>
                      </div>
                      <input
                        type="range"
                        min={40}
                        max={140}
                        value={draft.wallpaperBrightness ?? 100}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, wallpaperBrightness: Number(e.target.value) }))
                        }
                        className="w-full accent-[#25D366]"
                      />
                    </label>
                    <label className="space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="font-semibold">Opacity</span>
                        <span className="text-[#8696A0]">{draft.wallpaperOpacity ?? 100}%</span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={100}
                        value={draft.wallpaperOpacity ?? 100}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, wallpaperOpacity: Number(e.target.value) }))
                        }
                        className="w-full accent-[#25D366]"
                      />
                    </label>
                  </div>

                  {/* Built-in Gradient & Pattern Wallpapers */}
                  {visibleWallpapers.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold mb-2">Built-in Wallpapers &amp; Gradients</p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {visibleWallpapers.map((wp) => {
                          const locked = wp.tier === 'vip' && !canUseVip;
                          return (
                            <button
                              key={wp.id}
                              type="button"
                              onClick={() => {
                                if (locked) {
                                  setFeedback({
                                    msg: `${wp.name} wallpaper requires VIP.`,
                                    error: true,
                                  });
                                  return;
                                }
                                setDraft((p) => ({
                                  ...p,
                                  customWallpaperUrl: '',
                                  customBgColor: wp.backgroundCss,
                                  useSharedTheme: false,
                                }));
                              }}
                              className="h-16 rounded-xl border border-white/10 hover:border-[#25D366] relative overflow-hidden p-2 flex items-end justify-between text-left"
                              style={{ background: wp.backgroundCss }}
                            >
                              <span className="text-[11px] font-bold text-white drop-shadow">
                                {wp.name}
                              </span>
                              {wp.tier === 'vip' && (
                                <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'typography' && (
            <div className="space-y-4">
              {/* Font Style */}
              {config.customFontsEnabled && (
                <div>
                  <p className="text-xs font-semibold mb-2">Font Style</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {THEME_FONT_OPTIONS.filter((f) => !config.disabledFonts.includes(f.id)).map((f) => {
                      const active = (draft.fontStyle || 'default') === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              fontStyle: f.id as NexusThemeFontId,
                              useSharedTheme: false,
                            }))
                          }
                          className={`p-2.5 rounded-xl border text-left transition-colors ${
                            active
                              ? 'border-[#25D366] bg-[#25D366]/10'
                              : 'border-[#22313A] bg-[#141F26] hover:border-[#375160]'
                          }`}
                        >
                          <p className="text-xs font-bold" style={{ fontFamily: f.cssFamily }}>
                            {f.label}
                          </p>
                          <p className="text-[10px] text-[#8696A0]" style={{ fontFamily: f.cssFamily }}>
                            {f.sample}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Text Size */}
              {config.allowTextSizeChange && (
                <div>
                  <p className="text-xs font-semibold mb-2">Text Size</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Small', 'Medium', 'Large'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, fontSize: sz, useSharedTheme: false }))}
                        className={`py-2 rounded-xl border text-xs font-semibold ${
                          (draft.fontSize || 'Medium') === sz
                            ? 'border-[#25D366] bg-[#25D366]/15 text-[#25D366]'
                            : 'border-[#22313A] bg-[#141F26] text-[#AEB8BF]'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Emoji Style */}
              {config.allowEmojiStyleChange && (
                <div>
                  <p className="text-xs font-semibold mb-2">Emoji Style</p>
                  <div className="grid grid-cols-2 gap-2">
                    {THEME_EMOJI_STYLE_OPTIONS.map((em) => (
                      <button
                        key={em.id}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            emojiStyle: em.id as NexusEmojiStyleId,
                            useSharedTheme: false,
                          }))
                        }
                        className={`p-2.5 rounded-xl border text-left ${
                          (draft.emojiStyle || 'native') === em.id
                            ? 'border-[#25D366] bg-[#25D366]/10'
                            : 'border-[#22313A] bg-[#141F26]'
                        }`}
                      >
                        <p className="text-xs font-bold">{em.label}</p>
                        <p className="text-[10px] text-[#8696A0]">{em.description}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Animation Effects */}
              {config.animatedThemesEnabled && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold">Animated Background Effect</p>
                    <label className="flex items-center gap-1.5 text-[11px] text-[#8696A0]">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.reducedMotion)}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, reducedMotion: e.target.checked }))
                        }
                        className="accent-[#25D366]"
                      />
                      Reduced motion
                    </label>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {THEME_ANIMATION_OPTIONS.filter(
                      (a) => !config.disabledAnimations.includes(a.id)
                    ).map((a) => {
                      const locked = a.tier === 'vip' && !canUseVip;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            if (locked) {
                              setFeedback({
                                msg: `${a.label} animation requires VIP.`,
                                error: true,
                              });
                              return;
                            }
                            setDraft((p) => ({
                              ...p,
                              animationEffect: a.id as NexusThemeAnimationId,
                              useSharedTheme: false,
                            }));
                          }}
                          className={`p-2 rounded-xl border text-left ${
                            (draft.animationEffect || 'none') === a.id
                              ? 'border-[#25D366] bg-[#25D366]/10'
                              : 'border-[#22313A] bg-[#141F26]'
                          }`}
                        >
                          <p className="text-[11px] font-bold flex items-center gap-1">
                            {a.label}
                            {a.tier === 'vip' && <Crown className="w-3 h-3 text-amber-300" />}
                          </p>
                          <p className="text-[9.5px] text-[#8696A0] leading-tight mt-0.5">
                            {a.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'shared' && (
            <div className="space-y-3">
              {!config.sharedThemesEnabled ? (
                <p className="text-xs text-[#8696A0] py-6 text-center">
                  Shared chat themes are currently disabled by Admin.
                </p>
              ) : (
                <>
                  <div className="p-3 rounded-2xl bg-[#141F26] border border-[#22313A] space-y-1.5">
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#25D366]" />
                      Separate from Your Personal Theme
                    </p>
                    <p className="text-[11px] text-[#8696A0]">
                      Propose your current preview theme for everyone in this chat.{' '}
                      {config.requirePeerApprovalForShared
                        ? 'The other participant must approve before it becomes active.'
                        : 'It applies immediately to the shared chat.'}
                    </p>
                  </div>

                  {sharedTheme && (
                    <div className="p-3 rounded-2xl bg-[#16232B] border border-[#25D366]/30 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-white">
                            {sharedTheme.theme.themeName || 'Custom Shared Theme'}
                          </p>
                          <p className="text-[11px] text-[#8696A0]">
                            Proposed by {sharedTheme.proposedByName} · Status:{' '}
                            <span className="font-semibold text-[#25D366] capitalize">
                              {sharedTheme.status}
                            </span>
                            {sharedTheme.approvedByName && sharedTheme.status === 'approved'
                              ? ` (approved by ${sharedTheme.approvedByName})`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {sharedTheme.status === 'pending' &&
                          sharedTheme.proposedByUid !== currentUid && (
                            <>
                              <button
                                type="button"
                                disabled={sharedBusy}
                                onClick={() => handleRespondShared(true)}
                                className="px-3 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
                              >
                                Approve Shared Theme
                              </button>
                              <button
                                type="button"
                                disabled={sharedBusy}
                                onClick={() => handleRespondShared(false)}
                                className="px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-semibold"
                              >
                                Decline
                              </button>
                            </>
                          )}
                        {sharedTheme.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                useSharedTheme: !p.useSharedTheme,
                              }))
                            }
                            className="px-3 py-1.5 rounded-xl bg-[#25D366]/15 border border-[#25D366]/40 text-[#25D366] text-xs font-bold"
                          >
                            {draft.useSharedTheme ? 'Using Shared Theme' : 'Switch to Shared Theme'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={sharedBusy}
                          onClick={handleRestoreSharedDefault}
                          className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold"
                        >
                          Restore Default
                        </button>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={sharedBusy || (isGroup && !config.allowGroupsSharedTheme)}
                    onClick={handleProposeShared}
                    className="w-full h-10 rounded-xl bg-[#25D366] hover:bg-[#1fc75d] text-[#0B141A] text-xs font-extrabold disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {sharedBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                    Propose Current Preview as Shared Theme
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions: Reset | Cancel | Apply */}
        <div className="px-3 sm:px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] border-t border-[#1E2C35] bg-[#0B1217] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={resetting || saving}
            onClick={handleResetDefault}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-[#AEB8BF] hover:text-white hover:bg-white/5 flex items-center gap-1.5 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {resetting ? 'Resetting...' : 'Reset Default'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleApply}
              className="px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1fc75d] text-[#0B141A] text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Apply Theme
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
