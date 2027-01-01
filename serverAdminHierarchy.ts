import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getServerDataFilePath,
  readFirebaseAppletConfig,
  readServiceAccountCredentials,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

export const PRIMARY_MAIN_SUPER_ADMIN_EMAILS = new Set<string>([
  'ankoncosta65@gmail.com',
  'warkmail2026@gmail.com',
]);

export type AdminAuthorityLevel = 'main_super_admin' | 'vice_super_admin' | 'admin';
export type AdminSubRole = 'general' | 'moderator' | 'support' | 'analyst' | 'operator';

export interface AdminAuthorityPermissions {
  canManageUsers: boolean;
  canManagePayments: boolean;
  canManageFeatures: boolean;
  canManageSettings: boolean;
  canManageNotifications: boolean;
  canManageGames: boolean;
  canManageFirebase: boolean;
  canManageAdmins: boolean;
  assignedModules: string[];
  assignedFirebaseProjectIds: string[];
}

export interface AdminHierarchyRecord {
  uid: string;
  email: string;
  displayName: string;
  level: AdminAuthorityLevel;
  subRole: AdminSubRole;
  active: boolean;
  protectedOwner: boolean;
  permissions: AdminAuthorityPermissions;
  appointedByUid: string;
  appointedByEmail: string;
  createdAtMs: number;
  updatedAtMs: number;
  lastVerifiedAtMs: number;
  claimsSynced: boolean;
  claimsSyncDetail: string;
  note?: string;
}

export interface AdminHierarchyAuditLog {
  id: string;
  timestampMs: number;
  action:
    | 'appoint_vice_super_admin'
    | 'appoint_admin'
    | 'promote_admin'
    | 'demote_admin'
    | 'update_permissions'
    | 'assign_firebase_projects'
    | 'revoke_admin'
    | 'blocked_escalation_attempt'
    | 'firebase_project_changed';
  category: 'role_history' | 'security_log';
  actorUid: string;
  actorEmail: string;
  actorLevel: AdminAuthorityLevel | 'system' | 'unauthorized';
  targetUid: string;
  targetEmail: string;
  previousLevel?: AdminAuthorityLevel | 'user';
  newLevel?: AdminAuthorityLevel | 'user';
  summary: string;
  sourceIp: string;
  prevHash: string;
  entryHash: string;
}

interface HierarchyStoreState {
  version: number;
  accounts: Record<string, AdminHierarchyRecord>;
  auditLogs: AdminHierarchyAuditLog[];
  updatedAtMs: number;
}

const ALL_MODULES = [
  'overview',
  'users',
  'chats',
  'groups',
  'communities',
  'stories',
  'videos',
  'features',
  'notifications_admin',
  'plan_payments',
  'nexus_bank_admin',
  'games_admin',
  'security_center',
  'firebase_status',
  'firebase_control_center',
  'support_inbox',
  'backups',
  'maintenance',
];

export const MAIN_SUPER_ADMIN_PERMISSIONS: AdminAuthorityPermissions = {
  canManageUsers: true,
  canManagePayments: true,
  canManageFeatures: true,
  canManageSettings: true,
  canManageNotifications: true,
  canManageGames: true,
  canManageFirebase: true,
  canManageAdmins: true,
  assignedModules: [...ALL_MODULES],
  assignedFirebaseProjectIds: ['*'],
};

export const DEFAULT_VICE_SUPER_ADMIN_PERMISSIONS: AdminAuthorityPermissions = {
  canManageUsers: true,
  canManagePayments: true,
  canManageFeatures: true,
  canManageSettings: true,
  canManageNotifications: true,
  canManageGames: true,
  canManageFirebase: false, // Must be explicitly granted by Main Super Admin
  canManageAdmins: true,
  assignedModules: [...ALL_MODULES],
  assignedFirebaseProjectIds: [],
};

export const DEFAULT_ADMIN_PERMISSIONS: AdminAuthorityPermissions = {
  canManageUsers: true,
  canManagePayments: false,
  canManageFeatures: false,
  canManageSettings: false,
  canManageNotifications: true,
  canManageGames: false,
  canManageFirebase: false,
  canManageAdmins: false,
  assignedModules: ['overview', 'users', 'reports', 'support_inbox'],
  assignedFirebaseProjectIds: [],
};

const EPHEMERAL_MASTER_SEED = crypto.randomBytes(32).toString('hex');
let cachedMasterKey: Buffer | null = null;
let storeCache: HierarchyStoreState | null = null;

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;
  const envSecret =
    (process.env.MULTI_FIREBASE_MASTER_KEY ||
      process.env.AI_MASTER_KEY ||
      process.env.SESSION_SECRET ||
      '').trim();
  if (envSecret.length >= 16) {
    cachedMasterKey = crypto.createHash('sha256').update(`nexus-hierarchy:${envSecret}`).digest();
    return cachedMasterKey;
  }
  const keyFile = getServerDataFilePath('.admin-hierarchy-master-key', __dirname);
  try {
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        cachedMasterKey = Buffer.from(hex, 'hex');
        return cachedMasterKey;
      }
    }
    const created = crypto.createHash('sha256').update(`nexus-hierarchy:${EPHEMERAL_MASTER_SEED}`).digest();
    fs.writeFileSync(keyFile, created.toString('hex'), { mode: 0o600 });
    cachedMasterKey = created;
    return cachedMasterKey;
  } catch {
    cachedMasterKey = crypto.createHash('sha256').update(`nexus-hierarchy:${EPHEMERAL_MASTER_SEED}`).digest();
    return cachedMasterKey;
  }
}

