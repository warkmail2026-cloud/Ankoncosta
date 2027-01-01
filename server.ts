import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  invalidateDistFreshnessCache,
  isDistBundleFresh,
  resolveServerDir,
} from './serverDataDir.ts';
import {
  fetchLivePublicBranding,
  injectBrandingIntoHtml,
  registerAllApiRoutes,
  setNoCacheHeaders,
  warmServerCaches,
} from './serverApi.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const gzipAssetCache = new Map<string, { mtimeMs: number; gz: Buffer; contentType: string }>();

function resolveAssetMime(filePath: string): string | null {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.js' || ext === '.mjs') return 'application/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  return null;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    if (req.secure || proto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  const PORT = Number(process.env.PORT) || 3000;

  registerAllApiRoutes(app);

  const distDir = path.resolve(__dirname, 'dist');
  const distStaticMiddleware = express.static(distDir, {
    index: false,
    setHeaders(res, filePath) {
      const normalized = filePath.replace(/\\/g, '/');
      const fileName = path.basename(normalized);
      if (fileName.endsWith('.apk') || normalized.includes('/downloads/')) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Cache-Control', 'no-cache');
      } else if (
        fileName === 'index.html' ||
        fileName === 'version.json' ||
        fileName === 'sw.js' ||
        fileName === 'registerSW.js' ||
        fileName === 'manifest.webmanifest' ||
        fileName === 'push-sw.js' ||
        fileName === 'firebase-messaging-sw.js' ||
        /^workbox-.*\.js$/.test(fileName)
      ) {
        setNoCacheHeaders(res);
      } else if (normalized.includes('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
      }
    },
  });

  const distStaticHandler: express.RequestHandler = (req, res, next) => {
    const reqPath = req.path || '/';
    const acceptEnc = String(req.headers['accept-encoding'] || '').toLowerCase();
    const mime = resolveAssetMime(reqPath);
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      reqPath.startsWith('/assets/') &&
      !reqPath.includes('..') &&
      mime &&
      acceptEnc.includes('gzip')
    ) {
      const candidate = path.resolve(distDir, `.${reqPath}`);
      if (candidate.startsWith(distDir + path.sep)) {
        try {
          const stat = fs.statSync(candidate);
          if (stat.isFile() && stat.size > 1024) {
            let entry = gzipAssetCache.get(candidate);
            if (!entry || entry.mtimeMs !== stat.mtimeMs) {
              const raw = fs.readFileSync(candidate);
              const gz = zlib.gzipSync(raw, { level: 6 });
              entry = { mtimeMs: stat.mtimeMs, gz, contentType: mime };
              if (gzipAssetCache.size > 160) {
                const firstKey = gzipAssetCache.keys().next().value;
                if (firstKey) gzipAssetCache.delete(firstKey);
              }
              gzipAssetCache.set(candidate, entry);
            }
            res.setHeader('Content-Type', entry.contentType);
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.status(200).end(req.method === 'HEAD' ? undefined : entry.gz);
            return;
          }
        } catch {
          // Fall through to standard static middleware
        }
      }
    }
    distStaticMiddleware(req, res, next);
  };

  const distIndexPath = path.join(distDir, 'index.html');

  const sendRebuildingFallback = (res: express.Response) => {
    setNoCacheHeaders(res);
    res.setHeader('Retry-After', '2');
    res
      .status(503)
      .set({ 'Content-Type': 'text/html; charset=utf-8' })
      .end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta http-equiv="refresh" content="2" /><title>Updating App...</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b141a;color:#e9edef;font-family:system-ui,-apple-system,sans-serif;"><div style="text-align:center;padding:24px;"><p style="font-size:16px;font-weight:600;margin:0 0 8px;">Refreshing application build...</p><p style="font-size:13px;color:#8696a0;margin:0;">This page will reload automatically in a moment.</p></div></body></html>'
      );
  };

  if (process.env.NODE_ENV !== 'production') {
    let viteServerPromise: Promise<import('vite').ViteDevServer> | null = null;
    const getViteServer = () => {
      if (!viteServerPromise) {
        viteServerPromise = import('vite').then(({ createServer: createViteServer }) =>
          createViteServer({
            server: {
              middlewareMode: true,
              ws: { server: httpServer },
            },
            appType: 'spa',
          })
        );
      }
      return viteServerPromise;
    };

    const handleViteRequest = async (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      const reqPath = req.path || '/';
      if (
        reqPath === '/api' ||
        reqPath.startsWith('/api/') ||
        reqPath.startsWith('/.netlify/functions/')
      ) {
        setNoCacheHeaders(res);
        res.status(404).json({ ok: false, error: 'API endpoint not found.' });
        return;
      }
      const vite = await getViteServer();
      const accept = String(req.headers.accept || '');
      const isHtmlNav =
        req.method === 'GET' &&
        (!accept || accept.includes('text/html') || accept.includes('*/*')) &&
        !reqPath.startsWith('/@') &&
        !reqPath.startsWith('/src/') &&
        !reqPath.startsWith('/node_modules/') &&
        !reqPath.startsWith('/downloads/') &&
        (reqPath === '/' || reqPath === '/index.html' || !path.extname(reqPath));

      if (isHtmlNav) {
        try {
          const rawHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          const branding = await fetchLivePublicBranding();
          const html = injectBrandingIntoHtml(transformed, branding);
          setNoCacheHeaders(res);
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
          return;
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
        }
      }

      if (
        reqPath === '/push-sw.js' ||
        reqPath === '/firebase-messaging-sw.js' ||
        reqPath === '/sw.js' ||
        reqPath === '/manifest.webmanifest'
      ) {
        setNoCacheHeaders(res);
      } else if (
        reqPath.startsWith('/node_modules/.vite/deps/') &&
        typeof req.query.v === 'string'
      ) {
        res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      }

      vite.middlewares(req, res, next);
    };

    const serveDistHtml = async (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ): Promise<boolean> => {
      let rawHtml: string;
      try {
        rawHtml = fs.readFileSync(distIndexPath, 'utf8');
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          invalidateDistFreshnessCache(__dirname);
          await handleViteRequest(req, res, next);
          return false;
        }
        sendRebuildingFallback(res);
        return false;
      }
      setNoCacheHeaders(res);
      try {
        const branding = await fetchLivePublicBranding();
        res
          .status(200)
          .set({ 'Content-Type': 'text/html; charset=utf-8' })
          .end(injectBrandingIntoHtml(rawHtml, branding));
      } catch {
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(rawHtml);
      }
      return true;
    };

    const handleDistRequest = async (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      const reqPath = req.path || '/';
      if (
        reqPath === '/api' ||
        reqPath.startsWith('/api/') ||
        reqPath.startsWith('/.netlify/functions/')
      ) {
        setNoCacheHeaders(res);
        res.status(404).json({ ok: false, error: 'API endpoint not found.' });
        return;
      }

      if (reqPath !== '/' && reqPath !== '/index.html') {
        distStaticHandler(req, res, (err?: unknown) => {
          if (err) {
            next(err);
            return;
          }
          if (reqPath.startsWith('/assets/')) {
            setNoCacheHeaders(res);
            res.status(404).type('text/plain').send('Asset bundle updated; reload page.');
            return;
          }
          // Fall through to SPA HTML fallback for client-side routes without extension
          if (req.method === 'GET' && !path.extname(reqPath)) {
            void serveDistHtml(req, res, next);
            return;
          }
          next();
        });
        return;
      }

      await serveDistHtml(req, res, next);
    };

    app.use(async (req, res, next) => {
      if (isDistBundleFresh(__dirname)) {
        await handleDistRequest(req, res, next);
        return;
      }
      await handleViteRequest(req, res, next);
    });
  } else {
    app.use(distStaticHandler);
    app.get('*', async (req, res) => {
      const reqPath = req.path || '/';
      if (
        reqPath === '/api' ||
        reqPath.startsWith('/api/') ||
        reqPath.startsWith('/.netlify/functions/')
      ) {
        setNoCacheHeaders(res);
        res.status(404).json({ ok: false, error: 'API endpoint not found.' });
        return;
      }
      let rawHtml: string;
      try {
        rawHtml = fs.readFileSync(distIndexPath, 'utf8');
      } catch {
        sendRebuildingFallback(res);
        return;
      }
      setNoCacheHeaders(res);
      try {
        const branding = await fetchLivePublicBranding();
        res
          .status(200)
          .set({ 'Content-Type': 'text/html; charset=utf-8' })
          .end(injectBrandingIntoHtml(rawHtml, branding));
      } catch {
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(rawHtml);
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXUS CHAT PRO server listening on http://0.0.0.0:${PORT}`);
    warmServerCaches();
  });
}

void startServer();
