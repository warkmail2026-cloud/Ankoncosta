import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Clock,
  Languages,
  Loader2,
  Mic,
  QrCode,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { AdminUser } from '../types';
import {
  clearNextGenAdminErrors,
  fetchNextGenAdminOverview,
  NextGenAdminOverview,
  performNextGenAdminUserAction,
  saveNextGenAdminConfig,
} from '../services/nextGenService';

interface NextGenAdminPanelProps {
  users: AdminUser[];
  onAuditLog: (action: string, target: string, details: string) => Promise<void> | void;
  onStatusToast?: (msg: string, isError?: boolean) => void;
}

export const NextGenAdminPanel: React.FC<NextGenAdminPanelProps> = ({
  users,
  onAuditLog,
  onStatusToast,
}) => {
  const [overview, setOverview] = useState<NextGenAdminOverview | null>(null);
  const [draftLimits, setDraftLimits] = useState<NextGenAdminOverview['limits'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [targetUid, setTargetUid] = useState('');
  const [suspendReason, setSuspendReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchNextGenAdminOverview();
      setOverview(data);
      setDraftLimits(data.limits);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Next-Gen telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftLimits || saving) return;
    setSaving(true);
    setError('');
    try {
      await saveNextGenAdminConfig(draftLimits);
      onStatusToast?.('Next-Gen limits & availability saved.', false);
      void onAuditLog(
        'NEXTGEN_CONFIG_UPDATED',
        'nextgen',
        `AI limit=${draftLimits.aiCompanionDailyLimit}/d, Translator=${draftLimits.translatorDailyLimit}/d, VTT=${draftLimits.voiceToTextDailyLimit}/d`
      );
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save Next-Gen settings.';
      setError(msg);
      onStatusToast?.(msg, true);
    } finally {
      setSaving(false);
    }
  };

  const handleUserAction = async (
    uid: string,
    action: 'suspend_ai' | 'unsuspend_ai' | 'suspend_all' | 'unsuspend_all'
  ) => {
    const cleanUid = uid.trim();
    if (!cleanUid || actionBusy) return;
    setActionBusy(true);
    setError('');
    try {
      await performNextGenAdminUserAction(cleanUid, action, suspendReason.trim() || undefined);
      onStatusToast?.(`Applied "${action}" for user ${cleanUid}.`, false);
      void onAuditLog('NEXTGEN_USER_ACTION', cleanUid, `${action} ${suspendReason.trim()}`.trim());
      setSuspendReason('');
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to apply user restriction.';
      setError(msg);
      onStatusToast?.(msg, true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleClearErrors = async () => {
    try {
      await clearNextGenAdminErrors();
      onStatusToast?.('Next-Gen error logs cleared.', false);
      await loadOverview();
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : 'Unable to clear logs.', true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-bold text-[#E9EDEF] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#25D366]" />
            <span>Next-Gen Experience Governance (10 Features)</span>
          </h2>
          <p className="text-xs text-[#8696A0] mt-0.5">
            Monitor AI Companion, Instant Translator, Voice-to-Text, Scheduled Messages & QR usage limits, restrict abuse, and audit errors.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading && !overview ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#25D366]" />
        </div>
      ) : (
        overview &&
        draftLimits && (
          <>
            {/* Live Telemetry Metric Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                {
                  label: 'AI Companion Today',
                  val: overview.usage.totals.aiCompanion || 0,
                  icon: Bot,
                  accent: 'text-[#25D366]',
                },
                {
                  label: 'Translations Today',
                  val: overview.usage.totals.translator || 0,
                  icon: Languages,
                  accent: 'text-sky-400',
                },
                {
                  label: 'Voice-to-Text Today',
                  val: overview.usage.totals.voiceToText || 0,
                  icon: Mic,
                  accent: 'text-amber-400',
                },
                {
                  label: 'Scheduled Queued / Sent',
                  val: `${overview.scheduledPendingCount} / ${overview.scheduledSentCount}`,
                  icon: Clock,
                  accent: 'text-violet-400',
                },
                {
                  label: 'QR Tokens (Revoked)',
                  val: `${overview.qrTokenCount} (${overview.revokedQrCount})`,
                  icon: QrCode,
                  accent: 'text-emerald-300',
                },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                      <span>{stat.label}</span>
                      <Icon className={`w-4 h-4 ${stat.accent}`} />
                    </div>
                    <p className="text-xl font-bold text-[#E9EDEF] tabular-nums">{stat.val}</p>
                  </div>
                );
              })}
            </div>

            {/* Global Daily Limits & Toggles */}
            <form
              onSubmit={(e) => void handleSaveConfig(e)}
              className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#E9EDEF]">
                    AI & Next-Gen Quota Limits & Availability
                  </h3>
                  <p className="text-xs text-[#8696A0]">
                    Server-enforced daily per-user caps across AI Companion, Translator, Voice-to-Text & Scheduled Messages.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center gap-1.5 shrink-0"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Save Limits</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="text-xs text-[#8696A0]">
                  AI Companion Daily Limit / User
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={draftLimits.aiCompanionDailyLimit}
                    onChange={(e) =>
                      setDraftLimits((prev) =>
                        prev ? { ...prev, aiCompanionDailyLimit: Number(e.target.value) || 60 } : prev
                      )
                    }
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                  />
                </label>
                <label className="text-xs text-[#8696A0]">
                  Translator Daily Limit / User
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={draftLimits.translatorDailyLimit}
                    onChange={(e) =>
                      setDraftLimits((prev) =>
                        prev ? { ...prev, translatorDailyLimit: Number(e.target.value) || 120 } : prev
                      )
                    }
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                  />
                </label>
                <label className="text-xs text-[#8696A0]">
                  Voice-to-Text Daily Limit / User
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={draftLimits.voiceToTextDailyLimit}
                    onChange={(e) =>
                      setDraftLimits((prev) =>
                        prev ? { ...prev, voiceToTextDailyLimit: Number(e.target.value) || 50 } : prev
                      )
                    }
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                  />
                </label>
                <label className="text-xs text-[#8696A0]">
                  Scheduled Msgs Daily Limit / User
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={draftLimits.scheduledMessagesDailyLimit}
                    onChange={(e) =>
                      setDraftLimits((prev) =>
                        prev ? { ...prev, scheduledMessagesDailyLimit: Number(e.target.value) || 40 } : prev
                      )
                    }
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {(
                  [
                    { key: 'aiCompanionEnabled', label: 'AI Companion Active' },
                    { key: 'translatorEnabled', label: 'Message Translator Active' },
                    { key: 'voiceToTextEnabled', label: 'Voice-to-Text Active' },
                    { key: 'scheduledMessagesEnabled', label: 'Scheduled Send Active' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer"
                  >
                    <span className="text-xs font-medium text-[#E9EDEF]">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(draftLimits[item.key])}
                      onChange={(e) =>
                        setDraftLimits((prev) =>
                          prev ? { ...prev, [item.key]: e.target.checked } : prev
                        )
                      }
                      className="w-4 h-4 accent-[#25D366]"
                    />
                  </label>
                ))}
              </div>
            </form>

            {/* User Suspension & Abuse Governance */}
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#E9EDEF] flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  <span>Per-User Next-Gen & AI Restrictions</span>
                </h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Suspend or restore AI Companion, Translator, Voice-to-Text, or all Next-Gen server endpoints for any specific user.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={targetUid}
                  onChange={(e) => setTargetUid(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="">Select user...</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.handle})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={targetUid}
                  onChange={(e) => setTargetUid(e.target.value)}
                  placeholder="Or paste UID..."
                  className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
                <input
                  type="text"
                  value={suspendReason}
                  onChange={(e) => setSuspendReason(e.target.value)}
                  placeholder="Optional restriction reason..."
                  className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={actionBusy || !targetUid.trim()}
                  onClick={() => void handleUserAction(targetUid, 'suspend_ai')}
                  className="px-3.5 py-2 rounded-xl bg-amber-500/15 text-amber-300 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-45"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>Suspend AI Features</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy || !targetUid.trim()}
                  onClick={() => void handleUserAction(targetUid, 'unsuspend_ai')}
                  className="px-3.5 py-2 rounded-xl bg-[#25D366]/15 text-[#25D366] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-45"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Restore AI</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy || !targetUid.trim()}
                  onClick={() => void handleUserAction(targetUid, 'suspend_all')}
                  className="px-3.5 py-2 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-semibold disabled:opacity-45"
                >
                  Suspend All Next-Gen
                </button>
                <button
                  type="button"
                  disabled={actionBusy || !targetUid.trim()}
                  onClick={() => void handleUserAction(targetUid, 'unsuspend_all')}
                  className="px-3.5 py-2 rounded-xl bg-[#202C33] text-[#E9EDEF] text-xs font-semibold disabled:opacity-45"
                >
                  Restore All
                </button>
              </div>

              {overview.userControls.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#222E35]">
                  <p className="text-[11px] font-semibold text-[#8696A0] uppercase">
                    Active Restrictions ({overview.userControls.length})
                  </p>
                  {overview.userControls.map((ctrl) => (
                    <div
                      key={ctrl.uid}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#202C33] text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#E9EDEF] truncate">
                          {ctrl.displayName || ctrl.email || ctrl.uid}
                        </p>
                        <p className="text-[11px] text-[#8696A0] truncate">
                          {ctrl.nextGenSuspended ? 'All Next-Gen Suspended' : ctrl.aiSuspended ? 'AI Suspended' : 'Restricted'}
                          {ctrl.reason ? ` · ${ctrl.reason}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUserAction(ctrl.uid, 'unsuspend_all')}
                        className="px-3 py-1 rounded-lg bg-[#25D366]/15 text-[#25D366] text-[11px] font-semibold"
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Error Logs */}
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#E9EDEF] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  <span>Next-Gen & AI Error Logs ({overview.errors.length})</span>
                </h3>
                {overview.errors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearErrors()}
                    className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-rose-500/15 text-xs text-rose-300 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Logs</span>
                  </button>
                )}
              </div>

              {overview.errors.length === 0 ? (
                <p className="text-xs text-[#8696A0]">No Next-Gen errors recorded.</p>
              ) : (
                <div className="max-h-60 overflow-y-auto space-y-2 custom-scrollbar">
                  {overview.errors.map((errItem) => (
                    <div
                      key={errItem.id}
                      className="rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#8696A0]">
                        <span className="font-semibold text-rose-300">
                          {errItem.feature} · {errItem.code}
                        </span>
                        <span className="tabular-nums">
                          {new Date(errItem.tsMs).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[#E9EDEF]">{errItem.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
};
