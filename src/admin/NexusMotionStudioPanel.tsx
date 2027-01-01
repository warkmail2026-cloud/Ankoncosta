import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  History,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Wand2,
  Mail,
} from 'lucide-react';
import { apiFetch } from '../services/apiClient';

export type MotionTargetPage =
  | 'global'
  | 'login'
  | 'home'
  | 'chats'
  | 'private_chat'
  | 'group_chat'
  | 'profile'
  | 'stories'
  | 'games'
  | 'pet_store'
  | 'nexus_bank'
  | 'support'
  | 'notifications'
  | 'settings'
  | 'admin';

export type MotionEffectType =
  | 'page_transition'
  | 'snowfall'
  | 'aurora_glow'
  | 'card_3d_tilt'
  | 'message_arrival'
  | 'particles'
  | 'nav_slide'
  | 'pulse_accent';

export interface MotionPreset {
  id: string;
  name: string;
  description: string;
  type: MotionEffectType;
  targetPage: MotionTargetPage;
  speed: number;
  durationMs: number;
  intensity: number;
  direction: 'up' | 'down' | 'left' | 'right' | 'radial';
  loop: boolean;
  enabled: boolean;
  respectReducedMotion: boolean;
  lowEndAutoReduce: boolean;
  accentColor: string;
  prompt?: string;
  generatedBy?: 'gemini' | 'rule_synthesizer' | 'manual';
  updatedAtMs: number;
  updatedByEmail?: string;
}

export interface MotionVersionEntry {
  versionId: string;
  label: string;
  publishedAtMs: number;
  publishedByEmail: string;
  presets: MotionPreset[];
  note: string;
}

interface MailAdminOverview {
  config: {
    internalMailEnabled: boolean;
    gmailIntegrationEnabled: boolean;
    externalDeliveryEnabled: boolean;
    verifiedDomain: string;
    maxAttachmentMb: number;
    rateLimitPerHour: number;
  };
  stats: {
    totalAccounts: number;
    totalMessages: number;
    totalDrafts: number;
    gmailConfigured: boolean;
    smtpConfigured: boolean;
  };
}

interface NexusMotionStudioPanelProps {
  onNotifyToast?: (msg: string, isError?: boolean) => void;
  canManage?: boolean;
}

const TARGET_PAGES: Array<{ value: MotionTargetPage; label: string }> = [
  { value: 'global', label: 'Global (All Modules)' },
  { value: 'login', label: 'Login & Registration' },
  { value: 'home', label: 'Home Dashboard' },
  { value: 'chats', label: 'Chat List' },
  { value: 'private_chat', label: 'Private Chat' },
  { value: 'group_chat', label: 'Group Chat' },
  { value: 'profile', label: 'Profile' },
  { value: 'stories', label: 'Stories' },
  { value: 'games', label: 'Games Hub' },
  { value: 'pet_store', label: 'Pet Store' },
  { value: 'nexus_bank', label: 'NEXUS Bank Card' },
  { value: 'support', label: 'Support Center' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'settings', label: 'Settings' },
  { value: 'admin', label: 'Admin Panel' },
];

const EFFECT_TYPES: Array<{ value: MotionEffectType; label: string }> = [
  { value: 'page_transition', label: 'Page Transition' },
  { value: 'nav_slide', label: 'WhatsApp Nav Slide' },
  { value: 'message_arrival', label: 'Message Arrival Glide' },
  { value: 'snowfall', label: 'Falling Snow' },
  { value: 'aurora_glow', label: 'Aurora Glow' },
  { value: 'particles', label: 'Starlight Particles' },
  { value: 'card_3d_tilt', label: '3D Bank Card Motion' },
  { value: 'pulse_accent', label: 'Accent Pulse' },
];

const EXAMPLE_PROMPTS = [
  'Add smooth WhatsApp-style navigation transitions globally',
  'Add realistic falling snow throughout the application',
  'Create a futuristic 3D NEXUS Bank Card animation',
  'Create premium message arrival animations for private chat',
  'Add calm emerald aurora glow on the home dashboard',
];

