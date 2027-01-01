import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type express from 'express';
import {
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyAdminAccess } from './serverAi.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const UPDATE_STATS_FILE = getServerDataFilePath('.update-center-stats.json', __dirname);

export type AppUpdateMode = 'optional' | 'recommended' | 'force';

export interface ApkReleaseMetadata {
  enabled: boolean;
  versionName: string;
  versionCode: number;
  minimumSupportedVersionCode: number;
  updateMode: AppUpdateMode;
  isPublished: boolean;
  publishedAtMs: number;
  releaseDate: string;
  externalApkUrl: string;
  telegramChannelUrl: string;
  fileSizeLabel: string;
  sha256: string;
  minAndroidSdk: number;
  releaseNotes: string;
  signingVerified: boolean;
  createdBy: string;
  updatedAtMs: number;
}

export interface UpdateHistoryEntry {
  id: string;
  versionName: string;
  versionCode: number;
  minimumSupportedVersionCode: number;
  updateMode: AppUpdateMode;
  releaseDate: string;
  releaseNotes: string;
  fileSizeBytes: number | null;
  fileSizeLabel: string;
  sha256: string;
  externalApkUrl: string;
  telegramChannelUrl: string;
  isPublished: boolean;
  publishedAtMs: number;
  createdBy: string;
  downloadCount: number;
}

export interface UpdateDownloadEvent {
  eventType: 'started' | 'completed' | 'failed' | 'telegram_click' | 'pwa_install';
  versionName: string;
  versionCode: number;
  platform: string;
  atMs: number;
}

interface UpdateCenterStore {
  downloadCount: number;
  completedCount: number;
  failedCount: number;
  telegramClickCount: number;
  pwaInstallCount: number;
  lastDownloadAtMs: number;
  byVersion: Record<string, number>;
  history: UpdateHistoryEntry[];
  recentEvents: UpdateDownloadEvent[];
  overrideMeta?: Partial<ApkReleaseMetadata> | null;
}

const DEFAULT_UPDATE_STORE: UpdateCenterStore = {
  downloadCount: 0,
  completedCount: 0,
  failedCount: 0,
  telegramClickCount: 0,
  pwaInstallCount: 0,
  lastDownloadAtMs: 0,
  byVersion: {},
  history: [],
  recentEvents: [],
  overrideMeta: null,
};

let cachedUpdateStore: UpdateCenterStore | null = null;

function loadUpdateStore(): UpdateCenterStore {
  if (cachedUpdateStore) return cachedUpdateStore;
  try {
    if (fs.existsSync(UPDATE_STATS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(UPDATE_STATS_FILE, 'utf8')) as Partial<UpdateCenterStore>;
      if (raw && typeof raw === 'object') {
        cachedUpdateStore = {
          ...DEFAULT_UPDATE_STORE,
          ...raw,
          byVersion: raw.byVersion && typeof raw.byVersion === 'object' ? raw.byVersion : {},
          history: Array.isArray(raw.history) ? raw.history.slice(0, 50) : [],
          recentEvents: Array.isArray(raw.recentEvents) ? raw.recentEvents.slice(0, 100) : [],
        };
        return cachedUpdateStore;
      }
    }
  } catch {
    // Fallback to default
  }
  cachedUpdateStore = { ...DEFAULT_UPDATE_STORE, byVersion: {}, history: [], recentEvents: [] };
  return cachedUpdateStore;
}

