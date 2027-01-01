import { jsPDF } from 'jspdf';
import { apiFetch } from './apiClient';

export type LegalLoginActivityType =
  | 'login'
  | 'session_resume'
  | 'password_login'
  | 'google_login'
  | 'passkey_login'
  | 'phone_login'
  | 'admin_login';

export type LegalPlatformOrigin = 'web' | 'pwa' | 'android_apk';

export type LegalRequestBasis =
  | 'court_order'
  | 'search_warrant'
  | 'subpoena'
  | 'emergency_disclosure'
  | 'preservation_request'
  | 'statutory_notice';

export type LegalRequestStatus =
  | 'received'
  | 'under_review'
  | 'approved'
  | 'disclosed'
  | 'rejected'
  | 'preserved';

export interface LegalIpLogRecord {
  logId: string;
  uid: string;
  verifiedEmail: string;
  ipAddress: string;
  ipSourceHeader: string;
  loggedAtUtc: string;
  loggedAtMs: number;
  sessionId: string;
  activityType: LegalLoginActivityType;
  platformOrigin: LegalPlatformOrigin;
  userAgent: string;
  previousHash: string;
  integrityHash: string;
}

export interface LegalDeletedAccountRecord {
  recordId: string;
  uid: string;
  verifiedEmail: string;
  username: string;
  displayName: string;
  deletedAtUtc: string;
  deletedAtMs: number;
  deletedByUid: string;
  deletionReason: string;
  retentionPolicyDays: number;
  retentionUntilMs: number;
  preservedIpCount: number;
  preservedReportCount: number;
  lastKnownIp: string;
  snapshotHash: string;
}

export interface LegalDisclosureEvent {
  timestampUtc: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  summary: string;
}

