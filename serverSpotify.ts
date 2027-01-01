import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Application, Request, Response } from 'express';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

interface SpotifyUserProfile {
  id: string;
  displayName: string;
  imageUrl?: string;
  product?: string;
  externalUrl?: string;
}

interface SpotifySessionPayload {
  accessToken: string;
  refreshToken?: string;
  expiresAtMs: number;
  user: SpotifyUserProfile;
  firebaseUid: string;
  updatedAtMs?: number;
}

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const COOKIE_NAME = 'cwf_spotify_session';
const SESSIONS_FILE = getServerDataFilePath('.spotify-sessions.enc', __dirname);
const SESSION_KEY_FILE = getServerDataFilePath('.spotify-session.key', __dirname);

let cachedSessionKey: Buffer | null = null;
function getSessionSecretKey(): Buffer {
  if (cachedSessionKey) return cachedSessionKey;
  const envSecret =
    process.env.SPOTIFY_SESSION_SECRET ||
    process.env.SPOTIFY_CLIENT_SECRET ||
    process.env.SESSION_SECRET ||
    '';
  if (envSecret.trim()) {
    cachedSessionKey = crypto.createHash('sha256').update(`cwf-spotify:${envSecret}`).digest();
    return cachedSessionKey;
  }
  try {
    if (fs.existsSync(SESSION_KEY_FILE)) {
      const hex = fs.readFileSync(SESSION_KEY_FILE, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        cachedSessionKey = Buffer.from(hex, 'hex');
        return cachedSessionKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(SESSION_KEY_FILE, generated.toString('hex'), { mode: 0o600 });
    cachedSessionKey = generated;
    return cachedSessionKey;
  } catch {
    cachedSessionKey = crypto.randomBytes(32);
    return cachedSessionKey;
  }
}

const STATE_COOKIE_NAME = 'cwf_spotify_oauth_nonce';

function getSpotifyCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env['SPOTIFY_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['SPOTIFY_CLIENT_SECRET'] || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function isSpotifyServerConfigured(): boolean {
  return Boolean(getSpotifyCredentials());
}

function isRequestHttps(req: Request): boolean {
  const configuredAppUrl = (process.env['APP_URL'] || process.env['SPOTIFY_REDIRECT_URI'] || '').trim();
  if (configuredAppUrl.startsWith('https://')) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwardedProto === 'https';
}

export function resolveSpotifyRedirectUri(req?: Request): string {
  const explicit = (process.env['SPOTIFY_REDIRECT_URI'] || '').trim().replace(/\/+$/, '');
  if (explicit) {
    return explicit;
  }
  const configuredAppUrl = (
    process.env['APP_URL'] ||
    process.env['URL'] ||
    process.env['DEPLOY_PRIME_URL'] ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (configuredAppUrl) {
    return `${configuredAppUrl}/api/spotify/callback`;
  }
  if (req) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
      .split(',')[0]
      .trim();
    return `${forwardedProto}://${host}/api/spotify/callback`;
  }
  return 'http://localhost:3000/api/spotify/callback';
}

function getSpotifyRedirectUri(req: Request): string {
  return resolveSpotifyRedirectUri(req);
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sealString(plainText: string): string {
  const key = getSessionSecretKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(plainText, 'utf8')), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function unsealString(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSessionSecretKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function sealSession(payload: SpotifySessionPayload): string {
  return sealString(JSON.stringify(payload));
}

function unsealSession(raw: string | undefined): SpotifySessionPayload | null {
  const decrypted = unsealString(raw);
  if (!decrypted) return null;
  try {
    const parsed = JSON.parse(decrypted) as SpotifySessionPayload;
    if (!parsed || typeof parsed.accessToken !== 'string' || !parsed.user?.id || !parsed.firebaseUid) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// Server-side encrypted session store keyed by verified Firebase UID.
// Ensures Spotify OAuth works reliably inside cross-origin AI Studio iframes even when
// CHIPS Partitioned cookies or third-party cookies are blocked/isolated from the popup.
const sessionStore = new Map<string, SpotifySessionPayload>();
let sessionStoreLoaded = false;

function ensureSessionStoreLoaded(): void {
  if (sessionStoreLoaded) return;
  sessionStoreLoaded = true;
  try {
    if (!fs.existsSync(SESSIONS_FILE)) return;
    const raw = fs.readFileSync(SESSIONS_FILE, 'utf8').trim();
    const decrypted = unsealString(raw);
    if (!decrypted) return;
    const parsed = JSON.parse(decrypted) as Record<string, SpotifySessionPayload>;
    if (parsed && typeof parsed === 'object') {
      for (const [uid, sess] of Object.entries(parsed)) {
        if (uid && sess && typeof sess.accessToken === 'string' && sess.user?.id) {
          sessionStore.set(uid, sess);
        }
      }
    }
  } catch {
    // Non-fatal: start with clean store if encrypted blob key changed
  }
}

function persistSessionStore(): void {
  try {
    const entries = Array.from(sessionStore.entries()).slice(-500);
    const obj: Record<string, SpotifySessionPayload> = {};
    for (const [uid, sess] of entries) {
      obj[uid] = sess;
    }
    fs.writeFileSync(SESSIONS_FILE, sealString(JSON.stringify(obj)), { mode: 0o600 });
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

function getStoredSession(uid: string): SpotifySessionPayload | null {
  if (!uid) return null;
  ensureSessionStoreLoaded();
  return sessionStore.get(uid) || null;
}

function setStoredSession(uid: string, payload: SpotifySessionPayload): void {
  if (!uid) return;
  ensureSessionStoreLoaded();
  sessionStore.set(uid, { ...payload, firebaseUid: uid, updatedAtMs: Date.now() });
  persistSessionStore();
}

function deleteStoredSession(uid: string): void {
  if (!uid) return;
  ensureSessionStoreLoaded();
  if (sessionStore.delete(uid)) {
    persistSessionStore();
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function appendCookieHeader(res: Response, cookieStr: string): void {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) {
    res.setHeader('Set-Cookie', cookieStr);
    return;
  }
  if (Array.isArray(prev)) {
    res.setHeader('Set-Cookie', [...prev, cookieStr]);
    return;
  }
  res.setHeader('Set-Cookie', [String(prev), cookieStr]);
}

function emitSessionCookie(req: Request, res: Response, value: string, maxAgeSeconds: number) {
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
  ];
  if (isRequestHttps(req)) {
    // Do NOT add Partitioned: CHIPS isolates cookies set in top-level OAuth popups from embedded iframes.
    attrs.push('Secure', 'SameSite=None');
  } else {
    attrs.push('SameSite=Lax');
  }
  appendCookieHeader(res, attrs.join('; '));
}

function emitStateNonceCookie(req: Request, res: Response, nonce: string, maxAgeSeconds: number) {
  const attrs = [
    `${STATE_COOKIE_NAME}=${encodeURIComponent(nonce)}`,
    'Path=/api/spotify/callback',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
  ];
  if (isRequestHttps(req)) {
    attrs.push('Secure', 'SameSite=None');
  } else {
    attrs.push('SameSite=Lax');
  }
  appendCookieHeader(res, attrs.join('; '));
}

function sanitizeSpotifyReturnTo(req: Request, rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return undefined;
  try {
    const parsed = new URL(rawUrl.trim());
    const proto = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .split(':')[0]
      .toLowerCase();

    let appHost = '';
    try {
      const appRaw = (process.env['APP_URL'] || process.env['URL'] || '').trim();
      if (appRaw) appHost = new URL(appRaw).hostname.toLowerCase();
    } catch {
      appHost = '';
    }

    const isAllowed =
      proto === 'capacitor:' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'appassets.androidplatform.net' ||
      (proto === 'https:' &&
        (host === reqHost ||
          (appHost && host === appHost) ||
          host.endsWith('.netlify.app') ||
          host.endsWith('.netlify.live') ||
          host.endsWith('.run.app') ||
          host.endsWith('.web.app') ||
          host.endsWith('.firebaseapp.com')));

    return isAllowed ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function getSafeReturnToOrigin(returnTo?: string): string {
  if (!returnTo) return '';
  try {
    const parsed = new URL(returnTo);
    return parsed.origin === 'null' ? '' : parsed.origin;
  } catch {
    return '';
  }
}

function signOAuthState(params: {
  firebaseUid: string;
  nonce: string;
  redirectUri: string;
  returnTo?: string;
}): string {
  const payload = {
    uid: params.firebaseUid,
    nonceHash: sha256Hex(params.nonce),
    redirectUri: params.redirectUri,
    exp: Date.now() + 10 * 60 * 1000,
    ...(params.returnTo ? { returnTo: params.returnTo } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecretKey())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyOAuthState(
  state: string,
  cookieNonce?: string
): { uid: string; redirectUri?: string; returnTo?: string } | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecretKey())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      uid?: string;
      nonceHash?: string;
      redirectUri?: string;
      exp?: number;
      returnTo?: string;
    };
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }

    // Browser-bound CSRF verification:
    // Require matching oauth_state_nonce cookie when present, and require it for browser popups.
    // Only allow cookie-less completion for native APK/WebView redirect flows that explicitly bound returnTo.
    const isNativeReturn =
      typeof parsed.returnTo === 'string' &&
      (parsed.returnTo.startsWith('capacitor://') ||
        parsed.returnTo.startsWith('https://appassets.androidplatform.net') ||
        parsed.returnTo.startsWith('http://localhost'));

    if (parsed.nonceHash) {
      if (cookieNonce) {
        const expectedBuf = Buffer.from(parsed.nonceHash, 'utf8');
        const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
        if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
          return null;
        }
      } else if (!isNativeReturn) {
        return null;
      }
    }

    return {
      uid: parsed.uid,
      ...(typeof parsed.redirectUri === 'string' && parsed.redirectUri
        ? { redirectUri: parsed.redirectUri }
        : {}),
      ...(typeof parsed.returnTo === 'string' && parsed.returnTo ? { returnTo: parsed.returnTo } : {}),
    };
  } catch {
    return null;
  }
}

function verifySameOriginForMutation(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const originHeader = String(req.headers.origin || '').trim();
  const refererHeader = String(req.headers.referer || '').trim();
  const checkUrl = originHeader || refererHeader;
  if (!checkUrl || !hostHeader) return false;
  try {
    const parsed = new URL(checkUrl);
    return parsed.host.toLowerCase() === hostHeader;
  } catch {
    return false;
  }
}

let cachedClientCredToken: { token: string; expiresAtMs: number } | null = null;

async function getClientCredentialsToken(clientId: string, clientSecret: string): Promise<string> {
  if (cachedClientCredToken && cachedClientCredToken.expiresAtMs > Date.now() + 30_000) {
    return cachedClientCredToken.token;
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'client_credentials' }).toString(),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(`Spotify authentication failed (${resp.status}): ${detail.slice(0, 200)}`);
  }
  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Spotify did not return an access token.');
  }
  cachedClientCredToken = {
    token: data.access_token,
    expiresAtMs: Date.now() + Math.max(60, Number(data.expires_in || 3600)) * 1000,
  };
  return data.access_token;
}

async function refreshUserSessionIfNeeded(
  session: SpotifySessionPayload,
  clientId: string,
  clientSecret: string,
  req: Request,
  res: Response
): Promise<SpotifySessionPayload> {
  if (session.expiresAtMs > Date.now() + 45_000) {
    return session;
  }
  if (!session.refreshToken) {
    deleteStoredSession(session.firebaseUid);
    throw new Error('Spotify session expired. Please reconnect your Spotify account.');
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
    }).toString(),
  });
  if (!resp.ok) {
    deleteStoredSession(session.firebaseUid);
    throw new Error('Could not refresh Spotify token. Please reconnect your account.');
  }
  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    throw new Error('Spotify refresh token response was empty.');
  }
  const updated: SpotifySessionPayload = {
    ...session,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || session.refreshToken,
    expiresAtMs: Date.now() + Math.max(60, Number(data.expires_in || 3600)) * 1000,
  };
  setStoredSession(session.firebaseUid, updated);
  emitSessionCookie(req, res, sealSession(updated), 30 * 24 * 3600);
  return updated;
}

