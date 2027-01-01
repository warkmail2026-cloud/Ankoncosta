import { apiFetch, parseApiJson } from './apiClient';
import { SystemConfig, WelcomeNoticeConfig } from '../types';

export type AiAdminSettingId =
  | 'push_notifications'
  | 'subscription_billing'
  | 'harassment_ai'
  | 'ai_modules'
  | 'maintenance_mode'
  | 'registrations_auth'
  | 'core_tabs_features'
  | 'welcome_notice'
  | 'branding_audio';

export type AiAdminFieldType = 'boolean' | 'select' | 'text' | 'textarea' | 'number';

export interface AiAdminSettingFieldMeta {
  key: string;
  label: string;
  description?: string;
  type: AiAdminFieldType;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  sensitive?: boolean;
  unit?: string;
}

export interface AiAdminSettingCardMeta {
  id: AiAdminSettingId;
  title: string;
  category: string;
  storageSource:
    | 'server_notifications'
    | 'server_billing'
    | 'server_ai360'
    | 'firestore_system'
    | 'firestore_welcome';
  adminSectionId: string;
  summary: string;
  keywords: string[];
  sensitive: boolean;
  permissionHint:
    | 'canManageNotifications'
    | 'canManagePayments'
    | 'canManageSettings'
    | 'canManageFeatures';
  fields: AiAdminSettingFieldMeta[];
}

export interface AiAdminProposedChange {
  settingId: AiAdminSettingId;
  fieldKey: string;
  label: string;
  currentValue: unknown;
  proposedValue: unknown;
  requiresConfirmation: boolean;
}

export interface AiAdminMissingFeatureInfo {
  requestedName: string;
  explanation: string;
  missingComponents: string[];
  suggestedNextStep: string;
  previewMockTitle: string;
  previewMockDescription: string;
}

export interface AiAdminChatResponse {
  ok: true;
  reply: string;
  matchedSettingIds: AiAdminSettingId[];
  proposedChanges: AiAdminProposedChange[];
  missingFeature: AiAdminMissingFeatureInfo | null;
  openPreviewFor: AiAdminSettingId | null;
  diagnosticRequested: boolean;
  modelUsed: string;
  latencyMs: number;
  aiUnavailable?: boolean;
}

export interface AiAdminActivityEntry {
  id: string;
  timestampMs: number;
  actorUid: string;
  actorEmail: string;
  actorLevel: string;
  action: 'setting_updated' | 'diagnostic_run' | 'chat_query' | 'blocked_unauthorized';
  settingId?: string;
  summary: string;
  changes?: Array<{ key: string; before: unknown; after: unknown }>;
  status: 'ok' | 'warning' | 'blocked';
  firestoreSynced?: boolean;
  prevHash: string;
  entryHash: string;
}

export interface AiAdminDiagnosticItem {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'error';
  summary: string;
  detail: string;
  actionLabel?: string;
  consoleUrl?: string;
  requiredRole?: string;
}

export interface AiAdminDiagnosticsReport {
  ok: true;
  checkedAtMs: number;
  projectId: string;
  firestoreDatabaseId: string;
  overallStatus: 'ok' | 'warning' | 'error';
  items: AiAdminDiagnosticItem[];
}

export interface AiAdminCatalogResponse {
  ok: true;
  caller: {
    uid: string;
    email: string;
    level: string;
    permissions: Record<string, boolean>;
  };
  catalog: AiAdminSettingCardMeta[];
  serverValues: Record<AiAdminSettingId, Record<string, unknown>>;
}

export async function fetchAiAdminCatalog(): Promise<AiAdminCatalogResponse> {
  const res = await apiFetch('/api/admin/ai-control/catalog', {
    method: 'GET',
    withAuth: true,
    json: false,
    cache: 'no-store',
  });
  return parseApiJson<AiAdminCatalogResponse>(res, 'Unable to load NEXUS AI ADMIN catalog.');
}

export async function sendAiAdminChat(params: {
  message: string;
  clientSnapshot: Record<string, Record<string, unknown>>;
}): Promise<AiAdminChatResponse> {
  const res = await apiFetch('/api/admin/ai-control/chat', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
    timeoutMs: 30_000,
  });
  return parseApiJson<AiAdminChatResponse>(res, 'AI Admin request failed.');
}

export async function applyAiAdminServerSetting(params: {
  settingId: AiAdminSettingId;
  patch: Record<string, unknown>;
  confirmed: boolean;
}): Promise<{
  ok: true;
  settingId: AiAdminSettingId;
  firestoreSynced: boolean;
  warning?: string;
  serverValues: Record<AiAdminSettingId, Record<string, unknown>>;
  historyEntry: AiAdminActivityEntry;
}> {
  const res = await apiFetch('/api/admin/ai-control/apply', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  return parseApiJson(res, 'Failed to apply setting changes.');
}

export async function fetchAiAdminHistory(): Promise<{ ok: true; history: AiAdminActivityEntry[] }> {
  const res = await apiFetch('/api/admin/ai-control/history', {
    method: 'GET',
    withAuth: true,
    json: false,
    cache: 'no-store',
  });
  return parseApiJson(res, 'Unable to load AI Admin activity history.');
}

export async function logAiAdminClientChange(params: {
  settingId: AiAdminSettingId;
  summary: string;
  changes: Array<{ key: string; before: unknown; after: unknown }>;
}): Promise<void> {
  try {
    await apiFetch('/api/admin/ai-control/history', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify(params),
      silent: true,
    });
  } catch {
    // Non-fatal logging failure
  }
}

