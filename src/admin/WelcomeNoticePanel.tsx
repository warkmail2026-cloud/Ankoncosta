import React, { useEffect, useState } from 'react';
import { Check, Eye, Image as ImageIcon, Loader2, Sparkles } from 'lucide-react';
import {
  DEFAULT_WELCOME_NOTICE,
  WelcomeNoticeAnimation,
  WelcomeNoticeConfig,
  WelcomeNoticeCtaAction,
  WelcomeNoticeFrequency,
  WelcomeNoticeTheme,
} from '../types';
import { WelcomeNoticeModal } from '../components/WelcomeNoticeModal';

interface WelcomeNoticePanelProps {
  notice: WelcomeNoticeConfig;
  appName?: string;
  logoUrl?: string;
  currentUid?: string;
  onSaveNotice: (next: WelcomeNoticeConfig) => Promise<void>;
}

const THEME_OPTIONS: Array<{ id: WelcomeNoticeTheme; label: string; dot: string }> = [
  { id: 'emerald', label: 'WhatsApp Emerald', dot: 'bg-[#25D366]' },
  { id: 'midnight', label: 'Midnight Blue', dot: 'bg-[#53BDEB]' },
  { id: 'gold', label: 'Warm Gold', dot: 'bg-amber-400' },
  { id: 'crimson', label: 'Crimson Rose', dot: 'bg-rose-500' },
];

const ANIMATION_OPTIONS: Array<{ id: WelcomeNoticeAnimation; label: string; hint: string }> = [
  { id: 'spring', label: 'Spring Pop', hint: 'Bouncy elastic entrance' },
  { id: 'float', label: 'Floating Rise', hint: 'Silky smooth levitation' },
  { id: 'slide', label: 'Slide Up', hint: 'Clean sheet arrival' },
  { id: 'zoom', label: 'Cinematic Zoom', hint: 'Scale focus reveal' },
];