function resolveSessionForUid(req: Request, firebaseUid: string | null): SpotifySessionPayload | null {
  if (firebaseUid) {
    const serverSess = getStoredSession(firebaseUid);
    if (serverSess) return serverSess;
  }
  const cookies = parseCookies(req);
  const cookieSess = unsealSession(cookies[COOKIE_NAME]);
  if (!cookieSess) return null;
  if (firebaseUid && cookieSess.firebaseUid !== firebaseUid) {
    return null;
  }
  return cookieSess;
}

function normalizeSpotifyTrack(raw: any) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const albumImages = Array.isArray(raw.album?.images) ? raw.album.images : [];
  const artists = Array.isArray(raw.artists)
    ? raw.artists.map((a: any) => String(a?.name || '')).filter(Boolean)
    : [];
  const id = String(raw.id);
  return {
    id,
    name: String(raw.name || 'Untitled Track'),
    artists: artists.join(', ') || 'Unknown Artist',
    artistIds: Array.isArray(raw.artists)
      ? raw.artists.map((a: any) => String(a?.id || '')).filter(Boolean)
      : [],
    albumName: String(raw.album?.name || ''),
    albumId: String(raw.album?.id || ''),
    albumArtUrl: albumImages[0]?.url ? String(albumImages[0].url) : '',
    previewUrl: typeof raw.preview_url === 'string' ? raw.preview_url : undefined,
    spotifyUrl:
      typeof raw.external_urls?.spotify === 'string'
        ? raw.external_urls.spotify
        : `https://open.spotify.com/track/${id}`,
    embedUrl: `https://open.spotify.com/embed/track/${id}?utm_source=generator&theme=0`,
    durationMs: Number(raw.duration_ms || 0),
    popularity: Number(raw.popularity || 0),
  };
}