export async function fetchAiAdminDiagnostics(): Promise<AiAdminDiagnosticsReport> {
  const res = await apiFetch('/api/admin/ai-control/diagnostics', {
    method: 'GET',
    withAuth: true,
    json: false,
    cache: 'no-store',
    timeoutMs: 20_000,
  });
  return parseApiJson<AiAdminDiagnosticsReport>(res, 'Unable to run Firebase & production diagnostics.');
}

export interface AiSettingFinderInventoryItem {
  id: string;
  title: string;
  subtitle: string;
  categoryId: string;
  categoryTitle: string;
  targetSection: string;
  kind: 'panel' | 'option' | 'category';
  status: string;
}

export interface AiSettingFinderMainAppItem {
  id: string;
  title: string;
  description: string;
  category: string;
  categoryLabel: string;
  targetId: string;
  navTab?: string;
  pathLabel: string;
  keywords: string;
}

export interface AiSettingFinderMatch {
  id: string;
  surface: 'admin' | 'main_app';
  title: string;
  exactPath: string;
  categoryId: string;
  categoryTitle: string;
  targetSection: string;
  navTab?: string;
  status: string;
  whyItMatches: string;
  confidence: 'high' | 'medium';
}

export interface AiSettingFinderResponse {
  ok: true;
  reply: string;
  analysisSummary: string;
  matches: AiSettingFinderMatch[];
  followUpSuggestions: string[];
  modelUsed: string;
  latencyMs: number;
}

export async function askAdminAiSettingFinder(params: {
  query: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  adminInventory: AiSettingFinderInventoryItem[];
  mainAppSettings: AiSettingFinderMainAppItem[];
}): Promise<AiSettingFinderResponse> {
  const res = await apiFetch('/api/admin/ai-control/find-setting', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
    timeoutMs: 30_000,
  });
  return parseApiJson<AiSettingFinderResponse>(res, 'AI Setting Finder failed to analyze your app.');
}

export function buildClientSettingsSnapshot(
  systemConfig: SystemConfig,
  welcomeNotice: WelcomeNoticeConfig
): Record<AiAdminSettingId, Record<string, unknown>> {
  return {
    push_notifications: {},
    subscription_billing: {},
    harassment_ai: {},
    ai_modules: {},
    maintenance_mode: {
      maintenanceMode: Boolean(systemConfig.maintenanceMode),
      maintenanceTitle: systemConfig.maintenanceTitle || '',
      maintenanceMessage: systemConfig.maintenanceMessage || '',
      maintenanceWindow: systemConfig.maintenanceWindow || '',
    },
    registrations_auth: {
      allowNewRegistrations: Boolean(systemConfig.allowNewRegistrations),
      requireEmailVerification: Boolean(systemConfig.requireEmailVerification),
      adminSessionTimeoutMin: Number(systemConfig.adminSessionTimeoutMin ?? 60),
      passwordMinLength: Number(systemConfig.passwordMinLength ?? 8),
    },
    core_tabs_features: {
      enableDiscoverTab: systemConfig.enableDiscoverTab !== false,
      enableTikTokTab: Boolean(systemConfig.enableTikTokTab),
      enableCommunitiesTab: Boolean(systemConfig.enableCommunitiesTab),
      maxUploadSizeMb: Number(systemConfig.maxUploadSizeMb ?? 25),
      messageRetentionDays: Number(systemConfig.messageRetentionDays ?? 0),
    },
    welcome_notice: {
      enabled: Boolean(welcomeNotice.enabled),
      title: welcomeNotice.title || '',
      message: welcomeNotice.message || '',
      badgeText: welcomeNotice.badgeText || '',
      ctaLabel: welcomeNotice.ctaLabel || 'Got it',
      theme: welcomeNotice.theme || 'emerald',
      animationStyle: welcomeNotice.animationStyle || 'spring',
      showFrequency: welcomeNotice.showFrequency || 'once_per_version',
    },
    branding_audio: {
      appName: systemConfig.appName || 'NEXUS CHAT PRO',
      emailSenderName: systemConfig.emailSenderName || 'NEXUS CHAT PRO',
      welcomeVoiceEnabled: Boolean(systemConfig.welcomeVoiceEnabled),
      welcomeVoiceText: systemConfig.welcomeVoiceText || '',
      bgMusicAutoPlay: Boolean(systemConfig.bgMusicAutoPlay),
    },
  };
}