export const WelcomeNoticePanel: React.FC<WelcomeNoticePanelProps> = ({
  notice,
  appName = 'NEXUS CHAT PRO',
  logoUrl,
  currentUid,
  onSaveNotice,
}) => {
  const [draft, setDraft] = useState<WelcomeNoticeConfig>(notice || DEFAULT_WELCOME_NOTICE);
  const [bumpVersion, setBumpVersion] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [error, setError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    setDraft(notice || DEFAULT_WELCOME_NOTICE);
  }, [notice]);

  const publishNotice = async (forceEnabled?: boolean) => {
    const effectiveEnabled = forceEnabled ?? draft.enabled;
    if (effectiveEnabled && !draft.title.trim() && !draft.message.trim()) {
      setError('Please enter a Welcome Notice title or message before enabling it.');
      return;
    }
    setSaving(true);
    setError('');
    setSavedOk(false);
    try {
      const nextVersion = bumpVersion
        ? Math.max(1, (notice?.version || draft.version || 1) + 1)
        : Math.max(1, draft.version || 1);
      const nextPayload: WelcomeNoticeConfig = {
        ...draft,
        enabled: effectiveEnabled,
        version: nextVersion,
        updatedAtMs: Date.now(),
      };
      await onSaveNotice(nextPayload);
      setDraft(nextPayload);
      if (currentUid) {
        try {
          const prefixLs = `cwf_welcome_seen_${currentUid}_`;
          const prefixSs = `cwf_welcome_session_${currentUid}_`;
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefixLs)) localStorage.removeItem(k);
          }
          for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const k = sessionStorage.key(i);
            if (k && k.startsWith(prefixSs)) sessionStorage.removeItem(k);
          }
        } catch {
          // ignore
        }
      }
      setSavedOk(true);
      window.setTimeout(() => setSavedOk(false), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Welcome Notice.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hasContent = Boolean(draft.title.trim() || draft.message.trim());
    // If admin typed a brand-new notice while it was initially disabled, auto-enable on publish
    const shouldAutoEnable = !draft.enabled && !notice?.enabled && hasContent;
    await publishNotice(shouldAutoEnable ? true : draft.enabled);
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#25D366]" />
            <h2 className="text-base font-display font-bold text-[#E9EDEF]">
              Welcome Notice Popup Manager
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                draft.enabled
                  ? 'bg-[#25D366]/15 text-[#25D366]'
                  : 'bg-[#202C33] text-[#8696A0]'
              }`}
            >
              {draft.enabled ? 'LIVE' : 'OFF'}
            </span>
          </div>
          <p className="text-xs text-[#8696A0]">
            Add an animated welcome popup message shown to users when opening {appName}. Syncs live via Firestore.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-[#53BDEB]" />
            <span>Preview Animation</span>
          </button>

          <button
            type="button"
            onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              draft.enabled
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-[#202C33] text-[#E9EDEF] border border-[#2A3942] hover:border-[#25D366]/50'
            }`}
          >
            {draft.enabled ? 'Popup: ENABLED' : 'Popup: DISABLED (Tap to Enable)'}
          </button>
        </div>
      </div>

      {/* Quick Starter Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[#8696A0] mr-1">Quick Templates:</span>
        <button
          type="button"
          onClick={() =>
            setDraft((p) => ({
              ...p,
              enabled: true,
              badgeText: 'WELCOME',
              title: `Welcome to ${appName}!`,
              message:
                'Connect instantly with friends using real-time messages, voice/video calls, stories, and communities.',
              ctaLabel: 'Start Chatting',
              theme: 'emerald',
              animationStyle: 'spring',
            }))
          }
          className="px-3 py-1.5 rounded-xl bg-[#111B21] border border-[#222E35] hover:border-[#25D366]/50 text-xs text-[#E9EDEF] transition-colors"
        >
          Welcome Greeting
        </button>
        <button
          type="button"
          onClick={() =>
            setDraft((p) => ({
              ...p,
              enabled: true,
              badgeText: 'ANNOUNCEMENT',
              title: 'New App Features Live!',
              message:
                'Install NEXUS CHAT PRO directly on iPhone, Android, or PC from Settings > Download App for a faster full-screen experience.',
              ctaLabel: 'Open Settings',
              ctaAction: 'settings',
              theme: 'midnight',
              animationStyle: 'float',
            }))
          }
          className="px-3 py-1.5 rounded-xl bg-[#111B21] border border-[#222E35] hover:border-[#53BDEB]/50 text-xs text-[#E9EDEF] transition-colors"
        >
          App Install Notice
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 lg:grid-cols-3 gap-6"
      >
        {/* Main Copy & Media */}
        <div className="lg:col-span-2 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                Top Eyebrow Label (Optional)
              </label>
              <input
                type="text"
                maxLength={40}
                value={draft.badgeText}
                onChange={(e) => setDraft((p) => ({ ...p, badgeText: e.target.value }))}
                placeholder="e.g. WELCOME UPDATE"
                className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                Popup Title
              </label>
              <input
                type="text"
                maxLength={120}
                value={draft.title}
                onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Welcome to NEXUS CHAT PRO!"
                className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Welcome Message
            </label>
            <textarea
              rows={4}
              maxLength={800}
              value={draft.message}
              onChange={(e) => setDraft((p) => ({ ...p, message: e.target.value }))}
              placeholder="Write your welcome message, Eid/festival greetings, rules, or new feature highlights..."
              className="w-full p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
            />
            <p className="text-[11px] text-[#8696A0] mt-1 text-right tabular-nums">
              {draft.message.length}/800
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Optional Banner Image URL</span>
            </label>
            <input
              type="url"
              maxLength={1000}
              value={draft.imageUrl || ''}
              onChange={(e) => setDraft((p) => ({ ...p, imageUrl: e.target.value }))}
              placeholder="https://... (leave empty for animated brand emblem)"
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                Button Text
              </label>
              <input
                type="text"
                maxLength={40}
                value={draft.ctaLabel}
                onChange={(e) => setDraft((p) => ({ ...p, ctaLabel: e.target.value }))}
                placeholder="Got it"
                className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                Button Action
              </label>
              <select
                value={draft.ctaAction}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, ctaAction: e.target.value as WelcomeNoticeCtaAction }))
                }
                className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              >
                <option value="dismiss">Close Popup</option>
                <option value="updates">Open Stories / Updates</option>
                <option value="communities">Open Communities</option>
                <option value="tiktok">Open TikTok Feed</option>
                <option value="settings">Open Settings</option>
              </select>
            </div>
          </div>
        </div>

        {/* Animation, Theme & Delivery Controls */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5 h-fit">
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-2">
              Popup Animation Style
            </label>
            <div className="grid grid-cols-1 gap-2">
              {ANIMATION_OPTIONS.map((opt) => {
                const active = draft.animationStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, animationStyle: opt.id }))}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-[#005C4B]/45 border-[#25D366] text-[#E9EDEF]'
                        : 'bg-[#202C33]/70 border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                    }`}
                  >
                    <p className="text-xs font-semibold">{opt.label}</p>
                    <p className="text-[11px] opacity-80">{opt.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-2">
              Color Theme
            </label>
            <div className="grid grid-cols-2 gap-2">
              {THEME_OPTIONS.map((t) => {
                const active = draft.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, theme: t.id }))}
                    className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors ${
                      active
                        ? 'bg-[#202C33] border-[#25D366] text-[#E9EDEF]'
                        : 'bg-[#0B141A] border-[#222E35] text-[#8696A0]'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${t.dot}`} />
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Show Frequency
            </label>
            <select
              value={draft.showFrequency}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  showFrequency: e.target.value as WelcomeNoticeFrequency,
                }))
              }
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            >
              <option value="once_per_version">Once per published notice</option>
              <option value="every_login">Once every login session</option>
              <option value="always">Every time user opens app</option>
            </select>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[#E9EDEF] cursor-pointer">
            <input
              type="checkbox"
              checked={bumpVersion}
              onChange={(e) => setBumpVersion(e.target.checked)}
              className="mt-0.5 rounded accent-[#25D366]"
            />
            <span>
              Publish as new notice version (re-show to users who dismissed v{draft.version})
            </span>
          </label>

          {error && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {savedOk && (
            <p className="text-xs text-[#25D366] bg-[#25D366]/10 border border-[#25D366]/25 rounded-xl px-3 py-2 flex items-center gap-1.5">
              <Check className="w-4 h-4 shrink-0" />
              <span>Welcome Notice saved to Firestore (v{draft.version})</span>
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full h-11 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{saving ? 'Publishing...' : 'Save & Publish Welcome Notice'}</span>
          </button>
        </div>
      </form>

      <WelcomeNoticeModal
        notice={draft}
        open={previewOpen}
        appName={appName}
        logoUrl={logoUrl}
        isPreview
        onDismiss={() => setPreviewOpen(false)}
        onAction={() => setPreviewOpen(false)}
      />
    </div>
  );
};
