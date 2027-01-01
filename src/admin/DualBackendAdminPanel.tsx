import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Database,
  RefreshCw,
  Server,
   ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  getBackupEndpointConfig,
  getDualBackendStatus,
  saveBackupEndpointConfig,
  setDualBackendMode,
  triggerBackupQueueSync,
  type BackendMode,
  type DualBackendStatus,
} from '../services/dualBackendFailoverService';

export const DualBackendAdminPanel: React.FC = () => {
  const [status, setStatus] = useState<DualBackendStatus>(getDualBackendStatus());
  const [backupConfig, setBackupConfig] = useState(getBackupEndpointConfig());
  const [urlInput, setUrlInput] = useState(backupConfig.endpointUrl);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ msg: string; isError?: boolean } | null>(null);

  useEffect(() => {
    const handleStatusChange = (e: Event) => {
      const custom = e as CustomEvent<DualBackendStatus>;
      if (custom.detail) {
        setStatus(custom.detail);
      }
    };
    window.addEventListener('nexus_dual_backend_status', handleStatusChange as EventListener);
    const timer = setInterval(() => {
      setStatus(getDualBackendStatus());
    }, 3000);
    return () => {
      window.removeEventListener('nexus_dual_backend_status', handleStatusChange as EventListener);
      clearInterval(timer);
    };
  }, []);

  const showNotice = (msg: string, isError = false) => {
    setNotice({ msg, isError });
    setTimeout(() => setNotice(null), 3500);
  };

  const handleModeChange = (mode: BackendMode) => {
    setDualBackendMode(mode);
    showNotice(`Backend operating mode updated to: ${mode.replace('_', ' ').toUpperCase()}`);
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      saveBackupEndpointConfig({
        enabled: backupConfig.enabled,
        endpointUrl: urlInput,
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
      });
      setBackupConfig(getBackupEndpointConfig());
      showNotice('Secondary backup endpoint configuration saved successfully.');
      setApiKeyInput('');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to save configuration.', true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const res = await triggerBackupQueueSync();
      if (res.success) {
        showNotice(`Successfully synchronized ${res.syncedCount} queued record(s) to backup backend.`);
      } else {
        showNotice(res.error || 'Synchronization failed.', true);
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Sync failed.', true);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6 text-[#E9EDEF]">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#111B21] via-[#1F2C34] to-[#111B21] border border-[#22303A] p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-[#25D366]/5 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-wrap items-center justify-between gap-4 relative z-10">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#25D366]/10 border border-[#25D366]/30 text-[#25D366] text-xs font-semibold mb-2">
              <Zap className="w-3.5 h-3.5" />
              <span>Dual-Backend & Automatic Failover System</span>
            </div>
            <h2 className="text-xl font-bold tracking-tight">Active Infrastructure Resilience & Failover Hub</h2>
            <p className="text-xs text-[#8696A0] mt-1 max-w-2xl">
              NEXUS CHAT PRO maintains continuous uptime by automatically routing operations to the secondary backup backend whenever Firebase quota limits or temporary network disruptions occur.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 border ${
              status.activeService === 'firebase'
                ? 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/40'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
            }`}>
              <span className={`w-2 h-2 rounded-full ${status.activeService === 'firebase' ? 'bg-[#25D366] animate-pulse' : 'bg-amber-400 animate-ping'}`} />
              Active Backend: {status.activeService === 'firebase' ? 'Firebase (Primary)' : 'Backup (Secondary)'}
            </span>
          </div>
        </div>
      </div>

      {notice && (
        <div className={`p-4 rounded-xl border text-xs font-medium flex items-center gap-3 ${
          notice.isError ? 'bg-rose-500/10 border-rose-500/30 text-rose-300' : 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
        }`}>
          {notice.isError ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{notice.msg}</span>
        </div>
      )}

      {/* Mode Selector & Quick Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[#111B21] border border-[#22303A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8696A0] uppercase tracking-wider">Failover Mode</span>
            <Server className="w-4 h-4 text-[#25D366]" />
          </div>
          <div className="grid grid-cols-3 gap-2 pt-2">
            {(['auto', 'force_primary', 'force_backup'] as BackendMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => handleModeChange(m)}
                className={`py-2 px-2.5 rounded-lg text-[11px] font-semibold transition-all border ${
                  status.mode === m
                    ? 'bg-[#25D366]/20 text-[#25D366] border-[#25D366]/50 shadow-sm'
                    : 'bg-[#1F2C34] text-[#8696A0] border-[#2A3942] hover:text-[#E9EDEF]'
                }`}
              >
                {m === 'auto' ? 'Auto Failover' : m === 'force_primary' ? 'Force Primary' : 'Force Backup'}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[#8696A0]">
            {status.mode === 'auto'
              ? 'Automatically switches to backup if Firebase returns resource exhaustion or timeout.'
              : status.mode === 'force_primary'
              ? 'Locked to Primary Firebase backend regardless of health.'
              : 'Locked to Secondary Backup backend.'}
          </p>
        </div>

        <div className="rounded-xl bg-[#111B21] border border-[#22303A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8696A0] uppercase tracking-wider">Primary (Firebase)</span>
            <Database className="w-4 h-4 text-[#53BDEB]" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-sm font-bold">Firestore & Auth</span>
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              status.primaryHealthy ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-rose-500/15 text-rose-300'
            }`}>
              {status.primaryHealthy ? 'Healthy' : 'Quota / Degraded'}
            </span>
          </div>
          <p className="text-[11px] text-[#8696A0]">
            {status.primaryHealthy ? 'Normal read/write operations active.' : status.lastFailoverReason || 'Switched to backup due to quota.'}
          </p>
        </div>

        <div className="rounded-xl bg-[#111B21] border border-[#22303A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8696A0] uppercase tracking-wider">Secondary Backup Queue</span>
            <Activity className="w-4 h-4 text-amber-400" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-sm font-bold">{status.pendingSyncCount} Pending Records</span>
            <button
              type="button"
              disabled={syncing || status.pendingSyncCount === 0}
              onClick={handleManualSync}
              className="px-3 py-1 rounded-lg bg-[#25D366]/20 hover:bg-[#25D366]/30 text-[#25D366] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {syncing ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              <span>Sync Now</span>
            </button>
          </div>
          <p className="text-[11px] text-[#8696A0]">
            Queue status: <span className="font-semibold capitalize text-[#E9EDEF]">{status.syncQueueStatus}</span>
            {status.syncError ? ` (${status.syncError})` : ''}
          </p>
        </div>
      </div>

      {/* Backup Endpoint Configuration */}
      <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Cloud className="w-5 h-5 text-[#25D366]" />
              <span>Secondary Backup Endpoint Configuration</span>
            </h3>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Configure the remote backup endpoint URL and secure API key used for data synchronization during failover.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={backupConfig.enabled}
              onChange={(e) => {
                const next = e.target.checked;
                setBackupConfig((prev) => ({ ...prev, enabled: next }));
                saveBackupEndpointConfig({ enabled: next, endpointUrl: urlInput });
                showNotice(`Secondary backup endpoint ${next ? 'enabled' : 'disabled'}.`);
              }}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-[#22303A] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-[#8696A0] after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#25D366]" />
          </label>
        </div>

        <form onSubmit={handleSaveConfig} className="space-y-4 pt-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#8696A0]">Backup Endpoint URL</label>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://backup.nexuschatpro.internal/api/v1/sync"
                className="w-full bg-[#1F2C34] border border-[#2A3942] rounded-xl px-4 py-2.5 text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#8696A0]">
                API Secret Key {backupConfig.apiKeyMasked ? `(Current: ${backupConfig.apiKeyMasked})` : ''}
              </label>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Enter new backup API key to update"
                className="w-full bg-[#1F2C34] border border-[#2A3942] rounded-xl px-4 py-2.5 text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingConfig}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2 shadow-lg transition-all"
            >
              {savingConfig ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>Save Backup Endpoint</span>
            </button>
          </div>
        </form>
      </div>

      {/* Failover Diagnostics & Audit */}
      <div className="rounded-2xl bg-[#111B21] border border-[#22303A] p-6 space-y-4">
        <h3 className="text-base font-bold flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#53BDEB]" />
          <span>System Integrity & Data Preservation Guarantee</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="p-4 rounded-xl bg-[#1F2C34]/50 border border-[#2A3942] space-y-1">
            <div className="text-xs font-semibold text-[#25D366]">Idempotent Writes</div>
            <p className="text-[11px] text-[#8696A0]">
              All sync queue records carry unique UUIDs and version counters to prevent duplicate messages or double charges.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#1F2C34]/50 border border-[#2A3942] space-y-1">
            <div className="text-xs font-semibold text-[#53BDEB]">Conflict Prevention</div>
            <p className="text-[11px] text-[#8696A0]">
              Newer timestamps take precedence during synchronization. Existing user records are never overwritten by stale data.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#1F2C34]/50 border border-[#2A3942] space-y-1">
            <div className="text-xs font-semibold text-amber-400">Exponential Backoff</div>
            <p className="text-[11px] text-[#8696A0]">
              Failed sync retries apply jittered exponential backoff to eliminate quota spam and ensure graceful recovery.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
