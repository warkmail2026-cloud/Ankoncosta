import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  FlaskConical,
  Flag,
  Globe,
  Loader2,
  MessageCircle,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  addAdminBannedSmsRules,
  AdminAi360Overview,
  AdminSupportChatThread,
  clearAdminAi360Restriction,
  clearAdminAiErrorLogs,
  deleteAdminBannedSmsRule,
  dismissAdminUserWarning,
  evaluateAdminAccountRisk,
  fetchAdminAi360Overview,
  fetchAdminSupportChats,
  HarassmentAnalysisResult,
  issueAdminUserWarning,
  manualAdminSuspendUser,
  replyAdminSupportChat,
  resolveAdminAi360Appeal,
  resolveAdminAi360Incident,
  resolveAdminAi360Report,
  runAdminHarassmentAiTest,
  updateAdminAi360Config,
  updateAdminAi360Domain,
  updateAdminAi360Restriction,
} from '../services/ai360Service';

interface Props {
  isSuperAdmin: boolean;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

export const Ai360SafetyModerationPanel: React.FC<Props> = ({ isSuperAdmin, onAuditLog }) => {
  const [data, setData] = useState<AdminAi360Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [domainListType, setDomainListType] = useState<'trusted' | 'blocked'>('blocked');
  const [domainInput, setDomainInput] = useState('');
  const [riskUid, setRiskUid] = useState('');
  const [riskResult, setRiskResult] = useState<{
    uid: string;
    riskScore: number;
    level: string;
    recommendation: string;
    indicators: string[];
  } | null>(null);
  const [bannedPhrasesInput, setBannedPhrasesInput] = useState('');
  const [bannedMatchMode, setBannedMatchMode] = useState<'contains' | 'exact'>('contains');
  const [bannedAction, setBannedAction] = useState<'temp_suspend' | 'permanent_suspend'>('temp_suspend');
  const [bannedDurationMin, setBannedDurationMin] = useState(1440);
  const [bannedNote, setBannedNote] = useState('');
  const [bannedAllowAppeal, setBannedAllowAppeal] = useState(true);
  const [bannedBusy, setBannedBusy] = useState(false);
  const [appealNotes, setAppealNotes] = useState<Record<string, string>>({});
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});
  const [cfgSaving, setCfgSaving] = useState(false);
  const [testText, setTestText] = useState('');
  const [testContext, setTestContext] = useState('');
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<HarassmentAnalysisResult | null>(null);
  const [warnUid, setWarnUid] = useState('');
  const [warnReason, setWarnReason] = useState('');
  const [warnPreview, setWarnPreview] = useState('');
  const [warnBusy, setWarnBusy] = useState(false);
  const [supportThreads, setSupportThreads] = useState<AdminSupportChatThread[]>([]);
  const [supportReplyDrafts, setSupportReplyDrafts] = useState<Record<string, string>>({});
  const [supportReplyBusy, setSupportReplyBusy] = useState<Record<string, boolean>>({});
  const [openChatUid, setOpenChatUid] = useState<string | null>(null);
  const [manualUid, setManualUid] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualHours, setManualHours] = useState(24);
  const [manualPermanent, setManualPermanent] = useState(false);
  const [manualReason, setManualReason] = useState('');
  const [manualSms, setManualSms] = useState('');
  const [manualAllowAppeal, setManualAllowAppeal] = useState(true);
  const [manualBusy, setManualBusy] = useState(false);

  const load = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setError('');
    try {
      const [overview, threads] = await Promise.all([
        fetchAdminAi360Overview(),
        fetchAdminSupportChats().catch(() => [] as AdminSupportChatThread[]),
      ]);
      setData(overview);
      setSupportThreads(threads);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI Safety & Moderation.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  const handleSendSupportReply = async (uid: string) => {
    const draft = (supportReplyDrafts[uid] || '').trim();
    if (!draft) return;
    setSupportReplyBusy((prev) => ({ ...prev, [uid]: true }));
    setError('');
    try {
      const updated = await replyAdminSupportChat(uid, draft);
      setSupportReplyDrafts((prev) => ({ ...prev, [uid]: '' }));
      setSupportThreads((prev) => {
        const exists = prev.some((t) => t.uid === uid);
        if (!exists) return [{ uid, messages: updated }, ...prev];
        return prev.map((t) => (t.uid === uid ? { ...t, messages: updated } : t));
      });
      setNotice(`Reply sent to user ${uid.slice(0, 10)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSupportReplyBusy((prev) => ({ ...prev, [uid]: false }));
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  if (!isSuperAdmin) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200">
        Primary Super Admin verification is required to review AI Safety & Moderation records.
      </div>
    );
  }

  const handleDomainUpdate = async (action: 'add' | 'remove', domain: string, list = domainListType) => {
    if (!domain.trim()) return;
    setError('');
    try {
      await updateAdminAi360Domain({ list, action, domain: domain.trim() });
      setDomainInput('');
      setNotice(`Updated ${list} domains (${action}: ${domain.trim()}).`);
      await onAuditLog?.(`ai360_domain_${action}`, domain.trim(), `List: ${list}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Domain update failed.');
    }
  };

  const handleRiskCheck = async () => {
    if (!riskUid.trim()) return;
    setError('');
    try {
      setRiskResult(await evaluateAdminAccountRisk(riskUid.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Risk check failed.');
    }
  };

  const handleAddBannedRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannedPhrasesInput.trim()) return;
    setBannedBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await addAdminBannedSmsRules({
        phrases: bannedPhrasesInput.trim(),
        matchMode: bannedMatchMode,
        action: bannedAction,
        durationMinutes: bannedDurationMin,
        severity: bannedAction === 'permanent_suspend' ? 'critical' : 'high',
        note: bannedNote.trim() || undefined,
        allowAppeal: bannedAllowAppeal,
      });
      setBannedPhrasesInput('');
      setBannedNote('');
      setNotice(`Added ${res.added.length} auto-suspend SMS rule(s).`);
      await onAuditLog?.(
        'ai360_add_banned_sms_rules',
        `${res.added.length} rule(s)`,
        res.added.map((r) => r.phrase).join(', ')
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save banned SMS rules.');
    } finally {
      setBannedBusy(false);
    }
  };

  const handleDeleteBannedRule = async (id: string, phrase: string) => {
    setError('');
    try {
      await deleteAdminBannedSmsRule(id);
      setNotice(`Removed banned SMS rule: "${phrase}"`);
      await onAuditLog?.('ai360_delete_banned_sms_rule', phrase, 'Removed trigger rule');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove rule.');
    }
  };

  const formatDurationLabel = (mins: number) => {
    if (mins >= 1440 && mins % 1440 === 0) return `${mins / 1440}d`;
    if (mins >= 60 && mins % 60 === 0) return `${mins / 60}h`;
    return `${mins}m`;
  };

  const handleSaveAiConfig = async (patch: Parameters<typeof updateAdminAi360Config>[0], label: string) => {
    setCfgSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await updateAdminAi360Config(patch);
      setData((prev) => (prev ? { ...prev, config: updated } : prev));
      setNotice(`Saved: ${label}`);
      await onAuditLog?.('harassment_ai2_config', 'AI_SystemConfig', label);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Harassment AI setting.');
    } finally {
      setCfgSaving(false);
    }
  };

  const handleRunLiveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testText.trim()) return;
    setTestBusy(true);
    setError('');
    setTestResult(null);
    try {
      const res = await runAdminHarassmentAiTest({
        text: testText.trim(),
        contextText: testContext.trim() || undefined,
        sensitivity: data?.config.sensitivity || 'balanced',
      });
      setTestResult(res);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Live AI test failed.');
    } finally {
      setTestBusy(false);
    }
  };

  const handleIssueWarning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warnUid.trim() || !warnReason.trim()) return;
    setWarnBusy(true);
    setError('');
    try {
      await issueAdminUserWarning({
        uid: warnUid.trim(),
        category: 'harassment',
        reason: warnReason.trim(),
        messagePreview: warnPreview.trim() || undefined,
      });
      setWarnUid('');
      setWarnReason('');
      setWarnPreview('');
      setNotice('Manual warning issued and logged.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue warning.');
    } finally {
      setWarnBusy(false);
    }
  };

  const handleManualSuspend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUid.trim()) return;
    setManualBusy(true);
    setError('');
    try {
      await manualAdminSuspendUser({
        uid: manualUid.trim(),
        userEmail: manualEmail.trim() || undefined,
        permanent: manualPermanent,
        durationHours: manualPermanent ? undefined : manualHours,
        reason: manualReason.trim() || undefined,
        offendingMessage: manualSms.trim() || undefined,
        allowAppeal: manualAllowAppeal,
      });
      setManualUid('');
      setManualEmail('');
      setManualReason('');
      setManualSms('');
      setNotice(
        manualPermanent
          ? 'User permanently banned and synced across all devices.'
          : `User suspended for ${manualHours} hour(s) and synced across all devices.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual suspension failed.');
    } finally {
      setManualBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">AI Safety & Moderation (AI 360)</h2>
            <p className="text-xs text-slate-400">
              Anti-harassment (EN/BN/Banglish), Link Guard scans, scam/spam flags, restrictions, appeals, domain lists, and immutable audit trail.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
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

      {/* Metrics Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'AI Analyzed', value: data?.harassmentStats?.totalAnalyzed ?? 0 },
          { label: 'AI Flagged', value: data?.harassmentStats?.flagged ?? 0 },
          { label: 'Jokes Cleared', value: data?.harassmentStats?.benignJokesCleared ?? 0 },
          { label: 'Open Reports', value: data?.harassmentStats?.openReports ?? 0 },
          { label: 'Active Warnings', value: data?.harassmentStats?.activeWarnings ?? 0 },
          { label: 'Active Suspensions', value: data?.restrictions.length ?? 0 },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
            <div className="text-[11px] text-slate-400">{card.label}</div>
            <div className="mt-1 text-lg font-bold text-white">{card.value}</div>
          </div>
        ))}
      </div>

      {/* Harassment AI 2.0 Controls & Live Service Health */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-cyan-500/25 bg-slate-900/70 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-cyan-300" />
            Harassment AI 2.0 Controls
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <button
              type="button"
              disabled={cfgSaving || !data}
              onClick={() =>
                data &&
                void handleSaveAiConfig(
                  { modules: { ...data.config.modules, antiHarassment: !data.config.modules.antiHarassment } },
                  `Harassment AI ${!data.config.modules.antiHarassment ? 'ON' : 'OFF'}`
                )
              }
              className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 font-semibold disabled:opacity-50 ${
                data?.config.modules.antiHarassment
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-slate-300'
              }`}
            >
              <span>Harassment AI</span>
              <span>{data?.config.modules.antiHarassment ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              disabled={cfgSaving || !data}
              onClick={() =>
                data &&
                void handleSaveAiConfig(
                  { autoAnalysisEnabled: !data.config.autoAnalysisEnabled },
                  `Auto Analysis ${!data.config.autoAnalysisEnabled ? 'ON' : 'OFF'}`
                )
              }
              className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 font-semibold disabled:opacity-50 ${
                data?.config.autoAnalysisEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-slate-300'
              }`}
            >
              <span>Auto Analysis</span>
              <span>{data?.config.autoAnalysisEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Detection Sensitivity</span>
              <select
                value={data?.config.sensitivity || 'balanced'}
                disabled={cfgSaving || !data}
                onChange={(e) =>
                  void handleSaveAiConfig(
                    { sensitivity: e.target.value as 'low' | 'balanced' | 'strict' },
                    `Sensitivity: ${e.target.value}`
                  )
                }
                className="w-full h-9 rounded-lg bg-slate-950 border border-white/15 px-2.5 text-xs text-white"
              >
                <option value="low">Low (Clear abuse only)</option>
                <option value="balanced">Balanced (Context + Jokes)</option>
                <option value="strict">Strict (Cautious insults)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Auto-Cooldown Min Confidence (%)</span>
              <select
                value={data?.config.autoPunishMinConfidence ?? 92}
                disabled={cfgSaving || !data}
                onChange={(e) =>
                  void handleSaveAiConfig(
                    { autoPunishMinConfidence: Number(e.target.value) },
                    `Min confidence: ${e.target.value}%`
                  )
                }
                className="w-full h-9 rounded-lg bg-slate-950 border border-white/15 px-2.5 text-xs text-white"
              >
                <option value={85}>85% (Higher caution)</option>
                <option value={90}>90%</option>
                <option value={92}>92% (Recommended)</option>
                <option value={95}>95% (Very strict)</option>
                <option value={98}>98% (Extreme only)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Daily Warnings Before Suspension</span>
              <select
                value={data?.config.autoRestrictRepeatCount ?? 3}
                disabled={cfgSaving || !data}
                onChange={(e) =>
                  void handleSaveAiConfig(
                    { autoRestrictRepeatCount: Number(e.target.value) },
                    `Warning limit: ${e.target.value} (next violation suspends)`
                  )
                }
                className="w-full h-9 rounded-lg bg-slate-950 border border-white/15 px-2.5 text-xs text-white"
              >
                <option value={2}>2 warnings (3rd suspends)</option>
                <option value={3}>3 warnings (4th suspends — Default)</option>
                <option value={4}>4 warnings (5th suspends)</option>
                <option value={5}>5 warnings (6th suspends)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Auto-Suspension Duration</span>
              <select
                value={data?.config.defaultSuspensionHours ?? 24}
                disabled={cfgSaving || !data}
                onChange={(e) =>
                  void handleSaveAiConfig(
                    { defaultSuspensionHours: Number(e.target.value) },
                    `Suspension duration: ${e.target.value} hour(s)`
                  )
                }
                className="w-full h-9 rounded-lg bg-slate-950 border border-white/15 px-2.5 text-xs text-white"
              >
                <option value={6}>6 Hours</option>
                <option value={12}>12 Hours</option>
                <option value={24}>24 Hours (Default)</option>
                <option value={48}>48 Hours</option>
                <option value={72}>72 Hours (3 Days)</option>
                <option value={168}>168 Hours (7 Days)</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={data?.config.autoPunishHighConfidenceOnly !== false}
              disabled={cfgSaving || !data}
              onChange={(e) =>
                void handleSaveAiConfig(
                  { autoPunishHighConfidenceOnly: e.target.checked },
                  `High-confidence punish only: ${e.target.checked ? 'ON' : 'OFF'}`
                )
              }
              className="accent-cyan-500"
            />
            Never auto-punish uncertain predictions (warn &amp; queue for Admin review instead)
          </label>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Activity className="h-4 w-4 text-emerald-300" />
            AI Service Health &amp; Language Stats
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
              <div className="text-[10px] text-slate-400">Gemini API Key</div>
              <div className={`mt-0.5 font-semibold ${data?.serviceHealth.geminiConfigured ? 'text-emerald-300' : 'text-rose-300'}`}>
                {data?.serviceHealth.geminiConfigured ? 'Connected (Server)' : 'Missing GEMINI_API_KEY'}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
              <div className="text-[10px] text-slate-400">Active Model</div>
              <div className="mt-0.5 font-mono text-[11px] text-cyan-200 truncate">
                {data?.serviceHealth.activeModel || 'gemini-3.5-flash-lite'}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
              <div className="text-[10px] text-slate-400">Gemini Calls OK / Fail</div>
              <div className="mt-0.5 font-semibold text-white">
                {data?.usageMetrics.geminiCallsSucceeded ?? 0} / {data?.usageMetrics.geminiCallsFailed ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
              <div className="text-[10px] text-slate-400">Cache Hits / Unavailable</div>
              <div className="mt-0.5 font-semibold text-white">
                {data?.harassmentStats?.cacheHits ?? 0} / {data?.harassmentStats?.aiUnavailable ?? 0}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] text-slate-300">
            {(['bn', 'banglish', 'en', 'mixed'] as const).map((lang) => (
              <span key={lang} className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 uppercase font-mono">
                {lang}: {data?.harassmentStats?.byLanguage?.[lang] ?? 0}
              </span>
            ))}
          </div>
          <div className="text-[11px] text-slate-400">
            Last success:{' '}
            {data?.serviceHealth.lastSuccessfulAiCallMs
              ? new Date(data.serviceHealth.lastSuccessfulAiCallMs).toLocaleString()
              : 'No live call yet in this runtime'}
          </div>
          {data?.serviceHealth.lastAiError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200 break-words">
              Last AI error: {data.serviceHealth.lastAiError}
            </div>
          )}
        </div>
      </div>

      {/* Live Real AI Detection Tester */}
      <form onSubmit={(e) => void handleRunLiveTest(e)} className="rounded-2xl border border-indigo-500/25 bg-slate-900/70 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <FlaskConical className="h-4 w-4 text-indigo-300" />
          Live Real AI Test Console (Bangla / Banglish / English / Context)
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            placeholder="Target message to analyze with live Gemini AI..."
            className="h-9 rounded-lg bg-slate-950 border border-white/15 px-3 text-xs text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            value={testContext}
            onChange={(e) => setTestContext(e.target.value)}
            placeholder="Optional prior conversation context (e.g. Haha nice game bro)"
            className="h-9 rounded-lg bg-slate-950 border border-white/15 px-3 text-xs text-white placeholder:text-slate-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={testBusy || !testText.trim()}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {testBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
            Run Real AI Analysis
          </button>
          <span className="text-[11px] text-slate-400">
            Calls live backend Gemini API (bypasses cache, never auto-punishes).
          </span>
        </div>
        {testResult && (
          <div className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
            testResult.detectionSource === 'ai_unavailable'
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-100'
              : testResult.flagged
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-100'
                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              <span className="uppercase">
                {testResult.detectionSource === 'ai_unavailable'
                  ? 'AI UNAVAILABLE'
                  : testResult.flagged
                    ? `FLAGGED · ${testResult.category} · ${testResult.severity}`
                    : testResult.isFriendlyJokeOrBenign
                      ? 'CLEAN / FRIENDLY BANTER'
                      : 'CLEAN'}
                {' '}({testResult.confidence}%)
              </span>
              <span className="font-mono text-[10px] opacity-80">
                {testResult.language.toUpperCase()} · {testResult.modelUsed} · {testResult.latencyMs}ms · {testResult.detectionSource}
              </span>
            </div>
            <div>{testResult.explanation}</div>
            <div className="text-[11px] opacity-85">
              Context: {testResult.contextAssessment} · Suggested action: <span className="font-mono">{testResult.suggestedAction}</span>
            </div>
          </div>
        )}
      </form>

      {/* Auto-Suspend Banned SMS Rules */}
      <div className="rounded-2xl border border-rose-500/25 bg-slate-900/70 p-5 space-y-4">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300">
            <Ban className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Auto-Suspend Banned SMS Rules</h3>
            <p className="text-[11px] text-slate-400">
              Add words or phrases (English, Bangla, or Banglish). Any user who sends a matching SMS will be automatically suspended (timed or permanent) and shown the exact message that caused their block.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleAddBannedRules(e)} className="space-y-3 rounded-xl border border-white/10 bg-slate-950/50 p-4">
          <textarea
            value={bannedPhrasesInput}
            onChange={(e) => setBannedPhrasesInput(e.target.value)}
            rows={2}
            placeholder="Enter banned word/phrase(s) — separate multiple with commas or new lines..."
            className="w-full rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-400"
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <select
              value={bannedMatchMode}
              onChange={(e) => setBannedMatchMode(e.target.value as 'contains' | 'exact')}
              className="h-9 rounded-lg bg-slate-900 border border-white/15 px-2.5 text-xs text-white"
            >
              <option value="contains">Contains Phrase</option>
              <option value="exact">Exact Message Match</option>
            </select>
            <select
              value={bannedAction}
              onChange={(e) => setBannedAction(e.target.value as 'temp_suspend' | 'permanent_suspend')}
              className="h-9 rounded-lg bg-slate-900 border border-white/15 px-2.5 text-xs text-white"
            >
              <option value="temp_suspend">Timed Suspension</option>
              <option value="permanent_suspend">Permanent Suspension</option>
            </select>
            {bannedAction === 'temp_suspend' ? (
              <select
                value={bannedDurationMin}
                onChange={(e) => setBannedDurationMin(Number(e.target.value))}
                className="h-9 rounded-lg bg-slate-900 border border-white/15 px-2.5 text-xs text-white"
              >
                <option value={15}>15 Minutes</option>
                <option value={60}>1 Hour</option>
                <option value={360}>6 Hours</option>
                <option value={1440}>24 Hours (1 Day)</option>
                <option value={4320}>3 Days</option>
                <option value={10080}>7 Days</option>
                <option value={43200}>30 Days</option>
              </select>
            ) : (
              <div className="h-9 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 flex items-center text-[11px] font-semibold text-rose-200">
                No Auto-Expiry
              </div>
            )}
            <label className="h-9 rounded-lg bg-slate-900 border border-white/15 px-2.5 flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={bannedAllowAppeal}
                onChange={(e) => setBannedAllowAppeal(e.target.checked)}
                className="accent-emerald-500"
              />
              Allow Appeal
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={bannedNote}
              onChange={(e) => setBannedNote(e.target.value)}
              placeholder="Optional custom reason shown to suspended user..."
              className="flex-1 min-w-[200px] h-9 rounded-lg bg-slate-900 border border-white/15 px-3 text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={bannedBusy || !bannedPhrasesInput.trim()}
              className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {bannedBusy ? 'Saving...' : 'Add Rule(s)'}
            </button>
          </div>
        </form>

        {(data?.config.bannedSmsRules || []).length === 0 ? (
          <p className="text-xs text-slate-400">No banned SMS rules configured yet.</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {(data?.config.bannedSmsRules || []).map((rule) => (
              <div
                key={rule.id}
                className="rounded-xl border border-white/10 bg-slate-950/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white break-words">&ldquo;{rule.phrase}&rdquo;</span>
                    <span
                      className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                        rule.action === 'permanent_suspend'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {rule.action === 'permanent_suspend'
                        ? 'PERMANENT'
                        : `TEMP ${formatDurationLabel(rule.durationMinutes)}`}
                    </span>
                    <span className="text-[10px] text-slate-400 uppercase">{rule.matchMode}</span>
                    {!rule.allowAppeal && (
                      <span className="text-[10px] text-rose-300/90">No Appeal</span>
                    )}
                  </div>
                  {rule.note && <div className="text-[11px] text-slate-400">{rule.note}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteBannedRule(rule.id, rule.phrase)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 transition-colors"
                  title="Remove rule"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Incidents */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white">Moderation Incidents</h3>
        {(data?.incidents || []).length === 0 ? (
          <p className="text-xs text-slate-400">No moderation incidents recorded yet.</p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {(data?.incidents || []).map((inc) => (
              <div key={inc.id} className="rounded-xl border border-white/10 bg-slate-950/40 p-3.5 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-amber-200 uppercase">
                    {inc.severity} · {inc.category} · {inc.language} ({inc.confidence}%)
                  </span>
                  <span className="text-[10px] text-slate-400 uppercase">{inc.status} · {inc.actionTaken}</span>
                </div>
                <div className="text-slate-300">{inc.excerpt}</div>
                <div className="text-[10px] text-slate-400">Signals: {inc.matchedSignals.join(', ')}</div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void resolveAdminAi360Incident({ id: inc.id, decision: 'confirm', note: 'Confirmed by admin' }).then(() => load())}
                    className="rounded-lg bg-amber-500/20 border border-amber-500/35 px-2.5 py-1 text-[11px] text-amber-200"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => void resolveAdminAi360Incident({ id: inc.id, decision: 'dismiss', note: 'Dismissed false positive' }).then(() => load())}
                    className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] text-slate-200"
                  >
                    Dismiss False Positive
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* User Reports & Warning Management */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Flag className="h-4 w-4 text-rose-300" />
            User Harassment Reports ({(data?.reports || []).length})
          </div>
          {(data?.reports || []).length === 0 ? (
            <p className="text-xs text-slate-400">No user harassment reports submitted yet.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {(data?.reports || []).map((rep) => (
                <div key={rep.id} className="rounded-xl border border-white/10 bg-slate-950/40 p-3 text-xs space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-1">
                    <span className="font-semibold text-rose-200 uppercase">{rep.category}</span>
                    <span className="text-[10px] text-slate-400 uppercase">{rep.status}</span>
                  </div>
                  <div className="text-slate-200">{rep.details}</div>
                  {rep.evidenceExcerpt && (
                    <div className="text-[11px] text-slate-400 italic">&ldquo;{rep.evidenceExcerpt}&rdquo;</div>
                  )}
                  <div className="text-[10px] text-slate-500 font-mono">
                    Reporter: {rep.reporterUid} {rep.targetUid ? `· Target: ${rep.targetUid}` : ''}
                  </div>
                  {rep.status !== 'resolved' && rep.status !== 'dismissed' && (
                    <div className="space-y-1.5 pt-1">
                      <input
                        type="text"
                        value={reportNotes[rep.id] || ''}
                        onChange={(e) => setReportNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                        placeholder="Optional review note..."
                        className="w-full h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-[11px] text-white"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void resolveAdminAi360Report({
                              id: rep.id,
                              status: 'reviewing',
                              note: reportNotes[rep.id] || 'Under admin review',
                            }).then(() => load())
                          }
                          className="rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] text-cyan-200"
                        >
                          Reviewing
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void resolveAdminAi360Report({
                              id: rep.id,
                              status: 'resolved',
                              note: reportNotes[rep.id] || 'Action taken and resolved',
                            }).then(() => load())
                          }
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void resolveAdminAi360Report({
                              id: rep.id,
                              status: 'dismissed',
                              note: reportNotes[rep.id] || 'Dismissed after review',
                            }).then(() => load())
                          }
                          className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageSquareWarning className="h-4 w-4 text-amber-300" />
            User Warnings Management ({(data?.warnings || []).filter((w) => !w.dismissed).length} active)
          </div>
          <form onSubmit={(e) => void handleIssueWarning(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={warnUid}
              onChange={(e) => setWarnUid(e.target.value)}
              placeholder="Target User UID"
              className="h-8 rounded-lg bg-slate-950 border border-white/10 px-2.5 text-[11px] text-white"
            />
            <input
              type="text"
              value={warnReason}
              onChange={(e) => setWarnReason(e.target.value)}
              placeholder="Warning reason..."
              className="h-8 rounded-lg bg-slate-950 border border-white/10 px-2.5 text-[11px] text-white"
            />
            <input
              type="text"
              value={warnPreview}
              onChange={(e) => setWarnPreview(e.target.value)}
              placeholder="Optional message snippet"
              className="h-8 rounded-lg bg-slate-950 border border-white/10 px-2.5 text-[11px] text-white sm:col-span-1"
            />
            <button
              type="submit"
              disabled={warnBusy || !warnUid.trim() || !warnReason.trim()}
              className="h-8 rounded-lg bg-amber-600 hover:bg-amber-500 text-[11px] font-semibold text-white disabled:opacity-50"
            >
              {warnBusy ? 'Issuing...' : 'Issue Manual Warning'}
            </button>
          </form>
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {(data?.warnings || []).length === 0 ? (
              <p className="text-xs text-slate-400">No warnings recorded yet.</p>
            ) : (
              (data?.warnings || []).map((w) => (
                <div key={w.id} className="rounded-xl border border-white/10 bg-slate-950/40 p-2.5 text-[11px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-amber-200 truncate">{w.uid}</span>
                    <span className="text-[10px] text-slate-400 uppercase">{w.dismissed ? 'dismissed' : w.category}</span>
                  </div>
                  <div className="text-slate-300">{w.ruleExplained}</div>
                  {w.messagePreview && <div className="text-slate-400 italic truncate">&ldquo;{w.messagePreview}&rdquo;</div>}
                  {!w.dismissed && (
                    <button
                      type="button"
                      onClick={() => void dismissAdminUserWarning(w.id).then(() => load())}
                      className="mt-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/10"
                    >
                      Dismiss False Positive
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Suspended Users & Appeal Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Suspended & Restricted Users</h3>
          <form onSubmit={(e) => void handleManualSuspend(e)} className="rounded-xl border border-rose-500/20 bg-slate-950/60 p-3 space-y-2 text-[11px]">
            <div className="font-semibold text-rose-200">Manual Suspend / Permanent Ban</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={manualUid}
                onChange={(e) => setManualUid(e.target.value)}
                placeholder="Target User UID (required)"
                className="h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-white"
              />
              <input
                type="text"
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                placeholder="User Email (optional)"
                className="h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
              <select
                value={manualPermanent ? 'permanent' : String(manualHours)}
                onChange={(e) => {
                  if (e.target.value === 'permanent') {
                    setManualPermanent(true);
                  } else {
                    setManualPermanent(false);
                    setManualHours(Number(e.target.value));
                  }
                }}
                className="h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-white"
              >
                <option value="1">Suspend 1 Hour</option>
                <option value="12">Suspend 12 Hours</option>
                <option value="24">Suspend 24 Hours</option>
                <option value="72">Suspend 3 Days</option>
                <option value="168">Suspend 7 Days</option>
                <option value="permanent">Permanent Ban</option>
              </select>
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualAllowAppeal}
                  onChange={(e) => setManualAllowAppeal(e.target.checked)}
                  className="accent-cyan-500"
                />
                Allow Appeal
              </label>
            </div>
            <input
              type="text"
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
              placeholder="Reason shown on suspension page..."
              className="w-full h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-white"
            />
            <input
              type="text"
              value={manualSms}
              onChange={(e) => setManualSms(e.target.value)}
              placeholder="Exact offending SMS / threat (optional evidence)..."
              className="w-full h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-white"
            />
            <button
              type="submit"
              disabled={manualBusy || !manualUid.trim()}
              className="w-full h-8 rounded-lg bg-rose-600 hover:bg-rose-500 font-semibold text-white disabled:opacity-50"
            >
              {manualBusy ? 'Applying...' : manualPermanent ? 'Apply Permanent Ban' : `Suspend for ${manualHours}h`}
            </button>
          </form>
          {(data?.restrictions || []).length === 0 ? (
            <p className="text-xs text-slate-400">No users are currently suspended or restricted.</p>
          ) : (
            (data?.restrictions || []).map((r) => (
              <div
                key={r.uid}
                className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                  r.permanent
                    ? 'border-rose-500/35 bg-rose-500/10'
                    : 'border-amber-500/25 bg-amber-500/5'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-white break-all">
                      {r.userEmail || r.uid}
                    </div>
                    <div className="text-[10px] text-slate-400 uppercase mt-0.5">
                      {r.triggerType.replace('_', ' ')} · Violations: {r.violationCount}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md shrink-0 ${
                      r.permanent ? 'bg-rose-500/25 text-rose-200' : 'bg-amber-500/25 text-amber-200'
                    }`}
                  >
                    {r.permanent ? 'PERMANENT' : `Until ${new Date(r.restrictedUntilMs).toLocaleString()}`}
                  </span>
                </div>
                <div className="text-slate-200 text-[11px]">{r.reason}</div>
                {r.offendingMessage && (
                  <div className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-[11px] text-rose-200 flex items-start gap-1.5">
                    <MessageSquareWarning className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-400" />
                    <span className="break-words">Blocked SMS: &ldquo;{r.offendingMessage}&rdquo;</span>
                  </div>
                )}
                {r.matchedPhrase && (
                  <div className="text-[10px] text-amber-200">
                    Matched rule: <span className="font-mono">{r.matchedPhrase}</span>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void clearAdminAi360Restriction(r.uid, 'Admin unsuspended account immediately').then(() => load())}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                  >
                    <Unlock className="h-3 w-3" />
                    Unsuspend Immediately
                  </button>
                  {!r.permanent && (
                    <button
                      type="button"
                      onClick={() =>
                        void updateAdminAi360Restriction({
                          uid: r.uid,
                          permanent: true,
                          allowAppeal: false,
                          reason: 'Permanently banned by Admin.',
                        }).then(() => load())
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600/85 hover:bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                    >
                      <Ban className="h-3 w-3" />
                      Permanent Ban
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpenChatUid((prev) => (prev === r.uid ? null : r.uid))}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200"
                  >
                    <MessageCircle className="h-3 w-3" />
                    Chat User
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateAdminAi360Restriction({
                        uid: r.uid,
                        allowAppeal: !r.allowAppeal,
                      }).then(() => load())
                    }
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/10"
                  >
                    {r.allowAppeal ? 'Lock Appeals' : 'Allow Appeals'}
                  </button>
                </div>
                {openChatUid === r.uid && (
                  <div className="mt-2 rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                      Direct Contact Chat with {r.userEmail || r.uid}
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                      {(supportThreads.find((t) => t.uid === r.uid)?.messages || []).length === 0 ? (
                        <p className="text-[11px] text-slate-400">No messages yet. Send a message below.</p>
                      ) : (
                        (supportThreads.find((t) => t.uid === r.uid)?.messages || []).map((m) => (
                          <div
                            key={m.id}
                            className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                              m.senderRole === 'admin'
                                ? 'bg-emerald-500/15 border border-emerald-500/25 text-emerald-100 ml-6'
                                : 'bg-slate-800/80 border border-white/10 text-slate-100 mr-6'
                            }`}
                          >
                            <div className="text-[9px] text-slate-400 mb-0.5">
                              {m.senderRole === 'admin' ? 'Admin' : m.senderLabel} ·{' '}
                              {new Date(m.createdAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                            <div className="break-words">{m.text}</div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={supportReplyDrafts[r.uid] || ''}
                        onChange={(e) =>
                          setSupportReplyDrafts((prev) => ({ ...prev, [r.uid]: e.target.value }))
                        }
                        placeholder="Reply to suspended user..."
                        className="flex-1 h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        disabled={supportReplyBusy[r.uid] || !(supportReplyDrafts[r.uid] || '').trim()}
                        onClick={() => void handleSendSupportReply(r.uid)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#00A884] px-3 h-8 text-[11px] font-bold text-[#060B10] disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" />
                        Send
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Appeal Requests</h3>
          {(data?.appeals || []).length === 0 ? (
            <p className="text-xs text-slate-400">No appeals submitted.</p>
          ) : (
            (data?.appeals || []).map((a) => (
              <div key={a.id} className="rounded-xl border border-white/10 bg-slate-950/40 p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap justify-between gap-1">
                  <span className="font-semibold text-cyan-200 break-all">
                    {a.userEmail || a.uid} · {a.referenceType}
                  </span>
                  <span
                    className={`uppercase text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      a.status === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : a.status === 'rejected'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-cyan-500/20 text-cyan-300'
                    }`}
                  >
                    {a.status}
                  </span>
                </div>
                {a.offendingMessage && (
                  <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 px-2.5 py-1.5 text-[11px] text-rose-200 break-words">
                    Blocked SMS: &ldquo;{a.offendingMessage}&rdquo;
                  </div>
                )}
                <div className="text-slate-200 break-words">User appeal: {a.reason}</div>
                {a.decisionNote && (
                  <div className="text-[11px] text-amber-200/90">Decision note: {a.decisionNote}</div>
                )}
                {a.status === 'pending' && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={appealNotes[a.id] || ''}
                      onChange={(e) => setAppealNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                      placeholder="Optional admin decision note..."
                      className="w-full h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-[11px] text-white"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void resolveAdminAi360Appeal({
                            id: a.id,
                            decision: 'approved',
                            note: appealNotes[a.id] || 'Approved by Admin — account restored',
                          }).then(() => load())
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Approve & Restore
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void resolveAdminAi360Appeal({
                            id: a.id,
                            decision: 'rejected',
                            note: appealNotes[a.id] || 'Suspension upheld by Admin',
                          }).then(() => load())
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 border border-amber-500/35 px-2.5 py-1 text-[11px] text-amber-200"
                      >
                        <XCircle className="h-3 w-3" /> Reject
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void resolveAdminAi360Appeal({
                            id: a.id,
                            decision: 'permanent_ban',
                            note: appealNotes[a.id] || 'Rejected & permanently suspended by Admin',
                          }).then(() => load())
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600/80 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <Ban className="h-3 w-3" /> Permanent Ban
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Suspended User Direct Contact Chats */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageCircle className="h-4 w-4 text-emerald-300" />
            Suspended User Contact Chats
          </div>
          <span className="text-[11px] text-slate-400">
            {supportThreads.length} active thread{supportThreads.length === 1 ? '' : 's'}
          </span>
        </div>
        {supportThreads.length === 0 ? (
          <p className="text-xs text-slate-400">No messages received from suspended users yet.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {supportThreads.map((thread) => {
              const firstUserMsg = thread.messages.find((m) => m.senderRole === 'user');
              const label = firstUserMsg?.userEmail || firstUserMsg?.senderLabel || thread.uid;
              return (
                <div key={thread.uid} className="rounded-xl border border-white/10 bg-slate-950/50 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-cyan-200 truncate">{label}</div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void clearAdminAi360Restriction(thread.uid, 'Admin unsuspended via support chat').then(() => load())
                        }
                        className="rounded-md bg-emerald-600/85 hover:bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white"
                      >
                        Unsuspend
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateAdminAi360Restriction({
                            uid: thread.uid,
                            permanent: true,
                            allowAppeal: false,
                            reason: 'Permanently banned by Admin after reviewing support chat.',
                          }).then(() => load())
                        }
                        className="rounded-md bg-rose-600/80 hover:bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white"
                      >
                        Permanent Ban
                      </button>
                    </div>
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                    {thread.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                          m.senderRole === 'admin'
                            ? 'bg-emerald-500/15 border border-emerald-500/25 text-emerald-100 ml-6'
                            : 'bg-slate-800/80 border border-white/10 text-slate-100 mr-6'
                        }`}
                      >
                        <div className="text-[9px] text-slate-400 mb-0.5">
                          {m.senderRole === 'admin' ? 'Admin' : m.senderLabel} ·{' '}
                          {new Date(m.createdAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="break-words">{m.text}</div>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={supportReplyDrafts[thread.uid] || ''}
                      onChange={(e) =>
                        setSupportReplyDrafts((prev) => ({ ...prev, [thread.uid]: e.target.value }))
                      }
                      placeholder="Write reply to user..."
                      className="flex-1 h-8 rounded-lg bg-slate-900 border border-white/10 px-2.5 text-[11px] text-white"
                    />
                    <button
                      type="button"
                      disabled={supportReplyBusy[thread.uid] || !(supportReplyDrafts[thread.uid] || '').trim()}
                      onClick={() => void handleSendSupportReply(thread.uid)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#00A884] px-3 h-8 text-[11px] font-bold text-[#060B10] disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" />
                      Reply
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Domain Lists & Account Risk Evaluator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Globe className="h-4 w-4 text-cyan-300" />
            Link Guard Trusted / Blocked Domains
          </div>
          <div className="flex gap-2">
            <select
              value={domainListType}
              onChange={(e) => setDomainListType(e.target.value as 'trusted' | 'blocked')}
              className="rounded-lg bg-slate-950 border border-white/10 px-2.5 text-xs text-white"
            >
              <option value="blocked">Blocked</option>
              <option value="trusted">Trusted</option>
            </select>
            <input
              type="text"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="example.com"
              className="flex-1 rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={() => void handleDomainUpdate('add', domainInput)}
              className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
            >
              Add
            </button>
          </div>
          <div className="text-[11px] text-slate-400">
            Blocked: {(data?.config.blockedDomains || []).join(', ') || 'None'}
          </div>
          <div className="text-[11px] text-slate-400">
            Trusted: {(data?.config.trustedDomains || []).join(', ') || 'None'}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <UserCheck className="h-4 w-4 text-amber-300" />
            Behavioral Account Risk Check (Read-Only Indicator)
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={riskUid}
              onChange={(e) => setRiskUid(e.target.value)}
              placeholder="User UID"
              className="flex-1 rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={() => void handleRiskCheck()}
              className="rounded-lg bg-white/10 border border-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
            >
              Evaluate
            </button>
          </div>
          {riskResult && (
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3 text-xs space-y-1">
              <div className="font-semibold text-white">
                Risk Score: {riskResult.riskScore}/100 ({riskResult.level}) · {riskResult.recommendation}
              </div>
              <div className="text-[11px] text-slate-300">{riskResult.indicators.join(' ')}</div>
            </div>
          )}
        </div>
      </div>

      {/* Immutable Admin Action Audit */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldAlert className="h-4 w-4 text-cyan-300" />
          Moderation Audit Trail
        </div>
        <div className="max-h-56 overflow-y-auto space-y-1.5">
          {(data?.adminActions || []).length === 0 ? (
            <p className="text-xs text-slate-400">No admin moderation actions recorded yet.</p>
          ) : (
            (data?.adminActions || []).map((act) => (
              <div key={act.id} className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] text-slate-300">
                <span className="font-mono text-cyan-300">{act.action}</span> on <span className="text-white">{act.target}</span> by {act.adminEmail} ({act.previousState} → {act.newState})
              </div>
            ))
          )}
        </div>
      </div>

      {/* AI Error Logs & Failed Detections */}
      <div className="rounded-2xl border border-rose-500/20 bg-slate-900/70 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <AlertTriangle className="h-4 w-4 text-rose-300" />
            AI Error Logs &amp; Failed Detections ({(data?.aiErrorLogs || []).length})
          </div>
          {(data?.aiErrorLogs || []).length > 0 && (
            <button
              type="button"
              onClick={() => void clearAdminAiErrorLogs().then(() => load())}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/10"
            >
              Clear Logs
            </button>
          )}
        </div>
        {(data?.aiErrorLogs || []).length === 0 ? (
          <p className="text-xs text-emerald-300/90">No AI detection errors recorded.</p>
        ) : (
          <div className="max-h-56 overflow-y-auto space-y-1.5">
            {(data?.aiErrorLogs || []).map((errLog) => (
              <div key={errLog.id} className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-[11px] space-y-0.5">
                <div className="flex flex-wrap justify-between gap-2 text-rose-200 font-mono text-[10px]">
                  <span>{errLog.source} · {errLog.model}</span>
                  <span>{new Date(errLog.timestampMs).toLocaleString()}</span>
                </div>
                <div className="text-slate-200 break-words">{errLog.error}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
