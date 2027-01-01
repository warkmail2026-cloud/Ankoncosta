import crypto from 'node:crypto';
import type express from 'express';
import { readFirebaseAppletConfig, resolveServerDir } from './serverDataDir.ts';
import {
  extractRequestIp,
  PRIMARY_SUPER_ADMIN_EMAILS,
  verifySuperAdminRequest,
} from './serverSecurity.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

/**
 * Hard server-side deny-list of operations that AI integrations / automated agents
 * must NEVER execute autonomously under any circumstances.
 */
export const FORBIDDEN_AI_ACTIONS = new Set<string>([
  'change_admin_role',
  'grant_admin_access',
  'revoke_admin_access',
  'modify_security_rules',
  'read_private_messages',
  'export_private_chats',
  'read_secrets',
  'read_api_keys',
  'disable_monitoring',
  'disable_lockdown',
  'delete_audit_logs',
  'delete_user_account',
  'execute_shell',
  'arbitrary_code_execution',
]);

/**
 * Actions that are allowed ONLY after explicit, short-lived, params-bound
 * approval from a verified Primary Super Admin via the Admin Security Center.
 */
export const APPROVAL_REQUIRED_AI_ACTIONS = new Set<string>([
  'update_app_config',
  'send_global_announcement',
  'update_ai_prompt_policy',
  'pause_feature_flag',
  'moderate_public_post',
  'clear_cache_bucket',
  'toggle_seasonal_animation',
]);

const APPROVAL_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_REQUESTS = 100;
const MAX_AUDIT_LOGS = 200;
const MAX_THREAT_EVENTS = 150;

export type ThreatSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface ThreatEventRecord {
  id: string;
  category:
    | 'auth_abuse'
    | 'ai_firewall_block'
    | 'unauthorized_admin'
    | 'rate_limit_burst'
    | 'lockdown_trigger'
    | 'approval_workflow'
    | 'upload_guard';
  severity: ThreatSeverity;
  summary: string;
  sourceIp: string;
  actorHint: string;
  route: string;
  createdAtMs: number;
}

export interface SecurityAuditLogRecord {
  id: string;
  action: string;
  actorEmail: string;
  actorUid: string;
  target: string;
  outcome: 'allowed' | 'blocked' | 'approved' | 'rejected' | 'updated';
  detail: string;
  sourceIp: string;
  createdAtMs: number;
}

export interface AiPermissionRequestRecord {
  id: string;
  action: string;
  paramsHash: string;
  paramsPreview: Record<string, string | number | boolean | null>;
  reason: string;
  requestedBy: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  createdAtMs: number;
  expiresAtMs: number;
  decidedByEmail?: string;
  decidedAtMs?: number;
  decisionNote?: string;
}

export interface SecurityLockdownState {
  pauseAiIntegrations: boolean;
  pauseUploads: boolean;
  restrictNonEssentialApis: boolean;
  maintenanceMode: boolean;
  reason: string;
  updatedByEmail: string;
  updatedAtMs: number;
}

const threatEvents: ThreatEventRecord[] = [];
const auditLogs: SecurityAuditLogRecord[] = [];
const aiPermissionRequests = new Map<string, AiPermissionRequestRecord>();

let lockdownState: SecurityLockdownState = {
  pauseAiIntegrations: false,
  pauseUploads: false,
  restrictNonEssentialApis: false,
  maintenanceMode: false,
  reason: '',
  updatedByEmail: '',
  updatedAtMs: 0,
};

