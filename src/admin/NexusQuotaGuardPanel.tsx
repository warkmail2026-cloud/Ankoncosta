import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Eye,
  FileText,
  FlaskConical,
  History,
  Lock,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldAlert,
  Sliders,
  Unlock,
  Wrench,
  XCircle,
} from 'lucide-react';
import { MaintenanceOverlay } from '../components/MaintenanceOverlay';
import {
  ackQuotaGuardNotifications,
  AppControlMode,
  fetchQuotaGuardAdminState,
  ProtectionPolicyMode,
  QuotaGuardAdminStatePayload,
  QuotaGuardConfig,
  QuotaGuardRestoreBlockedError,
  QuotaMetricKey,
  QuotaSimulationScenario,
  restoreQuotaGuardApplication,
  runQuotaGuardProbe,
  runQuotaGuardSimulation,
  saveQuotaGuardConfig,
  sendTestQuotaGuardAlert,
  setQuotaGuardMode,
} from '../services/quotaGuardService';

type ControlTabId =
  | 'overview'
  | 'usage'
  | 'warnings'
  | 'shutdown'
  | 'maintenance'
  | 'recovery'
  | 'notifications'
  | 'health'
  | 'logs'
  | 'history';

const CONTROL_TABS: Array<{
  id: ControlTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Quota Overview', icon: Activity },
  { id: 'usage', label: 'Firebase Usage', icon: Database },
  { id: 'warnings', label: 'Early Warning', icon: AlertTriangle },
  { id: 'shutdown', label: 'Emergency Shutdown', icon: Power },
  { id: 'maintenance', label: 'Maintenance Settings', icon: Wrench },
  { id: 'recovery', label: 'Recovery Monitoring', icon: Shield },
  { id: 'notifications', label: 'Admin Notifications', icon: Bell },
  { id: 'health', label: 'System Health', icon: Cpu },
  { id: 'logs', label: 'Activity Logs', icon: FileText },
  { id: 'history', label: 'Restoration History', icon: History },
];

const SIMULATION_SCENARIOS: Array<{
  id: QuotaSimulationScenario;
  label: string;
  detail: string;
}> = [
  { id: 'threshold_70', label: 'Simulate 70% Usage', detail: 'Early warning advisory state' },
  { id: 'threshold_80', label: 'Simulate 80% Alert', detail: 'Admin notification dispatch' },
  { id: 'threshold_90', label: 'Simulate 90% Critical', detail: 'Critical exhaustion alert' },
  { id: 'threshold_95', label: 'Simulate 95% Emergency', detail: 'Emergency alert & near cutoff' },
  { id: 'predict_12m', label: 'Predict 12m Exhaustion', detail: 'Test 10-15 min linear trend forecast' },
  { id: 'auto_shutdown', label: 'Test Auto Shutdown', detail: 'Enforce Quota Exhausted Maintenance' },
  { id: 'manual_shutdown', label: 'Test Manual Maintenance', detail: 'Enforce Technical Maintenance' },
  { id: 'recovery_ready', label: 'Simulate Recovery Alert', detail: 'Emit System Recovered + keep lock' },
  { id: 'firebase_unavailable', label: 'Simulate Firebase Down', detail: 'Control server stays up; restore blocked' },
  { id: 'control_server_unavailable', label: 'Simulate Control 503', detail: 'Trigger fail-safe guard handling' },
];

