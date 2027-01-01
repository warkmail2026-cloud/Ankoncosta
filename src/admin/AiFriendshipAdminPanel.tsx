import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BellRing,
  Check,
  Clock,
  HeartHandshake,
  Loader2,
  Lock,
  MessageSquarePlus,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  AiFriendshipAdminConfig,
  AiFriendshipAggregateMetrics,
  AiFriendshipDiagnosticEntry,
  AiFriendshipFrequency,
  AiFriendshipTemplate,
  AiMessageStyle,
  DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG,
  DEFAULT_AI_FRIENDSHIP_METRICS,
} from '../types';
import {
  fetchAiFriendshipAdminOverview,
  saveAiFriendshipAdminConfig,
  triggerAiFriendshipSchedulerRun,
} from '../services/aiFriendshipService';

const STYLE_LABELS: Record<AiMessageStyle, { label: string; badgeClass: string }> = {
  friendly: { label: 'Friendly Check-in', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  happy: { label: 'Warm & Upbeat', badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30' },
  funny: { label: 'Light Humor', badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  sad: { label: 'Gentle Care', badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  lonely: { label: 'Warm Company', badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  unknown: { label: 'Neutral Welcome', badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
};

const ALL_STYLES: AiMessageStyle[] = ['friendly', 'happy', 'funny', 'sad', 'lonely', 'unknown'];

export const AiFriendshipAdminPanel: React.FC = () => {
  const [config, setConfig] = useState<AiFriendshipAdminConfig>(DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG);
  const [metrics, setMetrics] = useState<AiFriendshipAggregateMetrics>(DEFAULT_AI_FRIENDSHIP_METRICS);
  const [diagnostics, setDiagnostics] = useState<AiFriendshipDiagnosticEntry[]>([]);
  const [aggregateCounts, setAggregateCounts] = useState({
    totalUsersTracked: 0,
    aiFriendEnabledCount: 0,
    moodOptInCount: 0,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningSweep, setRunningSweep] = useState(false);
  const [banner, setBanner] = useState<{ msg: string; error?: boolean } | null>(null);
  const [sweepReport, setSweepReport] = useState<string | null>(null);

  // Add fallback template form state
  const [newTplStyle, setNewTplStyle] = useState<AiMessageStyle>('friendly');
  const [newTplLang, setNewTplLang] = useState<'bn' | 'en'>('bn');
  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplBody, setNewTplBody] = useState('');
  const [presetInput, setPresetInput] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAiFriendshipAdminOverview();
      setConfig(data.config);
      setMetrics(data.metrics);
      setDiagnostics(data.diagnostics || []);
      setAggregateCounts(
        data.aggregateCounts || {
          totalUsersTracked: 0,
          aiFriendEnabledCount: 0,
          moodOptInCount: 0,
        }
      );
      setPresetInput((data.config.inactivityPresetsDays || [1, 2, 3, 5, 7]).join(', '));
    } catch (err) {
      setBanner({
        msg: err instanceof Error ? err.message : 'Unable to load AI Friendship overview.',
        error: true,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    setSaving(true);
    setBanner(null);

    try {
      const parsedPresets = presetInput
        .split(',')
        .map((n) => Math.max(1, Math.min(90, Math.round(Number(n.trim())))))
        .filter((n) => Number.isFinite(n) && n >= 1);
      const uniquePresets = Array.from(new Set(parsedPresets)).sort((a, b) => a - b);

      const saved = await saveAiFriendshipAdminConfig({
        ...config,
        inactivityPresetsDays: uniquePresets.length > 0 ? uniquePresets : [1, 2, 3, 5, 7],
      });
      setConfig(saved);
      setPresetInput(saved.inactivityPresetsDays.join(', '));
      setBanner({ msg: 'AI Friendship & Miss You policy saved and synced live.' });
    } catch (err) {
      setBanner({
        msg: err instanceof Error ? err.message : 'Failed to save AI Friendship configuration.',
        error: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRunScheduler = async (dryRun: boolean) => {
    if (runningSweep) return;
    setRunningSweep(true);
    setSweepReport(null);
    setBanner(null);
    try {
      const res = await triggerAiFriendshipSchedulerRun(dryRun);
      setSweepReport(
        `${dryRun ? 'Dry-run preview' : 'Live sweep'} processed ${res.processedUsers} user(s): ${res.sentCount} ${dryRun ? 'eligible' : 'sent'}, ${res.deliveredCount} delivered, ${res.skippedCount} skipped, ${res.fallbackCount} template fallback(s), ${res.expiredTokensCleaned} expired token(s) cleaned.`
      );
      await loadOverview();
    } catch (err) {
      setBanner({
        msg: err instanceof Error ? err.message : 'Failed to trigger scheduler sweep.',
        error: true,
      });
    } finally {
      setRunningSweep(false);
    }
  };

  const toggleAllowedStyle = (style: AiMessageStyle) => {
    setConfig((prev) => {
      const exists = prev.allowedStyles.includes(style);
      const next = exists
        ? prev.allowedStyles.filter((s) => s !== style)
        : [...prev.allowedStyles, style];
      return {
        ...prev,
        allowedStyles: next.length > 0 ? next : ['friendly'],
      };
    });
  };

  const handleAddTemplate = () => {
    const title = newTplTitle.trim();
    const body = newTplBody.trim();
    if (!body) {
      setBanner({ msg: 'Enter a fallback message body before adding.', error: true });
      return;
    }
    const tpl: AiFriendshipTemplate = {
      id: `tpl_${Date.now().toString(36)}`,
      style: newTplStyle,
      language: newTplLang,
      title: title || (newTplLang === 'bn' ? 'NEXUS AI বন্ধু' : 'NEXUS AI Friend'),
      body,
      approved: true,
      enabled: true,
      updatedAtMs: Date.now(),
    };
    setConfig((prev) => ({
      ...prev,
      approvedTemplates: [tpl, ...prev.approvedTemplates],
    }));
    setNewTplTitle('');
    setNewTplBody('');
    setBanner({ msg: 'Template added to draft list. Click "Save Configuration" to publish.' });
  };

  const handleToggleTemplateActive = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      approvedTemplates: prev.approvedTemplates.map((t) =>
        t.id === id ? { ...t, enabled: !t.enabled, updatedAtMs: Date.now() } : t
      ),
    }));
  };

  const handleRemoveTemplate = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      approvedTemplates: prev.approvedTemplates.filter((t) => t.id !== id),
    }));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366]">
            <HeartHandshake className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-lg font-display font-bold text-white">
              NEXUS AI Friendship & Smart Miss You
            </h2>
            <p className="text-xs text-[#8696A0]">
              Privacy-first inactivity re-engagement, approved fallback templates & aggregate metrics
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunScheduler(true)}
            disabled={runningSweep || loading}
            className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-emerald-300 border border-emerald-500/25 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Dry-Run Preview</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunScheduler(false)}
            disabled={runningSweep || loading}
            className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1fbe5d] text-xs font-bold text-[#0B141A] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            {runningSweep ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>Run Sweep Now</span>
          </button>
        </div>
      </div>

      {/* Strict Privacy Barrier Notice */}
      <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 flex items-start gap-3">
        <Lock className="w-5 h-5 text-[#25D366] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
            Zero-Access Admin Privacy Barrier Active
          </p>
          <p className="text-xs text-[#AEBAC1] leading-relaxed">
            Private user conversations and personal AI mood profiles are strictly isolated by Firestore security rules
            and backend authorization. This dashboard displays only system configuration, aggregate integer counters,
            and sanitized error diagnostics — never user chats, identities, or personal moods.
          </p>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-medium flex items-center gap-2 border ${
            banner.error
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
          }`}
        >
          {banner.error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
          <span>{banner.msg}</span>
        </div>
      )}

      {sweepReport && (
        <div className="px-4 py-3 rounded-xl bg-teal-500/10 border border-teal-500/30 text-xs text-teal-200 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-teal-300 shrink-0" />
          <span>{sweepReport}</span>
        </div>
      )}

      {/* Aggregate Telemetry Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-3.5">
          <div className="flex items-center justify-between text-[#8696A0] text-[11px] font-medium">
            <span>Tracked / Opt-in</span>
            <Users className="w-3.5 h-3.5 text-[#25D366]" />
          </div>
          <p className="text-lg font-bold text-white mt-1">
            {aggregateCounts.totalUsersTracked}
            <span className="text-xs font-normal text-[#8696A0] ml-1.5">
              ({aggregateCounts.moodOptInCount} mood)
            </span>
          </p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-3.5">
          <div className="flex items-center justify-between text-[#8696A0] text-[11px] font-medium">
            <span>Notifications Sent</span>
            <BellRing className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-bold text-white mt-1">{metrics.sentTotal}</p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-3.5">
          <div className="flex items-center justify-between text-[#8696A0] text-[11px] font-medium">
            <span>Push Delivered</span>
            <Check className="w-3.5 h-3.5 text-teal-400" />
          </div>
          <p className="text-lg font-bold text-white mt-1">{metrics.deliveredTotal}</p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-3.5">
          <div className="flex items-center justify-between text-[#8696A0] text-[11px] font-medium">
            <span>Opened / Returned</span>
            <HeartHandshake className="w-3.5 h-3.5 text-[#25D366]" />
          </div>
          <p className="text-lg font-bold text-white mt-1">
            {metrics.clickedTotal} / {metrics.returnedUsersTotal}
          </p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-3.5">
          <div className="flex items-center justify-between text-[#8696A0] text-[11px] font-medium">
            <span>AI vs Fallback</span>
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <p className="text-lg font-bold text-white mt-1">
            {metrics.aiGeneratedTotal} / {metrics.templateFallbackTotal}
          </p>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-3.5">
          <div className="flex items-center justify-between text-[#8696A0] text-[11px] font-medium">
            <span>Tokens Pruned</span>
            <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-lg font-bold text-white mt-1">{metrics.expiredTokensCleanedTotal}</p>
        </div>
      </div>

      {/* Main Policy Form */}
      <form onSubmit={handleSave} className="space-y-4">
        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Sliders className="w-4 h-4 text-[#25D366]" />
            <span>System & Privacy Policy Controls</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0B141A] border border-white/[0.06] cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-white">Master AI Friendship System</p>
                <p className="text-[11px] text-[#8696A0]">
                  Enable background inactivity re-engagement notifications globally
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="w-4 h-4 accent-[#25D366]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0B141A] border border-white/[0.06] cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-white">Allow Opt-In Mood Personalization</p>
                <p className="text-[11px] text-[#8696A0]">
                  Always OFF by default per user; disabling forces generic friendly messages
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.moodAnalysisAllowed}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, moodAnalysisAllowed: e.target.checked }))
                }
                className="w-4 h-4 accent-[#25D366]"
              />
            </label>
          </div>

          {/* Timing, Frequency, Caps */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Inactivity Presets (days)
              </label>
              <input
                type="text"
                value={presetInput}
                onChange={(e) => setPresetInput(e.target.value)}
                placeholder="1, 2, 3, 5, 7"
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Default Inactivity Days
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={config.defaultInactivityDays}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    defaultInactivityDays: Math.max(1, Math.min(90, Number(e.target.value) || 2)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Default Frequency
              </label>
              <select
                value={config.defaultFrequency}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    defaultFrequency: e.target.value as AiFriendshipFrequency,
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              >
                <option value="daily_if_inactive">Daily if inactive (Respects cooldown)</option>
                <option value="every_2_days">Every 2 days</option>
                <option value="every_3_days">Every 3 days</option>
                <option value="once_per_inactivity">Once per absence streak</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Cooldown Hours Between Sends
              </label>
              <input
                type="number"
                min={6}
                max={168}
                value={config.minHoursBetweenNotifications}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    minHoursBetweenNotifications: Math.max(6, Math.min(168, Number(e.target.value) || 24)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Daily Max / User
              </label>
              <input
                type="number"
                min={1}
                max={5}
                value={config.dailyNotificationLimitPerUser}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    dailyNotificationLimitPerUser: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Max Sends / Single Absence
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={config.maxPerInactivityStreak}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    maxPerInactivityStreak: Math.max(1, Math.min(10, Number(e.target.value) || 2)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Custom Range Min / Max (days)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={config.minCustomDays}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      minCustomDays: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                    }))
                  }
                  className="w-1/2 h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={config.maxCustomDays}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      maxCustomDays: Math.max(prev.minCustomDays, Math.min(90, Number(e.target.value) || 30)),
                    }))
                  }
                  className="w-1/2 h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">
                Global Quiet Hours (0–23h)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={config.globalQuietStartHour}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      globalQuietStartHour: Math.max(0, Math.min(23, Number(e.target.value) || 22)),
                    }))
                  }
                  aria-label="Global quiet start hour"
                  className="w-1/2 h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={config.globalQuietEndHour}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      globalQuietEndHour: Math.max(0, Math.min(23, Number(e.target.value) || 8)),
                    }))
                  }
                  aria-label="Global quiet end hour"
                  className="w-1/2 h-10 px-3 rounded-xl bg-[#0B141A] border border-white/[0.08] text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#E9EDEF] cursor-pointer">
              <input
                type="checkbox"
                checked={config.globalQuietHoursEnabled}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, globalQuietHoursEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-[#25D366]"
              />
              <Moon className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Enforce Global Quiet Hours Window ({config.globalQuietStartHour}:00 – {config.globalQuietEndHour}:00)</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-[#E9EDEF] cursor-pointer">
              <input
                type="checkbox"
                checked={config.allowCustomInactivityDays}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, allowCustomInactivityDays: e.target.checked }))
                }
                className="w-4 h-4 accent-[#25D366]"
              />
              <Clock className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Allow users to pick custom inactivity days</span>
            </label>
          </div>

          {/* Allowed Styles */}
          <div className="pt-2 border-t border-white/[0.06]">
            <p className="text-xs font-semibold text-white mb-2">Allowed Re-engagement Styles</p>
            <div className="flex flex-wrap gap-2">
              {ALL_STYLES.map((st) => {
                const active = config.allowedStyles.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => toggleAllowedStyle(st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? STYLE_LABELS[st].badgeClass
                        : 'bg-[#0B141A] text-[#8696A0] border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {STYLE_LABELS[st].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1fbe5d] text-xs font-bold text-[#0B141A] inline-flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{saving ? 'Saving Policy…' : 'Save Configuration'}</span>
            </button>
          </div>
        </div>

        {/* Approved Fallback Templates */}
        <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <MessageSquarePlus className="w-4 h-4 text-[#25D366]" />
              <span>Approved AI Fallback Templates ({config.approvedTemplates.length})</span>
            </div>
            <span className="text-[11px] text-[#8696A0]">
              Used seamlessly if Gemini AI hits quota or transient network failure
            </span>
          </div>

          {/* Add new template row */}
          <div className="rounded-xl bg-[#0B141A] border border-white/[0.06] p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                value={newTplStyle}
                onChange={(e) => setNewTplStyle(e.target.value as AiMessageStyle)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-white/[0.08] text-xs text-white"
              >
                {ALL_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {STYLE_LABELS[st].label}
                  </option>
                ))}
              </select>
              <select
                value={newTplLang}
                onChange={(e) => setNewTplLang(e.target.value as 'bn' | 'en')}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-white/[0.08] text-xs text-white"
              >
                <option value="bn">বাংলা (Bengali)</option>
                <option value="en">English</option>
              </select>
              <input
                type="text"
                value={newTplTitle}
                onChange={(e) => setNewTplTitle(e.target.value)}
                placeholder="Title (optional)"
                className="sm:col-span-2 h-9 px-3 rounded-lg bg-[#111B21] border border-white/[0.08] text-xs text-white"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newTplBody}
                onChange={(e) => setNewTplBody(e.target.value)}
                placeholder="Warm, non-intrusive fallback notification message..."
                className="flex-1 h-9 px-3 rounded-lg bg-[#111B21] border border-white/[0.08] text-xs text-white"
              />
              <button
                type="button"
                onClick={handleAddTemplate}
                className="px-4 h-9 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/30 text-xs font-semibold text-[#25D366] inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Template</span>
              </button>
            </div>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
            {config.approvedTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-xl bg-[#0B141A] border border-white/[0.06] p-3 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${STYLE_LABELS[tpl.style].badgeClass}`}
                    >
                      {STYLE_LABELS[tpl.style].label}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white/[0.06] text-[#AEBAC1]">
                      {tpl.language === 'bn' ? 'বাংলা' : 'EN'}
                    </span>
                    <span className="text-xs font-semibold text-white truncate">{tpl.title}</span>
                  </div>
                  <p className="text-xs text-[#AEBAC1] leading-relaxed">{tpl.body}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleTemplateActive(tpl.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                      tpl.enabled
                        ? 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/30'
                        : 'bg-white/[0.04] text-[#8696A0] border-white/[0.08]'
                    }`}
                  >
                    {tpl.enabled ? 'Active' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveTemplate(tpl.id)}
                    aria-label="Delete template"
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </form>

      {/* Sanitized System & AI Error Diagnostics */}
      <div className="rounded-2xl bg-[#111B21] border border-white/[0.06] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Activity className="w-4 h-4 text-[#25D366]" />
            <span>Sanitized AI & Scheduler Diagnostics</span>
          </div>
          <span className="text-[11px] text-[#8696A0]">
            AI failures logged: {metrics.aiFailureCount}
          </span>
        </div>
        {diagnostics.length === 0 ? (
          <p className="text-xs text-[#8696A0]">
            No errors or fallback diagnostics logged recently.
          </p>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
            {diagnostics.map((d) => (
              <div
                key={d.id}
                className="rounded-xl bg-[#0B141A] border border-white/[0.06] px-3 py-2 flex items-start justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <span
                    className={`font-mono text-[10px] font-bold mr-2 ${
                      d.level === 'error'
                        ? 'text-rose-400'
                        : d.level === 'warn'
                          ? 'text-amber-400'
                          : 'text-[#25D366]'
                    }`}
                  >
                    [{d.code}]
                  </span>
                  <span className="text-[#E9EDEF]">{d.message}</span>
                </div>
                <span className="text-[10px] text-[#8696A0] shrink-0">
                  {new Date(d.createdAtMs).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
