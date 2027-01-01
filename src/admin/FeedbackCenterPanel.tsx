import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Filter,
  Loader2,
  MessageSquarePlus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import {
  UserFeedbackRecord,
  UserFeedbackStatus,
  UserFeedbackType,
} from '../types';
import {
  deleteFeedbackRecord,
  replyAndUpdateFeedbackStatus,
} from '../services/feedbackService';
import { sendSmartAdminNotification } from '../services/smartNotificationService';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface FeedbackCenterPanelProps {
  feedbackList: UserFeedbackRecord[];
  adminUid: string;
  adminEmail?: string;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void> | void;
}

const STATUS_BADGE: Record<UserFeedbackStatus, string> = {
  pending: 'bg-amber-500/15 text-amber-300',
  in_review: 'bg-sky-500/15 text-sky-300',
  planned: 'bg-purple-500/15 text-purple-300',
  resolved: 'bg-[#25D366]/15 text-[#25D366]',
  dismissed: 'bg-slate-500/15 text-slate-300',
};

const TYPE_BADGE: Record<UserFeedbackType, string> = {
  bug: 'bg-rose-500/15 text-rose-300',
  suggestion: 'bg-emerald-500/15 text-emerald-300',
  feedback: 'bg-indigo-500/15 text-indigo-300',
};

