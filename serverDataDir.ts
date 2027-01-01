import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface FirebaseAppletResolvedConfig {
  projectId: string;
  firestoreDatabaseId: string;
  databaseURL: string;
}

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.NETLIFY ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT ||
      process.env.VERCEL
  );
}

/**
 * Safely resolves the directory of the executing server module across both
 * ESM (`tsx server.ts`) and bundled CommonJS (`netlify/functions/api.ts` compiled by esbuild,
 * where `import.meta.url` is `undefined` and calling `fileURLToPath(import.meta.url)` throws
 * `TypeError [ERR_INVALID_ARG_TYPE]`).
 */
export function resolveServerDir(metaUrl?: string): string {
  if (typeof metaUrl === 'string' && metaUrl.startsWith('file://')) {
    try {
      return path.dirname(fileURLToPath(metaUrl));
    } catch {
      // Fallback below
    }
  }
  const taskRoot = (process.env.LAMBDA_TASK_ROOT || '').trim();
  if (taskRoot && fs.existsSync(taskRoot)) {
    return taskRoot;
  }
  return process.cwd();
}

export function resolveAssetFilePath(relSegments: string[], baseDir?: string): string | null {
  const roots = [
    process.cwd(),
    baseDir || process.cwd(),
    (process.env.LAMBDA_TASK_ROOT || '').trim(),
    path.resolve(baseDir || process.cwd(), '..'),
    path.resolve(baseDir || process.cwd(), '../..'),
  ].filter(Boolean);

  const seen = new Set<string>();
  for (const root of roots) {
    const candidate = path.resolve(root, ...relSegments);
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Try next root
    }
  }
  return null;
}

export function getServerDataFilePath(filename: string, baseDir: string): string {
  const cleanName = path.basename(filename);
  if (isServerlessRuntime()) {
    const tmpDir = path.join(os.tmpdir(), 'cwf-runtime');
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
    } catch {
      return path.join(os.tmpdir(), cleanName);
    }
    return path.join(tmpDir, cleanName);
  }
  return path.join(baseDir, cleanName);
}

const configCache = new Map<string, FirebaseAppletResolvedConfig>();

export function readFirebaseAppletConfig(baseDir: string): FirebaseAppletResolvedConfig {
  const cached = configCache.get(baseDir);
  if (cached && cached.projectId) return cached;

  const taskRoot = (process.env.LAMBDA_TASK_ROOT || '').trim();
  const candidates = [
    path.join(baseDir, 'firebase-applet-config.json'),
    path.join(process.cwd(), 'firebase-applet-config.json'),
    ...(taskRoot ? [path.join(taskRoot, 'firebase-applet-config.json')] : []),
    path.resolve(baseDir, '..', 'firebase-applet-config.json'),
    path.resolve(baseDir, '../..', 'firebase-applet-config.json'),
  ];

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw) as {
          projectId?: string;
          firestoreDatabaseId?: string;
          databaseURL?: string;
        };
        const projectId =
          (parsed.projectId || '').trim() ||
          (process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || '').trim();
        const firestoreDatabaseId =
          (parsed.firestoreDatabaseId || '').trim() ||
          (process.env.FIREBASE_DATABASE_ID || '').trim() ||
          '(default)';
        const databaseURL =
          (parsed.databaseURL || '').trim() ||
          (process.env.FIREBASE_DATABASE_URL || process.env.VITE_FIREBASE_DATABASE_URL || '').trim() ||
          (projectId ? `https://${projectId}-default-rtdb.firebaseio.com` : '');
        if (projectId) {
          const resolved = { projectId, firestoreDatabaseId, databaseURL };
          configCache.set(baseDir, resolved);
          return resolved;
        }
      }
    } catch {
      // Try next candidate
    }
  }

  const fallbackProjectId =
    (
      process.env.FIREBASE_PROJECT_ID ||
      process.env.GCLOUD_PROJECT ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      ''
    ).trim();
  const fallbackDbUrl =
    (process.env.FIREBASE_DATABASE_URL || process.env.VITE_FIREBASE_DATABASE_URL || '').trim() ||
    (fallbackProjectId ? `https://${fallbackProjectId}-default-rtdb.firebaseio.com` : '');
  const resolved: FirebaseAppletResolvedConfig = {
    projectId: fallbackProjectId,
    firestoreDatabaseId: (process.env.FIREBASE_DATABASE_ID || '(default)').trim(),
    databaseURL: fallbackDbUrl,
  };
  configCache.set(baseDir, resolved);
  return resolved;
}

