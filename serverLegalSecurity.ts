import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { isAuthorizedAdmin } from './serverBilling.ts';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { dispatchGlobalNotificationEvent } from './serverGlobalNotifications.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const LEGAL_STORE_FILE = getServerDataFilePath('.legal-security-store.json', __dirname);
const DEFAULT_RETENTION_DAYS = 365;
const MAX_LOCAL_IP_LOGS = 2000;
const MAX_LOCAL_AUDIT = 1000;

export type LegalLoginActivityType =
  | 'sign_in'
  | 'session_resume'
  | 'passkey_login'
  | 'password_login'
  | 'google_login'
  | 'otp_login'
  | 'apk_launch'
  | 'token_refresh';

export type LegalPlatformOrigin = 'web' | 'android_apk' | 'pwa' | 'unknown';

export interface LegalIpLogRecord {
  logId: string;
  uid: string;
  verifiedEmail: string;
  ipAddress: string;
  loggedAtUtc: string;
  loggedAtMs: number;
  sessionId: string;
  activityType: LegalLoginActivityType;
  platformOrigin: LegalPlatformOrigin;
  userAgent: string;
  prevHash: string;
  recordHash: string;
  retentionUntilMs: number;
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

export type LegalRequestBasis =
  | 'court_order'
  | 'search_warrant'
  | 'subpoena'
  | 'emergency_disclosure'
  | 'statutory_notice'
  | 'preservation_request';

export type LegalRequestStatus =
  | 'received'
  | 'under_review'
  | 'approved'
  | 'disclosed'
  | 'rejected'
  | 'preserved';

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

export interface LegalAccessAuditRecord {
  auditId: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetUid: string;
  details: string;
  timestampUtc: string;
  timestampMs: number;
  adminRequestIp: string;
}

export interface LegalStoreData {
  lastHash: string;
  retentionDays: number;
  ipLogs: LegalIpLogRecord[];
  deletedAccounts: Record<string, LegalDeletedAccountRecord>;
  legalRequests: Record<string, LegalRequestRecord>;
  accessAudit: LegalAccessAuditRecord[];
}

export const IP_LIMITATIONS_NOTICE =
  'Technical Notice: IP addresses recorded here are collected strictly from trusted server-side edge headers. Because mobile networks, public Wi-Fi, Carrier-Grade NAT (CGNAT), dynamic ISP assignments, and VPN/proxy relays routinely share IP addresses across multiple unrelated individuals, an IP address alone NEVER proves user identity or wrongdoing and must not be used for automated accusations or punishments.';

export function extractTrustedClientIp(req: express.Request): string {
  const candidates: unknown[] = [
    req.headers['cf-connecting-ip'],
    req.headers['x-nf-client-connection-ip'],
    req.headers['x-real-ip'],
    req.headers['x-forwarded-for'],
    req.ip,
    req.socket?.remoteAddress,
  ];

  for (const cand of candidates) {
    const first = Array.isArray(cand)
      ? String(cand[0] || '')
      : typeof cand === 'string'
        ? cand.split(',')[0]
        : '';
    const cleaned = first.trim().replace(/^::ffff:/, '').replace(/^\[|\]$/g, '');
    if (cleaned && /^[0-9a-fA-F:.]{3,64}$/.test(cleaned)) {
      return cleaned.slice(0, 64);
    }
  }
  return 'unknown';
}

function loadLegalStore(): LegalStoreData {
  try {
    if (fs.existsSync(LEGAL_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEGAL_STORE_FILE, 'utf8')) as Partial<LegalStoreData>;
      return {
        lastHash: String(parsed.lastHash || 'GENESIS'),
        retentionDays: Math.max(30, Math.min(3650, Number(parsed.retentionDays || DEFAULT_RETENTION_DAYS))),
        ipLogs: Array.isArray(parsed.ipLogs) ? parsed.ipLogs.slice(0, MAX_LOCAL_IP_LOGS) : [],
        deletedAccounts: parsed.deletedAccounts || {},
        legalRequests: parsed.legalRequests || {},
        accessAudit: Array.isArray(parsed.accessAudit) ? parsed.accessAudit.slice(0, MAX_LOCAL_AUDIT) : [],
      };
    }
  } catch {
    // clean store below
  }
  return {
    lastHash: 'GENESIS',
    retentionDays: DEFAULT_RETENTION_DAYS,
    ipLogs: [],
    deletedAccounts: {},
    legalRequests: {},
    accessAudit: [],
  };
}