function normalizeSpotifyArtist(raw: any) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const images = Array.isArray(raw.images) ? raw.images : [];
  const id = String(raw.id);
  return {
    id,
    name: String(raw.name || 'Artist'),
    imageUrl: images[0]?.url ? String(images[0].url) : undefined,
    genres: Array.isArray(raw.genres) ? raw.genres.slice(0, 4).map(String) : [],
    followersCount: Number(raw.followers?.total || 0),
    spotifyUrl:
      typeof raw.external_urls?.spotify === 'string'
        ? raw.external_urls.spotify
        : `https://open.spotify.com/artist/${id}`,
  };
}

function normalizeSpotifyAlbum(raw: any) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const images = Array.isArray(raw.images) ? raw.images : [];
  const artists = Array.isArray(raw.artists)
    ? raw.artists.map((a: any) => String(a?.name || '')).filter(Boolean)
    : [];
  const id = String(raw.id);
  return {
    id,
    name: String(raw.name || 'Album'),
    artists: artists.join(', ') || 'Artist',
    imageUrl: images[0]?.url ? String(images[0].url) : undefined,
    releaseDate: typeof raw.release_date === 'string' ? raw.release_date : undefined,
    totalTracks: Number(raw.total_tracks || 0),
    spotifyUrl:
      typeof raw.external_urls?.spotify === 'string'
        ? raw.external_urls.spotify
        : `https://open.spotify.com/album/${id}`,
  };
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCallbackErrorHtml(
  title: string,
  message: string,
  rawErrorForParent: string,
  targetOriginOverride?: string,
  returnTo?: string
): string {
  const safeMsgJson = JSON.stringify({ type: 'SPOTIFY_AUTH_ERROR', error: rawErrorForParent }).replace(/</g, '\\u003c');
  const safeTargetOriginJson = JSON.stringify(targetOriginOverride || '').replace(/</g, '\\u003c');
  let safeReturnUrl = '';
  if (returnTo) {
    try {
      const u = new URL(returnTo);
      u.searchParams.set('spotify_auth', 'error');
      u.searchParams.set('spotify_error', rawErrorForParent.slice(0, 180));
      safeReturnUrl = u.toString();
    } catch {
      safeReturnUrl = '';
    }
  }
  const safeReturnUrlJson = JSON.stringify(safeReturnUrl).replace(/</g, '\\u003c');

  return `<!doctype html>
<html>
<body style="background:#0B141A;color:#E9EDEF;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
  <div style="max-width:380px;">
    <h3 style="color:#f43f5e;margin:0 0 8px;">${escapeHtmlText(title)}</h3>
    <p style="color:#8696A0;font-size:13px;line-height:1.5;margin:0 0 16px;">${escapeHtmlText(message)}</p>
    <button onclick="window.close()" style="background:#202C33;color:#E9EDEF;border:1px solid #2A3942;border-radius:10px;padding:8px 16px;font-size:13px;font-weight:600;cursor:pointer;">Close Window</button>
  </div>
  <script>
    (function() {
      var payload = ${safeMsgJson};
      var targetOrigin = ${safeTargetOriginJson} || window.location.origin;
      var returnUrl = ${safeReturnUrlJson};
      try {
        if (window.opener && targetOrigin && targetOrigin !== 'null') {
          window.opener.postMessage(payload, targetOrigin);
        }
      } catch (e) {}
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          var ch = new BroadcastChannel('cwf_spotify_auth');
          ch.postMessage(payload);
          ch.close();
        }
      } catch (e) {}
      setTimeout(function() {
        if (!window.opener && returnUrl) {
          window.location.replace(returnUrl);
          return;
        }
        try { window.close(); } catch (e) {}
      }, 1500);
    })();
  </script>
</body>
</html>`;
}

