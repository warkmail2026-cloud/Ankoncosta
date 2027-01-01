import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Loader2,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import {
  type BankDepositRequestItem,
  fetchAdminBankDeposits,
  formatBankDateTime,
  reviewBankDepositAdmin,
} from '../services/nexusBankService';

interface NexusBankDepositsAdminTabProps {
  onNotifyToast: (msg: string, isError?: boolean) => void;
  onApproved?: () => void;
  onPendingCountChange?: (count: number) => void;
}

export const NexusBankDepositsAdminTab: React.FC<NexusBankDepositsAdminTabProps> = ({
  onNotifyToast,
  onApproved,
  onPendingCountChange,
}) => {
  const [deposits, setDeposits] = useState<BankDepositRequestItem[]>([]);
  const [counts, setCounts] = useState({ all: 0, pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>(
    'pending'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});

  const loadDeposits = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await fetchAdminBankDeposits();
        setDeposits(res.deposits);
        setCounts(res.counts);
        onPendingCountChange?.(res.counts.pending);
      } catch (err) {
        onNotifyToast(err instanceof Error ? err.message : 'Unable to load deposit queue.', true);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotifyToast, onPendingCountChange]
  );

  useEffect(() => {
    void loadDeposits(false);
  }, [loadDeposits]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deposits.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.trxId.toLowerCase().includes(q) ||
        d.userName.toLowerCase().includes(q) ||
        d.userEmail.toLowerCase().includes(q) ||
        d.paymentMethod.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q)
      );
    });
  }, [deposits, statusFilter, searchQuery]);

  const handleReview = async (dep: BankDepositRequestItem, action: 'approve' | 'reject') => {
    setBusyId(dep.id);
    try {
      const adminNote = (noteById[dep.id] || '').trim();
      await reviewBankDepositAdmin({
        depositId: dep.id,
        action,
        adminNote: adminNote || undefined,
      });
      onNotifyToast(
        action === 'approve'
          ? `Approved deposit ${dep.trxId} (+${dep.amount} ${dep.currency}).`
          : `Rejected deposit ${dep.trxId}.`
      );
      await loadDeposits(true);
      if (action === 'approve') onApproved?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Deposit review failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Deposit ID',
      'User',
      'Email',
      'Method',
      'Amount',
      'Currency',
      'TrxID',
      'Sender',
      'Status',
      'Admin Note',
      'Created At',
    ];
    const rows = filtered.map((d) => [
      d.id,
      d.userName,
      d.userEmail,
      d.paymentMethod,
      d.amount,
      d.currency,
      d.trxId,
      d.senderAccount || '',
      d.status,
      d.adminNote || '',
      new Date(d.createdAtMs).toISOString(),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-bank-deposits-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#25D366]" />
              <span>Add Money / Deposit Management</span>
            </h3>
            <p className="text-[11px] text-[#8696A0]">
              Verify TrxIDs before approving. Approved deposits atomically credit the shared NEXUS
              Bank Card ledger.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-8 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] hover:border-[#25D366]/50 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void loadDeposits(true)}
              disabled={refreshing}
              className="h-8 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] hover:border-[#25D366]/50 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Summary pills + search */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'pending', label: `Pending (${counts.pending})` },
                { id: 'approved', label: `Approved (${counts.approved})` },
                { id: 'rejected', label: `Rejected (${counts.rejected})` },
                { id: 'all', label: `All (${counts.all})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                  statusFilter === f.id
                    ? 'bg-[#00A884]/15 border-[#00A884]/50 text-[#25D366]'
                    : 'bg-[#0B141A] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search TrxID, user, email..."
              className="w-full h-8 pl-8 pr-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="p-10 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-center gap-2 text-xs text-[#8696A0]">
          <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
          <span>Loading deposit requests...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 rounded-2xl bg-[#111B21] border border-[#2A3942] text-center text-xs text-[#8696A0]">
          No deposit requests found for this filter.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((dep) => {
            const isBusy = busyId === dep.id;
            return (
              <div
                key={dep.id}
                className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#E9EDEF]">{dep.userName}</span>
                      <span className="text-[11px] text-[#8696A0] truncate">{dep.userEmail}</span>
                    </div>
                    <p className="text-[11px] text-[#8696A0]">
                      Method:{' '}
                      <strong className="text-[#E9EDEF]">
                        {dep.paymentMethod.replace(/_/g, ' ').toUpperCase()}
                      </strong>{' '}
                      &bull; TrxID:{' '}
                      <span className="font-mono font-bold text-[#25D366]">{dep.trxId}</span>
                      {dep.senderAccount ? ` · From: ${dep.senderAccount}` : ''}
                    </p>
                    <p className="text-[10px] text-[#8696A0]">
                      Ref: <span className="font-mono">{dep.id}</span> &bull;{' '}
                      {formatBankDateTime(dep.createdAtMs)}
                    </p>
                  </div>

                  <div className="text-right space-y-1 shrink-0">
                    <p className="text-base font-bold font-mono text-[#25D366] tabular-nums">
                      +{dep.amount.toLocaleString()} {dep.currency}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        dep.status === 'approved'
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : dep.status === 'rejected'
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'bg-amber-500/15 text-amber-400'
                      }`}
                    >
                      {dep.status === 'approved' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : dep.status === 'rejected' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {dep.status}
                    </span>
                  </div>
                </div>

                {dep.status === 'pending' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#202C33]">
                    <input
                      type="text"
                      value={noteById[dep.id] || ''}
                      onChange={(e) =>
                        setNoteById((prev) => ({ ...prev, [dep.id]: e.target.value }))
                      }
                      placeholder="Optional admin note / rejection reason"
                      className="flex-1 min-w-[180px] h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReview(dep, 'approve')}
                      className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-emerald-400 text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>Approve &amp; Credit</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReview(dep, 'reject')}
                      className="h-9 px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                ) : (
                  (dep.adminNote || dep.approvedBy) && (
                    <p className="text-[11px] text-[#8696A0] pt-1 border-t border-[#202C33]">
                      Reviewed by <strong className="text-[#E9EDEF]">{dep.approvedBy || 'Admin'}</strong>
                      {dep.adminNote ? ` · Note: ${dep.adminNote}` : ''}
                    </p>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