function saveLegalStore(store: LegalStoreData): void {
  try {
    fs.writeFileSync(
      LEGAL_STORE_FILE,
      JSON.stringify(
        {
          ...store,
          ipLogs: store.ipLogs.slice(0, MAX_LOCAL_IP_LOGS),
          accessAudit: store.accessAudit.slice(0, MAX_LOCAL_AUDIT),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // tolerated on ephemeral filesystems; Firestore remains durable
  }
}

function getBearerToken(authHeader?: string): string {
  const raw = String(authHeader || '').trim();
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw;
}

function getFsDocsBaseUrl(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return '';
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

function toFsValue(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((x) => toFsValue(x)) } };
  }
  if (typeof v === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val !== undefined) fields[k] = toFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function toFsFields(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = toFsValue(v);
  }
  return out;
}

function fromFsValue(v: any): unknown {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return String(v.stringValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFsValue(fv);
    }
    return out;
  }
  return undefined;
}

function fromFsDoc(fields: Record<string, any> | undefined): Record<string, unknown> | null {
  if (!fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

async function resolveToken(preferredToken?: string): Promise<string> {
  const sa = await getOptionalServiceAccountAccessToken();
  if (sa) return sa;
  return (preferredToken || '').trim();
}

async function writeFsDoc(docPath: string, obj: Record<string, unknown>, token: string): Promise<boolean> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return false;
  try {
    const res = await fetch(`${base}/${docPath}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields: toFsFields(obj) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function listFsCollection(collectionName: string, token: string, pageSize = 300): Promise<Array<Record<string, unknown>>> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return [];
  try {
    const res = await fetch(`${base}/${collectionName}?pageSize=${pageSize}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { documents?: Array<{ fields?: Record<string, any> }> };
    return (json.documents || [])
      .map((d) => fromFsDoc(d.fields))
      .filter((d): d is Record<string, unknown> => Boolean(d));
  } catch {
    return [];
  }
}

function computeChainedHash(prevHash: string, parts: Array<string | number>): string {
  const secretSalt = process.env.LEGAL_LOG_HMAC_SECRET || process.env.WEBAUTHN_CHALLENGE_SECRET || '';
  const body = `${prevHash}|${parts.join('|')}`;
  if (secretSalt) {
    return crypto.createHmac('sha256', secretSalt).update(body).digest('hex');
  }
  return crypto.createHash('sha256').update(body).digest('hex');
}

export async function recordServerLoginIpEvent(params: {
  uid: string;
  verifiedEmail?: string;
  req: express.Request;
  sessionId?: string;
  activityType?: LegalLoginActivityType;
  platformOrigin?: LegalPlatformOrigin;
  idToken?: string;
}): Promise<LegalIpLogRecord> {
  const store = loadLegalStore();
  const now = Date.now();
  const loggedAtUtc = new Date(now).toISOString();
  const ipAddress = extractTrustedClientIp(params.req);
  const sessionId = String(params.sessionId || `sess_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`).slice(0, 128);
  const validActivities = new Set<LegalLoginActivityType>([
    'sign_in',
    'session_resume',
    'passkey_login',
    'password_login',
    'google_login',
    'otp_login',
    'apk_launch',
    'token_refresh',
  ]);
  const activityType: LegalLoginActivityType =
    params.activityType && validActivities.has(params.activityType) ? params.activityType : 'sign_in';
  const platformOrigin: LegalPlatformOrigin =
    params.platformOrigin === 'android_apk' ||
    params.platformOrigin === 'pwa' ||
    params.platformOrigin === 'web'
      ? params.platformOrigin
      : String(params.req.headers['x-nexus-platform'] || '').toLowerCase().includes('android')
        ? 'android_apk'
        : 'web';
  const userAgent = String(params.req.headers['user-agent'] || '').slice(0, 300);
  const logId = `lip_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const prevHash = store.lastHash || 'GENESIS';
  const recordHash = computeChainedHash(prevHash, [
    logId,
    params.uid,
    params.verifiedEmail || '',
    ipAddress,
    loggedAtUtc,
    sessionId,
    activityType,
  ]);
  const retentionUntilMs = now + store.retentionDays * 86_400_000;

  const record: LegalIpLogRecord = {
    logId,
    uid: params.uid,
    verifiedEmail: String(params.verifiedEmail || '').slice(0, 200),
    ipAddress,
    loggedAtUtc,
    loggedAtMs: now,
    sessionId,
    activityType,
    platformOrigin,
    userAgent,
    prevHash,
    recordHash,
    retentionUntilMs,
  };

  store.lastHash = recordHash;
  store.ipLogs.unshift(record);
  saveLegalStore(store);

  const token = await resolveToken(params.idToken);
  if (token) {
    await writeFsDoc(`legal_ip_logs/${logId}`, record as unknown as Record<string, unknown>, token);
  }

  if (
    activityType === 'sign_in' ||
    activityType === 'password_login' ||
    activityType === 'passkey_login' ||
    activityType === 'google_login' ||
    activityType === 'otp_login'
  ) {
    const methodLabel =
      activityType === 'passkey_login'
        ? 'Biometric Passkey'
        : activityType === 'google_login'
          ? 'Google OAuth'
          : activityType === 'otp_login'
            ? 'Email OTP'
            : 'Password';
    const platformLabel =
      platformOrigin === 'android_apk'
        ? 'Android APK'
        : platformOrigin === 'pwa'
          ? 'Installed PWA'
          : 'Web Browser';
    void dispatchGlobalNotificationEvent({
      targetUid: params.uid,
      actorUid: params.uid,
      category: 'security',
      eventType: 'login_alert',
      title: `New Sign-In Detected (${platformLabel})`,
      message: `A ${methodLabel} sign-in occurred on your NEXUS account from ${platformLabel}. Review Security Settings if this was not you.`,
      priority: 'high',
      destination: { kind: 'security_settings', label: 'Review Security Settings' },
      dedupeKey: `login_${sessionId}`,
      templateVariables: {
        platform: platformLabel,
        method: methodLabel,
        locationHint: platformLabel,
      },
      metadata: {
        activityType,
        platformOrigin,
        sessionId,
      },
      idToken: params.idToken,
    }).catch(() => {});
  }

  return record;
}

async function appendAdminAccessAudit(params: {
  adminUid: string;
  adminEmail: string;
  action: string;
  targetUid?: string;
  details: string;
  req: express.Request;
  idToken?: string;
}): Promise<LegalAccessAuditRecord> {
  const store = loadLegalStore();
  const now = Date.now();
  const audit: LegalAccessAuditRecord = {
    auditId: `laud_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    adminUid: params.adminUid,
    adminEmail: params.adminEmail || 'admin',
    action: params.action.slice(0, 80),
    targetUid: String(params.targetUid || '').slice(0, 128),
    details: params.details.slice(0, 500),
    timestampUtc: new Date(now).toISOString(),
    timestampMs: now,
    adminRequestIp: extractTrustedClientIp(params.req),
  };
  store.accessAudit.unshift(audit);
  saveLegalStore(store);

  const token = await resolveToken(params.idToken);
  if (token) {
    await writeFsDoc(`legal_access_audit/${audit.auditId}`, audit as unknown as Record<string, unknown>, token);
  }
  return audit;
}

async function requireLegalAdmin(
  req: express.Request,
  res: express.Response
): Promise<{ uid: string; email: string; idToken: string } | null> {
  try {
    const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    const idToken = getBearerToken(req.headers.authorization);
    const ok = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
    if (!ok) {
      res.status(403).json({
        ok: false,
        error: 'Access denied: Legal & Security Center is restricted to authorized administrators.',
      });
      return null;
    }
    return { uid: authUser.uid, email: authUser.email || 'admin', idToken };
  } catch (err) {
    res.status(401).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Authentication required.',
    });
    return null;
  }
}

