import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Loader2,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { activeFirebaseConfig, isUsingTransferredFirebaseOverride } from '../firebase';
import {
  cancelAppTransfer,
  clearClientFirebaseOverrideAndReload,
  fetchAdminTransferStatus,
  initiateAppTransfer,
  revertToDefaultFirebase,
  type AdminAppTransferState,
} from '../services/appTransferService';

export const AppOwnershipTransferPanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<AdminAppTransferState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [note, setNote] = useState('');
  const [confirmCheck, setConfirmCheck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [cancelling, setCancelling] = useState(false);
  const [reverting, setReverting] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchAdminTransferStatus();
      if (!res.ok || !res.state) {
        setErrorMsg(res.error || 'Could not load ownership transfer status.');
      } else {
        setState(res.state);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleInitiate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setGeneratedLink(null);

    if (!recipientEmail.trim()) {
      setErrorMsg('Please enter the recipient email address.');
      return;
    }
    if (!confirmCheck) {
      setErrorMsg('Please check the confirmation box before starting the transfer.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await initiateAppTransfer({
        recipientEmail: recipientEmail.trim(),
        recipientName: recipientName.trim() || undefined,
        note: note.trim() || undefined,
      });
      if (!res.ok || !res.state) {
        setErrorMsg(res.error || 'Failed to initiate app transfer.');
        return;
      }
      setState(res.state);
      setGeneratedLink(res.transferUrl || null);
      setSuccessMsg(
        'Transfer created! Share the link below with the new owner — they can also sign in with that email to open the Firebase setup wizard automatically.'
      );
      setRecipientEmail('');
      setRecipientName('');
      setNote('');
      setConfirmCheck(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    if (!generatedLink) return;
    try {
      await navigator.clipboard.writeText(generatedLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setErrorMsg('Could not copy automatically. Select and copy the link manually.');
    }
  };

  const handleCancelPending = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setCancelling(true);
    try {
      const res = await cancelAppTransfer();
      if (!res.ok || !res.state) {
        setErrorMsg(res.error || 'Failed to cancel pending transfer.');
        return;
      }
      setState(res.state);
      setGeneratedLink(null);
      setSuccessMsg('Pending ownership transfer cancelled.');
    } finally {
      setCancelling(false);
    }
  };

  const handleRevertDefault = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setReverting(true);
    try {
      const res = await revertToDefaultFirebase();
      if (!res.ok || !res.state) {
        setErrorMsg(res.error || 'Failed to revert to default Firebase.');
        return;
      }
      setState(res.state);
      setSuccessMsg('Reverted to the default bundled Firebase project. Reloading...');
      window.setTimeout(() => {
        clearClientFirebaseOverrideAndReload();
      }, 900);
    } finally {
      setReverting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-[#0F1F1B] via-[#101B21] to-[#1A1610] p-5 text-white">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30">
              <ArrowRightLeft className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold tracking-tight">
                App Ownership Transfer & Fresh Firebase
              </h3>
              <p className="mt-0.5 text-xs text-slate-300">
                Hand off this app to another user. Once transferred, the new owner sees a Firebase setup screen to connect their own project and start with fresh data.
              </p>
            </div>
          </div>
          {state && (
            <span
              className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide ${
                state.status === 'pending_transfer'
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30'
                  : state.status === 'transferred'
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30'
                    : 'bg-slate-700/60 text-slate-200 ring-1 ring-white/10'
              }`}
            >
              {state.status === 'pending_transfer'
                ? 'Transfer Pending'
                : state.status === 'transferred'
                  ? 'Transferred Owner Active'
                  : 'Default Owner'}
            </span>
          )}
        </div>

        {/* Active Firebase Summary */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-black/25 p-3">
            <div className="text-[11px] text-slate-400">Active Firebase Project</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-xs font-semibold text-emerald-300">
              <Database className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{activeFirebaseConfig.projectId}</span>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              {isUsingTransferredFirebaseOverride ? 'Custom owner override active' : 'Bundled project config'}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/25 p-3">
            <div className="text-[11px] text-slate-400">Active Owner Email</div>
            <div className="mt-1 truncate text-xs font-semibold text-white">
              {state?.activeOwnerEmail || state?.originalOwnerEmail || 'Current Super Admin'}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/25 p-3">
            <div className="text-[11px] text-slate-400">Last Backup / Reset</div>
            <div className="mt-1 truncate text-xs font-semibold text-white">
              {state?.lastBackupFolder
                ? `${state.lastResetFilesCount} store(s) reset`
                : 'No reset performed yet'}
            </div>
            {state?.lastBackupFolder && (
              <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                {state.lastBackupFolder}
              </div>
            )}
          </div>
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-slate-900/50 py-10 text-xs text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
          Loading transfer status...
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Generated Claim Link (Shown right after initiation) */}
      {generatedLink && (
        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs">
          <div className="font-semibold text-amber-200">
            One-Time Transfer Link (Share with New Owner)
          </div>
          <p className="mt-1 text-amber-100/80">
            This link is shown only once for security. Anyone with this link can complete the Firebase setup until it expires in 7 days.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              type="text"
              readOnly
              value={generatedLink}
              className="min-w-0 flex-1 rounded-xl border border-amber-400/30 bg-black/40 px-3 py-2 font-mono text-[11px] text-amber-100 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedLink ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        </div>
      )}

      {/* Pending Transfer Banner */}
      {!loading && state?.status === 'pending_transfer' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-slate-900/70 p-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-amber-300">
              <Clock className="h-4 w-4" />
              Waiting for {state.pendingOwnerEmail} to connect their Firebase
            </div>
            {state.transferExpiresAtMs && (
              <p className="text-slate-400">
                Expires on {new Date(state.transferExpiresAtMs).toLocaleString()}
              </p>
            )}
            {state.transferNote && <p className="text-slate-300">Note: “{state.transferNote}”</p>}
          </div>
          <button
            type="button"
            disabled={cancelling}
            onClick={handleCancelPending}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
          >
            {cancelling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Cancel Pending Transfer
          </button>
        </div>
      )}

      {/* Initiate Transfer Form */}
      {!loading && (
        <form
          onSubmit={handleInitiate}
          className="space-y-4 rounded-2xl border border-white/10 bg-[#111B21] p-5"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Send className="h-4 w-4 text-emerald-400" />
            Transfer App to Another User
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Recipient Email *</span>
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="newowner@gmail.com"
                className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Recipient Name (optional)</span>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="e.g. Rahim Store"
                className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
          </div>
          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">Message / Instructions (optional)</span>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Welcome! Paste your Firebase Web App config to start with fresh data."
              className="w-full rounded-xl border border-white/15 bg-black/35 p-3 text-xs text-white focus:border-emerald-400 focus:outline-none"
            />
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-400/20 bg-amber-500/5 p-3 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={confirmCheck}
              onChange={(e) => setConfirmCheck(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-amber-500"
            />
            <span>
              I understand that once the recipient connects their own Firebase, existing server store data will be backed up and reset so their copy starts fresh.
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {state?.status === 'transferred' ? (
              <button
                type="button"
                disabled={reverting}
                onClick={handleRevertDefault}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
              >
                {reverting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                Revert to Default Firebase
              </button>
            ) : (
              <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                Only Super Admins should initiate ownership transfer.
              </span>
            )}
            <button
              type="submit"
              disabled={submitting || !confirmCheck}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Initiate Ownership Transfer
            </button>
          </div>
        </form>
      )}

      {/* History Log */}
      {!loading && state && state.history.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#111B21] p-4">
          <div className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
            Transfer History
          </div>
          <div className="space-y-2">
            {state.history.slice(0, 12).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/25 px-3 py-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-white">
                    {item.action === 'initiated' && `Initiated transfer to ${item.targetEmail}`}
                    {item.action === 'cancelled' && `Cancelled transfer to ${item.targetEmail}`}
                    {item.action === 'activated' &&
                      `Activated new Firebase (${item.projectId}) for ${item.targetEmail}`}
                    {item.action === 'reverted' && 'Reverted to default bundled Firebase'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    By {item.actorEmail}
                    {typeof item.resetFilesCount === 'number' && item.action === 'activated'
                      ? ` · ${item.resetFilesCount} store(s) reset`
                      : ''}
                  </div>
                </div>
                <span className="text-[11px] text-slate-400">
                  {new Date(item.atMs).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
