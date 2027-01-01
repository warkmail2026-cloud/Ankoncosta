import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import {
  getServerDataFilePath,
  isServerlessRuntime,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin } from './serverBilling.ts';
import type {
  NameDropAbuseReport,
  NameDropAdminConfig,
  NameDropAdminStats,
  NameDropExchangedCard,
  NameDropFieldKey,
  NameDropFieldSelection,
  NameDropPlatformType,
  NameDropSessionParticipant,
  NameDropSessionStatus,
  NameDropSessionView,
  NameDropShareIntent,
  NameDropTransportMethod,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const NAMEDROP_STORE_FILE = getServerDataFilePath('.namedrop-store.json', __dirname);

const TOKEN_HMAC_SECRET =
  (process.env.NAMEDROP_TOKEN_SECRET || '').trim() ||
  (process.env.SESSION_SECRET || '').trim() ||
  crypto.randomBytes(32).toString('hex');

const DEFAULT_ALLOWED_FIELDS: NameDropFieldSelection = {
  photo: true,
  displayName: true,
  nexusId: true,
  username: true,
  phone: true,
  email: true,
  bio: true,
  profileLink: true,
  qrCard: true,
};

const DEFAULT_CONFIG: NameDropAdminConfig = {
  enabled: true,
  androidEnabled: true,
  iosEnabled: true,
  qrFallbackEnabled: true,
  nfcEnabled: true,
  nearbyDiscoveryEnabled: true,
  tokenTtlSec: 120,
  maxSessionsPerHour: 30,
  requireMutualConsent: true,
  singleUseAntiReplay: true,
  allowedFields: { ...DEFAULT_ALLOWED_FIELDS },
  updatedAtMs: Date.now(),
};

const DEFAULT_STATS: NameDropAdminStats = {
  totalSessionsCreated: 0,
  completedExchanges: 0,
  cancelledSessions: 0,
  expiredSessions: 0,
  rejectedTokens: 0,
  rateLimitedAttempts: 0,
  byTransport: {
    nfc: 0,
    nearby_ble: 0,
    wifi_direct: 0,
    qr: 0,
    link: 0,
  },
  byPlatform: {
    android_apk: 0,
    android_web: 0,
    ios_native: 0,
    ios_web: 0,
    desktop_web: 0,
  },
  failureReasons: {},
  openAbuseReportsCount: 0,
};

interface PersistedNameDropStore {
  config: NameDropAdminConfig;
  stats: NameDropAdminStats;
  reports: NameDropAbuseReport[];
}

interface ParticipantPrivatePayload {
  phone: string;
  email: string;
  profileLink: string;
  qrToken: string;
}

interface ServerNameDropSession {
  sessionId: string;
  pairingToken: string;
  tokenNonce: string;
  shortCode: string;
  origin: string;
  transport: NameDropTransportMethod;
  status: NameDropSessionStatus;
  createdAtMs: number;
  expiresAtMs: number;
  completedAtMs?: number;
  cancelledByUid?: string;
  cancelReason?: string;
  initiator: NameDropSessionParticipant;
  peer: NameDropSessionParticipant | null;
  initiatorPrivate: ParticipantPrivatePayload;
  peerPrivate: ParticipantPrivatePayload | null;
  cardForInitiator: NameDropExchangedCard | null;
  cardForPeer: NameDropExchangedCard | null;
  listeners: Set<(viewForUid: string, view: NameDropSessionView) => void>;
  streamClients: Map<express.Response, string>;
}

const sessions = new Map<string, ServerNameDropSession>();
const tokenToSessionId = new Map<string, string>();
const shortCodeToSessionId = new Map<string, string>();
const consumedNonces = new Map<string, number>();
const createRateWindows = new Map<string, number[]>();
const joinRateWindows = new Map<string, number[]>();

let storeCache: PersistedNameDropStore | null = null;

function cloneDefaultStore(): PersistedNameDropStore {
  return {
    config: {
      ...DEFAULT_CONFIG,
      allowedFields: { ...DEFAULT_ALLOWED_FIELDS },
    },
    stats: {
      ...DEFAULT_STATS,
      byTransport: { ...DEFAULT_STATS.byTransport },
      byPlatform: { ...DEFAULT_STATS.byPlatform },
      failureReasons: {},
    },
    reports: [],
  };
}

function loadStore(): PersistedNameDropStore {
  if (storeCache) return storeCache;
  if (!isServerlessRuntime()) {
    try {
      if (fs.existsSync(NAMEDROP_STORE_FILE)) {
        const raw = fs.readFileSync(NAMEDROP_STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedNameDropStore>;
        const base = cloneDefaultStore();
        storeCache = {
          config: {
            ...base.config,
            ...(parsed.config || {}),
            allowedFields: {
              ...base.config.allowedFields,
              ...(parsed.config?.allowedFields || {}),
            },
          },
          stats: {
            ...base.stats,
            ...(parsed.stats || {}),
            byTransport: {
              ...base.stats.byTransport,
              ...(parsed.stats?.byTransport || {}),
            },
            byPlatform: {
              ...base.stats.byPlatform,
              ...(parsed.stats?.byPlatform || {}),
            },
            failureReasons: {
              ...(parsed.stats?.failureReasons || {}),
            },
          },
          reports: Array.isArray(parsed.reports) ? parsed.reports.slice(0, 200) : [],
        };
        return storeCache;
      }
    } catch {
      // ignore corrupt store file and reset cleanly
    }
  }
  storeCache = cloneDefaultStore();
  return storeCache;
}

function persistStore(): void {
  const store = loadStore();
  store.stats.openAbuseReportsCount = store.reports.filter((r) => r.status === 'open').length;
  if (isServerlessRuntime()) return;
  try {
    fs.writeFileSync(NAMEDROP_STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // ignore disk persistence failures in read-only environments
  }
}

function recordFailureReason(code: string): void {
  const store = loadStore();
  store.stats.failureReasons[code] = (store.stats.failureReasons[code] || 0) + 1;
  persistStore();
}

function sanitizeString(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function normalizePlatform(raw: unknown): NameDropPlatformType {
  const s = sanitizeString(raw, 32);
  if (
    s === 'android_apk' ||
    s === 'android_web' ||
    s === 'ios_native' ||
    s === 'ios_web' ||
    s === 'desktop_web'
  ) {
    return s;
  }
  return 'desktop_web';
}

function normalizeTransport(raw: unknown): NameDropTransportMethod {
  const s = sanitizeString(raw, 32);
  if (
    s === 'nfc' ||
    s === 'nearby_ble' ||
    s === 'wifi_direct' ||
    s === 'qr' ||
    s === 'link'
  ) {
    return s;
  }
  return 'qr';
}

function normalizeIntent(raw: unknown): NameDropShareIntent {
  const s = sanitizeString(raw, 24);
  if (s === 'share' || s === 'receive' || s === 'mutual') return s;
  return 'mutual';
}

function sanitizeFieldSelection(
  raw: unknown,
  allowed: NameDropFieldSelection
): NameDropFieldSelection {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<NameDropFieldSelection>;
  // Phone & email default to false unless explicitly selected by the user
  return {
    photo: allowed.photo && (obj.photo !== undefined ? Boolean(obj.photo) : true),
    displayName: allowed.displayName && (obj.displayName !== undefined ? Boolean(obj.displayName) : true),
    nexusId: allowed.nexusId && (obj.nexusId !== undefined ? Boolean(obj.nexusId) : true),
    username: allowed.username && (obj.username !== undefined ? Boolean(obj.username) : true),
    phone: allowed.phone && Boolean(obj.phone),
    email: allowed.email && Boolean(obj.email),
    bio: allowed.bio && (obj.bio !== undefined ? Boolean(obj.bio) : true),
    profileLink: allowed.profileLink && (obj.profileLink !== undefined ? Boolean(obj.profileLink) : true),
    qrCard: allowed.qrCard && (obj.qrCard !== undefined ? Boolean(obj.qrCard) : true),
  };
}

function signPairingPayload(payload: {
  sid: string;
  nonce: string;
  iat: number;
  exp: number;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_HMAC_SECRET)
    .update(encoded)
    .digest('base64url');
  return `nd1.${encoded}.${sig}`;
}

export function verifyPairingTokenSignature(token: string): {
  sid: string;
  nonce: string;
  iat: number;
  exp: number;
} | null {
  const clean = token.trim();
  const parts = clean.split('.');
  if (parts.length !== 3 || parts[0] !== 'nd1') return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto
    .createHmac('sha256', TOKEN_HMAC_SECRET)
    .update(encoded)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sid?: unknown;
      nonce?: unknown;
      iat?: unknown;
      exp?: unknown;
    };
    if (
      typeof decoded.sid !== 'string' ||
      typeof decoded.nonce !== 'string' ||
      typeof decoded.iat !== 'number' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }
    return {
      sid: decoded.sid,
      nonce: decoded.nonce,
      iat: decoded.iat,
      exp: decoded.exp,
    };
  } catch {
    return null;
  }
}

function extractRawPairingTokenOrCode(rawInput: string): {
  token?: string;
  shortCode?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return {};
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const qToken = parsed.searchParams.get('nxnd') || parsed.searchParams.get('token');
      if (qToken && qToken.trim()) {
        return extractRawPairingTokenOrCode(qToken);
      }
    } catch {
      return {};
    }
  } else if (/^nexus-namedrop:\/\//i.test(trimmed)) {
    const stripped = trimmed.replace(/^nexus-namedrop:\/\//i, '').replace(/^\/+/, '');
    return extractRawPairingTokenOrCode(stripped);
  }

  if (trimmed.startsWith('nd1.')) {
    return { token: trimmed };
  }
  const code = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length >= 6 && code.length <= 8) {
    return { shortCode: code };
  }
  return {};
}

function generateShortCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i += 1) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!shortCodeToSessionId.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function checkRateLimit(
  bucket: Map<string, number[]>,
  key: string,
  windowMs: number,
  maxHits: number
): boolean {
  const now = Date.now();
  const list = (bucket.get(key) || []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxHits) {
    bucket.set(key, list);
    return false;
  }
  list.push(now);
  bucket.set(key, list);
  return true;
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [sid, session] of sessions.entries()) {
    if (
      (session.status === 'waiting' || session.status === 'connected') &&
      now > session.expiresAtMs
    ) {
      session.status = 'expired';
      session.initiatorPrivate = { phone: '', email: '', profileLink: '', qrToken: '' };
      session.peerPrivate = null;
      const store = loadStore();
      store.stats.expiredSessions += 1;
      persistStore();
      broadcastSessionState(session);
    }
    // Prune sessions older than 25 minutes from memory
    if (now - session.createdAtMs > 25 * 60_000) {
      for (const [res] of session.streamClients.entries()) {
        try {
          res.end();
        } catch {
          // ignore stream close error
        }
      }
      session.streamClients.clear();
      tokenToSessionId.delete(session.pairingToken);
      shortCodeToSessionId.delete(session.shortCode);
      sessions.delete(sid);
    }
  }
  for (const [nonce, exp] of consumedNonces.entries()) {
    if (now - exp > 30 * 60_000) {
      consumedNonces.delete(nonce);
    }
  }
}