export function readServiceAccountCredentials(): { clientEmail: string; privateKey: string } | null {
  let clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  let privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if ((!clientEmail || !privateKey) && rawJson.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawJson) as { client_email?: string; private_key?: string };
      clientEmail = String(parsed.client_email || '').trim();
      privateKey = String(parsed.private_key || '').replace(/\\n/g, '\n').trim();
    } catch {
      return null;
    }
  }
  if (!clientEmail || !privateKey) return null;
  return { clientEmail, privateKey };
}

export function hasFirebaseServiceAccountConfigured(): boolean {
  return Boolean(readServiceAccountCredentials());
}

export function createFirebaseCustomToken(
  uid: string,
  developerClaims?: Record<string, unknown>
): string | null {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid || cleanUid.length > 128) return null;
  const creds = readServiceAccountCredentials();
  if (!creds) return null;
  try {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + 3600;
    const b64u = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const payload: Record<string, unknown> = {
      iss: creds.clientEmail,
      sub: creds.clientEmail,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat,
      exp,
      uid: cleanUid,
    };
    if (developerClaims && Object.keys(developerClaims).length > 0) {
      payload.claims = developerClaims;
    }
    const unsigned = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u(payload)}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    return `${unsigned}.${signer.sign(creds.privateKey, 'base64url')}`;
  } catch {
    return null;
  }
}

const cachedScopedTokens = new Map<string, { accessToken: string; expiresAtMs: number }>();

export async function getOptionalServiceAccountTokenWithScopes(scopes: string[]): Promise<string> {
  const scopeStr = scopes.map((s) => s.trim()).filter(Boolean).join(' ');
  if (!scopeStr) return '';
  const now = Date.now();
  const cached = cachedScopedTokens.get(scopeStr);
  if (cached && now < cached.expiresAtMs - 120_000) {
    return cached.accessToken;
  }
  const creds = readServiceAccountCredentials();
  if (!creds) return '';

  try {
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const b64u = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const unsigned = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u({
      iss: creds.clientEmail,
      scope: scopeStr,
      aud: 'https://oauth2.googleapis.com/token',
      exp,
      iat,
    })}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(creds.privateKey, 'base64url')}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    let tokenRes: Response;
    try {
      tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type-jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!tokenRes.ok) return '';
    const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
    if (!tokenJson.access_token) return '';
    cachedScopedTokens.set(scopeStr, {
      accessToken: tokenJson.access_token,
      expiresAtMs: now + Math.max(300, Number(tokenJson.expires_in || 3600)) * 1000,
    });
    return tokenJson.access_token;
  } catch {
    return '';
  }
}

export async function getOptionalServiceAccountAccessToken(): Promise<string> {
  return getOptionalServiceAccountTokenWithScopes(['https://www.googleapis.com/auth/datastore']);
}

export function readSecondaryServiceAccountCredentials(): { clientEmail: string; privateKey: string } | null {
  let clientEmail = (process.env.SECONDARY_FIREBASE_CLIENT_EMAIL || '').trim();
  let privateKey = (process.env.SECONDARY_FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  const rawJson = (process.env.SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if ((!clientEmail || !privateKey) && rawJson.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawJson) as { client_email?: string; private_key?: string };
      clientEmail = String(parsed.client_email || '').trim();
      privateKey = String(parsed.private_key || '').replace(/\\n/g, '\n').trim();
    } catch {
      return null;
    }
  }
  if (!clientEmail || !privateKey) return null;
  return { clientEmail, privateKey };
}

export function hasSecondaryFirebaseServiceAccountConfigured(): boolean {
  return Boolean(readSecondaryServiceAccountCredentials());
}

const cachedSecondaryScopedTokens = new Map<string, { accessToken: string; expiresAtMs: number }>();

