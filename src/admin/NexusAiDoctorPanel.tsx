import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Cpu,
  History,
  Languages,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  AiDoctorDiagnosis,
  AppDoctorAlertRecord,
  applySafeDoctorAction,
  ClientProbeCheck,
  DoctorAlertSource,
  DoctorAlertStatus,
  DoctorAuditReport,
  DoctorBackupSummary,
  DoctorDiagnosedIssue,
  DoctorLanguagePreference,
  DoctorModuleHealth,
  DoctorModuleStatus,
  DoctorRepairMode,
  fetchDoctorAlerts,
  fetchDoctorAuditReport,
  fetchDoctorBackups,
  fetchDoctorConfig,
  fetchRecentDoctorSnapshots,
  requestAiDoctorAnalysis,
  rollbackDoctorBackup,
  runClientDoctorProbes,
  SafeDoctorAction,
  saveDoctorConfig,
  StoredDoctorReportSnapshot,
  updateDoctorAlertStatus,
} from '../services/appDoctorService';
import { DoctorAutonomousRepairSection } from './DoctorAutonomousRepairSection';
import { FirebaseResilienceAdminCard } from './FirebaseResilienceAdminCard';

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface NexusAiDoctorPanelProps {
  canManageConfig: boolean;
  onAuditLog: (action: string, target: string, details: string) => Promise<void>;
  onOpenAlertsCountChange?: (count: number) => void;
}

const STATUS_STYLE: Record<
  DoctorModuleStatus,
  { badge: string; border: string; text: string; label: string }
> = {
  healthy: {
    badge: 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/35',
    border: 'border-[#25D366]/25',
    text: 'text-[#25D366]',
    label: 'Healthy',
  },
  warning: {
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    border: 'border-amber-500/35',
    text: 'text-amber-300',
    label: 'Warning',
  },
  critical: {
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    border: 'border-rose-500/40',
    text: 'text-rose-300',
    label: 'Critical',
  },
};

const ISSUE_SEVERITY_STYLE: Record<
  'critical' | 'warning' | 'info',
  { badge: string; border: string; label: string }
> = {
  critical: {
    badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    border: 'border-rose-500/40',
    label: 'Critical Issue',
  },
  warning: {
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    border: 'border-amber-500/35',
    label: 'Warning',
  },
  info: {
    badge: 'bg-sky-500/20 text-sky-300 border-sky-500/35',
    border: 'border-sky-500/30',
    label: 'Recommendation',
  },
};

const SEVERITY_BADGE: Record<string, string> = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-slate-500/20 text-slate-300 border-slate-500/35',
};

