import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Truck,
  Webhook,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch, parseApiJson } from '../services/apiClient';

interface CourierSummary {
  id: 'pathao' | 'steadfast' | 'redx';
  label: string;
  enabled: boolean;
  environment: 'sandbox' | 'production';
  configured: boolean;
  status: 'connected' | 'not_connected' | 'error';
  credentialSource: 'env' | 'encrypted_store' | 'none';
  requiredEnvVars: string[];
  missingEnvVars: string[];
  webhookConfigured: boolean;
  webhookEnvVar: string;
  webhookPath: string;
  baseUrl: string;
  lastTestAtMs: number | null;
  lastTestOk: boolean | null;
  lastTestMessage: string;
  lastSyncAtMs: number | null;
  lastWebhookAtMs: number | null;
  webhookEventsCount: number;
}

export const CourierSettingsCard: React.FC = () => {
  const [couriers, setCouriers] = useState<CourierSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadCouriers = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/marketplace/admin/couriers', {
        withAuth: true,
        cache: 'no-store',
      });
      const data = await parseApiJson<{ ok: boolean; couriers: CourierSummary[] }>(
        res,
        'Unable to load courier settings.'
      );
      setCouriers(data.couriers || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load courier settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCouriers();
  }, [loadCouriers]);

  const updateCourier = async (
    id: CourierSummary['id'],
    patch: { enabled?: boolean; environment?: 'sandbox' | 'production' }
  ) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/marketplace/admin/couriers/${id}`, {
        method: 'PUT',
        withAuth: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await parseApiJson<{ ok: boolean; couriers: CourierSummary[] }>(
        res,
        'Failed to update courier settings.'
      );
      setCouriers(data.couriers || []);
      setFeedback({ id, ok: true, text: 'Settings saved on server.' });
    } catch (err) {
      setFeedback({
        id,
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to update courier settings.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const runTestConnection = async (id: CourierSummary['id']) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/marketplace/admin/couriers/${id}/test`, {
        method: 'POST',
        withAuth: true,
      });
      const data = await parseApiJson<{
        ok: boolean;
        status: string;
        message: string;
        latencyMs: number;
        couriers: CourierSummary[];
      }>(res, 'Connection test failed.');
      setCouriers(data.couriers || []);
      setFeedback({
        id,
        ok: data.ok,
        text: data.ok ? `${data.message} (${data.latencyMs}ms)` : data.message,
      });
    } catch (err) {
      setFeedback({
        id,
        ok: false,
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const copyWebhookUrl = async (id: string, path: string) => {
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Clipboard blocked in some WebViews
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Truck className="h-4 w-4 text-[#25D366]" />
          <div>
            <h3 className="text-sm font-bold text-white">
              Courier API Integrations (Pathao, Steadfast, REDX)
            </h3>
            <p className="text-[11px] text-[#8696A0]">
              Credentials stay strictly in server environment variables or encrypted vault. Never exposed to frontend.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadCouriers()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3942] bg-[#0B141A] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#25D366]/50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {loading && couriers.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#8696A0]">
          <Loader2 className="h-4 w-4 animate-spin text-[#25D366]" />
          Loading courier integration status...
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-3">
          {couriers.map((cp) => {
            const isBusy = busyId === cp.id;
            const fb = feedback?.id === cp.id ? feedback : null;
            const statusClass =
              cp.status === 'connected'
                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                : cp.status === 'error'
                  ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                  : 'border-amber-500/35 bg-amber-500/15 text-amber-300';
            const statusLabel =
              cp.status === 'connected'
                ? 'Connected'
                : cp.status === 'error'
                  ? 'Error'
                  : 'Not Connected';
            return (
              <div
                key={cp.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3.5"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">{cp.label}</p>
                      <p className="text-[10px] text-[#8696A0]">
                        Source: {cp.credentialSource === 'env' ? 'Server Env' : cp.credentialSource === 'encrypted_store' ? 'Encrypted Vault' : 'Not Configured'}
                      </p>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusClass}`}>
                      {cp.status === 'connected' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : cp.status === 'error' ? (
                        <ShieldAlert className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {statusLabel}
                    </span>
                  </div>

                  {/* Controls: Enable + Environment */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void updateCourier(cp.id, { enabled: !cp.enabled })}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                        cp.enabled
                          ? 'border-[#25D366]/50 bg-[#25D366]/15 text-[#25D366]'
                          : 'border-[#2A3942] bg-[#111B21] text-slate-400'
                      }`}
                    >
                      {cp.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    <select
                      aria-label={`${cp.label} environment`}
                      value={cp.environment}
                      disabled={isBusy}
                      onChange={(e) =>
                        void updateCourier(cp.id, {
                          environment: e.target.value === 'sandbox' ? 'sandbox' : 'production',
                        })
                      }
                      className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2 py-1.5 text-[11px] font-semibold text-white outline-none focus:border-[#25D366]"
                    >
                      <option value="sandbox">Sandbox</option>
                      <option value="production">Production</option>
                    </select>
                  </div>

                  {/* Missing env vars notice */}
                  {cp.missingEnvVars.length > 0 && (
                    <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-[10px] text-amber-200">
                      <p className="font-bold">Missing Server Env Vars:</p>
                      <p className="mt-0.5 font-mono text-[10px] text-amber-100/90 break-all">
                        {cp.missingEnvVars.join(', ')}
                      </p>
                    </div>
                  )}

                  {/* Webhook info */}
                  <div className="space-y-1 rounded-lg border border-[#2A3942] bg-[#111B21] p-2">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-300">
                        <Webhook className="h-3 w-3 text-[#25D366]" />
                        Webhook Endpoint
                      </span>
                      <span
                        className={`font-bold ${
                          cp.webhookConfigured ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {cp.webhookConfigured ? 'Secret Set' : `Need ${cp.webhookEnvVar}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <code className="truncate text-[10px] text-[#8696A0]">{cp.webhookPath}</code>
                      <button
                        type="button"
                        onClick={() => void copyWebhookUrl(cp.id, cp.webhookPath)}
                        className="shrink-0 rounded border border-[#2A3942] p-1 text-slate-300 hover:text-white"
                        title="Copy webhook URL"
                      >
                        {copiedId === cp.id ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                    <p className="text-[10px] text-[#8696A0]">
                      Events received: {cp.webhookEventsCount}
                    </p>
                  </div>

                  {/* Last test feedback */}
                  {(fb || cp.lastTestMessage) && (
                    <div
                      className={`rounded-lg border p-2 text-[10px] ${
                        (fb ? fb.ok : cp.lastTestOk)
                          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                          : 'border-rose-500/25 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      {fb ? fb.text : cp.lastTestMessage}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runTestConnection(cp.id)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2 text-[11px] font-bold text-[#0B141A] transition hover:bg-[#22c55e] disabled:opacity-60"
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Test Connection
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