async function hydrateLegalLogsFromFs(store: LegalStoreData, idToken: string): Promise<void> {
  const token = await resolveToken(idToken);
  if (!token) return;
  const [fsIpLogs, fsDeleted, fsReqs, fsAudits] = await Promise.all([
    listFsCollection('legal_ip_logs', token, 400),
    listFsCollection('legal_deleted_records', token, 200),
    listFsCollection('legal_requests', token, 200),
    listFsCollection('legal_access_audit', token, 300),
  ]);

  const seenIp = new Set(store.ipLogs.map((l) => l.logId));
  for (const row of fsIpLogs) {
    const id = String(row.logId || '');
    if (id && !seenIp.has(id)) {
      store.ipLogs.push(row as unknown as LegalIpLogRecord);
      seenIp.add(id);
    }
  }
  store.ipLogs.sort((a, b) => b.loggedAtMs - a.loggedAtMs);

  for (const row of fsDeleted) {
    const id = String(row.recordId || row.uid || '');
    if (id && !store.deletedAccounts[id]) {
      store.deletedAccounts[id] = row as unknown as LegalDeletedAccountRecord;
    }
  }

  for (const row of fsReqs) {
    const id = String(row.requestId || '');
    if (id && (!store.legalRequests[id] || Number(row.updatedAtMs || 0) > store.legalRequests[id].updatedAtMs)) {
      store.legalRequests[id] = row as unknown as LegalRequestRecord;
    }
  }

  const seenAud = new Set(store.accessAudit.map((a) => a.auditId));
  for (const row of fsAudits) {
    const id = String(row.auditId || '');
    if (id && !seenAud.has(id)) {
      store.accessAudit.push(row as unknown as LegalAccessAuditRecord);
      seenAud.add(id);
    }
  }
  store.accessAudit.sort((a, b) => b.timestampMs - a.timestampMs);
  saveLegalStore(store);
}

