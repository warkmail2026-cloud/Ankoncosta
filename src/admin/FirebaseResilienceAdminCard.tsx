import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Flame,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../services/apiClient';
import {
  FirebaseServiceName,
  ResilienceSnapshot,
  resetFirebaseResilienceDiagnostics,
  subscribeFirebaseResilience,
  triggerFirebaseRecoveryProbe,
} from '../services/firebaseResilienceService';
import { clearAllFirestoreCaches } from '../services/firestoreCache';

interface ServerFirebaseProbeResult {
  checkedAtMs: number;
  projectId: string;
  firestoreDatabaseId: string;
  firestoreRest: {
    reachable: boolean;
    statusCode: number;
    latencyMs: number;
    quotaOrBillingAlert: boolean;
    detail: string;
  };
  authService: {
    reachable: boolean;
    latencyMs: number;
    detail: string;
  };
  rtdbService: {
    configured: boolean;
    reachable: boolean;
    latencyMs: number;
    detail: string;
  };
}

const SERVICE_META: Record<
  FirebaseServiceName,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  firestore: { label: 'Cloud Firestore', icon: Database },
  auth: { label: 'Firebase Auth', icon: KeyRound },
  rtdb: { label: 'Realtime DB', icon: Radio },
  storage: { label: 'Cloud Storage', icon: HardDrive },
};

const FEATURE_LABELS: Record<string, string> = {
  chats: 'Chat Threads & Lists',
  messages: 'Messages & AI Replies',
  presence: 'Online Status & Presence',
  notifications: 'Push & Inbox Notifications',
  stories: 'Stories & Status',
  discover: 'Discover & Reels',
  games: 'Games & Multiplayer',
  admin_panel: 'Admin Panel Queries',
  users: 'User Profiles & Blocks',
  config_sync: 'App Config Sync',
  other: 'Other Operations',
};

function circuitBadgeClass(state: string): string {
  switch (state) {
    case 'healthy':
      return 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/35';
    case 'degraded':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
    case 'quota_limited':
    case 'circuit_open':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
    default:
      return 'bg-[#202C33] text-[#8696A0] border-[#2A3942]';
  }
}

function barColorClass(pct: number): string {
  if (pct >= 95) return 'bg-rose-500';
  if (pct >= 85) return 'bg-orange-400';
  if (pct >= 70) return 'bg-amber-400';
  return 'bg-[#25D366]';
}