function saveUpdateStore(store: UpdateCenterStore): void {
  cachedUpdateStore = store;
  try {
    fs.writeFileSync(UPDATE_STATS_FILE, JSON.stringify(store, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Read-only runtime fallback (in-memory remains valid)
  }
}

export function validateTelegramUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 't.me' && host !== 'telegram.me' && !host.endsWith('.t.me')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getUpdateStatsSnapshot(): {
  downloadCount: number;
  completedCount: number;
  failedCount: number;
  telegramClickCount: number;
  pwaInstallCount: number;
  lastDownloadAtMs: number;
  historyCount: number;
} {
  const s = loadUpdateStore();
  return {
    downloadCount: s.downloadCount,
    completedCount: s.completedCount,
    failedCount: s.failedCount,
    telegramClickCount: s.telegramClickCount,
    pwaInstallCount: s.pwaInstallCount,
    lastDownloadAtMs: s.lastDownloadAtMs,
    historyCount: s.history.length,
  };
}

interface ScannedApkFile {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  mtimeMs: number;
}

let cachedLocalApk: ScannedApkFile | null = null;
let cachedReleaseMeta: { fetchedAtMs: number; data: ApkReleaseMetadata } | null = null;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === 'localhost.localdomain' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipType = net.isIP(lower);
  if (ipType === 4) {
    const parts = lower.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  } else if (ipType === 6) {
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    ) {
      return true;
    }
  }
  return false;
}

export function validateExternalApkHttpsUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isGenuineApkBinary(filePath: string, sizeBytes: number): boolean {
  // Real Android APKs are ZIP archives (>100 KB) starting with PK\x03\x04
  if (sizeBytes < 100 * 1024) return false;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(4);
      const bytesRead = fs.readSync(fd, header, 0, 4, 0);
      if (bytesRead < 4) return false;
      return header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function scanLocalApkFile(): ScannedApkFile | null {
  const dirs = [
    path.join(process.cwd(), 'public', 'downloads'),
    path.join(process.cwd(), 'dist', 'downloads'),
    path.join(__dirname, 'public', 'downloads'),
    path.join(__dirname, 'dist', 'downloads'),
  ];

  const seenDirs = new Set<string>();
  const candidates: Array<{ fullPath: string; name: string; stat: fs.Stats }> = [];

  for (const dir of dirs) {
    const resolved = path.resolve(dir);
    if (seenDirs.has(resolved)) continue;
    seenDirs.add(resolved);
    try {
      if (!fs.existsSync(resolved)) continue;
      const entries = fs.readdirSync(resolved);
      for (const name of entries) {
        if (!name.toLowerCase().endsWith('.apk')) continue;
        const fullPath = path.join(resolved, name);
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        if (!isGenuineApkBinary(fullPath, stat.size)) continue;
        candidates.push({ fullPath, name, stat });
      }
    } catch {
      // Ignore unreadable directory
    }
  }

  if (candidates.length === 0) {
    cachedLocalApk = null;
    return null;
  }

  // Prefer newest valid .apk file
  candidates.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
  const best = candidates[0];
  if (
    cachedLocalApk &&
    cachedLocalApk.filePath === best.fullPath &&
    cachedLocalApk.mtimeMs === best.stat.mtimeMs &&
    cachedLocalApk.fileSizeBytes === best.stat.size
  ) {
    return cachedLocalApk;
  }

  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(best.fullPath));
  cachedLocalApk = {
    filePath: best.fullPath,
    fileName: best.name,
    fileSizeBytes: best.stat.size,
    sha256: hash.digest('hex'),
    mtimeMs: best.stat.mtimeMs,
  };
  return cachedLocalApk;
}

function sanitizeUpdateMode(raw: unknown): AppUpdateMode {
  if (raw === 'force' || raw === 'recommended') return raw;
  return 'optional';
}

function recordUpdateDownloadStat(
  eventType: UpdateDownloadEvent['eventType'],
  versionName: string,
  versionCode: number,
  platform = 'unknown'
): void {
  const store = loadUpdateStore();
  const now = Date.now();
  if (eventType === 'started') {
    store.downloadCount += 1;
    store.lastDownloadAtMs = now;
    const key = versionName || 'unknown';
    store.byVersion[key] = (store.byVersion[key] || 0) + 1;
    const h = store.history.find((item) => item.versionName === versionName && item.versionCode === versionCode);
    if (h) h.downloadCount = (h.downloadCount || 0) + 1;
  } else if (eventType === 'completed') {
    store.completedCount += 1;
    store.lastDownloadAtMs = now;
  } else if (eventType === 'failed') {
    store.failedCount += 1;
  } else if (eventType === 'telegram_click') {
    store.telegramClickCount += 1;
  } else if (eventType === 'pwa_install') {
    store.pwaInstallCount += 1;
  }

  store.recentEvents.unshift({
    eventType,
    versionName: versionName.slice(0, 40),
    versionCode: Number.isFinite(versionCode) ? versionCode : 0,
    platform: String(platform || 'unknown').slice(0, 32),
    atMs: now,
  });
  if (store.recentEvents.length > 100) {
    store.recentEvents.length = 100;
  }
  saveUpdateStore(store);
}

