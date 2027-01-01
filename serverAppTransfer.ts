import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

export interface OwnerFirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
  databaseURL?: string;
  measurementId?: string;
}

export type AppTransferStatus = 'default' | 'pending_transfer' | 'transferred';

export interface AppTransferHistoryEntry {
  id: string;
  action: 'initiated' | 'cancelled' | 'activated' | 'reverted';
  actorEmail: string;
  targetEmail?: string;
  projectId?: string;
  freshDataReset?: boolean;
  resetFilesCount?: number;
  backupFolder?: string;
  note?: string;
  atMs: number;
}

export interface AppTransferState {
  version: 1;
  status: AppTransferStatus;
  originalOwnerEmail?: string;
  initiatedByEmail?: string;
  initiatedAtMs?: number;
  pendingOwnerEmail?: string;
  pendingOwnerName?: string;
  transferNote?: string;
  transferTokenHash?: string;
  transferExpiresAtMs?: number;
  activeOwnerEmail?: string;
  activeOwnerName?: string;
  activeOwnerFirebaseConfig?: OwnerFirebaseWebConfig;
  transferredAtMs?: number;
  lastBackupFolder?: string;
  lastResetFilesCount?: number;
  history: AppTransferHistoryEntry[];
}

export interface AppTransferRouteDeps {
  verifyFirebaseBearerToken: (req: express.Request) => Promise<{
    uid: string;
    email?: string;
    emailVerified?: boolean;
    idToken: string;
  }>;
  isAuthorizedAdmin: (uid: string, email: string | undefined, idToken: string) => Promise<boolean>;
}

const DEFAULT_TRANSFER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Explicit allowlist of runtime JSON/data stores that hold app data.
 * Never includes project source/config files such as package.json, tsconfig.json,
 * firebase-applet-config.json, firebase.json, or metadata.json.
 */
const RESETTABLE_STORE_FILES: readonly string[] = [
  '.admin-category-hub.json',
  '.ai-admin-control-history.json',
  '.ai-friendship-store.json',
  '.ai-runtime-configs.json',
  '.ai360-config.json',
  '.ai360-moderation-state.json',
  '.ai360-store.json',
  '.bank-store.json',
  '.billing-store.json',
  '.checkout-store.json',
  '.doctor-alerts.json',
  '.doctor-backups.json',
  '.doctor-config.json',
  '.doctor-file-backups.json',
  '.doctor-repair-history.json',
  '.free-chat-errors.json',
  '.free-chat-nearby-telemetry.json',
  '.free-chat-usage.json',
  '.games-store.json',
  '.global-notifications-store.json',
  '.legal-security-store.json',
  '.marketplace-store.json',
  '.marketplace-protection-store.json',
  '.motion-studio-store.json',
  '.namedrop-store.json',
  '.nextgen-config.json',
  '.nextgen-errors.json',
  '.nextgen-usage.json',
  '.nexus-bank-store.json',
  '.nexus-billing-store.json',
  '.nexus-mail-store.json',
  '.nexus-payment-pro-store.json',
  '.nexus-quota-guard.json',
  '.notification-system-config.json',
  '.pet-universe-store.json',
  '.pet-xp-store.json',
  '.push-preferences.json',
  '.push-subscriptions.json',
  '.push-update-history.json',
  '.qr-user-tokens.json',
  '.scheduled-messages.json',
  '.streaks-store.json',
  '.support-center-stats.json',
  '.support-memory.json',
  '.update-center-stats.json',
  '.webauthn-index.json',
  'nexus-admin-hierarchy.enc.json',
  'nexus-multi-firebase.enc.json',
  'nexus_couriers_config.json',
];

function getStateFilePath(): string {
  const override = String(process.env.APP_TRANSFER_STATE_FILE || '').trim();
  if (override) return override;
  return getServerDataFilePath('.app-transfer-state.json', __dirname);
}

function getDataBaseDir(): string {
  const override = String(process.env.APP_TRANSFER_DATA_DIR || '').trim();
  if (override) return override;
  return path.dirname(getStateFilePath());
}

