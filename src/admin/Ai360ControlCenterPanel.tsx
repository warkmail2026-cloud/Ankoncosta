import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  Power,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  AdminAi360Overview,
  Ai360ModuleFlags,
  askAdminAi360Assistant,
  fetchAdminAi360Overview,
  setAdminAi360EmergencyShutdown,
  updateAdminAi360Config,
} from '../services/ai360Service';

const MODULE_LABELS: Array<{ key: keyof Ai360ModuleFlags; label: string }> = [
  { key: 'antiHarassment', label: 'Anti-Harassment' },
  { key: 'linkGuard', label: 'Link Guard' },
  { key: 'antiScam', label: 'Anti-Scam' },
  { key: 'antiSpam', label: 'Anti-Spam' },
  { key: 'fakeAccountDetection', label: 'Fake Account Detection' },
  { key: 'mediaModeration', label: 'Media Moderation' },
  { key: 'accountProtection', label: 'Account Protection' },
  { key: 'smartAssistant', label: 'Smart Assistant' },
  { key: 'translation', label: 'Live Translation' },
  { key: 'smartReply', label: 'Smart Reply' },
  { key: 'voiceTranscription', label: 'Voice Transcription' },
  { key: 'chatSummary', label: 'Chat Summary' },
  { key: 'appHealthMonitor', label: 'App Health Monitor' },
];

interface Props {
  isSuperAdmin: boolean;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

export const Ai360ControlCenterPanel: React.FC<Props> = ({ isSuperAdmin, onAuditLog }) => {
  const [data, setData] = useState<AdminAi360Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [assistantPrompt, setAssistantPrompt] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);

