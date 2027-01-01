import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Wifi,
} from 'lucide-react';
import type {
  NameDropAbuseReport,
  NameDropAdminConfig,
  NameDropAdminStats,
  NameDropFieldKey,
} from '../types';
import {
  fetchNameDropAdminDashboard,
  saveNameDropAdminConfig,
  updateNameDropAbuseReportStatus,
} from '../services/nameDropService';

interface NameDropAdminPanelProps {
  onAuditLog?: (action: string, target: string, meta?: string) => void;
}

const DEFAULT_CONFIG: NameDropAdminConfig = {
  enabled: true,
  androidEnabled: true,
  iosEnabled: true,
  qrFallbackEnabled: true,
  nfcEnabled: true,
  nearbyDiscoveryEnabled: true,
  allowedFields: {
    photo: true,
    displayName: true,
    nexusId: true,
    username: true,
    bio: true,
    profileLink: true,
    qrCard: true,
    phone: true,
    email: true,
  },
  tokenTtlSec: 120,
  maxSessionsPerHour: 30,
  requireMutualConsent: true,
  singleUseAntiReplay: true,
  updatedAtMs: 0,
};

const FIELD_LABELS: Array<{ key: NameDropFieldKey; label: string; sensitive?: boolean }> = [
  { key: 'photo', label: 'Profile Photo' },
  { key: 'displayName', label: 'Display Name' },
  { key: 'nexusId', label: 'NEXUS ID' },
  { key: 'username', label: 'Username (@handle)' },
  { key: 'bio', label: 'Bio / About' },
  { key: 'profileLink', label: 'Profile Deep Link' },
  { key: 'qrCard', label: 'Digital QR Identity Card' },
  { key: 'phone', label: 'Phone Number (user opt-in)', sensitive: true },
  { key: 'email', label: 'Email Address (user opt-in)', sensitive: true },
];