function createEmptyState(): AppTransferState {
  return {
    version: 1,
    status: 'default',
    history: [],
  };
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function safeHashEqual(expectedHex: string | undefined, providedToken: string): boolean {
  if (!expectedHex || !providedToken) return false;
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const actual = Buffer.from(hashToken(providedToken), 'hex');
    if (expected.length === 0 || expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function isValidEmail(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function maskEmail(email: string | undefined): string {
  if (!email) return '';
  const [local, domain] = email.split('@');
  if (!local || !domain) return '';
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function loadAppTransferState(): AppTransferState {
  const filePath = getStateFilePath();
  try {
    if (!fs.existsSync(filePath)) return createEmptyState();
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppTransferState>;
    const status: AppTransferStatus =
      parsed.status === 'pending_transfer' || parsed.status === 'transferred'
        ? parsed.status
        : 'default';
    return {
      version: 1,
      status,
      originalOwnerEmail: typeof parsed.originalOwnerEmail === 'string' ? parsed.originalOwnerEmail : undefined,
      initiatedByEmail: typeof parsed.initiatedByEmail === 'string' ? parsed.initiatedByEmail : undefined,
      initiatedAtMs: typeof parsed.initiatedAtMs === 'number' ? parsed.initiatedAtMs : undefined,
      pendingOwnerEmail: typeof parsed.pendingOwnerEmail === 'string' ? parsed.pendingOwnerEmail : undefined,
      pendingOwnerName: typeof parsed.pendingOwnerName === 'string' ? parsed.pendingOwnerName : undefined,
      transferNote: typeof parsed.transferNote === 'string' ? parsed.transferNote : undefined,
      transferTokenHash: typeof parsed.transferTokenHash === 'string' ? parsed.transferTokenHash : undefined,
      transferExpiresAtMs: typeof parsed.transferExpiresAtMs === 'number' ? parsed.transferExpiresAtMs : undefined,
      activeOwnerEmail: typeof parsed.activeOwnerEmail === 'string' ? parsed.activeOwnerEmail : undefined,
      activeOwnerName: typeof parsed.activeOwnerName === 'string' ? parsed.activeOwnerName : undefined,
      activeOwnerFirebaseConfig:
        parsed.activeOwnerFirebaseConfig && typeof parsed.activeOwnerFirebaseConfig === 'object'
          ? parsed.activeOwnerFirebaseConfig
          : undefined,
      transferredAtMs: typeof parsed.transferredAtMs === 'number' ? parsed.transferredAtMs : undefined,
      lastBackupFolder: typeof parsed.lastBackupFolder === 'string' ? parsed.lastBackupFolder : undefined,
      lastResetFilesCount: typeof parsed.lastResetFilesCount === 'number' ? parsed.lastResetFilesCount : undefined,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 50) : [],
    };
  } catch {
    return createEmptyState();
  }
}

function saveAppTransferState(state: AppTransferState): void {
  const filePath = getStateFilePath();
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const trimmed: AppTransferState = {
    ...state,
    version: 1,
    history: Array.isArray(state.history) ? state.history.slice(0, 50) : [],
  };
  fs.writeFileSync(tmpPath, JSON.stringify(trimmed, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function sanitizeForAdmin(state: AppTransferState) {
  return {
    version: state.version,
    status: state.status,
    originalOwnerEmail: state.originalOwnerEmail || null,
    initiatedByEmail: state.initiatedByEmail || null,
    initiatedAtMs: state.initiatedAtMs || null,
    pendingOwnerEmail: state.pendingOwnerEmail || null,
    pendingOwnerName: state.pendingOwnerName || null,
    transferNote: state.transferNote || null,
    transferExpiresAtMs: state.transferExpiresAtMs || null,
    hasPendingClaimToken: Boolean(state.transferTokenHash),
    activeOwnerEmail: state.activeOwnerEmail || null,
    activeOwnerName: state.activeOwnerName || null,
    activeOwnerFirebaseConfig: state.activeOwnerFirebaseConfig || null,
    transferredAtMs: state.transferredAtMs || null,
    lastBackupFolder: state.lastBackupFolder || null,
    lastResetFilesCount: state.lastResetFilesCount ?? 0,
    history: state.history || [],
  };
}

export function getActiveTransferredOwnerEmail(): string | null {
  const state = loadAppTransferState();
  if (state.status === 'transferred' && state.activeOwnerEmail) {
    return state.activeOwnerEmail.trim().toLowerCase();
  }
  return null;
}

export function getPublicAppTransferStatus() {
  const state = loadAppTransferState();
  const now = Date.now();
  const pendingExpired =
    state.status === 'pending_transfer' &&
    typeof state.transferExpiresAtMs === 'number' &&
    now > state.transferExpiresAtMs;
  const effectiveStatus: AppTransferStatus = pendingExpired ? 'default' : state.status;
  return {
    status: effectiveStatus,
    isPendingTransfer: effectiveStatus === 'pending_transfer',
    isTransferred: Boolean(state.activeOwnerFirebaseConfig?.projectId),
    pendingOwnerEmailMasked:
      effectiveStatus === 'pending_transfer' ? maskEmail(state.pendingOwnerEmail) : null,
    pendingOwnerName:
      effectiveStatus === 'pending_transfer' ? state.pendingOwnerName || null : null,
    transferNote: effectiveStatus === 'pending_transfer' ? state.transferNote || null : null,
    transferExpiresAtMs:
      effectiveStatus === 'pending_transfer' ? state.transferExpiresAtMs || null : null,
    activeFirebaseOverride: state.activeOwnerFirebaseConfig || null,
    transferredAtMs: state.transferredAtMs || null,
  };
}

export function validateOwnerFirebaseConfig(
  raw: unknown
): { ok: true; config: OwnerFirebaseWebConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Firebase Web App configuration object is required.' };
  }
  const obj = raw as Record<string, unknown>;

  // Block accidental upload of private service-account credentials
  if ('private_key' in obj || 'privateKey' in obj || 'client_email' in obj) {
    return {
      ok: false,
      error:
        'Do not enter a Service Account private key here. Paste only your public Firebase Web App config.',
    };
  }

  const clean = (v: unknown, maxLen: number) =>
    typeof v === 'string' ? v.trim().slice(0, maxLen) : '';

  const apiKey = clean(obj.apiKey, 200);
  const authDomain = clean(obj.authDomain, 200);
  const projectId = clean(obj.projectId, 80);
  const storageBucket = clean(obj.storageBucket, 200);
  const messagingSenderId = clean(obj.messagingSenderId, 80);
  const appId = clean(obj.appId, 200);
  const firestoreDatabaseId = clean(obj.firestoreDatabaseId || '(default)', 120) || '(default)';
  const databaseURL = clean(obj.databaseURL, 300);
  const measurementId = clean(obj.measurementId, 80);

  if (!apiKey || apiKey.length < 16 || /\s/.test(apiKey)) {
    return { ok: false, error: 'Please provide a valid Firebase apiKey.' };
  }
  if (!projectId || !/^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$/.test(projectId)) {
    return {
      ok: false,
      error: 'Please provide a valid Firebase projectId (lowercase letters, numbers, and hyphens).',
    };
  }
  if (!authDomain || !authDomain.includes('.') || /\s/.test(authDomain)) {
    return { ok: false, error: 'Please provide a valid Firebase authDomain.' };
  }
  if (!appId || !appId.includes(':') || /\s/.test(appId)) {
    return { ok: false, error: 'Please provide a valid Firebase appId (e.g. 1:12345:web:abc...).' };
  }
  if (databaseURL && !/^https:\/\/[a-z0-9.-]+(\/|$)/i.test(databaseURL)) {
    return { ok: false, error: 'databaseURL must start with https://.' };
  }
  if (!/^\(default\)$|^[a-z0-9][a-z0-9-]{2,62}$/i.test(firestoreDatabaseId)) {
    return {
      ok: false,
      error: 'Invalid firestoreDatabaseId. Use "(default)" or your named Firestore database ID.',
    };
  }

  return {
    ok: true,
    config: {
      apiKey,
      authDomain,
      projectId,
      storageBucket: storageBucket || `${projectId}.firebasestorage.app`,
      messagingSenderId,
      appId,
      firestoreDatabaseId,
      ...(databaseURL ? { databaseURL } : {}),
      ...(measurementId ? { measurementId } : {}),
    },
  };
}

async function probeFirestoreRest(
  config: OwnerFirebaseWebConfig
): Promise<'reachable' | 'invalid-database' | 'network-error'> {
  if (typeof fetch !== 'function') return 'network-error';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId
  )}/databases/${encodeURIComponent(config.firestoreDatabaseId || '(default)')}/documents/test/connection`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    if (res.ok || res.status === 403) return 'reachable';
    const text = (await res.text().catch(() => '')).toLowerCase();
    if (res.status === 404 && text.includes('document') && text.includes('not found') && !text.includes('does not exist')) {
      return 'reachable';
    }
    if (res.status === 400 || text.includes('database') && text.includes('does not exist')) {
      return 'invalid-database';
    }
    return 'reachable';
  } catch {
    return 'network-error';
  } finally {
    clearTimeout(timer);
  }
}

export function backupAndResetLocalAppStores(reason: string): {
  backupFolder: string;
  resetFilesCount: number;
  resetFiles: string[];
} {
  const baseDir = getDataBaseDir();
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFolderName = `pre-transfer-${ts}`;
  const backupDir = path.join(baseDir, 'backups', backupFolderName);
  const backedUp: string[] = [];
  const removed: string[] = [];

  for (const filename of RESETTABLE_STORE_FILES) {
    const safeName = path.basename(filename);
    const fullPath = path.join(baseDir, safeName);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      fs.mkdirSync(backupDir, { recursive: true });
      fs.copyFileSync(fullPath, path.join(backupDir, safeName));
      backedUp.push(safeName);
      fs.unlinkSync(fullPath);
      removed.push(safeName);
    } catch {
      // Continue safely if a single file is locked or missing
    }
  }

  if (backedUp.length > 0) {
    try {
      fs.writeFileSync(
        path.join(backupDir, 'manifest.json'),
        JSON.stringify(
          {
            reason,
            createdAt: new Date().toISOString(),
            files: backedUp,
          },
          null,
          2
        ),
        'utf8'
      );
    } catch {
      // Ignore manifest write failure
    }
  }

  return {
    backupFolder: backedUp.length > 0 ? `backups/${backupFolderName}` : '',
    resetFilesCount: removed.length,
    resetFiles: removed,
  };
}

async function authorizePendingClaim(
  req: express.Request,
  state: AppTransferState,
  deps: AppTransferRouteDeps,
  rawToken: string
): Promise<{ ok: true; matchedBy: 'token' | 'email'; claimantEmail: string } | { ok: false; status: number; error: string }> {
  if (state.status !== 'pending_transfer' || !state.pendingOwnerEmail) {
    return { ok: false, status: 404, error: 'No active app transfer is pending.' };
  }
  if (typeof state.transferExpiresAtMs === 'number' && Date.now() > state.transferExpiresAtMs) {
    return { ok: false, status: 410, error: 'This app transfer link has expired. Ask the admin to issue a new one.' };
  }

  const trimmedToken = rawToken.trim();
  if (trimmedToken) {
    if (safeHashEqual(state.transferTokenHash, trimmedToken)) {
      return {
        ok: true,
        matchedBy: 'token',
        claimantEmail: state.pendingOwnerEmail.toLowerCase(),
      };
    }
    return { ok: false, status: 403, error: 'Invalid transfer claim token.' };
  }

  // Fallback: verify signed-in user's Firebase email matches pendingOwnerEmail
  try {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const caller = await deps.verifyFirebaseBearerToken(req);
      const emailLower = String(caller.email || '').trim().toLowerCase();
      if (emailLower && emailLower === state.pendingOwnerEmail.toLowerCase()) {
        return { ok: true, matchedBy: 'email', claimantEmail: emailLower };
      }
      return {
        ok: false,
        status: 403,
        error: 'Your signed-in email does not match the recipient email for this transfer.',
      };
    }
  } catch {
    // Fall through to 401 below
  }

  return {
    ok: false,
    status: 401,
    error: 'Provide the transfer claim link token or sign in with the invited recipient email.',
  };
}

function buildTransferUrl(req: express.Request, rawToken: string): string {
  const originHeader = String(req.headers.origin || '').trim();
  const baseOrigin =
    originHeader && /^https?:\/\//i.test(originHeader)
      ? originHeader.replace(/\/+$/, '')
      : `${req.protocol}://${req.get('host')}`;
  return `${baseOrigin}/?transferClaim=${encodeURIComponent(rawToken)}`;
}

async function requireAdminCaller(req: express.Request, deps: AppTransferRouteDeps) {
  const caller = await deps.verifyFirebaseBearerToken(req);
  const ok = await deps.isAuthorizedAdmin(caller.uid, caller.email, caller.idToken);
  if (!ok) {
    const err = new Error('Admin authorization required.') as Error & { status?: number };
    err.status = 403;
    throw err;
  }
  return caller;
}

export function registerAppTransferRoutes(app: express.Express, deps: AppTransferRouteDeps): void {
  // Public status (safe, no secrets or token hashes)
  app.get('/api/app-transfer/public-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ...getPublicAppTransferStatus() });
  });

  // Admin: full transfer status & history
  app.get('/api/app-transfer/admin/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await requireAdminCaller(req, deps);
      const state = loadAppTransferState();
      res.json({ ok: true, state: sanitizeForAdmin(state) });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  });

  // Admin: initiate ownership transfer to another user email
  app.post('/api/app-transfer/admin/initiate', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await requireAdminCaller(req, deps);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const targetEmail = String(body.recipientEmail || '').trim().toLowerCase();
      const targetName = String(body.recipientName || '').trim().slice(0, 80);
      const note = String(body.note || '').trim().slice(0, 400);

      if (!isValidEmail(targetEmail)) {
        res.status(400).json({ ok: false, error: 'Please enter a valid recipient email address.' });
        return;
      }

      const rawToken = crypto.randomBytes(24).toString('hex');
      const now = Date.now();
      const current = loadAppTransferState();
      const actorEmail = String(caller.email || caller.uid).trim().toLowerCase();

      const next: AppTransferState = {
        ...current,
        status: 'pending_transfer',
        originalOwnerEmail: current.originalOwnerEmail || actorEmail,
        initiatedByEmail: actorEmail,
        initiatedAtMs: now,
        pendingOwnerEmail: targetEmail,
        pendingOwnerName: targetName || undefined,
        transferNote: note || undefined,
        transferTokenHash: hashToken(rawToken),
        transferExpiresAtMs: now + DEFAULT_TRANSFER_TTL_MS,
        history: [
          {
            id: `tr_${now}_${crypto.randomBytes(4).toString('hex')}`,
            action: 'initiated' as const,
            actorEmail,
            targetEmail,
            note: note || undefined,
            atMs: now,
          },
          ...(current.history || []),
        ].slice(0, 50),
      };

      saveAppTransferState(next);
      res.json({
        ok: true,
        claimToken: rawToken,
        transferUrl: buildTransferUrl(req, rawToken),
        state: sanitizeForAdmin(next),
      });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to initiate app transfer.',
      });
    }
  });

  // Admin: cancel pending transfer
  app.post('/api/app-transfer/admin/cancel', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await requireAdminCaller(req, deps);
      const current = loadAppTransferState();
      if (current.status !== 'pending_transfer') {
        res.status(400).json({ ok: false, error: 'There is no pending transfer to cancel.' });
        return;
      }
      const now = Date.now();
      const actorEmail = String(caller.email || caller.uid).trim().toLowerCase();
      const restoredStatus: AppTransferStatus = current.activeOwnerFirebaseConfig?.projectId
        ? 'transferred'
        : 'default';

      const next: AppTransferState = {
        ...current,
        status: restoredStatus,
        pendingOwnerEmail: undefined,
        pendingOwnerName: undefined,
        transferNote: undefined,
        transferTokenHash: undefined,
        transferExpiresAtMs: undefined,
        history: [
          {
            id: `tr_${now}_${crypto.randomBytes(4).toString('hex')}`,
            action: 'cancelled' as const,
            actorEmail,
            targetEmail: current.pendingOwnerEmail,
            atMs: now,
          },
          ...(current.history || []),
        ].slice(0, 50),
      };
      saveAppTransferState(next);
      res.json({ ok: true, state: sanitizeForAdmin(next) });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to cancel app transfer.',
      });
    }
  });

  // Recipient: verify claim eligibility and preview transfer info
  app.post('/api/app-transfer/claim-preview', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawToken = typeof body.token === 'string' ? body.token : '';
      const state = loadAppTransferState();
      const auth = await authorizePendingClaim(req, state, deps, rawToken);
      if (!auth.ok) {
        res.status(auth.status).json({ ok: false, valid: false, error: auth.error });
        return;
      }
      res.json({
        ok: true,
        valid: true,
        matchedBy: auth.matchedBy,
        recipientEmail: state.pendingOwnerEmail,
        recipientName: state.pendingOwnerName || null,
        initiatedByEmail: state.initiatedByEmail || null,
        note: state.transferNote || null,
        expiresAtMs: state.transferExpiresAtMs || null,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        valid: false,
        error: err instanceof Error ? err.message : 'Unable to verify transfer claim.',
      });
    }
  });

  // Recipient: activate their own Firebase Web config and optionally reset all old data stores
  app.post('/api/app-transfer/activate-firebase', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawToken = typeof body.token === 'string' ? body.token : '';
      const freshDataReset = body.freshDataReset !== false;
      const skipConnectivityCheck = body.skipConnectivityCheck === true;

      const state = loadAppTransferState();
      const auth = await authorizePendingClaim(req, state, deps, rawToken);
      if (!auth.ok) {
        res.status(auth.status).json({ ok: false, error: auth.error });
        return;
      }

      const validated = validateOwnerFirebaseConfig(body.firebaseConfig);
      if (!validated.ok) {
        res.status(400).json({ ok: false, error: validated.error });
        return;
      }

      let connectivity: 'reachable' | 'network-error' | 'skipped' = 'skipped';
      if (!skipConnectivityCheck) {
        const probe = await probeFirestoreRest(validated.config);
        if (probe === 'invalid-database') {
          res.status(400).json({
            ok: false,
            error:
              'Firestore database could not be reached for that projectId/databaseId. Create a Firestore database in your Firebase Console first.',
          });
          return;
        }
        connectivity = probe;
      }

      const resetSummary = freshDataReset
        ? backupAndResetLocalAppStores(`Ownership transferred to ${auth.claimantEmail}`)
        : { backupFolder: '', resetFilesCount: 0, resetFiles: [] };

      const now = Date.now();
      const next: AppTransferState = {
        ...state,
        status: 'transferred',
        activeOwnerEmail: auth.claimantEmail,
        activeOwnerName: state.pendingOwnerName,
        activeOwnerFirebaseConfig: validated.config,
        transferredAtMs: now,
        lastBackupFolder: resetSummary.backupFolder || state.lastBackupFolder,
        lastResetFilesCount: resetSummary.resetFilesCount,
        pendingOwnerEmail: undefined,
        pendingOwnerName: undefined,
        transferNote: undefined,
        transferTokenHash: undefined,
        transferExpiresAtMs: undefined,
        history: [
          {
            id: `tr_${now}_${crypto.randomBytes(4).toString('hex')}`,
            action: 'activated' as const,
            actorEmail: auth.claimantEmail,
            targetEmail: auth.claimantEmail,
            projectId: validated.config.projectId,
            freshDataReset,
            resetFilesCount: resetSummary.resetFilesCount,
            backupFolder: resetSummary.backupFolder || undefined,
            atMs: now,
          },
          ...(state.history || []),
        ].slice(0, 50),
      };

      saveAppTransferState(next);
      res.json({
        ok: true,
        connectivity,
        freshDataReset,
        backupFolder: resetSummary.backupFolder || null,
        resetFilesCount: resetSummary.resetFilesCount,
        activeFirebaseConfig: validated.config,
        state: sanitizeForAdmin(next),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to activate new Firebase project.',
      });
    }
  });

  // Admin: revert active Firebase override back to bundled firebase-applet-config.json
  app.post('/api/app-transfer/admin/reset-to-default', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await requireAdminCaller(req, deps);
      const current = loadAppTransferState();
      const now = Date.now();
      const actorEmail = String(caller.email || caller.uid).trim().toLowerCase();

      const next: AppTransferState = {
        ...current,
        status: 'default',
        pendingOwnerEmail: undefined,
        pendingOwnerName: undefined,
        transferNote: undefined,
        transferTokenHash: undefined,
        transferExpiresAtMs: undefined,
        activeOwnerEmail: undefined,
        activeOwnerName: undefined,
        activeOwnerFirebaseConfig: undefined,
        transferredAtMs: undefined,
        history: [
          {
            id: `tr_${now}_${crypto.randomBytes(4).toString('hex')}`,
            action: 'reverted' as const,
            actorEmail,
            atMs: now,
          },
          ...(current.history || []),
        ].slice(0, 50),
      };
      saveAppTransferState(next);
      res.json({ ok: true, state: sanitizeForAdmin(next) });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reset to default Firebase.',
      });
    }
  });
}
