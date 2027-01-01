import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  History,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  MarketplaceBuyerRestrictionRecord,
  MarketplaceOrder,
  MarketplaceProtectionConfig,
} from '../types/marketplace';
import {
  fetchAdminBlocklist,
  fetchAdminBuyerProtectionHistory,
  performAdminBlocklistAction,
  updateAdminBlocklistConfig,
} from '../services/marketplaceService';

interface MarketplaceBlocklistPanelProps {
  onToast?: (msg: string) => void;
  onAuditChanged?: () => void;
}

export const MarketplaceBlocklistPanel: React.FC<MarketplaceBlocklistPanelProps> = ({
  onToast,
  onAuditChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<MarketplaceBuyerRestrictionRecord[]>([]);
  const [config, setConfig] = useState<MarketplaceProtectionConfig>({
    autoRestrictEnabled: true,
    cancellationThreshold: 5,
    defaultRestrictionDays: 14,
    updatedAtMs: 0,
  });
  const [summary, setSummary] = useState({
    totalTracked: 0,
    restrictedCount: 0,
    blockedCount: 0,
    pendingAppealsCount: 0,
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [savingConfig, setSavingConfig] = useState(false);

  // Admin action modal / drafts
  const [actionTarget, setActionTarget] = useState<{
    record: MarketplaceBuyerRestrictionRecord;
    mode: 'restrict' | 'block' | 'set_duration';
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionDays, setActionDays] = useState('14');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Customer full history modal
  const [historyData, setHistoryData] = useState<{
    record: MarketplaceBuyerRestrictionRecord | null;
    orders: MarketplaceOrder[];
  } | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadBlocklist = async () => {
    setLoading(true);
    try {
      const res = await fetchAdminBlocklist({
        search: search.trim() || undefined,
        status: statusFilter,
      });
      setRecords(res.records || []);
      if (res.config) setConfig(res.config);
      if (res.summary) setSummary(res.summary);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to load customer blocklist.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBlocklist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const res = await updateAdminBlocklistConfig({
        autoRestrictEnabled: config.autoRestrictEnabled,
        cancellationThreshold: Math.max(1, Math.min(50, Number(config.cancellationThreshold || 5))),
        defaultRestrictionDays: Math.max(1, Math.min(365, Number(config.defaultRestrictionDays || 14))),
      });
      setConfig(res.config);
      onToast?.('Customer protection rules saved.');
      onAuditChanged?.();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to save rules.');
    } finally {
      setSavingConfig(false);
    }
  };

  const openHistory = async (uid: string) => {
    setLoadingHistory(true);
    try {
      const res = await fetchAdminBuyerProtectionHistory(uid);
      setHistoryData({ record: res.record, orders: res.orders || [] });
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to fetch customer history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  return (
    <div className="space-y-4 text-xs text-white">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
          <p className="text-[11px] text-[#8696A0]">Tracked Customers</p>
          <p className="mt-1 text-xl font-black tabular-nums">{summary.totalTracked}</p>
        </div>
        <div className="rounded-2xl border border-amber-500/30 bg-[#111B21] p-4">
          <p className="text-[11px] text-amber-300">Restricted</p>
          <p className="mt-1 text-xl font-black text-amber-300 tabular-nums">{summary.restrictedCount}</p>
        </div>
        <div className="rounded-2xl border border-rose-500/30 bg-[#111B21] p-4">
          <p className="text-[11px] text-rose-300">Blocked</p>
          <p className="mt-1 text-xl font-black text-rose-400 tabular-nums">{summary.blockedCount}</p>
        </div>
        <div className="rounded-2xl border border-sky-500/30 bg-[#111B21] p-4">
          <p className="text-[11px] text-sky-300">Pending Appeals</p>
          <p className="mt-1 text-xl font-black text-sky-300 tabular-nums">{summary.pendingAppealsCount}</p>
        </div>
      </div>

      {/* Auto-Restriction Threshold & Exemption Policy Control */}
      <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-white">
              Repeated Order Cancellation Protection Policy
            </h3>
            <p className="text-[11px] text-[#8696A0]">
              Seller mistakes, out-of-stock cancellations, and courier delivery faults are automatically exempt and never penalize buyers.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 font-bold">
            <input
              type="checkbox"
              checked={config.autoRestrictEnabled}
              onChange={(e) => setConfig((p) => ({ ...p, autoRestrictEnabled: e.target.checked }))}
              className="h-4 w-4 accent-[#25D366]"
            />
            Auto-Restrict Enabled
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="text-[11px] text-[#8696A0]">Unnecessary Cancellation Threshold (Default 5)</span>
            <input
              type="number"
              min={1}
              max={50}
              value={config.cancellationThreshold}
              onChange={(e) =>
                setConfig((p) => ({ ...p, cancellationThreshold: Number(e.target.value) }))
              }
              className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-[#8696A0]">Default Restriction Duration (Days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={config.defaultRestrictionDays}
              onChange={(e) =>
                setConfig((p) => ({ ...p, defaultRestrictionDays: Number(e.target.value) }))
              }
              className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig()}
              className="w-full rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A] hover:bg-[#1EBE5D] disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save Protection Rules'}
            </button>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All Tracked' },
              { id: 'restricted', label: 'Restricted' },
              { id: 'blocked', label: 'Blocked' },
              { id: 'pending_appeals', label: 'Pending Appeals' },
              { id: 'active', label: 'Active' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                statusFilter === f.id
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'border border-[#2A3942] bg-[#0B141A] text-[#8696A0] hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadBlocklist();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8696A0]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, email or UID..."
              className="rounded-xl border border-[#2A3942] bg-[#0B141A] py-1.5 pl-8 pr-3 text-xs text-white"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-1.5 font-semibold text-white hover:border-[#25D366]"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => void loadBlocklist()}
            className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-1.5 text-[#8696A0] hover:text-white"
            aria-label="Refresh blocklist"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Blocklist Records */}
      {loading ? (
        <div className="h-40 animate-pulse rounded-2xl bg-[#111B21]" />
      ) : records.length === 0 ? (
        <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-12 text-center text-[#8696A0]">
          No customer cancellation records match the current filter.
        </div>
      ) : (
        <div className="space-y-3">
          {records.map((rec) => {
            const busy = busyUid === rec.uid;
            const pendingAppeals = (rec.appeals || []).filter((a) => a.status === 'pending');
            const badgeCls =
              rec.status === 'blocked'
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : rec.status === 'restricted'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-emerald-500/20 text-[#25D366] border-emerald-500/30';

            return (
              <div
                key={rec.uid}
                className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {rec.avatarUrl ? (
                      <img
                        src={rec.avatarUrl}
                        alt={rec.displayName}
                        referrerPolicy="no-referrer"
                        className="h-11 w-11 shrink-0 rounded-full object-cover border border-[#2A3942]"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#202C33] font-extrabold text-[#25D366]">
                        {(rec.displayName || 'C').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-white">{rec.displayName}</span>
                        <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}>
                          {rec.status}
                        </span>
                      </div>
                      <p className="font-mono text-[10.5px] text-[#8696A0]">
                        {rec.uid} {rec.email ? `· ${rec.email}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Stats */}
                  <div className="flex flex-wrap gap-3 rounded-xl bg-[#0B141A] px-3 py-2 text-center tabular-nums">
                    <div>
                      <p className="font-black text-white">{rec.totalOrders}</p>
                      <p className="text-[10px] text-[#8696A0]">Total Orders</p>
                    </div>
                    <div>
                      <p className="font-black text-[#25D366]">{rec.completedOrders}</p>
                      <p className="text-[10px] text-[#8696A0]">Completed</p>
                    </div>
                    <div>
                      <p className="font-black text-rose-400">
                        {rec.eligibleCancellationCount} / {config.cancellationThreshold}
                      </p>
                      <p className="text-[10px] text-[#8696A0]">Counted Cancels</p>
                    </div>
                    <div>
                      <p className="font-black text-sky-300">{rec.exemptCancellationCount}</p>
                      <p className="text-[10px] text-[#8696A0]">Exempt Faults</p>
                    </div>
                  </div>
                </div>

                {(rec.restrictionReason || rec.restrictedAtMs) && (
                  <div className="rounded-xl border border-[#202C33] bg-[#0B141A] px-3 py-2 text-[11px] text-slate-300">
                    {rec.restrictionReason && <p><strong>Reason:</strong> {rec.restrictionReason}</p>}
                    <p className="text-[#8696A0]">
                      {rec.restrictedAtMs ? `Restricted: ${new Date(rec.restrictedAtMs).toLocaleString()}` : ''}
                      {rec.restrictedUntilMs ? ` · Expires: ${new Date(rec.restrictedUntilMs).toLocaleDateString()}` : ''}
                    </p>
                  </div>
                )}

                {rec.cancellationLogs?.length > 0 && (
                  <div className="space-y-1 text-[11px] text-[#8696A0]">
                    <p className="font-bold text-slate-300">Recent Cancellations:</p>
                    {rec.cancellationLogs.slice(0, 3).map((log) => (
                      <p key={log.id}>
                        • {log.orderId}: <span className="text-slate-200">{log.reason || log.reasonCategory}</span>{' '}
                        {log.countsAgainstBuyer ? (
                          <span className="text-rose-400">(Counted)</span>
                        ) : (
                          <span className="text-[#25D366]">(Exempt — Seller/Courier fault)</span>
                        )}
                      </p>
                    ))}
                  </div>
                )}

                {/* Pending Appeals */}
                {pendingAppeals.map((ap) => (
                  <div
                    key={ap.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 p-3"
                  >
                    <div>
                      <p className="font-bold text-sky-200">Appeal Pending Review · {ap.reason}</p>
                      {ap.details && <p className="mt-0.5 text-slate-200">{ap.details}</p>}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusyUid(rec.uid);
                          try {
                            await performAdminBlocklistAction(rec.uid, {
                              action: 'approve_appeal',
                              appealId: ap.id,
                              resetCancelCount: true,
                              reason: 'Appeal approved by Admin',
                            });
                            onToast?.('Appeal approved and customer unblocked.');
                            onAuditChanged?.();
                            void loadBlocklist();
                          } catch (e) {
                            onToast?.(e instanceof Error ? e.message : 'Action failed.');
                          } finally {
                            setBusyUid(null);
                          }
                        }}
                        className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A] disabled:opacity-50"
                      >
                        Approve &amp; Unblock
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusyUid(rec.uid);
                          try {
                            await performAdminBlocklistAction(rec.uid, {
                              action: 'reject_appeal',
                              appealId: ap.id,
                              reason: 'Appeal declined by Admin',
                            });
                            onToast?.('Appeal rejected.');
                            onAuditChanged?.();
                            void loadBlocklist();
                          } catch (e) {
                            onToast?.(e instanceof Error ? e.message : 'Action failed.');
                          } finally {
                            setBusyUid(null);
                          }
                        }}
                        className="rounded-lg border border-rose-500/40 px-3 py-1.5 font-semibold text-rose-300 disabled:opacity-50"
                      >
                        Reject Appeal
                      </button>
                    </div>
                  </div>
                ))}

                {/* Action Controls */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[#202C33] pt-2.5">
                  <button
                    type="button"
                    onClick={() => void openHistory(rec.uid)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2A3942] bg-[#0B141A] px-3 py-1.5 font-semibold text-slate-200 hover:border-[#25D366]"
                  >
                    <History className="h-3.5 w-3.5" /> View Order History
                  </button>
                  {rec.status !== 'active' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusyUid(rec.uid);
                        try {
                          await performAdminBlocklistAction(rec.uid, {
                            action: 'unblock',
                            resetCancelCount: true,
                            reason: 'Unblocked by Admin',
                          });
                          onToast?.('Customer unblocked and cancellation counter reset.');
                          onAuditChanged?.();
                          void loadBlocklist();
                        } catch (e) {
                          onToast?.(e instanceof Error ? e.message : 'Unable to unblock.');
                        } finally {
                          setBusyUid(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A] disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Unblock Customer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActionDays(String(config.defaultRestrictionDays || 14));
                      setActionReason(rec.restrictionReason || 'Temporary restriction due to repeated cancellations');
                      setActionTarget({ record: rec, mode: rec.status === 'active' ? 'restrict' : 'set_duration' });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-3 py-1.5 font-semibold text-amber-300"
                  >
                    <Clock className="h-3.5 w-3.5" /> {rec.status === 'active' ? 'Restrict' : 'Set Duration'}
                  </button>
                  {rec.status !== 'blocked' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionDays('365');
                        setActionReason('Blocked by Admin for repeated order cancellations');
                        setActionTarget({ record: rec, mode: 'block' });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-3 py-1.5 font-semibold text-rose-300"
                    >
                      <Ban className="h-3.5 w-3.5" /> Block Customer
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Admin Action Modal */}
      {actionTarget && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-white">
                {actionTarget.mode === 'block'
                  ? 'Block Customer'
                  : actionTarget.mode === 'set_duration'
                    ? 'Update Restriction Duration'
                    : 'Restrict Customer Ordering'}
              </h4>
              <button type="button" onClick={() => setActionTarget(null)} className="text-[#8696A0]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-[#8696A0]">
              Target: <strong className="text-white">{actionTarget.record.displayName}</strong> ({actionTarget.record.uid})
            </p>
            {actionTarget.mode !== 'block' && (
              <label className="block space-y-1">
                <span className="text-[11px] text-[#8696A0]">Duration (Days)</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={actionDays}
                  onChange={(e) => setActionDays(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-[11px] text-[#8696A0]">Reason</span>
              <textarea
                rows={2}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionTarget(null)}
                className="rounded-xl px-4 py-2 font-semibold text-[#8696A0]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyUid === actionTarget.record.uid}
                onClick={async () => {
                  const uid = actionTarget.record.uid;
                  setBusyUid(uid);
                  try {
                    await performAdminBlocklistAction(uid, {
                      action: actionTarget.mode,
                      durationDays: Number(actionDays || 14),
                      reason: actionReason.trim(),
                    });
                    onToast?.('Customer protection status updated.');
                    onAuditChanged?.();
                    setActionTarget(null);
                    void loadBlocklist();
                  } catch (e) {
                    onToast?.(e instanceof Error ? e.message : 'Unable to apply action.');
                  } finally {
                    setBusyUid(null);
                  }
                }}
                className={`rounded-xl px-4 py-2 font-bold ${
                  actionTarget.mode === 'block'
                    ? 'bg-rose-600 text-white'
                    : 'bg-[#25D366] text-[#0B141A]'
                }`}
              >
                Confirm Action
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Order & Cancellation History Modal */}
      {(loadingHistory || historyData) && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center overflow-y-auto ios-scroll bg-black/75 p-4"
          onClick={() => setHistoryData(null)}
        >
          <div
            className="my-auto max-h-[88dvh] w-full max-w-2xl space-y-4 overflow-y-auto ios-scroll rounded-2xl border border-[#2A3942] bg-[#111B21] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#202C33] pb-3">
              <h4 className="flex items-center gap-2 text-sm font-extrabold text-white">
                <ShieldAlert className="h-4 w-4 text-[#25D366]" />
                Customer Order &amp; Cancellation History
              </h4>
              <button type="button" onClick={() => setHistoryData(null)} className="text-[#8696A0]">
                <X className="h-4 w-4" />
              </button>
            </div>
            {loadingHistory ? (
              <div className="h-32 animate-pulse rounded-xl bg-[#0B141A]" />
            ) : historyData ? (
              <div className="space-y-4">
                {historyData.record && (
                  <div className="rounded-xl bg-[#0B141A] p-3 text-[11px]">
                    <p className="font-bold text-white">
                      {historyData.record.displayName} · {historyData.record.totalOrders} orders ·{' '}
                      {historyData.record.completedOrders} completed ·{' '}
                      {historyData.record.eligibleCancellationCount} counted cancels ·{' '}
                      {historyData.record.exemptCancellationCount} exempt
                    </p>
                  </div>
                )}
                <div className="space-y-2">
                  <p className="font-bold text-white">Orders ({historyData.orders.length})</p>
                  {historyData.orders.length === 0 ? (
                    <p className="text-[#8696A0]">No orders found for this customer.</p>
                  ) : (
                    historyData.orders.map((o) => (
                      <div key={o.orderId} className="rounded-xl border border-[#202C33] bg-[#0B141A] p-3 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-white">{o.orderId}</span>
                          <span className="uppercase font-bold text-[#25D366]">{o.status.replace(/_/g, ' ')}</span>
                        </div>
                        <p className="text-[#8696A0]">
                          {new Date(o.createdAtMs).toLocaleString()} · Total ৳{o.grandTotalBdt} ({o.paymentMethod})
                        </p>
                        {o.cancelReason && (
                          <p className="mt-1 text-rose-300">Cancel reason: {o.cancelReason}</p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
