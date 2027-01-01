import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Gamepad2,
  Globe2,
  Loader2,
  MapPin,
  Palette,
  Save,
  ShieldAlert,
  Sparkles,
  Sticker,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  CustomStickerItem,
  DEFAULT_EXPANSION_CONFIG,
  EXPANSION_FEATURE_META,
  ExpansionConfig,
  ExpansionFeatureKey,
  MemoryMapPin,
  MiniGameKind,
} from '../types';
import {
  deleteCustomSticker,
  deleteMemoryMapPin,
  saveExpansionConfig,
  subscribeExpansionConfig,
  subscribePublicMemoryPinsForAdmin,
  subscribePublicStickersForAdmin,
} from '../services/expansionService';
import { TRANSLATION_LANGUAGES } from '../services/nextGenService';

interface ExpansionAdminPanelProps {
  currentAdminUid: string;
  canManageConfig: boolean;
  onAuditLog?: (action: string, target: string, details: string) => void | Promise<void>;
}

export const ExpansionAdminPanel: React.FC<ExpansionAdminPanelProps> = ({
  currentAdminUid,
  canManageConfig,
  onAuditLog,
}) => {
  const [draft, setDraft] = useState<ExpansionConfig>(DEFAULT_EXPANSION_CONFIG);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [moderationPins, setModerationPins] = useState<MemoryMapPin[]>([]);
  const [moderationStickers, setModerationStickers] = useState<CustomStickerItem[]>([]);

  useEffect(() => {
    const u1 = subscribeExpansionConfig((cfg) => setDraft(cfg));
    const u2 = subscribePublicMemoryPinsForAdmin(setModerationPins);
    const u3 = subscribePublicStickersForAdmin(setModerationStickers);
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const handleSave = async () => {
    if (!canManageConfig || saving) return;
    setSaving(true);
    setErrorMsg('');
    setSavedNotice('');
    try {
      await saveExpansionConfig(draft, currentAdminUid);
      onAuditLog?.('update_expansion_config', 'app_config/expansion_config', `Master=${draft.masterEnabled}`);
      setSavedNotice('25-Feature Expansion Studio configuration saved live!');
      window.setTimeout(() => setSavedNotice(''), 3000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save Expansion Studio settings.');
    } finally {
      setSaving(false);
    }
  };

  const toggleFeature = (key: ExpansionFeatureKey) => {
    setDraft((prev) => ({
      ...prev,
      enabledFeatures: {
        ...prev.enabledFeatures,
        [key]: prev.enabledFeatures?.[key] === false,
      },
    }));
  };

  const toggleMiniGame = (kind: MiniGameKind) => {
    setDraft((prev) => ({
      ...prev,
      enabledMiniGames: {
        ...prev.enabledMiniGames,
        [kind]: prev.enabledMiniGames?.[kind] === false,
      },
    }));
  };

  const toggleLang = (code: string) => {
    setDraft((prev) => {
      const has = prev.supportedTranslatorLangs.includes(code);
      const next = has
        ? prev.supportedTranslatorLangs.filter((c) => c !== code)
        : [...prev.supportedTranslatorLangs, code];
      return { ...prev, supportedTranslatorLangs: next.length > 0 ? next : ['en'] };
    });
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#E9EDEF] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#25D366]" />
            <span>Expansion Studio Admin Center (25 Features)</span>
          </h3>
          <p className="text-xs text-[#8696A0] mt-0.5">
            Control master activation, individual feature switches, Mini Games, Theme Store, Translator languages, and moderation.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs font-bold text-[#E9EDEF] cursor-pointer">
            <input
              type="checkbox"
              checked={draft.masterEnabled}
              onChange={(e) => setDraft((p) => ({ ...p, masterEnabled: e.target.checked }))}
              disabled={!canManageConfig}
              className="accent-[#25D366]"
            />
            <span>Master Enabled</span>
          </label>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!canManageConfig || saving}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-[#111B21] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Changes</span>
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-semibold text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs font-semibold text-rose-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 25 Feature Switches */}
      <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-3">
        <p className="text-xs font-bold text-[#E9EDEF]">Individual Feature Switches (25)</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {EXPANSION_FEATURE_META.map((feat) => {
            const active = draft.enabledFeatures?.[feat.key] !== false;
            return (
              <button
                key={feat.key}
                type="button"
                disabled={!canManageConfig}
                onClick={() => toggleFeature(feat.key)}
                className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-[#25D366]/10 border-[#25D366]/45 text-[#E9EDEF]'
                    : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg shrink-0">{feat.emoji}</span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{feat.title}</p>
                    <p className="text-[10px] opacity-80 truncate">{feat.category}</p>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    active ? 'bg-[#25D366] text-[#111B21]' : 'bg-[#202C33] text-[#8696A0]'
                  }`}
                >
                  {active ? 'ON' : 'OFF'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mini Games & Supported Translator Languages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-3">
          <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
            <Gamepad2 className="w-4 h-4 text-[#25D366]" />
            <span>Friendship Mini Games Control</span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { kind: 'tic_tac_toe', label: 'Tic-Tac-Toe' },
                { kind: 'quiz_battle', label: 'Quiz Battle' },
                { kind: 'word_chain', label: 'Word Chain' },
                { kind: 'memory_match', label: 'Memory Match' },
              ] as const
            ).map((g) => {
              const on = draft.enabledMiniGames?.[g.kind] !== false;
              return (
                <button
                  key={g.kind}
                  type="button"
                  disabled={!canManageConfig}
                  onClick={() => toggleMiniGame(g.kind)}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between ${
                    on
                      ? 'bg-[#25D366]/10 border-[#25D366]/45 text-[#E9EDEF]'
                      : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                  }`}
                >
                  <span>{g.label}</span>
                  <span>{on ? 'ON' : 'OFF'}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-3">
          <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
            <Globe2 className="w-4 h-4 text-[#25D366]" />
            <span>Smart Translator Languages</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {TRANSLATION_LANGUAGES.map((l) => {
              const on = draft.supportedTranslatorLangs.includes(l.code);
              return (
                <button
                  key={l.code}
                  type="button"
                  disabled={!canManageConfig}
                  onClick={() => toggleLang(l.code)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    on
                      ? 'bg-[#25D366] text-[#111B21] border-[#25D366]'
                      : 'bg-[#111B21] text-[#8696A0] border-[#2A3942]'
                  }`}
                >
                  {l.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chat Theme Store & Achievement Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-2.5">
          <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
            <Palette className="w-4 h-4 text-[#25D366]" />
            <span>Chat Theme Store Catalog ({draft.themeStoreItems.length})</span>
          </p>
          <div className="space-y-1.5">
            {draft.themeStoreItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    style={{ background: item.backgroundCss }}
                    className="w-5 h-5 rounded-md border border-white/20 shrink-0"
                  />
                  <span className="font-semibold text-[#E9EDEF]">{item.name}</span>
                  <span className="text-[10px] text-[#8696A0]">{item.category}</span>
                </div>
                <button
                  type="button"
                  disabled={!canManageConfig}
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      themeStoreItems: p.themeStoreItems.map((t) =>
                        t.id === item.id ? { ...t, enabled: !t.enabled } : t
                      ),
                    }))
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    item.enabled ? 'bg-[#25D366] text-[#111B21]' : 'bg-[#202C33] text-[#8696A0]'
                  }`}
                >
                  {item.enabled ? 'Active' : 'Hidden'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-2.5">
          <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
            <Trophy className="w-4 h-4 text-[#25D366]" />
            <span>Achievements &amp; Weekly Challenges</span>
          </p>
          <div className="space-y-1.5">
            {draft.achievementRules.map((ach) => (
              <div
                key={ach.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs"
              >
                <span className="text-[#E9EDEF] font-semibold">
                  {ach.emoji} {ach.title} (+{ach.points} XP)
                </span>
                <button
                  type="button"
                  disabled={!canManageConfig}
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      achievementRules: p.achievementRules.map((r) =>
                        r.id === ach.id ? { ...r, enabled: !r.enabled } : r
                      ),
                    }))
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    ach.enabled ? 'bg-[#25D366] text-[#111B21]' : 'bg-[#202C33] text-[#8696A0]'
                  }`}
                >
                  {ach.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Moderation Queue (Memory Map Pins & Custom Stickers) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-2.5">
          <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#25D366]" />
            <span>Memory Map Pins Moderation ({moderationPins.length})</span>
          </p>
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {moderationPins.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#E9EDEF] truncate">{p.title}</p>
                  <p className="text-[10.5px] text-[#8696A0] truncate">
                    by {p.authorName} · {p.visibility}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteMemoryMapPin(p.id)}
                  className="p-1.5 rounded text-rose-400 hover:bg-rose-500/15"
                  aria-label="Remove memory pin"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {moderationPins.length === 0 && (
              <p className="text-xs text-[#8696A0]">No memory pins recorded yet.</p>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-2.5">
          <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
            <Sticker className="w-4 h-4 text-[#25D366]" />
            <span>Custom Stickers Moderation ({moderationStickers.length})</span>
          </p>
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {moderationStickers.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <img src={s.dataUrl} alt={s.label} className="w-8 h-8 rounded object-contain bg-white/5 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#E9EDEF] truncate">{s.label}</p>
                    <p className="text-[10.5px] text-[#8696A0] truncate">by {s.authorName}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteCustomSticker(s.id)}
                  className="p-1.5 rounded text-rose-400 hover:bg-rose-500/15"
                  aria-label="Remove sticker"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {moderationStickers.length === 0 && (
              <p className="text-xs text-[#8696A0]">No custom stickers created yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