function formatTime(ms?: number): string {
  if (!ms) return 'Never';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

export const NexusAiDoctorPanel: React.FC<NexusAiDoctorPanelProps> = ({
  canManageConfig,
  onAuditLog,
  onOpenAlertsCountChange,
}) => {
  const [auditReport, setAuditReport] = useState<DoctorAuditReport | null>(null);
  const [clientProbes, setClientProbes] = useState<ClientProbeCheck[]>([]);
  const [alerts, setAlerts] = useState<AppDoctorAlertRecord[]>([]);
  const [snapshots, setSnapshots] = useState<StoredDoctorReportSnapshot[]>([]);
  const [backups, setBackups] = useState<DoctorBackupSummary[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [probeAiOnScan, setProbeAiOnScan] = useState(true);
  const [realtimeMonitoring, setRealtimeMonitoring] = useState(true);
  const [autoIntervalSec, setAutoIntervalSec] = useState<0 | 60 | 180 | 300 | 900>(0);
  const [repairMode, setRepairMode] = useState<DoctorRepairMode>('manual_approval');
  const [autoRollbackOnFailure, setAutoRollbackOnFailure] = useState(true);

  const [statusFilter, setStatusFilter] = useState<'all' | DoctorAlertStatus>('open');
  const [sourceFilter, setSourceFilter] = useState<'all' | DoctorAlertSource>('all');
  const [healthCategory, setHealthCategory] = useState<'all' | 'problem' | 'good'>('all');
  const [findingCategory, setFindingCategory] = useState<'all' | 'problem' | 'good'>('all');
  const [updatingAlertId, setUpdatingAlertId] = useState<string | null>(null);

  const [aiLanguage, setAiLanguage] = useState<DoctorLanguagePreference>('auto');
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiDiagnosis, setAiDiagnosis] = useState<AiDoctorDiagnosis | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<SafeDoctorAction | null>(null);
  const [pendingRollback, setPendingRollback] = useState<DoctorBackupSummary | null>(null);
  const [executingAction, setExecutingAction] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const mountedRef = useRef(true);
  const initialBriefingRanRef = useRef(false);
  const scanInFlightRef = useRef(false);
  const reportSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const showToast = useCallback((text: string, isError = false) => {
    if (!mountedRef.current) return;
    setToastMsg({ text, isError });
    window.setTimeout(() => {
      if (mountedRef.current) setToastMsg(null);
    }, 4500);
  }, []);

  const handleRunAiAnalysis = useCallback(
    async (opts?: {
      focusAlertId?: string;
      focusModuleId?: string;
      question?: string;
      probesOverride?: ClientProbeCheck[];
      languageOverride?: DoctorLanguagePreference;
      scrollToReport?: boolean;
    }) => {
      setAiAnalyzing(true);
      setAiError(null);
      if (opts?.scrollToReport) {
        reportSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      try {
        const probes = opts?.probesOverride ?? clientProbes;
        const clientSummary = probes
          .map((c) => `${c.title}: ${c.status} (${c.summary})`)
          .join(' | ');
        const result = await requestAiDoctorAnalysis({
          question: opts?.question !== undefined ? opts.question : aiQuestion.trim() || undefined,
          focusAlertId: opts?.focusAlertId,
          focusModuleId: opts?.focusModuleId,
          clientSummary,
          clientProbes: probes,
          language: opts?.languageOverride ?? aiLanguage,
        });
        if (!mountedRef.current) return;
        setAiDiagnosis(result);
      } catch (err) {
        if (!mountedRef.current) return;
        setAiError(err instanceof Error ? err.message : 'AI Doctor analysis failed.');
      } finally {
        if (mountedRef.current) setAiAnalyzing(false);
      }
    },
    [aiLanguage, aiQuestion, clientProbes]
  );

  const persistMonitoringConfig = useCallback(
    async (patch: {
      autoScanIntervalSec?: 0 | 60 | 180 | 300 | 900;
      probeAiOnScan?: boolean;
      realtimeMonitoring?: boolean;
      preferredLanguage?: DoctorLanguagePreference;
      repairMode?: DoctorRepairMode;
      autoRollbackOnFailure?: boolean;
    }) => {
      try {
        await saveDoctorConfig(patch);
      } catch {
        // Non-fatal: still applied locally
      }
    },
    []
  );

  const runFullScan = useCallback(
    async (opts?: {
      probeAi?: boolean;
      saveSnapshot?: boolean;
      silent?: boolean;
      runAiBriefing?: boolean;
    }) => {
      if (scanInFlightRef.current) return;
      scanInFlightRef.current = true;
      if (!opts?.silent) setScanning(true);
      setScanError(null);
      try {
        const [serverReport, localProbes, history, backupList] = await Promise.all([
          fetchDoctorAuditReport({
            probeAi: opts?.probeAi ?? probeAiOnScan,
            saveSnapshot: opts?.saveSnapshot ?? false,
          }),
          runClientDoctorProbes(),
          fetchRecentDoctorSnapshots(),
          fetchDoctorBackups().catch(() => [] as DoctorBackupSummary[]),
        ]);
        if (!mountedRef.current) return;
        setAuditReport(serverReport);
        setClientProbes(localProbes);
        setAlerts(serverReport.alerts || []);
        setSnapshots(history);
        setBackups(backupList);

        if (opts?.saveSnapshot) {
          await onAuditLog(
            'nexus_ai_doctor_scan',
            'app_doctor_reports',
            `Ran A-Z audit (${serverReport.overallStatus})`
          );
          showToast('Full A–Z diagnostic scan completed and snapshot saved.');
        }

        if (opts?.runAiBriefing) {
          void handleRunAiAnalysis({
            probesOverride: localProbes,
            question:
              'Analyze the full app health report, explain all issues or warnings clearly to the Admin, and give step-by-step fix instructions for each one.',
          });
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to run system diagnostic scan.';
        setScanError(msg);
      } finally {
        scanInFlightRef.current = false;
        if (mountedRef.current) setScanning(false);
      }
    },
    [handleRunAiAnalysis, onAuditLog, probeAiOnScan, showToast]
  );

  // Load saved monitoring settings + initial scan + automatic AI briefing once on open
  useEffect(() => {
    if (initialBriefingRanRef.current) return;
    initialBriefingRanRef.current = true;
    void fetchDoctorConfig()
      .then((cfg) => {
        if (!mountedRef.current) return;
        setAutoIntervalSec(cfg.autoScanIntervalSec);
        setProbeAiOnScan(cfg.probeAiOnScan);
        setRealtimeMonitoring(cfg.realtimeMonitoring);
        setAiLanguage(cfg.preferredLanguage);
        if (cfg.repairMode) setRepairMode(cfg.repairMode);
        if (typeof cfg.autoRollbackOnFailure === 'boolean') {
          setAutoRollbackOnFailure(cfg.autoRollbackOnFailure);
        }
      })
      .catch(() => {});
    void runFullScan({
      probeAi: false,
      saveSnapshot: false,
      runAiBriefing: true,
    });
  }, [runFullScan]);

  // Configurable scheduled diagnostic interval (only runs when real-time monitoring is enabled)
  useEffect(() => {
    if (!autoIntervalSec || !realtimeMonitoring) return;
    const timer = window.setInterval(() => {
      void runFullScan({ probeAi: false, saveSnapshot: false, silent: true });
    }, autoIntervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [autoIntervalSec, realtimeMonitoring, runFullScan]);

  const handleRefreshAlertsOnly = async () => {
    try {
      const list = await fetchDoctorAlerts();
      if (mountedRef.current) setAlerts(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to refresh alerts.', true);
    }
  };

  const handleChangeAlertStatus = async (alertId: string, nextStatus: DoctorAlertStatus) => {
    setUpdatingAlertId(alertId);
    try {
      const updated = await updateDoctorAlertStatus(alertId, nextStatus);
      if (!mountedRef.current) return;
      setAlerts((prev) => prev.map((a) => (a.alertId === alertId ? updated : a)));
      await onAuditLog('doctor_alert_status', `app_doctor_alerts/${alertId}`, `Marked alert ${nextStatus}`);
      showToast(`Alert marked as ${nextStatus}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update alert.', true);
    } finally {
      if (mountedRef.current) setUpdatingAlertId(null);
    }
  };

  const handleConfirmSafeAction = async () => {
    if (!pendingAction) return;
    if (!canManageConfig) {
      showToast('You need configuration permission to execute repairs.', true);
      setPendingAction(null);
      return;
    }
    setExecutingAction(true);
    try {
      const res = await applySafeDoctorAction(pendingAction.actionId);
      await onAuditLog(
        'nexus_ai_doctor_repair',
        `safe_action/${pendingAction.actionId}`,
        res.summary
      );
      showToast(res.summary);
      setPendingAction(null);
      await runFullScan({ probeAi: false, saveSnapshot: false, runAiBriefing: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to execute repair action.', true);
    } finally {
      if (mountedRef.current) setExecutingAction(false);
    }
  };

  const handleConfirmRollback = async () => {
    if (!pendingRollback) return;
    if (!canManageConfig) {
      showToast('You need configuration permission to roll back repairs.', true);
      setPendingRollback(null);
      return;
    }
    setExecutingAction(true);
    try {
      const res = await rollbackDoctorBackup(pendingRollback.backupId);
      await onAuditLog(
        'nexus_ai_doctor_rollback',
        `backup/${pendingRollback.backupId}`,
        res.summary
      );
      showToast(res.summary);
      setPendingRollback(null);
      await runFullScan({ probeAi: false, saveSnapshot: false, runAiBriefing: false });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to roll back backup.', true);
    } finally {
      if (mountedRef.current) setExecutingAction(false);
    }
  };

  const handleCopyReport = async () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      environment: auditReport?.environment || 'unknown',
      healthScore: computedHealthScore,
      serverHealthScore: auditReport?.healthScore ?? null,
      healthBreakdown: auditReport?.healthBreakdown || null,
      aiProbe: auditReport?.aiProbe || null,
      overallStatus: combinedOverallStatus,
      summary: auditReport?.summary || '',
      serverModules: auditReport?.modules || [],
      clientProbes,
      openAlerts: alerts.filter((a) => a.status !== 'resolved').slice(0, 30),
      aiDiagnosisSource: aiDiagnosis?.diagnosisSource || null,
      aiDiagnosis: aiDiagnosis?.report || null,
    };
    const ok = await copyTextWithFallback(JSON.stringify(payload, null, 2));
    if (ok) {
      showToast('Redacted diagnostic JSON copied to clipboard.');
    } else {
      showToast('Clipboard permission unavailable in this browser.', true);
    }
  };

  const handleCopyFixSteps = async (issue?: DoctorDiagnosedIssue) => {
    if (!aiDiagnosis) return;
    const text = issue
      ? `[${issue.severity.toUpperCase()}] ${issue.title}\nWhere: ${issue.where}\nWhy: ${issue.why}\nHow to Fix:\n${issue.howToFixSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      : `${aiDiagnosis.report.headline}\n\n${aiDiagnosis.report.plainExplanation}\n\nRoot Cause: ${aiDiagnosis.report.likelyRootCause}\n\nRepair Steps:\n${aiDiagnosis.report.repairSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
    const ok = await copyTextWithFallback(text);
    if (ok) {
      showToast('Fix instructions copied to clipboard.');
    } else {
      showToast('Clipboard permission unavailable in this browser.', true);
    }
  };

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (sourceFilter !== 'all' && a.source !== sourceFilter) return false;
      return true;
    });
  }, [alerts, sourceFilter, statusFilter]);

  const moduleCounts = useMemo(() => {
    const mods = auditReport?.modules || [];
    const problem = mods.filter((m) => m.status !== 'healthy').length;
    const good = mods.filter((m) => m.status === 'healthy').length;
    const probeProblem = clientProbes.filter((c) => c.status !== 'healthy').length;
    const probeGood = clientProbes.filter((c) => c.status === 'healthy').length;
    return {
      all: mods.length,
      problem,
      good,
      totalProblem: problem + probeProblem,
      totalGood: good + probeGood,
    };
  }, [auditReport?.modules, clientProbes]);

  const visibleModules = useMemo(() => {
    const mods = auditReport?.modules || [];
    if (healthCategory === 'problem') return mods.filter((m) => m.status !== 'healthy');
    if (healthCategory === 'good') return mods.filter((m) => m.status === 'healthy');
    return mods;
  }, [auditReport?.modules, healthCategory]);

  const visibleProbes = useMemo(() => {
    if (healthCategory === 'problem') return clientProbes.filter((c) => c.status !== 'healthy');
    if (healthCategory === 'good') return clientProbes.filter((c) => c.status === 'healthy');
    return clientProbes;
  }, [clientProbes, healthCategory]);

  const diagnosisCounts = useMemo(() => {
    const list = aiDiagnosis?.report.issues || [];
    const problem = list.filter((i) => i.severity === 'critical' || i.severity === 'warning').length;
    const good = list.filter((i) => i.severity === 'info').length;
    return { all: list.length, problem, good };
  }, [aiDiagnosis]);

  const visibleDiagnosisIssues = useMemo(() => {
    const list = aiDiagnosis?.report.issues || [];
    if (findingCategory === 'problem') {
      return list.filter((i) => i.severity === 'critical' || i.severity === 'warning');
    }
    if (findingCategory === 'good') {
      return list.filter((i) => i.severity === 'info');
    }
    return list;
  }, [aiDiagnosis, findingCategory]);

  const combinedOverallStatus: DoctorModuleStatus = useMemo(() => {
    const allStatuses: DoctorModuleStatus[] = [
      ...(auditReport?.modules.map((m) => m.status) || []),
      ...clientProbes.map((c) => c.status),
    ];
    if (allStatuses.includes('critical')) return 'critical';
    if (allStatuses.includes('warning')) return 'warning';
    return 'healthy';
  }, [auditReport, clientProbes]);

  const openAlertsCount = useMemo(
    () => alerts.filter((a) => a.status === 'open').length,
    [alerts]
  );

  useEffect(() => {
    if (auditReport && onOpenAlertsCountChange) {
      onOpenAlertsCountChange(openAlertsCount);
    }
  }, [auditReport, onOpenAlertsCountChange, openAlertsCount]);

  const computedHealthScore = useMemo(() => {
    if (typeof auditReport?.healthScore === 'number') {
      const clientCrit = clientProbes.filter((c) => c.status === 'critical').length;
      const clientWarn = clientProbes.filter((c) => c.status === 'warning').length;
      return Math.max(0, Math.min(100, auditReport.healthScore - clientCrit * 8 - clientWarn * 3));
    }
    return 100;
  }, [auditReport?.healthScore, clientProbes]);

  const overallBadge = STATUS_STYLE[combinedOverallStatus];

  const safeActionLookup = useMemo(() => {
    const map = new Map<string, SafeDoctorAction>();
    for (const act of aiDiagnosis?.report.proposedSafeActions || []) {
      map.set(act.actionId, act);
    }
    return map;
  }, [aiDiagnosis]);

  return (
    <div className="space-y-5 text-[#E9EDEF]">
      {/* Toast Notification */}
      {toastMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold border flex items-center justify-between gap-2 ${
            toastMsg.isError
              ? 'bg-rose-500/15 border-rose-500/35 text-rose-200'
              : 'bg-[#25D366]/15 border-[#25D366]/35 text-[#25D366]'
          }`}
        >
          <span>{toastMsg.text}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="opacity-75 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header & Live Health Banner */}
      <div className={`bg-[#111B21] border ${overallBadge.border} rounded-2xl p-5`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex flex-col items-center justify-center shrink-0">
              <Stethoscope className="w-5 h-5 text-[#25D366]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight text-white">
                  NEXUS AI DOCTOR
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${overallBadge.badge}`}
                >
                  {overallBadge.label.toUpperCase()} • {computedHealthScore}%
                </span>
                {auditReport?.environment && (
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#202C33] border border-[#2A3942] text-[#8696A0]">
                    {auditReport.environment}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#8696A0] mt-1">
                {auditReport?.summary ||
                  'Live A–Z App Analyzer that inspects backend, Firebase, Gemini AI, billing, push & frontend errors and gives Admin exact step-by-step fixes.'}
              </p>
              <div className="flex flex-wrap items-center gap-4 mt-2 text-[11px] text-[#8696A0]">
                <span className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-[#25D366]" />
                  Last scan: {formatTime(auditReport?.auditedAtMs)}
                </span>
                <span className="flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                  Open alerts: <strong className="text-white">{openAlertsCount}</strong>
                </span>
                <span className="flex items-center gap-1">
                  <Activity className="w-3.5 h-3.5 text-sky-400" />
                  Client probes: <strong className="text-white">{clientProbes.length}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-[#8696A0] bg-[#202C33] px-2.5 py-1.5 rounded-lg border border-[#2A3942] cursor-pointer">
              <input
                type="checkbox"
                checked={probeAiOnScan}
                onChange={(e) => {
                  const next = e.target.checked;
                  setProbeAiOnScan(next);
                  void persistMonitoringConfig({ probeAiOnScan: next });
                }}
                className="accent-[#25D366]"
              />
              Live AI Ping
            </label>

            <label className="flex items-center gap-1.5 text-xs text-[#8696A0] bg-[#202C33] px-2.5 py-1.5 rounded-lg border border-[#2A3942] cursor-pointer">
              <input
                type="checkbox"
                checked={realtimeMonitoring}
                onChange={(e) => {
                  const next = e.target.checked;
                  setRealtimeMonitoring(next);
                  void persistMonitoringConfig({ realtimeMonitoring: next });
                }}
                className="accent-[#25D366]"
              />
              Monitor
            </label>

            <select
              value={autoIntervalSec}
              onChange={(e) => {
                const next = Number(e.target.value) as 0 | 60 | 180 | 300 | 900;
                setAutoIntervalSec(next);
                void persistMonitoringConfig({ autoScanIntervalSec: next });
              }}
              aria-label="Scheduled diagnostic scan interval"
              className="bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#25D366]"
            >
              <option value={0}>Auto-Scan: Off</option>
              <option value={60}>Auto-Scan: 60s</option>
              <option value={180}>Auto-Scan: 3m</option>
              <option value={300}>Auto-Scan: 5m</option>
              <option value={900}>Auto-Scan: 15m</option>
            </select>

            <button
              type="button"
              onClick={handleCopyReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] transition"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              Copy JSON
            </button>

            <button
              type="button"
              disabled={scanning || aiAnalyzing}
              onClick={() =>
                void runFullScan({
                  probeAi: probeAiOnScan,
                  saveSnapshot: true,
                  runAiBriefing: true,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A] disabled:opacity-60 transition"
            >
              {scanning || aiAnalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {scanning ? 'Scanning App...' : aiAnalyzing ? 'AI Diagnosing...' : 'Scan & Diagnose App'}
            </button>
          </div>
        </div>

        {scanError && (
          <div className="mt-4 px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
            <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{scanError}</span>
          </div>
        )}
      </div>

      {/* Section 0: Global Firebase Resilience, Quota Thresholds & Recovery Monitor */}
      <FirebaseResilienceAdminCard />

      {/* Section 1: AI Diagnostic Briefing & Step-by-Step Fix Ways (Primary Admin Output) */}
      <div ref={reportSectionRef} className="bg-[#111B21] border border-[#25D366]/35 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-bold text-white">
              AI Doctor Briefing & How to Fix Issues
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 bg-[#0B141A] border border-[#2A3942] rounded-lg px-2 py-1">
              <Languages className="w-3.5 h-3.5 text-[#25D366]" />
              <select
                value={aiLanguage}
                onChange={(e) => {
                  const nextLang = e.target.value as DoctorLanguagePreference;
                  setAiLanguage(nextLang);
                  void persistMonitoringConfig({ preferredLanguage: nextLang });
                  void handleRunAiAnalysis({
                    languageOverride: nextLang,
                    question:
                      aiQuestion.trim() ||
                      'Analyze the entire app, explain every warning or error clearly to Admin, and give exact steps to fix each issue.',
                  });
                }}
                aria-label="Diagnostic explanation language"
                className="bg-transparent text-xs text-[#E9EDEF] focus:outline-none"
              >
                <option value="auto" className="bg-[#111B21]">Auto Language</option>
                <option value="en" className="bg-[#111B21]">English</option>
                <option value="banglish" className="bg-[#111B21]">Banglish</option>
                <option value="bn" className="bg-[#111B21]">বাংলা (Bengali)</option>
              </select>
            </div>

            {aiDiagnosis && (
              <button
                type="button"
                onClick={() => void handleCopyFixSteps()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF]"
              >
                <ClipboardCopy className="w-3 h-3" />
                Copy Fix Plan
              </button>
            )}
          </div>
        </div>

        {/* Ask AI Doctor + Quick Focus Actions */}
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !aiAnalyzing) {
                  void handleRunAiAnalysis();
                }
              }}
              placeholder="Ask AI Doctor anything (e.g. 'App e ki ki problem ache ebong kivabe thik korbo?' or 'Why is Firestore slow?')"
              className="flex-1 bg-[#0B141A] border border-[#2A3942] rounded-xl px-3.5 py-2 text-xs text-white placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
            />
            <button
              type="button"
              disabled={aiAnalyzing}
              onClick={() => void handleRunAiAnalysis()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A] disabled:opacity-60 transition shrink-0"
            >
              {aiAnalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              {aiAnalyzing ? 'Analyzing App...' : 'Ask AI Doctor'}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              {
                label: 'Full App Issues & Fixes',
                q: 'Analyze all server modules, client probes, and open alerts. Tell Admin what is broken or warned and exact steps to fix.',
              },
              {
                label: 'Banglish e Sob Bolo',
                q: 'Pura app analyze kore Admin ke Banglish e bolo kon kon jaygay problem ache ar kivabe step by step thik korbo.',
                lang: 'banglish' as DoctorLanguagePreference,
              },
              {
                label: 'Check Firebase & Auth',
                q: 'Inspect Cloud Firestore connectivity, rules, and Firebase Auth session health. Explain any warnings and how to fix.',
              },
              {
                label: 'Check AI, Billing & Push',
                q: 'Inspect Gemini AI engine, Subscriptions/Billing endpoints, and Push notifications. Report issues and exact fixes.',
              },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={aiAnalyzing}
                onClick={() => {
                  setAiQuestion(preset.q);
                  if (preset.lang) setAiLanguage(preset.lang);
                  void handleRunAiAnalysis({
                    question: preset.q,
                    languageOverride: preset.lang,
                  });
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#0B141A] hover:bg-[#202C33] border border-[#2A3942] text-[#AEBAC1] transition disabled:opacity-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {aiError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span>{aiError}</span>
            <button
              type="button"
              onClick={() => void handleRunAiAnalysis()}
              className="px-2.5 py-1 rounded bg-rose-500/25 hover:bg-rose-500/35 text-white text-[11px] font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {aiAnalyzing && !aiDiagnosis && (
          <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-5 flex items-center gap-3 text-xs text-[#AEBAC1]">
            <Loader2 className="w-4 h-4 text-[#25D366] animate-spin shrink-0" />
            <span>AI Doctor is analyzing app modules, Firebase, APIs, and recent errors to prepare your repair plan...</span>
          </div>
        )}

        {aiDiagnosis && (
          <div className="bg-[#0B141A] border border-[#25D366]/30 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[#25D366]">{aiDiagnosis.report.headline}</h4>
              <div className="flex flex-wrap items-center gap-1.5">
                {auditReport?.aiProbe && (
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                      auditReport.aiProbe.ok
                        ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
                        : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                    }`}
                  >
                    Ping: {auditReport.aiProbe.ok ? 'OK' : 'FAIL'} ({auditReport.aiProbe.latencyMs}ms)
                  </span>
                )}
                <span className="text-[10px] font-mono text-[#8696A0] bg-[#202C33] px-2 py-0.5 rounded">
                  {aiDiagnosis.diagnosisSource === 'deterministic-fallback' ? 'Audit Fallback' : 'Live Gemini'} • {aiDiagnosis.model} • {aiDiagnosis.latencyMs}ms
                </span>
              </div>
            </div>

            <p className="text-xs text-[#E9EDEF] leading-relaxed whitespace-pre-line">
              {aiDiagnosis.report.plainExplanation}
            </p>

            {/* Detailed Issue-by-Issue Diagnosis & Exact Fixes (Problem vs Good Category) */}
            {Array.isArray(aiDiagnosis.report.issues) && aiDiagnosis.report.issues.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#AEBAC1]">
                    AI Doctor Findings ({diagnosisCounts.all})
                  </div>
                  <div className="inline-flex items-center gap-1 bg-[#111B21] border border-[#2A3942] rounded-xl p-1">
                    <button
                      type="button"
                      onClick={() => setFindingCategory('all')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                        findingCategory === 'all'
                          ? 'bg-[#2A3942] text-white'
                          : 'text-[#8696A0] hover:text-white'
                      }`}
                    >
                      All ({diagnosisCounts.all})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFindingCategory('problem')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                        findingCategory === 'problem'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : 'text-rose-300/80 hover:bg-rose-500/10'
                      }`}
                    >
                      Problem ({diagnosisCounts.problem})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFindingCategory('good')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                        findingCategory === 'good'
                          ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                          : 'text-[#25D366]/80 hover:bg-[#25D366]/10'
                      }`}
                    >
                      Good ({diagnosisCounts.good})
                    </button>
                  </div>
                </div>
                {visibleDiagnosisIssues.length === 0 ? (
                  <div className="bg-[#111B21] border border-[#2A3942] rounded-xl p-4 text-center text-xs text-[#8696A0]">
                    {findingCategory === 'problem'
                      ? 'Great news! No problems or warnings found in this diagnosis.'
                      : 'No healthy/info notes listed for this filter.'}
                  </div>
                ) : (
                <div className="space-y-2.5">
                  {visibleDiagnosisIssues.map((issue, idx) => {
                    const sevStyle = ISSUE_SEVERITY_STYLE[issue.severity] || ISSUE_SEVERITY_STYLE.info;
                    const matchingSafeAction = issue.recommendedSafeActionId
                      ? safeActionLookup.get(issue.recommendedSafeActionId)
                      : undefined;
                    return (
                      <div
                        key={`${issue.title}-${idx}`}
                        className={`bg-[#111B21] border ${sevStyle.border} rounded-xl p-3.5 space-y-2`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border uppercase ${sevStyle.badge}`}
                            >
                              {sevStyle.label}
                            </span>
                            <span className="text-xs font-bold text-white">{issue.title}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyFixSteps(issue)}
                            className="inline-flex items-center gap-1 text-[10px] text-[#8696A0] hover:text-white"
                          >
                            <ClipboardCopy className="w-3 h-3" />
                            Copy Fix
                          </button>
                        </div>

                        <div className="text-[11px] text-[#8696A0] font-mono">
                          Location: <span className="text-[#E9EDEF]">{issue.where}</span>
                        </div>

                        <p className="text-xs text-[#AEBAC1] leading-relaxed">
                          <strong className="text-amber-300">Why:</strong> {issue.why}
                        </p>

                        {issue.howToFixSteps.length > 0 && (
                          <div className="bg-[#0B141A] border border-[#202C33] rounded-lg p-2.5 space-y-1">
                            <div className="text-[11px] font-semibold text-[#25D366]">
                              How to Fix (Step-by-Step):
                            </div>
                            <ol className="list-decimal list-inside space-y-1 text-xs text-[#E9EDEF]">
                              {issue.howToFixSteps.map((step, sIdx) => (
                                <li key={sIdx} className="leading-relaxed">
                                  {step}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}

                        {matchingSafeAction && (
                          <div className="pt-1">
                            <button
                              type="button"
                              disabled={!canManageConfig}
                              onClick={() => setPendingAction(matchingSafeAction)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A] disabled:opacity-50 transition"
                            >
                              <Wrench className="w-3.5 h-3.5" />
                              Auto-Fix: {matchingSafeAction.label}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-[#111B21] border border-[#2A3942] rounded-lg p-3">
                <div className="text-[11px] font-semibold text-amber-300 mb-1">
                  Overall Root Cause Summary
                </div>
                <p className="text-[#AEBAC1] leading-relaxed">
                  {aiDiagnosis.report.likelyRootCause}
                </p>
              </div>
              <div className="bg-[#111B21] border border-[#2A3942] rounded-lg p-3">
                <div className="text-[11px] font-semibold text-[#25D366] mb-1">
                  Affected Files / Modules
                </div>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {aiDiagnosis.report.affectedModules.length > 0 ? (
                    aiDiagnosis.report.affectedModules.map((item) => (
                      <span
                        key={item}
                        className="px-2 py-0.5 rounded bg-[#202C33] border border-[#2A3942] text-[11px] font-mono text-[#E9EDEF]"
                      >
                        {item}
                      </span>
                    ))
                  ) : (
                    <span className="text-[#8696A0]">No specific failing module flagged</span>
                  )}
                </div>
              </div>
            </div>

            {aiDiagnosis.report.repairSteps.length > 0 && (
              <div>
                <div className="text-[11px] font-semibold text-white mb-1.5">
                  Prioritized Admin Action Checklist
                </div>
                <ol className="list-decimal list-inside space-y-1 text-xs text-[#AEBAC1]">
                  {aiDiagnosis.report.repairSteps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {aiDiagnosis.report.proposedSafeActions.length > 0 && (
              <div className="pt-2 border-t border-[#202C33] space-y-2">
                <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5" />
                  1-Click Safe Maintenance Fixes (Admin Confirmation Required)
                </div>
                <div className="flex flex-wrap gap-2">
                  {aiDiagnosis.report.proposedSafeActions.map((act) => (
                    <button
                      key={act.actionId}
                      type="button"
                      disabled={!canManageConfig}
                      onClick={() => setPendingAction(act)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#202C33] hover:bg-[#2A3942] border border-[#25D366]/40 text-[#25D366] disabled:opacity-50 transition"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      {act.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section 1B: Autonomous Source Repair Engine */}
      <DoctorAutonomousRepairSection
        canManageConfig={canManageConfig}
        repairMode={repairMode}
        autoRollbackOnFailure={autoRollbackOnFailure}
        onChangeRepairMode={(mode) => {
          setRepairMode(mode);
          void persistMonitoringConfig({ repairMode: mode });
          showToast(`Repair mode set to ${mode.replace('_', ' ')}.`);
        }}
        onChangeAutoRollback={(enabled) => {
          setAutoRollbackOnFailure(enabled);
          void persistMonitoringConfig({ autoRollbackOnFailure: enabled });
        }}
        onCopyText={(text, label) => {
          void copyTextWithFallback(text).then((ok) =>
            showToast(ok ? `${label} copied.` : `Failed to copy ${label}.`, !ok)
          );
        }}
        onShowToast={showToast}
        onAuditLog={onAuditLog}
      />

      {/* Section 2: Server & Backend Module Health Grid */}
      <div className="bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-bold text-white">Server & App Modules Health (A–Z)</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 bg-[#0B141A] border border-[#2A3942] rounded-xl p-1">
              <button
                type="button"
                onClick={() => setHealthCategory('all')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  healthCategory === 'all'
                    ? 'bg-[#2A3942] text-white'
                    : 'text-[#8696A0] hover:text-white'
                }`}
              >
                All ({moduleCounts.all + clientProbes.length})
              </button>
              <button
                type="button"
                onClick={() => setHealthCategory('problem')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  healthCategory === 'problem'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : 'text-rose-300/80 hover:bg-rose-500/10'
                }`}
              >
                Problem ({moduleCounts.totalProblem})
              </button>
              <button
                type="button"
                onClick={() => setHealthCategory('good')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  healthCategory === 'good'
                    ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                    : 'text-[#25D366]/80 hover:bg-[#25D366]/10'
                }`}
              >
                Good ({moduleCounts.totalGood})
              </button>
            </div>
          </div>
        </div>

        {visibleModules.length === 0 ? (
          <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-6 text-center text-xs text-[#8696A0]">
            {healthCategory === 'problem' ? (
              <>
                <ShieldCheck className="w-6 h-6 text-[#25D366] mx-auto mb-2" />
                Shob bhalo! No server module problems or warnings detected right now.
              </>
            ) : (
              'No modules match the Good category yet — run a scan.'
            )}
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {visibleModules.map((mod: DoctorModuleHealth) => {
            const st = STATUS_STYLE[mod.status];
            return (
              <div
                key={mod.moduleId}
                className={`bg-[#0B141A] border ${st.border} rounded-xl p-3.5 flex flex-col justify-between gap-2.5`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{mod.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {typeof mod.latencyMs === 'number' && (
                        <span className="text-[10px] font-mono text-[#8696A0] bg-[#202C33] px-1.5 py-0.5 rounded">
                          {mod.latencyMs}ms
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${st.badge}`}
                      >
                        {st.label}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#AEBAC1] leading-relaxed">{mod.summary}</p>
                  {mod.recommendedFix && (
                    <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                      Fix: {mod.recommendedFix}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-[#202C33]">
                  <span className="text-[10px] text-[#8696A0] truncate">
                    {(mod.affectedFiles || []).slice(0, 2).join(', ')}
                  </span>
                  <button
                    type="button"
                    disabled={aiAnalyzing}
                    onClick={() =>
                      void handleRunAiAnalysis({
                        focusModuleId: mod.moduleId,
                        question: `Analyze ${mod.title} (${mod.moduleId}) in detail, tell Admin what is wrong or risky, and give step-by-step instructions to fix it.`,
                        scrollToReport: true,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#25D366] hover:underline shrink-0"
                  >
                    <Bot className="w-3 h-3" />
                    Diagnose & Fix
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        )}

        {/* Client-side Live Probes */}
        {visibleProbes.length > 0 && (
          <div className="pt-3 border-t border-[#202C33] space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#AEBAC1]">
              <Activity className="w-3.5 h-3.5 text-[#25D366]" />
              Live Browser, API & Firestore Client Probes ({visibleProbes.length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {visibleProbes.map((cp) => {
                const st = STATUS_STYLE[cp.status];
                return (
                  <div
                    key={cp.moduleId}
                    className="bg-[#0B141A] border border-[#2A3942] rounded-xl px-3 py-2.5 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-white truncate">{cp.title}</span>
                        {typeof cp.latencyMs === 'number' && (
                          <span className="text-[10px] font-mono text-[#8696A0]">
                            {cp.latencyMs}ms
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8696A0] mt-0.5 leading-snug">{cp.summary}</p>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${st.badge}`}>
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Section 3: Centralized Automatic Error Feed */}
      <div className="bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white">Centralized App Error Feed</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | DoctorAlertStatus)}
              className="bg-[#0B141A] border border-[#2A3942] text-xs rounded-lg px-2.5 py-1.5 text-[#E9EDEF]"
            >
              <option value="open">Open Alerts</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
              <option value="all">All Statuses</option>
            </select>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'all' | DoctorAlertSource)}
              className="bg-[#0B141A] border border-[#2A3942] text-xs rounded-lg px-2.5 py-1.5 text-[#E9EDEF]"
            >
              <option value="all">All Modules</option>
              <option value="frontend">Frontend</option>
              <option value="api">Backend API</option>
              <option value="firebase">Firebase</option>
              <option value="ai">AI / Gemini</option>
              <option value="bank">NEXUS BANK</option>
              <option value="billing">Subscriptions</option>
              <option value="push">Push / SW</option>
              <option value="apk">APK / PWA</option>
            </select>
            <button
              type="button"
              onClick={() => void handleRefreshAlertsOnly()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs text-[#E9EDEF]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-6 text-center text-xs text-[#8696A0]">
            <ShieldCheck className="w-6 h-6 text-[#25D366] mx-auto mb-2" />
            No matching diagnostic alerts found in this filter.
          </div>
        ) : (
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {filteredAlerts.map((alert) => (
              <div
                key={alert.alertId}
                className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border uppercase ${
                        SEVERITY_BADGE[alert.severity] || SEVERITY_BADGE.medium
                      }`}
                    >
                      {alert.severity}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#202C33] text-[#AEBAC1] border border-[#2A3942]">
                      {alert.source}
                    </span>
                    <span className="text-xs font-semibold text-white">{alert.moduleName}</span>
                    {alert.errorCode && (
                      <span className="text-[10px] font-mono text-[#8696A0]">
                        [{alert.errorCode}]
                      </span>
                    )}
                    <span className="text-[10px] text-[#8696A0]">
                      {formatTime(alert.createdAtMs)}
                    </span>
                  </div>
                  <p className="text-xs text-[#E9EDEF] break-words">{alert.message}</p>
                  {alert.routeOrContext && (
                    <p className="text-[10px] font-mono text-[#8696A0] truncate">
                      Context: {alert.routeOrContext}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={aiAnalyzing}
                    onClick={() =>
                      void handleRunAiAnalysis({
                        focusAlertId: alert.alertId,
                        question: `Explain why alert "${alert.moduleName}: ${alert.message.slice(0, 120)}" happened and tell Admin the exact steps to fix it.`,
                        scrollToReport: true,
                      })
                    }
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#25D366]"
                  >
                    Explain & Fix
                  </button>
                  {alert.status === 'open' && (
                    <button
                      type="button"
                      disabled={updatingAlertId === alert.alertId}
                      onClick={() => void handleChangeAlertStatus(alert.alertId, 'acknowledged')}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-amber-300"
                    >
                      Ack
                    </button>
                  )}
                  {alert.status !== 'resolved' && (
                    <button
                      type="button"
                      disabled={updatingAlertId === alert.alertId}
                      onClick={() => void handleChangeAlertStatus(alert.alertId, 'resolved')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/35 text-[#25D366]"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 4: Recent Saved Audit Snapshots */}
      {snapshots.length > 0 && (
        <div className="bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-bold text-white">Recent Saved Diagnostic Snapshots</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {snapshots.map((snap) => {
              const st = STATUS_STYLE[snap.overallStatus] || STATUS_STYLE.warning;
              return (
                <div
                  key={snap.reportId}
                  className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#8696A0]">
                      {formatTime(snap.createdAtMs)} • {snap.environment || 'Server'}
                    </div>
                    <p className="text-xs text-[#E9EDEF] mt-0.5">{snap.summary}</p>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${st.badge}`}>
                    {st.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Section 5: Safe Repair Backups & Rollback */}
      {backups.length > 0 && (
        <div className="bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-amber-300" />
            <h3 className="text-sm font-bold text-white">Safe Fix Backups & Rollback</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {backups.slice(0, 6).map((bak) => (
              <div
                key={bak.backupId}
                className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{bak.label}</p>
                  <p className="text-[11px] text-[#8696A0]">
                    {formatTime(bak.createdAtMs)}
                    {bak.rolledBackAtMs ? ` • Rolled back` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canManageConfig || Boolean(bak.rolledBackAtMs) || executingAction}
                  onClick={() => setPendingRollback(bak)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#202C33] hover:bg-[#2A3942] border border-amber-500/35 text-amber-300 disabled:opacity-45 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  {bak.rolledBackAtMs ? 'Restored' : 'Rollback'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Confirmation Modal for Safe Auto-Fixes (No window.confirm) */}
      {pendingAction && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center">
                  <Wrench className="w-4 h-4 text-[#25D366]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Confirm Safe Repair Action</h4>
                  <p className="text-[11px] text-[#8696A0]">{pendingAction.label}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="text-[#8696A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#AEBAC1] leading-relaxed bg-[#0B141A] border border-[#2A3942] rounded-xl p-3">
              {pendingAction.description}
            </p>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={executingAction}
                onClick={() => setPendingAction(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingAction}
                onClick={() => void handleConfirmSafeAction()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A] disabled:opacity-60"
              >
                {executingAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Apply Safe Fix
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Backup Rollback (No window.confirm) */}
      {pendingRollback && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
                  <RotateCcw className="w-4 h-4 text-amber-300" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Confirm Backup Rollback</h4>
                  <p className="text-[11px] text-[#8696A0]">{pendingRollback.label}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingRollback(null)}
                className="text-[#8696A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#AEBAC1] leading-relaxed bg-[#0B141A] border border-[#2A3942] rounded-xl p-3">
              Restore the saved runtime snapshot captured at {formatTime(pendingRollback.createdAtMs)}. Security rules and secrets are never modified.
            </p>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={executingAction}
                onClick={() => setPendingRollback(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingAction}
                onClick={() => void handleConfirmRollback()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#0B141A] disabled:opacity-60"
              >
                {executingAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Rollback Snapshot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