function encryptText(plain: string): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptText(payload: string): string | null {
  try {
    const parsed = JSON.parse(payload) as { iv: string; tag: string; data: string };
    const key = getMasterKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(parsed.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(parsed.data, 'base64')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

function getStorePath(): string {
  return getServerDataFilePath('nexus-admin-hierarchy.enc.json', __dirname);
}

function normalizePermissions(
  level: AdminAuthorityLevel,
  raw?: Partial<AdminAuthorityPermissions> | null
): AdminAuthorityPermissions {
  if (level === 'main_super_admin') {
    return {
      ...MAIN_SUPER_ADMIN_PERMISSIONS,
      assignedModules: [...ALL_MODULES],
      assignedFirebaseProjectIds: ['*'],
    };
  }
  const base =
    level === 'vice_super_admin'
      ? DEFAULT_VICE_SUPER_ADMIN_PERMISSIONS
      : DEFAULT_ADMIN_PERMISSIONS;
  const r = raw || {};
  return {
    canManageUsers: typeof r.canManageUsers === 'boolean' ? r.canManageUsers : base.canManageUsers,
    canManagePayments:
      typeof r.canManagePayments === 'boolean' ? r.canManagePayments : base.canManagePayments,
    canManageFeatures:
      typeof r.canManageFeatures === 'boolean' ? r.canManageFeatures : base.canManageFeatures,
    canManageSettings:
      typeof r.canManageSettings === 'boolean' ? r.canManageSettings : base.canManageSettings,
    canManageNotifications:
      typeof r.canManageNotifications === 'boolean'
        ? r.canManageNotifications
        : base.canManageNotifications,
    canManageGames: typeof r.canManageGames === 'boolean' ? r.canManageGames : base.canManageGames,
    canManageFirebase:
      typeof r.canManageFirebase === 'boolean' ? r.canManageFirebase : base.canManageFirebase,
    canManageAdmins:
      level === 'admin'
        ? false // Standard Level 3 Admins can never appoint/modify Admins
        : typeof r.canManageAdmins === 'boolean'
          ? r.canManageAdmins
          : base.canManageAdmins,
    assignedModules: Array.isArray(r.assignedModules)
      ? Array.from(
          new Set(
            r.assignedModules
              .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
              .map((m) => m.trim().slice(0, 64))
          )
        ).slice(0, 64)
      : [...base.assignedModules],
    assignedFirebaseProjectIds: Array.isArray(r.assignedFirebaseProjectIds)
      ? Array.from(
          new Set(
            r.assignedFirebaseProjectIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim().slice(0, 80))
          )
        ).slice(0, 32)
      : [...base.assignedFirebaseProjectIds],
  };
}

function makeBootstrappedMainSuperAdmin(uid = 'primary_owner', email = 'ankoncosta65@gmail.com', displayName = 'Main Super Admin'): AdminHierarchyRecord {
  const cleanEmail = email.trim().toLowerCase();
  const now = Date.now();
  return {
    uid,
    email: cleanEmail,
    displayName: displayName.trim().slice(0, 80) || 'Main Super Admin',
    level: 'main_super_admin',
    subRole: 'general',
    active: true,
    protectedOwner: true,
    permissions: normalizePermissions('main_super_admin'),
    appointedByUid: uid,
    appointedByEmail: cleanEmail,
    createdAtMs: now,
    updatedAtMs: now,
    lastVerifiedAtMs: now,
    claimsSynced: false,
    claimsSyncDetail: 'Primary email verification enforced server-side & in Firestore rules',
    note: 'Immutable Level 1 Primary Owner',
  };
}

export function loadHierarchyStore(): HierarchyStoreState {
  if (storeCache) return storeCache;
  const storeFile = getStorePath();
  let parsed: HierarchyStoreState | null = null;
  try {
    if (fs.existsSync(storeFile)) {
      const raw = fs.readFileSync(storeFile, 'utf8');
      const dec = decryptText(raw);
      if (dec) {
        const obj = JSON.parse(dec) as Partial<HierarchyStoreState>;
        if (obj && typeof obj === 'object' && obj.accounts) {
          parsed = {
            version: Number(obj.version) || 1,
            accounts: obj.accounts,
            auditLogs: Array.isArray(obj.auditLogs) ? obj.auditLogs : [],
            updatedAtMs: Number(obj.updatedAtMs) || Date.now(),
          };
        }
      }
    }
  } catch {
    parsed = null;
  }

  if (!parsed) {
    const accounts: Record<string, AdminHierarchyRecord> = {};
    for (const email of PRIMARY_MAIN_SUPER_ADMIN_EMAILS) {
      const key = `email:${email}`;
      accounts[key] = makeBootstrappedMainSuperAdmin(key, email, 'Main Super Admin');
    }
    parsed = {
      version: 1,
      accounts,
      auditLogs: [],
      updatedAtMs: Date.now(),
    };
  }
  storeCache = parsed;
  return storeCache;
}

export function saveHierarchyStore(state: HierarchyStoreState): void {
  state.updatedAtMs = Date.now();
  storeCache = state;
  try {
    fs.writeFileSync(getStorePath(), encryptText(JSON.stringify(state)), { mode: 0o600 });
  } catch {
    // Non-fatal in read-only/serverless temp environments; storeCache remains warm per instance
  }
}

export function resetHierarchyStoreForTests(): void {
  storeCache = null;
  try {
    const p = getStorePath();
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // ignore
  }
}

export function appendHierarchyAuditLog(
  state: HierarchyStoreState,
  input: Omit<AdminHierarchyAuditLog, 'id' | 'timestampMs' | 'prevHash' | 'entryHash'>
): AdminHierarchyAuditLog {
  const prevHash = state.auditLogs[0]?.entryHash || 'GENESIS_NEXUS_HIERARCHY_V1';
  const timestampMs = Date.now();
  const id = `ahl_${timestampMs}_${crypto.randomBytes(4).toString('hex')}`;
  const hashSource = JSON.stringify({
    id,
    timestampMs,
    prevHash,
    action: input.action,
    actorUid: input.actorUid,
    actorEmail: input.actorEmail,
    actorLevel: input.actorLevel,
    targetUid: input.targetUid,
    targetEmail: input.targetEmail,
    previousLevel: input.previousLevel || null,
    newLevel: input.newLevel || null,
    summary: input.summary,
  });
  const entryHash = crypto.createHash('sha256').update(hashSource).digest('hex');
  const entry: AdminHierarchyAuditLog = {
    ...input,
    id,
    timestampMs,
    prevHash,
    entryHash,
  };
  state.auditLogs = [entry, ...state.auditLogs].slice(0, 500);
  return entry;
}

function getClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff)
    ? xff[0]
    : typeof xff === 'string'
      ? xff.split(',')[0].trim()
      : req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
}