function buildExchangedCard(
  sender: NameDropSessionParticipant,
  senderPrivate: ParticipantPrivatePayload,
  allowed: NameDropFieldSelection
): NameDropExchangedCard | null {
  if (sender.intent === 'receive') {
    return null;
  }
  const fields: NameDropFieldKey[] = [];
  const sel = sender.selectedFields;

  const pick = (key: NameDropFieldKey): boolean => Boolean(sel[key] && allowed[key]);

  if (pick('photo')) fields.push('photo');
  if (pick('displayName')) fields.push('displayName');
  if (pick('nexusId')) fields.push('nexusId');
  if (pick('username')) fields.push('username');
  if (pick('bio')) fields.push('bio');
  if (pick('phone') && senderPrivate.phone) fields.push('phone');
  if (pick('email') && senderPrivate.email) fields.push('email');
  if (pick('profileLink') && senderPrivate.profileLink) fields.push('profileLink');
  if (pick('qrCard') && senderPrivate.qrToken) fields.push('qrCard');

  return {
    uid: sender.uid,
    nexusId: pick('nexusId') ? sender.nexusId : 'NEXUS Member',
    displayName: pick('displayName') ? sender.displayName : sender.username || 'NEXUS User',
    username: pick('username') ? sender.username : '@nexus_member',
    avatarUrl: pick('photo') ? sender.avatarUrl : undefined,
    avatarColor: sender.avatarColor,
    verified: Boolean(sender.verified),
    bio: pick('bio') ? sender.bio : undefined,
    phone: pick('phone') && senderPrivate.phone ? senderPrivate.phone : undefined,
    email: pick('email') && senderPrivate.email ? senderPrivate.email : undefined,
    profileLink:
      pick('profileLink') && senderPrivate.profileLink ? senderPrivate.profileLink : undefined,
    qrToken: pick('qrCard') && senderPrivate.qrToken ? senderPrivate.qrToken : undefined,
    sharedFields: fields,
    exchangedAtMs: Date.now(),
  };
}

function buildPublicParticipantSnapshot(
  participant: NameDropSessionParticipant
): NameDropSessionParticipant {
  // Never exposes private phone/email during waiting or connected preview phases
  return {
    uid: participant.uid,
    nexusId: participant.nexusId,
    displayName: participant.displayName,
    username: participant.username,
    avatarUrl: participant.selectedFields.photo ? participant.avatarUrl : undefined,
    avatarColor: participant.avatarColor,
    verified: Boolean(participant.verified),
    bio: participant.selectedFields.bio ? participant.bio : undefined,
    platform: participant.platform,
    intent: participant.intent,
    selectedFields: { ...participant.selectedFields },
    approved: participant.approved,
    rejected: participant.rejected,
    joinedAtMs: participant.joinedAtMs,
  };
}

function buildSessionViewForUid(
  session: ServerNameDropSession,
  viewerUid: string
): NameDropSessionView {
  const isInitiator = viewerUid === session.initiator.uid;
  const receivedCard =
    session.status === 'completed'
      ? isInitiator
        ? session.cardForInitiator
        : session.cardForPeer
      : null;
  const myDeliveredCard =
    session.status === 'completed'
      ? isInitiator
        ? session.cardForPeer
        : session.cardForInitiator
      : null;

  return {
    sessionId: session.sessionId,
    pairingToken: session.pairingToken,
    shortCode: session.shortCode,
    qrLink: `${session.origin}/?nxnd=${encodeURIComponent(session.pairingToken)}`,
    transport: session.transport,
    status: session.status,
    createdAtMs: session.createdAtMs,
    expiresAtMs: session.expiresAtMs,
    completedAtMs: session.completedAtMs,
    cancelledByUid: session.cancelledByUid,
    cancelReason: session.cancelReason,
    initiator: buildPublicParticipantSnapshot(session.initiator),
    peer: session.peer ? buildPublicParticipantSnapshot(session.peer) : null,
    receivedCard,
    myDeliveredCard,
  };
}

function broadcastSessionState(session: ServerNameDropSession): void {
  for (const [res, viewerUid] of session.streamClients.entries()) {
    try {
      const view = buildSessionViewForUid(session, viewerUid);
      res.write(`event: session\ndata: ${JSON.stringify(view)}\n\n`);
    } catch {
      session.streamClients.delete(res);
    }
  }
}

