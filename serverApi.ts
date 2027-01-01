import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  isDistBundleFresh,
  readFirebaseAppletConfig,
  resolveAssetFilePath,
  resolveServerDir,
} from './serverDataDir.ts';
import {
  issueWebAuthnChallenge,
  lookupPublicPasskeysByEmail,
  removeIndexedPasskeyCredential,
  renameIndexedPasskeyCredential,
  syncIndexedPasskeyCredential,
  updateIndexedPasskeyUsage,
  verifyAssertionResponse,
  verifyFirebaseBearerToken,
  verifyPublicLoginCeremonyResponse,
  getPublicWebAuthnConfig,
  verifyRegistrationResponse,
  warmGoogleSecureTokenCerts,
} from './serverWebauthn.ts';
import {
  getAuthMailStatus,
  processBrandedForgotPasswordRequest,
} from './serverAuthMail.ts';
import {
  broadcastClearChatToOtherDevices,
  dispatchAppUpdatePushNotification,
  dispatchMessagePushNotifications,
  dispatchSmartAdminNotificationPush,
  getAppUpdatePushStats,
  getPublicVapidKey,
  handleMarkAsReadFromNotification,
  handleQuickReplyFromNotification,
  invalidatePushBrandingCache,
  listSanitizedUserPushDevicesAsync,
  type PushSubscriptionJSON,
  removeUserPushSubscription,
  saveUserPushPreferencesAsync,
  sendTestAppUpdatePush,
  sendTestPushToUser,
  upsertUserPushSubscriptionAsync,
} from './serverPush.ts';
import {
  handleAdminActivateAiConfig,
  handleAdminCreateAiConfig,
  handleAdminDeleteAiConfig,
  handleAdminGetAiConfigs,
  handleAdminTestAiConnection,
  handleAdminUpdateAiConfig,
  handleAdminUpdateAiSettings,
  handleMetaAiChat,
  handleMetaAiChatStream,
  handlePublicAiStatus,
  handleSupportAiChat,
  handleGetSupportMemory,
  handleClearSupportMemory,
  handleAdminAiAssistant,
  handleGetMetaAiFriendConfig,
  handleAdminUpdateMetaAiFriendConfig,
  handleAiMemorySearch,
  warmAiRuntime,
} from './serverAi.ts';
import { registerSpotifyRoutes } from './serverSpotify.ts';
import { registerFreeChatRoutes } from './serverFreeChat.ts';
import { registerNextGenRoutes, validateScannedUserQrTokenAsync } from './serverNextGen.ts';
import { registerApkRoutes } from './serverApk.ts';
import { registerSupportCenterRoutes } from './serverSupportCenter.ts';
import { registerSecurityRoutes } from './serverSecurity.ts';
import {
  emergencyLockdownMiddleware,
  registerSecurityFirewallRoutes,
} from './serverSecurityFirewall.ts';
import { registerAi360Routes } from './serverAi360.ts';
import { registerAiAdminControlRoutes } from './serverAiAdminControl.ts';
import { registerHybridStorageRoutes } from './serverHybridStorage.ts';
import { isAuthorizedAdmin, registerBillingRoutes } from './serverBilling.ts';
import { registerAiJobRoutes } from './serverAiJobs.ts';
import { registerGameRoutes } from './serverGames.ts';
import { registerMusicRoutes } from './serverMusic.ts';
import { registerBankRoutes } from './serverBank.ts';
import { registerCheckoutRoutes } from './serverCheckout.ts';
import { recordServerLoginIpEvent, registerLegalSecurityRoutes } from './serverLegalSecurity.ts';
import { recordServerDoctorAlert, registerDoctorRoutes } from './serverDoctor.ts';
import { registerAudiusMusicRoutes } from './serverAudius.ts';
import {
  dispatchBulkGlobalNotification,
  dispatchGlobalNotificationEvent,
  registerGlobalNotificationRoutes,
} from './serverGlobalNotifications.ts';
import {
  registerAiFriendshipRoutes,
  startAiFriendshipSchedulerLoop,
} from './serverAiFriendship.ts';
import { registerAdminHierarchyRoutes } from './serverAdminHierarchy.ts';
import { registerMultiFirebaseRoutes } from './serverMultiFirebase.ts';
import { registerMultiBackendRoutes } from './serverMultiBackend.ts';
import { registerStreakRoutes } from './serverStreaks.ts';
import {
  quotaGuardMaintenanceMiddleware,
  registerQuotaGuardRoutes,
  startQuotaGuardSchedulerLoop,
} from './serverQuotaGuard.ts';
import { registerPetXpRoutes } from './serverPetXp.ts';
import { registerAdminCategoryHubRoutes } from './serverAdminCategoryHub.ts';
import { registerPetUniverseRoutes } from './serverPetUniverse.ts';
import { registerMotionStudioRoutes } from './serverMotionStudio.ts';
import { registerMailRoutes } from './serverMail.ts';
import { registerAdminPendingHubRoutes } from './serverAdminPendingHub.ts';
import { registerSmartMatchRoutes } from './serverSmartMatch.ts';
import { registerNameDropRoutes } from './serverNameDrop.ts';
import { registerMarketplaceRoutes } from './serverMarketplace.ts';
import { registerAppTransferRoutes } from './serverAppTransfer.ts';
import { registerPaymentProRoutes } from './serverPaymentPro.ts';
import type { NexusNotificationCategory, NexusNotificationDestination } from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const SERVER_BOOT_ISO = new Date().toISOString();

function readPackageVersion(): string {
  const pkgPath = resolveAssetFilePath(['package.json'], __dirname);
  if (pkgPath) {
    try {
      const raw = fs.readFileSync(pkgPath, 'utf8');
      const parsed = JSON.parse(raw) as { version?: string };
      if (parsed.version && parsed.version !== '0.0.0') {
        return parsed.version;
      }
    } catch {
      // Fallback below
    }
  }
  return '2.27.0';
}

const SERVER_BASE_VERSION = readPackageVersion();
if (process.env.NODE_ENV !== 'production' && !process.env.CWF_RUNTIME_BUILD_ID) {
  process.env.CWF_RUNTIME_BUILD_ID = `${SERVER_BASE_VERSION}-dev-${Date.now().toString(36)}`;
}

let cachedProdManifest:
  | { mtimeMs: number; payload: { version: string; buildId: string; builtAt: string } }
  | null = null;

export function getCurrentAppVersionPayload() {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.NETLIFY ||
    isDistBundleFresh(__dirname)
  ) {
    const distVersionPath =
      resolveAssetFilePath(['dist', 'version.json'], __dirname) ||
      path.join(__dirname, 'dist', 'version.json');
    try {
      const stat = fs.statSync(distVersionPath);
      if (!cachedProdManifest || cachedProdManifest.mtimeMs !== stat.mtimeMs) {
        const raw = fs.readFileSync(distVersionPath, 'utf8');
        const parsed = JSON.parse(raw) as { version?: string; buildId?: string; builtAt?: string };
        cachedProdManifest = {
          mtimeMs: stat.mtimeMs,
          payload: {
            version: parsed.version || SERVER_BASE_VERSION,
            buildId: parsed.buildId || `${SERVER_BASE_VERSION}+${Math.round(stat.mtimeMs).toString(36)}`,
            builtAt: parsed.builtAt || SERVER_BOOT_ISO,
          },
        };
      }
      return {
        ...cachedProdManifest.payload,
        env: 'production',
      };
    } catch {
      return {
        version: SERVER_BASE_VERSION,
        buildId: `${SERVER_BASE_VERSION}+prod`,
        builtAt: SERVER_BOOT_ISO,
        env: 'production',
      };
    }
  }

  return {
    version: SERVER_BASE_VERSION,
    buildId: process.env.CWF_RUNTIME_BUILD_ID || `${SERVER_BASE_VERSION}-dev`,
    builtAt: SERVER_BOOT_ISO,
    env: 'development',
  };
}

export function setNoCacheHeaders(res: express.Response) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
}

function extractBearerToken(header: unknown): string {
  if (typeof header !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m?.[1]?.trim() || '';
}

export interface LivePublicBranding {
  appName: string;
  shortName: string;
  emailSenderName: string;
  tagline: string;
  logoUrl: string;
  androidIconUrl: string;
  accentColor: string;
  publicBackendUrl: string;
  updatedAtMs: number;
}

const DEFAULT_PUBLIC_BRANDING: LivePublicBranding = {
  appName: 'NEXUS CHAT PRO',
  shortName: 'NEXUS CHAT',
  emailSenderName: 'NEXUS CHAT PRO',
  tagline: 'Real-time WhatsApp-style private messaging, voice/video calls, stories, communities, and reels.',
  logoUrl: '/pwa-512x512.png',
  androidIconUrl: '',
  accentColor: '#25D366',
  publicBackendUrl: '',
  updatedAtMs: 0,
};

function getFirestoreDocsBaseUrl(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

function deriveShortAppName(appName: string): string {
  const clean = appName.trim();
  if (!clean) return 'ChatFriend';
  if (clean.toLowerCase() === 'chat with friend') return 'ChatFriend';
  if (clean.length <= 12) return clean;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    let acc = '';
    for (const w of words) {
      const candidate = acc ? `${acc} ${w}` : w;
      if (candidate.length <= 12) acc = candidate;
      else break;
    }
    if (acc) return acc;
  }
  return clean.slice(0, 12).trim();
}

let brandingCache: { expiresAtMs: number; value: LivePublicBranding } | null = null;
const BRANDING_CACHE_TTL_MS = 15_000;

export async function fetchLivePublicBranding(forceRefresh = false): Promise<LivePublicBranding> {
  const now = Date.now();
  if (!forceRefresh && brandingCache && now < brandingCache.expiresAtMs) {
    return brandingCache.value;
  }
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl) {
    return DEFAULT_PUBLIC_BRANDING;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${baseUrl}/app_config/branding`, { signal: controller.signal });
    if (!res.ok) {
      return brandingCache?.value || DEFAULT_PUBLIC_BRANDING;
    }
    const parsed = (await res.json()) as {
      fields?: Record<
        string,
        { stringValue?: string; integerValue?: string; doubleValue?: number }
      >;
    };
    const f = parsed.fields || {};
    const appName = (f.appName?.stringValue || '').trim().slice(0, 60) || DEFAULT_PUBLIC_BRANDING.appName;
    const emailSenderName =
      (f.emailSenderName?.stringValue || '').trim().slice(0, 60) || appName;
    const tagline = (f.tagline?.stringValue || '').trim().slice(0, 160) || DEFAULT_PUBLIC_BRANDING.tagline;
    const logoUrl = (f.logoUrl?.stringValue || '').trim() || DEFAULT_PUBLIC_BRANDING.logoUrl;
    const androidIconUrl = (f.androidIconUrl?.stringValue || '').trim();
    const accentColor = (f.accentColor?.stringValue || '').trim() || DEFAULT_PUBLIC_BRANDING.accentColor;
    const publicBackendUrl = (f.publicBackendUrl?.stringValue || '').trim().slice(0, 300);
    const rawUpdated =
      Number(f.updatedAtMs?.integerValue ?? f.updatedAtMs?.doubleValue ?? 0) || 0;

    const live: LivePublicBranding = {
      appName,
      shortName: deriveShortAppName(appName),
      emailSenderName,
      tagline,
      logoUrl,
      androidIconUrl,
      accentColor,
      publicBackendUrl,
      updatedAtMs: rawUpdated,
    };
    brandingCache = { expiresAtMs: now + BRANDING_CACHE_TTL_MS, value: live };
    return live;
  } catch {
    return brandingCache?.value || DEFAULT_PUBLIC_BRANDING;
  } finally {
    clearTimeout(timer);
  }
}

function parseDataUrlImage(dataUrl: string): { mime: string; buffer: Buffer } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  if (!mime.startsWith('image/')) return null;
  try {
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 512 * 1024) return null;
    return { mime, buffer };
  } catch {
    return null;
  }
}

function readPngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0) return { width, height };
  }
  return null;
}

function isSafeExternalIconUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function injectBrandingIntoHtml(html: string, branding: LivePublicBranding): string {
  const safeName = escapeHtmlAttr(branding.appName);
  const safeShort = escapeHtmlAttr(branding.shortName);
  const safeDesc = escapeHtmlAttr(branding.tagline);
  const launcherLogo = (branding.androidIconUrl || branding.logoUrl).trim();
  const hasCustomAppLogo = Boolean(
    branding.logoUrl &&
      branding.logoUrl !== '/cwf-logo.svg' &&
      branding.logoUrl !== '/pwa-192x192.png' &&
      branding.logoUrl !== '/pwa-512x512.png'
  );
  const hasCustomLauncher = Boolean(
    launcherLogo &&
      launcherLogo !== '/cwf-logo.svg' &&
      launcherLogo !== '/pwa-192x192.png' &&
      launcherLogo !== '/pwa-512x512.png'
  );
  const vTag = branding.updatedAtMs || '2';
  const icon192Href = hasCustomAppLogo
    ? `/api/app-icon/192.png?kind=app&v=${vTag}`
    : `/pwa-192x192.png?v=${vTag}`;
  const icon512Href = hasCustomAppLogo
    ? `/api/app-icon/512.png?kind=app&v=${vTag}`
    : `/pwa-512x512.png?v=${vTag}`;
  const appleIconHref = hasCustomLauncher
    ? `/api/app-icon/180.png?v=${vTag}`
    : `/apple-touch-icon.png?v=${vTag}`;

  const out = html
    .replace(/<title>[^<]*<\/title>/i, `<title>${safeName}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${safeName}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+name="apple-mobile-web-app-title"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="apple-mobile-web-app-title" content="${safeShort}" />`
    )
    .replace(
      /<link\s+rel="icon"\s+type="image\/png"\s+sizes="192x192"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="icon" type="image/png" sizes="192x192" href="${icon192Href}" />`
    )
    .replace(
      /<link\s+rel="icon"\s+type="image\/png"\s+sizes="512x512"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="icon" type="image/png" sizes="512x512" href="${icon512Href}" />`
    )
    .replace(
      /<link\s+rel="apple-touch-icon"\s+sizes="180x180"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="apple-touch-icon" sizes="180x180" href="${appleIconHref}" />`
    )
    .replace(/\s*<link\s+rel="manifest"[^>]*>/gi, '')
    .replace(
      /<\/head>/i,
      `\n    <link rel="manifest" href="/manifest.webmanifest?v=${vTag}" />\n  </head>`
    );

  return out;
}