export function registerLegalSecurityRoutes(app: express.Application): void {
  // 1. Authenticated Client Ping to Record Server-Trusted Login IP & Session Activity
  //    NEVER trusts IP submitted in client body; strictly extracts server headers.
  app.post('/api/legal/record-session', express.json({ limit: '32kb' }), async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        sessionId?: string;
        activityType?: LegalLoginActivityType;
        platformOrigin?: LegalPlatformOrigin;
      };
      const entry = await recordServerLoginIpEvent({
        uid: authUser.uid,
        verifiedEmail: authUser.email,
        req,
        sessionId: body.sessionId,
        activityType: body.activityType,
        platformOrigin: body.platformOrigin,
        idToken,
      });
      // Do NOT return raw IP to client if not needed — return log confirmation & UTC timestamp only
      res.json({
        ok: true,
        logId: entry.logId,
        loggedAtUtc: entry.loggedAtUtc,
        sessionId: entry.sessionId,
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // 2. Preserve Account Identity & Evidence Snapshot Upon Account Deletion (Retention Policy)
  app.post('/api/legal/archive-deleted-account', express.json({ limit: '64kb' }), async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        targetUid?: string;
        username?: string;
        displayName?: string;
        deletionReason?: string;
      };

      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      const targetUid = String(body.targetUid || authUser.uid).trim();
      if (targetUid !== authUser.uid && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized account retention request.' });
        return;
      }

      const store = loadLegalStore();
      const userLogs = store.ipLogs.filter((l) => l.uid === targetUid);
      const now = Date.now();
      const deletedAtUtc = new Date(now).toISOString();
      const retentionUntilMs = now + store.retentionDays * 86_400_000;
      const recordId = `del_${targetUid}`;
      const lastKnownIp = userLogs[0]?.ipAddress || extractTrustedClientIp(req);

      const snapshotHash = computeChainedHash(store.lastHash, [
        recordId,
        targetUid,
        deletedAtUtc,
        userLogs.length,
        lastKnownIp,
      ]);

      const record: LegalDeletedAccountRecord = {
        recordId,
        uid: targetUid,
        verifiedEmail: targetUid === authUser.uid ? authUser.email || '' : '',
        username: String(body.username || '').slice(0, 80),
        displayName: String(body.displayName || '').slice(0, 120),
        deletedAtUtc,
        deletedAtMs: now,
        deletedByUid: authUser.uid,
        deletionReason: String(body.deletionReason || 'User requested account deletion').slice(0, 300),
        retentionPolicyDays: store.retentionDays,
        retentionUntilMs,
        preservedIpCount: userLogs.length,
        preservedReportCount: 0,
        lastKnownIp,
        snapshotHash,
      };

      store.deletedAccounts[recordId] = record;
      saveLegalStore(store);

      const token = await resolveToken(idToken);
      if (token) {
        await writeFsDoc(`legal_deleted_records/${recordId}`, record as unknown as Record<string, unknown>, token);
      }

      res.json({ ok: true, recordId, retentionUntilMs });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to archive retention record.' });
    }
  });

  // 3. Admin: Legal & Security Center Overview Dashboard
  app.get('/api/legal/overview', async (req, res) => {
    const admin = await requireLegalAdmin(req, res);
    if (!admin) return;
    try {
      const store = loadLegalStore();
      await hydrateLegalLogsFromFs(store, admin.idToken);
      const token = await resolveToken(admin.idToken);

      const [users, reports, securityEvents] = await Promise.all([
        listFsCollection('users', token, 300),
        listFsCollection('reports', token, 200),
        listFsCollection('security_events', token, 200),
      ]);

      const now = Date.now();
      const last24h = now - 86_400_000;
      const recentLogs = store.ipLogs.slice(0, 200);
      const uniqueIps24h = new Set(store.ipLogs.filter((l) => l.loggedAtMs >= last24h).map((l) => l.ipAddress)).size;
      const openRequests = Object.values(store.legalRequests).filter(
        (r) => r.status === 'received' || r.status === 'under_review' || r.status === 'approved'
      ).length;

      await appendAdminAccessAudit({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: 'view_legal_dashboard',
        details: 'Viewed Legal & Security Center overview dashboard.',
        req,
        idToken: admin.idToken,
      });

      res.json({
        ok: true,
        ipLimitationsNotice: IP_LIMITATIONS_NOTICE,
        retentionDays: store.retentionDays,
        stats: {
          totalUsers: users.length,
          totalIpLogs: store.ipLogs.length,
          uniqueIps24h,
          deletedAccountsPreserved: Object.keys(store.deletedAccounts).length,
          totalEvidenceReports: reports.length,
          openLegalRequests: openRequests,
          totalAuditEntries: store.accessAudit.length,
        },
        users: users.map((u) => ({
          uid: String(u.uid || ''),
          name: String(u.name || ''),
          username: String(u.username || ''),
          email: String(u.email || ''),
          status: String(u.status || 'active'),
          verified: Boolean(u.verified),
          createdAtMs: Number(u.createdAtMs || 0),
        })),
        recentIpLogs: recentLogs,
        deletedAccounts: Object.values(store.deletedAccounts).sort((a, b) => b.deletedAtMs - a.deletedAtMs),
        reports,
        securityEvents: securityEvents.slice(0, 100),
        legalRequests: Object.values(store.legalRequests).sort((a, b) => b.createdAtMs - a.createdAtMs),
        accessAudit: store.accessAudit.slice(0, 200),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load Legal & Security overview.' });
    }
  });

  // 4. Admin: Search IP Address History (User UID, IP Address, Date Range)
  app.get('/api/legal/ip-history', async (req, res) => {
    const admin = await requireLegalAdmin(req, res);
    if (!admin) return;
    try {
      const store = loadLegalStore();
      await hydrateLegalLogsFromFs(store, admin.idToken);

      const uidQ = String(req.query.uid || '').trim().toLowerCase();
      const ipQ = String(req.query.ip || '').trim().toLowerCase();
      const startMs = req.query.startDate ? Date.parse(String(req.query.startDate)) : 0;
      const endMs = req.query.endDate ? Date.parse(String(req.query.endDate)) + 86_399_999 : 0;

      const filtered = store.ipLogs.filter((l) => {
        if (uidQ && !l.uid.toLowerCase().includes(uidQ) && !l.verifiedEmail.toLowerCase().includes(uidQ)) {
          return false;
        }
        if (ipQ && !l.ipAddress.toLowerCase().includes(ipQ)) {
          return false;
        }
        if (startMs && Number.isFinite(startMs) && l.loggedAtMs < startMs) {
          return false;
        }
        if (endMs && Number.isFinite(endMs) && l.loggedAtMs > endMs) {
          return false;
        }
        return true;
      });

      await appendAdminAccessAudit({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: 'search_ip_history',
        targetUid: uidQ || undefined,
        details: `Searched IP history (uid=${uidQ || '*'}, ip=${ipQ || '*'}, results=${filtered.length})`,
        req,
        idToken: admin.idToken,
      });

      res.json({
        ok: true,
        ipLimitationsNotice: IP_LIMITATIONS_NOTICE,
        logs: filtered.slice(0, 500),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to search IP history.' });
    }
  });

  // 5. Admin: Full User Investigation Profile (Account History, Login/IP History, Deleted Retention, Reports)
  app.get('/api/legal/investigation/:uid', async (req, res) => {
    const admin = await requireLegalAdmin(req, res);
    if (!admin) return;
    try {
      const targetUid = String(req.params.uid || '').trim();
      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'Target UID is required.' });
        return;
      }

      const store = loadLegalStore();
      await hydrateLegalLogsFromFs(store, admin.idToken);
      const token = await resolveToken(admin.idToken);

      const [users, reports, securityEvents] = await Promise.all([
        listFsCollection('users', token, 300),
        listFsCollection('reports', token, 250),
        listFsCollection('security_events', token, 250),
      ]);

      const userProfile = users.find((u) => String(u.uid || '') === targetUid) || null;
      const deletedRecord = store.deletedAccounts[`del_${targetUid}`] || null;
      const ipLogs = store.ipLogs.filter((l) => l.uid === targetUid);
      const relatedReports = reports.filter(
        (r) => String(r.targetUid || r.reportedUid || '') === targetUid || String(r.reporterUid || '') === targetUid
      );
      const userSecurityEvents = securityEvents.filter((s) => String(s.uid || '') === targetUid);
      const relatedLegalRequests = Object.values(store.legalRequests).filter((r) => r.targetUid === targetUid);

      await appendAdminAccessAudit({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: 'view_investigation_profile',
        targetUid,
        details: `Opened unified Legal Investigation profile for UID ${targetUid}`,
        req,
        idToken: admin.idToken,
      });

      res.json({
        ok: true,
        ipLimitationsNotice: IP_LIMITATIONS_NOTICE,
        targetUid,
        userProfile,
        deletedRecord,
        ipLogs,
        relatedReports,
        userSecurityEvents,
        relatedLegalRequests,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to build investigation profile.' });
    }
  });

  // 6. Admin: Police / Legal Request Management (Create & Update Disclosure History)
  app.post('/api/legal/requests', express.json({ limit: '128kb' }), async (req, res) => {
    const admin = await requireLegalAdmin(req, res);
    if (!admin) return;
    try {
      const body = (req.body || {}) as {
        caseReference?: string;
        agencyName?: string;
        officerName?: string;
        legalBasis?: LegalRequestBasis;
        authorizationRef?: string;
        targetUid?: string;
        targetIp?: string;
        requestedAtUtc?: string;
        notes?: string;
      };
      const caseReference = String(body.caseReference || '').trim().slice(0, 128);
      const agencyName = String(body.agencyName || '').trim().slice(0, 160);
      if (caseReference.length < 2 || agencyName.length < 2) {
        res.status(400).json({ ok: false, error: 'Case reference and requesting authority/agency name are required.' });
        return;
      }

      const now = Date.now();
      const requestId = `lreq_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const record: LegalRequestRecord = {
        requestId,
        caseReference,
        agencyName,
        officerName: String(body.officerName || '').trim().slice(0, 120),
        legalBasis:
          body.legalBasis === 'search_warrant' ||
          body.legalBasis === 'subpoena' ||
          body.legalBasis === 'emergency_disclosure' ||
          body.legalBasis === 'statutory_notice' ||
          body.legalBasis === 'preservation_request'
            ? body.legalBasis
            : 'court_order',
        authorizationRef: String(body.authorizationRef || '').trim().slice(0, 160),
        targetUid: String(body.targetUid || '').trim().slice(0, 128),
        targetIp: String(body.targetIp || '').trim().slice(0, 64),
        requestedAtUtc: String(body.requestedAtUtc || new Date(now).toISOString()).slice(0, 64),
        status: 'received',
        notes: String(body.notes || '').trim().slice(0, 1500),
        disclosureHistory: [
          {
            timestampUtc: new Date(now).toISOString(),
            actorUid: admin.uid,
            actorEmail: admin.email,
            action: 'request_logged',
            summary: `Logged official ${body.legalBasis || 'court_order'} request (${caseReference}) from ${agencyName}.`,
          },
        ],
        createdByUid: admin.uid,
        createdAtMs: now,
        updatedAtMs: now,
      };

      const store = loadLegalStore();
      store.legalRequests[requestId] = record;
      saveLegalStore(store);

      const token = await resolveToken(admin.idToken);
      if (token) {
        await writeFsDoc(`legal_requests/${requestId}`, record as unknown as Record<string, unknown>, token);
      }

      await appendAdminAccessAudit({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: 'create_legal_request',
        targetUid: record.targetUid || undefined,
        details: `Created legal request ${caseReference} (${agencyName})`,
        req,
        idToken: admin.idToken,
      });

      res.status(201).json({ ok: true, request: record });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to create legal request.' });
    }
  });

  app.patch('/api/legal/requests/:requestId', express.json({ limit: '128kb' }), async (req, res) => {
    const admin = await requireLegalAdmin(req, res);
    if (!admin) return;
    try {
      const requestId = String(req.params.requestId || '').trim();
      const body = (req.body || {}) as {
        status?: LegalRequestStatus;
        disclosureSummary?: string;
        notes?: string;
      };
      const store = loadLegalStore();
      await hydrateLegalLogsFromFs(store, admin.idToken);
      const existing = store.legalRequests[requestId];
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Legal request not found.' });
        return;
      }

      const now = Date.now();
      const nextStatus: LegalRequestStatus =
        body.status === 'under_review' ||
        body.status === 'approved' ||
        body.status === 'disclosed' ||
        body.status === 'rejected' ||
        body.status === 'preserved' ||
        body.status === 'received'
          ? body.status
          : existing.status;

      const event: LegalDisclosureEvent = {
        timestampUtc: new Date(now).toISOString(),
        actorUid: admin.uid,
        actorEmail: admin.email,
        action: `status_${nextStatus}`,
        summary: String(
          body.disclosureSummary || `Updated request status to ${nextStatus.replace('_', ' ')}`
        ).slice(0, 400),
      };

      const updated: LegalRequestRecord = {
        ...existing,
        status: nextStatus,
        notes: body.notes !== undefined ? String(body.notes).slice(0, 1500) : existing.notes,
        disclosureHistory: [...existing.disclosureHistory, event],
        updatedAtMs: now,
      };

      store.legalRequests[requestId] = updated;
      saveLegalStore(store);

      const token = await resolveToken(admin.idToken);
      if (token) {
        await writeFsDoc(`legal_requests/${requestId}`, updated as unknown as Record<string, unknown>, token);
      }

      await appendAdminAccessAudit({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: 'update_legal_request',
        targetUid: updated.targetUid || undefined,
        details: `Updated legal request ${updated.caseReference} -> ${nextStatus}`,
        req,
        idToken: admin.idToken,
      });

      res.json({ ok: true, request: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to update legal request.' });
    }
  });

  // 7. Admin: Record PDF Evidence / Investigation Export Audit
  app.post('/api/legal/audit-export', express.json({ limit: '32kb' }), async (req, res) => {
    const admin = await requireLegalAdmin(req, res);
    if (!admin) return;
    const body = (req.body || {}) as { targetUid?: string; exportType?: string; details?: string };
    const audit = await appendAdminAccessAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: `export_pdf_${String(body.exportType || 'evidence').slice(0, 32)}`,
      targetUid: body.targetUid,
      details: String(body.details || 'Exported PDF evidence/investigation package').slice(0, 400),
      req,
      idToken: admin.idToken,
    });
    res.json({ ok: true, audit });
  });
}