function extractBearer(req: express.Request): string {
  const h = req.headers.authorization;
  if (typeof h !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m?.[1]?.trim() || '';
}

function getFirestoreDocsBase(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

function toFsValue(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((item) => toFsValue(item)) } };
  }
  if (typeof v === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      fields[k] = toFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function fromFsValue(v: Record<string, unknown> | undefined): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: Record<string, unknown>[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(fromFsValue) : [];
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined)?.fields;
    if (!fields) return {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFsValue(fv);
    }
    return out;
  }
  return undefined;
}

async function mirrorHierarchyAccountToFirestore(
  rec: AdminHierarchyRecord,
  idToken: string
): Promise<void> {
  if (!rec.uid || rec.uid.startsWith('email:')) return;
  const base = getFirestoreDocsBase();
  const payload = {
    fields: {
      uid: toFsValue(rec.uid),
      email: toFsValue(rec.email),
      displayName: toFsValue(rec.displayName),
      level: toFsValue(rec.level),
      subRole: toFsValue(rec.subRole),
      active: toFsValue(rec.active),
      protectedOwner: toFsValue(rec.protectedOwner),
      permissions: toFsValue(rec.permissions),
      appointedByUid: toFsValue(rec.appointedByUid),
      appointedByEmail: toFsValue(rec.appointedByEmail),
      createdAtMs: toFsValue(rec.createdAtMs),
      updatedAtMs: toFsValue(rec.updatedAtMs),
      claimsSynced: toFsValue(rec.claimsSynced),
    },
  };
  await fetch(`${base}/admin_hierarchy_accounts/${encodeURIComponent(rec.uid)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  }).catch(() => {});

  // Also mirror to legacy admins/{uid} & admin_email_grants/{emailHash} so existing Firestore rules accept the admin seamlessly
  if (rec.active) {
    const legacyRole =
      rec.level === 'main_super_admin'
        ? 'super_admin'
        : rec.subRole === 'support' || rec.subRole === 'analyst'
          ? rec.subRole
          : 'moderator';
    await fetch(`${base}/admins/${encodeURIComponent(rec.uid)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          uid: toFsValue(rec.uid),
          email: toFsValue(rec.email),
          displayName: toFsValue(rec.displayName),
          role: toFsValue(legacyRole),
          active: toFsValue(true),
          addedByUid: toFsValue(rec.appointedByUid || rec.uid),
          hierarchyLevel: toFsValue(rec.level),
          updatedAtMs: toFsValue(rec.updatedAtMs),
        },
      }),
    }).catch(() => {});
  } else {
    await fetch(`${base}/admins/${encodeURIComponent(rec.uid)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    }).catch(() => {});
  }
}

async function mirrorAuditLogToFirestore(
  entry: AdminHierarchyAuditLog,
  idToken: string
): Promise<void> {
  const base = getFirestoreDocsBase();
  await fetch(`${base}/admin_hierarchy_audit_logs/${encodeURIComponent(entry.id)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        id: toFsValue(entry.id),
        timestampMs: toFsValue(entry.timestampMs),
        action: toFsValue(entry.action),
        category: toFsValue(entry.category),
        actorUid: toFsValue(entry.actorUid),
        actorEmail: toFsValue(entry.actorEmail),
        actorLevel: toFsValue(entry.actorLevel),
        targetUid: toFsValue(entry.targetUid),
        targetEmail: toFsValue(entry.targetEmail),
        previousLevel: toFsValue(entry.previousLevel || ''),
        newLevel: toFsValue(entry.newLevel || ''),
        summary: toFsValue(entry.summary),
        prevHash: toFsValue(entry.prevHash),
        entryHash: toFsValue(entry.entryHash),
      },
    }),
  }).catch(() => {});
}