const ALLOWED_TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

function isAllowedTikTokHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return ALLOWED_TIKTOK_HOSTS.has(lower) || lower.endsWith('.tiktok.com');
}

function extractVideoIdFromUrlString(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const pathMatch =
      parsed.pathname.match(/\/@[^/]+\/(?:video|photo)\/(\d+)/i) ||
      parsed.pathname.match(/\/(?:embed\/v2|embed|player\/v1|v|video|photo)\/(\d+)/i);
    if (pathMatch?.[1]) return pathMatch[1];

    const qId = parsed.searchParams.get('video_id') || parsed.searchParams.get('item_id');
    if (qId && /^\d+$/.test(qId)) return qId;
  } catch {
    // ignore invalid URL
  }
  return '';
}

function extractVideoIdFromHtml(html: string): string {
  const patterns = [
    /https?:\/\/(?:www\.)?tiktok\.com\/@[^/"'\s]+\/(?:video|photo)\/(\d{10,25})/i,
    /"itemId"\s*:\s*"(\d{10,25})"/i,
    /"videoId"\s*:\s*"(\d{10,25})"/i,
    /data-video-id="(\d{10,25})"/i,
    /\/video\/(\d{10,25})/i,
  ];
  for (const regex of patterns) {
    const m = html.match(regex);
    if (m?.[1]) return m[1];
  }
  return '';
}

async function resolveTikTokUrlServerSide(rawUrl: string) {
  let normalized = rawUrl.trim();
  if (normalized && !/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  const parsed = new URL(normalized);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP/HTTPS URLs are allowed.');
  }
  if (!isAllowedTikTokHost(parsed.hostname)) {
    throw new Error('Only TikTok URLs can be resolved.');
  }

  let canonicalUrl = parsed.toString();
  let tikTokVideoId = extractVideoIdFromUrlString(canonicalUrl);
  let htmlSnippet = '';

  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

  if (!tikTokVideoId) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      let currentUrl = canonicalUrl;
      let finalRes: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const hopParsed = new URL(currentUrl);
        if (
          (hopParsed.protocol !== 'http:' && hopParsed.protocol !== 'https:') ||
          !isAllowedTikTokHost(hopParsed.hostname)
        ) {
          throw new Error('Blocked redirect to non-TikTok host.');
        }
        const hopRes = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': userAgent,
            Accept: 'text/html,application/xhtml+xml',
          },
        });
        if (hopRes.status >= 300 && hopRes.status < 400) {
          const location = hopRes.headers.get('location');
          if (!location) break;
          const nextParsed = new URL(location, currentUrl);
          if (
            (nextParsed.protocol !== 'http:' && nextParsed.protocol !== 'https:') ||
            !isAllowedTikTokHost(nextParsed.hostname)
          ) {
            throw new Error('Blocked redirect to non-TikTok host.');
          }
          currentUrl = nextParsed.toString();
          const candidateId = extractVideoIdFromUrlString(currentUrl);
          if (candidateId) {
            nextParsed.search = '';
            canonicalUrl = nextParsed.toString();
            tikTokVideoId = candidateId;
            break;
          }
          continue;
        }
        finalRes = hopRes;
        const finalParsed = new URL(hopRes.url || currentUrl);
        if (isAllowedTikTokHost(finalParsed.hostname)) {
          finalParsed.search = '';
          canonicalUrl = finalParsed.toString();
          tikTokVideoId =
            extractVideoIdFromUrlString(hopRes.url || currentUrl) ||
            extractVideoIdFromUrlString(canonicalUrl);
        }
        break;
      }
      if (!tikTokVideoId && finalRes && finalRes.ok) {
        htmlSnippet = (await finalRes.text()).slice(0, 180000);
        tikTokVideoId = extractVideoIdFromHtml(htmlSnippet);
      }
    } catch {
      // Proceed to oEmbed fallback
    } finally {
      clearTimeout(timer);
    }
  }

  let creatorName = '';
  let creatorHandle = '';
  let caption = '';
  let hashtags: string[] = [];
  let posterUrl = '';
  let oEmbedResolved = false;

  const handleMatch = canonicalUrl.match(/\/@([^/?#]+)/);
  if (handleMatch?.[1]) {
    creatorHandle = `@${handleMatch[1]}`;
    creatorName = handleMatch[1];
  }

  const oembedTarget =
    tikTokVideoId && creatorHandle
      ? `https://www.tiktok.com/${creatorHandle}/video/${tikTokVideoId}`
      : tikTokVideoId
        ? `https://www.tiktok.com/@tiktok/video/${tikTokVideoId}`
        : canonicalUrl;

  const oembedController = new AbortController();
  const oembedTimer = setTimeout(() => oembedController.abort(), 5000);
  try {
    const oembedRes = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(oembedTarget)}`,
      {
        signal: oembedController.signal,
        headers: { 'User-Agent': userAgent },
      }
    );
    if (oembedRes.ok) {
      const data = (await oembedRes.json()) as {
        title?: string;
        author_name?: string;
        author_unique_id?: string;
        author_url?: string;
        thumbnail_url?: string;
        html?: string;
      };
      oEmbedResolved = true;

      if (data.author_unique_id) {
        creatorHandle = data.author_unique_id.startsWith('@')
          ? data.author_unique_id
          : `@${data.author_unique_id}`;
      } else if (data.author_url) {
        const m = data.author_url.match(/\/@([^/?]+)/);
        if (m?.[1]) creatorHandle = `@${m[1]}`;
      }

      if (data.author_name) {
        creatorName = data.author_name.trim().slice(0, 80);
      } else if (creatorHandle) {
        creatorName = creatorHandle.replace(/^@/, '');
      }

      if (data.title) {
        const rawTitle = data.title.trim();
        const foundTags = rawTitle.match(/#[a-zA-Z0-9_]+/g) || [];
        if (foundTags.length > 0) {
          hashtags = Array.from(new Set(foundTags)).slice(0, 12);
        }
        const stripped = rawTitle.replace(/#[a-zA-Z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
        caption = (stripped || rawTitle).slice(0, 480);
      }

      if (data.thumbnail_url && data.thumbnail_url.length <= 980) {
        posterUrl = data.thumbnail_url;
      }

      if (!tikTokVideoId && data.html) {
        tikTokVideoId = extractVideoIdFromHtml(data.html);
      }
    }
  } catch {
    // Ignore oEmbed errors gracefully
  } finally {
    clearTimeout(oembedTimer);
  }

  const embedUrl = tikTokVideoId ? `https://www.tiktok.com/player/v1/${tikTokVideoId}` : '';

  return {
    videoUrl: canonicalUrl,
    tikTokVideoId,
    embedUrl,
    embeddable: Boolean(tikTokVideoId),
    creatorName: creatorName || 'TikTok Creator',
    creatorHandle: creatorHandle || '@tiktok.creator',
    caption: caption || 'Watch this TikTok video on NEXUS CHAT PRO',
    hashtags: hashtags.length > 0 ? hashtags : ['#tiktok', '#reels'],
    posterUrl,
    oEmbedResolved,
  };
}

export function isAllowedApiCorsOrigin(origin: string): boolean {
  const normalized = origin.trim().replace(/\/+$/, '');
  if (!normalized || normalized.toLowerCase() === 'null') return false;
  if (normalized === 'file://') return true;
  if (
    normalized === 'capacitor://localhost' ||
    normalized === 'capacitor://127.0.0.1' ||
    normalized === 'ionic://localhost' ||
    normalized === 'ionic://127.0.0.1' ||
    normalized === 'app://localhost' ||
    normalized === 'https://appassets.androidplatform.net'
  ) {
    return true;
  }
  if (/^https?:\/\/(?:localhost|127\.0\.0\.1|10\.0\.2\.2)(?::\d{1,5})?$/i.test(normalized)) {
    return true;
  }
  if (
    /^https:\/\/[a-z0-9-]+(?:--[a-z0-9-]+)*(?:\.[a-z0-9-]+)*\.(?:netlify\.app|netlify\.live|run\.app|web\.app|firebaseapp\.com)(?::\d{1,5})?$/i.test(
      normalized
    )
  ) {
    return true;
  }

  const envOrigins = [
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    process.env.DEPLOY_URL,
    process.env.APP_URL,
    process.env.PUBLIC_API_URL,
    process.env.VITE_API_BASE_URL,
    brandingCache?.value?.publicBackendUrl,
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ]
    .map((entry) => (entry || '').trim())
    .filter(Boolean);

  for (const candidate of envOrigins) {
    try {
      const candidateOrigin = new URL(candidate).origin.replace(/\/+$/, '');
      if (candidateOrigin === normalized) return true;
    } catch {
      if (candidate.replace(/\/+$/, '') === normalized) return true;
    }
  }
  return false;
}

function isInternalOrLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '').trim().toLowerCase();
  return (
    clean === '127.0.0.1' ||
    clean === '::1' ||
    clean === 'localhost' ||
    clean === 'unknown' ||
    clean.startsWith('10.') ||
    clean.startsWith('192.168.') ||
    clean.startsWith('172.16.') ||
    clean.startsWith('172.17.') ||
    clean.startsWith('172.18.') ||
    clean.startsWith('172.19.') ||
    clean.startsWith('172.2') ||
    clean.startsWith('172.3') ||
    clean.startsWith('169.254.')
  );
}

