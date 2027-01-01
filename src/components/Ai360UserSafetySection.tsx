import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchUserSafetyOverview,
  LinkScanResult,
  scanLinkSafety,
  submitUserAppeal,
  submitUserSafetyReport,
  UserSafetyOverview,
} from '../services/ai360Service';

export const Ai360UserSafetySection: React.FC = () => {
  const [overview, setOverview] = useState<UserSafetyOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [scanInput, setScanInput] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [scanResults, setScanResults] = useState<LinkScanResult[]>([]);

  const [appealTarget, setAppealTarget] = useState<{
    id: string;
    type: 'warning' | 'restriction' | 'link_block' | 'incident';
  } | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [appealBusy, setAppealBusy] = useState(false);

  const [reportCat, setReportCat] = useState<
    'harassment' | 'scam' | 'spam' | 'phishing_link' | 'fake_account' | 'other'
  >('scam');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchUserSafetyOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI 360 Safety Center.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    setScanBusy(true);
    setError('');
    try {
      const results = await scanLinkSafety(scanInput.trim());
      setScanResults(results);
      if (results.length === 0) setNotice('No URL detected in that text.');
      else setNotice(`Scanned ${results.length} link(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Link scan failed.');
    } finally {
      setScanBusy(false);
    }
  };

  const handleAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealTarget || !appealReason.trim()) return;
    setAppealBusy(true);
    setError('');
    try {
      await submitUserAppeal({
        referenceId: appealTarget.id,
        referenceType: appealTarget.type,
        reason: appealReason.trim(),
      });
      setNotice('Appeal submitted for Admin review.');
      setAppealTarget(null);
      setAppealReason('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit appeal.');
    } finally {
      setAppealBusy(false);
    }
  };

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportDetails.trim()) return;
    setReportBusy(true);
    setError('');
    try {
      await submitUserSafetyReport({ category: reportCat, details: reportDetails.trim() });
      setNotice('Report submitted confidentially for Admin review.');
      setReportDetails('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setReportBusy(false);
    }
  };

  const ps = overview?.protectionStatus;

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
            <ShieldCheck className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#E9EDEF]">NEXUS AI 360 Safety Center</h3>
            <p className="text-[11px] text-[#8696A0]">
              Link Guard, anti-harassment, anti-scam protection, warnings, reports, and appeals
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#202C33] text-[11px] font-medium text-[#E9EDEF] hover:bg-[#2A3942] disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Active protection badges */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
        {[
          { label: 'Link Guard', active: ps?.linkGuardActive },
          { label: 'Anti-Harassment', active: ps?.antiHarassmentActive },
          { label: 'Anti-Scam', active: ps?.antiScamActive },
          { label: 'Anti-Spam', active: ps?.antiSpamActive },
          { label: 'Account Guard', active: ps?.accountProtectionActive },
        ].map((item) => (
          <div
            key={item.label}
            className={`rounded-xl border px-3 py-2 ${
              item.active
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                : 'border-[#2A3942] bg-[#0B141A] text-[#8696A0]'
            }`}
          >
            <div className="font-semibold">{item.label}</div>
            <div className="text-[10px] opacity-80">{item.active ? 'Active' : 'Paused'}</div>
          </div>
        ))}
      </div>

      {/* Active restriction notice */}
      {overview?.activeRestriction && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-100 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="h-4 w-4" />
            {overview.activeRestriction.permanent
              ? 'Account Permanently Suspended'
              : 'Temporary Suspension Active'}
          </div>
          <p>{overview.activeRestriction.reason}</p>
          {overview.activeRestriction.offendingMessage && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-100 break-words">
              Blocked SMS: &ldquo;{overview.activeRestriction.offendingMessage}&rdquo;
            </div>
          )}
          {overview.activeRestriction.allowAppeal !== false && (
            <button
              type="button"
              onClick={() => setAppealTarget({ id: overview.activeRestriction!.uid, type: 'restriction' })}
              className="rounded-lg bg-amber-500/20 border border-amber-500/40 px-3 py-1 text-[11px] font-semibold hover:bg-amber-500/30"
            >
              Submit Appeal
            </button>
          )}
        </div>
      )}

      {/* Standalone Link Safety Checker */}
      <form onSubmit={(e) => void handleScan(e)} className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E9EDEF]">
          <Link2 className="h-3.5 w-3.5 text-cyan-300" />
          Check a Link Before Opening
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Paste a suspicious link (e.g. https://...)"
            className="flex-1 h-9 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] placeholder:text-[#8696A0]"
          />
          <button
            type="submit"
            disabled={scanBusy || !scanInput.trim()}
            className="h-9 px-3.5 rounded-lg bg-[#00A884] text-[#0B141A] text-xs font-bold disabled:opacity-50"
          >
            {scanBusy ? 'Scanning...' : 'Scan'}
          </button>
        </div>
        {scanResults.map((res) => (
          <div
            key={`${res.url}-${res.scannedAtMs}`}
            className={`rounded-lg border px-3 py-2 text-[11px] ${
              res.verdict === 'MALICIOUS'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                : res.verdict === 'SUSPICIOUS'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : res.verdict === 'SAFE'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-[#2A3942] bg-[#111B21] text-slate-300'
            }`}
          >
            <div className="font-semibold">
              {res.verdict} · {res.hostname || res.url} (Risk: {res.riskScore}/100)
            </div>
            <div className="opacity-85 mt-0.5">{res.reasons.join(' ')}</div>
          </div>
        ))}
      </form>

      {/* Moderation Warnings & Appeal */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-[#E9EDEF]">Moderation Warnings & Appeals</div>
        {(overview?.warnings || []).length === 0 ? (
          <p className="text-[11px] text-[#8696A0]">No active moderation warnings on your account.</p>
        ) : (
          (overview?.warnings || []).map((w) => (
            <div
              key={w.id}
              className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]"
            >
              <div>
                <div className="font-semibold text-amber-200">{w.category.toUpperCase()}</div>
                <div className="text-[#E9EDEF] mt-0.5">{w.ruleExplained}</div>
              </div>
              <button
                type="button"
                onClick={() => setAppealTarget({ id: w.id, type: 'warning' })}
                className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-[#E9EDEF] hover:bg-white/10"
              >
                Appeal
              </button>
            </div>
          ))
        )}

        {appealTarget && (
          <form onSubmit={(e) => void handleAppeal(e)} className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 space-y-2">
            <div className="text-xs font-semibold text-cyan-200">
              Submit Appeal ({appealTarget.type}: {appealTarget.id})
            </div>
            <textarea
              value={appealReason}
              onChange={(e) => setAppealReason(e.target.value)}
              rows={2}
              placeholder="Explain why this decision should be reviewed..."
              className="w-full rounded-lg bg-[#202C33] border border-[#2A3942] px-3 py-2 text-xs text-[#E9EDEF]"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={appealBusy || !appealReason.trim()}
                className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-[#0B141A] disabled:opacity-50"
              >
                {appealBusy ? 'Sending...' : 'Send Appeal'}
              </button>
              <button
                type="button"
                onClick={() => setAppealTarget(null)}
                className="rounded-lg border border-[#2A3942] px-3 py-1.5 text-xs text-[#8696A0]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Quick Report Form */}
      <form onSubmit={(e) => void handleReport(e)} className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
        <div className="text-xs font-semibold text-[#E9EDEF]">Report Harassment, Scam, or Unsafe Link</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            value={reportCat}
            onChange={(e) => setReportCat(e.target.value as typeof reportCat)}
            className="h-9 rounded-lg bg-[#202C33] border border-[#2A3942] px-2.5 text-xs text-[#E9EDEF]"
          >
            <option value="scam">Scam / Fraud</option>
            <option value="harassment">Harassment / Bullying</option>
            <option value="phishing_link">Phishing Link</option>
            <option value="spam">Spam / Bot</option>
            <option value="fake_account">Fake Account</option>
            <option value="other">Other</option>
          </select>
          <input
            type="text"
            value={reportDetails}
            onChange={(e) => setReportDetails(e.target.value)}
            placeholder="Brief description of what happened..."
            className="sm:col-span-2 h-9 rounded-lg bg-[#202C33] border border-[#2A3942] px-3 text-xs text-[#E9EDEF]"
          />
        </div>
        <button
          type="submit"
          disabled={reportBusy || !reportDetails.trim()}
          className="rounded-lg bg-[#202C33] border border-[#2A3942] px-3 py-1.5 text-xs font-semibold text-[#E9EDEF] hover:bg-[#2A3942] disabled:opacity-50"
        >
          {reportBusy ? 'Submitting...' : 'Submit Confidential Report'}
        </button>
      </form>
    </div>
  );
};
