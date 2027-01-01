import { auth, isTransientAuthNetworkError, waitForAuthSettlement } from '../firebase';

const RUNTIME_API_BASE_STORAGE_KEY = 'cwf_api_base_url';
const REMOTE_DISCOVERED_API_BASE_KEY = 'cwf_remote_public_backend_url';
const DEFAULT_REQUEST_TIMEOUT_MS = 25_000;

export interface ApiFailureTelemetryEvent {
  url: string;
  status: number;
  message: string;
  code?: string;
}

export interface ApiErrorLogEntry {
  timestampMs: number;
  method: string;
  url: string;
  status: number;
  code: string;
  message: string;
}

export interface ApiHealthTelemetrySnapshot {
  lastSuccessMs: number | null;
  lastSuccessUrl: string;
  lastSuccessStatus: number | null;
  lastSuccessLatencyMs: number | null;
  errorLogs: ApiErrorLogEntry[];
}

const apiTelemetryState: ApiHealthTelemetrySnapshot = {
  lastSuccessMs: null,
  lastSuccessUrl: '',
  lastSuccessStatus: null,
  lastSuccessLatencyMs: null,
  errorLogs: [],
};

export function getApiHealthTelemetry(): ApiHealthTelemetrySnapshot {
  return {
    ...apiTelemetryState,
    errorLogs: [...apiTelemetryState.errorLogs],
  };
}

export function clearApiHealthTelemetry(): void {
  apiTelemetryState.errorLogs = [];
}

function recordApiSuccessTelemetry(url: string, status: number, latencyMs: number): void {
  apiTelemetryState.lastSuccessMs = Date.now();
  apiTelemetryState.lastSuccessUrl = url;
  apiTelemetryState.lastSuccessStatus = status;
  apiTelemetryState.lastSuccessLatencyMs = Math.max(0, Math.round(latencyMs));
}

function recordApiErrorTelemetry(ev: ApiFailureTelemetryEvent, method = 'GET'): void {
  apiTelemetryState.errorLogs = [
    {
      timestampMs: Date.now(),
      method: method.toUpperCase(),
      url: ev.url,
      status: ev.status,
      code: ev.code || `HTTP_${ev.status || 0}`,
      message: ev.message,
    },
    ...apiTelemetryState.errorLogs,
  ].slice(0, 25);
}

let apiClientErrorReporter: ((ev: ApiFailureTelemetryEvent) => void) | null = null;

export function setApiClientErrorReporter(
  reporter: ((ev: ApiFailureTelemetryEvent) => void) | null
): void {
  apiClientErrorReporter = reporter;
}

function notifyApiClientErrorReporter(ev: ApiFailureTelemetryEvent, method = 'GET'): void {
  if (
    !ev.url.includes('/api/telemetry/error') &&
    !ev.url.includes('/api/doctor/')
  ) {
    recordApiErrorTelemetry(ev, method);
  }
  if (!apiClientErrorReporter) return;
  if (
    ev.url.includes('/api/telemetry/error') ||
    ev.url.includes('/api/doctor/')
  ) {
    return;
  }
  try {
    apiClientErrorReporter(ev);
  } catch {
    // Ignore telemetry listener errors
  }
}

export class ApiClientError extends Error {
  status: number;
  isTimeout: boolean;
  isNetworkError: boolean;
  isHtmlFallback: boolean;
  isConfigMissing: boolean;

  constructor(
    message: string,
    opts?: {
      status?: number;
      isTimeout?: boolean;
      isNetworkError?: boolean;
      isHtmlFallback?: boolean;
      isConfigMissing?: boolean;
    }
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = opts?.status ?? 0;
    this.isTimeout = Boolean(opts?.isTimeout);
    this.isNetworkError = Boolean(opts?.isNetworkError);
    this.isHtmlFallback = Boolean(opts?.isHtmlFallback);
    this.isConfigMissing = Boolean(opts?.isConfigMissing);
  }
}

