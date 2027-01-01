import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import {defineConfig, Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function resolveBuildMetadata() {
  let pkgVersion = '2.27.0';
  try {
    const rawPkg = fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8');
    const parsed = JSON.parse(rawPkg) as {version?: string};
    if (parsed.version && parsed.version !== '0.0.0') {
      pkgVersion = parsed.version;
    }
  } catch {
    // Fallback to default semantic version
  }

  const builtAt = new Date().toISOString();
  const buildId =
    process.env.CWF_RUNTIME_BUILD_ID ||
    process.env.BUILD_ID ||
    `${pkgVersion}+${Date.now().toString(36)}`;

  return {version: pkgVersion, buildId, builtAt};
}

function appVersionManifestPlugin(meta: {
  version: string;
  buildId: string;
  builtAt: string;
}): Plugin {
  return {
    name: 'cwf-version-manifest',
    apply: 'build',
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir
        ? path.resolve(outputOptions.dir)
        : path.resolve(import.meta.dirname, 'dist');
      fs.mkdirSync(outDir, {recursive: true});
      fs.writeFileSync(
        path.join(outDir, 'version.json'),
        JSON.stringify(
          {
            version: meta.version,
            buildId: meta.buildId,
            builtAt: meta.builtAt,
          },
          null,
          2
        ),
        'utf8'
      );
    },
  };
}

export default defineConfig(() => {
  const buildMeta = resolveBuildMetadata();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(buildMeta.version),
      __APP_BUILD_ID__: JSON.stringify(buildMeta.buildId),
      __APP_BUILT_AT__: JSON.stringify(buildMeta.builtAt),
    },
    plugins: [
      react(),
      tailwindcss(),
      appVersionManifestPlugin(buildMeta),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'NEXUS CHAT PRO',
          short_name: 'NEXUS CHAT',
          description:
            'Real-time WhatsApp-style private messaging, voice/video calls, stories, communities, and reels.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait-primary',
          background_color: '#0B141A',
          theme_color: '#0B141A',
          categories: ['social', 'communication'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['/push-sw.js'],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: false,
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          globIgnores: [
            '**/version.json',
            '**/manifest.webmanifest',
            '**/firebase-messaging-sw.js',
            '**/push-sw.js',
            '**/downloads/**',
            '**/*.apk',
          ],
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/\.netlify\/functions\//,
            /^\/downloads\//,
            /\.apk$/i,
            /firebase-messaging-sw\.js$/,
            /\/version\.json$/,
            /\/manifest\.(?:webmanifest|json)$/,
          ],
          runtimeCaching: [
            {
              urlPattern: /\/api\/|\/\.netlify\/functions\/|\/downloads\/|\.apk$|^\/(?:version\.json|manifest\.webmanifest|manifest\.json)/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-stylesheets',
                expiration: {maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-webfonts',
                expiration: {maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|woff2)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'cwf-static-assets',
                expiration: {maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30},
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
                return 'vendor-react';
              }
              if (/[\\/]node_modules[\\/](@firebase|firebase)[\\/]/.test(id)) {
                return 'vendor-firebase';
              }
              if (/[\\/]node_modules[\\/](motion|framer-motion)[\\/]/.test(id)) {
                return 'vendor-motion';
              }
              if (/[\\/]node_modules[\\/]lucide-react[\\/]/.test(id)) {
                return 'vendor-icons';
              }
              if (/[\\/]node_modules[\\/](jspdf|jszip|html2canvas|jsqr|qrcode)[\\/]/.test(id)) {
                return 'vendor-utils';
              }
            }
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'firebase/database',
        'firebase/storage',
        'firebase/messaging',
        'motion/react',
        'framer-motion',
        'qrcode',
        'jsqr',
        'jszip',
        'jspdf',
      ],
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