function getFirestoreDocsBaseUrl(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

function redactSensitiveText(input: string): string {
  return String(input || '')
    .replace(/Bearer\s+[A-Za-z0-9\-_.~+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]')
    .replace(/([a-zA-Z0-9._%+-]{2})[a-zA-Z0-9._%+-]*(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '$1***$2')
    .slice(0, 320);
}

function canonicalizeParams(params: unknown): string {
  if (params === null || typeof params !== 'object') {
    return JSON.stringify(params ?? null);
  }
  if (Array.isArray(params)) {
    return `[${params.map((item) => canonicalizeParams(item)).join(',')}]`;
  }
  const obj = params as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  return `{${sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalizeParams(obj[k])}`).join(',')}}`;
}

export function computeActionParamsHash(action: string, params: unknown): string {
  const normalized = `${action.trim().toLowerCase()}:${canonicalizeParams(params)}`;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function buildSafeParamsPreview(
  params: unknown
): Record<string, string | number | boolean | null> {
  const preview: Record<string, string | number | boolean | null> = {};
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return preview;
  }
  const entries = Object.entries(params as Record<string, unknown>).slice(0, 10);
  for (const [rawKey, rawVal] of entries) {
    const key = rawKey.slice(0, 40);
    if (/secret|token|password|apikey|api_key|authorization|private|cookie/i.test(key)) {
      preview[key] = '[REDACTED]';
    } else if (typeof rawVal === 'string') {
      preview[key] = redactSensitiveText(rawVal).slice(0, 120);
    } else if (typeof rawVal === 'number' || typeof rawVal === 'boolean' || rawVal === null) {
      preview[key] = rawVal;
    } else {
      preview[key] = '[complex]';
    }
  }
  return preview;
}

function expireStaleRequests(now = Date.now()): void {
  for (const req of aiPermissionRequests.values()) {
    if (req.status === 'pending' && now >= req.expiresAtMs) {
      req.status = 'expired';
    }
  }
  if (aiPermissionRequests.size > MAX_PENDING_REQUESTS) {
    const sorted = Array.from(aiPermissionRequests.values()).sort(
      (a, b) => a.createdAtMs - b.createdAtMs
    );
    while (aiPermissionRequests.size > MAX_PENDING_REQUESTS && sorted.length > 0) {
      const oldest = sorted.shift();
      if (oldest) aiPermissionRequests.delete(oldest.id);
    }
  }
}

export function recordThreatEvent(params: {
  category: ThreatEventRecord['category'];
  severity: ThreatSeverity;
  summary: string;
  sourceIp?: string;
  actorHint?: string;
  route?: string;
}): ThreatEventRecord {
  const ev: ThreatEventRecord = {
    id: `thr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    category: params.category,
    severity: params.severity,
    summary: redactSensitiveText(params.summary),
    sourceIp: String(params.sourceIp || 'unknown').slice(0, 64),
    actorHint: redactSensitiveText(params.actorHint || 'anonymous').slice(0, 80),
    route: String(params.route || '').slice(0, 120),
    createdAtMs: Date.now(),
  };
  threatEvents.unshift(ev);
  if (threatEvents.length > MAX_THREAT_EVENTS) {
    threatEvents.length = MAX_THREAT_EVENTS;
  }
  return ev;
}

async function persistAuditLogToFirestore(
  entry: SecurityAuditLogRecord,
  idToken?: string
): Promise<void> {
  if (!idToken) return;
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl) return;
  const url = `${baseUrl}/security_audit_logs/${encodeURIComponent(entry.id)}`;
  await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        id: { stringValue: entry.id },
        action: { stringValue: entry.action },
        actorEmail: { stringValue: entry.actorEmail },
        actorUid: { stringValue: entry.actorUid },
        target: { stringValue: entry.target },
        outcome: { stringValue: entry.outcome },
        detail: { stringValue: entry.detail },
        sourceIp: { stringValue: entry.sourceIp },
        createdAtMs: { integerValue: String(entry.createdAtMs) },
      },
    }),
  }).catch(() => null);
}

