import crypto from 'node:crypto';
import type express from 'express';
import { readFirebaseAppletConfig, resolveServerDir } from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

export const PRIMARY_SUPER_ADMIN_EMAILS = new Set([
  'ankoncosta65@gmail.com',
]);

export interface SecurityLoginPolicy {
  maxFailedAttempts: number;
  lockoutDurationSec: number;
  captchaAfterFailures: number;
  enforceCaptchaOnSuspicious: boolean;
  alertOnNewDevice: boolean;
  updatedAtMs: number;
  updatedByEmail?: string;
}

const DEFAULT_LOGIN_POLICY: SecurityLoginPolicy = {
  maxFailedAttempts: 5,
  lockoutDurationSec: 300,
  captchaAfterFailures: 3,
  enforceCaptchaOnSuspicious: true,
  alertOnNewDevice: true,
  updatedAtMs: 0,
};

interface LoginTrackerBucket {
  key: string;
  emailHash: string;
  maskedEmail: string;
  ipAddress: string;
  failCount: number;
  totalBlocks: number;
  captchaPassedAtMs: number;
  lockedUntilMs: number;
  lastAttemptMs: number;
  suspicious: boolean;
}

interface SecurityTelemetryEvent {
  id: string;
  kind: 'failed_login' | 'lockout_triggered' | 'captcha_failed' | 'suspicious_activity' | 'unblocked' | 'policy_updated';
  maskedTarget: string;
  ipAddress: string;
  detail: string;
  createdAtMs: number;
}

interface SignedGuardState {
  eh: string;
  fc: number;
  lu: number;
  cp: number;
  ts: number;
}

const EPHEMERAL_SECURITY_HMAC = crypto.randomBytes(32).toString('hex');
const trackerBuckets = new Map<string, LoginTrackerBucket>();
const telemetryEvents: SecurityTelemetryEvent[] = [];
const usedCaptchaIds = new Map<string, number>();

let activePolicyCache: { value: SecurityLoginPolicy; fetchedAtMs: number } | null = null;

function getSecurityHmacKey(): string {
  const secret =
    process.env.WEBAUTHN_CHALLENGE_SECRET ||
    process.env.SESSION_SECRET ||
    EPHEMERAL_SECURITY_HMAC;
  return crypto.createHash('sha256').update(`nexus-sec-guard:${secret}`).digest('hex');
}

function getFirestoreDocsBaseUrl(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

export function extractRequestIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff)
    ? xff[0]
    : typeof xff === 'string'
      ? xff.split(',')[0].trim()
      : req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
}

function normalizeEmailForHash(email: string): string {
  return email.trim().toLowerCase().slice(0, 160);
}

function hashEmail(emailNorm: string): string {
  return crypto.createHash('sha256').update(`cwf-login:${emailNorm}`).digest('hex').slice(0, 24);
}

function maskEmail(emailNorm: string): string {
  const at = emailNorm.indexOf('@');
  if (at <= 1) return emailNorm ? `***${emailNorm.slice(at)}` : 'unknown';
  const local = emailNorm.slice(0, at);
  const domain = emailNorm.slice(at);
  return `${local.slice(0, 2)}***${local.slice(-1)}${domain}`;
}