function formatBytesEstimate(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KiB`;
  return `${(kb / 1024).toFixed(2)} MiB`;
}

export const FirebaseResilienceAdminCard: React.FC = () => {
  const [snap, setSnap] = useState<ResilienceSnapshot | null>(null);
  const [serverProbe, setServerProbe] = useState<ServerFirebaseProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeFirebaseResilience(setSnap);
  }, []);

  const runServerAndClientProbe = useCallback(async (activeProbe = false) => {
    setProbing(true);
    setProbeError(null);
    try {
      await triggerFirebaseRecoveryProbe().catch(() => null);
      const endpoint = activeProbe
        ? '/api/admin/firebase-resilience/probe'
        : '/api/admin/firebase-resilience';
      const res = await apiFetch(endpoint, {
        method: activeProbe ? 'POST' : 'GET',
        withAuth: true,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        probe?: ServerFirebaseProbeResult;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.probe) {
        throw new Error(json.error || 'Unable to probe Firebase resilience telemetry.');
      }
      setServerProbe(json.probe);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : 'Resilience probe interrupted.');
    } finally {
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    void runServerAndClientProbe(false);
  }, [runServerAndClientProbe]);

  if (!snap) return null;

  const hasWarningOrAlert =
    Boolean(snap.adminAlertTitle) ||
    Boolean(serverProbe?.firestoreRest.quotaOrBillingAlert) ||
    snap.overallStatus !== 'healthy';

  return (
    <div className="bg-[#111B21] border border-[#22303A] rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              hasWarningOrAlert
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                : 'bg-[#25D366]/15 border-[#25D366]/35 text-[#25D366]'
            }`}
          >
            {hasWarningOrAlert ? (
              <ShieldAlert className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white">
                Firestore Usage Diagnostics &amp; Quota Protection
              </h3>
              <span
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold uppercase border ${circuitBadgeClass(
                  snap.overallStatus === 'healthy' ? 'healthy' : snap.overallStatus
                )}`}
              >
                {snap.overallStatus.replace('_', ' ')}
              </span>
              {snap.autoThrottlingActive && (
                <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold uppercase border bg-amber-500/15 text-amber-300 border-amber-500/35">
                  Auto-Throttle On
                </span>
              )}
            </div>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Live reads, writes, deletes, listener deduplication, heavy feature attribution &amp; circuit recovery.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={probing}
            onClick={() => void runServerAndClientProbe(true)}
            className="h-9 px-3.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-55 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
          >
            {probing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Probe &amp; Recover</span>
          </button>
          <button
            type="button"
            onClick={() => {
              clearAllFirestoreCaches();
              resetFirebaseResilienceDiagnostics();
            }}
            className="h-9 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5 text-[#8696A0]" />
            <span>Reset Counters</span>
          </button>
        </div>
      </div>

      {/* Pre-emptive Quota / Billing / Duplicate Warning */}
      {(snap.adminAlertTitle || serverProbe?.firestoreRest.quotaOrBillingAlert) && (
        <div className="rounded-xl bg-amber-500/12 border border-amber-500/40 p-3.5 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-amber-200">
              {snap.adminAlertTitle || 'Firestore Server REST Quota / Billing Alert'}
            </p>
            <p className="text-amber-100/80 leading-relaxed">
              {snap.adminAlertDetail || serverProbe?.firestoreRest.detail}
            </p>
          </div>
        </div>
      )}

      {probeError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-xs text-rose-300">
          {probeError}
        </div>
      )}

      {/* Daily Budget Bars: Reads, Writes, Deletes, Estimated Usage & Cache Savings */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[#8696A0] font-medium">Document Reads</span>
            <span className="font-mono font-bold text-white tabular-nums">
              {snap.usage.reads.toLocaleString()} / {snap.readBudgetDaily.toLocaleString()}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#1C272E] overflow-hidden">
            <div
              className={`h-full transition-all ${barColorClass(snap.readUsagePct)}`}
              style={{ width: `${Math.min(100, Math.max(2, snap.readUsagePct))}%` }}
            />
          </div>
          <p className="text-[11px] text-[#8696A0] tabular-nums">
            {snap.readUsagePct}% of Spark read margin
          </p>
        </div>

        <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[#8696A0] font-medium">Document Writes</span>
            <span className="font-mono font-bold text-white tabular-nums">
              {snap.usage.writes.toLocaleString()} / {snap.writeBudgetDaily.toLocaleString()}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#1C272E] overflow-hidden">
            <div
              className={`h-full transition-all ${barColorClass(snap.writeUsagePct)}`}
              style={{ width: `${Math.min(100, Math.max(2, snap.writeUsagePct))}%` }}
            />
          </div>
          <p className="text-[11px] text-[#8696A0] tabular-nums">
            {snap.writeUsagePct}% of Spark write margin
          </p>
        </div>

        <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[#8696A0] font-medium">Document Deletes</span>
            <span className="font-mono font-bold text-white tabular-nums">
              {snap.usage.deletes.toLocaleString()} / {snap.deleteBudgetDaily.toLocaleString()}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#1C272E] overflow-hidden">
            <div
              className={`h-full transition-all ${barColorClass(snap.deleteUsagePct)}`}
              style={{ width: `${Math.min(100, Math.max(2, snap.deleteUsagePct))}%` }}
            />
          </div>
          <p className="text-[11px] text-[#8696A0] tabular-nums">
            {snap.deleteUsagePct}% · Est. Payload {formatBytesEstimate(snap.usage.estimatedBytes)}
          </p>
        </div>

        <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[#8696A0] font-medium flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-[#25D366]" />
              Cache &amp; Dedup Saved
            </span>
            <span className="font-mono font-bold text-[#25D366] tabular-nums">
              {snap.cacheEfficiencyPct}%
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px] text-[#AEBAC1] tabular-nums">
            <div>
              Cache Hits: <strong className="text-white">{snap.usage.cacheHits.toLocaleString()}</strong>
            </div>
            <div>
              Deduped: <strong className="text-white">{snap.usage.dedupedReads.toLocaleString()}</strong>
            </div>
          </div>
          <p className="text-[11px] text-[#8696A0] tabular-nums">
            Active Listeners: <strong className="text-[#E9EDEF]">{snap.activeListenerCount}</strong> · Risk: <span className="uppercase font-semibold text-[#25D366]">{snap.estimatedDailyCostRisk}</span>
          </p>
        </div>
      </div>

      {/* Duplicate Listener Warnings & Spike Alerts */}
      {(snap.duplicateListenerWarnings.length > 0 || snap.spikeWarnings.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {snap.duplicateListenerWarnings.length > 0 && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3.5 space-y-2">
              <div className="flex items-center gap-2 font-bold text-rose-300">
                <Layers className="w-4 h-4" />
                <span>Duplicate Listener Warnings ({snap.duplicateListenerWarnings.length})</span>
              </div>
              <div className="space-y-1.5">
                {snap.duplicateListenerWarnings.map((dup) => (
                  <div key={dup.key} className="text-[11px] text-rose-200/90 flex items-center justify-between gap-2">
                    <span className="truncate">{dup.message}</span>
                    <span className="font-mono font-bold shrink-0">{dup.duplicateCount}x</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {snap.spikeWarnings.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-300">
                <Flame className="w-4 h-4" />
                <span>Read/Write Spike Alerts ({snap.spikeWarnings.length})</span>
              </div>
              <div className="space-y-1.5">
                {snap.spikeWarnings.slice(0, 4).map((spk) => (
                  <div key={spk.id} className="text-[11px] text-amber-100/90">
                    {spk.message}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Most Database-Intensive Features & Active Realtime Listeners */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#E9EDEF] flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-[#25D366]" />
              Most Database-Intensive Features (Today)
            </span>
            <span className="text-[11px] text-[#8696A0]">
              {snap.featureBreakdown.length} active buckets
            </span>
          </div>
          {snap.featureBreakdown.length === 0 ? (
            <p className="text-[11px] text-[#8696A0]">
              Feature telemetry populates automatically as chats, presence, stories, and admin queries run.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {snap.featureBreakdown.map((item) => (
                <div
                  key={item.feature}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#111B21] border border-[#1E2A32]"
                >
                  <span className="text-[#E9EDEF] font-medium truncate">
                    {FEATURE_LABELS[item.feature] || item.feature}
                  </span>
                  <div className="flex items-center gap-2.5 font-mono text-[11px] shrink-0 tabular-nums">
                    <span className="text-sky-300" title="Reads">
                      R:{item.reads}
                    </span>
                    <span className="text-[#25D366]" title="Writes">
                      W:{item.writes}
                    </span>
                    <span className="text-rose-300" title="Deletes">
                      D:{item.deletes}
                    </span>
                    <span className="text-amber-300" title="Cache/Dedup Hits">
                      Hit:{item.cacheHits + item.dedupedReads}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#E9EDEF] flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-[#53BDEB]" />
              Active Realtime Listeners ({snap.activeListenerCount})
            </span>
            <span
              className={`text-[11px] font-semibold ${
                snap.duplicateListenerWarnings.length === 0 ? 'text-[#25D366]' : 'text-rose-400'
              }`}
            >
              {snap.duplicateListenerWarnings.length === 0
                ? '0 Duplicates'
                : `${snap.duplicateListenerWarnings.length} Duplicate(s)`}
            </span>
          </div>
          {snap.activeListeners.length === 0 ? (
            <p className="text-[11px] text-[#8696A0]">
              No active client chat/message listeners mounted on this view right now.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {snap.activeListeners.slice(0, 12).map((l) => (
                <div
                  key={l.key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#111B21] border border-[#1E2A32]"
                >
                  <div className="min-w-0">
                    <p className="text-[#E9EDEF] font-mono text-[11px] truncate">{l.path}</p>
                    <p className="text-[10px] text-[#8696A0]">{l.feature}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums">
                    <span className="text-[#AEBAC1]">{l.docsDelivered} docs</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        l.mountCount > 1
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-[#25D366]/15 text-[#25D366]'
                      }`}
                    >
                      {l.mountCount}x
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Per-Service Circuit Breakers */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        {(['firestore', 'auth', 'rtdb', 'storage'] as FirebaseServiceName[]).map((svc) => {
          const c = snap.circuits[svc];
          const meta = SERVICE_META[svc];
          const Icon = meta.icon;
          const serverReachable =
            svc === 'firestore'
              ? serverProbe?.firestoreRest.reachable
              : svc === 'auth'
                ? serverProbe?.authService.reachable
                : svc === 'rtdb'
                  ? serverProbe?.rtdbService.reachable
                  : undefined;
          const latencyMs =
            svc === 'firestore'
              ? serverProbe?.firestoreRest.latencyMs
              : svc === 'auth'
                ? serverProbe?.authService.latencyMs
                : svc === 'rtdb'
                  ? serverProbe?.rtdbService.latencyMs
                  : undefined;

          return (
            <div
              key={svc}
              className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5 text-[#25D366]" />
                  {meta.label}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${circuitBadgeClass(
                    c.state
                  )}`}
                >
                  {c.state.replace('_', ' ')}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#8696A0] tabular-nums">
                <span>Failures: {c.consecutiveFailures}</span>
                {typeof latencyMs === 'number' && latencyMs > 0 && (
                  <span className="flex items-center gap-1">
                    {serverReachable ? (
                      <CheckCircle2 className="w-3 h-3 text-[#25D366]" />
                    ) : (
                      <Activity className="w-3 h-3 text-amber-400" />
                    )}
                    {latencyMs}ms
                  </span>
                )}
              </div>
              {c.lastMessage && (
                <p className="text-[10.5px] text-amber-300/90 line-clamp-2 leading-snug">
                  {c.lastMessage}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Recent Resilience Events (Sanitized) */}
      {snap.recentEvents.length > 0 && (
        <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#AEBAC1]">
              Recent Resilience Events ({snap.recentEvents.length})
            </span>
            {snap.lastRecoveryAtMs > 0 && (
              <span className="text-[#25D366]">
                Last Auto-Recovery: {new Date(snap.lastRecoveryAtMs).toLocaleTimeString()}
              </span>
            )}
          </div>
          <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
            {snap.recentEvents.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start justify-between gap-2 text-[11px] py-1 border-b border-[#18242C] last:border-b-0"
              >
                <div className="min-w-0">
                  <span className="font-mono uppercase text-[10px] text-[#25D366] mr-1.5">
                    [{ev.service}]
                  </span>
                  <span className="text-[#D1D7DB]">{ev.message}</span>
                </div>
                <span className="text-[10px] text-[#8696A0] whitespace-nowrap shrink-0 tabular-nums">
                  {new Date(ev.timestampMs).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