export interface LegalRequestRecord {
  requestId: string;
  caseReference: string;
  agencyName: string;
  officerName: string;
  legalBasis: LegalRequestBasis;
  authorizationRef: string;
  targetUid: string;
  targetIp: string;
  requestedAtUtc: string;
  status: LegalRequestStatus;
  notes: string;
  disclosureHistory: LegalDisclosureEvent[];
  createdByUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LegalAdminAccessAuditRecord {
  auditId: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetUid?: string;
  details: string;
  adminIp: string;
  timestampUtc: string;
  timestampMs: number;
  previousHash: string;
  integrityHash: string;
}

export interface LegalOverviewUser {
  uid: string;
  name: string;
  username: string;
  email: string;
  status: string;
  verified: boolean;
  createdAtMs: number;
}

export interface LegalSecurityOverviewResponse {
  ok: boolean;
  ipLimitationsNotice: string;
  retentionDays: number;
  stats: {
    totalUsers: number;
    totalIpLogs: number;
    uniqueIps24h: number;
    deletedAccountsPreserved: number;
    totalEvidenceReports: number;
    openLegalRequests: number;
    totalAuditEntries: number;
  };
  users: LegalOverviewUser[];
  recentIpLogs: LegalIpLogRecord[];
  deletedAccounts: LegalDeletedAccountRecord[];
  reports: Array<Record<string, unknown>>;
  securityEvents: Array<Record<string, unknown>>;
  legalRequests: LegalRequestRecord[];
  accessAudit: LegalAdminAccessAuditRecord[];
}

export interface LegalInvestigationResponse {
  ok: boolean;
  ipLimitationsNotice: string;
  targetUid: string;
  userProfile: Record<string, unknown> | null;
  deletedRecord: LegalDeletedAccountRecord | null;
  ipLogs: LegalIpLogRecord[];
  relatedReports: Array<Record<string, unknown>>;
  userSecurityEvents: Array<Record<string, unknown>>;
  relatedLegalRequests: LegalRequestRecord[];
}

export async function fetchLegalSecurityOverview(): Promise<LegalSecurityOverviewResponse> {
  const res = await apiFetch('/api/legal/overview', {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as LegalSecurityOverviewResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load Legal & Security Center.');
  }
  return data;
}

export async function searchLegalIpHistory(params: {
  uid?: string;
  ip?: string;
  startDate?: string;
  endDate?: string;
}): Promise<{ ipLimitationsNotice: string; logs: LegalIpLogRecord[] }> {
  const qs = new URLSearchParams();
  if (params.uid?.trim()) qs.set('uid', params.uid.trim());
  if (params.ip?.trim()) qs.set('ip', params.ip.trim());
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  const res = await apiFetch(`/api/legal/ip-history?${qs.toString()}`, {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    ipLimitationsNotice?: string;
    logs?: LegalIpLogRecord[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to search IP history.');
  }
  return {
    ipLimitationsNotice: data.ipLimitationsNotice || '',
    logs: Array.isArray(data.logs) ? data.logs : [],
  };
}

export async function fetchUserInvestigationProfile(uid: string): Promise<LegalInvestigationResponse> {
  const res = await apiFetch(`/api/legal/investigation/${encodeURIComponent(uid)}`, {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as LegalInvestigationResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load user investigation profile.');
  }
  return data;
}

export async function createLegalRequest(params: {
  caseReference: string;
  agencyName: string;
  officerName?: string;
  legalBasis: LegalRequestBasis;
  authorizationRef?: string;
  targetUid?: string;
  targetIp?: string;
  requestedAtUtc?: string;
  notes?: string;
}): Promise<LegalRequestRecord> {
  const res = await apiFetch('/api/legal/requests', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    request?: LegalRequestRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.request) {
    throw new Error(data.error || 'Unable to log official legal request.');
  }
  return data.request;
}

export async function updateLegalRequest(
  requestId: string,
  params: {
    status: LegalRequestStatus;
    disclosureSummary: string;
    notes?: string;
  }
): Promise<LegalRequestRecord> {
  const res = await apiFetch(`/api/legal/requests/${encodeURIComponent(requestId)}`, {
    method: 'PATCH',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    request?: LegalRequestRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.request) {
    throw new Error(data.error || 'Unable to update legal request.');
  }
  return data.request;
}

async function recordPdfExportAudit(exportType: string, targetUid?: string, details?: string): Promise<void> {
  await apiFetch('/api/legal/audit-export', {
    method: 'POST',
    withAuth: true,
    silent: true,
    body: JSON.stringify({ exportType, targetUid, details }),
  }).catch(() => {});
}

export async function exportEvidenceArchivePdf(params: {
  reports: Array<Record<string, unknown>>;
  ipLimitationsNotice: string;
  exportedByEmail?: string;
}): Promise<void> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const nowUtc = new Date().toISOString();
  let y = 44;

  const writeWrapped = (text: string, fontSize = 9, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, 510) as string[];
    for (const line of lines) {
      if (y > 780) {
        doc.addPage();
        y = 44;
      }
      doc.text(line, 42, y);
      y += fontSize + 4;
    }
  };

  writeWrapped('NEXUS CHAT PRO — LEGAL & SECURITY EVIDENCE ARCHIVE', 13, true);
  writeWrapped(`Generated (UTC): ${nowUtc}`, 9, false);
  if (params.exportedByEmail) {
    writeWrapped(`Authorized Administrator: ${params.exportedByEmail}`, 9, false);
  }
  y += 6;
  writeWrapped(`Legal Notice: ${params.ipLimitationsNotice}`, 8, false);
  y += 12;

  params.reports.slice(0, 80).forEach((rep, idx) => {
    const id = String(rep.id || `rep_${idx + 1}`);
    const reason = String(rep.reason || rep.category || 'Reported Incident');
    const target = String(rep.targetUid || rep.reportedUid || 'N/A');
    const reporter = String(rep.reporterUid || 'N/A');
    const status = String(rep.status || 'pending');
    const createdMs = Number(rep.createdAtMs || 0);
    const ts = createdMs ? new Date(createdMs).toISOString() : 'Timestamp Unavailable';
    const details = String(rep.details || rep.description || rep.messageSnippet || '');

    writeWrapped(`${idx + 1}. Evidence ID: ${id} [${status.toUpperCase()}]`, 10, true);
    writeWrapped(`   UTC Timestamp: ${ts} | Target UID: ${target} | Reporter UID: ${reporter}`, 8.5, false);
    writeWrapped(`   Reason: ${reason}${details ? ` — ${details}` : ''}`, 8.5, false);
    y += 6;
  });

  doc.save(`nexus-evidence-archive-${nowUtc.slice(0, 10)}.pdf`);
  await recordPdfExportAudit('evidence', undefined, `Exported ${params.reports.length} evidence archive entries to PDF.`);
}

export async function exportInvestigationProfilePdf(params: {
  investigation: LegalInvestigationResponse;
  exportedByEmail?: string;
}): Promise<void> {
  const { investigation } = params;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const nowUtc = new Date().toISOString();
  let y = 44;

  const writeWrapped = (text: string, fontSize = 9, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, 510) as string[];
    for (const line of lines) {
      if (y > 780) {
        doc.addPage();
        y = 44;
      }
      doc.text(line, 42, y);
      y += fontSize + 4;
    }
  };

  writeWrapped(`NEXUS CHAT PRO — USER INVESTIGATION REPORT (${investigation.targetUid})`, 13, true);
  writeWrapped(`Generated (UTC): ${nowUtc}`, 9, false);
  if (params.exportedByEmail) {
    writeWrapped(`Exported By Authorized Admin: ${params.exportedByEmail}`, 9, false);
  }
  y += 6;
  writeWrapped(`IP Interpretation Standard: ${investigation.ipLimitationsNotice}`, 8, false);
  y += 12;

  writeWrapped('1. ACCOUNT IDENTITY RECORD', 10.5, true);
  if (investigation.userProfile) {
    writeWrapped(
      `Name: ${String(investigation.userProfile.name || 'N/A')} | Username: @${String(investigation.userProfile.username || 'N/A')} | Email: ${String(investigation.userProfile.email || 'N/A')} | Status: ${String(investigation.userProfile.status || 'active')}`,
      8.5,
      false
    );
  } else {
    writeWrapped('Active user document absent (see Deleted Account Retention below if archived).', 8.5, false);
  }

  if (investigation.deletedRecord) {
    const d = investigation.deletedRecord;
    y += 8;
    writeWrapped('2. DELETED ACCOUNT RETENTION RECORD', 10.5, true);
    writeWrapped(
      `Deleted At (UTC): ${d.deletedAtUtc} | Reason: ${d.deletionReason} | Preserved Logs: ${d.preservedIpCount} | Snapshot Hash: ${d.snapshotHash}`,
      8.5,
      false
    );
  }

  y += 8;
  writeWrapped(`3. TAMPER-RESISTANT LOGIN IP LOGS (${investigation.ipLogs.length})`, 10.5, true);
  investigation.ipLogs.slice(0, 80).forEach((log, idx) => {
    writeWrapped(
      `${idx + 1}. ${log.loggedAtUtc} | IP: ${log.ipAddress} (${log.ipSourceHeader}) | Activity: ${log.activityType} | Platform: ${log.platformOrigin} | Session: ${log.sessionId} | Hash: ${log.integrityHash.slice(0, 18)}...`,
      8,
      false
    );
  });

  y += 8;
  writeWrapped(`4. REPORTED CONTENT & INCIDENTS (${investigation.relatedReports.length})`, 10.5, true);
  investigation.relatedReports.slice(0, 40).forEach((r, idx) => {
    writeWrapped(
      `${idx + 1}. ID: ${String(r.id || '')} | Status: ${String(r.status || 'pending')} | Reason: ${String(r.reason || 'N/A')}`,
      8.5,
      false
    );
  });

  doc.save(`nexus-investigation-${investigation.targetUid}-${nowUtc.slice(0, 10)}.pdf`);
  await recordPdfExportAudit(
    'investigation',
    investigation.targetUid,
    `Exported Investigation PDF for UID ${investigation.targetUid}.`
  );
}
