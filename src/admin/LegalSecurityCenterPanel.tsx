import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  Download,
  FileText,
  Fingerprint,
  Globe,
  Info,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  createLegalRequest,
  exportEvidenceArchivePdf,
  exportInvestigationProfilePdf,
  fetchLegalSecurityOverview,
  fetchUserInvestigationProfile,
  LegalInvestigationResponse,
  LegalIpLogRecord,
  LegalRequestBasis,
  LegalRequestRecord,
  LegalRequestStatus,
  LegalSecurityOverviewResponse,
  searchLegalIpHistory,
  updateLegalRequest,
} from '../services/legalSecurityService';

interface LegalSecurityCenterPanelProps {
  currentAdminEmail?: string;
  onNotifyToast: (msg: string, isError?: boolean) => void;
}

type LegalSubsectionId =
  | 'security_dashboard'
  | 'user_identity'
  | 'ip_history'
  | 'login_activity'
  | 'deleted_accounts'
  | 'evidence_archive'
  | 'legal_requests'
  | 'investigation_reports'
  | 'admin_audit';

const SUBSECTIONS: Array<{
  id: LegalSubsectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'security_dashboard', label: 'Security Dashboard', icon: ShieldCheck },
  { id: 'user_identity', label: 'User Identity Records', icon: UserCheck },
  { id: 'ip_history', label: 'IP Address History', icon: Globe },
  { id: 'login_activity', label: 'Login Activity', icon: Activity },
  { id: 'deleted_accounts', label: 'Deleted Account Records', icon: UserX },
  { id: 'evidence_archive', label: 'Evidence Archive', icon: Archive },
  { id: 'legal_requests', label: 'Legal Request Management', icon: Scale },
  { id: 'investigation_reports', label: 'Investigation Reports', icon: FileText },
  { id: 'admin_audit', label: 'Admin Access Audit', icon: Fingerprint },
];