export function isPackagedAppOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const protocol = (window.location?.protocol || '').toLowerCase();
    const hostname = (window.location?.hostname || '').toLowerCase();
    if (
      protocol === 'capacitor:' ||
      protocol === 'ionic:' ||
      protocol === 'file:' ||
      protocol === 'app:'
    ) {
      return true;
    }
    if (hostname === 'appassets.androidplatform.net') {
      return true;
    }
    const win = window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
      cordova?: unknown;
      NexusNativeNearby?: unknown;
      NexusNativeApp?: { isNativeApk?: () => boolean };
    };
    const hasNativeShell = Boolean(
      win.Capacitor?.isNativePlatform?.() ||
        win.Capacitor ||
        win.cordova ||
        win.NexusNativeNearby ||
        win.NexusNativeApp?.isNativeApk?.()
    );
    if (hasNativeShell && (hostname === 'localhost' || hostname === '127.0.0.1' || !hostname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isPreviewAuthGatedUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    return /^ais-dev-/i.test(u.hostname);
  } catch {
    return false;
  }
}

function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}

export function normalizeConfiguredApiBaseUrl(
  raw: string | undefined | null,
  options?: { allowLoopback?: boolean }
): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }

  const proto = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  const allowLoopback = options?.allowLoopback ?? false;

  if (isLoopbackHostname(host)) {
    if (!allowLoopback) return '';
    if (proto !== 'http:' && proto !== 'https:') return '';
  } else if (host === '10.0.2.2') {
    if (!allowLoopback) return '';
    if (proto !== 'http:' && proto !== 'https:') return '';
  } else {
    if (proto !== 'https:') return '';
  }

  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath.toLowerCase() === '/api') {
    cleanPath = '';
  }
  return `${parsed.origin}${cleanPath}`;
}

export function getRuntimeApiBaseUrlOverride(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = localStorage.getItem(RUNTIME_API_BASE_STORAGE_KEY);
    return normalizeConfiguredApiBaseUrl(raw, {
      allowLoopback: !isPackagedAppOrigin(),
    });
  } catch {
    return '';
  }
}

export function setRuntimeApiBaseUrlOverride(rawUrl: string): string {
  if (typeof window === 'undefined') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    try {
      localStorage.removeItem(RUNTIME_API_BASE_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    return '';
  }
  if (isPreviewAuthGatedUrl(trimmed)) {
    throw new Error(
      'Protected preview URLs (ais-dev-*) require browser login cookies and cannot be used from an installed APK. Use your published Cloud Run / production HTTPS URL instead.'
    );
  }
  const normalized = normalizeConfiguredApiBaseUrl(trimmed, {
    allowLoopback: !isPackagedAppOrigin(),
  });
  if (!normalized) {
    throw new Error(
      'Enter a valid production HTTPS backend URL (for example: https://your-app.run.app).'
    );
  }
  try {
    localStorage.setItem(RUNTIME_API_BASE_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage error
  }
  return normalized;
}

export function getDiscoveredPublicBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = localStorage.getItem(REMOTE_DISCOVERED_API_BASE_KEY);
    if (!raw || isPreviewAuthGatedUrl(raw)) return '';
    return normalizeConfiguredApiBaseUrl(raw, { allowLoopback: false });
  } catch {
    return '';
  }
}

export function setDiscoveredPublicBackendUrl(rawUrl: string | undefined | null): string {
  if (typeof window === 'undefined') return '';
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (isPreviewAuthGatedUrl(trimmed)) return '';
  const normalized = normalizeConfiguredApiBaseUrl(trimmed, { allowLoopback: false });
  if (!normalized) return '';
  try {
    localStorage.setItem(REMOTE_DISCOVERED_API_BASE_KEY, normalized);
  } catch {
    // Ignore storage error
  }
  return normalized;
}

export function clearDiscoveredPublicBackendUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(REMOTE_DISCOVERED_API_BASE_KEY);
  } catch {
    // Ignore storage error
  }
}

