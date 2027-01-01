import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import type {
  MarketplaceCourierProviderStatus,
  MarketplaceFulfillmentGroup,
  MarketplaceOrder,
  MarketplaceOrderStatus,
} from './src/types/marketplace.ts';

export type BuiltinCourierProviderId = 'pathao' | 'steadfast' | 'redx' | 'ecourier';
export type CourierProviderId = BuiltinCourierProviderId | string;
export type CourierEnvironment = 'sandbox' | 'production';
export type CourierConnectionState = 'connected' | 'not_connected' | 'error';

interface EncryptedSecretBlob {
  iv: string;
  tag: string;
  data: string;
}

interface StoredCourierConfigEntry {
  enabled: boolean;
  environment: CourierEnvironment;
  logoUrl?: string;
  supportPhone?: string;
  supportUrl?: string;
  baseDeliveryFeeBdt?: number;
  codChargePercent?: number;
  remittanceCycleDays?: number;
  lastTestAtMs: number | null;
  lastTestOk: boolean | null;
  lastTestMessage: string;
  lastSyncAtMs: number | null;
  lastWebhookAtMs: number | null;
  webhookEventsCount: number;
  updatedAtMs: number;
  updatedBy: string;
  encryptedCredentials?: EncryptedSecretBlob | null;
}

interface StoredCustomCourierEntry extends StoredCourierConfigEntry {
  id: string;
  label: string;
  code: string;
  apiBaseUrl: string;
  bookingPath?: string;
  trackingPath?: string;
}

interface StoredCouriersFile {
  version: number;
  providers: Record<BuiltinCourierProviderId, StoredCourierConfigEntry>;
  customCouriers: Record<string, StoredCustomCourierEntry>;
}

interface CourierCredentials {
  // Pathao
  pathaoClientId?: string;
  pathaoClientSecret?: string;
  pathaoUsername?: string;
  pathaoPassword?: string;
  pathaoApiKey?: string;
  pathaoWebhookSecret?: string;
  // Steadfast
  steadfastApiKey?: string;
  steadfastSecretKey?: string;
  steadfastWebhookSecret?: string;
  // REDX
  redxApiToken?: string;
  redxWebhookSecret?: string;
  // eCourier
  ecourierApiKey?: string;
  ecourierApiSecret?: string;
  ecourierUserId?: string;
  ecourierWebhookSecret?: string;
  // Generic custom courier write-only secrets
  customApiKey?: string;
  customApiSecret?: string;
  customBearerToken?: string;
  customWebhookSecret?: string;
}

export interface CourierAdminSummary {
  id: CourierProviderId;
  label: string;
  code: string;
  logoUrl?: string;
  isCustom: boolean;
  enabled: boolean;
  environment: CourierEnvironment;
  configured: boolean;
  hasStoredCredentials: boolean;
  status: CourierConnectionState;
  credentialSource: 'env' | 'encrypted_store' | 'none';
  requiredEnvVars: string[];
  missingEnvVars: string[];
  webhookConfigured: boolean;
  webhookEnvVar: string;
  webhookPath: string;
  baseUrl: string;
  supportPhone?: string;
  supportUrl?: string;
  bookingPath?: string;
  trackingPath?: string;
  baseDeliveryFeeBdt: number;
  codChargePercent: number;
  remittanceCycleDays: number;
  lastTestAtMs: number | null;
  lastTestOk: boolean | null;
  lastTestMessage: string;
  lastSyncAtMs: number | null;
  lastWebhookAtMs: number | null;
  webhookEventsCount: number;
  updatedAtMs: number;
}

export interface CourierTrackingResult {
  ok: boolean;
  provider: CourierProviderId;
  status: CourierConnectionState;
  trackingNumber: string;
  rawStatus?: string;
  mappedOrderStatus?: MarketplaceOrderStatus;
  locationName?: string;
  agentName?: string;
  agentPhone?: string;
  note: string;
  environment: CourierEnvironment;
  checkedAtMs: number;
}

export interface CourierWebhookDeps {
  loadStore: () => { orders: Record<string, MarketplaceOrder>; config?: any; sellers?: Record<string, any> };
  saveStore: (store: any) => void;
  withMarketplaceLock: <T>(fn: () => Promise<T>) => Promise<T>;
  requireAuth?: (
    req: express.Request,
    res: express.Response
  ) => Promise<{ uid: string; email: string; idToken: string } | null>;
  requireAdmin: (
    req: express.Request,
    res: express.Response
  ) => Promise<{ uid: string; email: string; idToken: string } | null>;
  appendGroupLifecycleEvent: (
    grp: MarketplaceFulfillmentGroup,
    params: {
      status: MarketplaceOrderStatus;
      note: string;
      actorRole: 'buyer' | 'seller' | 'delivery' | 'admin' | 'system';
      actorUid: string;
      locationName?: string;
    }
  ) => void;
  pushAudit: (
    store: any,
    entry: {
      actorUid: string;
      actorEmail: string;
      actorRole: 'buyer' | 'seller' | 'delivery' | 'admin' | 'system';
      action: string;
      targetType: 'config' | 'shipment' | 'order';
      targetId: string;
      details: string;
    }
  ) => void;
  safeNotify: (params: {
    targetUid: string;
    eventType: string;
    title: string;
    message: string;
    priority?: 'normal' | 'high';
    dedupeKey: string;
  }) => void;
}

const BUILTIN_PROVIDERS: BuiltinCourierProviderId[] = ['pathao', 'steadfast', 'redx', 'ecourier'];

const PROVIDER_LABELS: Record<BuiltinCourierProviderId, string> = {
  pathao: 'Pathao Courier',
  steadfast: 'Steadfast Courier',
  redx: 'REDX Logistics',
  ecourier: 'eCourier Bangladesh',
};

const PROVIDER_DEFAULT_META: Record<
  BuiltinCourierProviderId,
  { code: string; supportUrl: string; supportPhone: string; baseDeliveryFeeBdt: number; codChargePercent: number; remittanceCycleDays: number }
> = {
  pathao: {
    code: 'PATHAO',
    supportUrl: 'https://merchant.pathao.com',
    supportPhone: '09610003030',
    baseDeliveryFeeBdt: 70,
    codChargePercent: 1,
    remittanceCycleDays: 3,
  },
  steadfast: {
    code: 'STEADFAST',
    supportUrl: 'https://steadfast.com.bd',
    supportPhone: '09678045045',
    baseDeliveryFeeBdt: 70,
    codChargePercent: 1,
    remittanceCycleDays: 2,
  },
  redx: {
    code: 'REDX',
    supportUrl: 'https://redx.com.bd',
    supportPhone: '09610007339',
    baseDeliveryFeeBdt: 70,
    codChargePercent: 1,
    remittanceCycleDays: 3,
  },
  ecourier: {
    code: 'ECOURIER',
    supportUrl: 'https://ecourier.com.bd',
    supportPhone: '09612000777',
    baseDeliveryFeeBdt: 75,
    codChargePercent: 1,
    remittanceCycleDays: 3,
  },
};

const COURIER_HOSTS: Record<BuiltinCourierProviderId, Record<CourierEnvironment, string>> = {
  pathao: {
    sandbox: 'https://courier-api-sandbox.pathao.com',
    production: 'https://api-hermes.pathao.com',
  },
  steadfast: {
    sandbox: 'https://portal.packzy.com/api/v1',
    production: 'https://portal.packzy.com/api/v1',
  },
  redx: {
    sandbox: 'https://sandbox.redx.com.bd/v1.0.0-beta',
    production: 'https://openapi.redx.com.bd/v1.0.0-beta',
  },
  ecourier: {
    sandbox: 'https://staging.ecourier.com.bd/api',
    production: 'https://backoffice.ecourier.com.bd/api',
  },
};

