import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert } from 'lucide-react';
import {
  submitProtectionAppeal,
  type MyProtectionStatusResponse,
} from '../../services/marketplaceService';

interface BuyerRestrictionNoticeProps {
  status: MyProtectionStatusResponse;
  compact?: boolean;
  onAppealSubmitted?: () => void;
  onBrowseMarketplace?: () => void;
  onToast: (msg: string) => void;
}

export const BuyerRestrictionNotice: React.FC<BuyerRestrictionNoticeProps> = ({
  status,
  compact = false,
  onAppealSubmitted,
  onBrowseMarketplace,
  onToast,
}) => {
  const [appealOpen, setAppealOpen] = useState(false);
  const [appealReason, setAppealReason] = useState('Accidental cancellations / resolved issue');
  const [appealDetails, setAppealDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isRestricted = Boolean(status.restricted);
  const nearLimit =
    !isRestricted &&
    status.autoRestrictEnabled &&
    status.threshold > 1 &&
    status.eligibleCancellationCount >= Math.max(2, status.threshold - 1);

  if (!isRestricted && !nearLimit) return null;

  const hasPendingAppeal = (status.appeals || []).some((a) => a.status === 'pending');
  const latestAppeal = status.appeals?.[0];

  return (
    <div
      className={`rounded-2xl border p-4 text-xs ${
        isRestricted
          ? 'border-rose-300 bg-rose-50/85 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-100'
          : 'border-amber-300 bg-amber-50/85 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {isRestricted ? (
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
          <div className="space-y-1">
            <p className="text-sm font-extrabold">
              {status.status === 'blocked'
                ? 'Ordering Paused — Account Blocked from Placing Orders'
                : isRestricted
                  ? 'Ordering Temporarily Restricted Due to Repeated Cancellations'
                  : 'Cancellation Limit Reminder'}
            </p>
            <p className="leading-relaxed opacity-90">
              {isRestricted
                ? status.reason ||
                  'Your ordering privilege has been temporarily restricted under Marketplace Order Protection.'
                : `You have ${status.eligibleCancellationCount} counted cancellations out of ${status.threshold} before automatic order restriction activates.`}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold tabular-nums opacity-85">
              <span>
                Counted cancellations: {status.eligibleCancellationCount} / {status.threshold}
              </span>
              {status.exemptCancellationCount > 0 && (
                <span>
                  Exempt (seller/courier faults not counted): {status.exemptCancellationCount}
                </span>
              )}
              {status.restrictedUntilMs && isRestricted && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" /> Until{' '}
                  {new Date(status.restrictedUntilMs).toLocaleDateString()}
                </span>
              )}
            </div>
            {isRestricted && (
              <p className="text-[11px] opacity-85">
                You can continue browsing products, searching the catalog, and viewing seller stores anytime. Placing new orders is disabled during restriction.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onBrowseMarketplace && isRestricted && (
            <button
              type="button"
              onClick={onBrowseMarketplace}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-[11px] font-bold text-slate-800 hover:bg-slate-50 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-white"
            >
              Continue Browsing
            </button>
          )}
          {isRestricted && status.canAppeal && !hasPendingAppeal && (
            <button
              type="button"
              onClick={() => setAppealOpen((prev) => !prev)}
              className="rounded-xl bg-[#0B3E2E] px-3.5 py-2 text-[11px] font-bold text-white hover:bg-[#06281E]"
            >
              {appealOpen ? 'Close Appeal' : 'Request Review / Appeal'}
            </button>
          )}
        </div>
      </div>

      {!compact && latestAppeal && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-black/10 bg-white/75 px-3 py-2 text-[11px] dark:border-white/10 dark:bg-[#0B141A]/80">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span>
            Latest Appeal ({latestAppeal.status.toUpperCase()}): {latestAppeal.reason}
            {latestAppeal.adminNote ? ` — Admin note: ${latestAppeal.adminNote}` : ''}
          </span>
        </div>
      )}

      {appealOpen && isRestricted && !hasPendingAppeal && (
        <div className="mt-3 space-y-2 rounded-xl border border-rose-200 bg-white p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
          <p className="font-bold text-slate-900 dark:text-white">Submit Restriction Appeal to Admin</p>
          <input
            value={appealReason}
            onChange={(e) => setAppealReason(e.target.value)}
            placeholder="Reason for appeal"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-white"
          />
          <textarea
            rows={2}
            value={appealDetails}
            onChange={(e) => setAppealDetails(e.target.value)}
            placeholder="Explain why your cancellations happened or request reinstatement..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-white"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAppealOpen(false)}
              className="rounded-lg px-3 py-1.5 text-[11px] font-semibold text-slate-500"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || !appealReason.trim()}
              onClick={async () => {
                setSubmitting(true);
                try {
                  await submitProtectionAppeal(appealReason.trim(), appealDetails.trim());
                  onToast('Appeal submitted to Marketplace Admin.');
                  setAppealOpen(false);
                  setAppealDetails('');
                  onAppealSubmitted?.();
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Unable to submit appeal.');
                } finally {
                  setSubmitting(false);
                }
              }}
              className="rounded-lg bg-[#25D366] px-4 py-1.5 text-[11px] font-bold text-[#0B141A] disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Appeal'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