export function resolveApiBaseUrl(): {
  baseUrl: string;
  source: 'runtime_override' | 'env_var' | 'remote_config' | 'same_origin' | 'unconfigured_apk';
} {
  const runtimeOverride = getRuntimeApiBaseUrlOverride();
  if (runtimeOverride) {
    return { baseUrl: runtimeOverride, source: 'runtime_override' };
  }

  const envRaw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;

  const packaged = isPackagedAppOrigin();
  const isBrowserLocalhost =
    typeof window !== 'undefined' &&
    !packaged &&
    isLoopbackHostname(window.location?.hostname || '');

  const normalizedEnv = normalizeConfiguredApiBaseUrl(envRaw, {
    allowLoopback: isBrowserLocalhost,
  });
  if (normalizedEnv) {
    const currentOrigin = typeof window !== 'undefined' ? window.location?.origin || '' : '';
    if (isPreviewAuthGatedUrl(normalizedEnv) && normalizedEnv !== currentOrigin) {
      console.warn(
        '[API Config] Ignoring preview-gated VITE_API_BASE_URL outside its preview origin:',
        normalizedEnv
      );
    } else {
      return { baseUrl: normalizedEnv, source: 'env_var' };
    }
  }

  const remoteDiscovered = getDiscoveredPublicBackendUrl();
  if (remoteDiscovered && packaged) {
    return { baseUrl: remoteDiscovered, source: 'remote_config' };
  }

  if (packaged) {
    return { baseUrl: '', source: 'unconfigured_apk' };
  }

  return { baseUrl: '', source: 'same_origin' };
}

export function resolveApiUrl(path: string): string {
  const trimmed = String(path || '').trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const { baseUrl } = resolveApiBaseUrl();
  return baseUrl ? `${baseUrl}${cleanPath}` : cleanPath;
}

export async function waitForSignedInUser(): Promise<NonNullable<typeof auth.currentUser>> {
  if (!auth.currentUser) {
    await waitForAuthSettlement(6000);
  }
  const user = auth.currentUser;
  if (!user) {
    throw new ApiClientError('Please sign in to continue.', { status: 401 });
  }
  return user;
}

export async function getFirebaseBearerToken(forceRefresh = false): Promise<string> {
  const user = await waitForSignedInUser();
  let token = '';
  try {
    token = await user.getIdToken(forceRefresh);
  } catch (err) {
    if (isTransientAuthNetworkError(err)) {
      throw new ApiClientError(
        'Network interruption while refreshing your session. Please check your connection and try again.',
        { isNetworkError: true }
      );
    }
    throw err;
  }
  if (!token) {
    throw new ApiClientError('Unable to verify your sign-in session. Please sign in again.', {
      status: 401,
    });
  }
  return token;
}

function linkAbortSignals(
  externalSignal?: AbortSignal,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer =
    timeoutMs > 0
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== null) window.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

export interface ApiFetchOptions extends RequestInit {
  withAuth?: boolean;
  bearerTokenProvider?: (forceRefresh?: boolean) => Promise<string | null>;
  json?: boolean;
  timeoutMs?: number;
  retryOnUnauthorized?: boolean;
  retryOnNetworkError?: boolean;
  silent?: boolean;
}