function validatePlatformAndTransport(
  config: NameDropAdminConfig,
  platform: NameDropPlatformType,
  transport: NameDropTransportMethod
): { ok: true } | { ok: false; code: string; message: string } {
  if (!config.enabled) {
    return {
      ok: false,
      code: 'feature_disabled',
      message: 'NEXUS NameDrop Pro is currently disabled by an administrator.',
    };
  }
  if ((platform === 'android_apk' || platform === 'android_web') && !config.androidEnabled) {
    return {
      ok: false,
      code: 'android_disabled',
      message: 'Android NameDrop sharing is disabled by administrator policy.',
    };
  }
  if ((platform === 'ios_native' || platform === 'ios_web') && !config.iosEnabled) {
    return {
      ok: false,
      code: 'ios_disabled',
      message: 'iOS NameDrop sharing is disabled by administrator policy.',
    };
  }
  if (transport === 'qr' && !config.qrFallbackEnabled) {
    return {
      ok: false,
      code: 'qr_disabled',
      message: 'QR NameDrop sharing is currently disabled by administrator policy.',
    };
  }
  if (transport === 'nfc' && !config.nfcEnabled) {
    return {
      ok: false,
      code: 'nfc_disabled',
      message: 'NFC NameDrop sharing is currently disabled by administrator policy.',
    };
  }
  if (
    (transport === 'nearby_ble' || transport === 'wifi_direct') &&
    !config.nearbyDiscoveryEnabled
  ) {
    return {
      ok: false,
      code: 'nearby_disabled',
      message: 'Nearby discovery sharing is currently disabled by administrator policy.',
    };
  }
  return { ok: true };
}

function resolveRequestOrigin(req: express.Request): string {
  const configured = sanitizeString(process.env.APP_URL, 240).replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const host = sanitizeString(req.get('x-forwarded-host') || req.get('host'), 160);
  const proto =
    sanitizeString(req.get('x-forwarded-proto'), 12).split(',')[0].trim() ||
    (req.secure ? 'https' : 'http');
  if (host) return `${proto}://${host}`;
  return 'https://nexuschatx.app';
}

function resolveParticipantInput(
  decoded: { uid: string; email?: string },
  body: Record<string, unknown>,
  config: NameDropAdminConfig
): {
  participant: NameDropSessionParticipant;
  priv: ParticipantPrivatePayload;
  platform: NameDropPlatformType;
} {
  const profileObj = (body.profile && typeof body.profile === 'object'
    ? body.profile
    : {}) as Record<string, unknown>;
  const platform = normalizePlatform(body.platform);
  const intent = normalizeIntent(body.intent);
  const selectedFields = sanitizeFieldSelection(body.selectedFields, config.allowedFields);

  const displayName =
    sanitizeString(profileObj.displayName || profileObj.name, 80) || 'NEXUS Member';
  const rawUsername = sanitizeString(profileObj.username, 60) || `user_${decoded.uid.slice(0, 6)}`;
  const username = rawUsername.startsWith('@') ? rawUsername : `@${rawUsername}`;
  const nexusId =
    sanitizeString(profileObj.nexusId, 64) || `NX-${decoded.uid.slice(0, 8).toUpperCase()}`;

  const participant: NameDropSessionParticipant = {
    uid: decoded.uid,
    nexusId,
    displayName,
    username,
    avatarUrl: sanitizeString(profileObj.avatarUrl, 65000) || undefined,
    avatarColor: sanitizeString(profileObj.avatarColor, 24) || '#00A884',
    verified: Boolean(profileObj.verified),
    bio: sanitizeString(profileObj.bio || profileObj.about, 220) || undefined,
    platform,
    intent,
    selectedFields,
    approved: false,
    rejected: false,
    joinedAtMs: Date.now(),
  };

  const cleanHandle = username.replace(/^@/, '');
  const originFallback = sanitizeString(body.origin, 200) || 'https://nexuschatx.app';
  const priv: ParticipantPrivatePayload = {
    phone: sanitizeString(profileObj.phone, 40),
    email: sanitizeString(profileObj.email || decoded.email, 120),
    profileLink:
      sanitizeString(profileObj.profileLink, 240) ||
      `${originFallback}/?user=${encodeURIComponent(cleanHandle)}`,
    qrToken: sanitizeString(profileObj.qrToken, 160) || `u:${decoded.uid}`,
  };

  return { participant, priv, platform };
}