  const load = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setError('');
    try {
      setData(await fetchAdminAi360Overview());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI 360 Control Center.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isSuperAdmin) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200">
        Primary Super Admin access is required to manage AI 360 Controls.
      </div>
    );
  }

  const toggleModule = async (key: keyof Ai360ModuleFlags) => {
    if (!data) return;
    setSaving(true);
    setError('');
    try {
      const nextVal = !data.config.modules[key];
      const updated = await updateAdminAi360Config({
        modules: { ...data.config.modules, [key]: nextVal },
      });
      setData((prev) => (prev ? { ...prev, config: updated } : prev));
      setNotice(`${key} set to ${nextVal ? 'ENABLED' : 'DISABLED'}.`);
      await onAuditLog?.('ai360_toggle_module', key, String(nextVal));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update module.');
    } finally {
      setSaving(false);
    }
  };

  const setAllModules = async (enabled: boolean) => {
    if (!data) return;
    setSaving(true);
    setError('');
    try {
      const nextModules = Object.keys(data.config.modules).reduce(
        (acc, k) => {
          acc[k as keyof Ai360ModuleFlags] = enabled;
          return acc;
        },
        {} as Ai360ModuleFlags
      );
      const updated = await updateAdminAi360Config({ modules: nextModules });
      setData((prev) => (prev ? { ...prev, config: updated } : prev));
      setNotice(`All ${MODULE_LABELS.length} AI 360 modules ${enabled ? 'ENABLED' : 'DISABLED'}.`);
      await onAuditLog?.('ai360_toggle_all', 'AI_360', String(enabled));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update AI 360 modules.');
    } finally {
      setSaving(false);
    }
  };

  const handleEmergencyShutdown = async (enabled: boolean) => {
    setSaving(true);
    setError('');
    try {
      await setAdminAi360EmergencyShutdown(enabled);
      setNotice(
        enabled
          ? 'Emergency AI Shutdown ENABLED. Firebase Auth and basic chat remain online.'
          : 'AI 360 services restored.'
      );
      await onAuditLog?.('ai360_emergency_shutdown', 'AI_360', String(enabled));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Emergency toggle failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleAskAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssistantBusy(true);
    setError('');
    try {
      const res = await askAdminAi360Assistant(assistantPrompt);
      setAssistantReply(res.reply);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Admin Assistant unavailable.');
    } finally {
      setAssistantBusy(false);
    }
  };

  const shutdown = Boolean(data?.serviceHealth.emergencyShutdown);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-5">
        <div className="flex items-start gap-3">
          <div className={`flex h-10 w-10 items-center justify-center rounded-xl border ${shutdown ? 'border-rose-500/40 bg-rose-500/15 text-rose-300' : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'}`}>
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">NEXUS AI 360 Control Center</h2>
            <p className="text-xs text-slate-400">
              Live AI health metrics, 13 module controls, sensitivity settings, predictive risk indicators, and emergency AI shutdown.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleEmergencyShutdown(!shutdown)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              shutdown
                ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            {shutdown ? 'Restore AI 360' : 'Emergency AI Shutdown'}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200 hover:bg-white/10"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Live real service metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] text-slate-400">Gemini Provider</div>
          <div className={`mt-1 text-sm font-semibold ${data?.serviceHealth.geminiConfigured ? 'text-emerald-300' : 'text-amber-300'}`}>
            {data?.serviceHealth.geminiConfigured ? 'Configured' : 'Fallback Rules Mode'}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] text-slate-400">Guard Checks (Live)</div>
          <div className="mt-1 text-sm font-semibold text-white">{data?.usageMetrics.totalGuardChecks ?? 0}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] text-slate-400">Link Scans / Cache Hits</div>
          <div className="mt-1 text-sm font-semibold text-white">
            {data?.usageMetrics.totalLinkScans ?? 0} / {data?.usageMetrics.cacheHits ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] text-slate-400">Gemini Calls OK / Fail</div>
          <div className="mt-1 text-sm font-semibold text-white">
            {data?.usageMetrics.geminiCallsSucceeded ?? 0} / {data?.usageMetrics.geminiCallsFailed ?? 0}
          </div>
        </div>
      </div>

      {/* 13 Module Toggles */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">AI 360 Modules ({MODULE_LABELS.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void setAllModules(true)}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              Enable All
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void setAllModules(false)}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/10 disabled:opacity-50"
            >
              Disable All
            </button>
            <select
              value={data?.config.sensitivity || 'balanced'}
              disabled={saving}
              onChange={(e) =>
                void updateAdminAi360Config({ sensitivity: e.target.value as 'low' | 'balanced' | 'strict' }).then((cfg) =>
                  setData((prev) => (prev ? { ...prev, config: cfg } : prev))
                )
              }
              className="rounded-lg bg-slate-950 border border-white/15 px-3 py-1 text-xs text-white"
            >
              <option value="low">Sensitivity: Low</option>
              <option value="balanced">Sensitivity: Balanced</option>
              <option value="strict">Sensitivity: Strict</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {MODULE_LABELS.map((m) => {
            const on = Boolean(data?.config.modules[m.key]);
            return (
              <div
                key={m.key}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/40 px-3.5 py-2.5"
              >
                <span className="text-xs font-medium text-slate-200">{m.label}</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void toggleModule(m.key)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                    on
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/15 bg-white/5 text-slate-400'
                  }`}
                >
                  {on ? 'On' : 'Off'}
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-400 pt-1">
          Dedicated AI controls are also active under: <strong className="text-slate-200">AI API Management</strong> (primary engine &amp; fallback), <strong className="text-slate-200">Meta AI Friend</strong> (companion chat &amp; voice), <strong className="text-slate-200">Official Admin AI &amp; App Guide</strong>, <strong className="text-slate-200">NextGen Tools</strong> (daily limits &amp; translator/voice toggles), and <strong className="text-slate-200">AI Doctor</strong>.
        </p>
      </div>

      {/* Predictive Security Risk Indicators */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Activity className="h-4 w-4 text-amber-300" />
          Predictive Risk Indicators (Indicators Only, Not Confirmed Attacks)
        </div>
        {(data?.predictiveIndicators || []).length === 0 ? (
          <p className="text-xs text-slate-400">No elevated trend indicators detected in the past hour.</p>
        ) : (
          (data?.predictiveIndicators || []).map((ind) => (
            <div key={ind.id} className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-100">
              <div className="font-semibold flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5" />
                {ind.label}
              </div>
              <div className="mt-0.5 text-[11px] opacity-90">{ind.detail}</div>
            </div>
          ))
        )}
      </div>

      {/* Read-Only Admin AI Assistant */}
      <form onSubmit={(e) => void handleAskAssistant(e)} className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Sparkles className="h-4 w-4 text-cyan-300" />
          AI 360 Admin Assistant (Read-Only Analysis)
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={assistantPrompt}
            onChange={(e) => setAssistantPrompt(e.target.value)}
            placeholder="Ask to summarize safety trends, incidents, or recommended actions..."
            className="flex-1 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            disabled={assistantBusy}
            className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50"
          >
            {assistantBusy ? 'Analyzing...' : 'Analyze'}
          </button>
        </div>
        {assistantReply && (
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3.5 text-xs text-slate-200 whitespace-pre-wrap">
            {assistantReply}
          </div>
        )}
      </form>
    </div>
  );
};