export function registerSpotifyRoutes(app: Application) {
  app.get('/api/spotify/status', async (req, res) => {
    const creds = getSpotifyCredentials();
    let verifiedUid: string | null = null;
    if (/^Bearer\s+/i.test(String(req.headers.authorization || '').trim())) {
      try {
        const tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
        verifiedUid = tokenPayload.uid;
      } catch {
        verifiedUid = null;
      }
    }

    let session = resolveSessionForUid(req, verifiedUid);
    if (creds && session && session.expiresAtMs <= Date.now() + 45_000) {
      try {
        session = await refreshUserSessionIfNeeded(
          session,
          creds.clientId,
          creds.clientSecret,
          req,
          res
        );
      } catch {
        session = null;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured: Boolean(creds),
      connected: Boolean(creds && session),
      user: creds && session ? session.user : null,
      callbackUrl: getSpotifyRedirectUri(req),
    });
  });

  app.get('/api/spotify/auth/url', async (req, res) => {
    try {
      const tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
      const creds = getSpotifyCredentials();
      if (!creds) {
        res.status(503).json({
          configured: false,
          callbackUrl: getSpotifyRedirectUri(req),
          error:
            'Spotify OAuth is not configured on the server. Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in environment settings.',
        });
        return;
      }

      const redirectUri = getSpotifyRedirectUri(req);
      const safeReturnTo = sanitizeSpotifyReturnTo(req, req.query.returnTo);
      const nonce = crypto.randomBytes(24).toString('hex');
      const state = signOAuthState({
        firebaseUid: tokenPayload.uid,
        nonce,
        redirectUri,
        returnTo: safeReturnTo,
      });

      emitStateNonceCookie(req, res, nonce, 10 * 60);

      const scopes = [
        'user-read-private',
        'user-library-read',
        'playlist-read-private',
        'playlist-read-collaborative',
        'user-read-recently-played',
      ].join(' ');

      const params = new URLSearchParams({
        client_id: creds.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        state,
        scope: scopes,
        show_dialog: 'true',
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        url: `https://accounts.spotify.com/authorize?${params.toString()}`,
        redirectUri,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in required to connect Spotify.';
      res.status(401).json({ error: msg });
    }
  });

  app.get(['/api/spotify/callback', '/api/spotify/callback/'], async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const cookies = parseCookies(req);
    const cookieNonce = cookies[STATE_COOKIE_NAME];

    // Clear single-use state nonce cookie immediately
    emitStateNonceCookie(req, res, '', 0);

    if (oauthError) {
      res
        .status(400)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderCallbackErrorHtml(
            'Spotify Connection Cancelled',
            oauthError === 'access_denied'
              ? 'Spotify authorization was cancelled.'
              : `Spotify returned an error: ${oauthError}`,
            oauthError
          )
        );
      return;
    }

    const creds = getSpotifyCredentials();
    const stateData = verifyOAuthState(stateRaw, cookieNonce);
    if (!creds || !code || !stateData) {
      res
        .status(400)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderCallbackErrorHtml(
            'Invalid or Expired Spotify Auth Request',
            !creds
              ? 'Server SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET are not configured.'
              : 'Your Spotify sign-in request expired or failed browser state verification. Please close this window and try connecting again.',
            !creds
              ? 'Spotify server credentials are missing.'
              : 'Invalid or expired Spotify OAuth state. Please try connecting again.'
          )
        );
      return;
    }

    const targetOrigin = getSafeReturnToOrigin(stateData.returnTo);
    const redirectUri = stateData.redirectUri || getSpotifyRedirectUri(req);

    try {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
      const tokenResp = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }).toString(),
      });

      if (!tokenResp.ok) {
        const detail = await tokenResp.text().catch(() => '');
        const lowerDetail = detail.toLowerCase();
        const hint = lowerDetail.includes('redirect')
          ? ` Make sure this exact Redirect URI is registered in your Spotify Developer Dashboard: ${redirectUri}`
          : '';
        throw new Error(`Spotify token exchange failed (${tokenResp.status}): ${detail.slice(0, 180)}${hint}`);
      }

      const tokenJson = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!tokenJson.access_token) {
        throw new Error('Spotify did not return an access token.');
      }

      const meResp = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!meResp.ok) {
        const meDetail = await meResp.text().catch(() => '');
        throw new Error(
          meResp.status === 403
            ? 'Spotify returned 403 Forbidden. If your Spotify app is in Development Mode, add this Spotify account under User Management in the Spotify Developer Dashboard.'
            : `Failed to fetch Spotify profile (${meResp.status}): ${meDetail.slice(0, 140)}`
        );
      }
      const meJson = (await meResp.json()) as {
        id?: string;
        display_name?: string;
        images?: Array<{ url?: string }>;
        product?: string;
        external_urls?: { spotify?: string };
      };

      const user: SpotifyUserProfile = {
        id: String(meJson.id || 'spotify_user'),
        displayName: String(meJson.display_name || meJson.id || 'Spotify Listener'),
        imageUrl: meJson.images?.[0]?.url ? String(meJson.images[0].url) : undefined,
        product: typeof meJson.product === 'string' ? meJson.product : undefined,
        externalUrl:
          typeof meJson.external_urls?.spotify === 'string'
            ? meJson.external_urls.spotify
            : undefined,
      };

      const sessionPayload: SpotifySessionPayload = {
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token,
        expiresAtMs: Date.now() + Math.max(60, Number(tokenJson.expires_in || 3600)) * 1000,
        user,
        firebaseUid: stateData.uid,
      };

      setStoredSession(stateData.uid, sessionPayload);
      emitSessionCookie(req, res, sealSession(sessionPayload), 30 * 24 * 3600);

      let returnSuccessUrl = '';
      if (stateData.returnTo) {
        try {
          const u = new URL(stateData.returnTo);
          u.searchParams.set('spotify_auth', 'success');
          returnSuccessUrl = u.toString();
        } catch {
          returnSuccessUrl = stateData.returnTo;
        }
      }

      const safeSuccessPayload = JSON.stringify({ type: 'SPOTIFY_AUTH_SUCCESS', user }).replace(/</g, '\\u003c');
      const safeTargetOrigin = JSON.stringify(targetOrigin || '').replace(/</g, '\\u003c');
      const safeReturnUrl = JSON.stringify(returnSuccessUrl).replace(/</g, '\\u003c');

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html>
<body style="background:#0B141A;color:#E9EDEF;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
  <div style="max-width:340px;">
    <div style="width:48px;height:48px;border-radius:999px;background:#25D366;color:#0B141A;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;font-weight:800;font-size:22px;">✓</div>
    <h2 style="margin:0 0 8px;font-size:18px;">Spotify Connected</h2>
    <p style="margin:0 0 16px;color:#8696A0;font-size:13px;">Signed in as ${escapeHtmlText(user.displayName)}. Returning to app...</p>
    <button onclick="window.close()" style="background:#25D366;color:#0B141A;border:0;border-radius:10px;padding:8px 18px;font-size:13px;font-weight:700;cursor:pointer;">Done</button>
  </div>
  <script>
    (function() {
      var payload = ${safeSuccessPayload};
      var targetOrigin = ${safeTargetOrigin} || window.location.origin;
      var returnUrl = ${safeReturnUrl};
      try {
        if (window.opener && targetOrigin && targetOrigin !== 'null') {
          window.opener.postMessage(payload, targetOrigin);
        }
      } catch (e) {}
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          var ch = new BroadcastChannel('cwf_spotify_auth');
          ch.postMessage(payload);
          ch.close();
        }
      } catch (e) {}
      setTimeout(function() {
        if (!window.opener && returnUrl) {
          window.location.replace(returnUrl);
          return;
        }
        try { window.close(); } catch (e) {}
      }, 350);
    })();
  </script>