export async function getSecondaryServiceAccountTokenWithScopes(scopes: string[]): Promise<string> {
  const scopeStr = scopes.map((s) => s.trim()).filter(Boolean).join(' ');
  if (!scopeStr) return '';
  const now = Date.now();
  const cached = cachedSecondaryScopedTokens.get(scopeStr);
  if (cached && now < cached.expiresAtMs - 120_000) {
    return cached.accessToken;
  }
  const creds = readSecondaryServiceAccountCredentials();
  if (!creds) return '';

  try {
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const b64u = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const unsigned = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u({
      iss: creds.clientEmail,
      scope: scopeStr,
      aud: 'https://oauth2.googleapis.com/token',
      exp,
      iat,
    })}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(creds.privateKey, 'base64url')}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    let tokenRes: Response;
    try {
      tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type-jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!tokenRes.ok) return '';
    const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
    if (!tokenJson.access_token) return '';
    cachedSecondaryScopedTokens.set(scopeStr, {
      accessToken: tokenJson.access_token,
      expiresAtMs: now + Math.max(300, Number(tokenJson.expires_in || 3600)) * 1000,
    });
    return tokenJson.access_token;
  } catch {
    return '';
  }
}

const distFreshnessCache = new Map<string, { checkedAtMs: number; fresh: boolean }>();

function getMaxMtimeMs(targetPath: string, depth = 0): number {
  if (depth > 8) return 0;
  try {
    const stat = fs.statSync(targetPath);
    if (!stat.isDirectory()) {
      return stat.mtimeMs;
    }
    let maxMs = 0;
    const entries = fs.readdirSync(targetPath, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === '.git' ||
        entry.name === '.netlify'
      ) {
        continue;
      }
      const childPath = path.join(targetPath, entry.name);
      const childMtime = entry.isDirectory()
        ? getMaxMtimeMs(childPath, depth + 1)
        : (() => {
            try {
              return fs.statSync(childPath).mtimeMs;
            } catch {
              return 0;
            }
          })();
      if (childMtime > maxMs) maxMs = childMtime;
    }
    return maxMs;
  } catch {
    return 0;
  }
}

export function invalidateDistFreshnessCache(baseDir?: string): void {
  if (baseDir) {
    distFreshnessCache.delete(baseDir);
    return;
  }
  distFreshnessCache.clear();
}

/**
 * Returns true when dist/index.html and dist/assets exist and were built
 * at or after the latest modification timestamp of client source files.
 */
export function isDistBundleFresh(baseDir: string): boolean {
  if (isServerlessRuntime()) return false;
  if (process.env.FORCE_VITE_DEV === 'true') return false;

  const distDir = path.resolve(baseDir, 'dist');
  const distHtml = path.join(distDir, 'index.html');
  const distAssets = path.join(distDir, 'assets');

  // Always verify dist/index.html exists even within the cache window so a
  // concurrent `vite build` (emptyOutDir) never causes ENOENT on sendFile.
  if (!fs.existsSync(distHtml) || !fs.existsSync(distAssets)) {
    distFreshnessCache.set(baseDir, { checkedAtMs: Date.now(), fresh: false });
    return false;
  }

  const now = Date.now();
  const cached = distFreshnessCache.get(baseDir);
  if (cached && now - cached.checkedAtMs < 1500) {
    return cached.fresh;
  }

  let fresh = false;
  try {
    const distMtime = fs.statSync(distHtml).mtimeMs;
    const watchedPaths = [
      path.join(baseDir, 'src'),
      path.join(baseDir, 'public'),
      path.join(baseDir, 'index.html'),
      path.join(baseDir, 'vite.config.ts'),
      path.join(baseDir, 'package.json'),
      path.join(baseDir, 'firebase-applet-config.json'),
    ];
    let latestSrcMtime = 0;
    for (const p of watchedPaths) {
      const m = getMaxMtimeMs(p);
      if (m > latestSrcMtime) latestSrcMtime = m;
    }
    fresh = latestSrcMtime > 0 && distMtime >= latestSrcMtime;
  } catch {
    fresh = false;
  }

  distFreshnessCache.set(baseDir, { checkedAtMs: now, fresh });
  return fresh;
}