function safeStr(v: unknown, max = 300): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function isDisallowedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().trim();
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '[::1]' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80')
  ) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(host);
  if (match172) {
    const oct = Number(match172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

export function sanitizeExternalCourierUrl(raw: unknown, requireHttps = true): string {
  const t = safeStr(raw, 400);
  if (!t) return '';
  try {
    const u = new URL(t);
    if (requireHttps && u.protocol !== 'https:') return '';
    if (!requireHttps && u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (isDisallowedHostname(u.hostname)) return '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function sanitizeLogoOrImage(raw: unknown): string {
  const t = safeStr(raw, 120_000);
  if (!t) return '';
  if (t.startsWith('data:image/')) return t;
  return sanitizeExternalCourierUrl(t, false);
}

function getConfigFilePath(): string {
  const override = process.env.COURIER_CONFIG_FILE?.trim();
  if (override) return override;
  return getServerDataFilePath(
    'nexus_couriers_config.json',
    resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined)
  );
}

function getDerivedEncryptionKey(): Buffer {
  const secretSeed =
    process.env.COURIER_CONFIG_ENCRYPTION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
    process.env.COURIER_WEBHOOK_SECRET?.trim() ||
    'nexus-local-courier-vault-fallback-v1';
  return crypto.createHash('sha256').update(secretSeed).digest();
}

function encryptCredentials(creds: CourierCredentials): EncryptedSecretBlob {
  const key = getDerivedEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(creds), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

function decryptCredentials(blob?: EncryptedSecretBlob | null): CourierCredentials {
  if (!blob?.iv || !blob?.tag || !blob?.data) return {};
  try {
    const key = getDerivedEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(blob.data, 'base64')),
      decipher.final(),
    ]);
    const parsed = JSON.parse(decrypted.toString('utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as CourierCredentials) : {};
  } catch {
    return {};
  }
}

function defaultEnvFor(provider: BuiltinCourierProviderId): CourierEnvironment {
  const specific = process.env[`${provider.toUpperCase()}_ENV`]?.trim().toLowerCase();
  const globalEnv = process.env.COURIER_ENV?.trim().toLowerCase();
  const val = specific || globalEnv;
  return val === 'sandbox' ? 'sandbox' : 'production';
}

function createBuiltinDefaultEntry(provider: BuiltinCourierProviderId, now = Date.now()): StoredCourierConfigEntry {
  const meta = PROVIDER_DEFAULT_META[provider];
  return {
    enabled: false,
    environment: defaultEnvFor(provider),
    supportPhone: meta.supportPhone,
    supportUrl: meta.supportUrl,
    baseDeliveryFeeBdt: meta.baseDeliveryFeeBdt,
    codChargePercent: meta.codChargePercent,
    remittanceCycleDays: meta.remittanceCycleDays,
    lastTestAtMs: null,
    lastTestOk: null,
    lastTestMessage: '',
    lastSyncAtMs: null,
    lastWebhookAtMs: null,
    webhookEventsCount: 0,
    updatedAtMs: now,
    updatedBy: 'system',
    encryptedCredentials: null,
  };
}

function createInitialConfig(): StoredCouriersFile {
  const now = Date.now();
  return {
    version: 2,
    providers: {
      pathao: createBuiltinDefaultEntry('pathao', now),
      steadfast: createBuiltinDefaultEntry('steadfast', now),
      redx: createBuiltinDefaultEntry('redx', now),
      ecourier: createBuiltinDefaultEntry('ecourier', now),
    },
    customCouriers: {},
  };
}

let cachedConfig: StoredCouriersFile | null = null;
let cachedConfigPath = '';

function loadCouriersConfig(): StoredCouriersFile {
  const filePath = getConfigFilePath();
  if (cachedConfig && cachedConfigPath === filePath) return cachedConfig;
  cachedConfigPath = filePath;
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<StoredCouriersFile>;
      const base = createInitialConfig();
      const providers = { ...base.providers };
      for (const id of BUILTIN_PROVIDERS) {
        if (parsed.providers?.[id]) {
          providers[id] = {
            ...base.providers[id],
            ...parsed.providers[id],
            environment:
              parsed.providers[id]!.environment === 'sandbox' ? 'sandbox' : 'production',
          };
        }
      }
      const customCouriers: Record<string, StoredCustomCourierEntry> = {};
      if (parsed.customCouriers && typeof parsed.customCouriers === 'object') {
        for (const [k, raw] of Object.entries(parsed.customCouriers)) {
          if (!raw || typeof raw !== 'object' || !k) continue;
          customCouriers[k] = {
            ...raw,
            id: k,
            label: safeStr(raw.label, 80) || k,
            code: safeStr(raw.code, 24) || k.toUpperCase(),
            environment: raw.environment === 'sandbox' ? 'sandbox' : 'production',
            apiBaseUrl: sanitizeExternalCourierUrl(raw.apiBaseUrl, false),
          };
        }
      }
      cachedConfig = { version: 2, providers, customCouriers };
      return cachedConfig;
    }
  } catch {
    // Fallback cleanly to initial config
  }
  cachedConfig = createInitialConfig();
  return cachedConfig;
}

function saveCouriersConfig(cfg: StoredCouriersFile): void {
  const filePath = getConfigFilePath();
  cachedConfig = cfg;
  cachedConfigPath = filePath;
  try {
    const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch {
    // Keep in-memory state if read-only filesystem
  }
}

function isBuiltinProvider(raw: string): raw is BuiltinCourierProviderId {
  return BUILTIN_PROVIDERS.includes(raw as BuiltinCourierProviderId);
}

function findCourierEntry(
  cfgFile: StoredCouriersFile,
  providerId: string
): { isCustom: false; entry: StoredCourierConfigEntry; label: string; code: string } | { isCustom: true; entry: StoredCustomCourierEntry; label: string; code: string } | null {
  if (isBuiltinProvider(providerId)) {
    return {
      isCustom: false,
      entry: cfgFile.providers[providerId],
      label: PROVIDER_LABELS[providerId],
      code: PROVIDER_DEFAULT_META[providerId].code,
    };
  }
  const custom = cfgFile.customCouriers[providerId];
  if (custom) {
    return {
      isCustom: true,
      entry: custom,
      label: custom.label,
      code: custom.code,
    };
  }
  return null;
}

function resolveProviderCredentials(provider: CourierProviderId): {
  creds: CourierCredentials;
  source: 'env' | 'encrypted_store' | 'none';
  configured: boolean;
  hasStoredCredentials: boolean;
  requiredEnvVars: string[];
  missingEnvVars: string[];
  webhookSecret: string;
  webhookEnvVar: string;
} {
  const cfgFile = loadCouriersConfig();
  const found = findCourierEntry(cfgFile, provider);
  const stored = decryptCredentials(found?.entry.encryptedCredentials);
  const hasStoredCredentials = Boolean(found?.entry.encryptedCredentials?.data);
  const globalWebhook = process.env.COURIER_WEBHOOK_SECRET?.trim() || '';

  if (provider === 'pathao') {
    const pathaoApiKey = process.env.PATHAO_API_KEY?.trim() || stored.pathaoApiKey || '';
    const pathaoClientId = process.env.PATHAO_CLIENT_ID?.trim() || stored.pathaoClientId || '';
    const pathaoClientSecret = process.env.PATHAO_CLIENT_SECRET?.trim() || stored.pathaoClientSecret || '';
    const pathaoUsername = process.env.PATHAO_USERNAME?.trim() || stored.pathaoUsername || '';
    const pathaoPassword = process.env.PATHAO_PASSWORD?.trim() || stored.pathaoPassword || '';
    const webhookSecret = process.env.PATHAO_WEBHOOK_SECRET?.trim() || stored.pathaoWebhookSecret || globalWebhook;

    const hasToken = Boolean(pathaoApiKey);
    const hasOAuth = Boolean(pathaoClientId && pathaoClientSecret && pathaoUsername && pathaoPassword);
    const configured = hasToken || hasOAuth;

    const missingEnvVars: string[] = [];
    if (!configured) {
      if (!pathaoClientId) missingEnvVars.push('PATHAO_CLIENT_ID');
      if (!pathaoClientSecret) missingEnvVars.push('PATHAO_CLIENT_SECRET');
      if (!pathaoUsername) missingEnvVars.push('PATHAO_USERNAME');
      if (!pathaoPassword) missingEnvVars.push('PATHAO_PASSWORD');
      missingEnvVars.push('PATHAO_API_KEY (or OAuth fields)');
    }

    const fromEnv = Boolean(
      process.env.PATHAO_API_KEY?.trim() ||
        (process.env.PATHAO_CLIENT_ID?.trim() && process.env.PATHAO_CLIENT_SECRET?.trim())
    );
    return {
      creds: {
        pathaoApiKey,
        pathaoClientId,
        pathaoClientSecret,
        pathaoUsername,
        pathaoPassword,
        pathaoWebhookSecret: webhookSecret,
      },
      source: fromEnv ? 'env' : configured ? 'encrypted_store' : 'none',
      configured,
      hasStoredCredentials,
      requiredEnvVars: ['PATHAO_API_KEY', 'PATHAO_CLIENT_ID', 'PATHAO_CLIENT_SECRET', 'PATHAO_USERNAME', 'PATHAO_PASSWORD'],
      missingEnvVars,
      webhookSecret,
      webhookEnvVar: 'PATHAO_WEBHOOK_SECRET',
    };
  }

  if (provider === 'steadfast') {
    const steadfastApiKey = process.env.STEADFAST_API_KEY?.trim() || stored.steadfastApiKey || '';
    const steadfastSecretKey = process.env.STEADFAST_SECRET_KEY?.trim() || stored.steadfastSecretKey || '';
    const webhookSecret =
      process.env.STEADFAST_WEBHOOK_SECRET?.trim() || stored.steadfastWebhookSecret || globalWebhook;
    const configured = Boolean(steadfastApiKey && steadfastSecretKey);
    const missingEnvVars: string[] = [];
    if (!steadfastApiKey) missingEnvVars.push('STEADFAST_API_KEY');
    if (!steadfastSecretKey) missingEnvVars.push('STEADFAST_SECRET_KEY');
    const fromEnv = Boolean(process.env.STEADFAST_API_KEY?.trim() && process.env.STEADFAST_SECRET_KEY?.trim());
    return {
      creds: {
        steadfastApiKey,
        steadfastSecretKey,
        steadfastWebhookSecret: webhookSecret,
      },
      source: fromEnv ? 'env' : configured ? 'encrypted_store' : 'none',
      configured,
      hasStoredCredentials,
      requiredEnvVars: ['STEADFAST_API_KEY', 'STEADFAST_SECRET_KEY'],
      missingEnvVars,
      webhookSecret,
      webhookEnvVar: 'STEADFAST_WEBHOOK_SECRET',
    };
  }

  if (provider === 'redx') {
    const redxApiToken = process.env.REDX_API_TOKEN?.trim() || stored.redxApiToken || '';
    const webhookSecret = process.env.REDX_WEBHOOK_SECRET?.trim() || stored.redxWebhookSecret || globalWebhook;
    const configured = Boolean(redxApiToken);
    const fromEnv = Boolean(process.env.REDX_API_TOKEN?.trim());
    return {
      creds: {
        redxApiToken,
        redxWebhookSecret: webhookSecret,
      },
      source: fromEnv ? 'env' : configured ? 'encrypted_store' : 'none',
      configured,
      hasStoredCredentials,
      requiredEnvVars: ['REDX_API_TOKEN'],
      missingEnvVars: configured ? [] : ['REDX_API_TOKEN'],
      webhookSecret,
      webhookEnvVar: 'REDX_WEBHOOK_SECRET',
    };
  }

  if (provider === 'ecourier') {
    const ecourierApiKey = process.env.ECOURIER_API_KEY?.trim() || stored.ecourierApiKey || '';
    const ecourierApiSecret = process.env.ECOURIER_API_SECRET?.trim() || stored.ecourierApiSecret || '';
    const ecourierUserId = process.env.ECOURIER_USER_ID?.trim() || stored.ecourierUserId || '';
    const webhookSecret =
      process.env.ECOURIER_WEBHOOK_SECRET?.trim() || stored.ecourierWebhookSecret || globalWebhook;
    const configured = Boolean(ecourierApiKey && ecourierApiSecret && ecourierUserId);
    const missingEnvVars: string[] = [];
    if (!ecourierApiKey) missingEnvVars.push('ECOURIER_API_KEY');
    if (!ecourierApiSecret) missingEnvVars.push('ECOURIER_API_SECRET');
    if (!ecourierUserId) missingEnvVars.push('ECOURIER_USER_ID');
    const fromEnv = Boolean(
      process.env.ECOURIER_API_KEY?.trim() &&
        process.env.ECOURIER_API_SECRET?.trim() &&
        process.env.ECOURIER_USER_ID?.trim()
    );
    return {
      creds: {
        ecourierApiKey,
        ecourierApiSecret,
        ecourierUserId,
        ecourierWebhookSecret: webhookSecret,
      },
      source: fromEnv ? 'env' : configured ? 'encrypted_store' : 'none',
      configured,
      hasStoredCredentials,
      requiredEnvVars: ['ECOURIER_API_KEY', 'ECOURIER_API_SECRET', 'ECOURIER_USER_ID'],
      missingEnvVars,
      webhookSecret,
      webhookEnvVar: 'ECOURIER_WEBHOOK_SECRET',
    };
  }

  // Custom Courier Partner
  const customApiKey = stored.customApiKey || '';
  const customApiSecret = stored.customApiSecret || '';
  const customBearerToken = stored.customBearerToken || '';
  const webhookSecret = stored.customWebhookSecret || globalWebhook;
  const customEntry = found?.isCustom ? found.entry : null;
  const hasBaseUrl = Boolean(customEntry?.apiBaseUrl);
  const configured = Boolean(hasBaseUrl && (customBearerToken || customApiKey));
  return {
    creds: {
      customApiKey,
      customApiSecret,
      customBearerToken,
      customWebhookSecret: webhookSecret,
    },
    source: configured ? 'encrypted_store' : 'none',
    configured,
    hasStoredCredentials,
    requiredEnvVars: ['API Base URL', 'API Key or Bearer Token'],
    missingEnvVars: configured
      ? []
      : [!hasBaseUrl ? 'API Base URL' : '', !(customBearerToken || customApiKey) ? 'API Key/Token' : ''].filter(Boolean),
    webhookSecret,
    webhookEnvVar: 'CUSTOM_WEBHOOK_SECRET',
  };
}

function timingSafeCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCourierWebhookAuth(
  provider: CourierProviderId,
  headers: Record<string, string | string[] | undefined>,
  rawBody: string
): { ok: boolean; statusCode: number; reason: string } {
  const resolved = resolveProviderCredentials(provider);
  const secret = resolved.webhookSecret;
  if (!secret) {
    return {
      ok: false,
      statusCode: 503,
      reason: `${resolved.webhookEnvVar} (or COURIER_WEBHOOK_SECRET) is not configured on the server.`,
    };
  }

  const getHeader = (name: string): string => {
    const val = headers[name.toLowerCase()];
    if (Array.isArray(val)) return (val[0] || '').trim();
    return typeof val === 'string' ? val.trim() : '';
  };

  const authHeader = getHeader('authorization');
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const directToken =
    getHeader(`x-${provider}-webhook-secret`) ||
    getHeader('x-webhook-token') ||
    getHeader('x-webhook-secret') ||
    bearerToken;

  if (directToken && timingSafeCompare(directToken, secret)) {
    return { ok: true, statusCode: 200, reason: 'Direct webhook token verified.' };
  }

  const sigHeader =
    getHeader(`x-${provider}-signature`) ||
    getHeader('x-webhook-signature') ||
    getHeader('x-hub-signature-256');
  if (sigHeader) {
    const normalizedSig = sigHeader.replace(/^sha256=/i, '').trim().toLowerCase();
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(rawBody || '', 'utf8')
      .digest('hex')
      .toLowerCase();
    if (timingSafeCompare(normalizedSig, expectedHex)) {
      return { ok: true, statusCode: 200, reason: 'HMAC-SHA256 signature verified.' };
    }
  }

  return {
    ok: false,
    statusCode: 401,
    reason: 'Invalid or missing courier webhook signature/token.',
  };
}

function mapCourierStatusToOrderStatus(
  provider: CourierProviderId,
  rawStatus: string
): MarketplaceOrderStatus | undefined {
  const s = rawStatus.trim().toLowerCase();
  if (!s) return undefined;

  if (s.includes('cancel') || s.includes('cancelled')) return 'cancelled';
  if (s.includes('return_in_transit') || (s.includes('return') && s.includes('transit'))) {
    return 'return_in_transit';
  }
  if (s.includes('return') && (s.includes('complete') || s.includes('received') || s.includes('seller'))) {
    return 'returned_to_seller';
  }
  if (s.includes('return') || s.includes('hold') || s.includes('on_hold')) return 'failed_delivery';
  if (s.includes('resched')) return 'rescheduled';
  if (s.includes('unavail') || s.includes('no answer') || s.includes('not answering')) {
    return 'customer_unavailable';
  }
  if (s.includes('fail') || (s.includes('partial_delivery') && s.includes('fail'))) return 'failed_delivery';
  if (s === 'delivered' || (s.includes('delivered') && !s.includes('partial') && !s.includes('not'))) {
    return 'delivered';
  }
  if (
    s.includes('assigned_for_delivery') ||
    s.includes('out_for_delivery') ||
    s.includes('out for delivery') ||
    s.includes('agent-area-change')
  ) {
    return 'out_for_delivery';
  }
  if (s.includes('destination') || s.includes('local_hub')) {
    return 'arrived_destination_hub';
  }
  if (s.includes('sorting')) {
    return 'arrived_sorting_center';
  }
  if (s.includes('transit') || s.includes('hub') || s.includes('received_at_last_mile') || s.includes('dispatched')) {
    return 'in_transit';
  }
  if (s.includes('picked') || s.includes('pickup_done')) {
    return 'picked_up';
  }
  if (s.includes('pickup') || s.includes('shipped') || s.includes('in_review')) {
    return 'shipped';
  }
  if (provider === 'pathao' && (s === 'order_created' || s === 'pending')) {
    return 'ready_to_ship';
  }
  return undefined;
}

async function safeFetchJson(
  url: string,
  init: RequestInit,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, cache: 'no-store' });
    const rawText = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, rawText };
  } finally {
    clearTimeout(timer);
  }
}