async function attemptSyncFirebaseCustomClaims(
  uid: string,
  level: AdminAuthorityLevel | null,
  active: boolean
): Promise<{ synced: boolean; detail: string }> {
  if (!uid || uid.startsWith('email:')) {
    return { synced: false, detail: 'Awaiting target UID sign-in before Firebase Auth claims sync.' };
  }
  const creds = readServiceAccountCredentials();
  if (!creds) {
    return {
      synced: false,
      detail: 'Enforced via verified token + encrypted server hierarchy store + Firestore rules (no IAM Service Account key configured for Auth custom claims).',
    };
  }
  try {
    const now = Math.floor(Date.now() / 1000);
    const b64u = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const unsigned = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u({
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/identitytoolkit',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(creds.privateKey, 'base64url')}`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type-jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
    });
    if (!tokenRes.ok) {
      return { synced: false, detail: `Service account token unavailable (HTTP ${tokenRes.status}).` };
    }
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return { synced: false, detail: 'Empty access token from OAuth.' };
    }

    const cfg = readFirebaseAppletConfig(__dirname);
    const customAttributes = active && level
      ? JSON.stringify({ nexusAdmin: true, nexusLevel: level })
      : JSON.stringify({ nexusAdmin: false, nexusLevel: null });
    const claimRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/accounts:update`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          localId: uid,
          customAttributes,
        }),
      }
    );
    if (!claimRes.ok) {
      return {
        synced: false,
        detail: `IdentityToolkit claim sync returned HTTP ${claimRes.status} (server store & rules remain authoritative).`,
      };
    }
    return { synced: true, detail: `Firebase Auth Custom Claims synced (${active ? level : 'revoked'}).` };
  } catch (err) {
    return {
      synced: false,
      detail: err instanceof Error ? err.message : 'Custom claim sync skipped cleanly.',
    };
  }
}

function findAccountRecord(
  state: HierarchyStoreState,
  uid: string,
  email?: string
): AdminHierarchyRecord | null {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (uid && state.accounts[uid]) return state.accounts[uid];
  if (cleanEmail) {
    for (const rec of Object.values(state.accounts)) {
      if (rec.email.toLowerCase() === cleanEmail) return rec;
    }
  }
  return null;
}

export async function resolveCallerAdminHierarchy(
  uid: string,
  email: string | undefined,
  idToken?: string,
  emailVerified = true
): Promise<AdminHierarchyRecord | null> {
  const cleanEmail = (email || '').trim().toLowerCase();
  const state = loadHierarchyStore();

  // Primary Main Super Admin is resolved only for verified email addresses (never unverified email strings)
  // and independently of the Firebase project owner's Gmail account.
  if (emailVerified && cleanEmail && PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(cleanEmail)) {
    const existing = findAccountRecord(state, uid, cleanEmail);
    const placeholderKey = `email:${cleanEmail}`;
    const record: AdminHierarchyRecord = {
      ...(existing || makeBootstrappedMainSuperAdmin(uid, cleanEmail, 'Main Super Admin')),
      uid: uid || existing?.uid || placeholderKey,
      email: cleanEmail,
      level: 'main_super_admin',
      active: true,
      protectedOwner: true,
      permissions: normalizePermissions('main_super_admin'),
      lastVerifiedAtMs: Date.now(),
    };
    if (uid && state.accounts[placeholderKey]) {
      delete state.accounts[placeholderKey];
    }
    state.accounts[record.uid] = record;
    saveHierarchyStore(state);
    return record;
  }

  let rec = findAccountRecord(state, uid, emailVerified ? cleanEmail : undefined);

  // If caller was pending by email and now presents verified uid, promote key to uid
  if (rec && rec.uid.startsWith('email:') && uid) {
    const oldKey = rec.uid;
    rec = {
      ...rec,
      uid,
      lastVerifiedAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    delete state.accounts[oldKey];
    state.accounts[uid] = rec;
    saveHierarchyStore(state);
  }

  // Fallback: check Firestore admin_hierarchy_accounts/{uid} or legacy admins/{uid}
  if (!rec && uid && idToken) {
    const base = getFirestoreDocsBase();
    try {
      const hRes = await fetch(`${base}/admin_hierarchy_accounts/${encodeURIComponent(uid)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (hRes.ok) {
        const docJson = (await hRes.json()) as { fields?: Record<string, Record<string, unknown>> };
        const f = docJson.fields;
        if (f && fromFsValue(f.active) === true) {
          const levelRaw = String(fromFsValue(f.level) || 'admin');
          const level: AdminAuthorityLevel =
            levelRaw === 'vice_super_admin' ? 'vice_super_admin' : 'admin';
          rec = {
            uid,
            email: String(fromFsValue(f.email) || cleanEmail),
            displayName: String(fromFsValue(f.displayName) || 'Administrator'),
            level,
            subRole: (String(fromFsValue(f.subRole) || 'general') as AdminSubRole) || 'general',
            active: true,
            protectedOwner: false,
            permissions: normalizePermissions(
              level,
              fromFsValue(f.permissions) as Partial<AdminAuthorityPermissions> | undefined
            ),
            appointedByUid: String(fromFsValue(f.appointedByUid) || ''),
            appointedByEmail: String(fromFsValue(f.appointedByEmail) || ''),
            createdAtMs: Number(fromFsValue(f.createdAtMs) || Date.now()),
            updatedAtMs: Number(fromFsValue(f.updatedAtMs) || Date.now()),
            lastVerifiedAtMs: Date.now(),
            claimsSynced: Boolean(fromFsValue(f.claimsSynced)),
            claimsSyncDetail: 'Synced from Firestore hierarchy document',
          };
          state.accounts[uid] = rec;
          saveHierarchyStore(state);
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  if (!rec || !rec.active) return null;
  return rec;
}

export async function isHierarchyAuthorizedForFeature(
  uid: string,
  email: string | undefined,
  idToken: string,
  check?: (authority: AdminHierarchyRecord) => boolean
): Promise<boolean> {
  const authority = await resolveCallerAdminHierarchy(uid, email, idToken);
  if (!authority || !authority.active) return false;
  if (authority.level === 'main_super_admin') return true;
  if (!check) return true;
  return check(authority);
}

// ============================================================================
// PURE HIERARCHY AUTHORIZATION VALIDATORS (EXPORTED FOR UNIT TESTS)
// ============================================================================
export function evaluateAppointOrModifyPermission(params: {
  actor: AdminHierarchyRecord;
  targetEmail: string;
  targetExisting?: AdminHierarchyRecord | null;
  requestedLevel: AdminAuthorityLevel;
}): { allowed: boolean; reason?: string } {
  const { actor, targetEmail, targetExisting, requestedLevel } = params;
  const cleanTargetEmail = targetEmail.trim().toLowerCase();

  if (!actor.active) {
    return { allowed: false, reason: 'Your admin authority is suspended or inactive.' };
  }

  // Nobody can EVER demote, revoke, suspend, or replace Primary Main Super Admin
  if (
    PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(cleanTargetEmail) ||
    targetExisting?.level === 'main_super_admin' ||
    targetExisting?.protectedOwner
  ) {
    if (actor.uid !== targetExisting?.uid || requestedLevel !== 'main_super_admin') {
      return {
        allowed: false,
        reason:
          'Main Super Admin is permanently protected and cannot be modified, demoted, replaced, or removed by any account.',
      };
    }
  }

  // Nobody except Main Super Admin (for themselves only) can hold or grant main_super_admin
  if (requestedLevel === 'main_super_admin') {
    return {
      allowed: false,
      reason: 'Main Super Admin level is reserved exclusively for the verified Primary Owner.',
    };
  }

  if (actor.level === 'admin') {
    return {
      allowed: false,
      reason: 'Standard Admins cannot appoint, promote, demote, or modify other Admins.',
    };
  }

  if (actor.level === 'vice_super_admin') {
    if (!actor.permissions.canManageAdmins) {
      return {
        allowed: false,
        reason: 'Vice Super Admin does not have permission to manage Admin accounts.',
      };
    }
    if (requestedLevel === 'vice_super_admin' || targetExisting?.level === 'vice_super_admin') {
      return {
        allowed: false,
        reason:
          'Vice Super Admin cannot appoint another Vice Super Admin or modify Vice Super Admin status.',
      };
    }
    if (actor.uid === targetExisting?.uid) {
      return {
        allowed: false,
        reason: 'Self-modification of authority level is blocked to prevent privilege escalation.',
      };
    }
    return { allowed: true };
  }

  // actor.level === 'main_super_admin'
  return { allowed: true };
}

export function evaluateRevokePermission(params: {
  actor: AdminHierarchyRecord;
  target: AdminHierarchyRecord;
}): { allowed: boolean; reason?: string } {
  const { actor, target } = params;
  if (!actor.active) {
    return { allowed: false, reason: 'Inactive admin account cannot perform revocations.' };
  }
  if (
    target.level === 'main_super_admin' ||
    target.protectedOwner ||
    PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(target.email.toLowerCase())
  ) {
    return {
      allowed: false,
      reason: 'Main Super Admin cannot be removed, suspended, or demoted by any account.',
    };
  }
  if (actor.level === 'admin') {
    return { allowed: false, reason: 'Level 3 Admins cannot revoke admin accounts.' };
  }
  if (actor.level === 'vice_super_admin') {
    if (!actor.permissions.canManageAdmins) {
      return { allowed: false, reason: 'Your Vice Super Admin account lacks Admin management permission.' };
    }
    if (target.level !== 'admin') {
      return {
        allowed: false,
        reason: 'Vice Super Admin can only revoke Level 3 Admins — never Main Super Admin or Vice Super Admin.',
      };
    }
  }
  return { allowed: true };
}

export function clampChildPermissions(
  actor: AdminHierarchyRecord,
  requestedLevel: 'vice_super_admin' | 'admin',
  requested: Partial<AdminAuthorityPermissions> | undefined
): AdminAuthorityPermissions {
  const normalized = normalizePermissions(requestedLevel, requested);
  if (actor.level === 'main_super_admin') {
    return normalized;
  }
  // Vice Super Admin cannot grant privileges higher than their own
  return {
    canManageUsers: actor.permissions.canManageUsers && normalized.canManageUsers,
    canManagePayments: actor.permissions.canManagePayments && normalized.canManagePayments,
    canManageFeatures: actor.permissions.canManageFeatures && normalized.canManageFeatures,
    canManageSettings: actor.permissions.canManageSettings && normalized.canManageSettings,
    canManageNotifications:
      actor.permissions.canManageNotifications && normalized.canManageNotifications,
    canManageGames: actor.permissions.canManageGames && normalized.canManageGames,
    canManageFirebase: actor.permissions.canManageFirebase && normalized.canManageFirebase,
    canManageAdmins: false,
    assignedModules: normalized.assignedModules.filter((m) =>
      actor.permissions.assignedModules.includes(m)
    ),
    assignedFirebaseProjectIds: actor.permissions.assignedFirebaseProjectIds.includes('*')
      ? normalized.assignedFirebaseProjectIds
      : normalized.assignedFirebaseProjectIds.filter((pid) =>
          actor.permissions.assignedFirebaseProjectIds.includes(pid)
        ),
  };
}

// ============================================================================
// EXPRESS ROUTE REGISTRATION
// ============================================================================
export function registerAdminHierarchyRoutes(app: express.Express): void {
  const requireAdminCaller = async (req: express.Request, res: express.Response) => {
    const idToken = extractBearer(req);
    const verified = await verifyFirebaseBearerToken(idToken);
    if (!verified || !verified.uid) {
      res.status(401).json({ ok: false, error: 'Valid Firebase authentication token required.' });
      return null;
    }
    if (!verified.emailVerified) {
      res.status(403).json({ ok: false, error: 'Verified email account required for Admin Hierarchy access.' });
      return null;
    }
    const authority = await resolveCallerAdminHierarchy(verified.uid, verified.email, idToken);
    if (!authority || !authority.active) {
      res.status(403).json({ ok: false, error: 'Forbidden: account does not hold active Admin authority.' });
      return null;
    }
    return { verified, idToken, authority };
  };

  app.get('/api/admin-hierarchy/me', async (req, res) => {
    try {
      const ctx = await requireAdminCaller(req, res);
      if (!ctx) return;
      res.json({ ok: true, authority: ctx.authority });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to resolve admin authority.' });
    }
  });

  app.get('/api/admin-hierarchy/overview', async (req, res) => {
    try {
      const ctx = await requireAdminCaller(req, res);
      if (!ctx) return;
      const state = loadHierarchyStore();
      const allAccounts = Object.values(state.accounts).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      const mainSuperAdmins = allAccounts.filter((a) => a.level === 'main_super_admin');
      const viceSuperAdmins = allAccounts.filter((a) => a.level === 'vice_super_admin' && a.active);
      const admins = allAccounts.filter((a) => a.level === 'admin');
      const roleHistory = state.auditLogs.filter((l) => l.category === 'role_history').slice(0, 120);
      const securityLogs = state.auditLogs.slice(0, 120);

      res.json({
        ok: true,
        caller: ctx.authority,
        mainSuperAdmins,
        viceSuperAdmins,
        admins,
        roleHistory,
        securityLogs,
        availableModules: ALL_MODULES,
        safeguards: {
          mainSuperAdminImmutable: true,
          viceSuperAdminMaxCount: 1,
          viceCannotCreateVice: true,
          adminCannotEscalatePrivileges: true,
          immutableHashChainedAuditLogs: true,
          appRoleVsCloudIamNote:
            'NEXUS Hierarchy roles strictly govern app Admin Panel & workload routing access inside NEXUS CHAT PRO. Google Cloud Console Billing / IAM / Firebase Project Ownership remain managed separately inside Google Cloud IAM.',
        },
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to load hierarchy overview.' });
    }
  });

  app.post('/api/admin-hierarchy/appoint', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const ctx = await requireAdminCaller(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as {
        targetUid?: string;
        email?: string;
        displayName?: string;
        level?: AdminAuthorityLevel;
        subRole?: AdminSubRole;
        permissions?: Partial<AdminAuthorityPermissions>;
        note?: string;
        confirmed?: boolean;
      };

      const targetEmail = String(body.email || '').trim().toLowerCase();
      const targetUid = String(body.targetUid || '').trim();
      const requestedLevel: AdminAuthorityLevel =
        body.level === 'vice_super_admin'
          ? 'vice_super_admin'
          : body.level === 'main_super_admin'
            ? 'main_super_admin'
            : 'admin';

      if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
        res.status(400).json({ ok: false, error: 'Valid Google/email address is required.' });
        return;
      }
      if (!body.confirmed) {
        res.status(400).json({ ok: false, error: 'Explicit confirmation required before assigning admin authority.' });
        return;
      }

      const state = loadHierarchyStore();
      const existing = findAccountRecord(state, targetUid, targetEmail);
      const check = evaluateAppointOrModifyPermission({
        actor: ctx.authority,
        targetEmail,
        targetExisting: existing,
        requestedLevel,
      });

      if (!check.allowed) {
        const log = appendHierarchyAuditLog(state, {
          action: 'blocked_escalation_attempt',
          category: 'security_log',
          actorUid: ctx.authority.uid,
          actorEmail: ctx.authority.email,
          actorLevel: ctx.authority.level,
          targetUid: targetUid || existing?.uid || `email:${targetEmail}`,
          targetEmail,
          previousLevel: existing?.level || 'user',
          newLevel: requestedLevel,
          summary: `Blocked: ${check.reason}`,
          sourceIp: ip,
        });
        saveHierarchyStore(state);
        void mirrorAuditLogToFirestore(log, ctx.idToken);
        res.status(403).json({ ok: false, error: check.reason });
        return;
      }

      // Enforce single active Vice Super Admin unless replacing explicitly
      if (requestedLevel === 'vice_super_admin') {
        const existingVice = Object.values(state.accounts).find(
          (a) =>
            a.level === 'vice_super_admin' &&
            a.active &&
            a.email.toLowerCase() !== targetEmail
        );
        if (existingVice) {
          existingVice.active = false;
          existingVice.level = 'admin';
          existingVice.updatedAtMs = Date.now();
          existingVice.permissions = normalizePermissions('admin', DEFAULT_ADMIN_PERMISSIONS);
          appendHierarchyAuditLog(state, {
            action: 'demote_admin',
            category: 'role_history',
            actorUid: ctx.authority.uid,
            actorEmail: ctx.authority.email,
            actorLevel: ctx.authority.level,
            targetUid: existingVice.uid,
            targetEmail: existingVice.email,
            previousLevel: 'vice_super_admin',
            newLevel: 'admin',
            summary: `Previous Vice Super Admin (${existingVice.email}) deactivated and transitioned to Admin upon new Vice Super Admin appointment.`,
            sourceIp: ip,
          });
          void mirrorHierarchyAccountToFirestore(existingVice, ctx.idToken);
        }
      }

      const resolvedUid = targetUid || (existing && !existing.uid.startsWith('email:') ? existing.uid : '') || `email:${targetEmail}`;
      const now = Date.now();
      const clampedPerms = clampChildPermissions(ctx.authority, requestedLevel as 'vice_super_admin' | 'admin', body.permissions);
      const claimSync = await attemptSyncFirebaseCustomClaims(resolvedUid, requestedLevel, true);

      const nextRecord: AdminHierarchyRecord = {
        uid: resolvedUid,
        email: targetEmail,
        displayName:
          String(body.displayName || existing?.displayName || targetEmail.split('@')[0]).trim().slice(0, 80) ||
          'Administrator',
        level: requestedLevel,
        subRole:
          requestedLevel === 'vice_super_admin'
            ? 'general'
            : (body.subRole || existing?.subRole || 'general'),
        active: true,
        protectedOwner: false,
        permissions: clampedPerms,
        appointedByUid: ctx.authority.uid,
        appointedByEmail: ctx.authority.email,
        createdAtMs: existing?.createdAtMs || now,
        updatedAtMs: now,
        lastVerifiedAtMs: existing?.lastVerifiedAtMs || now,
        claimsSynced: claimSync.synced,
        claimsSyncDetail: claimSync.detail,
        note: body.note ? String(body.note).trim().slice(0, 180) : existing?.note,
      };

      if (existing && existing.uid !== resolvedUid) {
        delete state.accounts[existing.uid];
      }
      state.accounts[resolvedUid] = nextRecord;

      const action: AdminHierarchyAuditLog['action'] =
        requestedLevel === 'vice_super_admin'
          ? 'appoint_vice_super_admin'
          : existing
            ? 'promote_admin'
            : 'appoint_admin';

      const auditEntry = appendHierarchyAuditLog(state, {
        action,
        category: 'role_history',
        actorUid: ctx.authority.uid,
        actorEmail: ctx.authority.email,
        actorLevel: ctx.authority.level,
        targetUid: resolvedUid,
        targetEmail,
        previousLevel: existing?.level || 'user',
        newLevel: requestedLevel,
        summary: `${ctx.authority.email} assigned ${targetEmail} as ${requestedLevel.replace(/_/g, ' ')}`,
        sourceIp: ip,
      });

      saveHierarchyStore(state);
      await Promise.all([
        mirrorHierarchyAccountToFirestore(nextRecord, ctx.idToken),
        mirrorAuditLogToFirestore(auditEntry, ctx.idToken),
      ]);

      res.json({ ok: true, account: nextRecord, auditLog: auditEntry });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to appoint admin.' });
    }
  });

  app.post('/api/admin-hierarchy/permissions', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const ctx = await requireAdminCaller(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as {
        targetUid?: string;
        permissions?: Partial<AdminAuthorityPermissions>;
        subRole?: AdminSubRole;
        confirmed?: boolean;
      };
      const targetUid = String(body.targetUid || '').trim();
      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'Target admin UID/key is required.' });
        return;
      }
      if (!body.confirmed) {
        res.status(400).json({ ok: false, error: 'Explicit confirmation required before updating admin permissions.' });
        return;
      }

      const state = loadHierarchyStore();
      const target = state.accounts[targetUid];
      if (!target) {
        res.status(404).json({ ok: false, error: 'Admin account not found in hierarchy.' });
        return;
      }

      if (
        target.level === 'main_super_admin' ||
        target.protectedOwner ||
        PRIMARY_MAIN_SUPER_ADMIN_EMAILS.has(target.email.toLowerCase())
      ) {
        const log = appendHierarchyAuditLog(state, {
          action: 'blocked_escalation_attempt',
          category: 'security_log',
          actorUid: ctx.authority.uid,
          actorEmail: ctx.authority.email,
          actorLevel: ctx.authority.level,
          targetUid: target.uid,
          targetEmail: target.email,
          summary: 'Blocked attempt to modify Main Super Admin permissions.',
          sourceIp: ip,
        });
        saveHierarchyStore(state);
        void mirrorAuditLogToFirestore(log, ctx.idToken);
        res.status(403).json({
          ok: false,
          error: 'Main Super Admin permissions are locked and cannot be reduced or modified.',
        });
        return;
      }

      const check = evaluateAppointOrModifyPermission({
        actor: ctx.authority,
        targetEmail: target.email,
        targetExisting: target,
        requestedLevel: target.level,
      });
      if (!check.allowed) {
        res.status(403).json({ ok: false, error: check.reason });
        return;
      }

      target.permissions = clampChildPermissions(ctx.authority, target.level as 'vice_super_admin' | 'admin', body.permissions);
      if (target.level === 'admin' && body.subRole) {
        target.subRole = body.subRole;
      }
      target.updatedAtMs = Date.now();
      state.accounts[target.uid] = target;

      const auditEntry = appendHierarchyAuditLog(state, {
        action: 'update_permissions',
        category: 'role_history',
        actorUid: ctx.authority.uid,
        actorEmail: ctx.authority.email,
        actorLevel: ctx.authority.level,
        targetUid: target.uid,
        targetEmail: target.email,
        previousLevel: target.level,
        newLevel: target.level,
        summary: `Updated granular permissions & Firebase assignment (${target.permissions.assignedFirebaseProjectIds.join(', ') || 'none'}) for ${target.email}.`,
        sourceIp: ip,
      });

      saveHierarchyStore(state);
      await Promise.all([
        mirrorHierarchyAccountToFirestore(target, ctx.idToken),
        mirrorAuditLogToFirestore(auditEntry, ctx.idToken),
      ]);

      res.json({ ok: true, account: target, auditLog: auditEntry });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to update permissions.' });
    }
  });

  app.post('/api/admin-hierarchy/revoke', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const ctx = await requireAdminCaller(req, res);
      if (!ctx) return;

      const body = (req.body || {}) as {
        targetUid?: string;
        confirmed?: boolean;
      };
      const targetUid = String(body.targetUid || '').trim();
      if (!targetUid || !body.confirmed) {
        res.status(400).json({ ok: false, error: 'Target UID and explicit confirmation are required.' });
        return;
      }

      const state = loadHierarchyStore();
      const target = state.accounts[targetUid];
      if (!target) {
        res.status(404).json({ ok: false, error: 'Target admin record not found.' });
        return;
      }

      const check = evaluateRevokePermission({ actor: ctx.authority, target });
      if (!check.allowed) {
        const log = appendHierarchyAuditLog(state, {
          action: 'blocked_escalation_attempt',
          category: 'security_log',
          actorUid: ctx.authority.uid,
          actorEmail: ctx.authority.email,
          actorLevel: ctx.authority.level,
          targetUid: target.uid,
          targetEmail: target.email,
          summary: `Blocked revoke/demote attempt: ${check.reason}`,
          sourceIp: ip,
        });
        saveHierarchyStore(state);
        void mirrorAuditLogToFirestore(log, ctx.idToken);
        res.status(403).json({ ok: false, error: check.reason });
        return;
      }

      const prevLevel = target.level;
      target.active = false;
      target.updatedAtMs = Date.now();
      const claimSync = await attemptSyncFirebaseCustomClaims(target.uid, null, false);
      target.claimsSynced = claimSync.synced;
      target.claimsSyncDetail = claimSync.detail;
      delete state.accounts[target.uid];

      const auditEntry = appendHierarchyAuditLog(state, {
        action: 'revoke_admin',
        category: 'role_history',
        actorUid: ctx.authority.uid,
        actorEmail: ctx.authority.email,
        actorLevel: ctx.authority.level,
        targetUid: target.uid,
        targetEmail: target.email,
        previousLevel: prevLevel,
        newLevel: 'user',
        summary: `${ctx.authority.email} revoked ${prevLevel.replace(/_/g, ' ')} access for ${target.email}.`,
        sourceIp: ip,
      });

      saveHierarchyStore(state);
      await Promise.all([
        mirrorHierarchyAccountToFirestore(target, ctx.idToken),
        mirrorAuditLogToFirestore(auditEntry, ctx.idToken),
      ]);

      res.json({ ok: true, revokedEmail: target.email, auditLog: auditEntry });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to revoke admin.' });
    }
  });

  app.get('/api/admin-hierarchy/audit-logs', async (req, res) => {
    try {
      const ctx = await requireAdminCaller(req, res);
      if (!ctx) return;
      const state = loadHierarchyStore();
      res.json({
        ok: true,
        auditLogs: state.auditLogs,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to read audit logs.' });
    }
  });
}
