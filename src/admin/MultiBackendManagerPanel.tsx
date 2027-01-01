import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { apiFetch, parseApiJson } from '../services/apiClient';

interface ManagedServiceItem {
  key: string;
  label: string;
  role: string;
  authoritativeFor: string;
  enabled: boolean;
  configured: boolean;
  status: 'healthy' | 'degraded' | 'not_configured' | 'error' | 'disabled';
  latencyMs: number | null;
  quotaLabel: string;
  missingEnvVars: string[];
  requiredEnvVars: string[];
  detail: string;
  warnThresholdPct: number;
  criticalThresholdPct: number;
  lastCheckedAtMs: number | null;
}

interface MultiBackendOverview {
  ok: boolean;
  generatedAtMs: number;
  autoFailoverEnabled: boolean;
  autoRecoveryEnabled: boolean;
  consecutiveHealthyCount: number;
  consecutiveHealthyForFailback: number;
  services: ManagedServiceItem[];
  setupChecklist: Array<{ service: string; label: string; missingEnvVars: string[] }>;
  cacheStats: {
    hits: number;
    misses: number;
    writes: number;
    deletes: number;
    rateLimitBlocks: number;
    dedupeSkips: number;
  };
  notificationStats: {
    sent: number;
    deduped: number;
    failed: number;
    lastSentAtMs: number;
  };
  mediaStats: {
    signedUploadsIssued: number;
    lastSignedAtMs: number;
  };
  pendingSyncCount: number;
  failoverHistory: Array<{
    id: string;
    timestampMs: number;
    fromBackend: string;
    toBackend: string;
    reason: string;
  }>;
  recoveryHistory: Array<{
    id: string;
    timestampMs: number;
    fromBackend: string;
    toBackend: string;
    reason: string;
  }>;
  logs: Array<{
    id: string;
    timestampMs: number;
    service: string;
    kind: string;
    message: string;
  }>;
}