async function getPathaoBearerToken(
  baseUrl: string,
  creds: CourierCredentials
): Promise<{ ok: boolean; token?: string; error?: string; statusCode?: number }> {
  if (creds.pathaoApiKey) {
    return { ok: true, token: creds.pathaoApiKey };
  }
  if (!creds.pathaoClientId || !creds.pathaoClientSecret || !creds.pathaoUsername || !creds.pathaoPassword) {
    return { ok: false, error: 'Missing Pathao API key or OAuth credentials.' };
  }
  const resp = await safeFetchJson(`${baseUrl}/aladdin/api/v1/issue-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: creds.pathaoClientId,
      client_secret: creds.pathaoClientSecret,
      grant_type: 'password',
      username: creds.pathaoUsername,
      password: creds.pathaoPassword,
    }),
  });
  if (!resp.ok || !resp.data?.access_token) {
    return {
      ok: false,
      statusCode: resp.status,
      error:
        resp.data?.message ||
        `Pathao authentication failed (HTTP ${resp.status}). Check credentials & environment.`,
    };
  }
  return { ok: true, token: String(resp.data.access_token) };
}

function getEffectiveBaseUrl(cfgFile: StoredCouriersFile, providerId: CourierProviderId): string {
  if (isBuiltinProvider(providerId)) {
    const entry = cfgFile.providers[providerId];
    return COURIER_HOSTS[providerId][entry.environment];
  }
  return cfgFile.customCouriers[providerId]?.apiBaseUrl || '';
}

export async function testCourierConnection(provider: CourierProviderId): Promise<{
  ok: boolean;
  provider: CourierProviderId;
  status: CourierConnectionState;
  environment: CourierEnvironment;
  latencyMs: number;
  message: string;
  checkedAtMs: number;
}> {
  const cfgFile = loadCouriersConfig();
  const found = findCourierEntry(cfgFile, provider);
  if (!found) {
    return {
      ok: false,
      provider,
      status: 'error',
      environment: 'production',
      latencyMs: 0,
      message: 'Courier partner not found.',
      checkedAtMs: Date.now(),
    };
  }
  const entry = found.entry;
  const env = entry.environment;
  const baseUrl = getEffectiveBaseUrl(cfgFile, provider);
  const resolved = resolveProviderCredentials(provider);
  const now = Date.now();

  if (!resolved.configured) {
    const message = `Not Connected: Missing ${resolved.missingEnvVars.join(', ')} on server.`;
    entry.lastTestAtMs = now;
    entry.lastTestOk = false;
    entry.lastTestMessage = message;
    saveCouriersConfig(cfgFile);
    return {
      ok: false,
      provider,
      status: 'not_connected',
      environment: env,
      latencyMs: 0,
      message,
      checkedAtMs: now,
    };
  }

  const started = Date.now();
  try {
    let ok = false;
    let message = '';

    if (provider === 'pathao') {
      const authRes = await getPathaoBearerToken(baseUrl, resolved.creds);
      if (!authRes.ok || !authRes.token) {
        ok = false;
        message = authRes.error || 'Pathao authentication failed.';
      } else {
        const probe = await safeFetchJson(`${baseUrl}/aladdin/api/v1/city-list`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${authRes.token}`, Accept: 'application/json' },
        });
        ok = probe.ok;
        message = probe.ok
          ? `Connected to Pathao (${env}) API.`
          : `Pathao (${env}) API returned HTTP ${probe.status}: ${probe.data?.message || 'Verification failed'}.`;
      }
    } else if (provider === 'steadfast') {
      const probe = await safeFetchJson(`${baseUrl}/get_balance`, {
        method: 'GET',
        headers: {
          'Api-Key': resolved.creds.steadfastApiKey || '',
          'Secret-Key': resolved.creds.steadfastSecretKey || '',
          Accept: 'application/json',
        },
      });
      ok = probe.ok && (probe.data?.status === 200 || probe.data?.current_balance !== undefined);
      message = ok
        ? `Connected to Steadfast (${env}) API.`
        : `Steadfast (${env}) API returned HTTP ${probe.status}: ${probe.data?.message || 'Check API key and secret.'}`;
    } else if (provider === 'redx') {
      const probe = await safeFetchJson(`${baseUrl}/areas`, {
        method: 'GET',
        headers: {
          'API-ACCESS-TOKEN': `Bearer ${resolved.creds.redxApiToken || ''}`,
          Accept: 'application/json',
        },
      });
      ok = probe.ok;
      message = probe.ok
        ? `Connected to REDX (${env}) API.`
        : `REDX (${env}) API returned HTTP ${probe.status}: ${probe.data?.message || 'Check API access token.'}`;
    } else if (provider === 'ecourier') {
      const probe = await safeFetchJson(`${baseUrl}/city-list`, {
        method: 'POST',
        headers: {
          'API-KEY': resolved.creds.ecourierApiKey || '',
          'API-SECRET': resolved.creds.ecourierApiSecret || '',
          'USER-ID': resolved.creds.ecourierUserId || '',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: '{}',
      });
      ok = probe.ok;
      message = probe.ok
        ? `Connected to eCourier (${env}) API.`
        : `eCourier (${env}) API returned HTTP ${probe.status}: ${probe.data?.message || 'Check API key/secret/user ID.'}`;
    } else {
      const safeUrl = sanitizeExternalCourierUrl(baseUrl, false);
      if (!safeUrl) {
        ok = false;
        message = 'Custom courier API Base URL must be a valid public HTTPS endpoint.';
      } else {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (resolved.creds.customBearerToken) {
          headers.Authorization = `Bearer ${resolved.creds.customBearerToken}`;
        }
        if (resolved.creds.customApiKey) {
          headers['X-API-Key'] = resolved.creds.customApiKey;
        }
        if (resolved.creds.customApiSecret) {
          headers['X-API-Secret'] = resolved.creds.customApiSecret;
        }
        const probe = await safeFetchJson(safeUrl, { method: 'GET', headers });
        ok = probe.ok;
        message = probe.ok
          ? `Connected to ${found.label} (${env}) endpoint.`
          : `${found.label} endpoint returned HTTP ${probe.status}.`;
      }
    }

    const latencyMs = Date.now() - started;
    entry.lastTestAtMs = now;
    entry.lastTestOk = ok;
    entry.lastTestMessage = message;
    saveCouriersConfig(cfgFile);
    return {
      ok,
      provider,
      status: ok ? 'connected' : 'error',
      environment: env,
      latencyMs,
      message,
      checkedAtMs: now,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const message =
      err instanceof Error ? `Connection error: ${err.message}` : 'Network error contacting courier API.';
    entry.lastTestAtMs = now;
    entry.lastTestOk = false;
    entry.lastTestMessage = message;
    saveCouriersConfig(cfgFile);
    return {
      ok: false,
      provider,
      status: 'error',
      environment: env,
      latencyMs,
      message,
      checkedAtMs: now,
    };
  }
}