export function recordSecurityAuditLog(
  params: Omit<SecurityAuditLogRecord, 'id' | 'createdAtMs'>,
  idToken?: string
): SecurityAuditLogRecord {
  const entry: SecurityAuditLogRecord = {
    id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    action: String(params.action || 'unknown').slice(0, 80),
    actorEmail: redactSensitiveText(params.actorEmail || 'system').slice(0, 120),
    actorUid: String(params.actorUid || '').slice(0, 128),
    target: redactSensitiveText(params.target || '').slice(0, 120),
    outcome: params.outcome,
    detail: redactSensitiveText(params.detail || '').slice(0, 260),
    sourceIp: String(params.sourceIp || 'unknown').slice(0, 64),
    createdAtMs: Date.now(),
  };
  auditLogs.unshift(entry);
  if (auditLogs.length > MAX_AUDIT_LOGS) {
    auditLogs.length = MAX_AUDIT_LOGS;
  }
  if (idToken) {
    void persistAuditLogToFirestore(entry, idToken);
  }
  return entry;
}

export function getSecurityLockdownState(): SecurityLockdownState {
  return { ...lockdownState };
}

export function setSecurityLockdownState(
  next: Partial<SecurityLockdownState>,
  actorEmail: string
): SecurityLockdownState {
  lockdownState = {
    pauseAiIntegrations:
      typeof next.pauseAiIntegrations === 'boolean'
        ? next.pauseAiIntegrations
        : lockdownState.pauseAiIntegrations,
    pauseUploads:
      typeof next.pauseUploads === 'boolean' ? next.pauseUploads : lockdownState.pauseUploads,
    restrictNonEssentialApis:
      typeof next.restrictNonEssentialApis === 'boolean'
        ? next.restrictNonEssentialApis
        : lockdownState.restrictNonEssentialApis,
    maintenanceMode:
      typeof next.maintenanceMode === 'boolean'
        ? next.maintenanceMode
        : lockdownState.maintenanceMode,
    reason:
      typeof next.reason === 'string'
        ? redactSensitiveText(next.reason).slice(0, 200)
        : lockdownState.reason,
    updatedByEmail: actorEmail,
    updatedAtMs: Date.now(),
  };
  return { ...lockdownState };
}

export function resetFirewallStateForTests(): void {
  threatEvents.length = 0;
  auditLogs.length = 0;
  aiPermissionRequests.clear();
  lockdownState = {
    pauseAiIntegrations: false,
    pauseUploads: false,
    restrictNonEssentialApis: false,
    maintenanceMode: false,
    reason: '',
    updatedByEmail: '',
    updatedAtMs: 0,
  };
}

/**
 * Evaluates whether an AI-initiated action is allowed right now.
 * Returns hard deny for forbidden actions, requires unexpired params-bound
 * approval for approval-required actions, and denies unknown actions by default.
 */