export async function apiFetch(path: string, options: ApiFetchOptions = {}): Promise<Response> {
  const {
    withAuth = false,
    bearerTokenProvider,
    json = true,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    retryOnUnauthorized = withAuth,
    retryOnNetworkError,
    silent = false,
    signal: externalSignal,
    headers: customHeaders,
    ...restInit
  } = options;

  const method = String(restInit.method || 'GET').toUpperCase();
  const shouldRetryNetwork =
    retryOnNetworkError ?? (method === 'GET' || method === 'HEAD');

  const resolved = resolveApiBaseUrl();
  if (resolved.source === 'unconfigured_apk' && !/^https?:\/\//i.test(path)) {
    throw new ApiClientError(
      'Backend API URL is not configured for this APK build. Set VITE_API_BASE_URL to your deployed HTTPS server or configure it in Admin → API Management.',
      { isConfigMissing: true }
    );
  }

  const targetUrl = resolveApiUrl(path);
  const baseHeaders: Record<string, string> = {};
  if (json && restInit.body !== undefined && restInit.body !== null) {
    baseHeaders['Content-Type'] = 'application/json';
  }
  if (customHeaders) {
    if (customHeaders instanceof Headers) {
      customHeaders.forEach((v, k) => {
        baseHeaders[k] = v;
      });
    } else if (Array.isArray(customHeaders)) {
      for (const [k, v] of customHeaders) {
        baseHeaders[k] = v;
      }
    } else {
      Object.assign(baseHeaders, customHeaders);
    }
  }

  const executeOnce = async (
    forceRefreshToken: boolean,
    allowNetworkRetry: boolean
  ): Promise<Response> => {
    const requestHeaders: Record<string, string> = {
      Accept: 'application/json',
      ...baseHeaders,
    };
    if (withAuth) {
      const customToken = bearerTokenProvider
        ? await bearerTokenProvider(forceRefreshToken).catch(() => null)
        : null;
      const token = customToken || (await getFirebaseBearerToken(forceRefreshToken));
      requestHeaders.Authorization = `Bearer ${token}`;
    }

    const linked = linkAbortSignals(externalSignal ?? undefined, timeoutMs);
    const reqStartMs = Date.now();
    try {
      const res = await fetch(targetUrl, {
        ...(method === 'GET' && !restInit.cache ? { cache: 'no-store' as RequestCache } : {}),
        ...restInit,
        headers: requestHeaders,
        signal: linked.signal,
      });
      const ctCheck = (res.headers.get('content-type') || '').toLowerCase();
      if (ctCheck.includes('text/html') && allowNetworkRetry && (res.status >= 500 || resolved.source === 'same_origin')) {
        linked.cleanup();
        await new Promise((resolve) => window.setTimeout(resolve, 900));
        if (!externalSignal?.aborted) {
          return executeOnce(forceRefreshToken, false);
        }
      }
      if (res.ok && !ctCheck.includes('text/html')) {
        recordApiSuccessTelemetry(targetUrl, res.status, Date.now() - reqStartMs);
      }
      return res;
    } catch (err) {
      if (externalSignal?.aborted) {
        throw err;
      }
      if (linked.didTimeout() || (err instanceof Error && err.name === 'AbortError')) {
        if (!silent) {
          console.error('[API Timeout]', { targetUrl, source: resolved.source, timeoutMs });
          notifyApiClientErrorReporter({
            url: targetUrl,
            status: 0,
            code: 'TIMEOUT',
            message: `API request timed out after ${timeoutMs}ms on ${targetUrl}`,
          }, method);
        } else {
          console.warn('[API Timeout]', { targetUrl, source: resolved.source, timeoutMs });
        }
        throw new ApiClientError(
          'Request timed out waiting for the AI server. Check your internet connection and tap Retry.',
          { isTimeout: true }
        );
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!silent) {
          console.error('[API Offline]', { targetUrl, source: resolved.source });
        } else {
          console.warn('[API Offline]', { targetUrl, source: resolved.source });
        }
        throw new ApiClientError(
          'You appear to be offline. Reconnect to mobile data or Wi-Fi and try again.',
          { isNetworkError: true }
        );
      }
      if (allowNetworkRetry) {
        linked.cleanup();
        await new Promise((resolve) => window.setTimeout(resolve, 800));
        if (externalSignal?.aborted) {
          throw err;
        }
        return executeOnce(forceRefreshToken, false);
      }
      if (!silent) {
        console.error('[API Network Error]', {
          targetUrl,
          source: resolved.source,
          error: err instanceof Error ? err.message : String(err),
        });
        notifyApiClientErrorReporter({
          url: targetUrl,
          status: 0,
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : 'Network failure reaching backend API',
        }, method);
      } else {
        console.warn('[API Background Poll Warning]', {
          targetUrl,
          source: resolved.source,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      throw new ApiClientError(
        'Cannot reach the backend AI server right now. Check your internet connection, Netlify deployment, or production API URL.',
        { isNetworkError: true }
      );
    } finally {
      linked.cleanup();
    }
  };

  let res = await executeOnce(false, shouldRetryNetwork);
  if (res.status === 401 && withAuth && retryOnUnauthorized && (auth.currentUser || bearerTokenProvider)) {
    try {
      res = await executeOnce(true, false);
    } catch {
      // Return or let second error propagate naturally
    }
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    if (
      resolved.source !== 'same_origin' &&
      !isPackagedAppOrigin() &&
      !/^https?:\/\//i.test(path)
    ) {
      const sameOriginPath = path.startsWith('/') ? path : `/${path}`;
      const linkedFallback = linkAbortSignals(externalSignal ?? undefined, timeoutMs);
      try {
        const fallbackHeaders: Record<string, string> = {
          Accept: 'application/json',
          ...baseHeaders,
        };
        if (withAuth) {
          const customToken = bearerTokenProvider
            ? await bearerTokenProvider(false).catch(() => null)
            : null;
          const token = customToken || (await getFirebaseBearerToken(false));
          fallbackHeaders.Authorization = `Bearer ${token}`;
        }
        const retryRes = await fetch(sameOriginPath, {
          cache: 'no-store',
          ...restInit,
          headers: fallbackHeaders,
          signal: linkedFallback.signal,
        });
        const retryCt = (retryRes.headers.get('content-type') || '').toLowerCase();
        if (!retryCt.includes('text/html')) {
          if (resolved.source === 'runtime_override') {
            try {
              localStorage.removeItem(RUNTIME_API_BASE_STORAGE_KEY);
            } catch {
              // Ignore storage errors
            }
          }
          if (retryRes.ok) {
            recordApiSuccessTelemetry(sameOriginPath, retryRes.status, 0);
          }
          return retryRes;
        }
      } catch {
        // Fall through to structured HTML error below
      } finally {
        linkedFallback.cleanup();
      }
    }

    const bodyPreview = await res.text().catch(() => '');
    const isAuthGate =
      bodyPreview.includes('__cookie_check') ||
      bodyPreview.includes('accounts.google.com') ||
      res.url.includes('__cookie_check');
    if (!silent) {
      console.warn('[API HTML Fallback]', {
        targetUrl,
        responseUrl: res.url,
        status: res.status,
        source: resolved.source,
        isAuthGate,
      });
      notifyApiClientErrorReporter({
        url: targetUrl,
        status: res.status || 502,
        code: isAuthGate ? 'HTML_AUTH_WALL' : 'HTML_FALLBACK',
        message: isAuthGate
          ? 'API returned preview authentication gate HTML instead of JSON.'
          : 'API returned HTML page instead of backend JSON.',
      }, method);
    }
    throw new ApiClientError(
      isAuthGate
        ? 'The API endpoint is behind a preview browser authentication wall. Deploy your server publicly (e.g. Netlify Functions) and set its HTTPS URL in VITE_API_BASE_URL or Admin → Platform Ops.'
        : 'Received an HTML page instead of a backend JSON response. Verify Netlify Functions (/api/*) are deployed or set your production HTTPS API URL in VITE_API_BASE_URL / Admin → Platform Ops.',
      {
        status: res.status || 502,
        isHtmlFallback: true,
      }
    );
  }

  return res;
}

function getHttpStatusHint(status: number): string {
  if (status === 401) return 'Session expired or unauthorized. Please sign in again.';
  if (status === 403) return 'Access denied by server or privacy restriction.';
  if (status === 404) return 'API endpoint not found (404). Verify Netlify Functions or backend URL.';
  if (status === 429) return 'AI rate limit reached. Please wait a moment and tap Retry.';
  if (status === 502) return 'Bad Gateway reaching upstream AI provider.';
  if (status === 503) return 'AI service temporarily unavailable or API key not configured on server.';
  return `Server returned HTTP ${status}.`;
}

export async function parseApiJson<T>(
  res: Response,
  fallbackError = 'API request failed.'
): Promise<T> {
  const rawText = await res.text().catch(() => '');
  let parsed: (T & { error?: unknown; message?: unknown; code?: unknown }) | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as T & { error?: unknown; message?: unknown; code?: unknown };
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const parsedErr =
      parsed && typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : parsed && typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : '';
    const plainTextSnippet =
      !parsedErr && rawText.trim() && !rawText.trim().startsWith('<')
        ? rawText.trim().slice(0, 220)
        : '';
    const finalMessage =
      parsedErr || plainTextSnippet || `${fallbackError} (${res.status}: ${getHttpStatusHint(res.status)})`;
    console.error('[API Error]', {
      url: res.url,
      status: res.status,
      code: parsed?.code,
      message: finalMessage,
    });
    if (res.status === 503 && parsed?.code === 'NEXUS_MAINTENANCE_ACTIVE' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus:quota-guard-recheck'));
    }
    if ((res.status >= 500 || res.status === 404) && parsed?.code !== 'NEXUS_MAINTENANCE_ACTIVE') {
      notifyApiClientErrorReporter({
        url: res.url,
        status: res.status,
        code: typeof parsed?.code === 'string' ? parsed.code : `HTTP_${res.status}`,
        message: finalMessage,
      });
    }
    throw new ApiClientError(finalMessage, { status: res.status });
  }

  if (!parsed) {
    console.error('[API Invalid JSON]', {
      url: res.url,
      status: res.status,
      preview: rawText.slice(0, 160),
    });
    throw new ApiClientError('Server returned an empty or invalid JSON response.', {
      status: res.status || 502,
    });
  }

  return parsed;
}