export const FeedbackCenterPanel: React.FC<FeedbackCenterPanelProps> = ({
  feedbackList,
  adminUid,
  adminEmail,
  onAuditLog,
}) => {
  const [typeFilter, setTypeFilter] = useState<'all' | UserFeedbackType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | UserFeedbackStatus>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [replyDraft, setReplyDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<UserFeedbackStatus>('in_review');
  const [notifyUser, setNotifyUser] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<UserFeedbackRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return feedbackList.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.subject.toLowerCase().includes(q) ||
        item.message.toLowerCase().includes(q) ||
        item.userName.toLowerCase().includes(q) ||
        item.userHandle.toLowerCase().includes(q)
      );
    });
  }, [feedbackList, typeFilter, statusFilter, search]);

  const activeItem = useMemo(
    () => feedbackList.find((x) => x.id === selectedId) || null,
    [feedbackList, selectedId]
  );

  const openTicket = (item: UserFeedbackRecord) => {
    setSelectedId(item.id);
    setStatusDraft(item.status === 'pending' ? 'in_review' : item.status);
    setReplyDraft(item.adminReply || '');
    setErrMsg('');
    setToast('');
  };

  const handleSaveReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || saving) return;
    setSaving(true);
    setErrMsg('');
    setToast('');
    try {
      await replyAndUpdateFeedbackStatus({
        feedbackId: activeItem.id,
        status: statusDraft,
        adminReply: replyDraft,
        repliedByEmail: adminEmail,
      });

      if (notifyUser && replyDraft.trim()) {
        await sendSmartAdminNotification({
          title: `Support Reply: ${activeItem.subject.slice(0, 60)}`,
          message: replyDraft.trim().slice(0, 500),
          priority: activeItem.type === 'bug' ? 'high' : 'normal',
          targetMode: 'selected',
          targetUids: [activeItem.uid],
          adminUid,
          adminEmail,
          dispatchPush: true,
        }).catch(() => {});
      }

      if (onAuditLog) {
        await onAuditLog(
          'reply_user_feedback',
          activeItem.id,
          `status=${statusDraft}, notified=${Boolean(notifyUser && replyDraft.trim())}`
        );
      }

      setToast('Status & reply saved.');
      window.setTimeout(() => setToast(''), 2600);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update feedback ticket.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: UserFeedbackRecord) => {
    setConfirmDeleteItem(item);
  };

  const executeConfirmDelete = async () => {
    if (!confirmDeleteItem || deletingBusy) return;
    setDeletingBusy(true);
    setErrMsg('');
    try {
      await deleteFeedbackRecord(confirmDeleteItem.id);
      if (selectedId === confirmDeleteItem.id) setSelectedId(null);
      if (onAuditLog) {
        await onAuditLog(
          'delete_user_feedback',
          confirmDeleteItem.id,
          `Removed ${confirmDeleteItem.type} from ${confirmDeleteItem.userName}`
        );
      }
      setToast('Feedback ticket deleted.');
      window.setTimeout(() => setToast(''), 2400);
      setConfirmDeleteItem(null);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to delete feedback ticket.');
      setConfirmDeleteItem(null);
    } finally {
      setDeletingBusy(false);
    }
  };

  const counts = useMemo(() => {
    const c = { total: feedbackList.length, pending: 0, bugs: 0, suggestions: 0, resolved: 0 };
    for (const f of feedbackList) {
      if (f.status === 'pending' || f.status === 'in_review') c.pending++;
      if (f.status === 'resolved') c.resolved++;
      if (f.type === 'bug') c.bugs++;
      if (f.type === 'suggestion') c.suggestions++;
    }
    return c;
  }, [feedbackList]);

  return (
    <div className="space-y-6 max-w-6xl">
      {/* KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
          <p className="text-xs text-[#8696A0]">Total Tickets</p>
          <p className="text-2xl font-display font-bold text-[#E9EDEF] mt-1 tabular-nums">
            {counts.total}
          </p>
        </div>
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
          <p className="text-xs text-[#8696A0]">Open / Pending</p>
          <p className="text-2xl font-display font-bold text-amber-300 mt-1 tabular-nums">
            {counts.pending}
          </p>
        </div>
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
          <p className="text-xs text-[#8696A0]">Bug Reports</p>
          <p className="text-2xl font-display font-bold text-rose-400 mt-1 tabular-nums">
            {counts.bugs}
          </p>
        </div>
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
          <p className="text-xs text-[#8696A0]">Resolved</p>
          <p className="text-2xl font-display font-bold text-[#25D366] mt-1 tabular-nums">
            {counts.resolved}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search subject, message, user..."
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Filter className="w-3.5 h-3.5 text-[#8696A0] hidden sm:block" />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | UserFeedbackType)}
            className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
          >
            <option value="all">All Types</option>
            <option value="bug">Bug Reports</option>
            <option value="suggestion">Feature Suggestions</option>
            <option value="feedback">General Feedback</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | UserFeedbackStatus)}
            className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="in_review">In Review</option>
            <option value="planned">Planned</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
          </select>
        </div>
      </div>

      {/* Split List + Reply Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-2.5 max-h-[600px] overflow-y-auto custom-scrollbar pr-1">
          {filtered.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-10 text-center space-y-2">
              <MessageSquarePlus className="w-8 h-8 text-[#8696A0] mx-auto" />
              <p className="text-sm font-semibold text-[#E9EDEF]">No feedback tickets match</p>
              <p className="text-xs text-[#8696A0]">
                User bug reports, feature suggestions, and help messages appear here live.
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const isSelected = activeItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openTicket(item)}
                  className={`w-full text-left rounded-2xl border p-4 transition-colors ${
                    isSelected
                      ? 'bg-[#18252C] border-[#25D366]/60'
                      : 'bg-[#111B21] border-[#222E35] hover:bg-[#162229]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${TYPE_BADGE[item.type]}`}
                        >
                          {item.type}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${STATUS_BADGE[item.status]}`}
                        >
                          {item.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#E9EDEF] mt-1.5 truncate">
                        {item.subject}
                      </p>
                    </div>
                    <span className="text-[11px] text-[#8696A0] shrink-0 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(item.createdAtMs || Date.now()).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs text-[#8696A0] mt-1 line-clamp-2 leading-relaxed">
                    {item.message}
                  </p>
                  <div className="flex items-center justify-between gap-2 mt-2.5 text-[11px] text-[#8696A0]">
                    <span>
                      From <strong className="text-[#E9EDEF]">{item.userName}</strong>{' '}
                      {item.userHandle ? `(${item.userHandle})` : ''}
                    </span>
                    {item.adminReply && (
                      <span className="text-[#25D366] font-medium">Replied</span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-5">
          {!activeItem ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
              Select a ticket on the left to read details, update status, or send an official reply.
            </div>
          ) : (
            <form
              onSubmit={handleSaveReply}
              className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${TYPE_BADGE[activeItem.type]}`}
                  >
                    {activeItem.type}
                  </span>
                  <h3 className="text-base font-display font-bold text-[#E9EDEF] mt-1.5">
                    {activeItem.subject}
                  </h3>
                  <p className="text-xs text-[#8696A0] mt-0.5">
                    {activeItem.userName} {activeItem.userHandle}{' '}
                    {activeItem.userEmail ? `• ${activeItem.userEmail}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(activeItem)}
                  aria-label="Delete ticket"
                  className="p-2 rounded-xl text-[#8696A0] hover:text-rose-400 hover:bg-[#202C33]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 text-xs text-[#E9EDEF] whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                {activeItem.message}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">Ticket Status</label>
                <select
                  value={statusDraft}
                  onChange={(e) => setStatusDraft(e.target.value as UserFeedbackStatus)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
                >
                  <option value="pending">Pending</option>
                  <option value="in_review">In Review</option>
                  <option value="planned">Planned for Update</option>
                  <option value="resolved">Resolved</option>
                  <option value="dismissed">Dismissed</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Official Admin Reply (visible to user in Settings &rarr; Help & Feedback)
                </label>
                <textarea
                  rows={4}
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  placeholder="Write your response to the user..."
                  className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] resize-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#E9EDEF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyUser}
                  onChange={(e) => setNotifyUser(e.target.checked)}
                  className="accent-[#25D366]"
                />
                <span>Also send a targeted Smart Notification + Push alert to this user</span>
              </label>

              {errMsg && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
                  {errMsg}
                </p>
              )}
              {toast && (
                <p className="text-xs text-[#25D366] flex items-center gap-1.5">
                  <Check className="w-4 h-4" />
                  {toast}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full h-11 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{saving ? 'Saving...' : 'Save Status & Reply'}</span>
              </button>
            </form>
          )}
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(confirmDeleteItem)}
        title="Delete feedback ticket?"
        description={`Permanently delete this ${confirmDeleteItem?.type || 'feedback'} entry from ${confirmDeleteItem?.userName || 'user'}?`}
        confirmLabel="Delete Ticket"
        tone="danger"
        busy={deletingBusy}
        onConfirm={executeConfirmDelete}
        onCancel={() => setConfirmDeleteItem(null)}
      />
    </div>
  );
};