function createSlidingWindowRateLimiter(params: {
  bucketName: string;
  windowMs: number;
  maxRequests: number;
}): express.RequestHandler {
  const hits = new Map<string, number[]>();
  let lastPruneMs = Date.now();
  return (req, res, next) => {
    if (req.method === 'OPTIONS') {
      next();
      return;
    }
    const xff = req.headers['x-forwarded-for'];
    const rawIp = Array.isArray(xff)
      ? xff[0]
      : typeof xff === 'string'
        ? xff.split(',')[0].trim()
        : req.socket?.remoteAddress || 'unknown';

    // Development server, Cloud Run preview container proxy & loopback traffic should not get 429 throttled
    if (isInternalOrLoopbackIp(rawIp) || process.env.NODE_ENV !== 'production') {
      next();
      return;
    }

    const now = Date.now();
    if (now - lastPruneMs > 60_000) {
      lastPruneMs = now;
      for (const [k, stamps] of hits.entries()) {
        const recent = stamps.filter((t) => now - t < params.windowMs);
        if (recent.length > 0) hits.set(k, recent);
        else hits.delete(k);
      }
    }
    const key = `${params.bucketName}:${rawIp.replace(/^::ffff:/, '').slice(0, 64)}`;
    const recent = (hits.get(key) || []).filter((t) => now - t < params.windowMs);
    if (recent.length >= params.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((params.windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many requests. Please wait ${retryAfterSec}s before trying again.`,
        retryAfterSec,
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

export function registerAllApiRoutes(app: express.Application): void {
  // Normalize Netlify function path prefix (/.netlify/functions/api/* -> /api/*)
  app.use((req, _res, next) => {
    if (
      req.url === '/.netlify/functions/api' ||
      req.url.startsWith('/.netlify/functions/api/') ||
      req.url.startsWith('/.netlify/functions/api?')
    ) {
      const rest = req.url.slice('/.netlify/functions/api'.length);
      if (
        rest === '/manifest.webmanifest' ||
        rest.startsWith('/manifest.webmanifest?') ||
        rest === '/manifest.json' ||
        rest.startsWith('/manifest.json?') ||
        rest === '/.well-known/assetlinks.json' ||
        rest.startsWith('/.well-known/assetlinks.json?') ||
        rest === '/version.json' ||
        rest.startsWith('/version.json?')
      ) {
        req.url = rest;
      } else if (rest === '/api' || rest.startsWith('/api/') || rest.startsWith('/api?')) {
        req.url = rest;
      } else {
        req.url = `/api${rest.startsWith('/') || rest.startsWith('?') || rest === '' ? rest : `/${rest}`}`;
      }
    }
    if (req.url === '/api' || req.url === '/api/' || req.url.startsWith('/api?')) {
      const qsIndex = req.url.indexOf('?');
      req.url = `/api/health${qsIndex >= 0 ? req.url.slice(qsIndex) : ''}`;
    }
    next();
  });

  // Strict allowlist CORS + preflight support for Netlify deploy, custom same-host domains, Capacitor, Cordova & Android WebView APKs
  app.use((req, res, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (reqOrigin) {
      res.setHeader('Vary', 'Origin');
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
      let isSameHostOrigin = false;
      if (reqHost) {
        try {
          isSameHostOrigin = new URL(reqOrigin).host.toLowerCase() === reqHost;
        } catch {
          isSameHostOrigin = false;
        }
      }
      if (isSameHostOrigin || isAllowedApiCorsOrigin(reqOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, Accept, Cache-Control, Pragma, Range, X-Carrier-Mcc, X-Carrier-Mnc, X-Zero-Rated-Partner, X-Nexus-Platform, X-Requested-With, X-Idempotency-Key'
        );
        res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Type, Cache-Control, Content-Disposition, Content-Length, Accept-Ranges, Content-Range, ETag, X-APK-SHA256'
        );
        res.setHeader('Access-Control-Max-Age', '86400');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(
    '/api/ai',
    createSlidingWindowRateLimiter({ bucketName: 'ai', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/webauthn',
    createSlidingWindowRateLimiter({ bucketName: 'webauthn', windowMs: 60_000, maxRequests: 120 })
  );
  app.use(
    '/api/auth',
    createSlidingWindowRateLimiter({ bucketName: 'auth_reset', windowMs: 60_000, maxRequests: 25 })
  );
  app.use(
    '/api/admin',
    createSlidingWindowRateLimiter({ bucketName: 'admin', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/security',
    createSlidingWindowRateLimiter({ bucketName: 'security', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/billing',
    createSlidingWindowRateLimiter({ bucketName: 'billing', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/storage',
    createSlidingWindowRateLimiter({ bucketName: 'storage', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/bank',
    createSlidingWindowRateLimiter({ bucketName: 'bank', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/checkout',
    createSlidingWindowRateLimiter({ bucketName: 'checkout', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/marketplace',
    createSlidingWindowRateLimiter({ bucketName: 'marketplace', windowMs: 60_000, maxRequests: 400 })
  );
  app.use(
    '/api/legal',
    createSlidingWindowRateLimiter({ bucketName: 'legal', windowMs: 60_000, maxRequests: 300 })
  );
  app.use(
    '/api/tiktok-resolve',
    createSlidingWindowRateLimiter({ bucketName: 'tiktok', windowMs: 60_000, maxRequests: 180 })
  );
  app.use(
    '/api/spotify',
    createSlidingWindowRateLimiter({ bucketName: 'spotify', windowMs: 60_000, maxRequests: 240 })
  );
  app.use(
    '/api/ai360',
    createSlidingWindowRateLimiter({ bucketName: 'ai360', windowMs: 60_000, maxRequests: 400 })
  );
  app.use(
    '/api/ai-friendship',
    createSlidingWindowRateLimiter({ bucketName: 'ai_friendship', windowMs: 60_000, maxRequests: 240 })
  );
  app.use(emergencyLockdownMiddleware);
  app.use(quotaGuardMaintenanceMiddleware);

  // Dedicated route-level JSON body limits BEFORE the 64kb default parser
  app.post('/api/ai/chat', express.json({ limit: '2mb' }), handleMetaAiChat);
  app.post('/api/ai/chat/stream', express.json({ limit: '2mb' }), handleMetaAiChatStream);
  app.post('/api/ai/support-chat', express.json({ limit: '2mb' }), handleSupportAiChat);
  app.get('/api/ai/support-memory', handleGetSupportMemory);
  app.delete('/api/ai/support-memory', handleClearSupportMemory);
  app.post('/api/ai/admin-assistant', express.json({ limit: '1mb' }), handleAdminAiAssistant);
  app.use('/api/ai/transcribe', express.json({ limit: '16mb' }));
  app.use(['/api/ai/companion', '/api/ai/translate', '/api/ai/memory-search', '/api/ai/jobs', '/api/ai/guide/ask'], express.json({ limit: '2mb' }));
  app.use('/api/storage/upload', express.json({ limit: '24mb' }));
  app.use('/api/ai-friendship', express.json({ limit: '256kb' }));
  app.use(
    ['/api/scheduled-messages', '/api/free-chat', '/api/admin/nextgen', '/api/qr', '/api/billing', '/api/admin/ai', '/api/bank', '/api/namedrop'],
    express.json({ limit: '512kb' })
  );

  app.use('/api/smart-match', express.json({ limit: '12mb' }));

  // Mount Checkout BEFORE default express.json so Stripe webhook preserves raw buffer for HMAC verification
  registerCheckoutRoutes(app);

  // Preserve exact raw body for courier webhook HMAC-SHA256 signature verification
  app.use(
    '/api/marketplace/webhooks',
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Allow product images (up to 8x 800KB data URLs), store banners, KYC docs & review photos
  app.use('/api/marketplace', express.json({ limit: '16mb' }));
  // Allow compressed profile avatars in game/esports requests
  app.use('/api/games', express.json({ limit: '512kb' }));

  app.use(express.json({ limit: '64kb' }));
  registerQuotaGuardRoutes(app);

  app.get('/api/ai/status', handlePublicAiStatus);
  app.get('/api/ai/meta-config', handleGetMetaAiFriendConfig);
  app.post('/api/ai/memory-search', handleAiMemorySearch);
  app.post('/api/admin/ai/meta-config', handleAdminUpdateMetaAiFriendConfig);
  app.put('/api/admin/ai/meta-config', handleAdminUpdateMetaAiFriendConfig);
  app.get('/api/admin/ai/configs', handleAdminGetAiConfigs);
  app.post('/api/admin/ai/configs', handleAdminCreateAiConfig);
  app.put('/api/admin/ai/configs/:id', handleAdminUpdateAiConfig);
  app.delete('/api/admin/ai/configs/:id', handleAdminDeleteAiConfig);
  app.post('/api/admin/ai/configs/:id/activate', handleAdminActivateAiConfig);
  app.post('/api/admin/ai/settings', handleAdminUpdateAiSettings);
  app.post('/api/admin/ai/test', handleAdminTestAiConnection);

  app.get('/api/health', (_req, res) => {
    setNoCacheHeaders(res);
    const fbCfg = readFirebaseAppletConfig(__dirname);
    res.json({
      ok: true,
      status: 'online',
      nowMs: Date.now(),
      geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      firebaseConfigured: Boolean(fbCfg.projectId),
      runtime: process.env.NETLIFY ? 'netlify-functions' : 'express-server',
      version: getCurrentAppVersionPayload(),
    });
  });

  app.get('/api/system/time', (_req, res) => {
    setNoCacheHeaders(res);
    res.json({ ok: true, serverTimeMs: Date.now() });
  });

  app.get(['/api/version', '/version.json'], (_req, res) => {
    setNoCacheHeaders(res);
    res.json({
      ...getCurrentAppVersionPayload(),
      checkedAtMs: Date.now(),
    });
  });

  app.post('/api/branding-cache/refresh', async (req, res) => {
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      brandingCache = null;
      invalidatePushBrandingCache();
      const fresh = await fetchLivePublicBranding(true);
      res.json({ ok: true, appName: fresh.appName, updatedAtMs: fresh.updatedAtMs });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized branding refresh request.',
      });
    }
  });

  const serveDynamicAppIcon = async (req: express.Request, res: express.Response) => {
    const requestedSize = String(req.params.size || '192').replace(/[^0-9]/g, '');
    const kind = String(req.query.kind || 'launcher').toLowerCase();
    const branding = await fetchLivePublicBranding();
    const logo =
      kind === 'app'
        ? branding.logoUrl.trim()
        : (branding.androidIconUrl || branding.logoUrl).trim();

    if (logo.startsWith('data:image/')) {
      const decoded = parseDataUrlImage(logo);
      if (decoded) {
        res.setHeader('Content-Type', decoded.mime);
        res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
        res.send(decoded.buffer);
        return;
      }
    }

    if (isSafeExternalIconUrl(logo)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const imgRes = await fetch(logo, { signal: controller.signal, redirect: 'follow' });
        const contentType = (imgRes.headers.get('content-type') || '').toLowerCase();
        if (imgRes.ok && contentType.startsWith('image/')) {
          const arrBuf = await imgRes.arrayBuffer();
          if (arrBuf.byteLength > 0 && arrBuf.byteLength <= 5 * 1024 * 1024) {
            res.setHeader('Content-Type', contentType.split(';')[0]);
            res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
            res.send(Buffer.from(arrBuf));
            return;
          }
        }
      } catch {
        // Fallback below
      } finally {
        clearTimeout(timer);
      }
    }

    const fallbackFile =
      requestedSize === '180'
        ? 'apple-touch-icon.png'
        : requestedSize === '512'
          ? 'pwa-512x512.png'
          : 'pwa-192x192.png';
    const staticPath =
      resolveAssetFilePath(['public', fallbackFile], __dirname) ||
      resolveAssetFilePath(['dist', fallbackFile], __dirname);
    if (staticPath) {
      res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
      res.sendFile(staticPath);
      return;
    }
    res.redirect(302, `/${fallbackFile}`);
  };

  app.get(['/api/app-icon.png', '/api/app-icon/:size.png'], (req, res) => {
    void serveDynamicAppIcon(req, res);
  });

  app.get(
    ['/manifest.webmanifest', '/manifest.json', '/api/manifest.webmanifest', '/api/manifest.json'],
    async (_req, res) => {
      setNoCacheHeaders(res);
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');

    const branding = await fetchLivePublicBranding();
    const logo = (branding.androidIconUrl || branding.logoUrl).trim();
    const hasCustomLogo = Boolean(
      logo &&
        logo !== '/cwf-logo.svg' &&
        logo !== '/pwa-192x192.png' &&
        logo !== '/pwa-512x512.png'
    );
    const vTag = branding.updatedAtMs || '2';

    let icons: Array<{ src: string; sizes: string; type?: string; purpose: string }>;
    if (!hasCustomLogo) {
      icons = [
        { src: `/pwa-192x192.png?v=${vTag}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: `/pwa-512x512.png?v=${vTag}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
        {
          src: `/pwa-maskable-512x512.png?v=${vTag}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ];
    } else if (logo.startsWith('data:image/')) {
      const decoded = parseDataUrlImage(logo);
      if (decoded?.mime === 'image/svg+xml') {
        icons = [
          {
            src: `/api/app-icon/512.png?v=${vTag}`,
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: `/pwa-maskable-512x512.png?v=${vTag}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ];
      } else if (decoded) {
        const dims = readPngDimensions(decoded.buffer);
        const dimLabel =
          dims && dims.width === dims.height && dims.width >= 192 ? `${dims.width}x${dims.height}` : null;
        if (decoded.mime === 'image/png' && dimLabel) {
          const sizesAny = dims!.width >= 512 ? '192x192 512x512' : `192x192 ${dimLabel}`;
          icons = [
            {
              src: `/api/app-icon/192.png?v=${vTag}`,
              sizes: sizesAny,
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: branding.androidIconUrl
                ? `/api/app-icon/512.png?v=${vTag}`
                : `/pwa-maskable-512x512.png?v=${vTag}`,
              sizes: branding.androidIconUrl ? dimLabel : '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ];
        } else {
          icons = [
            {
              src: `/api/app-icon/192.png?v=${vTag}`,
              sizes: '192x192 512x512',
              type: decoded.mime,
              purpose: 'any',
            },
            {
              src: `/pwa-maskable-512x512.png?v=${vTag}`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ];
        }
      } else {
        icons = [
          { src: `/pwa-192x192.png?v=${vTag}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `/pwa-512x512.png?v=${vTag}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `/pwa-maskable-512x512.png?v=${vTag}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ];
      }
    } else if (logo.toLowerCase().endsWith('.svg')) {
      icons = [
        {
          src: `/api/app-icon/512.png?v=${vTag}`,
          sizes: 'any',
          type: 'image/svg+xml',
          purpose: 'any',
        },
        {
          src: `/pwa-maskable-512x512.png?v=${vTag}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ];
    } else {
      icons = [
        {
          src: `/api/app-icon/192.png?v=${vTag}`,
          sizes: '192x192 512x512',
          purpose: 'any',
        },
        {
          src: `/pwa-maskable-512x512.png?v=${vTag}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ];
    }

    res.json({
      id: '/',
      name: branding.appName,
      short_name: branding.shortName,
      description: branding.tagline,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait-primary',
      background_color: '#0B141A',
      theme_color: '#0B141A',
      categories: ['social', 'communication'],
      icons,
    });
  });

  app.get('/api/session-context', (req, res) => {
    const xff = req.headers['x-forwarded-for'];
    const rawIp = Array.isArray(xff)
      ? xff[0]
      : typeof xff === 'string'
        ? xff.split(',')[0].trim()
        : req.socket?.remoteAddress || 'unknown';
    const ipAddress = rawIp.replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 256);
    res.json({
      ipAddress,
      userAgent,
      nowMs: Date.now(),
    });
  });

  app.get('/api/webauthn/config', (req, res) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    res.json(getPublicWebAuthnConfig(reqOrigin));
  });

  app.post('/api/webauthn/challenge', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        purpose?: string;
        origin?: string;
        rpId?: string;
      };
      const purpose = body.purpose === 'register' ? 'register' : body.purpose === 'assert' ? 'assert' : null;
      if (!purpose) {
        res.status(400).json({ error: 'Invalid challenge purpose.' });
        return;
      }
      const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      const origin = typeof body.origin === 'string' && body.origin ? body.origin : reqOrigin || '';
      const rpId = typeof body.rpId === 'string' ? body.rpId : '';
      const issued = issueWebAuthnChallenge({
        uid: authUser.uid,
        purpose,
        origin,
        rpId,
        reqOriginHeader: reqOrigin,
      });
      res.json(issued);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to issue WebAuthn challenge.',
      });
    }
  });

  app.post('/api/webauthn/register/verify', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        challengeId?: string;
        credentialIdB64?: string;
        clientDataJSONB64?: string;
        attestationObjectB64?: string;
        clientSpkiB64?: string;
        label?: string;
        authenticatorType?: 'platform' | 'cross-platform' | 'any';
        transports?: string[];
      };
      if (
        !body.challengeId ||
        !body.credentialIdB64 ||
        !body.clientDataJSONB64 ||
        !body.attestationObjectB64
      ) {
        res.status(400).json({ error: 'Incomplete passkey registration payload.' });
        return;
      }
      const result = verifyRegistrationResponse({
        uid: authUser.uid,
        challengeId: body.challengeId,
        credentialIdB64: body.credentialIdB64,
        clientDataJSONB64: body.clientDataJSONB64,
        attestationObjectB64: body.attestationObjectB64,
        clientSpkiB64: body.clientSpkiB64,
      });
      let cloudSynced = false;
      try {
        const syncedRec = await syncIndexedPasskeyCredential({
          uid: authUser.uid,
          email: authUser.email,
          idToken,
          credentialIdB64: result.credentialIdB64,
          publicKeyB64: result.publicKeyB64,
          rpId: result.rpId,
          label: body.label || 'Passkey',
          authenticatorType: body.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform',
          transports: Array.isArray(body.transports) ? body.transports : [],
          signCount: result.signCount,
          createdAtMs: Date.now(),
        });
        cloudSynced = Boolean(syncedRec.cloudSynced);
      } catch {
        cloudSynced = false;
      }
      void dispatchGlobalNotificationEvent({
        targetUid: authUser.uid,
        actorUid: authUser.uid,
        category: 'security',
        eventType: 'security_credential_updated',
        title: 'Passkey Added to Account',
        message: `A new biometric passkey ("${String(body.label || 'Passkey').slice(0, 40)}") was registered on your NEXUS account.`,
        priority: 'urgent',
        destination: { kind: 'security_settings', label: 'Review Security Settings' },
        dedupeKey: `passkey_add_${result.credentialIdB64.slice(0, 24)}`,
        templateVariables: { credentialLabel: 'Biometric Passkey' },
        idToken,
      }).catch(() => {});
      res.json({ ...result, cloudSynced });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Passkey registration verification failed.',
      });
    }
  });

  app.post('/api/webauthn/credentials/sync', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        credentials?: Array<{
          credentialIdB64?: string;
          publicKeyB64?: string;
          rpId?: string;
          label?: string;
          authenticatorType?: 'platform' | 'cross-platform';
          transports?: string[];
          signCount?: number;
          createdAtMs?: number;
          lastUsedAtMs?: number;
        }>;
      };
      const items = Array.isArray(body.credentials) ? body.credentials.slice(0, 20) : [];
      let synced = 0;
      let cloudSynced = 0;
      for (const item of items) {
        if (!item?.credentialIdB64 || !item?.publicKeyB64) continue;
        try {
          const rec = await syncIndexedPasskeyCredential({
            uid: authUser.uid,
            email: authUser.email,
            idToken,
            credentialIdB64: String(item.credentialIdB64),
            publicKeyB64: String(item.publicKeyB64),
            rpId: item.rpId,
            label: item.label,
            authenticatorType: item.authenticatorType,
            transports: item.transports,
            signCount: item.signCount,
            createdAtMs: item.createdAtMs,
            lastUsedAtMs: item.lastUsedAtMs,
          });
          synced += 1;
          if (rec.cloudSynced) cloudSynced += 1;
        } catch {
          // Skip invalid or cross-account entries
        }
      }
      res.json({ ok: true, synced, cloudSynced });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to sync passkey index.',
      });
    }
  });

  app.post('/api/webauthn/credentials/rename', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { credentialIdB64?: string; label?: string };
      if (!body.credentialIdB64 || !body.label) {
        res.status(400).json({ ok: false, error: 'Missing credentialIdB64 or label.' });
        return;
      }
      const updated = await renameIndexedPasskeyCredential({
        uid: authUser.uid,
        idToken,
        credentialIdB64: body.credentialIdB64,
        label: body.label,
      });
      res.json({ ok: true, updated });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to rename passkey index.',
      });
    }
  });

  app.delete('/api/webauthn/credentials', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { credentialIdB64?: string };
      if (!body.credentialIdB64) {
        res.status(400).json({ ok: false, error: 'Missing credentialIdB64.' });
        return;
      }
      const removed = await removeIndexedPasskeyCredential({
        uid: authUser.uid,
        idToken,
        credentialIdB64: body.credentialIdB64,
      });
      if (removed) {
        void dispatchGlobalNotificationEvent({
          targetUid: authUser.uid,
          actorUid: authUser.uid,
          category: 'security',
          eventType: 'security_credential_updated',
          title: 'Passkey Removed from Account',
          message: 'A biometric passkey was removed from your NEXUS account. Review Security Settings if this was not you.',
          priority: 'urgent',
          destination: { kind: 'security_settings', label: 'Review Security Settings' },
          dedupeKey: `passkey_del_${body.credentialIdB64.slice(0, 24)}`,
          templateVariables: { credentialLabel: 'Biometric Passkey' },
          idToken,
        }).catch(() => {});
      }
      res.json({ ok: true, removed });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to remove passkey from index.',
      });
    }
  });

  app.post('/api/webauthn/assert/verify', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        challengeId?: string;
        credentialIdB64?: string;
        publicKeyB64?: string;
        previousSignCount?: number;
        clientDataJSONB64?: string;
        authenticatorDataB64?: string;
        signatureB64?: string;
      };
      if (
        !body.challengeId ||
        !body.credentialIdB64 ||
        !body.publicKeyB64 ||
        !body.clientDataJSONB64 ||
        !body.authenticatorDataB64 ||
        !body.signatureB64
      ) {
        res.status(400).json({ error: 'Incomplete passkey assertion payload.' });
        return;
      }
      const result = verifyAssertionResponse({
        uid: authUser.uid,
        challengeId: body.challengeId,
        credentialIdB64: body.credentialIdB64,
        publicKeyB64: body.publicKeyB64,
        previousSignCount: body.previousSignCount,
        clientDataJSONB64: body.clientDataJSONB64,
        authenticatorDataB64: body.authenticatorDataB64,
        signatureB64: body.signatureB64,
      });
      await updateIndexedPasskeyUsage({
        uid: authUser.uid,
        idToken,
        credentialIdB64: body.credentialIdB64,
        signCount: result.signCount,
        lastUsedAtMs: result.verifiedAtMs,
      }).catch(() => {});
      res.json(result);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Passkey cryptographic verification failed.',
      });
    }
  });

  app.post('/api/webauthn/public-lookup', async (req, res) => {
    try {
      const body = (req.body || {}) as { email?: string; rpId?: string };
      const email = String(body.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        res.json({ allowCredentials: [] });
        return;
      }
      const allowCredentials = await lookupPublicPasskeysByEmail(email, body.rpId);
      res.json({ allowCredentials });
    } catch {
      res.json({ allowCredentials: [] });
    }
  });

  // Login-screen WebAuthn ceremony challenge + verification (verifies real server challenge/origin/RP-ID/UV + ECDSA/Ed25519 signature + Firebase Custom Token)
  app.post('/api/webauthn/public-challenge', (req, res) => {
    try {
      const body = (req.body || {}) as { origin?: string; rpId?: string };
      const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      const origin = typeof body.origin === 'string' && body.origin ? body.origin : reqOrigin || '';
      const rpId = typeof body.rpId === 'string' ? body.rpId : '';
      const issued = issueWebAuthnChallenge({
        uid: 'public-login',
        purpose: 'assert',
        origin,
        rpId,
        reqOriginHeader: reqOrigin,
      });
      res.json(issued);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to issue WebAuthn login challenge.',
      });
    }
  });

  app.post('/api/webauthn/public-assert/verify', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        challengeId?: string;
        credentialIdB64?: string;
        clientDataJSONB64?: string;
        authenticatorDataB64?: string;
        signatureB64?: string;
      };
      if (
        !body.challengeId ||
        !body.credentialIdB64 ||
        !body.clientDataJSONB64 ||
        !body.authenticatorDataB64 ||
        !body.signatureB64
      ) {
        res.status(400).json({ error: 'Incomplete passkey login assertion payload.' });
        return;
      }
      const result = await verifyPublicLoginCeremonyResponse({
        challengeId: body.challengeId,
        credentialIdB64: body.credentialIdB64,
        clientDataJSONB64: body.clientDataJSONB64,
        authenticatorDataB64: body.authenticatorDataB64,
        signatureB64: body.signatureB64,
      });
      void recordServerLoginIpEvent({
        uid: result.uid,
        req,
        activityType: 'passkey_login',
      }).catch(() => {});
      res.json(result);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Passkey ceremony verification failed.',
      });
    }
  });

  const forgotPasswordEmailBuckets = new Map<string, number[]>();

  app.get('/api/auth/mail-status', async (_req, res) => {
    const branding = await fetchLivePublicBranding();
    res.json({
      ok: true,
      appName: branding.appName,
      emailSenderName: branding.emailSenderName || branding.appName,
      ...getAuthMailStatus(),
    });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      const body = (req.body || {}) as { email?: string; origin?: string };
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      if (!cleanEmail || cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Please enter a valid Gmail or email address.' });
        return;
      }

      const emailDigest = crypto.createHash('sha256').update(cleanEmail).digest('hex');
      const nowMs = Date.now();
      const prevHits = (forgotPasswordEmailBuckets.get(emailDigest) || []).filter(
        (ts) => nowMs - ts < 15 * 60_000
      );
      if (prevHits.length >= 5) {
        res.status(429).json({
          error: 'Too many password reset requests for this email. Please check your inbox or wait a few minutes.',
        });
        return;
      }
      prevHits.push(nowMs);
      forgotPasswordEmailBuckets.set(emailDigest, prevHits);
      if (forgotPasswordEmailBuckets.size > 2000) {
        for (const [k, list] of forgotPasswordEmailBuckets.entries()) {
          if (list.every((ts) => nowMs - ts >= 15 * 60_000)) {
            forgotPasswordEmailBuckets.delete(k);
          }
        }
      }

      const branding = await fetchLivePublicBranding();
      const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      const result = await processBrandedForgotPasswordRequest({
        email: cleanEmail,
        appName: branding.appName,
        emailSenderName: branding.emailSenderName || branding.appName,
        requestedOrigin: typeof body.origin === 'string' && body.origin ? body.origin : reqOrigin,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to process password reset request.',
      });
    }
  });

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const pkg = (process.env.ANDROID_PACKAGE_NAME || 'com.nexuschat.pro').trim();
    const fingerprintsRaw = (process.env.ANDROID_SHA256_CERT_FINGERPRINT || '').trim();
    const fingerprints = fingerprintsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pkg || fingerprints.length === 0) {
      res.json([]);
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.json([
      {
        relation: [
          'delegate_permission/common.handle_all_urls',
          'delegate_permission/common.get_login_creds',
        ],
        target: {
          namespace: 'android_app',
          package_name: pkg,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  // Web Push & Quick Action Endpoints
  app.get('/api/push/vapid-public-key', (_req, res) => {
    try {
      res.json({ publicKey: getPublicVapidKey() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to initialize push keys.',
      });
    }
  });

  app.get('/api/push/devices', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const devices = await listSanitizedUserPushDevicesAsync(authUser.uid, idToken);
      res.json({ devices });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized device query.',
      });
    }
  });

  app.get('/api/push/status', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const devices = await listSanitizedUserPushDevicesAsync(authUser.uid, idToken);
      const publicVapidKey = getPublicVapidKey();
      const fcmWebVapidConfigured = Boolean((process.env.VITE_FIREBASE_VAPID_KEY || '').trim());
      res.json({
        ok: true,
        uid: authUser.uid,
        webPushReady: Boolean(publicVapidKey),
        registeredDevicesCount: devices.length,
        devices,
        fcmWebVapidConfigured,
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unauthorized push status check.',
      });
    }
  });

  app.post('/api/push/subscribe', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        deviceId?: string;
        deviceName?: string;
        platform?: string;
        supportsInlineReply?: boolean;
        appId?: string;
        subscribedTopics?: string[];
        subscription?: PushSubscriptionJSON;
      };
      if (!body.deviceId || !body.subscription) {
        res.status(400).json({ error: 'Missing deviceId or push subscription.' });
        return;
      }
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 256);
      const saved = await upsertUserPushSubscriptionAsync({
        uid: authUser.uid,
        idToken,
        deviceId: body.deviceId,
        deviceName: body.deviceName,
        platform: body.platform,
        userAgent,
        supportsInlineReply: Boolean(body.supportsInlineReply),
        appId: body.appId,
        subscribedTopics: body.subscribedTopics,
        subscription: body.subscription,
      });
      res.json({
        ok: true,
        device: {
          deviceId: saved.deviceId,
          deviceName: saved.deviceName,
          platform: saved.platform,
          supportsInlineReply: saved.supportsInlineReply,
          updatedAtMs: saved.updatedAtMs,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to register push subscription.';
      const status = msg.toLowerCase().includes('token') || msg.toLowerCase().includes('session') ? 401 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/push/unsubscribe', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { deviceId?: string; endpoint?: string };
      const removed = removeUserPushSubscription({
        uid: authUser.uid,
        deviceId: body.deviceId,
        endpoint: body.endpoint,
      });
      res.json({ ok: true, removed });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to remove push subscription.',
      });
    }
  });

  app.post('/api/push/preferences', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as Record<string, unknown>;
      const saved = await saveUserPushPreferencesAsync(
        authUser.uid,
        body as Parameters<typeof saveUserPushPreferencesAsync>[1],
        idToken
      );
      res.json({ ok: true, updatedAtMs: saved.updatedAtMs });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to save push preferences.',
      });
    }
  });

  app.post('/api/push/notify-message', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        chatId?: string;
        isGroup?: boolean;
        messageId?: string;
        messageType?: string;
        previewText?: string;
        senderName?: string;
        senderAvatarUrl?: string;
        chatName?: string;
        timestampMs?: number;
        senderDeviceId?: string;
      };
      if (!body.chatId || !body.messageId) {
        res.status(400).json({ error: 'Missing chatId or messageId.' });
        return;
      }
      const result = await dispatchMessagePushNotifications({
        senderUid: authUser.uid,
        idToken,
        chatId: body.chatId,
        isGroup: Boolean(body.isGroup),
        messageId: body.messageId,
        messageType: String(body.messageType || 'text'),
        previewText: String(body.previewText || ''),
        senderName: String(body.senderName || ''),
        senderAvatarUrl: body.senderAvatarUrl,
        chatName: body.chatName,
        timestampMs: body.timestampMs,
        senderDeviceId: body.senderDeviceId,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to dispatch push notifications.';
      const status = msg.toLowerCase().includes('token') || msg.toLowerCase().includes('permission') ? 401 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/push/clear-chat', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { chatId?: string; excludeDeviceId?: string };
      if (!body.chatId) {
        res.status(400).json({ error: 'Missing chatId.' });
        return;
      }
      const synced = await broadcastClearChatToOtherDevices({
        uid: authUser.uid,
        chatId: body.chatId,
        excludeDeviceId: body.excludeDeviceId,
      });
      res.json({ ok: true, synced });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to sync clear chat notification.',
      });
    }
  });

  app.post('/api/push/quick-reply', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        chatId?: string;
        isGroup?: boolean;
        text?: string;
        replyNonce?: string;
        replyToMessageId?: string;
        senderDeviceId?: string;
      };
      if (!body.chatId || !body.text) {
        res.status(400).json({ error: 'Missing reply conversation or message text.' });
        return;
      }
      const result = await handleQuickReplyFromNotification({
        uid: authUser.uid,
        idToken,
        chatId: body.chatId,
        isGroup: Boolean(body.isGroup),
        text: body.text,
        replyNonce: body.replyNonce,
        replyToMessageId: body.replyToMessageId,
        senderDeviceId: body.senderDeviceId,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Quick reply failed.';
      const status = msg.toLowerCase().includes('token') || msg.toLowerCase().includes('permission') ? 401 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/push/mark-read', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        chatId?: string;
        isGroup?: boolean;
        deviceId?: string;
      };
      if (!body.chatId) {
        res.status(400).json({ error: 'Missing chatId.' });
        return;
      }
      const result = await handleMarkAsReadFromNotification({
        uid: authUser.uid,
        idToken,
        chatId: body.chatId,
        isGroup: Boolean(body.isGroup),
        deviceId: body.deviceId,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mark as read failed.';
      const status = msg.toLowerCase().includes('token') || msg.toLowerCase().includes('permission') ? 401 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/push/test', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const result = await sendTestPushToUser(authUser.uid, idToken);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to send test push notification.',
      });
    }
  });

  // Admin App Update Manager Push & Telemetry Endpoints
  app.get('/api/admin/app-updates/stats', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const stats = await getAppUpdatePushStats({
        adminUid: authUser.uid,
        idToken,
      });
      res.json({ ok: true, ...stats });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load update push stats.';
      const status = msg.toLowerCase().includes('forbidden')
        ? 403
        : msg.toLowerCase().includes('token') || msg.toLowerCase().includes('authentication')
          ? 401
          : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/admin/app-updates/publish-push', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        releaseId?: string;
        appId?: string;
        appName?: string;
        version?: string;
        title?: string;
        description?: string;
        releaseNotes?: string;
        releaseDate?: string;
        updateUrl?: string;
        fcmTopic?: string;
        forceUpdate?: boolean;
        notificationsEnabled?: boolean;
      };
      if (!body.releaseId || !body.version || !body.title) {
        res.status(400).json({ error: 'Missing releaseId, version, or title.' });
        return;
      }
      const result = await dispatchAppUpdatePushNotification({
        adminUid: authUser.uid,
        idToken,
        releaseId: body.releaseId,
        appId: body.appId,
        appName: body.appName,
        version: body.version,
        title: body.title,
        description: body.description,
        releaseNotes: body.releaseNotes,
        releaseDate: body.releaseDate,
        updateUrl: body.updateUrl,
        fcmTopic: body.fcmTopic,
        forceUpdate: Boolean(body.forceUpdate),
        notificationsEnabled: body.notificationsEnabled !== false,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send update push notification.';
      const status = msg.toLowerCase().includes('forbidden')
        ? 403
        : msg.toLowerCase().includes('token') || msg.toLowerCase().includes('authentication')
          ? 401
          : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/admin/app-updates/test-push', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        appId?: string;
        appName?: string;
        version?: string;
        title?: string;
        description?: string;
        forceUpdate?: boolean;
        updateUrl?: string;
        fcmTopic?: string;
      };
      const result = await sendTestAppUpdatePush({
        adminUid: authUser.uid,
        idToken,
        appId: body.appId,
        appName: body.appName,
        version: body.version,
        title: body.title,
        description: body.description,
        forceUpdate: Boolean(body.forceUpdate),
        updateUrl: body.updateUrl,
        fcmTopic: body.fcmTopic,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send test update notification.';
      const status = msg.toLowerCase().includes('forbidden')
        ? 403
        : msg.toLowerCase().includes('token') || msg.toLowerCase().includes('authentication')
          ? 401
          : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/admin/notifications/send', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        notifId?: string;
        title?: string;
        message?: string;
        category?: NexusNotificationCategory;
        priority?: 'low' | 'normal' | 'high' | 'urgent';
        targetMode?: 'all' | 'selected';
        targetUids?: string[];
        destination?: NexusNotificationDestination;
        dispatchPush?: boolean;
      };
      if (!body.notifId || !body.title || !body.message) {
        res.status(400).json({ error: 'Missing notifId, title, or message.' });
        return;
      }
      const result = await dispatchBulkGlobalNotification({
        adminUid: authUser.uid,
        idToken,
        notifId: body.notifId,
        category: body.category || 'admin',
        title: body.title,
        message: body.message,
        priority: body.priority || 'normal',
        targetMode: body.targetMode === 'selected' ? 'selected' : 'all',
        targetUids: Array.isArray(body.targetUids) ? body.targetUids : [],
        destination: body.destination || { kind: 'admin_announcement', targetId: body.notifId },
        dispatchPush: body.dispatchPush !== false,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send smart admin notification.';
      const status = msg.toLowerCase().includes('forbidden')
        ? 403
        : msg.toLowerCase().includes('token') || msg.toLowerCase().includes('authentication')
          ? 401
          : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.get('/api/tiktok-resolve', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl.trim()) {
      res.status(400).json({ error: 'Missing url query parameter.' });
      return;
    }
    try {
      const result = await resolveTikTokUrlServerSide(rawUrl);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to resolve TikTok URL.',
      });
    }
  });

  app.post('/api/discover/validate-action', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        action?: string;
        targetUid?: string;
        postId?: string;
        communityId?: string;
      };
      const action = String(body.action || '').trim();
      const allowedActions = new Set([
        'follow',
        'post',
        'comment',
        'like',
        'report',
        'community_join',
      ]);
      if (!allowedActions.has(action)) {
        res.status(400).json({ error: 'Invalid Discover action type.' });
        return;
      }

      const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';
      const communityId = typeof body.communityId === 'string' ? body.communityId.trim() : '';
      if (action === 'follow') {
        if (!targetUid) {
          res.status(400).json({ error: 'Missing target user ID.' });
          return;
        }
        if (targetUid === authUser.uid) {
          res.status(400).json({ error: 'You cannot follow your own account.' });
          return;
        }
      }

      const baseUrl = getFirestoreDocsBaseUrl() || '';

      const fetchFsDoc = async (
        relPath: string
      ): Promise<Record<string, { stringValue?: string; booleanValue?: boolean }> | null> => {
        if (!baseUrl) return null;
        const encoded = relPath
          .split('/')
          .map((s) => encodeURIComponent(s))
          .join('/');
        const fsRes = await fetch(`${baseUrl}/${encoded}`, {
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => null);
        if (!fsRes || fsRes.status === 404 || !fsRes.ok) return null;
        const parsed = (await fsRes.json()) as {
          fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
        };
        return parsed.fields || null;
      };

      const modFields = await fetchFsDoc(`user_moderation/${authUser.uid}`);
      const modStatus = modFields?.status?.stringValue;
      if (modStatus === 'Suspended' || modStatus === 'Banned') {
        res.status(403).json({ error: 'Account is suspended and cannot perform Discover actions.' });
        return;
      }

      if (targetUid && targetUid !== authUser.uid) {
        const blockDocs = await Promise.all([
          fetchFsDoc(`blockedUsers/blk_${authUser.uid}_${targetUid}`),
          fetchFsDoc(`blockedUsers/blk_${targetUid}_${authUser.uid}`),
          fetchFsDoc(`user_blocks/blk_${authUser.uid}_${targetUid}`),
          fetchFsDoc(`user_blocks/blk_${targetUid}_${authUser.uid}`),
        ]);
        if (blockDocs.some((d) => d !== null)) {
          res.status(403).json({ error: 'Interaction is blocked due to user privacy settings.' });
          return;
        }
      }

      if (action === 'community_join' && communityId) {
        const comFields = await fetchFsDoc(`communities/${communityId}`);
        if (comFields) {
          if (comFields.suspended?.booleanValue) {
            res.status(403).json({ error: 'This community is currently suspended.' });
            return;
          }
          if (comFields.isPublic?.booleanValue === false) {
            res.status(403).json({ error: 'Private communities cannot be joined publicly.' });
            return;
          }
        }
      }

      res.json({
        ok: true,
        allowed: true,
        action,
        uid: authUser.uid,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized Discover request.';
      res.status(401).json({ error: msg });
    }
  });

  app.post('/api/qr/resolve', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const rawInput = typeof req.body?.raw === 'string' ? req.body.raw.trim() : '';

      if (!rawInput || rawInput.length > 512) {
        res.status(400).json({ error: 'This QR code does not contain a valid user profile ID.' });
        return;
      }

      const safeId = (v?: string): v is string => Boolean(v && /^[a-zA-Z0-9_\-]{1,128}$/.test(v));

      let token = rawInput;
      if (/^https?:\/\//i.test(rawInput)) {
        try {
          const parsedUrl = new URL(rawInput);
          const qp = parsedUrl.searchParams.get('nxqr');
          if (qp && qp.trim()) {
            token = qp.trim();
          } else {
            const candidate = ['profile', 'uid', 'user', 'userId', 'profileId']
              .map((k) => parsedUrl.searchParams.get(k)?.trim())
              .find((v) => safeId(v));
            if (candidate) {
              token = `u:${candidate}`;
            } else {
              const segs = parsedUrl.pathname
                .split('/')
                .map((s) => decodeURIComponent(s).trim())
                .filter(Boolean);
              const head = segs.length >= 2 ? segs[segs.length - 2].toLowerCase() : '';
              const tail = segs.length >= 2 ? segs[segs.length - 1] : '';
              if ((head === 'profile' || head === 'u' || head === 'user') && safeId(tail)) {
                token = `u:${tail}`;
              } else {
                res.status(400).json({ error: 'This QR code does not contain a valid user profile ID.' });
                return;
              }
            }
          }
        } catch {
          res.status(400).json({ error: 'This QR code does not contain a valid user profile ID.' });
          return;
        }
      } else if (/^(?:nxqr|nexus):\/\//i.test(rawInput)) {
        const stripped = rawInput.replace(/^(?:nxqr|nexus):\/\//i, '').trim().replace(/^\/+/, '');
        const slashParts = stripped.split('/').filter(Boolean);
        if (
          slashParts.length === 2 &&
          ['profile', 'u', 'user'].includes(slashParts[0].toLowerCase()) &&
          safeId(slashParts[1])
        ) {
          token = `u:${slashParts[1]}`;
        } else {
          token = stripped;
        }
      } else if (rawInput.startsWith('{') && rawInput.endsWith('}')) {
        try {
          const obj = JSON.parse(rawInput) as Record<string, unknown>;
          const candidate = [obj.uid, obj.profileId, obj.userId].find(
            (v): v is string => typeof v === 'string' && safeId(v.trim())
          );
          if (!candidate) {
            res.status(400).json({ error: 'This QR code does not contain a valid user profile ID.' });
            return;
          }
          token = `u:${candidate.trim()}`;
        } catch {
          res.status(400).json({ error: 'This QR code does not contain a valid user profile ID.' });
          return;
        }
      }

      if (!/^[a-zA-Z0-9_:\-]{4,200}$/.test(token)) {
        res.status(400).json({ error: 'This QR code does not contain a valid user profile ID.' });
        return;
      }

      const parts = token.split(':');
      const rawPrefix = parts[0];
      const prefix =
        rawPrefix === 'profile' || rawPrefix === 'user' || rawPrefix === 'uid'
          ? 'u'
          : rawPrefix;

      const baseUrl = getFirestoreDocsBaseUrl() || '';

      type FsFields = Record<string, { stringValue?: string; booleanValue?: boolean; integerValue?: string }>;
      const fetchFsDoc = async (relPath: string): Promise<{ fields: FsFields | null; status: number }> => {
        if (!baseUrl) return { fields: null, status: 503 };
        const encoded = relPath
          .split('/')
          .map((s) => encodeURIComponent(s))
          .join('/');
        const fsRes = await fetch(`${baseUrl}/${encoded}`, {
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => null);
        if (!fsRes) return { fields: null, status: 503 };
        if (!fsRes.ok) return { fields: null, status: fsRes.status };
        const parsed = (await fsRes.json()) as { fields?: FsFields };
        return { fields: parsed.fields || null, status: fsRes.status };
      };

      const callerMod = await fetchFsDoc(`user_moderation/${authUser.uid}`);
      const callerStatus = callerMod.fields?.status?.stringValue;
      if (callerStatus === 'Suspended' || callerStatus === 'Banned') {
        res.status(403).json({ error: 'Your account is suspended and cannot connect via QR.' });
        return;
      }

      if (prefix === 'u' || prefix === 'op') {
        let targetUid = '';
        let qrRecordFields: FsFields | null = null;
        let qrId: string | undefined;

        if (prefix === 'u') {
          targetUid = parts[1] || '';
          const versionPart = parts[2];
          let scannedVersion: number | undefined;
          if (parts.length === 3) {
            if (!versionPart || !/^v[0-9]{1,6}$/.test(versionPart)) {
              res.status(400).json({ error: 'Invalid user profile QR token version.' });
              return;
            }
            scannedVersion = Number(versionPart.slice(1));
          }
          if (parts.length < 2 || parts.length > 3 || !safeId(targetUid)) {
            res.status(400).json({ error: 'Invalid user profile QR payload.' });
            return;
          }
          const qrCheck = await validateScannedUserQrTokenAsync(targetUid, scannedVersion, idToken);
          if (!qrCheck.valid) {
            res.status(403).json({ error: qrCheck.error || 'This QR code has been revoked.' });
            return;
          }
        } else {
          qrId = parts[1] || '';
          if (!safeId(qrId)) {
            res.status(400).json({ error: 'Invalid official profile QR identifier.' });
            return;
          }
          const qrDoc = await fetchFsDoc(`qr_codes/${qrId}`);
          if (!qrDoc.fields) {
            res.status(404).json({ error: 'Official QR code is no longer active or not found.' });
            return;
          }
          if (qrDoc.fields.active?.booleanValue !== true || qrDoc.fields.type?.stringValue !== 'official_profile') {
            res.status(403).json({ error: 'This Official QR code has been deactivated.' });
            return;
          }
          qrRecordFields = qrDoc.fields;
          targetUid = qrDoc.fields.targetId?.stringValue || '';
          if (!safeId(targetUid)) {
            res.status(404).json({ error: 'Official profile target not found.' });
            return;
          }
        }

        if (targetUid === authUser.uid) {
          res.status(400).json({ error: 'You cannot scan your own QR code.' });
          return;
        }

        const targetMod = await fetchFsDoc(`user_moderation/${targetUid}`);
        const targetModStatus = targetMod.fields?.status?.stringValue;
        if (targetModStatus === 'Suspended' || targetModStatus === 'Banned') {
          res.status(403).json({ error: 'This profile is currently unavailable.' });
          return;
        }

        const blockDocs = await Promise.all([
          fetchFsDoc(`blockedUsers/blk_${authUser.uid}_${targetUid}`),
          fetchFsDoc(`blockedUsers/blk_${targetUid}_${authUser.uid}`),
          fetchFsDoc(`user_blocks/blk_${authUser.uid}_${targetUid}`),
          fetchFsDoc(`user_blocks/blk_${targetUid}_${authUser.uid}`),
        ]);
        if (blockDocs.some((d) => d.fields !== null)) {
          res.status(403).json({ error: 'Access denied due to blocked-user privacy settings.' });
          return;
        }

        const [userDoc, discDoc] = await Promise.all([
          fetchFsDoc(`users/${targetUid}`),
          fetchFsDoc(`discover_profiles/${targetUid}`),
        ]);
        if (!userDoc.fields && !discDoc.fields) {
          res.status(404).json({ error: 'User profile not found or unavailable.' });
          return;
        }
        if (discDoc.fields?.suspended?.booleanValue) {
          res.status(403).json({ error: 'This profile is currently suspended.' });
          return;
        }

        const accountPrivacy =
          discDoc.fields?.accountPrivacy?.stringValue === 'private' ? 'private' : 'public';
        const displayName =
          discDoc.fields?.fullName?.stringValue ||
          userDoc.fields?.fullName?.stringValue ||
          qrRecordFields?.title?.stringValue ||
          'Nexus User';
        const username =
          discDoc.fields?.username?.stringValue || userDoc.fields?.username?.stringValue || '@user';
        const verified =
          Boolean(discDoc.fields?.verified?.booleanValue) ||
          Boolean(userDoc.fields?.verified?.booleanValue) ||
          prefix === 'op';

        res.json({
          valid: true,
          kind: prefix === 'op' ? 'official_profile' : 'profile',
          targetId: targetUid,
          qrId,
          title: displayName,
          subtitle: qrRecordFields?.subtitle?.stringValue || username,
          badgeLabel: qrRecordFields?.badgeLabel?.stringValue || (verified ? 'Verified' : undefined),
          verified,
          accountPrivacy,
        });
        return;
      }

      if (prefix === 'c' || prefix === 'cq') {
        let communityId = '';
        let qrId: string | undefined;
        let qrFields: FsFields | null = null;

        if (prefix === 'c') {
          communityId = parts[1] || '';
          if (parts.length !== 2 || !safeId(communityId)) {
            res.status(400).json({ error: 'Invalid community QR payload.' });
            return;
          }
        } else {
          qrId = parts[1] || '';
          if (!safeId(qrId)) {
            res.status(400).json({ error: 'Invalid community QR identifier.' });
            return;
          }
          const qrDoc = await fetchFsDoc(`qr_codes/${qrId}`);
          if (!qrDoc.fields) {
            res.status(404).json({ error: 'Community QR code not found.' });
            return;
          }
          if (qrDoc.fields.active?.booleanValue !== true || qrDoc.fields.type?.stringValue !== 'community') {
            res.status(403).json({ error: 'This Community QR code has been deactivated.' });
            return;
          }
          qrFields = qrDoc.fields;
          communityId = qrDoc.fields.targetId?.stringValue || '';
        }

        const comDoc = await fetchFsDoc(`communities/${communityId}`);
        if (!comDoc.fields) {
          res.status(404).json({ error: 'Community not found or deleted.' });
          return;
        }
        if (comDoc.fields.suspended?.booleanValue) {
          res.status(403).json({ error: 'This community is currently suspended.' });
          return;
        }
        if (comDoc.fields.isPublic?.booleanValue === false) {
          res.status(403).json({ error: 'This community is private and cannot be joined via QR.' });
          return;
        }

        res.json({
          valid: true,
          kind: 'community',
          targetId: communityId,
          qrId,
          title: qrFields?.title?.stringValue || comDoc.fields.name?.stringValue || 'Nexus Community',
          subtitle:
            qrFields?.subtitle?.stringValue ||
            comDoc.fields.description?.stringValue ||
            'Public Nexus Community',
          badgeLabel: qrFields?.badgeLabel?.stringValue || 'Community',
          verified: true,
        });
        return;
      }

      if (prefix === 'nx') {
        const qrId = parts[1] || '';
        if (parts.length !== 2 || !safeId(qrId)) {
          res.status(400).json({ error: 'Invalid Official NEXUS QR code.' });
          return;
        }
        const qrDoc = await fetchFsDoc(`qr_codes/${qrId}`);
        if (!qrDoc.fields) {
          res.status(404).json({ error: 'Official NEXUS QR code not found.' });
          return;
        }
        if (qrDoc.fields.active?.booleanValue !== true || qrDoc.fields.type?.stringValue !== 'official_nexus') {
          res.status(403).json({ error: 'This Official NEXUS QR code has been deactivated.' });
          return;
        }

        res.json({
          valid: true,
          kind: 'official_nexus',
          targetId: qrDoc.fields.targetId?.stringValue || qrId,
          qrId,
          title: qrDoc.fields.title?.stringValue || 'Official NEXUS CHAT X',
          subtitle: qrDoc.fields.subtitle?.stringValue || 'Verified Official Platform Portal',
          badgeLabel: qrDoc.fields.badgeLabel?.stringValue || 'Official NEXUS',
          verified: true,
        });
        return;
      }

      res.status(400).json({ error: 'Unrecognized QR code type.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized QR validation request.';
      res.status(401).json({ error: msg });
    }
  });

  app.get('/api/email-branding/public', async (_req, res) => {
    const branding = await fetchLivePublicBranding();
    setNoCacheHeaders(res);
    res.json({
      ok: true,
      appName: branding.appName,
      emailSenderName: branding.emailSenderName || branding.appName,
      publicBackendUrl: branding.publicBackendUrl || '',
      updatedAtMs: branding.updatedAtMs,
    });
  });

  app.get('/api/free-chat/health', (_req, res) => {
    setNoCacheHeaders(res);
    res.setHeader('X-Nexus-Low-Data', '1');
    res.json({
      ok: true,
      mode: 'low-data',
      ts: Date.now(),
    });
  });

  app.get('/api/free-chat/carrier-config', async (req, res) => {
    setNoCacheHeaders(res);
    res.setHeader('X-Nexus-Low-Data', '1');
    const mcc = String(req.headers['x-carrier-mcc'] || '').replace(/[^0-9]/g, '').slice(0, 6);
    const mnc = String(req.headers['x-carrier-mnc'] || '').replace(/[^0-9]/g, '').slice(0, 6);
    const partnerHdr = String(req.headers['x-zero-rated-partner'] || '')
      .replace(/[^\w.\- ]/g, '')
      .slice(0, 64);

    let cfg = {
      freeChatEnabled: true,
      dataSaverAllowed: true,
      forceDataSaverDefault: false,
      offlineNearbyEnabled: true,
      zeroRatedPartnerEnabled: false,
      zeroRatedPartnerName: '',
      zeroRatedEndpointUrl: '',
      activeAgreementVerified: false,
      maxFreeMessageChars: 500,
    };

    try {
      const bearer = extractBearerToken(req.headers.authorization);
      const baseUrl = getFirestoreDocsBaseUrl();
      if (baseUrl && bearer) {
        await verifyFirebaseBearerToken(bearer);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        try {
          const fsRes = await fetch(`${baseUrl}/app_config/free_chat_config`, {
            headers: { Authorization: `Bearer ${bearer}` },
            signal: controller.signal,
          });
          if (fsRes.ok) {
            const parsed = (await fsRes.json()) as {
              fields?: Record<
                string,
                { stringValue?: string; booleanValue?: boolean; integerValue?: string }
              >;
            };
            const f = parsed.fields || {};
            cfg = {
              freeChatEnabled: f.freeChatEnabled?.booleanValue ?? true,
              dataSaverAllowed: f.dataSaverAllowed?.booleanValue ?? true,
              forceDataSaverDefault: f.forceDataSaverDefault?.booleanValue ?? false,
              offlineNearbyEnabled: f.offlineNearbyEnabled?.booleanValue ?? true,
              zeroRatedPartnerEnabled: f.zeroRatedPartnerEnabled?.booleanValue ?? false,
              zeroRatedPartnerName: (f.zeroRatedPartnerName?.stringValue || '').slice(0, 80),
              zeroRatedEndpointUrl: (f.zeroRatedEndpointUrl?.stringValue || '').slice(0, 240),
              activeAgreementVerified: f.activeAgreementVerified?.booleanValue ?? false,
              maxFreeMessageChars:
                Number(f.maxFreeMessageChars?.integerValue || 500) || 500,
            };
          }
        } finally {
          clearTimeout(timer);
        }
      }
    } catch {
      // Unauthenticated or unreadable config: fall back cleanly without failing health check
    }

    const activeAgreementVerified = Boolean(
      cfg.zeroRatedPartnerEnabled &&
        cfg.activeAgreementVerified &&
        cfg.zeroRatedPartnerName.trim().length > 0 &&
        cfg.zeroRatedEndpointUrl.trim().startsWith('https://')
    );

    res.json({
      ok: true,
      freeChatEnabled: cfg.freeChatEnabled,
      dataSaverAllowed: cfg.dataSaverAllowed,
      forceDataSaverDefault: cfg.forceDataSaverDefault,
      offlineNearbyEnabled: cfg.offlineNearbyEnabled,
      maxFreeMessageChars: cfg.maxFreeMessageChars,
      zeroRated: {
        partnerConfigured: Boolean(cfg.zeroRatedPartnerEnabled && cfg.zeroRatedPartnerName),
        partnerName: cfg.zeroRatedPartnerName,
        endpointUrl: activeAgreementVerified ? cfg.zeroRatedEndpointUrl : '',
        activeAgreementVerified,
        detectedCarrierHeader: partnerHdr || (mcc && mnc ? `${mcc}-${mnc}` : ''),
        disclaimer: activeAgreementVerified
          ? `Zero-rated billing agreement verified for ${cfg.zeroRatedPartnerName}.`
          : 'Standard mobile data applies. Free operator access requires a verified zero-rating partnership with your mobile carrier.',
      },
    });
  });

  registerFreeChatRoutes(app);
  registerNextGenRoutes(app);
  registerSpotifyRoutes(app);
  registerAudiusMusicRoutes(app);
  registerApkRoutes(app);
  registerSupportCenterRoutes(app);
  registerSecurityRoutes(app);
  registerSecurityFirewallRoutes(app);
  registerAi360Routes(app);
  registerHybridStorageRoutes(app);
  registerMusicRoutes(app);
  app.post('/api/admin/motion-config', async (req, res) => {
    setNoCacheHeaders(res);
    try {
      const idToken = extractBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin privileges required to update motion controls.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const rawMotion =
        body.motionSystem && typeof body.motionSystem === 'object'
          ? (body.motionSystem as Record<string, unknown>)
          : {};
      const pRaw =
        rawMotion.principles && typeof rawMotion.principles === 'object'
          ? (rawMotion.principles as Record<string, unknown>)
          : {};
      const obj = (v: unknown) =>
        v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
      const clamp = (v: unknown, def: number, min: number, max: number, round = false) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return def;
        const c = Math.min(max, Math.max(min, n));
        return round ? Math.round(c) : Math.round(c * 100) / 100;
      };

      const sRaw = obj(pRaw.sinkSpring);
      const plRaw = obj(pRaw.pullResistance);
      const rRaw = obj(pRaw.rollingDigits);
      const lRaw = obj(pRaw.liftReorder);
      const eRaw = obj(pRaw.easeOutNav);
      const dRaw = obj(pRaw.drawWinSuccess);

      const masterEnabled =
        typeof rawMotion.masterEnabled === 'boolean'
          ? rawMotion.masterEnabled
          : body.enabled !== false;
      const respectReducedMotion =
        typeof rawMotion.respectReducedMotion === 'boolean'
          ? rawMotion.respectReducedMotion
          : body.respectReducedMotion !== false;

      const normalizedMotion = {
        masterEnabled,
        speedMultiplier: clamp(rawMotion.speedMultiplier, 1.0, 0.5, 2.0),
        intensity: clamp(rawMotion.intensity, 1.0, 0.25, 1.5),
        respectReducedMotion,
        principles: {
          sinkSpring: {
            enabled: typeof sRaw.enabled === 'boolean' ? sRaw.enabled : true,
            pressScale: clamp(sRaw.pressScale, 0.95, 0.9, 0.98),
          },
          pullResistance: {
            enabled: typeof plRaw.enabled === 'boolean' ? plRaw.enabled : true,
            ratio: clamp(plRaw.ratio, 0.35, 0.2, 0.55),
          },
          rollingDigits: {
            enabled: typeof rRaw.enabled === 'boolean' ? rRaw.enabled : true,
            staggerMs: clamp(rRaw.staggerMs, 100, 40, 160, true),
            durationMs: clamp(rRaw.durationMs, 600, 250, 950, true),
          },
          liftReorder: {
            enabled: typeof lRaw.enabled === 'boolean' ? lRaw.enabled : true,
            liftScale: clamp(lRaw.liftScale, 1.05, 1.02, 1.08),
            slideMs: clamp(lRaw.slideMs, 200, 120, 350, true),
          },
          easeOutNav: {
            enabled: typeof eRaw.enabled === 'boolean' ? eRaw.enabled : true,
            durationMs: clamp(eRaw.durationMs, 350, 180, 600, true),
          },
          drawWinSuccess: {
            enabled: typeof dRaw.enabled === 'boolean' ? dRaw.enabled : true,
            durationMs: clamp(dRaw.durationMs, 470, 250, 800, true),
          },
        },
      };

      const baseUrl = getFirestoreDocsBaseUrl();
      if (baseUrl && idToken) {
        const toFsVal = (v: unknown): Record<string, unknown> => {
          if (typeof v === 'boolean') return { booleanValue: v };
          if (typeof v === 'number') {
            return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
          }
          if (v && typeof v === 'object' && !Array.isArray(v)) {
            const fields: Record<string, unknown> = {};
            for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
              fields[k] = toFsVal(val);
            }
            return { mapValue: { fields } };
          }
          return { stringValue: String(v ?? '') };
        };

        const patchUrl =
          `${baseUrl}/app_config/branding_animations` +
          '?updateMask.fieldPaths=enabled' +
          '&updateMask.fieldPaths=respectReducedMotion' +
          '&updateMask.fieldPaths=motionSystem' +
          '&updateMask.fieldPaths=updatedAtMs';
        await fetch(patchUrl, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              enabled: { booleanValue: Boolean(masterEnabled) },
              respectReducedMotion: { booleanValue: Boolean(respectReducedMotion) },
              motionSystem: toFsVal(normalizedMotion),
              updatedAtMs: { integerValue: String(Date.now()) },
            },
          }),
        }).catch(() => null);
      }

      res.json({
        ok: true,
        motionSystem: normalizedMotion,
        updatedByUid: authUser.uid,
        updatedAtMs: Date.now(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save motion configuration.';
      res.status(msg.toLowerCase().includes('auth') || msg.toLowerCase().includes('token') ? 401 : 400).json({
        ok: false,
        error: msg,
      });
    }
  });

  registerBillingRoutes(app);
  registerAiJobRoutes(app);
  registerGameRoutes(app);
  registerBankRoutes(app);
  registerLegalSecurityRoutes(app);
  registerDoctorRoutes(app);
  registerGlobalNotificationRoutes(app);
  registerAiFriendshipRoutes(app);
  registerStreakRoutes(app);
  registerPetXpRoutes(app);

  // Admin Firebase Global Resilience & Server REST Connectivity / Quota Probe
  const handleFirebaseResilienceProbe = async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : rawAuth;
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      const cfg = readFirebaseAppletConfig(__dirname);
      const dbId = cfg.firestoreDatabaseId || '(default)';

      const fsStart = Date.now();
      let fsStatus = 0;
      let fsReachable = false;
      let fsQuotaOrBillingAlert = false;
      let fsDetail = 'Not tested';
      if (cfg.projectId) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        try {
          const fsRes = await fetch(
            `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/app_config/system`,
            { method: 'GET', signal: ctrl.signal, cache: 'no-store' }
          );
          fsStatus = fsRes.status;
          const bodySnippet = (await fsRes.text().catch(() => '')).toLowerCase();
          fsQuotaOrBillingAlert =
            fsStatus === 429 ||
            fsStatus === 402 ||
            bodySnippet.includes('quota') ||
            bodySnippet.includes('resource_exhausted') ||
            bodySnippet.includes('billing');
          fsReachable = fsStatus === 200 || fsStatus === 403 || fsStatus === 404;
          fsDetail = fsQuotaOrBillingAlert
            ? `HTTP ${fsStatus}: Firestore quota or billing threshold detected.`
            : fsReachable
              ? `HTTP ${fsStatus}: Firestore REST reachable.`
              : `HTTP ${fsStatus}: Firestore REST returned unexpected status.`;
        } catch (err) {
          fsDetail = err instanceof Error ? err.message : 'Firestore REST probe timeout.';
        } finally {
          clearTimeout(timer);
        }
      }
      const fsLatencyMs = Date.now() - fsStart;

      const authStart = Date.now();
      let authReachable = false;
      let authDetail = 'Auth cert endpoint reachable.';
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        try {
          const authRes = await fetch(
            'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
            { method: 'HEAD', signal: ctrl.signal, cache: 'no-store' }
          );
          authReachable = authRes.ok;
          authDetail = authReachable
            ? `HTTP ${authRes.status}: Firebase ID token verification keys healthy.`
            : `HTTP ${authRes.status}: Firebase token authority degraded.`;
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        authDetail = err instanceof Error ? err.message : 'Auth endpoint probe unreachable.';
      }
      const authLatencyMs = Date.now() - authStart;

      const rtdbUrl = String((cfg as { databaseURL?: string }).databaseURL || '').trim();
      const rtdbStart = Date.now();
      let rtdbReachable = false;
      let rtdbDetail = rtdbUrl ? 'Checking RTDB...' : 'RTDB URL not configured in config.';
      if (rtdbUrl) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        try {
          const cleanUrl = rtdbUrl.replace(/\/+$/, '');
          const rRes = await fetch(`${cleanUrl}/.json?shallow=true`, {
            method: 'GET',
            signal: ctrl.signal,
            cache: 'no-store',
          });
          rtdbReachable = rRes.ok || rRes.status === 401 || rRes.status === 403;
          rtdbDetail = rtdbReachable
            ? `HTTP ${rRes.status}: Realtime Database reachable.`
            : `HTTP ${rRes.status}: Realtime Database unreachable.`;
        } catch (err) {
          rtdbDetail = err instanceof Error ? err.message : 'Realtime Database probe timeout.';
        } finally {
          clearTimeout(timer);
        }
      }
      const rtdbLatencyMs = Date.now() - rtdbStart;

      setNoCacheHeaders(res);
      res.json({
        ok: true,
        probe: {
          checkedAtMs: Date.now(),
          projectId: cfg.projectId || '',
          firestoreDatabaseId: dbId,
          firestoreRest: {
            reachable: fsReachable,
            statusCode: fsStatus,
            latencyMs: fsLatencyMs,
            quotaOrBillingAlert: fsQuotaOrBillingAlert,
            detail: fsDetail,
          },
          authService: {
            reachable: authReachable,
            latencyMs: authLatencyMs,
            detail: authDetail,
          },
          rtdbService: {
            configured: Boolean(rtdbUrl),
            reachable: rtdbReachable,
            latencyMs: rtdbLatencyMs,
            detail: rtdbDetail,
          },
        },
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized resilience probe.',
      });
    }
  };
  app.get('/api/admin/firebase-resilience', handleFirebaseResilienceProbe);
  app.post('/api/admin/firebase-resilience/probe', handleFirebaseResilienceProbe);

  // Three-Level Admin Authority & Multi-Firebase Control Center routes
  registerAdminHierarchyRoutes(app as any);
  registerMultiFirebaseRoutes(app as any);
  registerMultiBackendRoutes(app as any);
  registerAiAdminControlRoutes(app as any);
  registerAdminCategoryHubRoutes(app as any);
  registerPetUniverseRoutes(app as any);
  registerMotionStudioRoutes(app as any);
  registerMailRoutes(app as any);
  registerAdminPendingHubRoutes(app as any);
  registerSmartMatchRoutes(app as any);
  registerNameDropRoutes(app as any);
  registerMarketplaceRoutes(app as any);
  registerAppTransferRoutes(app as any, {
    verifyFirebaseBearerToken: async (req) => {
      const authHeader = req.headers.authorization;
      const decoded = await verifyFirebaseBearerToken(authHeader);
      const idToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';
      return {
        uid: decoded.uid,
        email: decoded.email,
        emailVerified: decoded.emailVerified,
        idToken,
      };
    },
    isAuthorizedAdmin,
  });
  registerPaymentProRoutes(app as any, {
    verifyFirebaseBearerToken: async (req) => {
      const authHeader = req.headers.authorization;
      const decoded = await verifyFirebaseBearerToken(authHeader);
      const idToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';
      return {
        uid: decoded.uid,
        email: decoded.email,
        emailVerified: decoded.emailVerified,
        idToken,
      };
    },
    isAuthorizedAdmin,
  });

  // Guarantee /api/* & /.netlify/functions/* misses & parser errors return structured JSON rather than SPA index.html
  app.use(['/api', '/.netlify/functions'], (_req, res) => {
    setNoCacheHeaders(res);
    res.status(404).json({ ok: false, error: 'API endpoint not found.', code: 'API_NOT_FOUND' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    const checkPath = String(req.originalUrl || req.path || '');
    if (!checkPath.startsWith('/api') && !checkPath.startsWith('/.netlify/functions')) {
      next(err);
      return;
    }
    if (res.headersSent) {
      next(err);
      return;
    }
    setNoCacheHeaders(res);
    const errObj = err as { status?: number; statusCode?: number; type?: string };
    const rawStatus =
      typeof errObj?.status === 'number'
        ? errObj.status
        : typeof errObj?.statusCode === 'number'
          ? errObj.statusCode
          : 500;
    const status =
      errObj?.type === 'entity.parse.failed'
        ? 400
        : errObj?.type === 'entity.too.large'
          ? 413
          : rawStatus;
    const message =
      errObj?.type === 'entity.parse.failed'
        ? 'Invalid JSON request payload.'
        : errObj?.type === 'entity.too.large'
          ? 'Payload too large. Reduce image size or count and try again.'
          : err instanceof Error
            ? err.message
            : 'Unexpected server API error.';
    if (status >= 500 && !checkPath.startsWith('/api/telemetry/error') && !checkPath.startsWith('/api/doctor/')) {
      recordServerDoctorAlert({
        source: checkPath.includes('/bank')
          ? 'bank'
          : checkPath.includes('/billing')
            ? 'billing'
            : checkPath.includes('/ai')
              ? 'ai'
              : checkPath.includes('/push')
                ? 'push'
                : 'api',
        severity: 'high',
        moduleName: 'Express API Middleware',
        message,
        errorCode: `HTTP_${status}`,
        routeOrContext: checkPath,
      });
    }
    console.error('[API ERROR]', JSON.stringify({ path: checkPath, status, message }));
    const publicError = status >= 500 ? 'Internal server error.' : message;
    res.status(status).json({ ok: false, error: publicError, code: `HTTP_${status}` });
  });
}

export function createApiApp(): express.Application {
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
  registerAllApiRoutes(app);
  return app;
}

export function warmServerCaches(): void {
  warmAiRuntime();
  void warmGoogleSecureTokenCerts();
  void fetchLivePublicBranding().catch(() => {});
  startAiFriendshipSchedulerLoop();
  startQuotaGuardSchedulerLoop();
}
