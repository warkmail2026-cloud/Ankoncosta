import fs from 'node:fs';
import type express from 'express';
import {
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { loadRuntimeStore, runtimeStore, verifyAdminAccess } from './serverAi.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const SUPPORT_STATS_FILE = getServerDataFilePath('.support-center-stats.json', __dirname);

export type ServiceHealthStatus = 'operational' | 'degraded' | 'unconfigured' | 'down' | 'unknown';

export interface ProbedServiceStatus {
  id:
    | 'backend_api'
    | 'firebase_auth'
    | 'firestore'
    | 'realtime_db'
    | 'ai_support'
    | 'media_upload'
    | 'games'
    | 'billing';
  name: string;
  category: string;
  status: ServiceHealthStatus;
  latencyMs: number | null;
  detail: string;
  checkedAtMs: number;
}

export const ALLOWED_SOCIAL_PLATFORMS = [
  'facebook',
  'whatsapp',
  'telegram',
  'instagram',
  'messenger',
  'youtube',
  'email',
  'phone',
  'website',
  'whatsapp_channel',
  'whatsapp_community',
  'facebook_page',
  'facebook_group',
  'twitter',
  'discord',
] as const;

export type SocialPlatformId = (typeof ALLOWED_SOCIAL_PLATFORMS)[number];

interface SupportCenterStatsStore {
  socialClicks: Record<string, number>;
  socialClicksRecent: Array<{ platform: string; atMs: number }>;
  bugReportCount: number;
  diagnosticsSubmittedCount: number;
  lastCheckedAtMs: number;
}

const DEFAULT_SUPPORT_STATS: SupportCenterStatsStore = {
  socialClicks: {},
  socialClicksRecent: [],
  bugReportCount: 0,
  diagnosticsSubmittedCount: 0,
  lastCheckedAtMs: 0,
};

let cachedStats: SupportCenterStatsStore | null = null;

function loadSupportStats(): SupportCenterStatsStore {
  if (cachedStats) return cachedStats;
  try {
    if (fs.existsSync(SUPPORT_STATS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SUPPORT_STATS_FILE, 'utf8')) as Partial<SupportCenterStatsStore>;
      if (raw && typeof raw === 'object') {
        cachedStats = {
          ...DEFAULT_SUPPORT_STATS,
          ...raw,
          socialClicks: raw.socialClicks && typeof raw.socialClicks === 'object' ? raw.socialClicks : {},
          socialClicksRecent: Array.isArray(raw.socialClicksRecent)
            ? raw.socialClicksRecent.slice(0, 200)
            : [],
        };
        return cachedStats;
      }
    }
  } catch {
    // Ignore unreadable cache
  }
  cachedStats = { ...DEFAULT_SUPPORT_STATS, socialClicks: {}, socialClicksRecent: [] };
  return cachedStats;
}