async function fetchApkReleaseMetadata(): Promise<ApkReleaseMetadata> {
  const now = Date.now();
  if (cachedReleaseMeta && now - cachedReleaseMeta.fetchedAtMs < 15_000) {
    return cachedReleaseMeta.data;
  }

  const defaults: ApkReleaseMetadata = {
    enabled: true,
    versionName: '2.27.0',
    versionCode: 2270,
    minimumSupportedVersionCode: 0,
    updateMode: 'optional',
    isPublished: true,
    publishedAtMs: 0,
    releaseDate: '',
    externalApkUrl: '',
    telegramChannelUrl: '',
    fileSizeLabel: '',
    sha256: '',
    minAndroidSdk: 26,
    releaseNotes: '',
    signingVerified: false,
    createdBy: '',
    updatedAtMs: 0,
  };

  const storeOverride = loadUpdateStore().overrideMeta;
  const applyOverride = (base: ApkReleaseMetadata): ApkReleaseMetadata => {
    if (!storeOverride) return base;
    if ((storeOverride.updatedAtMs || 0) >= (base.updatedAtMs || 0)) {
      return {
        ...base,
        ...storeOverride,
      };
    }
    return base;
  };

  try {
    const cfg = readFirebaseAppletConfig(__dirname);
    if (!cfg.projectId) return applyOverride(defaults);
    const dbId = cfg.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/app_config/apk_release`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        const merged = applyOverride(defaults);
        cachedReleaseMeta = { fetchedAtMs: now, data: merged };
        return merged;
      }
      const parsed = (await res.json()) as {
        fields?: Record<
          string,
          { stringValue?: string; booleanValue?: boolean; integerValue?: string }
        >;
      };
      const f = parsed.fields || {};
      const data: ApkReleaseMetadata = applyOverride({
        enabled: f.enabled?.booleanValue ?? true,
        versionName: (f.versionName?.stringValue || defaults.versionName).slice(0, 40),
        versionCode: Number(f.versionCode?.integerValue || defaults.versionCode) || defaults.versionCode,
        minimumSupportedVersionCode: Number(f.minimumSupportedVersionCode?.integerValue || 0) || 0,
        updateMode: sanitizeUpdateMode(f.updateMode?.stringValue),
        isPublished: f.isPublished?.booleanValue ?? true,
        publishedAtMs: Number(f.publishedAtMs?.integerValue || 0) || 0,
        releaseDate: (f.releaseDate?.stringValue || '').slice(0, 40),
        externalApkUrl: (f.externalApkUrl?.stringValue || '').slice(0, 800),
        telegramChannelUrl: (f.telegramChannelUrl?.stringValue || '').slice(0, 400),
        fileSizeLabel: (f.fileSizeLabel?.stringValue || '').slice(0, 40),
        sha256: (f.sha256?.stringValue || '').replace(/[^a-fA-F0-9]/g, '').slice(0, 64),
        minAndroidSdk: Number(f.minAndroidSdk?.integerValue || 26) || 26,
        releaseNotes: (f.releaseNotes?.stringValue || '').slice(0, 2000),
        signingVerified: f.signingVerified?.booleanValue ?? false,
        createdBy: (f.createdBy?.stringValue || '').slice(0, 120),
        updatedAtMs: Number(f.updatedAtMs?.integerValue || 0) || 0,
      });
      cachedReleaseMeta = { fetchedAtMs: now, data };
      return data;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return applyOverride(defaults);
  }
}

function buildPublicStatusPayload(localApk: ScannedApkFile | null, meta: ApkReleaseMetadata) {
  const validatedExternalUrl = validateExternalApkHttpsUrl(meta.externalApkUrl);
  const validatedTelegramUrl = validateTelegramUrl(meta.telegramChannelUrl);
  const store = loadUpdateStore();

  const hasLocal = Boolean(localApk);
  const hasExternal = Boolean(validatedExternalUrl);
  const isPublished = meta.isPublished !== false;
  const available = Boolean(meta.enabled && isPublished && (hasLocal || hasExternal));

  return {
    ok: true,
    available,
    enabled: meta.enabled,
    isPublished,
    publishedAtMs: meta.publishedAtMs || meta.updatedAtMs || 0,
    source: !meta.enabled
      ? 'disabled'
      : hasLocal
        ? 'local_file'
        : hasExternal
          ? 'external_url'
          : 'unavailable',
    versionName: meta.versionName,
    versionCode: meta.versionCode,
    minimumSupportedVersionCode: meta.minimumSupportedVersionCode || 0,
    updateMode: meta.updateMode || 'optional',
    releaseDate: meta.releaseDate || '',
    fileName: localApk?.fileName || `chat-with-friend-v${meta.versionName}-signed.apk`,
    fileSizeBytes: localApk?.fileSizeBytes ?? null,
    fileSizeLabel: meta.fileSizeLabel || '',
    sha256: localApk?.sha256 || meta.sha256 || null,
    releaseNotes: meta.releaseNotes,
    minAndroidSdk: meta.minAndroidSdk,
    signingVerified: hasLocal ? true : meta.signingVerified,
    downloadUrl: available ? '/api/apk/download' : null,
    externalUrlConfigured: hasExternal,
    telegramChannelUrl: validatedTelegramUrl || '',
    downloadCount: store.downloadCount,
    lastDownloadAtMs: store.lastDownloadAtMs,
    updatedAtMs: localApk?.mtimeMs || meta.updatedAtMs || Date.now(),
    setupInstructions: available
      ? undefined
      : 'Build a real signed Android APK with ./scripts/build-signed-apk.sh (or GitHub Actions workflow build-signed-apk.yml), upload to a verified HTTPS host, or configure a Telegram channel URL in Admin -> Update Management.',
  };
}

export function registerApkRoutes(app: express.Application): void {
  app.get(['/api/apk/status', '/api/updates/latest'], async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const localApk = scanLocalApkFile();
    const meta = await fetchApkReleaseMetadata();
    res.json(buildPublicStatusPayload(localApk, meta));
  });

  app.get('/api/updates/history', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const store = loadUpdateStore();
    res.json({
      ok: true,
      history: store.history.filter((entry) => entry.isPublished),
    });
  });

  app.post('/api/updates/download-track', (req, res) => {
    const body = (req.body || {}) as {
      eventType?: string;
      versionName?: string;
      versionCode?: number;
      platform?: string;
    };
    const allowed: UpdateDownloadEvent['eventType'][] = [
      'started',
      'completed',
      'failed',
      'telegram_click',
      'pwa_install',
    ];
    const eventType = allowed.includes(body.eventType as UpdateDownloadEvent['eventType'])
      ? (body.eventType as UpdateDownloadEvent['eventType'])
      : null;
    if (!eventType) {
      res.status(400).json({ ok: false, error: 'Invalid update event type.' });
      return;
    }
    recordUpdateDownloadStat(
      eventType,
      String(body.versionName || '').slice(0, 40),
      Number(body.versionCode || 0),
      String(body.platform || 'unknown').slice(0, 32)
    );
    const store = loadUpdateStore();
    res.json({ ok: true, downloadCount: store.downloadCount });
  });

  app.get('/api/updates/admin/stats', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      await verifyAdminAccess(req);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 401).json({ ok: false, error: msg });
      return;
    }
    const store = loadUpdateStore();
    const localApk = scanLocalApkFile();
    const meta = await fetchApkReleaseMetadata();
    res.json({
      ok: true,
      stats: {
        downloadCount: store.downloadCount,
        completedCount: store.completedCount,
        failedCount: store.failedCount,
        telegramClickCount: store.telegramClickCount,
        pwaInstallCount: store.pwaInstallCount,
        lastDownloadAtMs: store.lastDownloadAtMs,
        byVersion: store.byVersion,
      },
      history: store.history,
      recentEvents: store.recentEvents.slice(0, 40),
      serverApkAvailable: Boolean(localApk),
      serverApkFileName: localApk?.fileName || null,
      serverApkSizeBytes: localApk?.fileSizeBytes ?? null,
      serverApkSha256: localApk?.sha256 || null,
      meta,
    });
  });

  app.post('/api/updates/admin/publish', async (req, res) => {
    let admin: { uid: string; email: string };
    try {
      admin = await verifyAdminAccess(req);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 401).json({ ok: false, error: msg });
      return;
    }

    const body = (req.body || {}) as Partial<ApkReleaseMetadata> & { recordHistory?: boolean };
    const rawExternal = String(body.externalApkUrl || '').trim();
    if (rawExternal && !validateExternalApkHttpsUrl(rawExternal)) {
      res.status(400).json({ ok: false, error: 'APK URL must be a valid public HTTPS URL.' });
      return;
    }
    const rawTelegram = String(body.telegramChannelUrl || '').trim();
    if (rawTelegram && !validateTelegramUrl(rawTelegram)) {
      res.status(400).json({ ok: false, error: 'Telegram URL must be a valid https://t.me/... link.' });
      return;
    }

    const now = Date.now();
    const existing = await fetchApkReleaseMetadata();
    const localApk = scanLocalApkFile();
    const versionName = String(body.versionName ?? existing.versionName).trim().slice(0, 40) || existing.versionName;
    const versionCode = Math.max(1, Math.round(Number(body.versionCode ?? existing.versionCode)));
    const minimumSupportedVersionCode = Math.max(
      0,
      Math.round(Number(body.minimumSupportedVersionCode ?? existing.minimumSupportedVersionCode ?? 0))
    );
    const updateMode = sanitizeUpdateMode(body.updateMode ?? existing.updateMode);
    const isPublished = body.isPublished !== undefined ? Boolean(body.isPublished) : existing.isPublished;
    const nextMeta: ApkReleaseMetadata = {
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : existing.enabled,
      versionName,
      versionCode,
      minimumSupportedVersionCode,
      updateMode,
      isPublished,
      publishedAtMs: isPublished ? Number(body.publishedAtMs || now) : existing.publishedAtMs,
      releaseDate:
        String(body.releaseDate ?? existing.releaseDate ?? new Date(now).toISOString().slice(0, 10))
          .trim()
          .slice(0, 40),
      externalApkUrl: rawExternal.slice(0, 800),
      telegramChannelUrl: rawTelegram.slice(0, 400),
      fileSizeLabel: String(body.fileSizeLabel ?? existing.fileSizeLabel ?? '').trim().slice(0, 40),
      sha256: String(body.sha256 ?? existing.sha256 ?? '').replace(/[^a-fA-F0-9]/g, '').slice(0, 64),
      minAndroidSdk: Math.max(21, Math.min(36, Math.round(Number(body.minAndroidSdk ?? existing.minAndroidSdk ?? 26)))),
      releaseNotes: String(body.releaseNotes ?? existing.releaseNotes ?? '').trim().slice(0, 2000),
      signingVerified: body.signingVerified !== undefined ? Boolean(body.signingVerified) : existing.signingVerified,
      createdBy: admin.email || admin.uid,
      updatedAtMs: now,
    };

    const store = loadUpdateStore();
    store.overrideMeta = nextMeta;

    if (body.recordHistory !== false) {
      const existingIdx = store.history.findIndex(
        (h) => h.versionName === nextMeta.versionName && h.versionCode === nextMeta.versionCode
      );
      const entry: UpdateHistoryEntry = {
        id: `rel_${nextMeta.versionCode}_${now}`,
        versionName: nextMeta.versionName,
        versionCode: nextMeta.versionCode,
        minimumSupportedVersionCode: nextMeta.minimumSupportedVersionCode,
        updateMode: nextMeta.updateMode,
        releaseDate: nextMeta.releaseDate,
        releaseNotes: nextMeta.releaseNotes,
        fileSizeBytes: localApk?.fileSizeBytes ?? null,
        fileSizeLabel: nextMeta.fileSizeLabel,
        sha256: localApk?.sha256 || nextMeta.sha256,
        externalApkUrl: nextMeta.externalApkUrl,
        telegramChannelUrl: nextMeta.telegramChannelUrl,
        isPublished: nextMeta.isPublished,
        publishedAtMs: nextMeta.publishedAtMs || now,
        createdBy: nextMeta.createdBy,
        downloadCount: existingIdx >= 0 ? store.history[existingIdx].downloadCount : 0,
      };
      if (existingIdx >= 0) {
        store.history[existingIdx] = entry;
      } else {
        store.history.unshift(entry);
        if (store.history.length > 50) store.history.length = 50;
      }
    }

    saveUpdateStore(store);
    cachedReleaseMeta = { fetchedAtMs: now, data: nextMeta };
    res.json({ ok: true, meta: nextMeta, historyCount: store.history.length });
  });

  const handleApkBinaryRequest = async (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const meta = await fetchApkReleaseMetadata();
    if (!meta.enabled) {
      res.status(403).json({
        ok: false,
        error: 'Direct APK download is currently paused by the administrator.',
      });
      return;
    }

    const localApk = scanLocalApkFile();
    if (localApk) {
      const safeFileName = localApk.fileName.replace(/[^\w.\-]/g, '_');
      const totalBytes = localApk.fileSizeBytes;
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.setHeader('Accept-Ranges', 'bytes');
      if (localApk.sha256) {
        res.setHeader('X-APK-SHA256', localApk.sha256);
        res.setHeader('ETag', `"apk-${localApk.sha256.slice(0, 16)}"`);
      }

      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      let start = 0;
      let end = totalBytes - 1;
      let isPartial = false;

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader);
        if (!match) {
          res.setHeader('Content-Range', `bytes */${totalBytes}`);
          res.status(416).end();
          return;
        }
        const rawStart = match[1];
        const rawEnd = match[2];
        if (!rawStart && !rawEnd) {
          res.setHeader('Content-Range', `bytes */${totalBytes}`);
          res.status(416).end();
          return;
        }
        if (!rawStart && rawEnd) {
          const suffixLen = Number(rawEnd);
          start = Math.max(0, totalBytes - suffixLen);
          end = totalBytes - 1;
        } else {
          start = Number(rawStart);
          end = rawEnd ? Math.min(Number(rawEnd), totalBytes - 1) : totalBytes - 1;
        }
        if (
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          start < 0 ||
          start > end ||
          start >= totalBytes
        ) {
          res.setHeader('Content-Range', `bytes */${totalBytes}`);
          res.status(416).end();
          return;
        }
        isPartial = true;
      }

      const chunkSize = end - start + 1;
      res.setHeader('Content-Length', String(chunkSize));
      if (isPartial) {
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalBytes}`);
        res.status(206);
      } else {
        res.status(200);
      }

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      if (!isPartial || start === 0) {
        recordUpdateDownloadStat('started', meta.versionName, meta.versionCode, 'apk_download');
      }

      const stream = isPartial
        ? fs.createReadStream(localApk.filePath, { start, end })
        : fs.createReadStream(localApk.filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).json({ ok: false, error: 'Failed to stream signed APK package.' });
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
      return;
    }

    const externalUrl = validateExternalApkHttpsUrl(meta.externalApkUrl);
    if (externalUrl) {
      if (req.method === 'GET') {
        recordUpdateDownloadStat('started', meta.versionName, meta.versionCode, 'external_redirect');
      }
      res.redirect(302, externalUrl);
      return;
    }

    res.status(404).json({
      ok: false,
      error:
        'Signed APK binary is not yet hosted on this server. Generate a release APK using ./scripts/build-signed-apk.sh (or GitHub Actions) or configure an HTTPS release URL in Admin -> Update Management.',
    });
  };

  app.head('/api/apk/download', handleApkBinaryRequest);
  app.get('/api/apk/download', handleApkBinaryRequest);
}
