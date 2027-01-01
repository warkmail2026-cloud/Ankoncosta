import { apiFetch, parseApiJson } from './apiClient';
import {
  AdminAiDashboardResponse,
  AiConnectionStatus,
  AiProviderType,
  PublicAiSupportStatus,
} from '../types';

export const GEMINI_MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'Nexus AI 3.5 Lite (Recommended · Fastest)' },
  { id: 'gemini-3.1-flash-lite', label: 'Nexus AI 3.1 Lite' },
  { id: 'gemini-3.5-flash', label: 'Nexus AI 3.5 Fast' },
  { id: 'gemini-3.7-flash', label: 'Nexus AI 3.7 Fast (Balanced)' },
  { id: 'gemini-3.8-flash', label: 'Nexus AI 3.8 Fast (Fallback)' },
  { id: 'gemini-3.6-flash', label: 'Nexus AI 3.6 Fast' },
  { id: 'gemini-4-hydrogen', label: 'Nexus AI 4 Hydrogen' },
  { id: 'gemini-4-neon', label: 'Nexus AI 4 Neon' },
  { id: 'gemini-4-carbon', label: 'Nexus AI 4 Carbon (Deep Reasoning)' },
  { id: 'gemini-4-argon', label: 'Nexus AI 4 Argon (Compact)' },
] as const;

export const OPENAI_MODEL_OPTIONS = [
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  { id: 'gpt-4o', label: 'GPT-4o' },
  { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
  { id: 'gpt-4.1', label: 'GPT-4.1' },
  { id: 'o3-mini', label: 'o3-mini' },
] as const;

export const COMPATIBLE_PROVIDER_PRESETS = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
  },
  {
    id: 'custom',
    name: 'Custom Compatible HTTPS Endpoint',
    baseUrl: '',
    defaultModel: '',
  },
] as const;

export async function fetchAdminAiDashboard(): Promise<AdminAiDashboardResponse> {
  const res = await apiFetch('/api/admin/ai/configs', {
    method: 'GET',
    withAuth: true,
    json: false,
    cache: 'no-store',
  });
  return parseApiJson<AdminAiDashboardResponse>(res, 'Unable to load AI configurations.');
}

export interface UpsertAiConfigPayload {
  label: string;
  provider: AiProviderType;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  useServerEnvKey?: boolean;
  enabled?: boolean;
  activateImmediately?: boolean;
  setAsFallback?: boolean;
  isFallback?: boolean;
}

export async function createAdminAiConfig(
  payload: UpsertAiConfigPayload
): Promise<AdminAiDashboardResponse & { createdId?: string }> {
  const res = await apiFetch('/api/admin/ai/configs', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  return parseApiJson<AdminAiDashboardResponse & { createdId?: string }>(
    res,
    'Unable to create AI configuration.'
  );
}

export async function updateAdminAiConfig(
  id: string,
  payload: Partial<UpsertAiConfigPayload>
): Promise<AdminAiDashboardResponse> {
  const res = await apiFetch(`/api/admin/ai/configs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  return parseApiJson<AdminAiDashboardResponse>(res, 'Unable to update AI configuration.');
}

export async function deleteAdminAiConfig(id: string): Promise<AdminAiDashboardResponse> {
  const res = await apiFetch(`/api/admin/ai/configs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    withAuth: true,
    json: false,
  });
  return parseApiJson<AdminAiDashboardResponse>(res, 'Unable to delete AI configuration.');
}

export async function activateAdminAiConfig(id: string): Promise<AdminAiDashboardResponse> {
  const res = await apiFetch(`/api/admin/ai/configs/${encodeURIComponent(id)}/activate`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({}),
  });
  return parseApiJson<AdminAiDashboardResponse>(res, 'Unable to activate AI configuration.');
}

const PUBLIC_STATUS_STORAGE_KEY = 'cwf_ai_public_status_v1';
let publicStatusCache: { value: PublicAiSupportStatus; expiresAtMs: number } | null = null;
const PUBLIC_STATUS_CACHE_TTL_MS = 45_000;

export function getCachedPublicAiSupportStatus(): PublicAiSupportStatus | null {
  const now = Date.now();
  if (publicStatusCache && now < publicStatusCache.expiresAtMs) {
    return publicStatusCache.value;
  }
  try {
    const raw = sessionStorage.getItem(PUBLIC_STATUS_STORAGE_KEY);
    if (!raw) return publicStatusCache?.value || null;
    const parsed = JSON.parse(raw) as { value?: PublicAiSupportStatus; expiresAtMs?: number };
    if (parsed?.value && typeof parsed.expiresAtMs === 'number') {
      publicStatusCache = { value: parsed.value, expiresAtMs: parsed.expiresAtMs };
      return parsed.value;
    }
  } catch {
    // Ignore storage access errors
  }
  return publicStatusCache?.value || null;
}

export function invalidatePublicAiStatusCache(): void {
  publicStatusCache = null;
  try {
    sessionStorage.removeItem(PUBLIC_STATUS_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function updateAdminAiSettings(payload: {
  aiSupportEnabled?: boolean;
  autoFallbackEnabled?: boolean;
  fallbackConfigId?: string;
  defaultGeminiModel?: string;
}): Promise<AdminAiDashboardResponse> {
  const res = await apiFetch('/api/admin/ai/settings', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  invalidatePublicAiStatusCache();
  return parseApiJson<AdminAiDashboardResponse>(res, 'Unable to update AI settings.');
}

export interface AiConnectionTestResponse extends Partial<AdminAiDashboardResponse> {
  ok: boolean;
  status: AiConnectionStatus;
  provider?: AiProviderType;
  model?: string;
  latencyMs?: number;
  message?: string;
  error?: string;
}

export async function testAdminAiConnection(payload: {
  configId?: string;
  provider?: AiProviderType;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  useServerEnvKey?: boolean;
}): Promise<AiConnectionTestResponse> {
  const res = await apiFetch('/api/admin/ai/test', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 30_000,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as AiConnectionTestResponse;
  invalidatePublicAiStatusCache();
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: data.status || (res.ok ? 'connected' : 'error'),
    error: !res.ok ? data.error || `Connection test failed (${res.status}).` : undefined,
  };
}

export async function fetchPublicAiSupportStatus(forceRefresh = false): Promise<PublicAiSupportStatus> {
  const now = Date.now();
  if (!forceRefresh) {
    const hit = getCachedPublicAiSupportStatus();
    if (hit && publicStatusCache && now < publicStatusCache.expiresAtMs) {
      return hit;
    }
  }
  const res = await apiFetch('/api/ai/status', {
    method: 'GET',
    withAuth: true,
    json: false,
    cache: 'no-store',
    timeoutMs: 12_000,
    silent: true,
  });
  const parsed = await parseApiJson<PublicAiSupportStatus>(res, 'Unable to check AI status.');
  const entry = { value: parsed, expiresAtMs: Date.now() + PUBLIC_STATUS_CACHE_TTL_MS };
  publicStatusCache = entry;
  try {
    sessionStorage.setItem(PUBLIC_STATUS_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage restrictions
  }
  return parsed;
}