export function evaluateAiActionFirewall(params: {
  action: string;
  actionParams: unknown;
  approvalRequestId?: string;
  sourceIp?: string;
  requestedBy?: string;
}): {
  allowed: boolean;
  code: 'ALLOWED' | 'FORBIDDEN_ACTION' | 'APPROVAL_REQUIRED' | 'APPROVAL_INVALID' | 'APPROVAL_EXPIRED' | 'PARAMS_MISMATCH' | 'UNKNOWN_ACTION' | 'LOCKDOWN_ACTIVE';
  reason: string;
  paramsHash: string;
} {
  const action = String(params.action || '').trim().toLowerCase();
  const paramsHash = computeActionParamsHash(action, params.actionParams);

  if (lockdownState.pauseAiIntegrations) {
    recordThreatEvent({
      category: 'ai_firewall_block',
      severity: 'high',
      summary: `Blocked AI action "${action}" while AI lockdown is active.`,
      sourceIp: params.sourceIp,
      actorHint: params.requestedBy || 'ai-agent',
      route: 'ai-firewall',
    });
    return {
      allowed: false,
      code: 'LOCKDOWN_ACTIVE',
      reason: 'AI integrations are currently paused by Emergency Security Lockdown.',
      paramsHash,
    };
  }

  if (FORBIDDEN_AI_ACTIONS.has(action)) {
    recordThreatEvent({
      category: 'ai_firewall_block',
      severity: 'critical',
      summary: `Hard-blocked forbidden AI operation: ${action}`,
      sourceIp: params.sourceIp,
      actorHint: params.requestedBy || 'ai-agent',
      route: 'ai-firewall',
    });
    recordSecurityAuditLog({
      action: `ai_firewall:${action}`,
      actorEmail: params.requestedBy || 'ai-agent',
      actorUid: '',
      target: action,
      outcome: 'blocked',
      detail: 'Hard server-side firewall permanently denies this operation for AI.',
      sourceIp: params.sourceIp || 'unknown',
    });
    return {
      allowed: false,
      code: 'FORBIDDEN_ACTION',
      reason: `Action "${action}" is permanently blocked for AI and automated tools.`,
      paramsHash,
    };
  }

  if (!APPROVAL_REQUIRED_AI_ACTIONS.has(action)) {
    recordThreatEvent({
      category: 'ai_firewall_block',
      severity: 'medium',
      summary: `Blocked unrecognized AI action by default-deny policy: ${action || '(empty)'}`,
      sourceIp: params.sourceIp,
      actorHint: params.requestedBy || 'ai-agent',
      route: 'ai-firewall',
    });
    return {
      allowed: false,
      code: 'UNKNOWN_ACTION',
      reason: `Action "${action}" is not permitted by the AI Permission Firewall allowlist.`,
      paramsHash,
    };
  }

  if (!params.approvalRequestId) {
    return {
      allowed: false,
      code: 'APPROVAL_REQUIRED',
      reason: `Action "${action}" requires explicit Primary Super Admin approval before execution.`,
      paramsHash,
    };
  }

  expireStaleRequests();
  const reqRecord = aiPermissionRequests.get(params.approvalRequestId);
  if (!reqRecord || reqRecord.action !== action || reqRecord.status !== 'approved') {
    if (reqRecord && reqRecord.status === 'expired') {
      return {
        allowed: false,
        code: 'APPROVAL_EXPIRED',
        reason: 'Approval request has expired and must be requested again.',
        paramsHash,
      };
    }
    return {
      allowed: false,
      code: 'APPROVAL_INVALID',
      reason: 'A valid approved permission request is required for this action.',
      paramsHash,
    };
  }

  if (Date.now() >= reqRecord.expiresAtMs) {
    reqRecord.status = 'expired';
    return {
      allowed: false,
      code: 'APPROVAL_EXPIRED',
      reason: 'Approval grant expired (10-minute window exceeded).',
      paramsHash,
    };
  }

  if (reqRecord.paramsHash !== paramsHash) {
    recordThreatEvent({
      category: 'ai_firewall_block',
      severity: 'critical',
      summary: `Blocked AI action "${action}" due to parameter tampering after approval.`,
      sourceIp: params.sourceIp,
      actorHint: params.requestedBy || 'ai-agent',
      route: 'ai-firewall',
    });
    return {
      allowed: false,
      code: 'PARAMS_MISMATCH',
      reason: 'Approved parameters do not match execution parameters (integrity check failed).',
      paramsHash,
    };
  }

  // Single-use consumption prevents replay attacks
  reqRecord.status = 'expired';
  recordSecurityAuditLog({
    action: `ai_firewall:consume:${action}`,
    actorEmail: reqRecord.decidedByEmail || 'primary-admin',
    actorUid: '',
    target: reqRecord.id,
    outcome: 'allowed',
    detail: `Consumed approved single-use AI permission grant for ${action}.`,
    sourceIp: params.sourceIp || 'unknown',
  });

  return {
    allowed: true,
    code: 'ALLOWED',
    reason: 'Approved and verified.',
    paramsHash,
  };
}