const DEFAULT_DRAFT: Omit<MotionPreset, 'id' | 'updatedAtMs'> = {
  name: 'Custom Smooth Transition',
  description: 'Subtle GPU-friendly transition tailored for NEXUS CHAT PRO.',
  type: 'page_transition',
  targetPage: 'global',
  speed: 1,
  durationMs: 260,
  intensity: 0.6,
  direction: 'up',
  loop: false,
  enabled: true,
  respectReducedMotion: true,
  lowEndAutoReduce: true,
  accentColor: '#25D366',
  generatedBy: 'manual',
};

export const NexusMotionStudioPanel: React.FC<NexusMotionStudioPanelProps> = ({
  onNotifyToast,
  canManage = true,
}) => {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draftPresets, setDraftPresets] = useState<MotionPreset[]>([]);
  const [publishedPresets, setPublishedPresets] = useState<MotionPreset[]>([]);
  const [versions, setVersions] = useState<MotionVersionEntry[]>([]);
  const [globalEnabled, setGlobalEnabled] = useState(true);
  const [autoLowEndThrottle, setAutoLowEndThrottle] = useState(true);
  const [prompt, setPrompt] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Partial<MotionPreset>>(DEFAULT_DRAFT);
  const [publishNote, setPublishNote] = useState('');
  const [previewTick, setPreviewTick] = useState(0);
  const [activeTab, setActiveTab] = useState<'studio' | 'versions' | 'mail_admin'>('studio');
  const [mailOverview, setMailOverview] = useState<MailAdminOverview | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const notify = useCallback(
    (msg: string, isError = false) => {
      if (onNotifyToast) onNotifyToast(msg, isError);
      if (isError) setErrorMsg(msg);
      else setErrorMsg('');
    },
    [onNotifyToast]
  );

  const loadState = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [motionRes, mailRes] = await Promise.all([
        apiFetch('/api/admin/motion-studio/state', { withAuth: true }),
        apiFetch('/api/admin/mail/overview', { withAuth: true }).catch(() => null),
      ]);
      const data = await motionRes.json();
      if (!motionRes.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load Motion Studio state.');
      }
      const drafts = Array.isArray(data.draftPresets) ? data.draftPresets : [];
      setDraftPresets(drafts);
      setPublishedPresets(Array.isArray(data.publishedPresets) ? data.publishedPresets : []);
      setVersions(Array.isArray(data.versions) ? data.versions : []);
      setGlobalEnabled(data.globalEnabled !== false);
      setAutoLowEndThrottle(data.autoLowEndThrottle !== false);
      if (drafts.length > 0 && !selectedId) {
        setSelectedId(drafts[0].id);
        setEditor({ ...drafts[0] });
      }
      if (mailRes && mailRes.ok) {
        const mData = await mailRes.json();
        if (mData?.ok) {
          setMailOverview({ config: mData.config, stats: mData.stats });
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Motion Studio.');
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void loadState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasUnpublishedChanges = useMemo(() => {
    return JSON.stringify(draftPresets) !== JSON.stringify(publishedPresets);
  }, [draftPresets, publishedPresets]);

  const handleGenerate = async () => {
    if (!canManage) return notify('You do not have permission to edit animations.', true);
    const trimmed = prompt.trim();
    if (trimmed.length < 4) return notify('Please describe the animation first.', true);
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/motion-studio/generate', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({ prompt: trimmed }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Generation failed.');
      const nextDrafts = Array.isArray(data.draftPresets) ? data.draftPresets : draftPresets;
      setDraftPresets(nextDrafts);
      if (data.preset) {
        setSelectedId(data.preset.id);
        setEditor({ ...data.preset });
        setPreviewTick((t) => t + 1);
      }
      setPrompt('');
      notify('Draft animation created from prompt. Review preview before publishing.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Prompt generation failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDraft = async (overrideFlags?: {
    globalEnabled?: boolean;
    autoLowEndThrottle?: boolean;
  }) => {
    if (!canManage) return notify('You do not have permission to save drafts.', true);
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/motion-studio/draft', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({
          ...(overrideFlags ? overrideFlags : { preset: editor }),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Save draft failed.');
      setDraftPresets(data.draftPresets || []);
      setPublishedPresets(data.publishedPresets || []);
      setGlobalEnabled(data.globalEnabled !== false);
      setAutoLowEndThrottle(data.autoLowEndThrottle !== false);
      if (!overrideFlags && Array.isArray(data.draftPresets) && data.draftPresets[0]) {
        const hit =
          data.draftPresets.find((p: MotionPreset) => p.id === editor.id) ||
          data.draftPresets[0];
        setSelectedId(hit.id);
        setEditor({ ...hit });
      }
      notify(overrideFlags ? 'Global motion settings saved.' : 'Draft preset saved.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save draft.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    if (!canManage) return notify('You do not have permission to delete presets.', true);
    setBusy(true);
    try {
      const res = await apiFetch(`/api/admin/motion-studio/draft/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        withAuth: true,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Delete failed.');
      const nextDrafts = data.draftPresets || [];
      setDraftPresets(nextDrafts);
      if (selectedId === id) {
        if (nextDrafts[0]) {
          setSelectedId(nextDrafts[0].id);
          setEditor({ ...nextDrafts[0] });
        } else {
          setSelectedId(null);
          setEditor({ ...DEFAULT_DRAFT });
        }
      }
      notify('Draft removed. Publish to update live app.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete draft.', true);
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    if (!canManage) return notify('You do not have permission to publish.', true);
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/motion-studio/publish', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({
          note: publishNote.trim() || 'Published from NEXUS AI Motion Studio Pro',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Publish failed.');
      setDraftPresets(data.draftPresets || []);
      setPublishedPresets(data.publishedPresets || []);
      setVersions(data.versions || []);
      setPublishNote('');
      window.dispatchEvent(new CustomEvent('nexus:motion-published'));
      notify(`Published ${data.version?.label || 'new version'} live to NEXUS CHAT PRO.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to publish animations.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (versionId: string) => {
    if (!canManage) return notify('You do not have permission to rollback.', true);
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/motion-studio/rollback', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({ versionId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Rollback failed.');
      setDraftPresets(data.draftPresets || []);
      setPublishedPresets(data.publishedPresets || []);
      if (data.draftPresets?.[0]) {
        setSelectedId(data.draftPresets[0].id);
        setEditor({ ...data.draftPresets[0] });
      }
      window.dispatchEvent(new CustomEvent('nexus:motion-published'));
      notify(`Rolled back live animations to ${data.restoredVersion}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to rollback version.', true);
    } finally {
      setBusy(false);
    }
  };

  const previewDuration = Math.max(
    120,
    Math.round(Number(editor.durationMs || 280) / Math.max(0.3, Number(editor.speed || 1)))
  );
  const previewAccent = /^#[0-9a-fA-F]{6}$/.test(String(editor.accentColor || ''))
    ? String(editor.accentColor)
    : '#25D366';

  return (
    <div className="space-y-4 text-slate-100">
      <style>{`
        @keyframes nxPreviewFloat {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-6px) rotate(0.4deg); }
        }
        @keyframes nxPreviewSnow {
          0% { transform: translateY(-10px); opacity: 0; }
          20% { opacity: 0.9; }
          100% { transform: translateY(150px); opacity: 0.1; }
        }
        @keyframes nxPreviewSlide {
          0% { transform: translateX(28px); opacity: 0.2; }
          100% { transform: translateX(0px); opacity: 1; }
        }
        @keyframes nxPreviewArrive {
          0% { transform: translateY(20px) scale(0.96); opacity: 0; }
          100% { transform: translateY(0px) scale(1); opacity: 1; }
        }
        @keyframes nxPreviewPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(37, 211, 102, 0.08); }
          50% { box-shadow: 0 0 24px 4px rgba(37, 211, 102, 0.45); }
        }
        @keyframes nxPreviewCard3d {
          0% { transform: perspective(700px) rotateY(-12deg) rotateX(6deg); }
          50% { transform: perspective(700px) rotateY(12deg) rotateX(-5deg); }
          100% { transform: perspective(700px) rotateY(-12deg) rotateX(6deg); }
        }
      `}</style>

      {/* Header */}
      <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#25D366]/15 text-[#25D366]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#E9EDEF]">NEXUS AI Motion Studio Pro</h2>
                <p className="text-xs text-[#8696A0]">
                  Draft-first animation builder with live preview, publish gating & instant rollback
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadState()}
              disabled={loading || busy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A3942] bg-[#202C33] px-3 py-2 text-xs font-medium text-[#E9EDEF] hover:bg-[#2A3942] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handlePublish()}
              disabled={busy || !canManage}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-bold text-[#0B141A] hover:bg-[#1FD060] disabled:opacity-50"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              Publish Live{hasUnpublishedChanges ? ' •' : ''}
            </button>
          </div>
        </div>

        {/* Navigation pills */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-[#2A3942] pt-3">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'studio'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            Studio &amp; Editor
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('versions')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'versions'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Versions &amp; Rollback ({versions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('mail_admin')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'mail_admin'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            Unified Mail Overview
          </button>
        </div>

        {/* Global switches */}
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[#E9EDEF]">
            <input
              type="checkbox"
              checked={globalEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setGlobalEnabled(next);
                void handleSaveDraft({ globalEnabled: next, autoLowEndThrottle });
              }}
              className="accent-[#25D366]"
            />
            Global Motion Enabled
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-[#E9EDEF]">
            <input
              type="checkbox"
              checked={autoLowEndThrottle}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoLowEndThrottle(next);
                void handleSaveDraft({ globalEnabled, autoLowEndThrottle: next });
              }}
              className="accent-[#25D366]"
            />
            Auto-throttle on low-end devices
          </label>
          {hasUnpublishedChanges && (
            <span className="inline-flex items-center gap-1 text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Unpublished draft changes
            </span>
          )}
        </div>

        {errorMsg && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-[#2A3942] bg-[#111B21] py-16 text-sm text-[#8696A0]">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#25D366]" />
          Loading Motion Studio...
        </div>
      ) : activeTab === 'studio' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Prompt generator + draft list */}
          <div className="space-y-4 xl:col-span-5">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#E9EDEF]">Prompt Animation Generator</h3>
                <span className="rounded-md bg-[#202C33] px-2 py-0.5 text-[10px] font-medium text-[#8696A0]">
                  Rule Synthesizer
                </span>
              </div>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                placeholder="Describe an animation, e.g. 'Add realistic falling snow throughout the application'..."
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:border-[#25D366] focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {EXAMPLE_PROMPTS.slice(0, 3).map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setPrompt(ex)}
                    className="rounded-lg border border-[#2A3942] bg-[#202C33] px-2 py-1 text-[10px] text-[#8696A0] hover:text-[#E9EDEF]"
                  >
                    {ex.slice(0, 34)}...
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={busy || !canManage}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A] hover:bg-[#1FD060] disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                Generate Draft Preset
              </button>
            </div>

            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#E9EDEF]">
                  Draft Presets ({draftPresets.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setEditor({ ...DEFAULT_DRAFT });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#202C33] px-2.5 py-1 text-[11px] font-medium text-[#25D366] hover:bg-[#2A3942]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Preset
                </button>
              </div>
              <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                {draftPresets.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#8696A0]">
                    No draft presets yet. Generate one above or click New Preset.
                  </p>
                ) : (
                  draftPresets.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => {
                        setSelectedId(p.id);
                        setEditor({ ...p });
                        setPreviewTick((t) => t + 1);
                      }}
                      className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                        selectedId === p.id
                          ? 'border-[#25D366] bg-[#25D366]/10'
                          : 'border-[#2A3942] bg-[#0B141A] hover:bg-[#182229]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#E9EDEF]">
                            {p.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#8696A0]">
                            {p.type} • {p.targetPage} • {p.durationMs}ms
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              p.enabled
                                ? 'bg-[#25D366]/20 text-[#25D366]'
                                : 'bg-slate-700/60 text-slate-300'
                            }`}
                          >
                            {p.enabled ? 'ON' : 'OFF'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteDraft(p.id);
                            }}
                            aria-label="Delete preset"
                            className="rounded-lg p-1 text-rose-400 hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Live Preview + Editor */}
          <div className="space-y-4 xl:col-span-7">
            {/* Preview Stage */}
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-[#25D366]" />
                  <h3 className="text-sm font-bold text-[#E9EDEF]">Live Preview Stage</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewTick((t) => t + 1)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#202C33] px-2.5 py-1 text-xs text-[#E9EDEF] hover:bg-[#2A3942]"
                >
                  <Play className="h-3.5 w-3.5 text-[#25D366]" />
                  Replay
                </button>
              </div>
              <div
                key={previewTick}
                className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl border border-[#2A3942] bg-[#0B141A]"
              >
                {editor.type === 'aurora_glow' && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: `radial-gradient(circle at 30% 40%, ${previewAccent}40, transparent 58%), radial-gradient(circle at 75% 60%, #0EA5E933, transparent 55%)`,
                      opacity: Number(editor.intensity ?? 0.6),
                      animation: `nxPreviewFloat ${Math.max(2500, previewDuration)}ms ease-in-out infinite`,
                    }}
                  />
                )}
                {(editor.type === 'snowfall' || editor.type === 'particles') &&
                  Array.from({ length: 14 }).map((_, i) => (
                    <span
                      key={i}
                      className="pointer-events-none absolute top-0 rounded-full"
                      style={{
                        left: `${(i * 7.5 + 4) % 96}%`,
                        width: editor.type === 'snowfall' ? '6px' : '4px',
                        height: editor.type === 'snowfall' ? '6px' : '4px',
                        backgroundColor: editor.type === 'snowfall' ? '#E2E8F0' : previewAccent,
                        animation: `nxPreviewSnow ${Math.max(1800, previewDuration / (1 + (i % 3) * 0.25))}ms linear ${(i % 5) * 0.35}s infinite`,
                      }}
                    />
                  ))}
                <div
                  className="relative z-10 w-64 rounded-2xl border p-4 shadow-xl"
                  style={{
                    borderColor: `${previewAccent}66`,
                    background:
                      editor.type === 'card_3d_tilt'
                        ? 'linear-gradient(135deg, #102A24 0%, #0B141A 100%)'
                        : '#111B21',
                    animation:
                      editor.type === 'nav_slide' || editor.type === 'page_transition'
                        ? `nxPreviewSlide ${previewDuration}ms ease-out ${editor.loop ? 'infinite alternate' : '1'}`
                        : editor.type === 'message_arrival'
                          ? `nxPreviewArrive ${previewDuration}ms ease-out ${editor.loop ? 'infinite alternate' : '1'}`
                          : editor.type === 'pulse_accent'
                            ? `nxPreviewPulse ${Math.max(1200, previewDuration)}ms ease-in-out infinite`
                            : editor.type === 'card_3d_tilt'
                              ? `nxPreviewCard3d ${Math.max(2400, previewDuration * 6)}ms ease-in-out infinite`
                              : undefined,
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold" style={{ color: previewAccent }}>
                      NEXUS PREVIEW
                    </span>
                    <span className="text-[#8696A0]">{editor.targetPage || 'global'}</span>
                  </div>
                  <div className="mt-2 text-sm font-semibold text-[#E9EDEF]">
                    {editor.name || 'Custom Animation'}
                  </div>
                  <div className="mt-1 text-[11px] text-[#8696A0]">
                    {previewDuration}ms effective • {editor.direction || 'up'} •{' '}
                    {Math.round(Number(editor.intensity ?? 0.6) * 100)}% intensity
                  </div>
                </div>
              </div>
            </div>

            {/* Editor Form */}
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <h3 className="mb-3 text-sm font-bold text-[#E9EDEF]">Animation Editor</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">Animation Name</span>
                  <input
                    value={editor.name || ''}
                    onChange={(e) => setEditor((p) => ({ ...p, name: e.target.value }))}
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                  />
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">Effect Type</span>
                  <select
                    value={editor.type || 'page_transition'}
                    onChange={(e) =>
                      setEditor((p) => ({ ...p, type: e.target.value as MotionEffectType }))
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                  >
                    {EFFECT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">Target Module</span>
                  <select
                    value={editor.targetPage || 'global'}
                    onChange={(e) =>
                      setEditor((p) => ({ ...p, targetPage: e.target.value as MotionTargetPage }))
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                  >
                    {TARGET_PAGES.map((pg) => (
                      <option key={pg.value} value={pg.value}>
                        {pg.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">Direction</span>
                  <select
                    value={editor.direction || 'up'}
                    onChange={(e) =>
                      setEditor((p) => ({
                        ...p,
                        direction: e.target.value as MotionPreset['direction'],
                      }))
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                  >
                    <option value="up">Up</option>
                    <option value="down">Down</option>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                    <option value="radial">Radial</option>
                  </select>
                </label>
                <label className="block text-xs sm:col-span-2">
                  <span className="mb-1 block text-[#8696A0]">Description</span>
                  <input
                    value={editor.description || ''}
                    onChange={(e) => setEditor((p) => ({ ...p, description: e.target.value }))}
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                  />
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">
                    Speed ({Number(editor.speed ?? 1).toFixed(2)}x)
                  </span>
                  <input
                    type="range"
                    min={0.3}
                    max={3}
                    step={0.05}
                    value={Number(editor.speed ?? 1)}
                    onChange={(e) => setEditor((p) => ({ ...p, speed: Number(e.target.value) }))}
                    className="w-full accent-[#25D366]"
                  />
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">
                    Duration ({Number(editor.durationMs ?? 280)}ms)
                  </span>
                  <input
                    type="range"
                    min={120}
                    max={12000}
                    step={20}
                    value={Number(editor.durationMs ?? 280)}
                    onChange={(e) =>
                      setEditor((p) => ({ ...p, durationMs: Number(e.target.value) }))
                    }
                    className="w-full accent-[#25D366]"
                  />
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">
                    Intensity ({Math.round(Number(editor.intensity ?? 0.6) * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={Number(editor.intensity ?? 0.6)}
                    onChange={(e) =>
                      setEditor((p) => ({ ...p, intensity: Number(e.target.value) }))
                    }
                    className="w-full accent-[#25D366]"
                  />
                </label>
                <label className="block text-xs">
                  <span className="mb-1 block text-[#8696A0]">Accent Color</span>
                  <input
                    type="color"
                    value={previewAccent}
                    onChange={(e) => setEditor((p) => ({ ...p, accentColor: e.target.value }))}
                    className="h-9 w-full cursor-pointer rounded-xl border border-[#2A3942] bg-[#0B141A] p-1"
                  />
                </label>
              </div>

              <div className="mt-3 flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(editor.loop)}
                    onChange={(e) => setEditor((p) => ({ ...p, loop: e.target.checked }))}
                    className="accent-[#25D366]"
                  />
                  Loop
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editor.enabled !== false}
                    onChange={(e) => setEditor((p) => ({ ...p, enabled: e.target.checked }))}
                    className="accent-[#25D366]"
                  />
                  Enabled
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editor.respectReducedMotion !== false}
                    onChange={(e) =>
                      setEditor((p) => ({ ...p, respectReducedMotion: e.target.checked }))
                    }
                    className="accent-[#25D366]"
                  />
                  Respect Reduced Motion
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editor.lowEndAutoReduce !== false}
                    onChange={(e) =>
                      setEditor((p) => ({ ...p, lowEndAutoReduce: e.target.checked }))
                    }
                    className="accent-[#25D366]"
                  />
                  Low-end Auto Reduce
                </label>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#2A3942] pt-3">
                <button
                  type="button"
                  onClick={() => void handleSaveDraft()}
                  disabled={busy || !canManage}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#202C33] px-3.5 py-2 text-xs font-semibold text-[#E9EDEF] hover:bg-[#2A3942] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5 text-[#25D366]" />
                  Save Draft
                </button>
                <input
                  value={publishNote}
                  onChange={(e) => setPublishNote(e.target.value)}
                  placeholder="Optional release note..."
                  className="min-w-[160px] flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                />
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={busy || !canManage}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A] hover:bg-[#1FD060] disabled:opacity-50"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  Apply &amp; Publish
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : activeTab === 'versions' ? (
        <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
          <h3 className="mb-3 text-sm font-bold text-[#E9EDEF]">Published Version History</h3>
          {versions.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#8696A0]">No published versions yet.</p>
          ) : (
            <div className="space-y-2.5">
              {versions.map((ver, idx) => (
                <div
                  key={ver.versionId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#E9EDEF]">{ver.label}</span>
                      {idx === 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#25D366]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#25D366]">
                          <CheckCircle2 className="h-3 w-3" /> Current
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#8696A0]">{ver.note}</p>
                    <p className="mt-0.5 text-[10px] text-[#667781]">
                      {ver.presets.length} presets • by {ver.publishedByEmail} •{' '}
                      {new Date(ver.publishedAtMs).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || !canManage}
                    onClick={() => void handleRollback(ver.versionId)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A3942] bg-[#202C33] px-3 py-1.5 text-xs font-medium text-[#E9EDEF] hover:bg-[#2A3942] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">
                NEXUS Unified Mail — Admin Status (Privacy-Preserving)
              </h3>
              <p className="text-xs text-[#8696A0]">
                Shows aggregate counts and integration readiness only. Private user inbox messages
                are never exposed to Admin.
              </p>
            </div>
          </div>
          {mailOverview ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
                <div className="text-[11px] text-[#8696A0]">Internal Accounts</div>
                <div className="mt-1 text-xl font-bold text-[#E9EDEF]">
                  {mailOverview.stats.totalAccounts}
                </div>
              </div>
              <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
                <div className="text-[11px] text-[#8696A0]">Total Messages</div>
                <div className="mt-1 text-xl font-bold text-[#25D366]">
                  {mailOverview.stats.totalMessages}
                </div>
              </div>
              <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
                <div className="text-[11px] text-[#8696A0]">Gmail OAuth</div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    mailOverview.stats.gmailConfigured ? 'text-[#25D366]' : 'text-amber-300'
                  }`}
                >
                  {mailOverview.stats.gmailConfigured ? 'Configured' : 'Needs OAuth Setup'}
                </div>
              </div>
              <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
                <div className="text-[11px] text-[#8696A0]">External SMTP</div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    mailOverview.stats.smtpConfigured ? 'text-[#25D366]' : 'text-amber-300'
                  }`}
                >
                  {mailOverview.stats.smtpConfigured ? 'Ready' : 'Needs SMTP Env Vars'}
                </div>
              </div>
              <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3 sm:col-span-2 lg:col-span-4 text-xs text-[#8696A0]">
                Verified domain:{' '}
                <span className="font-semibold text-[#E9EDEF]">
                  @{mailOverview.config.verifiedDomain}
                </span>{' '}
                • Max attachment: {mailOverview.config.maxAttachmentMb}MB • Rate limit:{' '}
                {mailOverview.config.rateLimitPerHour}/hr
              </div>
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-[#8696A0]">
              Unable to load mail overview stats.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