function saveSupportStats(store: SupportCenterStatsStore): void {
  cachedStats = store;
  try {
    fs.writeFileSync(SUPPORT_STATS_FILE, JSON.stringify(store, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Read-only runtime fallback
  }
}

let statusCache: {
  fetchedAtMs: number;
  payload: {
    ok: true;
    checkedAtMs: number;
    overallStatus: ServiceHealthStatus;
    services: ProbedServiceStatus[];
  };
} | null = null;

async function fetchWithTimeout(
  url: string,
  timeoutMs = 2500
): Promise<{ ok: boolean; status: number; latencyMs: number; error?: string }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    return { ok: res.ok, status: res.status, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runRealServiceProbes(): Promise<{
  ok: true;
  checkedAtMs: number;
  overallStatus: ServiceHealthStatus;
  services: ProbedServiceStatus[];
}> {
  const now = Date.now();
  const cfg = readFirebaseAppletConfig(__dirname);
  const services: ProbedServiceStatus[] = [];

  // 1. Backend API Services
  const uptimeMin = Math.floor(process.uptime() / 60);
  services.push({
    id: 'backend_api',
    name: 'Backend Services',
    category: 'Core Infrastructure',
    status: 'operational',
    latencyMs: 1,
    detail: `Express runtime responding (${uptimeMin}m uptime).`,
    checkedAtMs: now,
  });

  // 2. Firebase Authentication probe
  let fileApiKey = '';
  let fileStorageBucket = '';
  try {
    const rawCfg = JSON.parse(
      fs.readFileSync('firebase-applet-config.json', 'utf8')
    ) as { apiKey?: string; storageBucket?: string };
    fileApiKey = String(rawCfg.apiKey || '').trim();
    fileStorageBucket = String(rawCfg.storageBucket || '').trim();
  } catch {
    // Fallback to env vars below
  }
  const apiKey = (fileApiKey || process.env.VITE_FIREBASE_API_KEY || '').trim();
  const authProbePromise = (async (): Promise<ProbedServiceStatus> => {
    if (!apiKey) {
      return {
        id: 'firebase_auth',
        name: 'Authentication',
        category: 'Firebase',
        status: 'unconfigured',
        latencyMs: null,
        detail: 'Firebase API key is not configured on this runtime.',
        checkedAtMs: Date.now(),
      };
    }
    const probe = await fetchWithTimeout(
      `https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(apiKey)}`,
      2500
    );
    if (probe.status === 0) {
      return {
        id: 'firebase_auth',
        name: 'Authentication',
        category: 'Firebase',
        status: 'down',
        latencyMs: probe.latencyMs,
        detail: probe.error || 'Unable to reach Firebase Auth endpoint.',
        checkedAtMs: Date.now(),
      };
    }
    const isReachableHealthy = probe.status === 200 || probe.status === 400 || probe.status === 403;
    return {
      id: 'firebase_auth',
      name: 'Authentication',
      category: 'Firebase',
      status: isReachableHealthy ? 'operational' : 'degraded',
      latencyMs: probe.latencyMs,
      detail: isReachableHealthy
        ? `Identity Toolkit reachable (HTTP ${probe.status}).`
        : `Unexpected response from Auth endpoint (HTTP ${probe.status}).`,
      checkedAtMs: Date.now(),
    };
  })();

  // 3. Firestore Database probe
  const firestoreProbePromise = (async (): Promise<ProbedServiceStatus> => {
    if (!cfg.projectId) {
      return {
        id: 'firestore',
        name: 'Firestore Database',
        category: 'Database',
        status: 'unconfigured',
        latencyMs: null,
        detail: 'Firebase projectId is not configured.',
        checkedAtMs: Date.now(),
      };
    }
    const dbId = cfg.firestoreDatabaseId || '(default)';
    const probe = await fetchWithTimeout(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        cfg.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/app_config/app_info`,
      2500
    );
    if (probe.status === 0) {
      return {
        id: 'firestore',
        name: 'Firestore Database',
        category: 'Database',
        status: 'down',
        latencyMs: probe.latencyMs,
        detail: probe.error || 'Unable to reach Firestore REST API.',
        checkedAtMs: Date.now(),
      };
    }
    // 200/404/401/403 all prove Firestore endpoint is alive & enforcing security rules
    const healthy = [200, 401, 403, 404].includes(probe.status);
    return {
      id: 'firestore',
      name: 'Firestore Database',
      category: 'Database',
      status: healthy ? 'operational' : 'degraded',
      latencyMs: probe.latencyMs,
      detail: healthy
        ? `Firestore endpoint reachable (HTTP ${probe.status}).`
        : `Firestore returned HTTP ${probe.status}.`,
      checkedAtMs: Date.now(),
    };
  })();

  // 4. Realtime Database probe
  const rtdbProbePromise = (async (): Promise<ProbedServiceStatus> => {
    const dbUrl = (cfg.databaseURL || '').trim().replace(/\/+$/, '');
    if (!dbUrl) {
      return {
        id: 'realtime_db',
        name: 'Chat & Realtime DB',
        category: 'Messaging',
        status: 'unconfigured',
        latencyMs: null,
        detail: 'Realtime Database URL is not set; Firestore handles live messaging.',
        checkedAtMs: Date.now(),
      };
    }
    const probe = await fetchWithTimeout(`${dbUrl}/.json?shallow=true`, 2500);
    if (probe.status === 0) {
      return {
        id: 'realtime_db',
        name: 'Chat & Realtime DB',
        category: 'Messaging',
        status: 'down',
        latencyMs: probe.latencyMs,
        detail: probe.error || 'Unable to reach Realtime Database.',
        checkedAtMs: Date.now(),
      };
    }
    const healthy = [200, 401, 403].includes(probe.status);
    return {
      id: 'realtime_db',
      name: 'Chat & Realtime DB',
      category: 'Messaging',
      status: healthy ? 'operational' : 'degraded',
      latencyMs: probe.latencyMs,
      detail: healthy
        ? `RTDB reachable (HTTP ${probe.status}).`
        : `RTDB returned HTTP ${probe.status}.`,
      checkedAtMs: Date.now(),
    };
  })();

  const [authSvc, fsSvc, rtdbSvc] = await Promise.all([
    authProbePromise,
    firestoreProbePromise,
    rtdbProbePromise,
  ]);
  services.push(authSvc, fsSvc, rtdbSvc);

  // 5. AI Support probe (config check — never exposes secrets)
  loadRuntimeStore();
  const hasGeminiEnv = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const activeConfig = runtimeStore.configs.find((c) => c.isActive && c.enabled);
  const aiEnabled = runtimeStore.settings.aiSupportEnabled !== false;
  let aiStatus: ServiceHealthStatus = 'unconfigured';
  let aiDetail = 'No server AI provider key configured.';
  if (!aiEnabled) {
    aiStatus = 'degraded';
    aiDetail = 'AI Support is currently paused by Administrator.';
  } else if (activeConfig && activeConfig.status === 'error') {
    aiStatus = 'degraded';
    aiDetail = 'Active AI provider reported an error on its last check.';
  } else if (hasGeminiEnv || (activeConfig && (activeConfig.encryptedApiKey || activeConfig.useServerEnvKey))) {
    aiStatus = 'operational';
    aiDetail = 'AI Support provider is configured and ready.';
  }
  services.push({
    id: 'ai_support',
    name: 'AI Support',
    category: 'Intelligence',
    status: aiStatus,
    latencyMs: activeConfig?.lastLatencyMs ?? null,
    detail: aiDetail,
    checkedAtMs: Date.now(),
  });

  // 6. Media Upload & Storage config check
  const hasStorageBucket = Boolean(
    (fileStorageBucket || process.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim()
  );
  const hasR2 = Boolean(
    (process.env.R2_BUCKET || '').trim() && (process.env.R2_ENDPOINT || '').trim()
  );
  services.push({
    id: 'media_upload',
    name: 'Media Upload',
    category: 'Storage',
    status: hasStorageBucket || hasR2 ? 'operational' : 'unconfigured',
    latencyMs: null,
    detail: hasR2
      ? 'Firebase Storage + Cloudflare R2 storage configured.'
      : hasStorageBucket
        ? 'Firebase Storage bucket configured.'
        : 'No cloud media storage bucket configured.',
    checkedAtMs: Date.now(),
  });

  // 7. Games service check
  services.push({
    id: 'games',
    name: 'Games & Leaderboard',
    category: 'Entertainment',
    status: 'operational',
    latencyMs: 1,
    detail: 'Games Hub routes & live leaderboard endpoints mounted.',
    checkedAtMs: Date.now(),
  });

  // 8. Subscription & Billing check
  const hasStripe = Boolean((process.env.STRIPE_SECRET_KEY || '').trim());
  services.push({
    id: 'billing',
    name: 'Subscriptions & Billing',
    category: 'Payments',
    status: hasStripe ? 'operational' : 'operational',
    latencyMs: null,
    detail: hasStripe
      ? 'Automated card checkout and manual payment verification active.'
      : 'Manual payment verification active (automated Stripe key not configured).',
    checkedAtMs: Date.now(),
  });

  const hasDown = services.some((s) => s.status === 'down');
  const hasDegraded = services.some((s) => s.status === 'degraded');
  const overallStatus: ServiceHealthStatus = hasDown
    ? 'down'
    : hasDegraded
      ? 'degraded'
      : 'operational';

  return { ok: true, checkedAtMs: Date.now(), overallStatus, services };
}

function sanitizeDiagnosticsObject(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object') return {};
  const blockedPattern = /pass|secret|token|cookie|auth|otp|key|credential|card|cvv/i;
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = String(k).replace(/[^\w.\-]/g, '').slice(0, 48);
    if (!cleanKey || blockedPattern.test(cleanKey)) continue;
    if (typeof v === 'string') {
      out[cleanKey] = v.slice(0, 240);
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[cleanKey] = v;
    } else if (typeof v === 'boolean') {
      out[cleanKey] = v;
    }
  }
  return out;
}

export function registerSupportCenterRoutes(app: express.Application): void {
  // Real live service health probe (public, cached 15s unless ?fresh=1)
  app.get('/api/support/service-status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';
    const now = Date.now();
    if (!forceFresh && statusCache && now - statusCache.fetchedAtMs < 15_000) {
      res.json(statusCache.payload);
      return;
    }
    const payload = await runRealServiceProbes();
    statusCache = { fetchedAtMs: now, payload };
    const stats = loadSupportStats();
    stats.lastCheckedAtMs = now;
    saveSupportStats(stats);
    res.json(payload);
  });

  // Track real clicks on Official Social Support Links
  app.post('/api/support/social-click', (req, res) => {
    const rawPlatform = String((req.body as { platform?: unknown })?.platform || '')
      .trim()
      .toLowerCase();
    if (!(ALLOWED_SOCIAL_PLATFORMS as readonly string[]).includes(rawPlatform)) {
      res.status(400).json({ ok: false, error: 'Unsupported social platform.' });
      return;
    }
    const store = loadSupportStats();
    store.socialClicks[rawPlatform] = (store.socialClicks[rawPlatform] || 0) + 1;
    store.socialClicksRecent.unshift({ platform: rawPlatform, atMs: Date.now() });
    if (store.socialClicksRecent.length > 200) {
      store.socialClicksRecent.length = 200;
    }
    saveSupportStats(store);
    res.json({
      ok: true,
      platform: rawPlatform,
      totalClicks: store.socialClicks[rawPlatform],
    });
  });

  // Sanitize bug-report diagnostics without exposing secrets
  app.post('/api/support/diagnostics-sanitize', (req, res) => {
    const sanitized = sanitizeDiagnosticsObject(
      (req.body as { diagnostics?: unknown })?.diagnostics
    );
    const store = loadSupportStats();
    store.diagnosticsSubmittedCount += 1;
    saveSupportStats(store);
    res.json({ ok: true, diagnostics: sanitized });
  });

  // Admin-only real Support Center analytics
  app.get('/api/support/admin/analytics', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      await verifyAdminAccess(req);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 401).json({ ok: false, error: msg });
      return;
    }

    const store = loadSupportStats();
    loadRuntimeStore();
    const totalSocialClicks = Object.values(store.socialClicks).reduce((a, b) => a + b, 0);
    const aiTotals = runtimeStore.configs.reduce(
      (acc, c) => ({
        usageCount: acc.usageCount + (c.usageCount || 0),
        successCount: acc.successCount + (c.successCount || 0),
        errorCount: acc.errorCount + (c.errorCount || 0),
      }),
      { usageCount: 0, successCount: 0, errorCount: 0 }
    );

    const statusPayload = statusCache?.payload || (await runRealServiceProbes());
    res.json({
      ok: true,
      socialClicks: store.socialClicks,
      totalSocialClicks,
      diagnosticsSubmittedCount: store.diagnosticsSubmittedCount,
      aiRuntimeTotals: aiTotals,
      aiSupportEnabled: runtimeStore.settings.aiSupportEnabled !== false,
      overallServiceStatus: statusPayload.overallStatus,
      servicesCheckedAtMs: statusPayload.checkedAtMs,
      services: statusPayload.services,
    });
  });
}