</body>
</html>`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Spotify authentication failed.';
      // Never return 502/503/504 from callback HTML (AI Studio proxy intercepts them)
      res
        .status(500)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderCallbackErrorHtml(
            'Spotify Authentication Error',
            msg,
            msg,
            targetOrigin,
            stateData.returnTo
          )
        );
    }
  });

  app.post('/api/spotify/disconnect', async (req, res) => {
    let verifiedUid: string | null = null;
    if (/^Bearer\s+/i.test(String(req.headers.authorization || '').trim())) {
      try {
        const tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
        verifiedUid = tokenPayload.uid;
      } catch {
        verifiedUid = null;
      }
    }

    if (!verifiedUid && !verifySameOriginForMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    if (verifiedUid) {
      deleteStoredSession(verifiedUid);
    } else {
      const cookies = parseCookies(req);
      const cookieSess = unsealSession(cookies[COOKIE_NAME]);
      if (cookieSess?.firebaseUid) {
        deleteStoredSession(cookieSess.firebaseUid);
      }
    }

    emitSessionCookie(req, res, '', 0);
    res.json({ ok: true, connected: false });
  });

  app.get('/api/spotify/search', async (req, res) => {
    let verifiedUid = '';
    try {
      const tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
      verifiedUid = tokenPayload.uid;
    } catch {
      res.status(401).json({ error: 'Authentication required to search Spotify.' });
      return;
    }

    const creds = getSpotifyCredentials();
    if (!creds) {
      res.status(503).json({
        configured: false,
        error:
          'Spotify search requires SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET configured on the server.',
      });
      return;
    }

    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) {
      res.json({ tracks: [], artists: [], albums: [], configured: true });
      return;
    }

    const rawTypes = String(req.query.type || 'track,artist,album')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s === 'track' || s === 'artist' || s === 'album');
    const types = rawTypes.length > 0 ? rawTypes.join(',') : 'track,artist,album';
    const limitNum = Math.min(20, Math.max(1, Number(req.query.limit || 10) || 10));

    try {
      let accessToken = '';
      let source: 'user_oauth' | 'client_credentials' = 'client_credentials';
      const session = resolveSessionForUid(req, verifiedUid);
      if (session) {
        try {
          const valid = await refreshUserSessionIfNeeded(
            session,
            creds.clientId,
            creds.clientSecret,
            req,
            res
          );
          accessToken = valid.accessToken;
          source = 'user_oauth';
        } catch {
          accessToken = '';
        }
      }
      if (!accessToken) {
        accessToken = await getClientCredentialsToken(creds.clientId, creds.clientSecret);
        source = 'client_credentials';
      }

      const params = new URLSearchParams({
        q,
        type: types,
        limit: String(limitNum),
      });
      const apiResp = await fetch(`https://api.spotify.com/v1/search?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!apiResp.ok) {
        const detail = await apiResp.text().catch(() => '');
        const retryAfter = apiResp.headers.get('retry-after');
        if (apiResp.status === 429 && retryAfter) {
          res.setHeader('Retry-After', retryAfter);
        }
        res.status(apiResp.status).json({
          configured: true,
          error:
            apiResp.status === 429
              ? `Spotify API rate limit reached. Please retry in ${retryAfter || 'a few'}s.`
              : apiResp.status === 403
                ? 'Spotify API access denied (403). Check your Spotify app status and Development Mode user allowlist.'
                : `Spotify API error (${apiResp.status}): ${detail.slice(0, 200)}`,
        });
        return;
      }

      const payload = (await apiResp.json()) as {
        tracks?: { items?: any[] };
        artists?: { items?: any[] };
        albums?: { items?: any[] };
      };

      const tracks = (payload.tracks?.items || [])
        .map(normalizeSpotifyTrack)
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      const artists = (payload.artists?.items || [])
        .map(normalizeSpotifyArtist)
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      const albums = (payload.albums?.items || [])
        .map(normalizeSpotifyAlbum)
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        configured: true,
        source,
        tracks,
        artists,
        albums,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Spotify search failed.';
      res.status(502).json({ configured: true, error: msg });
    }
  });

  app.get('/api/spotify/library', async (req, res) => {
    let verifiedUid = '';
    try {
      const tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
      verifiedUid = tokenPayload.uid;
    } catch {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const creds = getSpotifyCredentials();
    if (!creds) {
      res.status(503).json({ configured: false, error: 'Spotify credentials not configured.' });
      return;
    }

    const session = resolveSessionForUid(req, verifiedUid);
    if (!session) {
      res.status(401).json({ configured: true, connected: false, error: 'Spotify account not connected.' });
      return;
    }

    try {
      const valid = await refreshUserSessionIfNeeded(
        session,
        creds.clientId,
        creds.clientSecret,
        req,
        res
      );
      const [savedResp, recentResp] = await Promise.all([
        fetch('https://api.spotify.com/v1/me/tracks?limit=15', {
          headers: { Authorization: `Bearer ${valid.accessToken}` },
        }),
        fetch('https://api.spotify.com/v1/me/player/recently-played?limit=15', {
          headers: { Authorization: `Bearer ${valid.accessToken}` },
        }),
      ]);

      const warnings: string[] = [];
      if (savedResp.status === 401 || recentResp.status === 401) {
        deleteStoredSession(verifiedUid);
        emitSessionCookie(req, res, '', 0);
        res.status(401).json({
          configured: true,
          connected: false,
          error: 'Your Spotify session expired. Please reconnect your Spotify account.',
        });
        return;
      }
      if (savedResp.status === 403 || recentResp.status === 403) {
        warnings.push(
          'Spotify restricted library access (403). If your app is in Development Mode, ensure this account is added in Spotify Developer Dashboard → User Management.'
        );
      }

      const savedJson = savedResp.ok ? ((await savedResp.json()) as { items?: any[] }) : { items: [] };
      const recentJson = recentResp.ok ? ((await recentResp.json()) as { items?: any[] }) : { items: [] };

      const savedTracks = (savedJson.items || [])
        .map((item) => normalizeSpotifyTrack(item?.track))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      const recentTracks = (recentJson.items || [])
        .map((item) => normalizeSpotifyTrack(item?.track))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        configured: true,
        connected: true,
        user: valid.user,
        savedTracks,
        recentTracks,
        ...(warnings.length > 0 ? { error: warnings.join(' ') } : {}),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load Spotify library.';
      res.status(502).json({ configured: true, error: msg });
    }
  });
}