export const NameDropAdminPanel: React.FC<NameDropAdminPanelProps> = ({ onAuditLog }) => {
  const [config, setConfig] = useState<NameDropAdminConfig>(DEFAULT_CONFIG);
  const [stats, setStats] = useState<NameDropAdminStats | null>(null);
  const [reports, setReports] = useState<NameDropAbuseReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reportBusyId, setReportBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchNameDropAdminDashboard();
      setConfig(data.config);
      setStats(data.stats);
      setReports(data.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load NameDrop Pro dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setToast(null);
    try {
      const updated = await saveNameDropAdminConfig(config);
      setConfig(updated);
      setToast('NEXUS NameDrop Pro configuration saved.');
      onAuditLog?.(
        'UPDATE_NAMEDROP_CONFIG',
        'namedrop_pro',
        `enabled=${updated.enabled}, ttl=${updated.tokenTtlSec}s, rate=${updated.maxSessionsPerHour}/hr`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleReportStatus = async (reportId: string, status: 'resolved' | 'dismissed') => {
    setReportBusyId(reportId);
    setError(null);
    try {
      await updateNameDropAbuseReportStatus(reportId, status);
      setReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, status, resolvedAtMs: Date.now() } : r))
      );
      onAuditLog?.('UPDATE_NAMEDROP_REPORT', reportId, `status=${status}`);
      setToast(`Abuse report marked ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update report status');
    } finally {
      setReportBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#13222B] via-[#111B21] to-[#0D1A18] border border-[#25D366]/30 p-5 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#25D366] via-[#00A884] to-[#F59E0B] flex items-center justify-center shadow-[0_6px_18px_rgba(37,211,102,0.32)] shrink-0">
              <Radio className="w-6 h-6 text-[#0B141A]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-display font-bold text-white">NEXUS NAME DROP PRO</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30">
                  Mutual Consent & Zero-PII Telemetry
                </span>
              </div>
              <p className="text-xs text-[#8696A0] mt-1 max-w-2xl">
                Control phone-to-phone NameDrop Pro contact sharing across Android (NFC, Nearby BLE,
                QR), iOS (MultipeerConnectivity, CoreNFC, QR), and Web browsers (QR / HTTPS Link /
                Short Code).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || loading}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#20BD5A] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save Controls</span>
            </button>
          </div>
        </div>

        {toast && (
          <div className="mt-4 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}
        {error && (
          <div className="mt-4 px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Live Usage Statistics (Strictly Anonymized / Zero PII) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            label: 'Sessions Created',
            value: stats?.totalSessionsCreated ?? 0,
            tone: 'text-[#25D366]',
          },
          {
            label: 'Completed Shares',
            value: stats?.completedExchanges ?? 0,
            tone: 'text-emerald-300',
          },
          {
            label: 'Cancelled',
            value: stats?.cancelledSessions ?? 0,
            tone: 'text-amber-300',
          },
          {
            label: 'Expired Tokens',
            value: stats?.expiredSessions ?? 0,
            tone: 'text-slate-300',
          },
          {
            label: 'Rejected Replays',
            value: stats?.rejectedTokens ?? 0,
            tone: 'text-rose-300',
          },
          {
            label: 'Rate Limited',
            value: stats?.rateLimitedAttempts ?? 0,
            tone: 'text-orange-300',
          },
        ].map((metric) => (
          <div key={metric.label} className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-3.5">
            <p className="text-[11px] text-[#8696A0] font-medium">{metric.label}</p>
            <p className={`text-xl font-bold tabular-nums mt-1 ${metric.tone}`}>
              {loading ? '—' : metric.value}
            </p>
          </div>
        ))}
      </div>

      {/* Core Platform & Transport Switches */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Wifi className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-bold text-white">Platform & Transport Controls</h3>
          </div>

          <div className="space-y-2.5">
            {(
              [
                {
                  key: 'enabled',
                  label: 'Enable NEXUS NameDrop Pro Globally',
                  desc: 'Master kill-switch across all clients and pairing endpoints.',
                },
                {
                  key: 'androidEnabled',
                  label: 'Enable Android Support',
                  desc: 'Allows Android APK native NFC/BLE + Android Chrome Web NFC.',
                },
                {
                  key: 'iosEnabled',
                  label: 'Enable iOS-Compatible Sharing',
                  desc: 'Allows iOS MultipeerConnectivity / CoreNFC and iPhone Safari QR/Link.',
                },
                {
                  key: 'nfcEnabled',
                  label: 'Enable NFC Tag Tap-to-Share',
                  desc: 'Write & read signed pairing tokens over NDEF hardware.',
                },
                {
                  key: 'nearbyDiscoveryEnabled',
                  label: 'Enable Nearby BLE / Direct Discovery',
                  desc: 'Short-range Bluetooth LE / Multipeer opaque session discovery.',
                },
                {
                  key: 'qrFallbackEnabled',
                  label: 'Enable Cross-Platform QR & Short Code',
                  desc: '6-character pairing code, QR scanner & ?nxnd= invite links.',
                },
              ] as const
            ).map((item) => {
              const checked = Boolean(config[item.key]);
              return (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#202C33] cursor-pointer hover:border-[#2A3942]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#E9EDEF]">{item.label}</p>
                    <p className="text-[11px] text-[#8696A0] mt-0.5">{item.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#25D366] shrink-0"
                  />
                </label>
              );
            })}
          </div>
        </div>

        {/* Security, TTL, Rate Limits & Allowed Fields */}
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#F59E0B]" />
              <h3 className="text-sm font-bold text-white">Security, Expiry & Rate Limits</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block p-3 rounded-xl bg-[#0B141A] border border-[#202C33]">
                <span className="text-[11px] font-semibold text-[#8696A0] block">
                  Token Expiration TTL (30–600 sec)
                </span>
                <input
                  type="number"
                  min={30}
                  max={600}
                  value={config.tokenTtlSec}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      tokenTtlSec: Math.min(600, Math.max(30, Number(e.target.value) || 120)),
                    }))
                  }
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-sm font-bold text-white"
                />
              </label>

              <label className="block p-3 rounded-xl bg-[#0B141A] border border-[#202C33]">
                <span className="text-[11px] font-semibold text-[#8696A0] block">
                  Max Sessions / Hour / User (5–200)
                </span>
                <input
                  type="number"
                  min={5}
                  max={200}
                  value={config.maxSessionsPerHour}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      maxSessionsPerHour: Math.min(
                        200,
                        Math.max(5, Number(e.target.value) || 30)
                      ),
                    }))
                  }
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-sm font-bold text-white"
                />
              </label>
            </div>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#202C33] cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-[#E9EDEF]">
                  Require Explicit Mutual Consent
                </p>
                <p className="text-[11px] text-[#8696A0]">
                  Both users must approve before the server releases exchanged contact details.
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.requireMutualConsent}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, requireMutualConsent: e.target.checked }))
                }
                className="w-4 h-4 accent-[#25D366] shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#202C33] cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-[#E9EDEF]">
                  Enforce Single-Use Anti-Replay Tokens
                </p>
                <p className="text-[11px] text-[#8696A0]">
                  HMAC nonce is invalidated immediately after peer pairing or cancellation.
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.singleUseAntiReplay}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    singleUseAntiReplay: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-[#25D366] shrink-0"
              />
            </label>
          </div>

          <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#25D366]" />
              <h3 className="text-sm font-bold text-white">Allowed Contact Fields</h3>
            </div>
            <p className="text-[11px] text-[#8696A0]">
              Unchecking a field prevents any user from exchanging it via NameDrop Pro (phone & email
              remain OFF by default on the user side even when allowed here).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {FIELD_LABELS.map((f) => (
                <label
                  key={f.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#202C33] cursor-pointer"
                >
                  <span className="text-xs text-[#E9EDEF] truncate">
                    {f.label}
                    {f.sensitive && (
                      <span className="ml-1.5 text-[10px] text-amber-300 font-semibold">
                        (Sensitive)
                      </span>
                    )}
                  </span>
                  <input
                    type="checkbox"
                    checked={config.allowedFields[f.key] !== false}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        allowedFields: {
                          ...prev.allowedFields,
                          [f.key]: e.target.checked,
                        },
                      }))
                    }
                    className="w-4 h-4 accent-[#25D366] shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Platform Compatibility & Transport Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold text-white">
              Transport & Device Compatibility Breakdown
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#202C33] space-y-1.5">
              <p className="text-[11px] font-semibold text-[#8696A0]">By Transport</p>
              {Object.entries(stats?.byTransport || {}).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between">
                  <span className="uppercase text-[#E9EDEF]">{k}</span>
                  <span className="font-bold text-[#25D366] tabular-nums">{v}</span>
                </div>
              ))}
            </div>
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#202C33] space-y-1.5">
              <p className="text-[11px] font-semibold text-[#8696A0]">By Platform</p>
              {Object.entries(stats?.byPlatform || {}).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between">
                  <span className="text-[#E9EDEF]">{k}</span>
                  <span className="font-bold text-sky-300 tabular-nums">{v}</span>
                </div>
              ))}
            </div>
          </div>
          {stats && Object.keys(stats.failureReasons).length > 0 && (
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#202C33] space-y-1.5">
              <p className="text-[11px] font-semibold text-amber-300">Failure Counters</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(stats.failureReasons).map(([reason, count]) => (
                  <span
                    key={reason}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200"
                  >
                    {reason}: <strong className="tabular-nums">{count}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Abuse & Suspicious Attempt Reports */}
        <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <h3 className="text-sm font-bold text-white">Abuse & Suspicious Reports</h3>
            </div>
            <span className="text-[11px] text-[#8696A0] flex items-center gap-1">
              <Users className="w-3.5 h-3.5" />
              {reports.filter((r) => r.status === 'open').length} open
            </span>
          </div>

          {reports.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#0B141A] border border-[#202C33] text-center text-xs text-[#8696A0]">
              No NameDrop abuse reports recorded.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {reports.map((rep) => (
                <div
                  key={rep.id}
                  className="p-3 rounded-xl bg-[#0B141A] border border-[#202C33] flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-white">{rep.reason}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          rep.status === 'open'
                            ? 'bg-rose-500/15 text-rose-300'
                            : rep.status === 'resolved'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-500/15 text-slate-300'
                        }`}
                      >
                        {rep.status}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#8696A0] mt-1">
                      Transport: {rep.transport.toUpperCase()} · Session: {rep.sessionId.slice(0, 12)}
                    </p>
                    <p className="text-[10px] text-[#667781] mt-0.5">
                      {new Date(rep.createdAtMs).toLocaleString()}
                    </p>
                  </div>
                  {rep.status === 'open' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={reportBusyId === rep.id}
                        onClick={() => void handleReportStatus(rep.id, 'resolved')}
                        className="px-2.5 py-1 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[11px] font-semibold text-[#25D366]"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        disabled={reportBusyId === rep.id}
                        onClick={() => void handleReportStatus(rep.id, 'dismissed')}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#8696A0]"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