export function queueAiPermissionRequest(params: {
  action: string;
  actionParams: unknown;
  reason: string;
  requestedBy: string;
  sourceIp?: string;
}): { ok: boolean; status: number; request?: AiPermissionRequestRecord; error?: string } {
  expireStaleRequests();
  const action = String(params.action || '').trim().toLowerCase();

  if (FORBIDDEN_AI_ACTIONS.has(action)) {
    recordThreatEvent({
      category: 'ai_firewall_block',
      severity: 'critical',
      summary: `AI attempted to request approval for forbidden action: ${action}`,
      sourceIp: params.sourceIp,
      actorHint: params.requestedBy,
      route: '/api/admin/security/firewall/request',
    });
    return {
      ok: false,
      status: 403,
      error: `Action "${action}" is permanently blocked and cannot be queued for approval.`,
    };
  }

  if (!APPROVAL_REQUIRED_AI_ACTIONS.has(action)) {
    return {
      ok: false,
      status: 400,
      error: `Action "${action}" is not in the AI approval-eligible allowlist.`,
    };
  }

  const now = Date.now();
  const record: AiPermissionRequestRecord = {
    id: `apr_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    action,
    paramsHash: computeActionParamsHash(action, params.actionParams),
    paramsPreview: buildSafeParamsPreview(params.actionParams),
    reason: redactSensitiveText(params.reason || 'Requested via AI assistant').slice(0, 240),
    requestedBy: redactSensitiveText(params.requestedBy || 'ai-assistant').slice(0, 80),
    status: 'pending',
    createdAtMs: now,
    expiresAtMs: now + APPROVAL_TTL_MS,
  };

  aiPermissionRequests.set(record.id, record);
  recordThreatEvent({
    category: 'approval_workflow',
    severity: 'medium',
    summary: `New AI approval request queued: ${action} (${record.id})`,
    sourceIp: params.sourceIp,
    actorHint: record.requestedBy,
    route: '/api/admin/security/firewall/request',
  });
  return { ok: true, status: 201, request: record };
}

/**
 * Express middleware enforcing Emergency Security Lockdown without ever locking out
 * /api/health, /api/security/*, /api/admin/security/*, or /api/version.
 */
export function emergencyLockdownMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const path = req.path || '';
  if (
    path === '/api/health' ||
    path === '/api/version' ||
    path.startsWith('/api/security/') ||
    path.startsWith('/api/admin/security/') ||
    path.startsWith('/api/auth/')
  ) {
    next();
    return;
  }

  if (lockdownState.pauseAiIntegrations && path.startsWith('/api/ai/')) {
    if (path === '/api/ai/status' && req.method === 'GET') {
      next();
      return;
    }
    res.status(503).json({
      ok: false,
      code: 'LOCKDOWN_AI_PAUSED',
      error: 'AI integrations are temporarily paused by the administrator security lockdown.',
    });
    return;
  }

  if (lockdownState.pauseUploads && path.startsWith('/api/storage/upload')) {
    res.status(503).json({
      ok: false,
      code: 'LOCKDOWN_UPLOADS_PAUSED',
      error: 'Media uploads are temporarily paused by the administrator security lockdown.',
    });
    return;
  }

  if (
    lockdownState.restrictNonEssentialApis &&
    (path.startsWith('/api/tiktok-resolve') ||
      path.startsWith('/api/music/') ||
      path.startsWith('/api/spotify/'))
  ) {
    res.status(503).json({
      ok: false,
      code: 'LOCKDOWN_RESTRICTED',
      error: 'This non-essential endpoint is temporarily restricted by administrator security lockdown.',
    });
    return;
  }

  next();
}

export function registerSecurityFirewallRoutes(app: express.Application): void {
  // Public safe lockdown status (no sensitive data, no emails, no internal logs)
  app.get('/api/security/public-status', (_req, res) => {
    res.json({
      ok: true,
      maintenanceMode: lockdownState.maintenanceMode,
      pauseAiIntegrations: lockdownState.pauseAiIntegrations,
      pauseUploads: lockdownState.pauseUploads,
      restrictNonEssentialApis: lockdownState.restrictNonEssentialApis,
      updatedAtMs: lockdownState.updatedAtMs,
    });
  });

  // Primary Super Admin: Complete Firewall, Lockdown, Threat & Audit Log overview
  app.get('/api/admin/security/firewall/overview', async (req, res) => {
    try {
      await verifySuperAdminRequest(req);
      expireStaleRequests();
      const requests = Array.from(aiPermissionRequests.values())
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 50);

      res.json({
        ok: true,
        lockdown: getSecurityLockdownState(),
        forbiddenActions: Array.from(FORBIDDEN_AI_ACTIONS),
        approvalRequiredActions: Array.from(APPROVAL_REQUIRED_AI_ACTIONS),
        approvalTtlSec: Math.round(APPROVAL_TTL_MS / 1000),
        pendingCount: requests.filter((r) => r.status === 'pending').length,
        requests,
        threatEvents: threatEvents.slice(0, 60),
        auditLogs: auditLogs.slice(0, 80),
        primaryOwnerProtectionActive: PRIMARY_SUPER_ADMIN_EMAILS.size > 0,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      recordThreatEvent({
        category: 'unauthorized_admin',
        severity: 'high',
        summary: 'Unauthorized access attempt to security firewall overview.',
        sourceIp: extractRequestIp(req),
        actorHint: 'unverified',
        route: req.path,
      });
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({
        ok: false,
        error: msg.startsWith('FORBIDDEN:') ? 'Primary Super Admin access required.' : 'Authentication required.',
      });
    }
  });

  // Queue an approval-required AI action (verified admin session required so anonymous callers cannot spam queue)
  app.post('/api/admin/security/firewall/request', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const body = (req.body || {}) as {
        action?: string;
        params?: unknown;
        reason?: string;
      };
      const queued = queueAiPermissionRequest({
        action: String(body.action || ''),
        actionParams: body.params ?? {},
        reason: String(body.reason || ''),
        requestedBy: `ai-via:${admin.email}`,
        sourceIp: extractRequestIp(req),
      });
      if (!queued.ok) {
        res.status(queued.status).json({ ok: false, error: queued.error });
        return;
      }
      res.status(201).json({ ok: true, request: queued.request });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({
        ok: false,
        error: msg.startsWith('FORBIDDEN:') ? 'Primary Super Admin access required.' : 'Authentication required.',
      });
    }
  });

  // Approve a pending AI permission request (Primary Super Admin only)
  app.post('/api/admin/security/firewall/approve/:requestId', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      expireStaleRequests();
      const requestId = String(req.params.requestId || '').trim();
      const record = aiPermissionRequests.get(requestId);
      if (!record) {
        res.status(404).json({ ok: false, error: 'Approval request not found.' });
        return;
      }
      if (record.status !== 'pending') {
        res.status(409).json({ ok: false, error: `Request is already ${record.status}.` });
        return;
      }
      if (FORBIDDEN_AI_ACTIONS.has(record.action)) {
        record.status = 'rejected';
        res.status(403).json({ ok: false, error: 'Forbidden actions can never be approved.' });
        return;
      }
      const note = redactSensitiveText(String((req.body as { note?: string })?.note || '')).slice(0, 160);
      record.status = 'approved';
      record.decidedByEmail = admin.email;
      record.decidedAtMs = Date.now();
      record.decisionNote = note;
      // Refresh short-lived single-use window on approval (5 minutes)
      record.expiresAtMs = Date.now() + 5 * 60 * 1000;

      recordSecurityAuditLog(
        {
          action: `ai_firewall:approve:${record.action}`,
          actorEmail: admin.email,
          actorUid: admin.uid,
          target: record.id,
          outcome: 'approved',
          detail: `Approved AI action "${record.action}" (hash ${record.paramsHash.slice(0, 12)}).`,
          sourceIp: extractRequestIp(req),
        },
        admin.idToken
      );

      res.json({ ok: true, request: record });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      recordThreatEvent({
        category: 'unauthorized_admin',
        severity: 'critical',
        summary: 'Unauthorized attempt to approve AI permission request.',
        sourceIp: extractRequestIp(req),
        actorHint: 'unverified',
        route: req.path,
      });
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({
        ok: false,
        error: msg.startsWith('FORBIDDEN:') ? 'Primary Super Admin access required.' : 'Authentication required.',
      });
    }
  });

  // Reject a pending AI permission request (Primary Super Admin only)
  app.post('/api/admin/security/firewall/reject/:requestId', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      expireStaleRequests();
      const requestId = String(req.params.requestId || '').trim();
      const record = aiPermissionRequests.get(requestId);
      if (!record) {
        res.status(404).json({ ok: false, error: 'Approval request not found.' });
        return;
      }
      if (record.status !== 'pending') {
        res.status(409).json({ ok: false, error: `Request is already ${record.status}.` });
        return;
      }
      const note = redactSensitiveText(String((req.body as { note?: string })?.note || '')).slice(0, 160);
      record.status = 'rejected';
      record.decidedByEmail = admin.email;
      record.decidedAtMs = Date.now();
      record.decisionNote = note;

      recordSecurityAuditLog(
        {
          action: `ai_firewall:reject:${record.action}`,
          actorEmail: admin.email,
          actorUid: admin.uid,
          target: record.id,
          outcome: 'rejected',
          detail: `Rejected AI action "${record.action}". ${note}`,
          sourceIp: extractRequestIp(req),
        },
        admin.idToken
      );

      res.json({ ok: true, request: record });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({
        ok: false,
        error: msg.startsWith('FORBIDDEN:') ? 'Primary Super Admin access required.' : 'Authentication required.',
      });
    }
  });

  // Emergency Security Lockdown controls (Primary Super Admin only; never locks out Primary Owner!)
  app.post('/api/admin/security/lockdown', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const body = (req.body || {}) as Partial<SecurityLockdownState>;
      const updated = setSecurityLockdownState(body, admin.email);
      const anyActive =
        updated.pauseAiIntegrations ||
        updated.pauseUploads ||
        updated.restrictNonEssentialApis ||
        updated.maintenanceMode;

      recordThreatEvent({
        category: 'lockdown_trigger',
        severity: anyActive ? 'high' : 'low',
        summary: anyActive
          ? `Emergency lockdown updated by owner (AI:${updated.pauseAiIntegrations ? 'PAUSED' : 'ON'}, Uploads:${updated.pauseUploads ? 'PAUSED' : 'ON'}, Restrict:${updated.restrictNonEssentialApis ? 'ON' : 'OFF'}, Maint:${updated.maintenanceMode ? 'ON' : 'OFF'}).`
          : 'Emergency lockdown controls cleared by owner.',
        sourceIp: extractRequestIp(req),
        actorHint: admin.email,
        route: req.path,
      });

      recordSecurityAuditLog(
        {
          action: 'security_lockdown:update',
          actorEmail: admin.email,
          actorUid: admin.uid,
          target: 'global_lockdown',
          outcome: 'updated',
          detail: `ai=${updated.pauseAiIntegrations}, uploads=${updated.pauseUploads}, restrict=${updated.restrictNonEssentialApis}, maintenance=${updated.maintenanceMode}`,
          sourceIp: extractRequestIp(req),
        },
        admin.idToken
      );

      res.json({ ok: true, lockdown: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      recordThreatEvent({
        category: 'unauthorized_admin',
        severity: 'critical',
        summary: 'Unauthorized attempt to modify Emergency Security Lockdown.',
        sourceIp: extractRequestIp(req),
        actorHint: 'unverified',
        route: req.path,
      });
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({
        ok: false,
        error: msg.startsWith('FORBIDDEN:') ? 'Primary Super Admin access required.' : 'Authentication required.',
      });
    }
  });
}