export async function fetchCourierTrackingStatus(
  provider: CourierProviderId,
  trackingNumber: string
): Promise<CourierTrackingResult> {
  const cfgFile = loadCouriersConfig();
  const found = findCourierEntry(cfgFile, provider);
  const now = Date.now();
  const cleanTracking = trackingNumber.trim();
  if (!found) {
    return {
      ok: false,
      provider,
      status: 'error',
      trackingNumber: cleanTracking,
      note: 'Courier partner not configured.',
      environment: 'production',
      checkedAtMs: now,
    };
  }
  const entry = found.entry;
  const env = entry.environment;
  const baseUrl = getEffectiveBaseUrl(cfgFile, provider);
  const resolved = resolveProviderCredentials(provider);

  if (!resolved.configured) {
    return {
      ok: false,
      provider,
      status: 'not_connected',
      trackingNumber: cleanTracking,
      note: `${found.label} is Not Connected. Missing ${resolved.missingEnvVars.join(', ')}.`,
      environment: env,
      checkedAtMs: now,
    };
  }
  if (!cleanTracking) {
    return {
      ok: false,
      provider,
      status: 'error',
      trackingNumber: '',
      note: 'Tracking number is missing for this shipment.',
      environment: env,
      checkedAtMs: now,
    };
  }

  try {
    if (provider === 'pathao') {
      const authRes = await getPathaoBearerToken(baseUrl, resolved.creds);
      if (!authRes.ok || !authRes.token) {
        return {
          ok: false,
          provider,
          status: 'error',
          trackingNumber: cleanTracking,
          note: authRes.error || 'Pathao authentication failed.',
          environment: env,
          checkedAtMs: now,
        };
      }
      const resp = await safeFetchJson(
        `${baseUrl}/aladdin/api/v1/orders/${encodeURIComponent(cleanTracking)}/info`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${authRes.token}`, Accept: 'application/json' },
        }
      );
      if (!resp.ok) {
        return {
          ok: false,
          provider,
          status: 'error',
          trackingNumber: cleanTracking,
          note: `Pathao tracking lookup failed (HTTP ${resp.status}).`,
          environment: env,
          checkedAtMs: now,
        };
      }
      const info = resp.data?.data || {};
      const rawStatus = String(info.order_status || info.order_status_slug || '');
      const mappedOrderStatus = mapCourierStatusToOrderStatus('pathao', rawStatus);
      entry.lastSyncAtMs = now;
      saveCouriersConfig(cfgFile);
      return {
        ok: true,
        provider,
        status: 'connected',
        trackingNumber: cleanTracking,
        rawStatus,
        mappedOrderStatus,
        agentName: safeStr(info.delivery_man_name || info.rider_name, 80) || undefined,
        agentPhone: safeStr(info.delivery_man_phone || info.rider_phone, 24) || undefined,
        note: rawStatus ? `Pathao status: ${rawStatus}` : 'Pathao responded with no status update.',
        environment: env,
        checkedAtMs: now,
      };
    }

    if (provider === 'steadfast') {
      const resp = await safeFetchJson(
        `${baseUrl}/status_by_trackingcode/${encodeURIComponent(cleanTracking)}`,
        {
          method: 'GET',
          headers: {
            'Api-Key': resolved.creds.steadfastApiKey || '',
            'Secret-Key': resolved.creds.steadfastSecretKey || '',
            Accept: 'application/json',
          },
        }
      );
      if (!resp.ok) {
        return {
          ok: false,
          provider,
          status: 'error',
          trackingNumber: cleanTracking,
          note: `Steadfast tracking lookup failed (HTTP ${resp.status}).`,
          environment: env,
          checkedAtMs: now,
        };
      }
      const rawStatus = String(resp.data?.delivery_status || '');
      const mappedOrderStatus = mapCourierStatusToOrderStatus('steadfast', rawStatus);
      entry.lastSyncAtMs = now;
      saveCouriersConfig(cfgFile);
      return {
        ok: true,
        provider,
        status: 'connected',
        trackingNumber: cleanTracking,
        rawStatus,
        mappedOrderStatus,
        note: rawStatus ? `Steadfast status: ${rawStatus}` : 'Steadfast responded with no status update.',
        environment: env,
        checkedAtMs: now,
      };
    }

    if (provider === 'redx') {
      const resp = await safeFetchJson(
        `${baseUrl}/parcel/track/${encodeURIComponent(cleanTracking)}`,
        {
          method: 'GET',
          headers: {
            'API-ACCESS-TOKEN': `Bearer ${resolved.creds.redxApiToken || ''}`,
            Accept: 'application/json',
          },
        }
      );
      if (!resp.ok) {
        return {
          ok: false,
          provider,
          status: 'error',
          trackingNumber: cleanTracking,
          note: `REDX tracking lookup failed (HTTP ${resp.status}).`,
          environment: env,
          checkedAtMs: now,
        };
      }
      const trackingEvents = Array.isArray(resp.data?.tracking) ? resp.data.tracking : [];
      const latest = trackingEvents[trackingEvents.length - 1] || resp.data?.parcel || {};
      const rawStatus = String(latest?.message_en || latest?.status || resp.data?.status || '');
      const mappedOrderStatus = mapCourierStatusToOrderStatus('redx', rawStatus);
      entry.lastSyncAtMs = now;
      saveCouriersConfig(cfgFile);
      return {
        ok: true,
        provider,
        status: 'connected',
        trackingNumber: cleanTracking,
        rawStatus,
        mappedOrderStatus,
        agentName: safeStr(latest?.rider_name || resp.data?.parcel?.delivery_man_name, 80) || undefined,
        agentPhone: safeStr(latest?.rider_phone || resp.data?.parcel?.delivery_man_phone, 24) || undefined,
        note: rawStatus ? `REDX status: ${rawStatus}` : 'REDX responded with no tracking event.',
        environment: env,
        checkedAtMs: now,
      };
    }

    if (provider === 'ecourier') {
      const resp = await safeFetchJson(`${baseUrl}/track`, {
        method: 'POST',
        headers: {
          'API-KEY': resolved.creds.ecourierApiKey || '',
          'API-SECRET': resolved.creds.ecourierApiSecret || '',
          'USER-ID': resolved.creds.ecourierUserId || '',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ ecr: cleanTracking }),
      });
      if (!resp.ok) {
        return {
          ok: false,
          provider,
          status: 'error',
          trackingNumber: cleanTracking,
          note: `eCourier tracking lookup failed (HTTP ${resp.status}).`,
          environment: env,
          checkedAtMs: now,
        };
      }
      const queryData = Array.isArray(resp.data?.query_data?.status) ? resp.data.query_data.status : [];
      const latest = queryData[0] || resp.data?.query_data || {};
      const rawStatus = String(latest?.status || resp.data?.status || '');
      const mappedOrderStatus = mapCourierStatusToOrderStatus('ecourier', rawStatus);
      entry.lastSyncAtMs = now;
      saveCouriersConfig(cfgFile);
      return {
        ok: true,
        provider,
        status: 'connected',
        trackingNumber: cleanTracking,
        rawStatus,
        mappedOrderStatus,
        locationName: safeStr(latest?.hub || latest?.comment, 100) || undefined,
        agentName: safeStr(latest?.rider_name || resp.data?.rider_name, 80) || undefined,
        agentPhone: safeStr(latest?.rider_phone || resp.data?.rider_phone, 24) || undefined,
        note: rawStatus ? `eCourier status: ${rawStatus}` : 'eCourier responded with no tracking event.',
        environment: env,
        checkedAtMs: now,
      };
    }

    // Custom courier tracking
    if (found.isCustom) {
      const safeBase = sanitizeExternalCourierUrl(found.entry.apiBaseUrl, false);
      const trackPath = safeStr(found.entry.trackingPath, 160) || '/track/{tracking}';
      const url = trackPath.includes('{tracking}')
        ? `${safeBase}${trackPath.startsWith('/') ? '' : '/'}${trackPath.replace('{tracking}', encodeURIComponent(cleanTracking))}`
        : `${safeBase}${trackPath.startsWith('/') ? '' : '/'}${trackPath}?tracking=${encodeURIComponent(cleanTracking)}`;
      if (!safeBase) {
        return {
          ok: false,
          provider,
          status: 'error',
          trackingNumber: cleanTracking,
          note: 'Invalid custom courier API base URL.',
          environment: env,
          checkedAtMs: now,
        };
      }
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (resolved.creds.customBearerToken) headers.Authorization = `Bearer ${resolved.creds.customBearerToken}`;
      if (resolved.creds.customApiKey) headers['X-API-Key'] = resolved.creds.customApiKey;
      if (resolved.creds.customApiSecret) headers['X-API-Secret'] = resolved.creds.customApiSecret;
      const resp = await safeFetchJson(url, { method: 'GET', headers });
      if (!resp.ok) {
        return {
          ok: false,
          provider,
          status: 'error',
          trackingNumber: cleanTracking,
          note: `${found.label} tracking failed (HTTP ${resp.status}).`,
          environment: env,
          checkedAtMs: now,
        };
      }
      const rawStatus = String(resp.data?.status || resp.data?.delivery_status || '');
      const mappedOrderStatus = mapCourierStatusToOrderStatus(provider, rawStatus);
      entry.lastSyncAtMs = now;
      saveCouriersConfig(cfgFile);
      return {
        ok: true,
        provider,
        status: 'connected',
        trackingNumber: cleanTracking,
        rawStatus,
        mappedOrderStatus,
        locationName: safeStr(resp.data?.location || resp.data?.hub, 100) || undefined,
        agentName: safeStr(resp.data?.agent_name || resp.data?.rider_name, 80) || undefined,
        agentPhone: safeStr(resp.data?.agent_phone || resp.data?.rider_phone, 24) || undefined,
        note: rawStatus ? `${found.label} status: ${rawStatus}` : `${found.label} responded.`,
        environment: env,
        checkedAtMs: now,
      };
    }

    return {
      ok: false,
      provider,
      status: 'error',
      trackingNumber: cleanTracking,
      note: 'Unsupported courier tracking operation.',
      environment: env,
      checkedAtMs: now,
    };
  } catch (err) {
    return {
      ok: false,
      provider,
      status: 'error',
      trackingNumber: cleanTracking,
      note: err instanceof Error ? `Tracking sync error: ${err.message}` : 'Network error syncing tracking.',
      environment: env,
      checkedAtMs: now,
    };
  }
}

export function getCourierAdminSummaries(): CourierAdminSummary[] {
  const cfgFile = loadCouriersConfig();
  const buildSummary = (
    id: string,
    label: string,
    code: string,
    isCustom: boolean,
    entry: StoredCourierConfigEntry,
    customMeta?: { apiBaseUrl?: string; bookingPath?: string; trackingPath?: string }
  ): CourierAdminSummary => {
    const resolved = resolveProviderCredentials(id);
    const status: CourierConnectionState = !resolved.configured
      ? 'not_connected'
      : entry.lastTestOk === false
        ? 'error'
        : 'connected';
    return {
      id,
      label,
      code,
      logoUrl: entry.logoUrl || '',
      isCustom,
      enabled: entry.enabled,
      environment: entry.environment,
      configured: resolved.configured,
      hasStoredCredentials: resolved.hasStoredCredentials,
      status,
      credentialSource: resolved.source,
      requiredEnvVars: resolved.requiredEnvVars,
      missingEnvVars: resolved.missingEnvVars,
      webhookConfigured: Boolean(resolved.webhookSecret),
      webhookEnvVar: resolved.webhookEnvVar,
      webhookPath: `/api/marketplace/webhooks/${id}`,
      baseUrl: isCustom ? customMeta?.apiBaseUrl || '' : getEffectiveBaseUrl(cfgFile, id),
      supportPhone: entry.supportPhone || '',
      supportUrl: entry.supportUrl || '',
      bookingPath: customMeta?.bookingPath,
      trackingPath: customMeta?.trackingPath,
      baseDeliveryFeeBdt: Number(entry.baseDeliveryFeeBdt ?? 70),
      codChargePercent: Number(entry.codChargePercent ?? 1),
      remittanceCycleDays: Number(entry.remittanceCycleDays ?? 3),
      lastTestAtMs: entry.lastTestAtMs,
      lastTestOk: entry.lastTestOk,
      lastTestMessage: entry.lastTestMessage,
      lastSyncAtMs: entry.lastSyncAtMs,
      lastWebhookAtMs: entry.lastWebhookAtMs,
      webhookEventsCount: entry.webhookEventsCount,
      updatedAtMs: entry.updatedAtMs,
    };
  };

  const builtins = BUILTIN_PROVIDERS.map((id) =>
    buildSummary(id, PROVIDER_LABELS[id], PROVIDER_DEFAULT_META[id].code, false, cfgFile.providers[id])
  );
  const customs = Object.values(cfgFile.customCouriers || {}).map((c) =>
    buildSummary(c.id, c.label, c.code, true, c, {
      apiBaseUrl: c.apiBaseUrl,
      bookingPath: c.bookingPath,
      trackingPath: c.trackingPath,
    })
  );
  return [...builtins, ...customs];
}

export function getMarketplaceCourierProviderStatuses(): MarketplaceCourierProviderStatus[] {
  const summaries = getCourierAdminSummaries();
  return [
    ...summaries.map((s) => ({
      id: s.id,
      label: s.label,
      code: s.code,
      logoUrl: s.logoUrl,
      isCustom: s.isCustom,
      enabled: s.enabled,
      configured: s.configured,
      hasStoredCredentials: s.hasStoredCredentials,
      environment: s.environment,
      apiBaseUrl: s.baseUrl,
      supportPhone: s.supportPhone,
      supportUrl: s.supportUrl,
      webhookConfigured: s.webhookConfigured,
      baseDeliveryFeeBdt: s.baseDeliveryFeeBdt,
      codChargePercent: s.codChargePercent,
      remittanceCycleDays: s.remittanceCycleDays,
      mode: s.configured ? ('api_live' as const) : ('manual_scan_only' as const),
      requiredEnvVars: s.requiredEnvVars,
      note: s.configured
        ? `${s.status === 'connected' ? 'Connected' : 'Error'} (${s.environment}). Webhook ${s.webhookConfigured ? 'verified' : 'not configured'}.`
        : `Not Connected — missing ${s.missingEnvVars.join(', ')} on server.`,
    })),
    {
      id: 'manual',
      label: 'NEXUS Delivery & Manual Scans',
      code: 'MANUAL',
      isCustom: false,
      enabled: true,
      configured: true,
      mode: 'manual_scan_only',
      requiredEnvVars: [],
      note: 'Built-in delivery partner opt-in GPS sharing and verified seller/courier scan timeline.',
    },
  ];
}

export async function createCourierConsignment(params: {
  provider: CourierProviderId | 'manual';
  orderId: string;
  groupId: string;
  isReturn?: boolean;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  city?: string;
  area?: string;
  codAmountBdt: number;
  itemDescription: string;
  weightKg?: number;
}): Promise<{
  ok: boolean;
  mode: 'api_live' | 'manual_scan_only';
  consignmentId: string | null;
  trackingNumber: string;
  courierName: string;
  courierCode?: string;
  courierLogoUrl?: string;
  courierSupportPhone?: string;
  courierSupportUrl?: string;
  trackingUrl?: string;
  assignedAgentName?: string;
  assignedAgentPhone?: string;
  message: string;
}> {
  const prefix = params.isReturn ? 'RET' : 'NXS';
  const fallbackTracking = `${prefix}-${params.groupId.slice(-6).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  if (params.provider === 'manual') {
    return {
      ok: true,
      mode: 'manual_scan_only',
      consignmentId: null,
      trackingNumber: fallbackTracking,
      courierName: 'NEXUS Delivery (Manual)',
      courierCode: 'MANUAL',
      message: 'Local tracking reference generated for manual/self-pickup dispatch.',
    };
  }

  const cfgFile = loadCouriersConfig();
  const found = findCourierEntry(cfgFile, params.provider);
  if (!found) {
    return {
      ok: false,
      mode: 'manual_scan_only',
      consignmentId: null,
      trackingNumber: fallbackTracking,
      courierName: params.provider,
      message: `Courier provider "${params.provider}" does not exist.`,
    };
  }

  const entry = found.entry;
  const label = found.label;
  const cred = resolveProviderCredentials(params.provider);

  if (!entry.enabled || !cred.configured) {
    return {
      ok: true,
      mode: 'manual_scan_only',
      consignmentId: null,
      trackingNumber: fallbackTracking,
      courierName: `${label} (Manual Scan)`,
      courierCode: found.code,
      courierLogoUrl: entry.logoUrl,
      courierSupportPhone: entry.supportPhone,
      courierSupportUrl: entry.supportUrl,
      message: `${label} API is not connected/enabled yet; tracking reference ${fallbackTracking} issued in manual_scan_only mode.`,
    };
  }

  const baseUrl = getEffectiveBaseUrl(cfgFile, params.provider);
  try {
    if (params.provider === 'steadfast') {
      const resp = await fetch(`${baseUrl}/create_order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Api-Key': cred.creds.steadfastApiKey || '',
          'Secret-Key': cred.creds.steadfastSecretKey || '',
        },
        body: JSON.stringify({
          invoice: `${prefix}-${params.groupId}`,
          recipient_name: params.recipientName,
          recipient_phone: params.recipientPhone,
          recipient_address: params.recipientAddress,
          cod_amount: params.isReturn ? 0 : Math.max(0, Math.round(params.codAmountBdt)),
          note: params.itemDescription.slice(0, 200),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json().catch(() => ({}))) as any;
      if (!resp.ok || (json.status && Number(json.status) !== 200)) {
        return {
          ok: false,
          mode: 'api_live',
          consignmentId: null,
          trackingNumber: '',
          courierName: label,
          courierCode: found.code,
          courierLogoUrl: entry.logoUrl,
          courierSupportPhone: entry.supportPhone,
          courierSupportUrl: entry.supportUrl,
          message: json?.message || `Steadfast create_order failed (HTTP ${resp.status}).`,
        };
      }
      const cId = String(json?.consignment?.consignment_id || '');
      const track = String(json?.consignment?.tracking_code || cId || fallbackTracking);
      return {
        ok: true,
        mode: 'api_live',
        consignmentId: cId || null,
        trackingNumber: track,
        courierName: label,
        courierCode: found.code,
        courierLogoUrl: entry.logoUrl,
        courierSupportPhone: entry.supportPhone,
        courierSupportUrl: entry.supportUrl,
        trackingUrl: `https://steadfast.com.bd/t/${encodeURIComponent(track)}`,
        message: `${label} consignment created successfully.`,
      };
    }

    if (params.provider === 'redx') {
      const resp = await fetch(`${baseUrl}/parcel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'API-ACCESS-TOKEN': `Bearer ${cred.creds.redxApiToken || ''}`,
        },
        body: JSON.stringify({
          customer_name: params.recipientName,
          customer_phone: params.recipientPhone,
          delivery_area: params.area || params.city || 'Dhaka',
          customer_address: params.recipientAddress,
          merchant_invoice_id: `${prefix}-${params.groupId}`,
          cash_collection_amount: params.isReturn ? 0 : Math.max(0, Math.round(params.codAmountBdt)),
          parcel_weight: Math.max(500, Math.round((params.weightKg || 0.5) * 1000)),
          instruction: params.itemDescription.slice(0, 200),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json().catch(() => ({}))) as any;
      if (!resp.ok || !json?.tracking_id) {
        return {
          ok: false,
          mode: 'api_live',
          consignmentId: null,
          trackingNumber: '',
          courierName: label,
          courierCode: found.code,
          courierLogoUrl: entry.logoUrl,
          courierSupportPhone: entry.supportPhone,
          courierSupportUrl: entry.supportUrl,
          message: json?.message || `REDX parcel booking failed (HTTP ${resp.status}).`,
        };
      }
      return {
        ok: true,
        mode: 'api_live',
        consignmentId: String(json.tracking_id),
        trackingNumber: String(json.tracking_id),
        courierName: label,
        courierCode: found.code,
        courierLogoUrl: entry.logoUrl,
        courierSupportPhone: entry.supportPhone,
        courierSupportUrl: entry.supportUrl,
        trackingUrl: `https://redx.com.bd/track-global-parcel/?trackingId=${encodeURIComponent(String(json.tracking_id))}`,
        message: `${label} parcel booked successfully.`,
      };
    }

    if (params.provider === 'ecourier') {
      const resp = await fetch(`${baseUrl}/order-place`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'API-KEY': cred.creds.ecourierApiKey || '',
          'API-SECRET': cred.creds.ecourierApiSecret || '',
          'USER-ID': cred.creds.ecourierUserId || '',
        },
        body: JSON.stringify({
          recipient_name: params.recipientName,
          recipient_mobile: params.recipientPhone,
          recipient_city: params.city || 'Dhaka',
          recipient_area: params.area || params.city || 'Dhaka',
          recipient_address: params.recipientAddress,
          package_code: '#2416',
          product_price: params.isReturn ? 0 : Math.max(0, Math.round(params.codAmountBdt)),
          payment_method: params.isReturn || params.codAmountBdt <= 0 ? 'MPAY' : 'COD',
          parcel_type: 'BOX',
          comments: params.itemDescription.slice(0, 200),
          recipient_landmark: `${prefix}-${params.groupId}`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json().catch(() => ({}))) as any;
      const ecrId = String(json?.ID || json?.tracking_id || json?.ecr || '');
      if (!resp.ok || !ecrId) {
        return {
          ok: false,
          mode: 'api_live',
          consignmentId: null,
          trackingNumber: '',
          courierName: label,
          courierCode: found.code,
          courierLogoUrl: entry.logoUrl,
          courierSupportPhone: entry.supportPhone,
          courierSupportUrl: entry.supportUrl,
          message: json?.message || `eCourier booking failed (HTTP ${resp.status}).`,
        };
      }
      return {
        ok: true,
        mode: 'api_live',
        consignmentId: ecrId,
        trackingNumber: ecrId,
        courierName: label,
        courierCode: found.code,
        courierLogoUrl: entry.logoUrl,
        courierSupportPhone: entry.supportPhone,
        courierSupportUrl: entry.supportUrl,
        trackingUrl: `https://ecourier.com.bd/tracking/?tracking_no=${encodeURIComponent(ecrId)}`,
        message: `${label} parcel booked successfully.`,
      };
    }

    if (params.provider === 'pathao') {
      return {
        ok: true,
        mode: 'manual_scan_only',
        consignmentId: null,
        trackingNumber: fallbackTracking,
        courierName: `${label} (Manual Dispatch)`,
        courierCode: found.code,
        courierLogoUrl: entry.logoUrl,
        courierSupportPhone: entry.supportPhone,
        courierSupportUrl: entry.supportUrl,
        message: `Pathao store/zone mapping requires merchant store_id; issued tracking reference ${fallbackTracking} in manual_scan_only mode.`,
      };
    }

    // Custom courier partner booking (if bookingPath configured)
    if (found.isCustom && found.entry.bookingPath) {
      const safeBase = sanitizeExternalCourierUrl(found.entry.apiBaseUrl, false);
      const bookPath = found.entry.bookingPath.startsWith('/') ? found.entry.bookingPath : `/${found.entry.bookingPath}`;
      if (safeBase) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
        if (cred.creds.customBearerToken) headers.Authorization = `Bearer ${cred.creds.customBearerToken}`;
        if (cred.creds.customApiKey) headers['X-API-Key'] = cred.creds.customApiKey;
        if (cred.creds.customApiSecret) headers['X-API-Secret'] = cred.creds.customApiSecret;
        const resp = await fetch(`${safeBase}${bookPath}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            reference_id: `${prefix}-${params.groupId}`,
            order_id: params.orderId,
            recipient_name: params.recipientName,
            recipient_phone: params.recipientPhone,
            recipient_address: params.recipientAddress,
            city: params.city || 'Dhaka',
            area: params.area || '',
            cod_amount_bdt: params.isReturn ? 0 : Math.max(0, Math.round(params.codAmountBdt)),
            item_description: params.itemDescription.slice(0, 200),
          }),
          signal: AbortSignal.timeout(10_000),
        });
        const json = (await resp.json().catch(() => ({}))) as any;
        const track = String(json?.tracking_number || json?.tracking_id || json?.consignment_id || '');
        if (!resp.ok || !track) {
          return {
            ok: false,
            mode: 'api_live',
            consignmentId: null,
            trackingNumber: '',
            courierName: label,
            courierCode: found.code,
            courierLogoUrl: entry.logoUrl,
            courierSupportPhone: entry.supportPhone,
            courierSupportUrl: entry.supportUrl,
            message: json?.message || `${label} booking failed (HTTP ${resp.status}).`,
          };
        }
        return {
          ok: true,
          mode: 'api_live',
          consignmentId: String(json?.consignment_id || track),
          trackingNumber: track,
          courierName: label,
          courierCode: found.code,
          courierLogoUrl: entry.logoUrl,
          courierSupportPhone: entry.supportPhone,
          courierSupportUrl: entry.supportUrl,
          assignedAgentName: safeStr(json?.agent_name || json?.rider_name, 80) || undefined,
          assignedAgentPhone: safeStr(json?.agent_phone || json?.rider_phone, 24) || undefined,
          message: `${label} pickup booked successfully.`,
        };
      }
    }
  } catch (err) {
    return {
      ok: false,
      mode: 'api_live',
      consignmentId: null,
      trackingNumber: '',
      courierName: label,
      courierCode: found.code,
      courierLogoUrl: entry.logoUrl,
      courierSupportPhone: entry.supportPhone,
      courierSupportUrl: entry.supportUrl,
      message: err instanceof Error ? err.message : `${label} network request failed.`,
    };
  }

  return {
    ok: true,
    mode: 'manual_scan_only',
    consignmentId: null,
    trackingNumber: fallbackTracking,
    courierName: label,
    courierCode: found.code,
    courierLogoUrl: entry.logoUrl,
    courierSupportPhone: entry.supportPhone,
    courierSupportUrl: entry.supportUrl,
    message: `Issued tracking reference ${fallbackTracking} in manual_scan_only mode.`,
  };
}

function parseWebhookTrackingPayload(provider: CourierProviderId, body: any): {
  trackingNumber: string;
  rawStatus: string;
  locationName?: string;
  agentName?: string;
  agentPhone?: string;
} {
  if (!body || typeof body !== 'object') {
    return { trackingNumber: '', rawStatus: '' };
  }
  if (provider === 'pathao') {
    return {
      trackingNumber: String(body.consignment_id || body.merchant_order_id || '').trim(),
      rawStatus: String(body.event || body.order_status || '').trim(),
      locationName: typeof body.hub_name === 'string' ? body.hub_name : undefined,
      agentName: safeStr(body.delivery_man_name || body.rider_name, 80) || undefined,
      agentPhone: safeStr(body.delivery_man_phone || body.rider_phone, 24) || undefined,
    };
  }
  if (provider === 'steadfast') {
    return {
      trackingNumber: String(body.tracking_code || body.consignment_id || body.invoice || '').trim(),
      rawStatus: String(body.status || body.delivery_status || body.notification_type || '').trim(),
      locationName: typeof body.tracking_message === 'string' ? body.tracking_message.slice(0, 80) : undefined,
      agentName: safeStr(body.rider_name || body.delivery_man_name, 80) || undefined,
      agentPhone: safeStr(body.rider_phone || body.delivery_man_phone, 24) || undefined,
    };
  }
  if (provider === 'ecourier') {
    return {
      trackingNumber: String(body.ecr || body.tracking_no || body.ID || '').trim(),
      rawStatus: String(body.status || body.event || '').trim(),
      locationName: typeof body.hub === 'string' ? body.hub : undefined,
      agentName: safeStr(body.rider_name || body.delivery_man_name, 80) || undefined,
      agentPhone: safeStr(body.rider_phone || body.delivery_man_phone, 24) || undefined,
    };
  }
  return {
    trackingNumber: String(body.tracking_id || body.tracking_number || body.merchant_invoice_id || '').trim(),
    rawStatus: String(body.status || body.event || body.message_en || '').trim(),
    locationName: typeof body.hub_name === 'string' ? body.hub_name : typeof body.location === 'string' ? body.location : undefined,
    agentName: safeStr(body.agent_name || body.rider_name || body.delivery_man_name, 80) || undefined,
    agentPhone: safeStr(body.agent_phone || body.rider_phone || body.delivery_man_phone, 24) || undefined,
  };
}

export function registerCourierRoutes(app: express.Application, deps: CourierWebhookDeps): void {
  // Public/Seller: get enabled couriers for NEXUS Courier selector (NEVER exposes secrets!)
  app.get('/api/marketplace/couriers/enabled', async (req, res) => {
    if (deps.requireAuth) {
      const auth = await deps.requireAuth(req, res);
      if (!auth) return;
    }
    const store = deps.loadStore();
    const couriers = getMarketplaceCourierProviderStatuses().filter((c) => c.enabled !== false && c.id !== 'manual');
    res.json({
      ok: true,
      nexusCourierEnabled: store.config?.nexusCourierEnabled !== false,
      sellersOwnCourierEnabled: store.config?.sellersOwnCourierEnabled !== false,
      couriers,
    });
  });

  // Admin: list courier integration status (NEVER returns secret values)
  app.get('/api/marketplace/admin/couriers', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      couriers: getCourierAdminSummaries(),
      webhookSecretEnvFallback: 'COURIER_WEBHOOK_SECRET',
    });
  });

  // Admin: add a dynamic custom courier partner
  app.post('/api/marketplace/admin/couriers', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const b = req.body || {};
    const label = safeStr(b.label || b.name, 80);
    if (label.length < 2) {
      res.status(400).json({ ok: false, error: 'Courier partner name is required (min 2 chars).' });
      return;
    }
    const rawSlug = (safeStr(b.code || label, 28) || 'custom')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const customId = `custom_${rawSlug || crypto.randomBytes(3).toString('hex')}`;
    const apiBaseUrl = sanitizeExternalCourierUrl(b.apiBaseUrl, false);
    if (b.apiBaseUrl && !apiBaseUrl) {
      res.status(400).json({ ok: false, error: 'Invalid or private API Base URL. Provide a valid public URL.' });
      return;
    }

    const cfgFile = loadCouriersConfig();
    if (cfgFile.customCouriers[customId]) {
      res.status(409).json({ ok: false, error: `A custom courier with ID "${customId}" already exists.` });
      return;
    }

    const now = Date.now();
    const creds: CourierCredentials = {};
    if (typeof b.credentials?.customApiKey === 'string' && b.credentials.customApiKey.trim()) {
      creds.customApiKey = b.credentials.customApiKey.trim().slice(0, 512);
    }
    if (typeof b.credentials?.customApiSecret === 'string' && b.credentials.customApiSecret.trim()) {
      creds.customApiSecret = b.credentials.customApiSecret.trim().slice(0, 512);
    }
    if (typeof b.credentials?.customBearerToken === 'string' && b.credentials.customBearerToken.trim()) {
      creds.customBearerToken = b.credentials.customBearerToken.trim().slice(0, 512);
    }
    if (typeof b.credentials?.customWebhookSecret === 'string' && b.credentials.customWebhookSecret.trim()) {
      creds.customWebhookSecret = b.credentials.customWebhookSecret.trim().slice(0, 512);
    }

    cfgFile.customCouriers[customId] = {
      id: customId,
      label,
      code: (safeStr(b.code, 24) || rawSlug).toUpperCase(),
      logoUrl: sanitizeLogoOrImage(b.logoUrl),
      enabled: b.enabled !== false,
      environment: b.environment === 'sandbox' ? 'sandbox' : 'production',
      apiBaseUrl,
      bookingPath: safeStr(b.bookingPath, 160),
      trackingPath: safeStr(b.trackingPath, 160),
      supportPhone: safeStr(b.supportPhone, 24),
      supportUrl: sanitizeExternalCourierUrl(b.supportUrl, false),
      baseDeliveryFeeBdt: Math.max(0, Math.round(Number(b.baseDeliveryFeeBdt ?? 70))),
      codChargePercent: Math.max(0, Math.min(20, Number(b.codChargePercent ?? 1))),
      remittanceCycleDays: Math.max(1, Math.min(60, Math.round(Number(b.remittanceCycleDays ?? 3)))),
      lastTestAtMs: null,
      lastTestOk: null,
      lastTestMessage: '',
      lastSyncAtMs: null,
      lastWebhookAtMs: null,
      webhookEventsCount: 0,
      updatedAtMs: now,
      updatedBy: auth.email || auth.uid,
      encryptedCredentials: Object.keys(creds).length > 0 ? encryptCredentials(creds) : null,
    };
    saveCouriersConfig(cfgFile);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'courier_custom_created',
        targetType: 'config',
        targetId: customId,
        details: `Added custom courier partner "${label}" (${customId}).`,
      });
      deps.saveStore(store);
    });

    res.status(201).json({ ok: true, courierId: customId, couriers: getCourierAdminSummaries() });
  });

  // Admin: delete custom courier partner
  app.delete('/api/marketplace/admin/couriers/:provider', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const provider = safeStr(req.params.provider, 64).toLowerCase();
    if (isBuiltinProvider(provider)) {
      res.status(400).json({ ok: false, error: 'Built-in couriers cannot be deleted; disable them instead.' });
      return;
    }
    const cfgFile = loadCouriersConfig();
    if (!cfgFile.customCouriers[provider]) {
      res.status(404).json({ ok: false, error: 'Custom courier partner not found.' });
      return;
    }
    const label = cfgFile.customCouriers[provider].label;
    delete cfgFile.customCouriers[provider];
    saveCouriersConfig(cfgFile);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'courier_custom_deleted',
        targetType: 'config',
        targetId: provider,
        details: `Removed custom courier partner "${label}" (${provider}).`,
      });
      deps.saveStore(store);
    });

    res.json({ ok: true, couriers: getCourierAdminSummaries() });
  });

  // Admin: update courier settings (enabled, environment, metadata, optional write-only encrypted server-side secrets)
  app.put('/api/marketplace/admin/couriers/:provider', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const provider = safeStr(req.params.provider, 64).toLowerCase();
    const cfgFile = loadCouriersConfig();
    const found = findCourierEntry(cfgFile, provider);
    if (!found) {
      res.status(404).json({ ok: false, error: 'Courier provider not found.' });
      return;
    }

    const body = (req.body || {}) as {
      enabled?: boolean;
      environment?: CourierEnvironment;
      label?: string;
      code?: string;
      logoUrl?: string;
      apiBaseUrl?: string;
      bookingPath?: string;
      trackingPath?: string;
      supportPhone?: string;
      supportUrl?: string;
      baseDeliveryFeeBdt?: number;
      codChargePercent?: number;
      remittanceCycleDays?: number;
      clearStoredCredentials?: boolean;
      credentials?: Partial<CourierCredentials>;
    };

    const entry = found.entry;
    if (typeof body.enabled === 'boolean') entry.enabled = body.enabled;
    if (body.environment === 'sandbox' || body.environment === 'production') {
      entry.environment = body.environment;
    }
    if (typeof body.logoUrl === 'string') entry.logoUrl = sanitizeLogoOrImage(body.logoUrl);
    if (typeof body.supportPhone === 'string') entry.supportPhone = safeStr(body.supportPhone, 24);
    if (typeof body.supportUrl === 'string') {
      entry.supportUrl = body.supportUrl.trim() ? sanitizeExternalCourierUrl(body.supportUrl, false) : '';
    }
    if (typeof body.baseDeliveryFeeBdt === 'number' && Number.isFinite(body.baseDeliveryFeeBdt)) {
      entry.baseDeliveryFeeBdt = Math.max(0, Math.round(body.baseDeliveryFeeBdt));
    }
    if (typeof body.codChargePercent === 'number' && Number.isFinite(body.codChargePercent)) {
      entry.codChargePercent = Math.max(0, Math.min(20, body.codChargePercent));
    }
    if (typeof body.remittanceCycleDays === 'number' && Number.isFinite(body.remittanceCycleDays)) {
      entry.remittanceCycleDays = Math.max(1, Math.min(60, Math.round(body.remittanceCycleDays)));
    }
    if (found.isCustom) {
      if (typeof body.label === 'string' && body.label.trim().length >= 2) {
        found.entry.label = safeStr(body.label, 80);
      }
      if (typeof body.code === 'string' && body.code.trim()) {
        found.entry.code = safeStr(body.code, 24).toUpperCase();
      }
      if (typeof body.apiBaseUrl === 'string') {
        const cleanBase = body.apiBaseUrl.trim() ? sanitizeExternalCourierUrl(body.apiBaseUrl, false) : '';
        if (body.apiBaseUrl.trim() && !cleanBase) {
          res.status(400).json({ ok: false, error: 'Invalid or internal API Base URL rejected.' });
          return;
        }
        found.entry.apiBaseUrl = cleanBase;
      }
      if (typeof body.bookingPath === 'string') found.entry.bookingPath = safeStr(body.bookingPath, 160);
      if (typeof body.trackingPath === 'string') found.entry.trackingPath = safeStr(body.trackingPath, 160);
    }

    if (body.clearStoredCredentials) {
      entry.encryptedCredentials = null;
    } else if (body.credentials && typeof body.credentials === 'object') {
      const existing = decryptCredentials(entry.encryptedCredentials);
      const merged: CourierCredentials = { ...existing };
      const allowedKeys: Array<keyof CourierCredentials> = [
        'pathaoClientId',
        'pathaoClientSecret',
        'pathaoUsername',
        'pathaoPassword',
        'pathaoApiKey',
        'pathaoWebhookSecret',
        'steadfastApiKey',
        'steadfastSecretKey',
        'steadfastWebhookSecret',
        'redxApiToken',
        'redxWebhookSecret',
        'ecourierApiKey',
        'ecourierApiSecret',
        'ecourierUserId',
        'ecourierWebhookSecret',
        'customApiKey',
        'customApiSecret',
        'customBearerToken',
        'customWebhookSecret',
      ];
      for (const k of allowedKeys) {
        const val = body.credentials[k];
        if (typeof val === 'string' && val.trim()) {
          merged[k] = val.trim().slice(0, 512);
        }
      }
      entry.encryptedCredentials = encryptCredentials(merged);
    }
    entry.updatedAtMs = Date.now();
    entry.updatedBy = auth.email || auth.uid;
    saveCouriersConfig(cfgFile);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'courier_config_updated',
        targetType: 'config',
        targetId: provider,
        details: `Updated ${found.label} (enabled=${entry.enabled}, env=${entry.environment}).`,
      });
      deps.saveStore(store);
    });

    res.json({ ok: true, couriers: getCourierAdminSummaries() });
  });

  // Admin: real live API connection test (never fakes success!)
  app.post('/api/marketplace/admin/couriers/:provider/test', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const provider = safeStr(req.params.provider, 64).toLowerCase();
    const cfgFile = loadCouriersConfig();
    if (!findCourierEntry(cfgFile, provider)) {
      res.status(404).json({ ok: false, error: 'Unsupported courier provider.' });
      return;
    }
    const result = await testCourierConnection(provider);
    res.json({
      ...result,
      couriers: getCourierAdminSummaries(),
    });
  });

  // Verified courier webhooks (Pathao, Steadfast, REDX, eCourier, or Custom)
  app.post('/api/marketplace/webhooks/:provider', async (req, res) => {
    const provider = safeStr(req.params.provider, 64).toLowerCase();
    const cfgFile = loadCouriersConfig();
    const found = findCourierEntry(cfgFile, provider);
    if (!found) {
      res.status(404).json({ ok: false, error: 'Unknown courier webhook provider.' });
      return;
    }

    const rawBody =
      typeof (req as any).rawBody === 'string' ? (req as any).rawBody : JSON.stringify(req.body || {});
    const verification = verifyCourierWebhookAuth(provider, req.headers, rawBody);
    if (!verification.ok) {
      res.status(verification.statusCode).json({
        ok: false,
        provider,
        error: verification.reason,
      });
      return;
    }

    const parsed = parseWebhookTrackingPayload(provider, req.body);
    found.entry.lastWebhookAtMs = Date.now();
    found.entry.webhookEventsCount += 1;
    saveCouriersConfig(cfgFile);

    if (!parsed.trackingNumber || !parsed.rawStatus) {
      res.status(400).json({
        ok: false,
        error: 'Webhook payload missing tracking number or status.',
      });
      return;
    }

    const mappedStatus = mapCourierStatusToOrderStatus(provider, parsed.rawStatus);
    let updatedGroupId: string | null = null;
    let duplicateIgnored = false;

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      for (const order of Object.values(store.orders)) {
        const grp = order.fulfillmentGroups.find(
          (g) =>
            g.trackingNumber &&
            g.trackingNumber.trim().toLowerCase() === parsed.trackingNumber.toLowerCase()
        );
        if (!grp) continue;

        if (parsed.agentName && !grp.assignedDeliveryPartnerName) {
          grp.assignedDeliveryPartnerName = parsed.agentName;
        }
        if (parsed.agentPhone && !grp.assignedDeliveryPartnerPhone) {
          grp.assignedDeliveryPartnerPhone = parsed.agentPhone;
        }

        const eventNote = `${found.label} webhook: ${parsed.rawStatus}`;
        const lastEv = grp.trackingEvents?.[grp.trackingEvents.length - 1];
        if (lastEv && lastEv.note === eventNote) {
          duplicateIgnored = true;
          updatedGroupId = grp.groupId;
          break;
        }

        if (mappedStatus) {
          deps.appendGroupLifecycleEvent(grp, {
            status: mappedStatus,
            note: eventNote,
            actorRole: 'system',
            actorUid: `webhook:${provider}`,
            locationName: parsed.locationName,
          });
          if (mappedStatus === 'failed_delivery' || mappedStatus === 'customer_unavailable') {
            const attempts = Array.isArray(grp.deliveryAttempts) ? [...grp.deliveryAttempts] : [];
            attempts.push({
              id: `att_${Date.now().toString(36)}`,
              attemptNumber: attempts.length + 1,
              reasonCategory: mappedStatus === 'customer_unavailable' ? 'customer_unavailable' : 'other',
              reasonLabel: parsed.rawStatus,
              notes: eventNote,
              agentName: grp.assignedDeliveryPartnerName || parsed.agentName,
              courierName: grp.courierName || found.label,
              statusAfterAttempt: mappedStatus,
              attemptedAtMs: Date.now(),
              recordedByUid: `webhook:${provider}`,
              recordedByRole: 'courier_webhook',
            });
            grp.deliveryAttempts = attempts;
            grp.deliveryAttemptCount = attempts.length;
          }
          updatedGroupId = grp.groupId;
          deps.pushAudit(store, {
            actorUid: `webhook:${provider}`,
            actorEmail: `${provider}@webhook.local`,
            actorRole: 'system',
            action: 'courier_webhook_synced',
            targetType: 'shipment',
            targetId: grp.groupId,
            details: `${found.label} updated tracking #${parsed.trackingNumber} -> ${mappedStatus}.`,
          });
          deps.saveStore(store);
          deps.safeNotify({
            targetUid: order.buyerUid,
            eventType: 'marketplace_tracking_update',
            title:
              mappedStatus === 'out_for_delivery'
                ? `Out for Delivery · ${order.orderId}`
                : mappedStatus === 'failed_delivery'
                  ? `Delivery Failed · ${order.orderId}`
                  : `Parcel Update · ${found.label}`,
            message:
              mappedStatus === 'out_for_delivery'
                ? 'Your NEXUS parcel is out for delivery! Your delivery agent may contact you shortly.'
                : `Tracking #${parsed.trackingNumber} status: ${parsed.rawStatus}.`,
            priority:
              mappedStatus === 'out_for_delivery' || mappedStatus === 'delivered' || mappedStatus === 'failed_delivery'
                ? 'high'
                : 'normal',
            dedupeKey: `mkt_wh_${provider}_${grp.groupId}_${parsed.rawStatus}`,
          });
        }
        break;
      }
    });

    res.json({
      ok: true,
      provider,
      verified: true,
      trackingNumber: parsed.trackingNumber,
      rawStatus: parsed.rawStatus,
      mappedOrderStatus: mappedStatus || null,
      updatedGroupId,
      duplicateIgnored,
    });
  });
}