function formatNumber(val: number | null | undefined, unit = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Unavailable';
  const formatted = val >= 1000 ? Math.round(val).toLocaleString() : Number(val.toFixed(1)).toLocaleString();
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatTime(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return 'Never';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function modeTitle(mode: AppControlMode): string {
  if (mode === 'online') return 'APP ONLINE';
  if (mode === 'emergency') return 'EMERGENCY MAINTENANCE';
  if (mode === 'quota_exhausted') return 'DAILY QUOTA EXHAUSTED';
  return 'TECHNICAL MAINTENANCE';
}

function modeToneClass(mode: AppControlMode): string {
  if (mode === 'online') return 'text-[#25D366]';
  if (mode === 'emergency') return 'text-rose-400';
  if (mode === 'quota_exhausted') return 'text-amber-300';
  return 'text-sky-300';
}

function sourceLabel(source: string): string {
  if (source === 'gcp_monitoring') return 'Cloud Monitoring';
  if (source === 'runtime_telemetry') return 'Runtime Telemetry';
  if (source === 'simulation') return 'Safe Simulation';
  return 'Unavailable';
}

export const NexusQuotaGuardPanel: React.FC<{
  onNotifyToast?: (msg: string, isError?: boolean) => void;
}> = ({ onNotifyToast }) => {
  const [tab, setTab] = useState<ControlTabId>('overview');
  const [state, setState] = useState<QuotaGuardAdminStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [draftConfig, setDraftConfig] = useState<QuotaGuardConfig | null>(null);
  const [emailsInput, setEmailsInput] = useState('');
  const [activeMessageProfile, setActiveMessageProfile] = useState<
    'quota_exhausted' | 'emergency' | 'technical' | 'scheduled'
  >('quota_exhausted');
  const [previewOverlayOpen, setPreviewOverlayOpen] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [customModeReason, setCustomModeReason] = useState('');
  const [logCategoryFilter, setLogCategoryFilter] = useState<string>('all');
  const [logSearch, setLogSearch] = useState('');

  const notify = useCallback(
    (msg: string, isError = false) => {
      if (isError) setErrorBanner(msg);
      else setErrorBanner(null);
      onNotifyToast?.(msg, isError);
    },
    [onNotifyToast]
  );

  const loadState = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const data = await fetchQuotaGuardAdminState();
      setState(data);
      setDraftConfig(data.config);
      setEmailsInput((data.config.notifications.alertEmails || []).join(', '));
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach independent Control Server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadState(false);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadState]);

  const handleSaveConfig = async (patch?: Partial<QuotaGuardConfig>) => {
    if (!draftConfig && !patch) return;
    setBusyAction('save_config');
    try {
      const payload: Partial<QuotaGuardConfig> = patch || {
        policyMode: draftConfig!.policyMode,
        monitoringIntervalSec: draftConfig!.monitoringIntervalSec,
        recoveryCheckIntervalSec: draftConfig!.recoveryCheckIntervalSec,
        failSafeClosedOnServerOutage: draftConfig!.failSafeClosedOnServerOutage,
        thresholds: draftConfig!.thresholds,
        budgets: draftConfig!.budgets,
        notifications: {
          ...draftConfig!.notifications,
          alertEmails: emailsInput
            .split(',')
            .map((e) => e.trim())
            .filter((e) => e.includes('@')),
        },
        maintenanceMessages: draftConfig!.maintenanceMessages,
      };
      await saveQuotaGuardConfig(payload);
      await loadState(false);
      notify('Quota Guard configuration persisted independently.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save configuration.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSwitchMode = async (mode: Exclude<AppControlMode, 'online'>) => {
    setBusyAction(`mode_${mode}`);
    try {
      await setQuotaGuardMode(
        mode,
        customModeReason.trim() || `Administrator enabled ${modeTitle(mode)}.`
      );
      setCustomModeReason('');
      await loadState(false);
      notify(`${modeTitle(mode)} is now active. All user endpoints locked with Admin bypass.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to switch application mode.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunProbe = async () => {
    setBusyAction('probe');
    try {
      const res = await runQuotaGuardProbe();
      await loadState(false);
      const passedCount = res.probe.checks.filter((c) => c.ok).length;
      notify(
        res.probe.allSevenRestoreChecksPassed
          ? `All ${passedCount}/7 live service verification checks passed.`
          : `${passedCount}/7 checks passed. Some services remain degraded.`,
        !res.probe.allSevenRestoreChecksPassed
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to execute 7-check probe.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteRestore = async () => {
    setBusyAction('restore');
    try {
      const res = await restoreQuotaGuardApplication();
      setRestoreConfirmOpen(false);
      await loadState(false);
      notify(
        res.restored
          ? 'NEXUS CHAT PRO verified 7/7 checks and is back online.'
          : 'Restore request processed.'
      );
    } catch (err) {
      if (err instanceof QuotaGuardRestoreBlockedError) {
        await loadState(false);
        const failedNames = err.probe.checks
          .filter((c) => !c.ok)
          .map((c) => c.label)
          .join(', ');
        notify(`Restore refused — unhealthy check(s): ${failedNames}`, true);
      } else {
        notify(err instanceof Error ? err.message : 'Unable to restore application.', true);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunSimulation = async (scenario: QuotaSimulationScenario) => {
    setBusyAction(`sim_${scenario}`);
    try {
      const res = await runQuotaGuardSimulation(scenario);
      await loadState(false);
      notify(res.assertion || `Simulation "${scenario}" executed safely.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Simulation execution failed.', true);
    } finally {
      setBusyAction(null);
    }
  };

  const metrics = state?.metrics || [];
  const probe = state?.probe || null;
  const unreadAlerts = useMemo(
    () => (state?.notifications || []).filter((n) => !n.read).length,
    [state?.notifications]
  );

  const earliestPredictionMetric = useMemo(() => {
    const candidates = metrics.filter(
      (m) => typeof m.estimatedExhaustionMinutes === 'number' && m.estimatedExhaustionMinutes > 0
    );
    candidates.sort(
      (a, b) => (a.estimatedExhaustionMinutes || 999999) - (b.estimatedExhaustionMinutes || 999999)
    );
    return candidates[0] || null;
  }, [metrics]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return (state?.auditLogs || []).filter((entry) => {
      if (logCategoryFilter !== 'all' && entry.category !== logCategoryFilter) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q) ||
        entry.actor.toLowerCase().includes(q)
      );
    });
  }, [state?.auditLogs, logCategoryFilter, logSearch]);

  if (loading && !state) {
    return (
      <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-8 flex items-center justify-center gap-3 text-sm text-[#8696A0]">
        <RefreshCw className="w-4 h-4 animate-spin text-[#25D366]" />
        <span>Loading Independent NEXUS Quota Guard Pro Control Plane...</span>
      </div>
    );
  }

  const currentMode: AppControlMode = state?.status.mode || 'online';
  const recoveryState = state?.status.recoveryState || 'normal';

  return (
    <div className="space-y-5 text-[#E9EDEF] overflow-x-hidden">
      {/* Top Control Header */}
      <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8696A0]">
              <span className="font-semibold text-[#25D366]">NEXUS APP CONTROL CENTER</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {state?.serverRuntime.storageBackend || 'independent-store'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {state?.admin.verificationMode === 'independent_roster_cache'
                  ? 'Independent Auth Cache'
                  : 'Verified Admin'}
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-display font-bold tracking-tight flex flex-wrap items-center gap-2.5">
              <span>Status:</span>
              <span className={modeToneClass(currentMode)}>{modeTitle(currentMode)}</span>
            </h2>
            <p className="text-xs text-[#8696A0] leading-relaxed">
              {state?.status.modeReason || 'Independent monitoring active across Firebase & runtime telemetry.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadState(false)}
              disabled={busyAction !== null}
              className="min-h-[44px] px-4 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-2 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'probe' ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRunProbe()}
              disabled={busyAction !== null}
              className="min-h-[44px] px-4 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-2 transition-colors"
            >
              <Shield className="w-3.5 h-3.5 text-[#25D366]" />
              <span>{busyAction === 'probe' ? 'Probing 7 Checks...' : 'Verify Health (7 Checks)'}</span>
            </button>

            {currentMode !== 'online' && (
              <button
                type="button"
                onClick={() => setRestoreConfirmOpen(true)}
                disabled={busyAction !== null}
                className="min-h-[44px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2 transition-colors shadow-lg shadow-[#25D366]/15"
              >
                <Unlock className="w-4 h-4" />
                <span>RESTORE APPLICATION</span>
              </button>
            )}
          </div>
        </div>

        {/* Simulation Active Banner */}
        {state?.simulation.active && (
          <div className="pt-3 border-t border-[#1F2C34] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5 text-amber-300">
              <FlaskConical className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Safe Simulation Mode Active ({state.simulation.scenario})
                </p>
                <p className="text-[#8696A0]">
                  Simulated values are isolated in Control Server state and never alter Firebase billing or production data.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRunSimulation('reset')}
              disabled={busyAction !== null}
              className="min-h-[40px] px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Simulation</span>
            </button>
          </div>
        )}

        {/* Recovery Ready Notification Strip */}
        {currentMode !== 'online' && recoveryState === 'recovered_awaiting_restore' && (
          <div className="pt-3 border-t border-[#1F2C34] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5 text-[#25D366]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  NEXUS SYSTEM RECOVERED — Firebase services are available again
                </p>
                <p className="text-[#AEBAC1] mt-0.5">
                  Application remains safely locked until an administrator verifies health checks and clicks RESTORE APPLICATION.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRestoreConfirmOpen(true)}
              className="min-h-[40px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] font-bold shrink-0"
            >
              Review &amp; Restore
            </button>
          </div>
        )}

        {/* Error Feedback */}
        {errorBanner && (
          <div className="pt-3 border-t border-[#1F2C34] flex items-start gap-2 text-xs text-rose-300">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
        )}
      </div>

      {/* Horizontal 10-Category Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {CONTROL_TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap inline-flex items-center gap-2 transition-colors border ${
                active
                  ? 'bg-[#25D366]/12 border-[#25D366]/40 text-[#25D366] font-semibold'
                  : 'bg-[#111B21] border-[#1F2C34] text-[#AEBAC1] hover:text-[#E9EDEF] hover:border-[#2A3942]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
              {item.id === 'notifications' && unreadAlerts > 0 && (
                <span className="font-mono tabular-nums text-[11px] text-amber-300">
                  ({unreadAlerts})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: QUOTA OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-4">
          {/* Cloud Monitoring Setup Advisory if not yet configured */}
          {probe && probe.monitoringApiStatus !== 'active' && (
            <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-amber-300">
                  Cloud Monitoring API Scope Status · {probe.monitoringApiStatus}
                </p>
                <p className="text-[#8696A0] leading-relaxed">
                  {probe.monitoringApiDetail} Firestore, Auth, Storage, and Network runtime operations tracked inside the app remain live via Runtime Telemetry; metrics not emitted directly display as Unavailable rather than guessing numbers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('health')}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] hover:border-[#25D366]/40 text-xs font-medium text-[#E9EDEF] shrink-0"
              >
                Setup Guide
              </button>
            </div>
          )}

          {/* Primary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 space-y-1.5">
              <div className="text-xs text-[#8696A0]">Protection Policy</div>
              <div className="text-base font-display font-bold text-[#E9EDEF]">
                {state?.config.policyMode === 'smart_protection'
                  ? 'Smart Protection'
                  : state?.config.policyMode === 'automatic'
                    ? 'Automatic Guard'
                    : 'Manual Control'}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#8696A0]">
                Check cadence · {state?.config.monitoringIntervalSec || 60}s
              </div>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 space-y-1.5">
              <div className="text-xs text-[#8696A0]">7-Check Health Gate</div>
              <div className="text-base font-display font-bold font-mono tabular-nums text-[#E9EDEF]">
                {probe ? `${probe.checks.filter((c) => c.ok).length} / ${probe.checks.length} Healthy` : 'Pending Probe'}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#8696A0]">
                Last verified · {formatTime(probe?.checkedAtMs)}
              </div>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 space-y-1.5">
              <div className="text-xs text-[#8696A0]">Exhaustion Forecast</div>
              <div className="text-base font-display font-bold font-mono tabular-nums text-[#E9EDEF]">
                {earliestPredictionMetric
                  ? `${earliestPredictionMetric.estimatedExhaustionMinutes} min`
                  : 'No Immediate Risk'}
              </div>
              <div className="text-[11px] text-[#8696A0] truncate">
                {earliestPredictionMetric
                  ? `${earliestPredictionMetric.label} · ${earliestPredictionMetric.predictionText}`
                  : 'Insufficient data for accurate prediction.'}
              </div>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 space-y-1.5">
              <div className="text-xs text-[#8696A0]">Admin Alert Inbox</div>
              <div className="text-base font-display font-bold font-mono tabular-nums text-[#E9EDEF]">
                {unreadAlerts} Unread
              </div>
              <div className="text-[11px] text-[#8696A0]">
                Channels · {[
                  state?.config.notifications.inAppEnabled && 'In-App',
                  state?.config.notifications.emailEnabled && 'Email',
                  state?.config.notifications.pushEnabled && 'Push',
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Muted'}
              </div>
            </div>
          </div>

          {/* Core Quotas Summary + Quick Emergency Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-display font-bold">Live Quota Consumption</h3>
                <button
                  type="button"
                  onClick={() => setTab('usage')}
                  className="text-xs text-[#25D366] hover:underline"
                >
                  View all 8 categories
                </button>
              </div>
              <div className="space-y-3.5">
                {metrics.slice(0, 6).map((m) => {
                  const pct = m.usagePct ?? 0;
                  const barColor =
                    m.health === 'exhausted' || m.health === 'critical'
                      ? 'bg-rose-500'
                      : m.health === 'warning' || m.health === 'elevated'
                        ? 'bg-amber-400'
                        : m.source === 'unavailable'
                          ? 'bg-[#2A3942]'
                          : 'bg-[#25D366]';
                  return (
                    <div key={m.key} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#E9EDEF]">{m.label}</span>
                        <span className="font-mono tabular-nums text-[#8696A0]">
                          {m.dailyUsage !== null
                            ? `${formatNumber(m.dailyUsage)} / ${formatNumber(m.dailyLimit, m.unit)} (${pct}%)`
                            : 'Unavailable'}
                          {' · '}
                          {sourceLabel(m.source)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#0B141A] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                          style={{ width: `${Math.min(100, Math.max(m.source === 'unavailable' ? 0 : 2, pct))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-3.5">
              <h3 className="text-sm font-display font-bold">Instant Application Mode</h3>
              <p className="text-xs text-[#8696A0] leading-relaxed">
                Lock all normal user messaging, games, bank, music, and user APIs immediately while retaining full Admin verification.
              </p>

              <input
                type="text"
                value={customModeReason}
                onChange={(e) => setCustomModeReason(e.target.value)}
                placeholder="Optional audit reason..."
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] focus:border-[#25D366]/60 outline-none text-xs text-[#E9EDEF]"
              />

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void handleSwitchMode('emergency')}
                  disabled={busyAction !== null}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center justify-between"
                >
                  <span>Activate Emergency Maintenance</span>
                  <ShieldAlert className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchMode('quota_exhausted')}
                  disabled={busyAction !== null}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/30 text-amber-200 text-xs font-semibold flex items-center justify-between"
                >
                  <span>Activate Daily Quota Exhausted</span>
                  <Lock className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchMode('technical')}
                  disabled={busyAction !== null}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/30 text-sky-200 text-xs font-semibold flex items-center justify-between"
                >
                  <span>Activate Technical Maintenance</span>
                  <Wrench className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FIREBASE USAGE */}
      {tab === 'usage' && draftConfig && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold">8-Category Quota Telemetry &amp; Budgets</h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Reads directly from Google Cloud Monitoring v3 where permitted, or live server/client telemetry counters. Edit budgets to match your Spark or Blaze plan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                disabled={busyAction !== null}
                className="min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2 shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Limits</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1F2C34] text-[#8696A0]">
                    <th className="py-2.5 pr-3 font-medium">Service Metric</th>
                    <th className="py-2.5 px-3 font-medium">Source</th>
                    <th className="py-2.5 px-3 font-medium">Daily Usage</th>
                    <th className="py-2.5 px-3 font-medium">Daily Limit</th>
                    <th className="py-2.5 px-3 font-medium">Monthly Usage</th>
                    <th className="py-2.5 px-3 font-medium">Usage %</th>
                    <th className="py-2.5 px-3 font-medium">Growth / hr</th>
                    <th className="py-2.5 pl-3 font-medium">Prediction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F2C34]">
                  {metrics.map((m) => (
                    <tr key={m.key} className="align-middle">
                      <td className="py-3 pr-3 font-medium text-[#E9EDEF]">{m.label}</td>
                      <td className="py-3 px-3 text-[#AEBAC1]">{sourceLabel(m.source)}</td>
                      <td className="py-3 px-3 font-mono tabular-nums">
                        {formatNumber(m.dailyUsage, m.unit)}
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="number"
                          min={1}
                          value={draftConfig.budgets[m.key]?.dailyLimit ?? m.dailyLimit}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setDraftConfig((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    budgets: {
                                      ...prev.budgets,
                                      [m.key]: { ...prev.budgets[m.key], dailyLimit: val },
                                    },
                                  }
                                : prev
                            );
                          }}
                          className="w-28 min-h-[38px] px-2.5 rounded-lg bg-[#0B141A] border border-[#1F2C34] font-mono tabular-nums text-xs text-[#E9EDEF]"
                        />
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums">
                        {formatNumber(m.monthlyUsage, m.unit)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums">
                        {m.usagePct !== null ? `${m.usagePct}%` : 'Unavailable'}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#8696A0]">
                        {m.usageGrowthPctPerHour !== null ? `${m.usageGrowthPctPerHour}%/h` : '—'}
                      </td>
                      <td className="py-3 pl-3 text-[#AEBAC1] max-w-[230px]">{m.predictionText}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EARLY WARNING */}
      {tab === 'warnings' && draftConfig && (
        <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-5 max-w-4xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold">Early Warning &amp; Linear Prediction Thresholds</h3>
              <p className="text-xs text-[#8696A0] mt-0.5">
                Alerts fire ahead of exhaustion (default 70%, 80%, 90%, 95%, 100%) and forecast 10–15 minutes before daily limits run out.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveConfig()}
              disabled={busyAction !== null}
              className="min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2 shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Thresholds</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {(
              [
                ['warningPct', 'Warning Threshold (%)'],
                ['adminAlertPct', 'Admin Alert Threshold (%)'],
                ['criticalPct', 'Critical Threshold (%)'],
                ['emergencyPct', 'Emergency Threshold (%)'],
                ['smartCutoffPct', 'Smart Verified Cutoff (%)'],
                ['predictionWindowMaxMin', 'Early Prediction Lead (Min)'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="space-y-1.5 block">
                <span className="text-[#8696A0] font-medium block">{label}</span>
                <input
                  type="number"
                  min={5}
                  max={99}
                  value={draftConfig.thresholds[field]}
                  onChange={(e) => {
                    const v = Number(e.target.value) || 0;
                    setDraftConfig((prev) =>
                      prev
                        ? { ...prev, thresholds: { ...prev.thresholds, [field]: v } }
                        : prev
                    );
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] font-mono tabular-nums text-[#E9EDEF]"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: EMERGENCY SHUTDOWN + POLICY + SAFE SIMULATIONS */}
      {tab === 'shutdown' && draftConfig && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold">Automatic Protection Policies</h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Auto-shutdown triggers ONLY on verified exhaustion or sustained unavailability — never on noisy single-sample prediction spikes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                disabled={busyAction !== null}
                className="min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2 shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Apply Policy</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'manual',
                    title: 'Mode 1 · Manual Control',
                    desc: 'Send early warnings and admin alerts only. Maintenance activates strictly when an Admin clicks shutdown.',
                  },
                  {
                    id: 'automatic',
                    title: 'Mode 2 · Automatic Guard',
                    desc: 'Automatically switches to Maintenance Mode upon verified quota exhaustion or consecutive core service unavailability.',
                  },
                  {
                    id: 'smart_protection',
                    title: 'Mode 3 · Smart Protection',
                    desc: 'Fires 10–15 min exhaustion prediction alerts early and locks safely before hard quota corruption at verified cutoff.',
                  },
                ] as Array<{ id: ProtectionPolicyMode; title: string; desc: string }>
              ).map((p) => {
                const selected = draftConfig.policyMode === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setDraftConfig((prev) => (prev ? { ...prev, policyMode: p.id } : prev))
                    }
                    className={`text-left p-4 rounded-xl border transition-colors space-y-1.5 ${
                      selected
                        ? 'bg-[#25D366]/10 border-[#25D366]/50'
                        : 'bg-[#0B141A] border-[#1F2C34] hover:border-[#2A3942]'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#E9EDEF]">{p.title}</div>
                    <p className="text-[11px] text-[#8696A0] leading-relaxed">{p.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-[#1F2C34] flex items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-semibold text-[#E9EDEF]">Fail-Safe Closed on Control Server Outage</div>
                <p className="text-[#8696A0] mt-0.5">
                  When online clients cannot reach the independent control plane after repeated verification retries, pause user operations safely until verified.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraftConfig((prev) =>
                    prev
                      ? { ...prev, failSafeClosedOnServerOutage: !prev.failSafeClosedOnServerOutage }
                      : prev
                  )
                }
                className={`min-h-[40px] px-4 rounded-xl font-semibold shrink-0 border ${
                  draftConfig.failSafeClosedOnServerOutage
                    ? 'bg-[#25D366]/15 border-[#25D366]/45 text-[#25D366]'
                    : 'bg-[#0B141A] border-[#1F2C34] text-[#8696A0]'
                }`}
              >
                {draftConfig.failSafeClosedOnServerOutage ? 'Enabled' : 'Disabled'}
              </button>
            </div>
          </div>

          {/* Safe Simulation Suite */}
          <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#25D366]" />
                  <span>Safe Protection &amp; Failover Simulation Suite</span>
                </h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Verify threshold warnings, linear exhaustion prediction, maintenance UI, recovery alerts, and Control Server failover without touching real Firebase quota.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRunSimulation('reset')}
                disabled={busyAction !== null}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-1.5 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear Simulations</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {SIMULATION_SCENARIOS.map((sc) => {
                const running = busyAction === `sim_${sc.id}`;
                const activeSim = state?.simulation.scenario === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => void handleRunSimulation(sc.id)}
                    disabled={busyAction !== null}
                    className={`min-h-[58px] p-3 rounded-xl text-left border transition-colors ${
                      activeSim
                        ? 'bg-amber-500/15 border-amber-500/40'
                        : 'bg-[#0B141A] hover:bg-[#162127] border-[#1F2C34]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#E9EDEF] truncate">
                      {running ? 'Running...' : sc.label}
                    </div>
                    <div className="text-[11px] text-[#8696A0] mt-0.5 line-clamp-1">{sc.detail}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: MAINTENANCE SETTINGS */}
      {tab === 'maintenance' && draftConfig && (
        <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4 max-w-4xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold">Editable Maintenance Screen Copy</h3>
              <p className="text-xs text-[#8696A0] mt-0.5">
                Customize dark-mode NEXUS maintenance screens per incident type. Technical Firebase errors are never leaked to normal users.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewOverlayOpen(true)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-2"
              >
                <Eye className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Preview Screen</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                disabled={busyAction !== null}
                className="min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Messages</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['quota_exhausted', 'Daily Limit Over'],
                ['emergency', 'Emergency Shutdown'],
                ['technical', 'Technical Maintenance'],
                ['scheduled', 'Scheduled Window'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveMessageProfile(k)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium border ${
                  activeMessageProfile === k
                    ? 'bg-[#25D366]/15 border-[#25D366]/45 text-[#25D366]'
                    : 'bg-[#0B141A] border-[#1F2C34] text-[#8696A0]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1.5 block">
              <span className="text-[#8696A0] font-medium block">Headline</span>
              <input
                type="text"
                value={draftConfig.maintenanceMessages[activeMessageProfile].headline}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftConfig((prev) =>
                    prev
                      ? {
                          ...prev,
                          maintenanceMessages: {
                            ...prev.maintenanceMessages,
                            [activeMessageProfile]: {
                              ...prev.maintenanceMessages[activeMessageProfile],
                              headline: val,
                            },
                          },
                        }
                      : prev
                  );
                }}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-[#E9EDEF]"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-[#8696A0] font-medium block">Subheadline</span>
              <input
                type="text"
                value={draftConfig.maintenanceMessages[activeMessageProfile].subheadline}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftConfig((prev) =>
                    prev
                      ? {
                          ...prev,
                          maintenanceMessages: {
                            ...prev.maintenanceMessages,
                            [activeMessageProfile]: {
                              ...prev.maintenanceMessages[activeMessageProfile],
                              subheadline: val,
                            },
                          },
                        }
                      : prev
                  );
                }}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-[#E9EDEF]"
              />
            </label>

            <label className="space-y-1.5 block sm:col-span-2">
              <span className="text-[#8696A0] font-medium block">Notice Message</span>
              <textarea
                rows={4}
                value={draftConfig.maintenanceMessages[activeMessageProfile].message}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftConfig((prev) =>
                    prev
                      ? {
                          ...prev,
                          maintenanceMessages: {
                            ...prev.maintenanceMessages,
                            [activeMessageProfile]: {
                              ...prev.maintenanceMessages[activeMessageProfile],
                              message: val,
                            },
                          },
                        }
                      : prev
                  );
                }}
                className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-[#E9EDEF]"
              />
            </label>

            <label className="space-y-1.5 block sm:col-span-2">
              <span className="text-[#8696A0] font-medium block">Status Window Label</span>
              <input
                type="text"
                value={draftConfig.maintenanceMessages[activeMessageProfile].windowLabel}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftConfig((prev) =>
                    prev
                      ? {
                          ...prev,
                          maintenanceMessages: {
                            ...prev.maintenanceMessages,
                            [activeMessageProfile]: {
                              ...prev.maintenanceMessages[activeMessageProfile],
                              windowLabel: val,
                            },
                          },
                        }
                      : prev
                  );
                }}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-[#E9EDEF]"
              />
            </label>
          </div>
        </div>
      )}

      {/* TAB 6: RECOVERY MONITORING */}
      {tab === 'recovery' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold">7-Check Pre-Restore Verification Gate</h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Continuous probes detect recovery and notify admins, but app restoration ONLY succeeds manually when all 7 real infrastructure checks pass.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRunProbe()}
                  disabled={busyAction !== null}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF] inline-flex items-center gap-2"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'probe' ? 'animate-spin' : ''}`} />
                  <span>Run Live 7-Check Probe</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreConfirmOpen(true)}
                  disabled={busyAction !== null || currentMode === 'online'}
                  className="min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-45 text-[#0B141A] text-xs font-bold inline-flex items-center gap-2"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>{currentMode === 'online' ? 'Already Online' : 'RESTORE APPLICATION'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(probe?.checks || []).map((chk) => (
                <div
                  key={chk.key}
                  className="p-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      {chk.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <span className="truncate">{chk.label}</span>
                    </div>
                    <p className="text-[11px] text-[#8696A0] leading-relaxed">{chk.detail}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-[11px] font-semibold ${
                        chk.ok ? 'text-[#25D366]' : 'text-rose-400'
                      }`}
                    >
                      {chk.statusText}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#8696A0]">
                      {chk.latencyMs}ms
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: ADMIN NOTIFICATIONS */}
      {tab === 'notifications' && draftConfig && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold">Multi-Channel Admin Alerts &amp; Preferences</h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Configure In-App, Email, and Web Push delivery for Quota Warnings, Emergency Shutdowns, and System Recovery alerts.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    setBusyAction('test_alert');
                    try {
                      await sendTestQuotaGuardAlert();
                      await loadState(false);
                      notify('Dispatched test alert across configured notification channels.');
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Test alert failed.', true);
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  disabled={busyAction !== null}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF]"
                >
                  Send Test Alert
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveConfig()}
                  disabled={busyAction !== null}
                  className="min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Channels</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {(
                [
                  ['inAppEnabled', 'In-App Admin Inbox'],
                  ['emailEnabled', 'Email Dispatch (SMTP/Resend)'],
                  ['pushEnabled', 'Web Push Notification'],
                ] as const
              ).map(([field, lbl]) => (
                <button
                  key={field}
                  type="button"
                  onClick={() =>
                    setDraftConfig((prev) =>
                      prev
                        ? {
                            ...prev,
                            notifications: {
                              ...prev.notifications,
                              [field]: !prev.notifications[field],
                            },
                          }
                        : prev
                    )
                  }
                  className={`min-h-[48px] px-4 rounded-xl border flex items-center justify-between ${
                    draftConfig.notifications[field]
                      ? 'bg-[#25D366]/10 border-[#25D366]/45 text-[#E9EDEF]'
                      : 'bg-[#0B141A] border-[#1F2C34] text-[#8696A0]'
                  }`}
                >
                  <span className="font-medium">{lbl}</span>
                  <span className="font-mono text-[11px]">
                    {draftConfig.notifications[field] ? 'ON' : 'OFF'}
                  </span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1.5 sm:col-span-2 block">
                <span className="text-[#8696A0] font-medium block">Alert Recipient Emails (comma-separated)</span>
                <input
                  type="text"
                  value={emailsInput}
                  onChange={(e) => setEmailsInput(e.target.value)}
                  placeholder="admin@example.com, ops@example.com"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-[#E9EDEF]"
                />
              </label>

              <label className="space-y-1.5 block">
                <span className="text-[#8696A0] font-medium block">Cooldown (Minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={draftConfig.notifications.cooldownMinutes}
                  onChange={(e) =>
                    setDraftConfig((prev) =>
                      prev
                        ? {
                            ...prev,
                            notifications: {
                              ...prev.notifications,
                              cooldownMinutes: Math.max(1, Number(e.target.value) || 15),
                            },
                          }
                        : prev
                    )
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] font-mono tabular-nums text-[#E9EDEF]"
                />
              </label>
            </div>
          </div>

          <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold">Alert Delivery Feed</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await ackQuotaGuardNotifications();
                    await loadState(false);
                  }}
                  className="text-xs text-[#25D366] hover:underline"
                >
                  Mark all read
                </button>
                <span className="text-[#8696A0]">·</span>
                <button
                  type="button"
                  onClick={async () => {
                    await ackQuotaGuardNotifications({ clearAll: true });
                    await loadState(false);
                  }}
                  className="text-xs text-rose-400 hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>

            {(state?.notifications || []).length === 0 ? (
              <p className="text-xs text-[#8696A0] py-4">No quota or recovery notifications recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#1F2C34]">
                {(state?.notifications || []).map((n) => (
                  <div key={n.id} className="py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 font-semibold text-[#E9EDEF]">
                        <span>{n.title}</span>
                        {!n.read && <span className="text-[#25D366] font-mono text-[11px]">NEW</span>}
                      </div>
                      <p className="text-[#AEBAC1] whitespace-pre-line">{n.summary}</p>
                      <p className="text-[11px] text-[#8696A0] whitespace-pre-line">{n.body}</p>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="font-mono tabular-nums text-[11px] text-[#8696A0]">
                        {formatTime(n.timestampMs)}
                      </div>
                      <div className="text-[11px] text-[#8696A0]">
                        Delivered · {n.channelsSucceeded.join(', ') || 'in_app'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 8: SYSTEM HEALTH */}
      {tab === 'health' && (
        <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
          <h3 className="text-sm font-display font-bold">Independent Control Plane Runtime &amp; IAM Diagnostics</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] space-y-1">
              <div className="text-[#8696A0]">Control State Storage</div>
              <div className="font-mono text-[#E9EDEF]">{state?.serverRuntime.storageBackend}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] space-y-1">
              <div className="text-[#8696A0]">Firebase Project ID</div>
              <div className="font-mono text-[#E9EDEF] truncate">{state?.serverRuntime.projectId || 'Not set'}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] space-y-1">
              <div className="text-[#8696A0]">Firestore Database ID</div>
              <div className="font-mono text-[#E9EDEF] truncate">
                {state?.serverRuntime.firestoreDatabaseId}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] space-y-1">
              <div className="text-[#8696A0]">Storage Bucket</div>
              <div className="font-mono text-[#E9EDEF] truncate">{state?.serverRuntime.storageBucket}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] space-y-1">
              <div className="text-[#8696A0]">Server Uptime / Memory</div>
              <div className="font-mono tabular-nums text-[#E9EDEF]">
                {state?.serverRuntime.uptimeSec || 0}s · {state?.serverRuntime.memRssMb || 0} MB RSS
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#1F2C34] space-y-1">
              <div className="text-[#8696A0]">Cloud Monitoring v3 API</div>
              <div className="font-mono text-[#E9EDEF]">{probe?.monitoringApiStatus || 'unknown'}</div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#0B141A] border border-[#1F2C34] space-y-2 text-xs">
            <div className="font-semibold text-[#E9EDEF]">
              Enable Exact Google Cloud Monitoring Quota Metrics (Optional Server IAM Role)
            </div>
            <p className="text-[#8696A0] leading-relaxed">
              For exact project-wide Cloud Monitoring time-series across Firestore, Storage, Functions, Auth, and Network Egress, grant <span className="font-mono text-[#E9EDEF]">roles/monitoring.viewer</span> to your Firebase Service Account JSON (`FIREBASE_SERVICE_ACCOUNT_JSON`). For persistent state across stateless Netlify invocations, set <span className="font-mono text-[#E9EDEF]">QUOTA_GUARD_KV_REST_URL</span> + <span className="font-mono text-[#E9EDEF]">QUOTA_GUARD_KV_REST_TOKEN</span> (Upstash Redis REST) or secondary Firebase config.
            </p>
          </div>
        </div>
      )}

      {/* TAB 9: ACTIVITY LOGS */}
      {tab === 'logs' && (
        <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-sm font-display font-bold">Independent Quota Guard Audit Logs</h3>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logCategoryFilter}
                onChange={(e) => setLogCategoryFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-xs text-[#E9EDEF]"
              >
                <option value="all">All Categories</option>
                <option value="protection">Protection</option>
                <option value="threshold">Thresholds</option>
                <option value="recovery">Recovery</option>
                <option value="restore">Restore</option>
                <option value="notification">Notifications</option>
                <option value="config">Config</option>
                <option value="simulation">Simulation</option>
              </select>
              <input
                type="search"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter logs..."
                className="min-h-[40px] px-3 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-xs text-[#E9EDEF]"
              />
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <p className="text-xs text-[#8696A0] py-4">No matching audit entries recorded.</p>
          ) : (
            <div className="divide-y divide-[#1F2C34] text-xs">
              {filteredLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono uppercase text-[11px] text-[#25D366]">{log.category}</span>
                      <span className="text-[#8696A0]">·</span>
                      <span className="font-semibold text-[#E9EDEF]">{log.action}</span>
                      <span className="text-[#8696A0]">·</span>
                      <span className="text-[#8696A0] truncate">{log.actor}</span>
                    </div>
                    <p className="text-[#AEBAC1] break-words">{log.detail}</p>
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-[#8696A0] shrink-0">
                    {formatTime(log.timestampMs)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 10: RESTORATION HISTORY */}
      {tab === 'history' && (
        <div className="rounded-2xl bg-[#111B21] border border-[#1F2C34] p-4 sm:p-5 space-y-4">
          <h3 className="text-sm font-display font-bold">Outage &amp; Restoration History Ledger</h3>
          {(state?.restorationHistory || []).length === 0 ? (
            <p className="text-xs text-[#8696A0] py-4">
              No restoration events recorded yet. Completed incidents verified through the 7-check restore flow appear here.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1F2C34] text-[#8696A0]">
                    <th className="py-2.5 pr-3 font-medium">Outage Mode</th>
                    <th className="py-2.5 px-3 font-medium">Started</th>
                    <th className="py-2.5 px-3 font-medium">Restored At</th>
                    <th className="py-2.5 px-3 font-medium">Duration</th>
                    <th className="py-2.5 px-3 font-medium">Verified Checks</th>
                    <th className="py-2.5 pl-3 font-medium">Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F2C34]">
                  {(state?.restorationHistory || []).map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 pr-3 font-semibold text-[#E9EDEF]">
                        <div>{modeTitle(item.triggerMode)}</div>
                        <div className="text-[11px] font-normal text-[#8696A0] truncate max-w-[220px]">
                          {item.triggerReason}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#8696A0]">
                        {formatTime(item.startedAtMs)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#E9EDEF]">
                        {formatTime(item.restoredAtMs)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums">{item.durationSec}s</td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#25D366]">
                        {item.checksPassed}/{item.checksTotal} Passed
                      </td>
                      <td className="py-3 pl-3 text-[#AEBAC1]">{item.restoredByEmail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Live Maintenance Overlay Preview */}
      {previewOverlayOpen && draftConfig && (
        <div className="fixed inset-0 z-[160]">
          <MaintenanceOverlay
            open
            appName="NEXUS CHAT PRO"
            mode={activeMessageProfile === 'scheduled' ? 'technical' : activeMessageProfile}
            title={draftConfig.maintenanceMessages[activeMessageProfile].headline}
            subheadline={draftConfig.maintenanceMessages[activeMessageProfile].subheadline}
            message={draftConfig.maintenanceMessages[activeMessageProfile].message}
            windowLabel={draftConfig.maintenanceMessages[activeMessageProfile].windowLabel}
            onRefreshStatus={() => setPreviewOverlayOpen(false)}
            onAdminLogin={() => setPreviewOverlayOpen(false)}
          />
        </div>
      )}

      {/* Pre-Restore 7-Check Confirmation Modal */}
      {restoreConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[150] bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-lg rounded-2xl bg-[#111B21] border border-[#1F2C34] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-[#E9EDEF]">
                  Pre-Restore 7-Check Service Verification
                </h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  RESTORE APPLICATION runs all 7 live checks first and refuses restoration if any core Firebase or API check fails.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestoreConfirmOpen(false)}
                className="p-1.5 rounded-lg text-[#8696A0] hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(probe?.checks || []).map((c) => (
                <div
                  key={c.key}
                  className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#1F2C34] flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2">
                    {c.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-[#25D366]" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400" />
                    )}
                    <span>{c.label}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[#8696A0]">
                    {c.statusText} · {c.latencyMs}ms
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#1F2C34]">
              <button
                type="button"
                onClick={() => setRestoreConfirmOpen(false)}
                className="min-h-[44px] px-4 rounded-xl bg-[#0B141A] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF]"
              >
                Keep Maintenance Active
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteRestore()}
                disabled={busyAction === 'restore'}
                className="min-h-[44px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-[#0B141A] text-xs font-bold inline-flex items-center gap-2"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{busyAction === 'restore' ? 'Verifying 7/7...' : 'Verify & RESTORE APPLICATION'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
