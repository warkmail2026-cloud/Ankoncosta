import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../services/apiClient';

interface FirewallRequestItem {
  id: string;
  action: string;
  paramsHash: string;
  paramsPreview: Record<string, string | number | boolean | null>;
  reason: string;
  requestedBy: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  createdAtMs: number;
  expiresAtMs: number;
  decidedByEmail?: string;
  decisionNote?: string;
}

interface ThreatEventItem {
  id: string;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  summary: string;
  sourceIp: string;
  actorHint: string;
  route: string;
  createdAtMs: number;
}

interface AuditLogItem {
  id: string;
  action: string;
  actorEmail: string;
  target: string;
  outcome: 'allowed' | 'blocked' | 'approved' | 'rejected' | 'updated';
  detail: string;
  sourceIp: string;
  createdAtMs: number;
}

interface LockdownState {
  pauseAiIntegrations: boolean;
  pauseUploads: boolean;
  restrictNonEssentialApis: boolean;
  maintenanceMode: boolean;
  reason: string;
  updatedByEmail: string;
  updatedAtMs: number;
}

interface FirewallOverviewResponse {
  ok: boolean;
  lockdown: LockdownState;
  forbiddenActions: string[];
  approvalRequiredActions: string[];
  approvalTtlSec: number;
  pendingCount: number;
  requests: FirewallRequestItem[];
  threatEvents: ThreatEventItem[];
  auditLogs: AuditLogItem[];
  primaryOwnerProtectionActive: boolean;
}

interface AdminSecurityFirewallPanelProps {
  isSuperAdmin: boolean;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

const SEVERITY_STYLES: Record<ThreatEventItem['severity'], string> = {
  low: 'border-white/10 bg-white/[0.03] text-slate-300',
  medium: 'border-amber-500/25 bg-amber-500/10 text-amber-200',
  high: 'border-orange-500/30 bg-orange-500/10 text-orange-200',
  critical: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
};

function formatTime(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return '—';
  }
}

