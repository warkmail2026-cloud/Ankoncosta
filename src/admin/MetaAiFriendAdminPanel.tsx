import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_META_AI_FRIEND_CONFIG,
  MetaAiAvailabilityTier,
  MetaAiFriendConfig,
  MetaAiPersonalityId,
} from '../types';
import {
  adminSaveMetaAiFriendConfig,
  fetchMetaAiFriendConfig,
  META_AI_PERSONALITIES,
  subscribeMetaAiFriendConfig,
} from '../services/metaAiService';
import { compressAvatarImage } from '../services/firebaseUserService';
import { AiFriendBadge, MetaAiAvatar } from '../components/MetaAiAvatar';

export const MetaAiFriendAdminPanel: React.FC = () => {
  const [draft, setDraft] = useState<MetaAiFriendConfig>(DEFAULT_META_AI_FRIEND_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ msg: string; error?: boolean } | null>(null);

  useEffect(() => {
    const unsub = subscribeMetaAiFriendConfig((cfg) => {
      setDraft(cfg);
      setLoading(false);
    });
    void fetchMetaAiFriendConfig()
      .then((cfg) => {
        setDraft(cfg);
        setLoading(false);
      })
      .catch(() => setLoading(false));
    return () => unsub();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setBanner(null);
    try {
      const saved = await adminSaveMetaAiFriendConfig({
        enabled: draft.enabled,
        displayName: draft.displayName.trim() || 'Meta AI',
        badgeText: draft.badgeText.trim() || 'AI',
        avatarUrl: draft.avatarUrl?.trim() || '',
        tagline: draft.tagline.trim() || 'Bilingual AI Friend · English & বাংলা',
        welcomeMessage: draft.welcomeMessage,
        availability: draft.availability,
        defaultPersonality: draft.defaultPersonality,
        voiceChatEnabled: draft.voiceChatEnabled,
        imageUnderstandingEnabled: draft.imageUnderstandingEnabled,
        bilingualBnEnEnabled: draft.bilingualBnEnEnabled,
      });
      setDraft(saved);
      setBanner({ msg: 'Meta AI Friend settings synced live to all users.' });
    } catch (err) {
      setBanner({
        msg: err instanceof Error ? err.message : 'Failed to save Meta AI Friend settings.',
        error: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressAvatarImage(file);
      setDraft((prev) => ({ ...prev, avatarUrl: compressed }));
    } catch {
      setBanner({ msg: 'Could not process image file.', error: true });
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <MetaAiAvatar size="md" avatarUrl={draft.avatarUrl} showOnlineDot={draft.enabled} />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                Meta AI Friend Management
              </h2>
              <AiFriendBadge label={draft.badgeText || 'AI'} size="xs" />
            </div>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Configure your separate AI Friend identity, bilingual English/বাংলা voice chat,
              availability gates, and usage metrics.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={async () => {
            setLoading(true);
            const fresh = await fetchMetaAiFriendConfig();
            setDraft(fresh);
            setLoading(false);
          }}
          className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#25D366] ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Live Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
          <p className="text-xs text-[#8696A0]">Total AI Messages</p>
          <p className="text-2xl font-display font-bold text-[#25D366] mt-1 tabular-nums">
            {draft.totalMessagesCount || 0}
          </p>
        </div>
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
          <p className="text-xs text-[#8696A0]">Messages Today</p>
          <p className="text-2xl font-display font-bold text-[#53BDEB] mt-1 tabular-nums">
            {draft.dailyMessagesCount || 0}
          </p>
        </div>
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
          <p className="text-xs text-[#8696A0]">Last Activity</p>
          <p className="text-sm font-semibold text-[#E9EDEF] mt-2">
            {draft.lastUsedAtMs ? new Date(draft.lastUsedAtMs).toLocaleString() : 'No sessions yet'}
          </p>
        </div>
      </div>

      <div className="rounded-2xl bg-[#0082FB]/10 border border-[#0082FB]/30 p-3.5 flex items-start gap-2.5 text-xs text-[#7DD3FC]">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          Transparency Policy: The AI friend profile displays a dedicated &ldquo;AI&rdquo; badge and
          always discloses the real underlying AI engine configured in AI API Management rather
          than claiming official Meta Platforms Inc. affiliation.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs text-[#8696A0]">
            AI Friend Name
            <input
              type="text"
              maxLength={40}
              value={draft.displayName}
              onChange={(e) => setDraft((p) => ({ ...p, displayName: e.target.value }))}
              placeholder="Meta AI"
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            />
          </label>

          <label className="block text-xs text-[#8696A0]">
            Verified-Style Badge Label
            <input
              type="text"
              maxLength={12}
              value={draft.badgeText}
              onChange={(e) => setDraft((p) => ({ ...p, badgeText: e.target.value }))}
              placeholder="AI"
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs text-[#8696A0]">
            Availability Scope
            <select
              value={draft.availability}
              onChange={(e) =>
                setDraft((p) => ({ ...p, availability: e.target.value as MetaAiAvailabilityTier }))
              }
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            >
              <option value="all">All Users (Online)</option>
              <option value="verified_only">Verified Users Only</option>
              <option value="admins_only">Admins Only</option>
              <option value="paused">Paused / Hidden</option>
            </select>
          </label>

          <label className="block text-xs text-[#8696A0]">
            Default Personality
            <select
              value={draft.defaultPersonality}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  defaultPersonality: e.target.value as MetaAiPersonalityId,
                }))
              }
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            >
              {META_AI_PERSONALITIES.map((per) => (
                <option key={per.id} value={per.id}>
                  {per.emoji} {per.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <label className="block text-xs text-[#8696A0] mb-1.5">
            Custom Avatar Image URL (leave blank for gradient AI ring)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft.avatarUrl || ''}
              onChange={(e) => setDraft((p) => ({ ...p, avatarUrl: e.target.value }))}
              placeholder="https://... or upload icon"
              className="flex-1 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            />
            <label className="h-10 px-3.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 cursor-pointer shrink-0">
              <Upload className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Upload</span>
              <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
            </label>
          </div>
        </div>

        <label className="block text-xs text-[#8696A0]">
          Tagline / Subtitle
          <input
            type="text"
            maxLength={120}
            value={draft.tagline}
            onChange={(e) => setDraft((p) => ({ ...p, tagline: e.target.value }))}
            className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
          />
        </label>

        <label className="block text-xs text-[#8696A0]">
          Welcome Message
          <textarea
            rows={3}
            maxLength={500}
            value={draft.welcomeMessage}
            onChange={(e) => setDraft((p) => ({ ...p, welcomeMessage: e.target.value }))}
            className="mt-1.5 w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {[
            {
              key: 'enabled' as const,
              label: 'Enable Meta AI Friend',
              sub: 'Show Meta AI thread in Chats',
            },
            {
              key: 'voiceChatEnabled' as const,
              label: 'Voice Chat & Read-Aloud',
              sub: 'Allow mic dictation & TTS playback',
            },
            {
              key: 'imageUnderstandingEnabled' as const,
              label: 'Image Understanding',
              sub: 'Allow users to send photos to AI',
            },
            {
              key: 'bilingualBnEnEnabled' as const,
              label: 'English & বাংলা Bilingual Mode',
              sub: 'Respond naturally in both languages',
            },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setDraft((p) => ({ ...p, [item.key]: !p[item.key] }))}
              className={`p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                draft[item.key]
                  ? 'bg-[#25D366]/10 border-[#25D366]/35'
                  : 'bg-[#0B141A] border-[#222E35]'
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E9EDEF]">{item.label}</p>
                <p className="text-[11px] text-[#8696A0]">{item.sub}</p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                  draft[item.key]
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#202C33] text-[#8696A0]'
                }`}
              >
                {draft[item.key] ? 'ON' : 'OFF'}
              </span>
            </button>
          ))}
        </div>

        {banner && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-medium ${
              banner.error
                ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                : 'bg-[#25D366]/15 border border-[#25D366]/35 text-[#25D366]'
            }`}
          >
            {banner.msg}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : 'Save Meta AI Settings'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