export function registerNameDropRoutes(app: express.Express): void {
  // Public / user-readable policy (no admin secrets, no analytics PII)
  app.get('/api/namedrop/config', async (_req, res) => {
    const store = loadStore();
    res.json({
      ok: true,
      config: store.config,
    });
  });

  // Create a temporary expiring pairing session
  app.post('/api/namedrop/session/create', async (req, res) => {
    try {
      cleanupExpiredSessions();
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const transport = normalizeTransport(body.transport);
      const { participant, priv, platform } = resolveParticipantInput(decoded, body, store.config);

      const gate = validatePlatformAndTransport(store.config, platform, transport);
      if (!gate.ok) {
        recordFailureReason(gate.code);
        res.status(403).json({ ok: false, error: gate.message, code: gate.code });
        return;
      }

      const maxPerHour = Math.max(5, Math.min(200, store.config.maxSessionsPerHour || 30));
      const ipKey = sanitizeString(req.ip, 64) || 'unknown_ip';
      if (
        !checkRateLimit(createRateWindows, `u:${decoded.uid}`, 3600_000, maxPerHour) ||
        !checkRateLimit(createRateWindows, `ip:${ipKey}`, 3600_000, maxPerHour * 2)
      ) {
        store.stats.rateLimitedAttempts += 1;
        recordFailureReason('rate_limited');
        res.status(429).json({
          ok: false,
          error: 'Too many NameDrop sessions created recently. Please wait before trying again.',
          code: 'rate_limited',
        });
        return;
      }

      // Close any lingering waiting session started by this same user to prevent stale duplicates
      for (const existing of sessions.values()) {
        if (existing.initiator.uid === decoded.uid && existing.status === 'waiting') {
          existing.status = 'cancelled';
          existing.cancelledByUid = decoded.uid;
          existing.cancelReason = 'Replaced by a new NameDrop session.';
          broadcastSessionState(existing);
        }
      }

      const now = Date.now();
      const ttlMs = Math.max(30, Math.min(600, store.config.tokenTtlSec || 120)) * 1000;
      const expiresAtMs = now + ttlMs;
      const sessionId = `nd_${now.toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
      const tokenNonce = crypto.randomBytes(12).toString('hex');
      const shortCode = generateShortCode();
      const pairingToken = signPairingPayload({
        sid: sessionId,
        nonce: tokenNonce,
        iat: now,
        exp: expiresAtMs,
      });

      const origin = resolveRequestOrigin(req);
      const session: ServerNameDropSession = {
        sessionId,
        pairingToken,
        tokenNonce,
        shortCode,
        origin,
        transport,
        status: 'waiting',
        createdAtMs: now,
        expiresAtMs,
        initiator: participant,
        peer: null,
        initiatorPrivate: {
          ...priv,
          profileLink:
            priv.profileLink ||
            `${origin}/?user=${encodeURIComponent(participant.username.replace(/^@/, ''))}`,
        },
        peerPrivate: null,
        cardForInitiator: null,
        cardForPeer: null,
        listeners: new Set(),
        streamClients: new Map(),
      };

      sessions.set(sessionId, session);
      tokenToSessionId.set(pairingToken, sessionId);
      shortCodeToSessionId.set(shortCode, sessionId);

      store.stats.totalSessionsCreated += 1;
      store.stats.byPlatform[platform] = (store.stats.byPlatform[platform] || 0) + 1;
      persistStore();

      res.json({
        ok: true,
        session: buildSessionViewForUid(session, decoded.uid),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start NameDrop session.';
      const status = /authorization|token|expired|bearer/i.test(msg) ? 401 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  // Join an active pairing session by signed pairingToken, ?nxnd= URL, or 6-char shortCode
  app.post('/api/namedrop/session/join', async (req, res) => {
    try {
      cleanupExpiredSessions();
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;

      const ipKey = sanitizeString(req.ip, 64) || 'unknown_ip';
      if (
        !checkRateLimit(joinRateWindows, `j:${decoded.uid}`, 300_000, 25) ||
        !checkRateLimit(joinRateWindows, `jip:${ipKey}`, 300_000, 40)
      ) {
        store.stats.rateLimitedAttempts += 1;
        recordFailureReason('join_rate_limited');
        res.status(429).json({
          ok: false,
          error: 'Too many pairing attempts. Please wait a few minutes.',
          code: 'rate_limited',
        });
        return;
      }

      const rawInput = sanitizeString(
        body.pairingToken || body.token || body.rawInput || body.shortCode,
        700
      );
      const parsed = extractRawPairingTokenOrCode(rawInput);

      let targetSession: ServerNameDropSession | undefined;
      if (parsed.token) {
        const verified = verifyPairingTokenSignature(parsed.token);
        if (!verified) {
          store.stats.rejectedTokens += 1;
          recordFailureReason('invalid_signature');
          res.status(400).json({
            ok: false,
            error: 'Invalid or tampered pairing token.',
            code: 'invalid_token',
          });
          return;
        }
        if (Date.now() > verified.exp) {
          store.stats.rejectedTokens += 1;
          recordFailureReason('expired_token');
          res.status(410).json({
            ok: false,
            error: 'This pairing token has expired. Ask your friend to start a fresh NameDrop.',
            code: 'expired_token',
          });
          return;
        }
        if (store.config.singleUseAntiReplay && consumedNonces.has(verified.nonce)) {
          store.stats.rejectedTokens += 1;
          recordFailureReason('replay_blocked');
          res.status(409).json({
            ok: false,
            error: 'This NameDrop pairing token has already been used.',
            code: 'replay_blocked',
          });
          return;
        }
        targetSession = sessions.get(verified.sid);
      } else if (parsed.shortCode) {
        const sid = shortCodeToSessionId.get(parsed.shortCode);
        if (sid) targetSession = sessions.get(sid);
      }

      if (!targetSession) {
        store.stats.rejectedTokens += 1;
        recordFailureReason('session_not_found');
        res.status(404).json({
          ok: false,
          error: 'NameDrop session not found or already expired.',
          code: 'not_found',
        });
        return;
      }

      if (targetSession.status === 'expired' || Date.now() > targetSession.expiresAtMs) {
        targetSession.status = 'expired';
        store.stats.rejectedTokens += 1;
        recordFailureReason('expired_session');
        res.status(410).json({
          ok: false,
          error: 'This NameDrop session has expired.',
          code: 'expired',
        });
        return;
      }

      if (targetSession.status === 'cancelled' || targetSession.status === 'completed') {
        store.stats.rejectedTokens += 1;
        recordFailureReason('session_closed');
        res.status(409).json({
          ok: false,
          error: `This NameDrop session is already ${targetSession.status}.`,
          code: 'session_closed',
        });
        return;
      }

      if (targetSession.initiator.uid === decoded.uid) {
        res.status(400).json({
          ok: false,
          error: 'You cannot connect a NameDrop session to the same signed-in account.',
          code: 'same_account',
        });
        return;
      }

      if (targetSession.peer && targetSession.peer.uid !== decoded.uid) {
        store.stats.rejectedTokens += 1;
        recordFailureReason('session_busy');
        res.status(409).json({
          ok: false,
          error: 'Another device is already paired to this NameDrop session.',
          code: 'session_busy',
        });
        return;
      }

      const transportOverride = body.transport
        ? normalizeTransport(body.transport)
        : targetSession.transport;
      const { participant, priv, platform } = resolveParticipantInput(decoded, body, store.config);
      const gate = validatePlatformAndTransport(store.config, platform, transportOverride);
      if (!gate.ok) {
        recordFailureReason(gate.code);
        res.status(403).json({ ok: false, error: gate.message, code: gate.code });
        return;
      }

      // Single-use anti-replay lock: consume nonce as soon as second phone pairs
      consumedNonces.set(targetSession.tokenNonce, targetSession.expiresAtMs);

      // Extend interaction window cleanly (90s to review/approve once paired)
      targetSession.expiresAtMs = Math.max(targetSession.expiresAtMs, Date.now() + 90_000);
      targetSession.transport = transportOverride;
      targetSession.peer = participant;
      targetSession.peerPrivate = {
        ...priv,
        profileLink:
          priv.profileLink ||
          `${targetSession.origin}/?user=${encodeURIComponent(participant.username.replace(/^@/, ''))}`,
      };
      targetSession.status = 'connected';
      // Reset initiator approval on fresh connect so consent is explicit after seeing the peer
      targetSession.initiator.approved = false;
      targetSession.initiator.rejected = false;

      store.stats.byPlatform[platform] = (store.stats.byPlatform[platform] || 0) + 1;
      persistStore();

      broadcastSessionState(targetSession);

      res.json({
        ok: true,
        session: buildSessionViewForUid(targetSession, decoded.uid),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to join NameDrop session.';
      const status = /authorization|token|expired|bearer/i.test(msg) ? 401 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  // Poll / inspect current session state (initiator or joined peer only)
  app.get('/api/namedrop/session/:sessionId', async (req, res) => {
    try {
      cleanupExpiredSessions();
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const session = sessions.get(sanitizeString(req.params.sessionId, 80));
      if (!session) {
        res.status(404).json({ ok: false, error: 'Session not found.' });
        return;
      }
      if (decoded.uid !== session.initiator.uid && decoded.uid !== session.peer?.uid) {
        res.status(403).json({ ok: false, error: 'Forbidden.' });
        return;
      }
      res.json({
        ok: true,
        session: buildSessionViewForUid(session, decoded.uid),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(401).json({ ok: false, error: msg });
    }
  });

  // Authenticated Server-Sent Events stream for real-time two-phone sync
  app.get('/api/namedrop/session/:sessionId/stream', async (req, res) => {
    try {
      cleanupExpiredSessions();
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const session = sessions.get(sanitizeString(req.params.sessionId, 80));
      if (!session) {
        res.status(404).json({ ok: false, error: 'Session not found.' });
        return;
      }
      if (decoded.uid !== session.initiator.uid && decoded.uid !== session.peer?.uid) {
        res.status(403).json({ ok: false, error: 'Forbidden.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      session.streamClients.set(res, decoded.uid);
      res.write(`event: session\ndata: ${JSON.stringify(buildSessionViewForUid(session, decoded.uid))}\n\n`);

      const keepalive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepalive);
          session.streamClients.delete(res);
        }
      }, 15_000);

      req.on('close', () => {
        clearInterval(keepalive);
        session.streamClients.delete(res);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized stream.';
      if (!res.headersSent) {
        res.status(401).json({ ok: false, error: msg });
      }
    }
  });

  // Update Share/Receive intent and selected fields (automatically resets prior approvals)
  app.post('/api/namedrop/session/:sessionId/selection', async (req, res) => {
    try {
      cleanupExpiredSessions();
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const session = sessions.get(sanitizeString(req.params.sessionId, 80));
      if (!session) {
        res.status(404).json({ ok: false, error: 'Session not found.' });
        return;
      }
      if (session.status !== 'waiting' && session.status !== 'connected') {
        res.status(409).json({ ok: false, error: `Session is already ${session.status}.` });
        return;
      }
      const isInitiator = decoded.uid === session.initiator.uid;
      const isPeer = decoded.uid === session.peer?.uid;
      if (!isInitiator && !isPeer) {
        res.status(403).json({ ok: false, error: 'Forbidden.' });
        return;
      }

      const store = loadStore();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const target = isInitiator ? session.initiator : (session.peer as NameDropSessionParticipant);

      if (body.intent !== undefined) {
        target.intent = normalizeIntent(body.intent);
      }
      if (body.selectedFields !== undefined) {
        target.selectedFields = sanitizeFieldSelection(
          body.selectedFields,
          store.config.allowedFields
        );
      }

      // Security invariant: changing shared fields invalidates prior approval on both sides
      session.initiator.approved = false;
      if (session.peer) session.peer.approved = false;

      broadcastSessionState(session);
      res.json({
        ok: true,
        session: buildSessionViewForUid(session, decoded.uid),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update field selection.';
      const status = /authorization|token|expired|bearer/i.test(msg) ? 401 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  // Explicit two-way approval or rejection
  app.post('/api/namedrop/session/:sessionId/respond', async (req, res) => {
    try {
      cleanupExpiredSessions();
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const session = sessions.get(sanitizeString(req.params.sessionId, 80));
      if (!session) {
        res.status(404).json({ ok: false, error: 'Session not found.' });
        return;
      }
      const isInitiator = decoded.uid === session.initiator.uid;
      const isPeer = decoded.uid === session.peer?.uid;
      if (!isInitiator && !isPeer) {
        res.status(403).json({ ok: false, error: 'Forbidden.' });
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const action = sanitizeString(body.action, 20);

      if (action === 'reject' || action === 'cancel') {
        if (session.status !== 'completed') {
          session.status = 'cancelled';
          session.cancelledByUid = decoded.uid;
          session.cancelReason =
            sanitizeString(body.reason, 120) || 'Exchange declined by user.';
          if (isInitiator) session.initiator.rejected = true;
          else if (session.peer) session.peer.rejected = true;
          session.initiatorPrivate = { phone: '', email: '', profileLink: '', qrToken: '' };
          session.peerPrivate = null;
          consumedNonces.set(session.tokenNonce, Date.now() + 600_000);
          const store = loadStore();
          store.stats.cancelledSessions += 1;
          persistStore();
          broadcastSessionState(session);
        }
        res.json({
          ok: true,
          session: buildSessionViewForUid(session, decoded.uid),
        });
        return;
      }

      if (session.status !== 'connected' || !session.peer || !session.peerPrivate) {
        res.status(409).json({
          ok: false,
          error: 'Both phones must be connected before confirming exchange.',
        });
        return;
      }

      if (action !== 'approve') {
        res.status(400).json({ ok: false, error: 'Action must be "approve" or "reject".' });
        return;
      }

      const store = loadStore();
      if (isInitiator) {
        if (body.intent !== undefined) session.initiator.intent = normalizeIntent(body.intent);
        if (body.selectedFields !== undefined) {
          session.initiator.selectedFields = sanitizeFieldSelection(
            body.selectedFields,
            store.config.allowedFields
          );
        }
        session.initiator.approved = true;
      } else {
        if (body.intent !== undefined) session.peer.intent = normalizeIntent(body.intent);
        if (body.selectedFields !== undefined) {
          session.peer.selectedFields = sanitizeFieldSelection(
            body.selectedFields,
            store.config.allowedFields
          );
        }
        session.peer.approved = true;
      }

      // Exchange ONLY once BOTH users have explicitly confirmed
      if (session.initiator.approved && session.peer.approved) {
        session.cardForPeer = buildExchangedCard(
          session.initiator,
          session.initiatorPrivate,
          store.config.allowedFields
        );
        session.cardForInitiator = buildExchangedCard(
          session.peer,
          session.peerPrivate,
          store.config.allowedFields
        );
        session.status = 'completed';
        session.completedAtMs = Date.now();
        // Scrub transient raw contact snapshots after sealing approved cards
        session.initiatorPrivate = { phone: '', email: '', profileLink: '', qrToken: '' };
        session.peerPrivate = null;
        consumedNonces.set(session.tokenNonce, Date.now() + 600_000);

        store.stats.completedExchanges += 1;
        store.stats.byTransport[session.transport] =
          (store.stats.byTransport[session.transport] || 0) + 1;
        persistStore();
      }

      broadcastSessionState(session);
      res.json({
        ok: true,
        session: buildSessionViewForUid(session, decoded.uid),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to confirm exchange.';
      const status = /authorization|token|expired|bearer/i.test(msg) ? 401 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  // Report abuse from a NameDrop pairing session
  app.post('/api/namedrop/report', async (req, res) => {
    try {
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const sessionId = sanitizeString(body.sessionId, 80);
      const reportedUid = sanitizeString(body.reportedUid, 128);
      const reason = sanitizeString(body.reason, 400);
      if (!reportedUid || reason.length < 3) {
        res.status(400).json({ ok: false, error: 'Provide reported user and reason.' });
        return;
      }

      const store = loadStore();
      const report: NameDropAbuseReport = {
        id: `ndr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        sessionId: sessionId || 'unknown',
        reporterUid: decoded.uid,
        reportedUid,
        reason,
        transport: normalizeTransport(body.transport),
        status: 'open',
        createdAtMs: Date.now(),
      };
      store.reports.unshift(report);
      if (store.reports.length > 200) store.reports.length = 200;
      persistStore();

      res.json({ ok: true, reportId: report.id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to file NameDrop report.';
      const status = /authorization|token|expired|bearer/i.test(msg) ? 401 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  // =========================================================================
  // ADMIN PANEL: NEXUS NAME DROP PRO
  // =========================================================================
  app.get('/api/namedrop/admin/dashboard', async (req, res) => {
    try {
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const allowed = await isAuthorizedAdmin(decoded.uid, decoded.email, idToken);
      if (!allowed) {
        res.status(403).json({ ok: false, error: 'Administrator access required.' });
        return;
      }
      cleanupExpiredSessions();
      const store = loadStore();
      res.json({
        ok: true,
        config: store.config,
        stats: store.stats,
        reports: store.reports,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized.';
      res.status(401).json({ ok: false, error: msg });
    }
  });

  app.put('/api/namedrop/admin/config', async (req, res) => {
    try {
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const allowed = await isAuthorizedAdmin(decoded.uid, decoded.email, idToken);
      if (!allowed) {
        res.status(403).json({ ok: false, error: 'Administrator access required.' });
        return;
      }
      const store = loadStore();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const next = { ...store.config };
      if (typeof body.enabled === 'boolean') next.enabled = body.enabled;
      if (typeof body.androidEnabled === 'boolean') next.androidEnabled = body.androidEnabled;
      if (typeof body.iosEnabled === 'boolean') next.iosEnabled = body.iosEnabled;
      if (typeof body.qrFallbackEnabled === 'boolean') next.qrFallbackEnabled = body.qrFallbackEnabled;
      if (typeof body.nfcEnabled === 'boolean') next.nfcEnabled = body.nfcEnabled;
      if (typeof body.nearbyDiscoveryEnabled === 'boolean') {
        next.nearbyDiscoveryEnabled = body.nearbyDiscoveryEnabled;
      }
      if (typeof body.requireMutualConsent === 'boolean') {
        next.requireMutualConsent = body.requireMutualConsent;
      }
      if (typeof body.singleUseAntiReplay === 'boolean') {
        next.singleUseAntiReplay = body.singleUseAntiReplay;
      }
      if (typeof body.tokenTtlSec === 'number' && Number.isFinite(body.tokenTtlSec)) {
        next.tokenTtlSec = Math.max(30, Math.min(600, Math.round(body.tokenTtlSec)));
      }
      if (typeof body.maxSessionsPerHour === 'number' && Number.isFinite(body.maxSessionsPerHour)) {
        next.maxSessionsPerHour = Math.max(5, Math.min(200, Math.round(body.maxSessionsPerHour)));
      }
      if (body.allowedFields && typeof body.allowedFields === 'object') {
        const f = body.allowedFields as Partial<NameDropFieldSelection>;
        next.allowedFields = {
          photo: f.photo !== undefined ? Boolean(f.photo) : next.allowedFields.photo,
          displayName:
            f.displayName !== undefined ? Boolean(f.displayName) : next.allowedFields.displayName,
          nexusId: f.nexusId !== undefined ? Boolean(f.nexusId) : next.allowedFields.nexusId,
          username: f.username !== undefined ? Boolean(f.username) : next.allowedFields.username,
          phone: f.phone !== undefined ? Boolean(f.phone) : next.allowedFields.phone,
          email: f.email !== undefined ? Boolean(f.email) : next.allowedFields.email,
          bio: f.bio !== undefined ? Boolean(f.bio) : next.allowedFields.bio,
          profileLink:
            f.profileLink !== undefined ? Boolean(f.profileLink) : next.allowedFields.profileLink,
          qrCard: f.qrCard !== undefined ? Boolean(f.qrCard) : next.allowedFields.qrCard,
        };
      }
      next.updatedAtMs = Date.now();
      store.config = next;
      persistStore();

      res.json({ ok: true, config: store.config });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save NameDrop config.';
      const status = /authorization|token|expired|bearer/i.test(msg) ? 401 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  app.post('/api/namedrop/admin/reports/:reportId/status', async (req, res) => {
    try {
      const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const allowed = await isAuthorizedAdmin(decoded.uid, decoded.email, idToken);
      if (!allowed) {
        res.status(403).json({ ok: false, error: 'Administrator access required.' });
        return;
      }
      const reportId = sanitizeString(req.params.reportId, 80);
      const status = sanitizeString(req.body?.status, 24);
      if (status !== 'resolved' && status !== 'dismissed' && status !== 'open') {
        res.status(400).json({ ok: false, error: 'Invalid status.' });
        return;
      }
      const store = loadStore();
      const target = store.reports.find((r) => r.id === reportId);
      if (!target) {
        res.status(404).json({ ok: false, error: 'Report not found.' });
        return;
      }
      target.status = status;
      target.resolvedAtMs = Date.now();
      target.resolvedBy = decoded.email || decoded.uid;
      persistStore();

      res.json({ ok: true, report: target });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update report.';
      res.status(401).json({ ok: false, error: msg });
    }
  });
}