export const AdminSecurityFirewallPanel: React.FC<AdminSecurityFirewallPanelProps> = ({
  isSuperAdmin,
  onAuditLog,
}) => {
  const [data, setData] = useState<FirewallOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingLockdown, setSavingLockdown] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [lockdownReason, setLockdownReason] = useState('');
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadOverview = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/security/firewall/overview', {
        method: 'GET',
        withAuth: true,
      });
      const json = (await res.json()) as FirewallOverviewResponse & { error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Unable to load firewall status.');
      }
      setData(json);
      setLockdownReason(json.lockdown.reason || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load firewall overview.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (!isSuperAdmin) {
    return null;
  }

  const applyLockdownPatch = async (patch: Partial<LockdownState>, label: string) => {
    setSavingLockdown(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch('/api/admin/security/lockdown', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({
          ...patch,
          reason: lockdownReason.trim(),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; lockdown?: LockdownState; error?: string };
      if (!res.ok || !json.ok || !json.lockdown) {
        throw new Error(json.error || 'Failed to update security lockdown.');
      }
      setNotice(`Updated: ${label}. Primary owner access remains protected.`);
      setConfirmResetAll(false);
      await onAuditLog?.('security_lockdown', 'global_lockdown', label);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lockdown update failed.');
    } finally {
      setSavingLockdown(false);
    }
  };

  const handleRequestDecision = async (requestId: string, decision: 'approve' | 'reject') => {
    setActingId(requestId);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/api/admin/security/firewall/${decision}/${encodeURIComponent(requestId)}`, {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({ note: `${decision}d via Admin Security Center` }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `Failed to ${decision} request.`);
      }
      setNotice(`AI permission request ${decision}d.`);
      await onAuditLog?.(`ai_firewall_${decision}`, requestId, `Owner ${decision}d AI request`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Unable to ${decision} request.`);
    } finally {
      setActingId(null);
    }
  };

  const lockdown = data?.lockdown;
  const anyLockdownActive = Boolean(
    lockdown &&
      (lockdown.pauseAiIntegrations ||
        lockdown.pauseUploads ||
        lockdown.restrictNonEssentialApis ||
        lockdown.maintenanceMode)
  );
  const pendingRequests = (data?.requests || []).filter((r) => r.status === 'pending');

  return (
    <div className="mt-6 space-y-5">
      {/* Header & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-5">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
              anyLockdownActive
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {anyLockdownActive ? <ShieldAlert className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </div>
          <div>
            <h3 className="text-base font-semibold text-white">
              AI Permission Firewall & Emergency Lockdown
            </h3>
            <p className="text-xs text-slate-400">
              Server-verified hard blocks for AI operations, owner approval workflow, live threat alerts, and safe emergency controls. Primary owner access is never locked out.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh Status
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Firewall Mode</div>
          <div className="mt-1 text-sm font-semibold text-emerald-300">Default-Deny Active</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Hard-Blocked Actions</div>
          <div className="mt-1 text-sm font-semibold text-white">{data?.forbiddenActions.length ?? 0}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Pending Approvals</div>
          <div className="mt-1 text-sm font-semibold text-amber-300">{data?.pendingCount ?? 0}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Lockdown State</div>
          <div className={`mt-1 text-sm font-semibold ${anyLockdownActive ? 'text-amber-300' : 'text-emerald-300'}`}>
            {anyLockdownActive ? 'Restricted' : 'Normal'}
          </div>
        </div>
      </div>

      {/* Emergency Lockdown Controls */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-amber-300" />
            <h4 className="text-sm font-semibold text-white">Emergency Security Lockdown</h4>
          </div>
          {anyLockdownActive && !confirmResetAll && (
            <button
              type="button"
              onClick={() => setConfirmResetAll(true)}
              disabled={savingLockdown}
              className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
            >
              Restore Normal Operation
            </button>
          )}
          {confirmResetAll && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void applyLockdownPatch(
                    {
                      pauseAiIntegrations: false,
                      pauseUploads: false,
                      restrictNonEssentialApis: false,
                      maintenanceMode: false,
                    },
                    'Restored normal operations'
                  )
                }
                disabled={savingLockdown}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                Confirm Restore
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        <input
          type="text"
          value={lockdownReason}
          onChange={(e) => setLockdownReason(e.target.value)}
          placeholder="Optional incident note / reason for lockdown change"
          className="mb-4 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500/50 focus:outline-none"
        />

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {[
            {
              key: 'pauseAiIntegrations' as const,
              title: 'Pause AI Integrations',
              desc: 'Returns 503 on AI endpoints while keeping chat, auth, and admin online.',
              active: Boolean(lockdown?.pauseAiIntegrations),
            },
            {
              key: 'pauseUploads' as const,
              title: 'Pause Server Uploads',
              desc: 'Blocks new /api/storage/upload requests during abuse spikes.',
              active: Boolean(lockdown?.pauseUploads),
            },
            {
              key: 'restrictNonEssentialApis' as const,
              title: 'Restrict Non-Essential APIs',
              desc: 'Temporarily pauses TikTok resolver, music, and Spotify endpoints.',
              active: Boolean(lockdown?.restrictNonEssentialApis),
            },
            {
              key: 'maintenanceMode' as const,
              title: 'Maintenance Notice Flag',
              desc: 'Signals maintenance status via /api/security/public-status without locking out owners.',
              active: Boolean(lockdown?.maintenanceMode),
            },
          ].map((ctrl) => (
            <div
              key={ctrl.key}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/40 p-3.5"
            >
              <div>
                <div className="text-xs font-semibold text-white">{ctrl.title}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{ctrl.desc}</div>
              </div>
              <button
                type="button"
                disabled={savingLockdown}
                onClick={() =>
                  void applyLockdownPatch(
                    { [ctrl.key]: !ctrl.active },
                    `${ctrl.title}: ${!ctrl.active ? 'ENABLED' : 'DISABLED'}`
                  )
                }
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                  ctrl.active
                    ? 'border-amber-500/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                {ctrl.active ? 'Active' : 'Enable'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Pending AI Approval Requests */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-white">Pending AI Approval Requests</h4>
          <span className="text-[11px] text-slate-400">
            Single-use, params-bound grants expire after 5 min upon approval
          </span>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="rounded-xl border border-white/5 bg-slate-950/30 px-4 py-5 text-center text-xs text-slate-400">
            No pending AI permission requests. All sensitive operations require explicit owner approval.
          </div>
        ) : (
          <div className="space-y-3">
            {pendingRequests.map((reqItem) => (
              <div
                key={reqItem.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4"
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-amber-200">{reqItem.action}</div>
                  <div className="text-[11px] text-slate-300">{reqItem.reason}</div>
                  <div className="text-[10px] text-slate-400">
                    ID: {reqItem.id} · Hash: {reqItem.paramsHash.slice(0, 12)} · Expires: {formatTime(reqItem.expiresAtMs)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={actingId === reqItem.id}
                    onClick={() => void handleRequestDecision(reqItem.id, 'approve')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={actingId === reqItem.id}
                    onClick={() => void handleRequestDecision(reqItem.id, 'reject')}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Hard-blocked AI actions */}
        <div className="mt-4 border-t border-white/10 pt-4">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-300">
            <ShieldBan className="h-3.5 w-3.5 text-rose-300" />
            Permanently Blocked for AI (Cannot be approved)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(data?.forbiddenActions || []).map((act) => (
              <span
                key={act}
                className="rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] text-rose-200"
              >
                {act}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Threat Alerts & Immutable Audit Log */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
          <h4 className="mb-3 text-sm font-semibold text-white">Real-Time Threat Alerts</h4>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {(data?.threatEvents || []).length === 0 ? (
              <div className="text-xs text-slate-400">No threat alerts recorded in current server session.</div>
            ) : (
              (data?.threatEvents || []).map((ev) => (
                <div
                  key={ev.id}
                  className={`rounded-xl border p-3 text-xs ${SEVERITY_STYLES[ev.severity]}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold uppercase tracking-wide text-[10px]">
                      {ev.severity} · {ev.category}
                    </span>
                    <span className="text-[10px] opacity-75">{formatTime(ev.createdAtMs)}</span>
                  </div>
                  <div className="mt-1">{ev.summary}</div>
                  <div className="mt-1 text-[10px] opacity-75">
                    IP: {ev.sourceIp} · Route: {ev.route || '—'}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
          <h4 className="mb-3 text-sm font-semibold text-white">Redacted Security Audit Log</h4>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {(data?.auditLogs || []).length === 0 ? (
              <div className="text-xs text-slate-400">No privileged audit events recorded yet.</div>
            ) : (
              (data?.auditLogs || []).map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-white/10 bg-slate-950/40 p-3 text-xs text-slate-200"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-cyan-300">{log.action}</span>
                    <span className="text-[10px] uppercase text-slate-400">{log.outcome}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-300">{log.detail}</div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {log.actorEmail} · {formatTime(log.createdAtMs)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