export const LegalSecurityCenterPanel: React.FC<LegalSecurityCenterPanelProps> = ({
  currentAdminEmail,
  onNotifyToast,
}) => {
  const [activeSub, setActiveSub] = useState<LegalSubsectionId>('security_dashboard');
  const [overview, setOverview] = useState<LegalSecurityOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // IP History Search state
  const [ipSearchUid, setIpSearchUid] = useState('');
  const [ipSearchIp, setIpSearchIp] = useState('');
  const [ipSearchStart, setIpSearchStart] = useState('');
  const [ipSearchEnd, setIpSearchEnd] = useState('');
  const [ipSearchBusy, setIpSearchBusy] = useState(false);
  const [ipSearchResults, setIpSearchResults] = useState<LegalIpLogRecord[] | null>(null);

  // User Identity filter
  const [identityFilter, setIdentityFilter] = useState('');

  // Investigation Report state
  const [investigateUidInput, setInvestigateUidInput] = useState('');
  const [investigationData, setInvestigationData] = useState<LegalInvestigationResponse | null>(null);
  const [investigateBusy, setInvestigateBusy] = useState(false);

  // Legal Request Form state
  const [reqCaseRef, setReqCaseRef] = useState('');
  const [reqAgency, setReqAgency] = useState('');
  const [reqOfficer, setReqOfficer] = useState('');
  const [reqBasis, setReqBasis] = useState<LegalRequestBasis>('court_order');
  const [reqAuthRef, setReqAuthRef] = useState('');
  const [reqTargetUid, setReqTargetUid] = useState('');
  const [reqTargetIp, setReqTargetIp] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqBusy, setReqBusy] = useState(false);

  // Request Disclosure Update state
  const [editingRequest, setEditingRequest] = useState<LegalRequestRecord | null>(null);
  const [nextReqStatus, setNextReqStatus] = useState<LegalRequestStatus>('under_review');
  const [disclosureSummary, setDisclosureSummary] = useState('');
  const [updatingReqBusy, setUpdatingReqBusy] = useState(false);

  // PDF Export busy
  const [exportingPdf, setExportingPdf] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchLegalSecurityOverview();
      setOverview(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load Legal & Security Center.';
      setLoadError(msg);
      onNotifyToast(msg, true);
    } finally {
      setLoading(false);
    }
  }, [onNotifyToast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleIpSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setIpSearchBusy(true);
    try {
      const res = await searchLegalIpHistory({
        uid: ipSearchUid,
        ip: ipSearchIp,
        startDate: ipSearchStart,
        endDate: ipSearchEnd,
      });
      setIpSearchResults(res.logs);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'IP history search failed.', true);
    } finally {
      setIpSearchBusy(false);
    }
  };

  const handleOpenInvestigation = async (uid: string) => {
    const clean = uid.trim();
    if (!clean) return;
    setInvestigateUidInput(clean);
    setActiveSub('investigation_reports');
    setInvestigateBusy(true);
    try {
      const data = await fetchUserInvestigationProfile(clean);
      setInvestigationData(data);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load investigation report.', true);
    } finally {
      setInvestigateBusy(false);
    }
  };

  const handleCreateLegalRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reqBusy) return;
    setReqBusy(true);
    try {
      await createLegalRequest({
        caseReference: reqCaseRef,
        agencyName: reqAgency,
        officerName: reqOfficer,
        legalBasis: reqBasis,
        authorizationRef: reqAuthRef,
        targetUid: reqTargetUid,
        targetIp: reqTargetIp,
        notes: reqNotes,
      });
      setReqCaseRef('');
      setReqAgency('');
      setReqOfficer('');
      setReqAuthRef('');
      setReqTargetUid('');
      setReqTargetIp('');
      setReqNotes('');
      onNotifyToast('Official legal information request logged with audit trail.');
      await loadOverview();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to create legal request.', true);
    } finally {
      setReqBusy(false);
    }
  };

  const handleUpdateLegalRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRequest || updatingReqBusy) return;
    setUpdatingReqBusy(true);
    try {
      await updateLegalRequest(editingRequest.requestId, {
        status: nextReqStatus,
        disclosureSummary: disclosureSummary.trim() || `Updated status to ${nextReqStatus}`,
      });
      setEditingRequest(null);
      setDisclosureSummary('');
      onNotifyToast('Legal request disclosure history updated.');
      await loadOverview();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update legal request.', true);
    } finally {
      setUpdatingReqBusy(false);
    }
  };

  const handleExportEvidencePdf = async () => {
    if (!overview || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportEvidenceArchivePdf({
        reports: overview.reports,
        ipLimitationsNotice: overview.ipLimitationsNotice,
        exportedByEmail: currentAdminEmail,
      });
      onNotifyToast('Evidence Archive PDF exported and recorded in Admin Access Audit.');
      await loadOverview();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'PDF export failed.', true);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportInvestigationPdf = async () => {
    if (!investigationData || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportInvestigationProfilePdf({
        investigation: investigationData,
        exportedByEmail: currentAdminEmail,
      });
      onNotifyToast('Investigation Report PDF exported and audited.');
      await loadOverview();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Investigation PDF export failed.', true);
    } finally {
      setExportingPdf(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const users = overview?.users || [];
    const q = identityFilter.trim().toLowerCase();
    if (!q) return users.slice(0, 120);
    return users
      .filter(
        (u) =>
          u.uid.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q)
      )
      .slice(0, 120);
  }, [overview?.users, identityFilter]);

  return (
    <div className="space-y-5 text-[#E9EDEF]">
      {/* Header Banner — Simple Professional Black & NEXUS Green */}
      <div className="rounded-2xl bg-[#070B0E] border border-[#25D366]/35 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/12 border border-[#25D366]/45 flex items-center justify-center text-[#25D366] shrink-0">
            <Scale className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-display font-bold tracking-tight text-white">
              LEGAL &amp; SECURITY CENTER
            </h2>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Trusted server-side IP logs, tamper-evident audit chains, retention records, evidence exports &amp; lawful disclosure desk
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="h-9 px-3.5 rounded-xl bg-[#111B21] hover:bg-[#1B2830] border border-[#25D366]/35 text-xs font-semibold text-[#25D366] inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Records
        </button>
      </div>

      {/* Non-Accusatory Legal Safeguard Notice */}
      <div className="rounded-xl bg-[#070B0E] border border-[#22303A] px-4 py-3 flex items-start gap-2.5 text-xs text-[#AEBAC1]">
        <Info className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-[#25D366]">Evidentiary Standard:</strong>{' '}
          {overview?.ipLimitationsNotice ||
            'IP addresses are server-recorded metadata and never constitute standalone proof of identity or automatic grounds for accusation or punishment (due to dynamic ISPs, CGNAT, shared Wi-Fi, and VPNs). All administrator queries and PDF exports are strictly audited.'}
        </p>
      </div>

      {/* 9-Subsection Menu */}
      <div className="flex flex-wrap gap-1.5 bg-[#070B0E] border border-[#1E2A32] rounded-2xl p-2">
        {SUBSECTIONS.map((sub) => {
          const Icon = sub.icon;
          const active = activeSub === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setActiveSub(sub.id)}
              className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                active
                  ? 'bg-[#25D366] text-[#050A08] border-[#25D366] font-bold'
                  : 'bg-[#0D1418] text-[#9BA9B2] border-[#1F2C33] hover:text-white hover:border-[#25D366]/40'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{sub.label}</span>
            </button>
          );
        })}
      </div>

      {loadError && !overview ? (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/35 p-5 text-xs text-rose-200 flex items-center gap-2.5">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : loading && !overview ? (
        <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] p-10 flex items-center justify-center gap-2 text-xs text-[#8696A0]">
          <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
          <span>Loading Legal &amp; Security records...</span>
        </div>
      ) : (
        overview && (
          <>
            {/* 1. SECURITY DASHBOARD */}
            {activeSub === 'security_dashboard' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: 'Trusted Server IP Logs', val: overview.stats.totalIpLogs, sub: `${overview.stats.uniqueIps24h} unique IPs (24h)` },
                    { label: 'Registered Accounts', val: overview.stats.totalUsers, sub: `${overview.stats.deletedAccountsPreserved} preserved after deletion` },
                    { label: 'Evidence & Reports', val: overview.stats.totalEvidenceReports, sub: `${overview.retentionDays}-day retention policy` },
                    { label: 'Open Legal Requests', val: overview.stats.openLegalRequests, sub: `${overview.stats.totalAuditEntries} admin audit entries` },
                  ].map((card) => (
                    <div key={card.label} className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] p-4">
                      <p className="text-[11px] uppercase tracking-wider text-[#8696A0] font-semibold">
                        {card.label}
                      </p>
                      <p className="text-2xl font-bold text-[#25D366] mt-1 tabular-nums">{card.val}</p>
                      <p className="text-[11px] text-[#8696A0] mt-1">{card.sub}</p>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] p-4 space-y-2.5 text-xs">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                    Privacy &amp; Compliance Architecture
                  </h3>
                  <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[#AEBAC1]">
                    <li className="rounded-xl bg-[#0D1418] border border-[#1F2C33] p-3">
                      <strong className="text-white block">Trusted Server-Side IP Extraction</strong>
                      Collected strictly from edge/reverse-proxy headers (`cf-connecting-ip`, `x-nf-client-connection-ip`, `x-forwarded-for`). Client-submitted IP headers/bodies are ignored.
                    </li>
                    <li className="rounded-xl bg-[#0D1418] border border-[#1F2C33] p-3">
                      <strong className="text-white block">Hash-Chained Audit Trail</strong>
                      Every IP login entry and admin access audit record links cryptographically via SHA-256 chain hashes for tamper resistance.
                    </li>
                    <li className="rounded-xl bg-[#0D1418] border border-[#1F2C33] p-3">
                      <strong className="text-white block">Zero End-User IP Exposure</strong>
                      User IP addresses are strictly restricted to authorized administrators and never exposed in client-to-client profiles or chats.
                    </li>
                    <li className="rounded-xl bg-[#0D1418] border border-[#1F2C33] p-3">
                      <strong className="text-white block">Deleted Account Retention</strong>
                      Preserves UID, verified email, timestamped IP snapshots, and evidence summaries for {overview.retentionDays} days under retention controls.
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* 2. USER IDENTITY RECORDS */}
            {activeSub === 'user_identity' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={identityFilter}
                      onChange={(e) => setIdentityFilter(e.target.value)}
                      placeholder="Filter by UID, verified email, @username, or name..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#070B0E] border border-[#1F2C33] text-xs text-white focus:outline-none focus:border-[#25D366]"
                    />
                  </div>
                </div>

                <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] divide-y divide-[#182228]">
                  {filteredUsers.map((u) => (
                    <div key={u.uid} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          {u.name || 'Unnamed'} <span className="text-[#25D366] font-mono">@{u.username || 'no-handle'}</span>
                        </p>
                        <p className="text-[11px] text-[#8696A0] font-mono truncate">
                          UID: {u.uid} · Email: {u.email || 'None'} · Status: {u.status}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleOpenInvestigation(u.uid)}
                        className="h-8 px-3 rounded-lg bg-[#111B21] hover:bg-[#25D366] hover:text-[#050A08] border border-[#25D366]/40 text-[#25D366] font-semibold transition-colors"
                      >
                        Open Investigation Profile
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. IP ADDRESS HISTORY SEARCH */}
            {activeSub === 'ip_history' && (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => void handleIpSearch(e)}
                  className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs items-end"
                >
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#8696A0]">User UID or Email</span>
                    <input
                      type="text"
                      value={ipSearchUid}
                      onChange={(e) => setIpSearchUid(e.target.value)}
                      placeholder="UID or email..."
                      className="w-full h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#8696A0]">IP Address</span>
                    <input
                      type="text"
                      value={ipSearchIp}
                      onChange={(e) => setIpSearchIp(e.target.value)}
                      placeholder="e.g. 103.xx or 2400:"
                      className="w-full h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#8696A0]">From Date (UTC)</span>
                    <input
                      type="date"
                      value={ipSearchStart}
                      onChange={(e) => setIpSearchStart(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#8696A0]">To Date (UTC)</span>
                    <input
                      type="date"
                      value={ipSearchEnd}
                      onChange={(e) => setIpSearchEnd(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={ipSearchBusy}
                    className="h-9 px-4 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#050A08] font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    {ipSearchBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    Search IP Logs
                  </button>
                </form>

                <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] divide-y divide-[#182228]">
                  {(ipSearchResults ?? overview.recentIpLogs).length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#8696A0]">No matching IP records found.</div>
                  ) : (
                    (ipSearchResults ?? overview.recentIpLogs).map((log) => (
                      <div key={log.logId} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[#25D366]">{log.ipAddress}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#0D1418] border border-[#1F2C33] text-[10px] font-mono text-[#AEBAC1]">
                              {log.activityType}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#0D1418] text-[10px] font-mono text-[#8696A0]">
                              {log.platformOrigin} · hdr:{log.ipSourceHeader}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#AEBAC1] font-mono truncate">
                            UID: {log.uid} ({log.verifiedEmail || 'no-email'}) · Session: {log.sessionId}
                          </p>
                          <p className="text-[10px] text-[#8696A0] font-mono truncate">
                            UTC: {log.loggedAtUtc} · Chain Hash: {(log.integrityHash || '').slice(0, 20)}...
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleOpenInvestigation(log.uid)}
                          className="h-7 px-2.5 rounded-lg bg-[#111B21] text-[11px] text-[#25D366] border border-[#25D366]/30 shrink-0"
                        >
                          Investigate UID
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 4. LOGIN ACTIVITY */}
            {activeSub === 'login_activity' && (
              <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] divide-y divide-[#182228]">
                {overview.recentIpLogs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#8696A0]">No login activity captured yet.</div>
                ) : (
                  overview.recentIpLogs.map((log) => (
                    <div key={log.logId} className="p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-white">
                          {log.activityType.replace(/_/g, ' ').toUpperCase()} ·{' '}
                          <span className="text-[#25D366] font-mono">{log.uid}</span>
                        </p>
                        <p className="text-[11px] text-[#8696A0] truncate">
                          {log.loggedAtUtc} · Origin: {log.platformOrigin} · Session: {log.sessionId}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[#AEBAC1]">{log.ipAddress}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 5. DELETED ACCOUNT RECORDS */}
            {activeSub === 'deleted_accounts' && (
              <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] divide-y divide-[#182228]">
                {overview.deletedAccounts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#8696A0]">
                    No deleted account retention snapshots archived yet. Account deletions automatically preserve retention records for {overview.retentionDays} days.
                  </div>
                ) : (
                  overview.deletedAccounts.map((rec) => (
                    <div key={rec.recordId} className="p-4 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-white">
                          {rec.displayName || rec.uid} (@{rec.username || 'N/A'})
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#25D366]/15 text-[#25D366] text-[10px] font-mono">
                          Retain until {new Date(rec.retentionUntilMs).toISOString().slice(0, 10)}
                        </span>
                      </div>
                      <p className="text-[#AEBAC1] font-mono text-[11px]">
                        UID: {rec.uid} · Email: {rec.verifiedEmail || 'N/A'} · Last IP: {rec.lastKnownIp} · Preserved IPs: {rec.preservedIpCount}
                      </p>
                      <p className="text-[#8696A0] text-[11px]">
                        Deleted (UTC): {rec.deletedAtUtc} · Reason: {rec.deletionReason} · Snapshot Hash: {(rec.snapshotHash || '').slice(0, 24)}...
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 6. EVIDENCE ARCHIVE (WITH PDF EXPORT) */}
            {activeSub === 'evidence_archive' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-[#8696A0]">
                    Preserved user reports &amp; safety evidence with UTC timestamps.
                  </p>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => void handleExportEvidencePdf()}
                    className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#050A08] text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    Export Evidence Archive (PDF)
                  </button>
                </div>

                <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] divide-y divide-[#182228]">
                  {overview.reports.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#8696A0]">No evidence or report records archived yet.</div>
                  ) : (
                    overview.reports.map((rep, idx) => {
                      const targetUid = String(rep.targetUid || rep.reportedUid || '');
                      return (
                        <div key={String(rep.id || idx)} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-[#25D366]">{String(rep.id || `rep_${idx + 1}`)}</span>
                              <span className="px-2 py-0.5 rounded bg-[#0D1418] border border-[#1F2C33] text-[10px] uppercase">
                                {String(rep.status || 'pending')}
                              </span>
                            </div>
                            <p className="text-white font-medium">{String(rep.reason || rep.category || 'Reported Content')}</p>
                            <p className="text-[11px] text-[#8696A0] font-mono">
                              Target UID: {targetUid || 'N/A'} · Reporter: {String(rep.reporterUid || 'N/A')} ·{' '}
                              {rep.createdAtMs ? new Date(Number(rep.createdAtMs)).toISOString() : 'UTC N/A'}
                            </p>
                          </div>
                          {targetUid && (
                            <button
                              type="button"
                              onClick={() => void handleOpenInvestigation(targetUid)}
                              className="h-8 px-3 rounded-lg bg-[#111B21] border border-[#25D366]/35 text-[#25D366] text-[11px] font-semibold"
                            >
                              Inspect Subject
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* 7. LEGAL REQUEST MANAGEMENT (POLICE / COURT / STATUTORY) */}
            {activeSub === 'legal_requests' && (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => void handleCreateLegalRequest(e)}
                  className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] p-4 space-y-3 text-xs"
                >
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                    Log Official Police / Judicial Information Request
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      value={reqCaseRef}
                      onChange={(e) => setReqCaseRef(e.target.value)}
                      placeholder="Case / Warrant Reference *"
                      className="h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    />
                    <input
                      type="text"
                      required
                      value={reqAgency}
                      onChange={(e) => setReqAgency(e.target.value)}
                      placeholder="Law Enforcement Agency / Court *"
                      className="h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    />
                    <select
                      value={reqBasis}
                      onChange={(e) => setReqBasis(e.target.value as LegalRequestBasis)}
                      className="h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    >
                      <option value="court_order">Court Order</option>
                      <option value="search_warrant">Search Warrant</option>
                      <option value="subpoena">Subpoena</option>
                      <option value="preservation_request">Data Preservation Request</option>
                      <option value="emergency_disclosure">Emergency Disclosure</option>
                      <option value="statutory_notice">Statutory / Cyber Crime Notice</option>
                    </select>
                    <input
                      type="text"
                      value={reqOfficer}
                      onChange={(e) => setReqOfficer(e.target.value)}
                      placeholder="Requesting Officer / Judge Name"
                      className="h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    />
                    <input
                      type="text"
                      value={reqAuthRef}
                      onChange={(e) => setReqAuthRef(e.target.value)}
                      placeholder="Legal Authorization Document Ref"
                      className="h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    />
                    <input
                      type="text"
                      value={reqTargetUid}
                      onChange={(e) => setReqTargetUid(e.target.value)}
                      placeholder="Subject User UID (optional)"
                      className="h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white font-mono"
                    />
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <input
                      type="text"
                      value={reqTargetIp}
                      onChange={(e) => setReqTargetIp(e.target.value)}
                      placeholder="Subject IP (optional)"
                      className="sm:w-56 h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white font-mono"
                    />
                    <input
                      type="text"
                      value={reqNotes}
                      onChange={(e) => setReqNotes(e.target.value)}
                      placeholder="Scope & verification notes..."
                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white"
                    />
                    <button
                      type="submit"
                      disabled={reqBusy}
                      className="h-9 px-4 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#050A08] font-bold"
                    >
                      {reqBusy ? 'Saving...' : 'Log Legal Request'}
                    </button>
                  </div>
                </form>

                {editingRequest && (
                  <form
                    onSubmit={(e) => void handleUpdateLegalRequest(e)}
                    className="rounded-2xl bg-[#0D1418] border border-[#25D366]/50 p-4 space-y-3 text-xs"
                  >
                    <p className="font-bold text-[#25D366]">
                      Update Disclosure History — {editingRequest.caseReference} ({editingRequest.agencyName})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <select
                        value={nextReqStatus}
                        onChange={(e) => setNextReqStatus(e.target.value as LegalRequestStatus)}
                        className="h-9 px-3 rounded-lg bg-[#070B0E] border border-[#1F2C33] text-white"
                      >
                        <option value="under_review">Under Review</option>
                        <option value="preserved">Data Preserved</option>
                        <option value="approved">Approved for Disclosure</option>
                        <option value="disclosed">Disclosed Lawfully</option>
                        <option value="rejected">Rejected (Insufficient Legal Authority)</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={disclosureSummary}
                        onChange={(e) => setDisclosureSummary(e.target.value)}
                        placeholder="Disclosure action summary..."
                        className="sm:col-span-2 h-9 px-3 rounded-lg bg-[#070B0E] border border-[#1F2C33] text-white"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingRequest(null)}
                        className="h-8 px-3 rounded-lg bg-[#111B21] text-[#8696A0]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={updatingReqBusy}
                        className="h-8 px-4 rounded-lg bg-[#25D366] text-[#050A08] font-bold"
                      >
                        Save Disclosure Event
                      </button>
                    </div>
                  </form>
                )}

                <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] divide-y divide-[#182228]">
                  {overview.legalRequests.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#8696A0]">No formal police or judicial requests logged yet.</div>
                  ) : (
                    overview.legalRequests.map((req) => (
                      <div key={req.requestId} className="p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-white">{req.caseReference}</span> ·{' '}
                            <span className="text-[#25D366]">{req.agencyName}</span>{' '}
                            <span className="px-2 py-0.5 rounded bg-[#0D1418] border border-[#1F2C33] text-[10px] uppercase ml-1">
                              {req.legalBasis.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-[#25D366]/15 text-[#25D366] font-bold uppercase text-[10px]">
                              {req.status.replace('_', ' ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRequest(req);
                                setNextReqStatus(req.status);
                              }}
                              className="h-7 px-2.5 rounded-lg bg-[#111B21] border border-[#1F2C33] text-[11px] text-white"
                            >
                              Update Disclosure
                            </button>
                          </div>
                        </div>
                        <p className="text-[11px] text-[#AEBAC1] font-mono">
                          Auth Ref: {req.authorizationRef || 'N/A'} · Target UID: {req.targetUid || 'N/A'} · Requested (UTC): {req.requestedAtUtc}
                        </p>
                        {req.disclosureHistory.length > 0 && (
                          <div className="rounded-xl bg-[#0D1418] border border-[#182228] p-2.5 space-y-1 text-[11px] text-[#8696A0]">
                            {req.disclosureHistory.map((h, i) => (
                              <p key={i}>
                                <span className="text-[#25D366] font-mono">{h.timestampUtc}</span> — {h.actorEmail}: {h.summary}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 8. INVESTIGATION REPORTS (UNIFIED USER PROFILE + PDF EXPORT) */}
            {activeSub === 'investigation_reports' && (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleOpenInvestigation(investigateUidInput);
                  }}
                  className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] p-4 flex flex-wrap gap-2 text-xs"
                >
                  <input
                    type="text"
                    required
                    value={investigateUidInput}
                    onChange={(e) => setInvestigateUidInput(e.target.value)}
                    placeholder="Enter exact User UID to build unified Investigation Report..."
                    className="flex-1 min-w-[220px] h-9 px-3 rounded-lg bg-[#0D1418] border border-[#1F2C33] text-white font-mono"
                  />
                  <button
                    type="submit"
                    disabled={investigateBusy}
                    className="h-9 px-4 rounded-lg bg-[#25D366] text-[#050A08] font-bold inline-flex items-center gap-1.5"
                  >
                    {investigateBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    Load Profile
                  </button>
                  {investigationData && (
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() => void handleExportInvestigationPdf()}
                      className="h-9 px-4 rounded-lg bg-[#111B21] border border-[#25D366]/45 text-[#25D366] font-bold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Investigation PDF
                    </button>
                  )}
                </form>

                {investigationData && (
                  <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] p-5 space-y-4 text-xs">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="rounded-xl bg-[#0D1418] border border-[#1F2C33] p-3">
                        <p className="text-[#8696A0] text-[10px] uppercase font-bold">Account Identity</p>
                        <p className="text-white font-bold mt-1">
                          {String(investigationData.userProfile?.name || investigationData.deletedRecord?.displayName || 'Archived/Missing')}
                        </p>
                        <p className="text-[#25D366] font-mono text-[11px]">UID: {investigationData.targetUid}</p>
                        <p className="text-[#8696A0] text-[11px]">
                          {String(investigationData.userProfile?.email || investigationData.deletedRecord?.verifiedEmail || 'N/A')}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#0D1418] border border-[#1F2C33] p-3">
                        <p className="text-[#8696A0] text-[10px] uppercase font-bold">Server IP Logs</p>
                        <p className="text-2xl font-bold text-[#25D366] mt-1 tabular-nums">{investigationData.ipLogs.length}</p>
                        <p className="text-[11px] text-[#8696A0]">Hash-chained UTC records</p>
                      </div>
                      <div className="rounded-xl bg-[#0D1418] border border-[#1F2C33] p-3">
                        <p className="text-[#8696A0] text-[10px] uppercase font-bold">Reports &amp; Legal Cases</p>
                        <p className="text-2xl font-bold text-white mt-1 tabular-nums">
                          {investigationData.relatedReports.length} / {investigationData.relatedLegalRequests.length}
                        </p>
                        <p className="text-[11px] text-[#8696A0]">Incident reports / Legal requests</p>
                      </div>
                    </div>

                    {investigationData.ipLogs.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="font-bold text-[#25D366] uppercase text-[11px]">Login IP Timeline</p>
                        <div className="max-h-60 overflow-y-auto rounded-xl bg-[#0D1418] border border-[#1F2C33] divide-y divide-[#182228]">
                          {investigationData.ipLogs.map((l) => (
                            <div key={l.logId} className="px-3 py-2 flex flex-wrap justify-between gap-2 font-mono text-[11px]">
                              <span className="text-[#25D366]">{l.ipAddress}</span>
                              <span className="text-[#AEBAC1]">{l.activityType} · {l.platformOrigin}</span>
                              <span className="text-[#8696A0]">{l.loggedAtUtc}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 9. ADMIN ACCESS AUDIT (IMMUTABLE) */}
            {activeSub === 'admin_audit' && (
              <div className="rounded-2xl bg-[#070B0E] border border-[#1F2C33] divide-y divide-[#182228]">
                {overview.accessAudit.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#8696A0]">No administrator access audits recorded yet.</div>
                ) : (
                  overview.accessAudit.map((aud) => (
                    <div key={aud.auditId} className="p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded bg-[#25D366]/15 text-[#25D366] font-mono text-[10px] font-bold">
                            {aud.action}
                          </span>
                          <span className="text-white font-semibold">{aud.adminEmail}</span>
                          {aud.targetUid && (
                            <span className="font-mono text-[11px] text-[#8696A0]">Target: {aud.targetUid}</span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#AEBAC1]">{aud.details}</p>
                        <p className="text-[10px] text-[#8696A0] font-mono">
                          Admin IP: {aud.adminIp} · Integrity: {(aud.integrityHash || '').slice(0, 18)}...
                        </p>
                      </div>
                      <span className="text-[11px] text-[#8696A0] font-mono shrink-0">{aud.timestampUtc}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )
      )}
    </div>
  );
};