function pushTelemetry(ev: Omit<SecurityTelemetryEvent, 'id' | 'createdAtMs'>) {
  telemetryEvents.unshift({
    id: `sev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    createdAtMs: Date.now(),
    ...ev,
  });
  if (telemetryEvents.length > 80) {
    telemetryEvents.length = 80;
  }
}

function pruneSecurityMaps() {
  const now = Date.now();
  for (const [k, v] of trackerBuckets.entries()) {
    if (now - v.lastAttemptMs > 60 * 60 * 1000 && v.lockedUntilMs <= now) {
      trackerBuckets.delete(k);
    }
  }
  for (const [id, exp] of usedCaptchaIds.entries()) {
    if (exp <= now) usedCaptchaIds.delete(id);
  }
}

function signGuardState(state: SignedGuardState): string {
  const payload = Buffer.from(JSON.stringify(state), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSecurityHmacKey()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyGuardToken(token: string | undefined, expectedEmailHash: string): SignedGuardState | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = crypto.createHmac('sha256', getSecurityHmacKey()).update(payload).digest('base64url');
  const bufA = Buffer.from(sig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SignedGuardState;
    if (parsed.eh !== expectedEmailHash) return null;
    if (Date.now() - Number(parsed.ts || 0) > 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function buildCaptchaChallenge(): {
  challengeId: string;
  prompt: string;
  expiresAtMs: number;
  turnstileSiteKey?: string;
} {
  pruneSecurityMaps();
  const a = 3 + crypto.randomInt(15);
  const b = 2 + crypto.randomInt(12);
  const useSub = a > b + 2 && crypto.randomInt(2) === 1;
  const answer = useSub ? a - b : a + b;
  const prompt = useSub ? `Security check: What is ${a} - ${b}?` : `Security check: What is ${a} + ${b}?`;
  const nonce = crypto.randomUUID();
  const expiresAtMs = Date.now() + 180_000;
  const answerHash = crypto
    .createHash('sha256')
    .update(`cap:${nonce}:${answer}`)
    .digest('hex');

  const payload = Buffer.from(
    JSON.stringify({ id: nonce, ah: answerHash, exp: expiresAtMs }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecurityHmacKey()).update(payload).digest('base64url');

  const turnstileSiteKey = (process.env.VITE_TURNSTILE_SITE_KEY || '').trim() || undefined;
  return {
    challengeId: `${payload}.${sig}`,
    prompt,
    expiresAtMs,
    turnstileSiteKey,
  };
}

export async function verifyCaptchaSubmission(params: {
  challengeId?: string;
  answer?: string;
  turnstileToken?: string;
  ipAddress: string;
}): Promise<boolean> {
  const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (turnstileSecret && params.turnstileToken) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const form = new URLSearchParams();
      form.set('secret', turnstileSecret);
      form.set('response', params.turnstileToken);
      if (params.ipAddress !== 'unknown') form.set('remoteip', params.ipAddress);
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as { success?: boolean };
        if (json.success) return true;
      }
    } catch {
      // fall through to built-in server HMAC check if provided
    } finally {
      clearTimeout(timer);
    }
  }

  const cid = String(params.challengeId || '').trim();
  const ans = String(params.answer || '').trim();
  if (!cid || !ans) return false;
  const dot = cid.indexOf('.');
  if (dot <= 0) return false;
  const payload = cid.slice(0, dot);
  const sig = cid.slice(dot + 1);
  const expectedSig = crypto.createHmac('sha256', getSecurityHmacKey()).update(payload).digest('base64url');
  const bufA = Buffer.from(sig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      id?: string;
      ah?: string;
      exp?: number;
    };
    if (!parsed.id || !parsed.ah || typeof parsed.exp !== 'number') return false;
    if (Date.now() > parsed.exp) return false;
    if (usedCaptchaIds.has(parsed.id)) return false;

    const candidateHash = crypto
      .createHash('sha256')
      .update(`cap:${parsed.id}:${ans}`)
      .digest('hex');
    const aBuf = Buffer.from(candidateHash, 'utf8');
    const bBuf = Buffer.from(parsed.ah, 'utf8');
    if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) return false;

    usedCaptchaIds.set(parsed.id, parsed.exp);
    return true;
  } catch {
    return false;
  }
}

export async function verifySuperAdminRequest(req: express.Request): Promise<{
  uid: string;
  email: string;
  idToken: string;
}> {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const normalized = (authUser.email || '').trim().toLowerCase();
  if (!PRIMARY_SUPER_ADMIN_EMAILS.has(normalized) || !authUser.emailVerified) {
    throw new Error('FORBIDDEN: Super Admin verified authentication required.');
  }
  return {
    uid: authUser.uid,
    email: authUser.email || normalized,
    idToken,
  };
}

async function getActiveLoginPolicy(bearerToken?: string): Promise<SecurityLoginPolicy> {
  const now = Date.now();
  if (activePolicyCache && now - activePolicyCache.fetchedAtMs < 30_000) {
    return activePolicyCache.value;
  }
  const baseUrl = getFirestoreDocsBaseUrl();
  if (baseUrl && bearerToken) {
    try {
      const res = await fetch(`${baseUrl}/security_policies/default`, {
        headers: { Authorization: `Bearer ${bearerToken}` },
      });
      if (res.ok) {
        const parsed = (await res.json()) as {
          fields?: Record<
            string,
            { integerValue?: string; doubleValue?: number; booleanValue?: boolean; stringValue?: string }
          >;
        };
        const f = parsed.fields || {};
        const nextPolicy: SecurityLoginPolicy = {
          maxFailedAttempts: Math.max(
            3,
            Math.min(12, Number(f.maxFailedAttempts?.integerValue ?? DEFAULT_LOGIN_POLICY.maxFailedAttempts))
          ),
          lockoutDurationSec: Math.max(
            60,
            Math.min(3600, Number(f.lockoutDurationSec?.integerValue ?? DEFAULT_LOGIN_POLICY.lockoutDurationSec))
          ),
          captchaAfterFailures: Math.max(
            2,
            Math.min(10, Number(f.captchaAfterFailures?.integerValue ?? DEFAULT_LOGIN_POLICY.captchaAfterFailures))
          ),
          enforceCaptchaOnSuspicious:
            f.enforceCaptchaOnSuspicious?.booleanValue ?? DEFAULT_LOGIN_POLICY.enforceCaptchaOnSuspicious,
          alertOnNewDevice: f.alertOnNewDevice?.booleanValue ?? DEFAULT_LOGIN_POLICY.alertOnNewDevice,
          updatedAtMs: Number(f.updatedAtMs?.integerValue ?? f.updatedAtMs?.doubleValue ?? 0) || 0,
          updatedByEmail: f.updatedByEmail?.stringValue || undefined,
        };
        activePolicyCache = { value: nextPolicy, fetchedAtMs: now };
        return nextPolicy;
      }
    } catch {
      // use cached or default policy
    }
  }
  return activePolicyCache?.value || DEFAULT_LOGIN_POLICY;
}

async function savePolicyToFirestore(policy: SecurityLoginPolicy, idToken: string): Promise<void> {
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl) return;
  await fetch(`${baseUrl}/security_policies/default`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        maxFailedAttempts: { integerValue: String(policy.maxFailedAttempts) },
        lockoutDurationSec: { integerValue: String(policy.lockoutDurationSec) },
        captchaAfterFailures: { integerValue: String(policy.captchaAfterFailures) },
        enforceCaptchaOnSuspicious: { booleanValue: Boolean(policy.enforceCaptchaOnSuspicious) },
        alertOnNewDevice: { booleanValue: Boolean(policy.alertOnNewDevice) },
        updatedAtMs: { integerValue: String(policy.updatedAtMs) },
        updatedByEmail: { stringValue: policy.updatedByEmail || '' },
      },
    }),
  }).catch(() => {});
}

function getOrMergeBucket(params: {
  emailNorm: string;
  ipAddress: string;
  clientGuardToken?: string;
}): LoginTrackerBucket {
  pruneSecurityMaps();
  const emailHash = hashEmail(params.emailNorm);
  const key = `${params.ipAddress}:${emailHash}`;
  const now = Date.now();
  const mem = trackerBuckets.get(key);
  const signed = verifyGuardToken(params.clientGuardToken, emailHash);

  const failCount = Math.max(mem?.failCount || 0, signed?.fc || 0);
  const lockedUntilMs = Math.max(mem?.lockedUntilMs || 0, signed?.lu || 0);
  const captchaPassedAtMs = Math.max(mem?.captchaPassedAtMs || 0, signed?.cp || 0);

  const bucket: LoginTrackerBucket = {
    key,
    emailHash,
    maskedEmail: mem?.maskedEmail || maskEmail(params.emailNorm),
    ipAddress: params.ipAddress,
    failCount,
    totalBlocks: mem?.totalBlocks || 0,
    captchaPassedAtMs,
    lockedUntilMs: lockedUntilMs > now ? lockedUntilMs : 0,
    lastAttemptMs: now,
    suspicious: mem?.suspicious || failCount >= 3,
  };
  trackerBuckets.set(key, bucket);
  return bucket;
}

export function registerSecurityRoutes(app: express.Application): void {
  app.get('/api/security/captcha-challenge', (_req, res) => {
    res.json({
      ok: true,
      ...buildCaptchaChallenge(),
    });
  });

  app.post('/api/security/login-preflight', async (req, res) => {
    const body = (req.body || {}) as {
      email?: string;
      guardToken?: string;
      captchaChallengeId?: string;
      captchaAnswer?: string;
      turnstileToken?: string;
    };
    const emailNorm = normalizeEmailForHash(String(body.email || ''));
    if (!emailNorm || !emailNorm.includes('@')) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }

    const ipAddress = extractRequestIp(req);
    const policy = await getActiveLoginPolicy();
    const bucket = getOrMergeBucket({
      emailNorm,
      ipAddress,
      clientGuardToken: body.guardToken,
    });
    const now = Date.now();

    if (bucket.lockedUntilMs > now) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000));
      bucket.totalBlocks += 1;
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        ok: false,
        allowed: false,
        locked: true,
        retryAfterSec,
        failCount: bucket.failCount,
        captchaRequired: false,
        guardToken: signGuardState({
          eh: bucket.emailHash,
          fc: bucket.failCount,
          lu: bucket.lockedUntilMs,
          cp: bucket.captchaPassedAtMs,
          ts: now,
        }),
        error: `Too many unsuccessful sign-in attempts. Please wait ${retryAfterSec}s before trying again.`,
      });
      return;
    }

    res.json({
      ok: true,
      allowed: true,
      captchaRequired: false,
      failCount: bucket.failCount,
      remainingBeforeLock: Math.max(0, policy.maxFailedAttempts - bucket.failCount),
      guardToken: signGuardState({
        eh: bucket.emailHash,
        fc: bucket.failCount,
        lu: 0,
        cp: bucket.captchaPassedAtMs,
        ts: now,
      }),
    });
  });

  app.post('/api/security/login-attempt', async (req, res) => {
    const body = (req.body || {}) as {
      email?: string;
      outcome?: 'success' | 'failure';
      guardToken?: string;
    };
    const emailNorm = normalizeEmailForHash(String(body.email || ''));
    if (!emailNorm || !emailNorm.includes('@')) {
      res.status(400).json({ ok: false, error: 'Invalid sign-in tracking target.' });
      return;
    }

    const ipAddress = extractRequestIp(req);
    const policy = await getActiveLoginPolicy();
    const bucket = getOrMergeBucket({
      emailNorm,
      ipAddress,
      clientGuardToken: body.guardToken,
    });
    const now = Date.now();

    if (body.outcome === 'success') {
      try {
        const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
        const verifiedEmail = normalizeEmailForHash(String(verifiedUser.email || ''));
        if (!verifiedEmail || verifiedEmail !== emailNorm) {
          pushTelemetry({
            kind: 'suspicious_activity',
            maskedTarget: bucket.maskedEmail,
            ipAddress,
            detail: 'Blocked login lockout reset with mismatched account token.',
          });
          res.status(403).json({ ok: false, error: 'Account verification mismatch.' });
          return;
        }
      } catch {
        pushTelemetry({
          kind: 'suspicious_activity',
          maskedTarget: bucket.maskedEmail,
          ipAddress,
          detail: 'Blocked unauthenticated attempt to reset login lockout counter.',
        });
        res.status(401).json({ ok: false, error: 'Authentication required to clear sign-in guard.' });
        return;
      }
      trackerBuckets.delete(bucket.key);
      res.json({
        ok: true,
        locked: false,
        failCount: 0,
        captchaRequired: false,
        guardToken: signGuardState({
          eh: bucket.emailHash,
          fc: 0,
          lu: 0,
          cp: 0,
          ts: now,
        }),
      });
      return;
    }

    bucket.failCount += 1;
    bucket.lastAttemptMs = now;
    bucket.suspicious = bucket.failCount >= policy.maxFailedAttempts;

    pushTelemetry({
      kind: 'failed_login',
      maskedTarget: bucket.maskedEmail,
      ipAddress,
      detail: `Failed password sign-in attempt #${bucket.failCount}`,
    });

    if (bucket.failCount >= policy.maxFailedAttempts) {
      const multiplier = Math.min(4, Math.max(1, bucket.failCount - policy.maxFailedAttempts + 1));
      const lockSec = Math.min(3600, policy.lockoutDurationSec * multiplier);
      bucket.lockedUntilMs = now + lockSec * 1000;
      bucket.totalBlocks += 1;
      pushTelemetry({
        kind: 'lockout_triggered',
        maskedTarget: bucket.maskedEmail,
        ipAddress,
        detail: `Progressive lockout (${lockSec}s) after ${bucket.failCount} failed attempts.`,
      });
    }

    const locked = bucket.lockedUntilMs > now;
    const retryAfterSec = locked ? Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000)) : 0;

    res.json({
      ok: true,
      locked,
      retryAfterSec,
      failCount: bucket.failCount,
      remainingBeforeLock: Math.max(0, policy.maxFailedAttempts - bucket.failCount),
      captchaRequired: false,
      guardToken: signGuardState({
        eh: bucket.emailHash,
        fc: bucket.failCount,
        lu: bucket.lockedUntilMs,
        cp: bucket.captchaPassedAtMs,
        ts: now,
      }),
    });
  });

  app.get('/api/admin/security/overview', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const policy = await getActiveLoginPolicy(admin.idToken);
      const now = Date.now();
      pruneSecurityMaps();

      const activeLocks = Array.from(trackerBuckets.values())
        .filter((b) => b.failCount > 0 || b.lockedUntilMs > now)
        .sort((a, b) => b.lastAttemptMs - a.lastAttemptMs)
        .slice(0, 50)
        .map((b) => ({
          key: b.key,
          maskedEmail: b.maskedEmail,
          ipAddress: b.ipAddress,
          failCount: b.failCount,
          locked: b.lockedUntilMs > now,
          remainingLockSec: b.lockedUntilMs > now ? Math.ceil((b.lockedUntilMs - now) / 1000) : 0,
          suspicious: b.suspicious,
          lastAttemptMs: b.lastAttemptMs,
        }));

      res.json({
        ok: true,
        policy,
        activeLocks,
        recentEvents: telemetryEvents.slice(0, 40),
        capabilities: {
          turnstileConfigured: Boolean((process.env.TURNSTILE_SECRET_KEY || '').trim()),
          builtInCaptchaReady: true,
          webAuthnReady: true,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/admin/security/policy', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const body = (req.body || {}) as Partial<SecurityLoginPolicy>;
      const prev = await getActiveLoginPolicy(admin.idToken);
      const next: SecurityLoginPolicy = {
        maxFailedAttempts: Math.max(
          3,
          Math.min(12, Math.round(Number(body.maxFailedAttempts ?? prev.maxFailedAttempts)))
        ),
        lockoutDurationSec: Math.max(
          60,
          Math.min(3600, Math.round(Number(body.lockoutDurationSec ?? prev.lockoutDurationSec)))
        ),
        captchaAfterFailures: Math.max(
          2,
          Math.min(10, Math.round(Number(body.captchaAfterFailures ?? prev.captchaAfterFailures)))
        ),
        enforceCaptchaOnSuspicious:
          typeof body.enforceCaptchaOnSuspicious === 'boolean'
            ? body.enforceCaptchaOnSuspicious
            : prev.enforceCaptchaOnSuspicious,
        alertOnNewDevice:
          typeof body.alertOnNewDevice === 'boolean' ? body.alertOnNewDevice : prev.alertOnNewDevice,
        updatedAtMs: Date.now(),
        updatedByEmail: admin.email,
      };
      activePolicyCache = { value: next, fetchedAtMs: Date.now() };
      await savePolicyToFirestore(next, admin.idToken);
      pushTelemetry({
        kind: 'policy_updated',
        maskedTarget: admin.email,
        ipAddress: extractRequestIp(req),
        detail: `Updated brute-force policy: lock after ${next.maxFailedAttempts} attempts (${next.lockoutDurationSec}s).`,
      });
      res.json({ ok: true, policy: next });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });

  app.post('/api/admin/security/unblock', async (req, res) => {
    try {
      const admin = await verifySuperAdminRequest(req);
      const key = String((req.body as { key?: string })?.key || '').trim();
      if (!key) {
        res.status(400).json({ ok: false, error: 'Missing lockout key to clear.' });
        return;
      }
      const existing = trackerBuckets.get(key);
      trackerBuckets.delete(key);
      pushTelemetry({
        kind: 'unblocked',
        maskedTarget: existing?.maskedEmail || key,
        ipAddress: extractRequestIp(req),
        detail: `Super Admin ${admin.email} cleared temporary sign-in restriction.`,
      });
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(msg.startsWith('FORBIDDEN:') ? 403 : 401).json({ ok: false, error: msg });
    }
  });
}