export const MultiBackendManagerPanel: React.FC = () => {
  const [data, setData] = useState<MultiBackendOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const loadOverview = useCallback(async (liveProbe = false) => {
    if (liveProbe) setChecking(true);
    else setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiFetch(
        liveProbe ? '/api/multi-backend/health-check' : '/api/multi-backend/overview',
        {
          method: liveProbe ? 'POST' : 'GET',
          withAuth: true,
          cache: 'no-store',
        }
      );
      const json = await parseApiJson<MultiBackendOverview>(
        res,
        'Unable to load Multi-Backend Manager.'
      );
      setData(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Multi-Backend Manager.');
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const toggleService = async (serviceKey: string, enabled: boolean) => {
    setBusyKey(serviceKey);
    try {
      const res = await apiFetch('/api/multi-backend/config', {
        method: 'PUT',
        withAuth: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceKey, enabled }),
      });
      const json = await parseApiJson<MultiBackendOverview>(res, 'Update failed.');
      setData(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update service toggle.');
    } finally {
      setBusyKey(null);
    }
  };

  const toggleDualAuto = async (patch: {
    autoFailoverEnabled?: boolean;
    autoRecoveryEnabled?: boolean;
  }) => {
    setBusyKey('dual_auto');
    try {
      await apiFetch('/api/multi-firebase/failover/config', {
        method: 'POST',
        withAuth: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      await loadOverview(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update auto controls.');
    } finally {
      setBusyKey(null);
    }
  };

  const badgeStyle = (status: ManagedServiceItem['status']) => {
    if (status === 'healthy') return 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300';
    if (status === 'degraded' || status === 'not_configured')
      return 'border-amber-500/35 bg-amber-500/15 text-amber-300';
    if (status === 'error') return 'border-rose-500/35 bg-rose-500/15 text-rose-300';
    return 'border-slate-600/40 bg-slate-700/20 text-slate-300';
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#25D366]/15 text-[#25D366]">
            <Server className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-black tracking-wide text-white">
              NEXUS MULTI-BACKEND MANAGER
            </h2>
            <p className="text-[11px] text-[#8696A0]">
              Unified health, quota protection, auto-failover, and controlled Primary recovery across all 7 backend services.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview(true)}
          disabled={checking || loading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A] transition hover:bg-[#22c55e] disabled:opacity-60"
        >
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Run Live Health Check
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-rose-200">
          {errorMsg}
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 py-16 text-[#8696A0]">
          <Loader2 className="h-5 w-5 animate-spin text-[#25D366]" />
          Loading multi-backend health status...
        </div>
      ) : data ? (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <p className="text-[#8696A0]">Configured Services</p>
              <p className="mt-1 text-xl font-black text-white tabular-nums">
                {data.services.filter((s) => s.configured).length} / {data.services.length}
              </p>
            </div>
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <p className="text-[#8696A0]">Redis Cache Hits / Misses</p>
              <p className="mt-1 text-xl font-black text-[#25D366] tabular-nums">
                {data.cacheStats.hits} / {data.cacheStats.misses}
              </p>
            </div>
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <p className="text-[#8696A0]">OneSignal Sent / Deduped</p>
              <p className="mt-1 text-xl font-black text-sky-300 tabular-nums">
                {data.notificationStats.sent} / {data.notificationStats.deduped}
              </p>
            </div>
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <p className="text-[#8696A0]">Pending Sync Queue</p>
              <p className="mt-1 text-xl font-black text-amber-300 tabular-nums">
                {data.pendingSyncCount}
              </p>
            </div>
          </div>

          {/* Automatic Failover & Recovery Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <div className="space-y-0.5">
              <p className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-[#25D366]" />
                Dual Firebase Protection Policy
              </p>
              <p className="text-[11px] text-[#8696A0]">
                Failback requires {data.consecutiveHealthyForFailback} consecutive healthy probes (current: {data.consecutiveHealthyCount}). Permission/auth errors never trigger failover.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyKey === 'dual_auto'}
                onClick={() =>
                  void toggleDualAuto({ autoFailoverEnabled: !data.autoFailoverEnabled })
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold ${
                  data.autoFailoverEnabled
                    ? 'border-[#25D366]/50 bg-[#25D366]/15 text-[#25D366]'
                    : 'border-[#2A3942] bg-[#0B141A] text-slate-400'
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                Auto Failover: {data.autoFailoverEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                disabled={busyKey === 'dual_auto'}
                onClick={() =>
                  void toggleDualAuto({ autoRecoveryEnabled: !data.autoRecoveryEnabled })
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold ${
                  data.autoRecoveryEnabled
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                    : 'border-[#2A3942] bg-[#0B141A] text-slate-400'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Auto Recovery: {data.autoRecoveryEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* 7 Service Cards */}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.services.map((svc) => (
              <div
                key={svc.key}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Database className="h-4 w-4 shrink-0 text-[#25D366]" />
                      <div>
                        <p className="text-sm font-bold text-white">{svc.label}</p>
                        <p className="text-[10px] text-[#8696A0]">{svc.role}</p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeStyle(
                        svc.status
                      )}`}
                    >
                      {svc.status === 'healthy' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : svc.status === 'error' ? (
                        <ShieldAlert className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {svc.status.replace('_', ' ')}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-200">{svc.detail}</p>
                  <div className="rounded-lg bg-[#0B141A] p-2 text-[10px] text-[#8696A0] space-y-0.5">
                    <p>
                      <span className="font-semibold text-slate-300">Source of Truth:</span>{' '}
                      {svc.authoritativeFor}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-300">Usage:</span> {svc.quotaLabel}
                    </p>
                    {svc.latencyMs !== null && (
                      <p>
                        <span className="font-semibold text-slate-300">Latency:</span> {svc.latencyMs}ms
                      </p>
                    )}
                  </div>
                  {svc.missingEnvVars.length > 0 && (
                    <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-[10px] text-amber-200">
                      <span className="font-bold">Missing Env:</span>{' '}
                      <span className="font-mono break-all">{svc.missingEnvVars.join(', ')}</span>
                    </div>
                  )}
                </div>

                {svc.key !== 'firebase_primary' && (
                  <button
                    type="button"
                    disabled={busyKey === svc.key}
                    onClick={() => void toggleService(svc.key, !svc.enabled)}
                    className={`w-full rounded-xl border px-3 py-2 text-[11px] font-bold transition ${
                      svc.enabled
                        ? 'border-[#25D366]/40 bg-[#25D366]/10 text-[#25D366]'
                        : 'border-[#2A3942] bg-[#0B141A] text-slate-400'
                    }`}
                  >
                    {svc.enabled ? 'Service Enabled (Click to Pause)' : 'Service Paused (Click to Enable)'}
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Setup Checklist */}
          {data.setupChecklist.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
              <h3 className="text-sm font-bold text-amber-200">
                Setup Checklist (Missing Server Environment Variables)
              </h3>
              <p className="text-[11px] text-amber-100/80">
                Services stay honestly marked &ldquo;Not Configured&rdquo; until you add these variables in your Cloud Run / Netlify environment. Never expose private keys with VITE_ prefixes.
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {data.setupChecklist.map((item) => (
                  <div key={item.service} className="rounded-xl border border-amber-500/20 bg-[#0B141A]/80 p-2.5">
                    <p className="font-bold text-white">{item.label}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-amber-200 break-all">
                      {item.missingEnvVars.join(', ')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Failover & Recovery History */}
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 space-y-2">
              <h3 className="text-sm font-bold text-white">Failover History</h3>
              {data.failoverHistory.length === 0 ? (
                <p className="text-[#8696A0]">No failovers triggered.</p>
              ) : (
                data.failoverHistory.slice(0, 8).map((ev) => (
                  <div key={ev.id} className="rounded-lg bg-[#0B141A] p-2.5 text-[11px]">
                    <p className="font-bold text-amber-300">
                      {ev.fromBackend} → {ev.toBackend}
                    </p>
                    <p className="text-[#8696A0]">{ev.reason}</p>
                    <p className="text-[10px] text-slate-500">
                      {new Date(ev.timestampMs).toLocaleString()}
                    </p>
                  </div>
                ))
              )}
            </div>
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 space-y-2">
              <h3 className="text-sm font-bold text-white">Recovery History &amp; Logs</h3>
              {data.recoveryHistory.length === 0 && data.logs.length === 0 ? (
                <p className="text-[#8696A0]">No recovery events recorded yet.</p>
              ) : (
                <>
                  {data.recoveryHistory.slice(0, 4).map((ev) => (
                    <div key={ev.id} className="rounded-lg bg-[#0B141A] p-2.5 text-[11px]">
                      <p className="font-bold text-emerald-300">
                        {ev.fromBackend} → {ev.toBackend}
                      </p>
                      <p className="text-[#8696A0]">{ev.reason}</p>
                    </div>
                  ))}
                  {data.logs.slice(0, 4).map((lg) => (
                    <div key={lg.id} className="rounded-lg bg-[#0B141A] p-2 text-[10px] text-[#8696A0]">
                      <span className="font-bold text-slate-300 uppercase">{lg.service}</span> · {lg.message}
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
