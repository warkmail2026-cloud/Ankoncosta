import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  isServerlessRuntime,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin } from './serverBilling.ts';
import { dispatchAiFriendPushToUser } from './serverPush.ts';
import {
  type AiFriendshipActivityState,
  type AiFriendshipAdminConfig,
  type AiFriendshipAggregateMetrics,
  type AiFriendshipDiagnosticEntry,
  type AiFriendshipTemplate,
  type AiFriendshipUserSettings,
  type AiMessageStyle,
  type AiMoodProfileRecord,
  type AiMoodState,
  DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG,
  DEFAULT_AI_FRIENDSHIP_METRICS,
  DEFAULT_AI_FRIENDSHIP_TEMPLATES,
  DEFAULT_AI_FRIENDSHIP_USER_SETTINGS,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const STORE_FILE = getServerDataFilePath('.ai-friendship-store.json', __dirname);

const DAY_MS = 24 * 60 * 60 * 1000;
const MOOD_TTL_MS = 7 * DAY_MS;

const VALID_MOODS = new Set<AiMoodState>([
  'Happy',
  'Sad',
  'Lonely',
  'Stressed',
  'Excited',
  'Normal',
  'Unknown',
]);

const VALID_STYLES = new Set<AiMessageStyle>([
  'sad',
  'happy',
  'lonely',
  'funny',
  'friendly',
  'unknown',
]);

const MANIPULATIVE_OR_CLINICAL_PATTERNS = [
  /why are you ignoring/i,
  /you forgot me/i,
  /you don't care/i,
  /clinically depressed/i,
  /depression diagnosis/i,
  /anxiety disorder/i,
  /mental illness/i,
  /psychiatric/i,
  /suicid/i,
  /self[- ]?harm/i,
];

interface AiFriendshipStoreState {
  adminConfig: AiFriendshipAdminConfig;
  metrics: AiFriendshipAggregateMetrics;
  diagnostics: AiFriendshipDiagnosticEntry[];
  userSettings: Record<string, AiFriendshipUserSettings>;
  moodProfiles: Record<string, AiMoodProfileRecord>;
  activities: Record<string, AiFriendshipActivityState>;
}

let storeLoaded = false;
const storeState: AiFriendshipStoreState = {
  adminConfig: { ...DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG },
  metrics: { ...DEFAULT_AI_FRIENDSHIP_METRICS },
  diagnostics: [],
  userSettings: {},
  moodProfiles: {},
  activities: {},
};

let schedulerTimer: NodeJS.Timeout | null = null;
let schedulerRunning = false;

function loadStoreFromDisk(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (!fs.existsSync(STORE_FILE)) return;
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AiFriendshipStoreState>;
    if (parsed.adminConfig) {
      storeState.adminConfig = normalizeAdminConfig(parsed.adminConfig);
    }
    if (parsed.metrics) {
      storeState.metrics = { ...DEFAULT_AI_FRIENDSHIP_METRICS, ...parsed.metrics };
    }
    if (Array.isArray(parsed.diagnostics)) {
      storeState.diagnostics = parsed.diagnostics.slice(-80);
    }
    if (parsed.userSettings && typeof parsed.userSettings === 'object') {
      for (const [uid, cfg] of Object.entries(parsed.userSettings)) {
        if (uid && cfg) storeState.userSettings[uid] = normalizeUserSettings(uid, cfg);
      }
    }
    if (parsed.moodProfiles && typeof parsed.moodProfiles === 'object') {
      for (const [uid, prof] of Object.entries(parsed.moodProfiles)) {
        if (uid && prof) storeState.moodProfiles[uid] = prof;
      }
    }
    if (parsed.activities && typeof parsed.activities === 'object') {
      for (const [uid, act] of Object.entries(parsed.activities)) {
        if (uid && act) storeState.activities[uid] = normalizeActivityState(uid, act);
      }
    }
  } catch {
    // Keep defaults if disk store is unreadable
  }
}

function saveStoreToDisk(): void {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(storeState, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal in read-only environments
  }
}

function appendDiagnostic(
  level: 'info' | 'warn' | 'error',
  code: string,
  message: string
): void {
  loadStoreFromDisk();
  // Strictly strip anything resembling private chat quotes or long user strings
  const sanitized = String(message || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
  const entry: AiFriendshipDiagnosticEntry = {
    id: `diag_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    level,
    code: String(code || 'SYSTEM').slice(0, 48),
    message: sanitized,
    createdAtMs: Date.now(),
  };
  storeState.diagnostics.unshift(entry);
  if (storeState.diagnostics.length > 80) {
    storeState.diagnostics.length = 80;
  }
  saveStoreToDisk();
}

// ============================================================
// PURE DOMAIN HELPERS (EXPORTED FOR DETERMINISTIC TESTING)
// ============================================================

export function utcDateKey(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isHourInQuietWindow(hour: number, startHour: number, endHour: number): boolean {
  if (Number.isNaN(startHour) || Number.isNaN(endHour) || startHour === endHour) return false;
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const s = ((Math.floor(startHour) % 24) + 24) % 24;
  const e = ((Math.floor(endHour) % 24) + 24) % 24;
  if (s < e) return h >= s && h < e;
  return h >= s || h < e;
}

export function computeMessageHash(title: string, body: string): string {
  return crypto
    .createHash('sha256')
    .update(`${title.trim().toLowerCase()}::${body.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export function containsManipulativeOrClinicalTone(text: string): boolean {
  return MANIPULATIVE_OR_CLINICAL_PATTERNS.some((rx) => rx.test(text));
}

export function normalizeUserSettings(
  uid: string,
  raw?: Partial<AiFriendshipUserSettings> | null
): AiFriendshipUserSettings {
  const base = { ...DEFAULT_AI_FRIENDSHIP_USER_SETTINGS, uid };
  if (!raw) return base;
  const cleanDays = Math.max(1, Math.min(60, Math.floor(Number(raw.inactivityDays ?? base.inactivityDays) || 2)));
  const cleanFreq =
    raw.frequency === 'daily_if_inactive' ||
    raw.frequency === 'every_2_days' ||
    raw.frequency === 'every_3_days' ||
    raw.frequency === 'once_per_inactivity'
      ? raw.frequency
      : base.frequency;
  const cleanLang =
    raw.preferredLanguage === 'bn' || raw.preferredLanguage === 'en' || raw.preferredLanguage === 'auto'
      ? raw.preferredLanguage
      : 'auto';

  const moodPersonalizationEnabled = Boolean(raw.moodPersonalizationEnabled === true);
  const chatContextConsent = Boolean(moodPersonalizationEnabled && raw.chatContextConsent === true);
  const authorizedChatIds = chatContextConsent && Array.isArray(raw.authorizedChatIds)
    ? Array.from(new Set(raw.authorizedChatIds.map((c) => String(c || '').trim()).filter((c) => /^[a-zA-Z0-9_\-]+$/.test(c)))).slice(0, 25)
    : [];

  return {
    uid,
    aiFriendshipEnabled: raw.aiFriendshipEnabled !== false,
    moodPersonalizationEnabled,
    chatContextConsent,
    authorizedChatIds,
    allowSadMessages: raw.allowSadMessages !== false,
    allowFunnyMessages: raw.allowFunnyMessages !== false,
    allowFriendlyMessages: raw.allowFriendlyMessages !== false,
    allowRandomAiMessages: raw.allowRandomAiMessages !== false,
    inactivityDays: cleanDays,
    frequency: cleanFreq,
    preferredLanguage: cleanLang,
    quietHoursEnabled: raw.quietHoursEnabled !== false,
    quietStartHour: Math.max(0, Math.min(23, Math.floor(Number(raw.quietStartHour ?? 22)))),
    quietEndHour: Math.max(0, Math.min(23, Math.floor(Number(raw.quietEndHour ?? 8)))),
    paused: Boolean(raw.paused),
    pausedUntilMs: Math.max(0, Number(raw.pausedUntilMs) || 0),
    stoppedAllPersonalized: Boolean(raw.stoppedAllPersonalized),
    consentUpdatedAtMs: Math.max(0, Number(raw.consentUpdatedAtMs) || 0),
    updatedAtMs: Math.max(0, Number(raw.updatedAtMs) || 0),
  };
}

export function normalizeActivityState(
  uid: string,
  raw?: Partial<AiFriendshipActivityState> | null
): AiFriendshipActivityState {
  const now = Date.now();
  return {
    uid,
    lastActiveAtMs: Math.max(0, Number(raw?.lastActiveAtMs) || now),
    lastOpenDateKey: String(raw?.lastOpenDateKey || utcDateKey(Number(raw?.lastActiveAtMs) || now)).slice(0, 16),
    pendingInactivityNotificationId: String(raw?.pendingInactivityNotificationId || '').slice(0, 128),
    pendingInactivitySentAtMs: Math.max(0, Number(raw?.pendingInactivitySentAtMs) || 0),
    lastNotificationSentAtMs: Math.max(0, Number(raw?.lastNotificationSentAtMs) || 0),
    notificationsSentToday: Math.max(0, Math.floor(Number(raw?.notificationsSentToday) || 0)),
    notificationsSentDateKey: String(raw?.notificationsSentDateKey || '').slice(0, 16),
    notificationsSentForCurrentAbsence: Math.max(0, Math.floor(Number(raw?.notificationsSentForCurrentAbsence) || 0)),
    recentMessageHashes: Array.isArray(raw?.recentMessageHashes)
      ? raw!.recentMessageHashes.map((h) => String(h).slice(0, 32)).filter(Boolean).slice(-30)
      : [],
    returnedAfterNotificationCount: Math.max(0, Math.floor(Number(raw?.returnedAfterNotificationCount) || 0)),
    updatedAtMs: Math.max(0, Number(raw?.updatedAtMs) || now),
  };
}

export function normalizeAdminConfig(raw?: Partial<AiFriendshipAdminConfig> | null): AiFriendshipAdminConfig {
  const base = { ...DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG };
  if (!raw) return base;
  const presets = Array.isArray(raw.inactivityPresetsDays)
    ? Array.from(
        new Set(
          raw.inactivityPresetsDays
            .map((d) => Math.floor(Number(d)))
            .filter((d) => d >= 1 && d <= 60)
        )
      ).sort((a, b) => a - b)
    : base.inactivityPresetsDays;
  const allowedStyles = Array.isArray(raw.allowedStyles)
    ? raw.allowedStyles.filter((s): s is AiMessageStyle => VALID_STYLES.has(s))
    : base.allowedStyles;
  const templates: AiFriendshipTemplate[] = Array.isArray(raw.approvedTemplates) && raw.approvedTemplates.length > 0
    ? raw.approvedTemplates
        .filter((t) => t && VALID_STYLES.has(t.style) && (t.language === 'bn' || t.language === 'en'))
        .map((t) => ({
          id: String(t.id || `tpl_${Date.now().toString(36)}`).slice(0, 64),
          style: t.style,
          language: t.language,
          title: String(t.title || 'NEXUS AI Friend').slice(0, 80),
          body: String(t.body || '').slice(0, 240),
          enabled: t.enabled !== false,
          approved: t.approved !== false,
          updatedAtMs: Number(t.updatedAtMs) || Date.now(),
        }))
        .slice(0, 60)
    : DEFAULT_AI_FRIENDSHIP_TEMPLATES;

  return {
    enabled: raw.enabled !== false,
    moodAnalysisAllowed: raw.moodAnalysisAllowed !== false,
    inactivityPresetsDays: presets.length > 0 ? presets : base.inactivityPresetsDays,
    defaultInactivityDays: Math.max(1, Math.min(60, Math.floor(Number(raw.defaultInactivityDays ?? base.defaultInactivityDays) || 2))),
    allowCustomInactivityDays: raw.allowCustomInactivityDays !== false,
    minCustomDays: Math.max(1, Math.min(30, Math.floor(Number(raw.minCustomDays ?? 1) || 1))),
    maxCustomDays: Math.max(1, Math.min(90, Math.floor(Number(raw.maxCustomDays ?? 30) || 30))),
    dailyNotificationLimitPerUser: Math.max(1, Math.min(5, Math.floor(Number(raw.dailyNotificationLimitPerUser ?? 1) || 1))),
    minHoursBetweenNotifications: Math.max(6, Math.min(168, Math.floor(Number(raw.minHoursBetweenNotifications ?? 24) || 24))),
    maxPerInactivityStreak: Math.max(1, Math.min(10, Math.floor(Number(raw.maxPerInactivityStreak ?? 2) || 2))),
    allowedStyles: allowedStyles.length > 0 ? allowedStyles : base.allowedStyles,
    defaultFrequency:
      raw.defaultFrequency === 'daily_if_inactive' ||
      raw.defaultFrequency === 'every_2_days' ||
      raw.defaultFrequency === 'every_3_days' ||
      raw.defaultFrequency === 'once_per_inactivity'
        ? raw.defaultFrequency
        : base.defaultFrequency,
    globalQuietHoursEnabled: raw.globalQuietHoursEnabled !== false,
    globalQuietStartHour: Math.max(0, Math.min(23, Math.floor(Number(raw.globalQuietStartHour ?? 22)))),
    globalQuietEndHour: Math.max(0, Math.min(23, Math.floor(Number(raw.globalQuietEndHour ?? 8)))),
    aiModelName: String(raw.aiModelName || 'gemini-helium').trim() || 'gemini-helium',
    approvedTemplates: templates,
    updatedAtMs: Math.max(0, Number(raw.updatedAtMs) || 0),
    updatedByUid: raw.updatedByUid ? String(raw.updatedByUid).slice(0, 128) : undefined,
  };
}

export function mapMoodToAllowedStyle(params: {
  moodProfile?: AiMoodProfileRecord | null;
  userSettings: AiFriendshipUserSettings;
  adminConfig: AiFriendshipAdminConfig;
  nowMs?: number;
}): { style: AiMessageStyle; usedMood: boolean } {
  const now = params.nowMs ?? Date.now();
  const { moodProfile, userSettings, adminConfig } = params;
  const adminAllowed = new Set(adminConfig.allowedStyles);

  const isStyleAllowed = (s: AiMessageStyle): boolean => {
    if (!adminAllowed.has(s)) return false;
    if (s === 'sad' && !userSettings.allowSadMessages) return false;
    if (s === 'funny' && !userSettings.allowFunnyMessages) return false;
    if (s === 'friendly' && !userSettings.allowFriendlyMessages) return false;
    if ((s === 'happy' || s === 'lonely' || s === 'unknown') && !userSettings.allowRandomAiMessages && !userSettings.allowFriendlyMessages) {
      return false;
    }
    return true;
  };

  // STRICT OPT-IN PRIVACY BARRIER:
  // If user OR admin has disabled mood personalization or chat context consent,
  // NEVER adapt based on mood—use strictly generic friendly/funny/unknown check-ins.
  const moodPermitted =
    adminConfig.moodAnalysisAllowed !== false &&
    userSettings.moodPersonalizationEnabled === true &&
    userSettings.chatContextConsent === true &&
    moodProfile &&
    moodProfile.expiresAtMs > now &&
    moodProfile.mood !== 'Unknown';

  if (moodPermitted && moodProfile) {
    let preferred: AiMessageStyle = 'friendly';
    switch (moodProfile.mood) {
      case 'Sad':
      case 'Stressed':
        preferred = 'sad';
        break;
      case 'Lonely':
        preferred = 'lonely';
        break;
      case 'Happy':
      case 'Excited':
        preferred = userSettings.allowFunnyMessages && isStyleAllowed('funny') ? 'happy' : 'friendly';
        break;
      case 'Normal':
      default:
        preferred = 'friendly';
        break;
    }
    if (isStyleAllowed(preferred)) {
      return { style: preferred, usedMood: true };
    }
    if (isStyleAllowed('friendly')) {
      return { style: 'friendly', usedMood: true };
    }
  }

  // Fallback / Mood Disabled generic non-personalized styles
  const fallbackPool: AiMessageStyle[] = ['friendly', 'funny', 'unknown'];
  const genericPool = fallbackPool.filter(isStyleAllowed);
  if (genericPool.length > 0) {
    const idx = Math.floor(now / DAY_MS) % genericPool.length;
    return { style: genericPool[idx], usedMood: false };
  }
  return { style: 'friendly', usedMood: false };
}

export function pickNonRepeatingTemplate(params: {
  style: AiMessageStyle;
  language: 'bn' | 'en';
  templates: AiFriendshipTemplate[];
  recentHashes: string[];
}): { title: string; body: string; hash: string; templateId: string } {
  const recentSet = new Set(params.recentHashes);
  const eligible = params.templates.filter((t) => t.enabled && t.approved && t.body.trim().length > 0);
  const orderedPools = [
    eligible.filter((t) => t.style === params.style && t.language === params.language),
    eligible.filter((t) => t.style === params.style),
    eligible.filter((t) => t.style === 'friendly' && t.language === params.language),
    eligible.filter((t) => t.language === params.language),
    eligible,
    DEFAULT_AI_FRIENDSHIP_TEMPLATES,
  ];

  for (const pool of orderedPools) {
    const unseen = pool.filter((t) => !recentSet.has(computeMessageHash(t.title, t.body)));
    if (unseen.length > 0) {
      const chosen = unseen[0];
      return {
        title: chosen.title,
        body: chosen.body,
        hash: computeMessageHash(chosen.title, chosen.body),
        templateId: chosen.id,
      };
    }
  }

  const fb = DEFAULT_AI_FRIENDSHIP_TEMPLATES[0];
  return {
    title: fb.title,
    body: fb.body,
    hash: computeMessageHash(fb.title, fb.body),
    templateId: fb.id,
  };
}

export interface InactivityEligibilityResult {
  eligible: boolean;
  reason:
    | 'disabled_admin'
    | 'disabled_user'
    | 'stopped_all'
    | 'paused'
    | 'blocked_or_suspended'
    | 'active_recently'
    | 'quiet_hours'
    | 'daily_cap'
    | 'streak_cap'
    | 'cooldown_active'
    | 'eligible';
  inactiveDaysElapsed: number;
}

export function evaluateInactivityEligibility(params: {
  adminConfig: AiFriendshipAdminConfig;
  userSettings: AiFriendshipUserSettings;
  activity: AiFriendshipActivityState;
  nowMs?: number;
  currentHour?: number;
  userBlockedOrSuspended?: boolean;
}): InactivityEligibilityResult {
  const nowMs = params.nowMs ?? Date.now();
  const hour = params.currentHour ?? new Date(nowMs).getHours();
  const { adminConfig, userSettings, activity } = params;

  const elapsedMs = Math.max(0, nowMs - activity.lastActiveAtMs);
  const inactiveDaysElapsed = Math.floor(elapsedMs / DAY_MS);

  if (!adminConfig.enabled) {
    return { eligible: false, reason: 'disabled_admin', inactiveDaysElapsed };
  }
  if (params.userBlockedOrSuspended) {
    return { eligible: false, reason: 'blocked_or_suspended', inactiveDaysElapsed };
  }
  if (userSettings.stoppedAllPersonalized) {
    return { eligible: false, reason: 'stopped_all', inactiveDaysElapsed };
  }
  if (!userSettings.aiFriendshipEnabled) {
    return { eligible: false, reason: 'disabled_user', inactiveDaysElapsed };
  }
  if (userSettings.paused && (userSettings.pausedUntilMs === 0 || nowMs < userSettings.pausedUntilMs)) {
    return { eligible: false, reason: 'paused', inactiveDaysElapsed };
  }

  const requiredDays = Math.max(
    1,
    Math.min(
      adminConfig.maxCustomDays,
      userSettings.inactivityDays || adminConfig.defaultInactivityDays
    )
  );
  if (elapsedMs < requiredDays * DAY_MS) {
    return { eligible: false, reason: 'active_recently', inactiveDaysElapsed };
  }

  // Quiet hours checks (both user and admin global quiet window)
  if (
    userSettings.quietHoursEnabled &&
    isHourInQuietWindow(hour, userSettings.quietStartHour, userSettings.quietEndHour)
  ) {
    return { eligible: false, reason: 'quiet_hours', inactiveDaysElapsed };
  }
  if (
    adminConfig.globalQuietHoursEnabled &&
    isHourInQuietWindow(hour, adminConfig.globalQuietStartHour, adminConfig.globalQuietEndHour)
  ) {
    return { eligible: false, reason: 'quiet_hours', inactiveDaysElapsed };
  }

  const todayKey = utcDateKey(nowMs);
  const sentToday = activity.notificationsSentDateKey === todayKey ? activity.notificationsSentToday : 0;
  if (sentToday >= adminConfig.dailyNotificationLimitPerUser) {
    return { eligible: false, reason: 'daily_cap', inactiveDaysElapsed };
  }

  // Streak & frequency anti-spam protection
  if (activity.notificationsSentForCurrentAbsence >= adminConfig.maxPerInactivityStreak) {
    return { eligible: false, reason: 'streak_cap', inactiveDaysElapsed };
  }
  if (userSettings.frequency === 'once_per_inactivity' && activity.notificationsSentForCurrentAbsence >= 1) {
    return { eligible: false, reason: 'streak_cap', inactiveDaysElapsed };
  }

  const freqMinHours =
    userSettings.frequency === 'every_3_days'
      ? 72
      : userSettings.frequency === 'every_2_days'
        ? 48
        : adminConfig.minHoursBetweenNotifications;
  const requiredCooldownHours = Math.max(adminConfig.minHoursBetweenNotifications, freqMinHours);
  if (
    activity.lastNotificationSentAtMs > 0 &&
    nowMs - activity.lastNotificationSentAtMs < requiredCooldownHours * 60 * 60 * 1000
  ) {
    return { eligible: false, reason: 'cooldown_active', inactiveDaysElapsed };
  }

  return { eligible: true, reason: 'eligible', inactiveDaysElapsed };
}

// ============================================================
// GEMINI INTERACTIONS API (SERVER-SIDE ONLY)
// ============================================================

let cachedGeminiClient: { key: string; client: GoogleGenAI } | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedGeminiClient || cachedGeminiClient.key !== apiKey) {
    cachedGeminiClient = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      }),
    };
  }
  return cachedGeminiClient.client;
}

export type GeminiInteractionInvoker = (params: {
  model: string;
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
}) => Promise<string>;

async function defaultGeminiInteractionInvoker(params: {
  model: string;
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
}): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: params.model || 'gemini-helium',
    system_instruction: params.systemInstruction,
    input: params.input,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: params.schema,
    },
  });
  return (interaction.output_text || '').trim();
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function analyzeAuthorizedMoodWithGemini(params: {
  authorizedMessages: Array<{ chatId: string; text: string; createdAtMs?: number }>;
  preferredLanguage?: 'auto' | 'bn' | 'en';
  invoker?: GeminiInteractionInvoker;
  retryDelayBaseMs?: number;
}): Promise<{
  mood: AiMoodState;
  confidence: 'low' | 'medium' | 'high';
  signalSummary: string;
  languageHint: 'bn' | 'en' | 'mixed';
}> {
  const snippets = params.authorizedMessages
    .map((m) => String(m.text || '').trim())
    .filter((t) => t.length >= 2)
    .slice(-15)
    .map((t) => t.slice(0, 260));

  if (snippets.length === 0) {
    return {
      mood: 'Unknown',
      confidence: 'low',
      signalSummary: 'Not enough authorized message context to infer a mood.',
      languageHint: params.preferredLanguage === 'bn' ? 'bn' : 'en',
    };
  }

  const invoker = params.invoker || defaultGeminiInteractionInvoker;
  const baseDelay = params.retryDelayBaseMs ?? 350;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const rawJson = await invoker({
        model: 'gemini-helium',
        systemInstruction: `You analyze ONLY explicitly authorized self-authored user chat snippets inside NEXUS CHAT PRO to understand gentle conversational mood.
Strict rules:
- Output ONLY one mood from: Happy, Sad, Lonely, Stressed, Excited, Normal, Unknown.
- If the context is brief, neutral, or ambiguous, return "Unknown" or "Normal".
- NEVER make medical, clinical, or psychological diagnoses.
- NEVER assume silence means sadness or loneliness.
- Keep signalSummary to 1 short non-clinical sentence (max 140 chars) without quoting private names or sensitive details.`,
        input: `Authorized recent user messages (${snippets.length} snippets):\n${snippets
          .map((s, idx) => `${idx + 1}. ${s}`)
          .join('\n')}`,
        schema: {
          type: 'object',
          properties: {
            mood: {
              type: 'string',
              enum: ['Happy', 'Sad', 'Lonely', 'Stressed', 'Excited', 'Normal', 'Unknown'],
            },
            confidence: {
              type: 'string',
              enum: ['low', 'medium', 'high'],
            },
            signalSummary: { type: 'string' },
            languageHint: {
              type: 'string',
              enum: ['bn', 'en', 'mixed'],
            },
          },
          required: ['mood', 'confidence', 'signalSummary', 'languageHint'],
        },
      });
      const parsed = JSON.parse(rawJson) as {
        mood?: AiMoodState;
        confidence?: 'low' | 'medium' | 'high';
        signalSummary?: string;
        languageHint?: 'bn' | 'en' | 'mixed';
      };
      const mood: AiMoodState = parsed.mood && VALID_MOODS.has(parsed.mood) ? parsed.mood : 'Unknown';
      const confidence =
        parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
          ? parsed.confidence
          : 'low';
      const languageHint =
        parsed.languageHint === 'bn' || parsed.languageHint === 'en' || parsed.languageHint === 'mixed'
          ? parsed.languageHint
          : 'en';
      const signalSummary = String(parsed.signalSummary || 'Recent conversational tone.')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);

      return { mood, confidence, signalSummary, languageHint };
    } catch (err) {
      lastError = err;
      if (attempt < 2) {
        await sleepMs(baseDelay * Math.pow(2, attempt));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('AI mood analysis temporarily unavailable.');
}

export async function generateReengagementMessageWithRetry(params: {
  style: AiMessageStyle;
  language: 'bn' | 'en';
  inactiveDaysElapsed: number;
  usedMood: boolean;
  moodSignalSummary?: string;
  recentHashes: string[];
  adminConfig: AiFriendshipAdminConfig;
  invoker?: GeminiInteractionInvoker;
  retryDelayBaseMs?: number;
}): Promise<{
  title: string;
  body: string;
  hash: string;
  source: 'gemini_ai' | 'admin_template_fallback';
  templateId?: string;
  attempts: number;
  hadTransientError: boolean;
}> {
  const invoker = params.invoker || defaultGeminiInteractionInvoker;
  const baseDelay = params.retryDelayBaseMs ?? 350;
  const recentSet = new Set(params.recentHashes);
  let attempts = 0;
  let hadTransientError = false;

  const canUseAi = Boolean(params.invoker || (process.env.GEMINI_API_KEY || '').trim());

  if (canUseAi) {
    for (let attempt = 0; attempt < 3; attempt++) {
      attempts += 1;
      try {
        const langLabel = params.language === 'bn' ? 'natural warm Bengali (বাংলা)' : 'natural warm English';
        const contextLine = params.usedMood && params.moodSignalSummary
          ? `Optional soft emotional cue (user explicitly opted in; never mention chat reading or diagnoses on lockscreen): ${params.moodSignalSummary}`
          : 'Do NOT assume any specific mood; send a warm friendly check-in.';

        const rawJson = await invoker({
          model: params.adminConfig.aiModelName || 'gemini-helium',
          systemInstruction: `You write a brief, caring mobile push notification as a warm AI friend inside NEXUS CHAT PRO.
Strict Safety & Quality Rules:
- Language: ${langLabel}.
- Desired vibe/style: ${params.style}.
- Title max 36 characters (e.g., "NEXUS AI Friend" or "তোমার AI বন্ধু").
- Body max 135 characters, natural, empathetic, non-intrusive, lockscreen-safe.
- NEVER guilt-trip, scold, or manipulate ("why are you ignoring me", "you forgot me").
- NEVER claim to have monitored private chats or mention clinical diagnoses.
- ${contextLine}`,
          input: `Generate a unique ${params.language.toUpperCase()} re-engagement message for a friend who hasn't opened the app for ${params.inactiveDaysElapsed} day(s). Variant seed: ${crypto.randomBytes(3).toString('hex')}.`,
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              body: { type: 'string' },
            },
            required: ['title', 'body'],
          },
        });

        const parsed = JSON.parse(rawJson) as { title?: string; body?: string };
        const title = String(parsed.title || (params.language === 'bn' ? 'NEXUS AI বন্ধু' : 'NEXUS AI Friend'))
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60);
        const body = String(parsed.body || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 200);

        if (!body || containsManipulativeOrClinicalTone(body)) {
          throw new Error('AI output violated tone safety guidelines.');
        }

        const hash = computeMessageHash(title, body);
        if (!recentSet.has(hash)) {
          return {
            title,
            body,
            hash,
            source: 'gemini_ai',
            attempts,
            hadTransientError,
          };
        }
        // Duplicate generated; retry once to vary output
        throw new Error('AI generated a recently sent message hash.');
      } catch {
        hadTransientError = true;
        if (attempt < 2) {
          await sleepMs(baseDelay * Math.pow(2, attempt));
        }
      }
    }
  }

  // Approved Admin template fallback after retries fail or key is absent
  const fallback = pickNonRepeatingTemplate({
    style: params.style,
    language: params.language,
    templates: params.adminConfig.approvedTemplates,
    recentHashes: params.recentHashes,
  });

  return {
    title: fallback.title,
    body: fallback.body,
    hash: fallback.hash,
    source: 'admin_template_fallback',
    templateId: fallback.templateId,
    attempts,
    hadTransientError,
  };
}

// ============================================================
// FIRESTORE REST SYNC HELPERS (RESPECTS RULES / SA CREDENTIALS)
// ============================================================

function getFirestoreDocsBaseUrl(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

function getFirestoreRootPath(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId || '(default)'}/documents`;
}

type FsVal =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { nullValue: null }
  | { arrayValue: { values?: FsVal[] } }
  | { mapValue: { fields?: Record<string, FsVal> } };

function toFsVal(val: unknown): FsVal {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) return { arrayValue: { values: val.map((x) => toFsVal(x)) } };
  if (typeof val === 'object') {
    const fields: Record<string, FsVal> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsVal(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFsVal(val: FsVal | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) return (val.arrayValue.values || []).map((v) => fromFsVal(v));
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) out[k] = fromFsVal(v);
    return out;
  }
  return undefined;
}

function docFieldsToObj(fields?: Record<string, FsVal>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) out[k] = fromFsVal(v);
  return out;
}

async function fsGetDoc(relPath: string, token: string): Promise<Record<string, unknown> | null> {
  const base = getFirestoreDocsBaseUrl();
  if (!base || !token) return null;
  const encoded = relPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  const res = await fetch(`${base}/${encoded}`, {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const json = (await res.json()) as { fields?: Record<string, FsVal> };
  return json.fields ? docFieldsToObj(json.fields) : null;
}

async function fsCommitSet(
  relPath: string,
  data: Record<string, unknown>,
  token: string,
  serverUpdatedAt = true
): Promise<boolean> {
  const base = getFirestoreDocsBaseUrl();
  const root = getFirestoreRootPath();
  if (!base || !root || !token) return false;
  const fields: Record<string, FsVal> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toFsVal(v);
  }
  const writeObj: Record<string, unknown> = {
    update: { name: `${root}/${relPath}`, fields },
  };
  if (serverUpdatedAt) {
    writeObj.updateTransforms = [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }];
  }
  const res = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes: [writeObj] }),
  }).catch(() => null);
  return Boolean(res && res.ok);
}

async function fsDeleteDoc(relPath: string, token: string): Promise<boolean> {
  const base = getFirestoreDocsBaseUrl();
  if (!base || !token) return false;
  const encoded = relPath.split('/').map((s) => encodeURIComponent(s)).join('/');
  const res = await fetch(`${base}/${encoded}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  return Boolean(res && (res.ok || res.status === 404));
}

async function pruneExpiredFcmTokensFromFirestore(
  uid: string,
  expiredTokens: string[],
  saToken: string
): Promise<number> {
  if (!expiredTokens.length || !saToken) return 0;
  const expiredSet = new Set(expiredTokens);
  const base = getFirestoreDocsBaseUrl();
  if (!base) return 0;
  let cleaned = 0;

  try {
    const rootDoc = await fsGetDoc(`user_push_tokens/${uid}`, saToken);
    if (rootDoc && typeof rootDoc.token === 'string' && expiredSet.has(rootDoc.token.trim())) {
      await fsCommitSet(`user_push_tokens/${uid}`, { ...rootDoc, token: '', updatedAtMs: Date.now() }, saToken);
      cleaned += 1;
    }

    const devRes = await fetch(
      `${base}/user_push_tokens/${encodeURIComponent(uid)}/devices?pageSize=25`,
      { headers: { Authorization: `Bearer ${saToken}` } }
    ).catch(() => null);
    if (devRes && devRes.ok) {
      const json = (await devRes.json()) as { documents?: Array<{ name?: string; fields?: Record<string, FsVal> }> };
      for (const docItem of json.documents || []) {
        const plain = docFieldsToObj(docItem.fields);
        const fcm = typeof plain.fcmToken === 'string' ? plain.fcmToken.trim() : '';
        if (fcm && expiredSet.has(fcm)) {
          const deviceId = String(plain.deviceId || docItem.name?.split('/').pop() || '');
          if (deviceId) {
            await fsCommitSet(
              `user_push_tokens/${uid}/devices/${deviceId}`,
              { ...plain, fcmToken: '', enabled: Boolean(plain.webPushEndpoint), updatedAtMs: Date.now() },
              saToken
            );
            cleaned += 1;
          }
        }
      }
    }
  } catch {
    // Non-fatal token cleanup
  }
  return cleaned;
}

// ============================================================
// CORE STATE OPERATIONS & SCHEDULER
// ============================================================

export function getOrCreateUserSettings(uid: string): AiFriendshipUserSettings {
  loadStoreFromDisk();
  if (!storeState.userSettings[uid]) {
    storeState.userSettings[uid] = normalizeUserSettings(uid, DEFAULT_AI_FRIENDSHIP_USER_SETTINGS);
  }
  return storeState.userSettings[uid];
}

export function getOrCreateActivityState(uid: string): AiFriendshipActivityState {
  loadStoreFromDisk();
  if (!storeState.activities[uid]) {
    storeState.activities[uid] = normalizeActivityState(uid);
  }
  return storeState.activities[uid];
}

export async function recordUserAppActivity(params: {
  uid: string;
  idToken?: string;
  preferredLanguage?: 'auto' | 'bn' | 'en';
  nowMs?: number;
}): Promise<{ activity: AiFriendshipActivityState; clearedPendingNotification: boolean }> {
  loadStoreFromDisk();
  const nowMs = params.nowMs ?? Date.now();
  const prev = getOrCreateActivityState(params.uid);
  const hadPending = Boolean(prev.pendingInactivityNotificationId);

  const next: AiFriendshipActivityState = {
    ...prev,
    lastActiveAtMs: nowMs,
    lastOpenDateKey: utcDateKey(nowMs),
    pendingInactivityNotificationId: '',
    pendingInactivitySentAtMs: 0,
    notificationsSentForCurrentAbsence: 0,
    returnedAfterNotificationCount: prev.returnedAfterNotificationCount + (hadPending ? 1 : 0),
    updatedAtMs: nowMs,
  };
  storeState.activities[params.uid] = next;

  const settings = getOrCreateUserSettings(params.uid);
  if (params.preferredLanguage && settings.preferredLanguage === 'auto') {
    storeState.userSettings[params.uid] = { ...settings, preferredLanguage: params.preferredLanguage };
  }

  if (hadPending) {
    storeState.metrics.returnedUsersTotal += 1;
    storeState.metrics.updatedAtMs = nowMs;
  }
  saveStoreToDisk();

  if (params.idToken) {
    const existing = storeState.userSettings[params.uid];
    await fsCommitSet(
      `user_ai_friendship/${params.uid}`,
      {
        ...existing,
        lastActiveAtMs: next.lastActiveAtMs,
        lastOpenDateKey: next.lastOpenDateKey,
        pendingInactivityNotificationId: '',
        notificationsSentForCurrentAbsence: 0,
      },
      params.idToken
    ).catch(() => {});
  }

  return { activity: next, clearedPendingNotification: hadPending };
}

export async function saveUserAiFriendshipSettings(params: {
  uid: string;
  patch: Partial<AiFriendshipUserSettings>;
  idToken?: string;
}): Promise<AiFriendshipUserSettings> {
  loadStoreFromDisk();
  const current = getOrCreateUserSettings(params.uid);
  const now = Date.now();
  const merged = normalizeUserSettings(params.uid, {
    ...current,
    ...params.patch,
    uid: params.uid,
    consentUpdatedAtMs:
      params.patch.moodPersonalizationEnabled !== undefined ||
      params.patch.chatContextConsent !== undefined ||
      params.patch.authorizedChatIds !== undefined
        ? now
        : current.consentUpdatedAtMs,
    updatedAtMs: now,
  });

  // Safety: if stoppedAllPersonalized is toggled on, turn off AI friendship notifications & pause immediately
  if (params.patch.stoppedAllPersonalized === true) {
    merged.aiFriendshipEnabled = false;
    merged.moodPersonalizationEnabled = false;
    merged.chatContextConsent = false;
    merged.authorizedChatIds = [];
    merged.paused = true;
  } else if (params.patch.aiFriendshipEnabled === true && params.patch.stoppedAllPersonalized === false) {
    merged.paused = false;
  }

  storeState.userSettings[params.uid] = merged;
  saveStoreToDisk();

  if (params.idToken) {
    const act = getOrCreateActivityState(params.uid);
    await fsCommitSet(
      `user_ai_friendship/${params.uid}`,
      {
        ...merged,
        lastActiveAtMs: act.lastActiveAtMs,
        lastOpenDateKey: act.lastOpenDateKey,
      },
      params.idToken
    ).catch(() => {});
  }

  return merged;
}

export async function deleteUserMoodProfile(params: {
  uid: string;
  idToken?: string;
}): Promise<void> {
  loadStoreFromDisk();
  delete storeState.moodProfiles[params.uid];
  const current = getOrCreateUserSettings(params.uid);
  storeState.userSettings[params.uid] = {
    ...current,
    moodPersonalizationEnabled: false,
    chatContextConsent: false,
    authorizedChatIds: [],
    consentUpdatedAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
  saveStoreToDisk();

  if (params.idToken) {
    await Promise.allSettled([
      fsDeleteDoc(`user_ai_mood_profiles/${params.uid}`, params.idToken),
      fsCommitSet(
        `user_ai_friendship/${params.uid}`,
        {
          ...storeState.userSettings[params.uid],
        },
        params.idToken
      ),
    ]);
  }
}

export interface SchedulerSweepResult {
  ok: boolean;
  dryRun: boolean;
  processedUsers: number;
  sentCount: number;
  deliveredCount: number;
  skippedCount: number;
  expiredTokensCleaned: number;
  fallbackCount: number;
  decisions: Array<{
    uid: string;
    action: string;
    style?: string;
    source?: string;
  }>;
}

export type PushDispatcherFn = typeof dispatchAiFriendPushToUser;

export async function runAiFriendshipSchedulerSweep(options?: {
  nowMs?: number;
  currentHour?: number;
  dryRun?: boolean;
  targetUids?: string[];
  invoker?: GeminiInteractionInvoker;
  pushDispatcher?: PushDispatcherFn;
  blockedUserChecker?: (uid: string) => Promise<boolean>;
}): Promise<SchedulerSweepResult> {
  loadStoreFromDisk();
  const nowMs = options?.nowMs ?? Date.now();
  const currentHour = options?.currentHour ?? new Date(nowMs).getHours();
  const dryRun = Boolean(options?.dryRun);
  const adminConfig = storeState.adminConfig;
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const pushDispatcher = options?.pushDispatcher || dispatchAiFriendPushToUser;

  // Hydrate admin config from Firestore if SA token is configured
  if (saToken) {
    const remoteAdmin = await fsGetDoc('app_config/ai_friendship_config', saToken).catch(() => null);
    if (remoteAdmin) {
      storeState.adminConfig = normalizeAdminConfig(remoteAdmin as Partial<AiFriendshipAdminConfig>);
    }
  }

  const candidateUids = options?.targetUids && options.targetUids.length > 0
    ? options.targetUids
    : Array.from(
        new Set([...Object.keys(storeState.activities), ...Object.keys(storeState.userSettings)])
      );

  let sentCount = 0;
  let deliveredCount = 0;
  let skippedCount = 0;
  let expiredTokensCleaned = 0;
  let fallbackCount = 0;
  const decisions: SchedulerSweepResult['decisions'] = [];

  for (const uid of candidateUids) {
    const userSettings = getOrCreateUserSettings(uid);
    const activity = getOrCreateActivityState(uid);
    const moodProfile = storeState.moodProfiles[uid] || null;

    let userBlockedOrSuspended = false;
    if (options?.blockedUserChecker) {
      userBlockedOrSuspended = await options.blockedUserChecker(uid).catch(() => false);
    } else if (saToken) {
      const userDoc = await fsGetDoc(`users/${uid}`, saToken).catch(() => null);
      if (userDoc && (userDoc.status === 'suspended' || userDoc.status === 'blocked' || userDoc.banned === true)) {
        userBlockedOrSuspended = true;
      }
    }

    const evalRes = evaluateInactivityEligibility({
      adminConfig,
      userSettings,
      activity,
      nowMs,
      currentHour,
      userBlockedOrSuspended,
    });

    if (!evalRes.eligible) {
      skippedCount += 1;
      if (evalRes.reason === 'active_recently') storeState.metrics.skippedActiveTotal += 1;
      else if (evalRes.reason === 'quiet_hours') storeState.metrics.skippedQuietHoursTotal += 1;
      else if (evalRes.reason === 'daily_cap' || evalRes.reason === 'streak_cap' || evalRes.reason === 'cooldown_active') {
        storeState.metrics.skippedCapTotal += 1;
      } else {
        storeState.metrics.skippedOptOutTotal += 1;
      }
      decisions.push({ uid, action: `skipped:${evalRes.reason}` });
      continue;
    }

    const { style, usedMood } = mapMoodToAllowedStyle({
      moodProfile,
      userSettings,
      adminConfig,
      nowMs,
    });

    const resolvedLang: 'bn' | 'en' =
      userSettings.preferredLanguage === 'bn'
        ? 'bn'
        : userSettings.preferredLanguage === 'en'
          ? 'en'
          : usedMood && moodProfile?.languageHint === 'bn'
            ? 'bn'
            : 'en';

    const generated = await generateReengagementMessageWithRetry({
      style,
      language: resolvedLang,
      inactiveDaysElapsed: evalRes.inactiveDaysElapsed,
      usedMood,
      moodSignalSummary: usedMood ? moodProfile?.signalSummary : undefined,
      recentHashes: activity.recentMessageHashes,
      adminConfig,
      invoker: options?.invoker,
      retryDelayBaseMs: options?.invoker ? 5 : 350,
    });

    if (generated.hadTransientError) {
      storeState.metrics.aiFailureCount += 1;
    }
    if (generated.source === 'gemini_ai') {
      storeState.metrics.aiGeneratedTotal += 1;
    } else {
      storeState.metrics.templateFallbackTotal += 1;
      fallbackCount += 1;
      if (generated.hadTransientError) {
        appendDiagnostic(
          'warn',
          'AI_TEMPLATE_FALLBACK',
          `Gemini AI generation failed after retries; delivered approved fallback template (${generated.templateId || 'default'}).`
        );
      }
    }

    const notificationId = `aif_${nowMs.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    if (dryRun) {
      decisions.push({ uid, action: 'dry_run_ready', style, source: generated.source });
      continue;
    }

    const dispatchRes = await pushDispatcher({
      targetUid: uid,
      notificationId,
      title: generated.title,
      body: generated.body,
      style,
      silent: false,
      idToken: saToken || undefined,
    });

    if (dispatchRes.expiredFcmTokens.length > 0 && saToken) {
      const cleaned = await pruneExpiredFcmTokensFromFirestore(
        uid,
        dispatchRes.expiredFcmTokens,
        saToken
      );
      expiredTokensCleaned += cleaned;
    }
    expiredTokensCleaned += dispatchRes.expiredRemoved;

    const todayKey = utcDateKey(nowMs);
    const prevTodayCount = activity.notificationsSentDateKey === todayKey ? activity.notificationsSentToday : 0;

    storeState.activities[uid] = {
      ...activity,
      pendingInactivityNotificationId: notificationId,
      pendingInactivitySentAtMs: nowMs,
      lastNotificationSentAtMs: nowMs,
      notificationsSentToday: prevTodayCount + 1,
      notificationsSentDateKey: todayKey,
      notificationsSentForCurrentAbsence: activity.notificationsSentForCurrentAbsence + 1,
      recentMessageHashes: [...activity.recentMessageHashes, generated.hash].slice(-30),
      updatedAtMs: nowMs,
    };

    sentCount += 1;
    deliveredCount += dispatchRes.delivered;
    storeState.metrics.sentTotal += 1;
    storeState.metrics.deliveredTotal += dispatchRes.delivered;
    storeState.metrics.expiredTokensCleanedTotal += dispatchRes.expiredRemoved;
    decisions.push({ uid, action: 'sent', style, source: generated.source });
  }

  storeState.metrics.lastSchedulerRunAtMs = nowMs;
  storeState.metrics.lastRunProcessedUsers = candidateUids.length;
  storeState.metrics.lastRunSentCount = sentCount;
  storeState.metrics.updatedAtMs = nowMs;
  saveStoreToDisk();

  if (saToken) {
    await fsCommitSet('ai_friendship_metrics/global', storeState.metrics as unknown as Record<string, unknown>, saToken).catch(() => {});
  }

  return {
    ok: true,
    dryRun,
    processedUsers: candidateUids.length,
    sentCount,
    deliveredCount,
    skippedCount,
    expiredTokensCleaned,
    fallbackCount,
    decisions,
  };
}

export function getStoreSnapshotForTests(): AiFriendshipStoreState {
  loadStoreFromDisk();
  return storeState;
}

export function resetStoreForTests(): void {
  storeLoaded = true;
  storeState.adminConfig = { ...DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG };
  storeState.metrics = { ...DEFAULT_AI_FRIENDSHIP_METRICS };
  storeState.diagnostics = [];
  storeState.userSettings = {};
  storeState.moodProfiles = {};
  storeState.activities = {};
}

// ============================================================
// EXPRESS ROUTES & BACKGROUND SCHEDULER
// ============================================================

function extractBearerToken(header: unknown): string {
  if (typeof header !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m?.[1]?.trim() || '';
}

export function registerAiFriendshipRoutes(app: express.Application): void {
  app.use('/api/ai-friendship', express.json({ limit: '256kb' }));

  app.post('/api/ai-friendship/activity', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { preferredLanguage?: 'auto' | 'bn' | 'en' };
      const result = await recordUserAppActivity({
        uid: authUser.uid,
        idToken,
        preferredLanguage: body.preferredLanguage,
      });
      res.json({
        ok: true,
        lastActiveAtMs: result.activity.lastActiveAtMs,
        lastOpenDateKey: result.activity.lastOpenDateKey,
        clearedPendingNotification: result.clearedPendingNotification,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to record activity.',
      });
    }
  });

  app.get('/api/ai-friendship/settings', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      loadStoreFromDisk();

      // Hydrate owner's Firestore document if available
      if (idToken) {
        const fsDoc = await fsGetDoc(`user_ai_friendship/${authUser.uid}`, idToken).catch(() => null);
        if (fsDoc) {
          storeState.userSettings[authUser.uid] = normalizeUserSettings(
            authUser.uid,
            fsDoc as Partial<AiFriendshipUserSettings>
          );
          if (typeof fsDoc.lastActiveAtMs === 'number') {
            storeState.activities[authUser.uid] = normalizeActivityState(authUser.uid, fsDoc as Partial<AiFriendshipActivityState>);
          }
        }
      }

      const settings = getOrCreateUserSettings(authUser.uid);
      const activity = getOrCreateActivityState(authUser.uid);
      const adminBounds = {
        enabled: storeState.adminConfig.enabled,
        moodAnalysisAllowed: storeState.adminConfig.moodAnalysisAllowed,
        inactivityPresetsDays: storeState.adminConfig.inactivityPresetsDays,
        allowCustomInactivityDays: storeState.adminConfig.allowCustomInactivityDays,
        minCustomDays: storeState.adminConfig.minCustomDays,
        maxCustomDays: storeState.adminConfig.maxCustomDays,
        allowedStyles: storeState.adminConfig.allowedStyles,
      };
      res.json({
        ok: true,
        settings,
        activity: {
          lastActiveAtMs: activity.lastActiveAtMs,
          lastOpenDateKey: activity.lastOpenDateKey,
          lastNotificationSentAtMs: activity.lastNotificationSentAtMs,
        },
        adminBounds,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized.',
      });
    }
  });

  app.post('/api/ai-friendship/settings', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      const patch = (req.body || {}) as Partial<AiFriendshipUserSettings>;
      const saved = await saveUserAiFriendshipSettings({
        uid: authUser.uid,
        patch,
        idToken,
      });
      res.json({ ok: true, settings: saved });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save AI Friendship settings.',
      });
    }
  });

  app.get('/api/ai-friendship/mood-profile', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      loadStoreFromDisk();
      let profile = storeState.moodProfiles[authUser.uid] || null;
      if (!profile && idToken) {
        const fsProf = await fsGetDoc(`user_ai_mood_profiles/${authUser.uid}`, idToken).catch(() => null);
        if (fsProf && typeof fsProf.mood === 'string') {
          profile = fsProf as unknown as AiMoodProfileRecord;
          storeState.moodProfiles[authUser.uid] = profile;
        }
      }
      res.json({ ok: true, moodProfile: profile });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized.',
      });
    }
  });

  app.delete('/api/ai-friendship/mood-profile', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      await deleteUserMoodProfile({ uid: authUser.uid, idToken });
      res.json({ ok: true, deleted: true });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to delete AI mood profile.',
      });
    }
  });

  app.post('/api/ai-friendship/analyze-mood', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      loadStoreFromDisk();

      const userSettings = getOrCreateUserSettings(authUser.uid);
      if (!storeState.adminConfig.moodAnalysisAllowed) {
        res.status(403).json({ ok: false, error: 'Mood personalization is disabled by administrator policy.' });
        return;
      }
      if (!userSettings.moodPersonalizationEnabled || !userSettings.chatContextConsent) {
        res.status(403).json({
          ok: false,
          error: 'Explicit opt-in mood personalization and authorized chat context consent are required.',
        });
        return;
      }

      const body = (req.body || {}) as {
        authorizedMessages?: Array<{ chatId?: string; text?: string; createdAtMs?: number }>;
      };
      const allowChats = new Set(userSettings.authorizedChatIds);
      const filtered = (Array.isArray(body.authorizedMessages) ? body.authorizedMessages : [])
        .filter((m) => {
          const cid = String(m?.chatId || '').trim();
          return cid && allowChats.has(cid) && typeof m?.text === 'string' && m.text.trim().length > 0;
        })
        .map((m) => ({
          chatId: String(m.chatId),
          text: String(m.text),
          createdAtMs: Number(m.createdAtMs) || Date.now(),
        }));

      const analysis = await analyzeAuthorizedMoodWithGemini({
        authorizedMessages: filtered,
        preferredLanguage: userSettings.preferredLanguage,
      });

      const now = Date.now();
      const record: AiMoodProfileRecord = {
        uid: authUser.uid,
        mood: analysis.mood,
        confidence: analysis.confidence,
        signalSummary: analysis.signalSummary,
        languageHint: analysis.languageHint,
        sourceMode: filtered.length > 0 ? 'authorized_chat_context' : 'none',
        analyzedMessageCount: filtered.length,
        analyzedAtMs: now,
        expiresAtMs: now + MOOD_TTL_MS,
      };
      storeState.moodProfiles[authUser.uid] = record;
      saveStoreToDisk();

      if (idToken) {
        await fsCommitSet(
          `user_ai_mood_profiles/${authUser.uid}`,
          record as unknown as Record<string, unknown>,
          idToken
        ).catch(() => {});
      }

      res.json({ ok: true, moodProfile: record });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze mood context.';
      appendDiagnostic('error', 'AI_MOOD_ANALYSIS_ERROR', 'Transient AI mood analysis call failed.');
      const status = msg.toLowerCase().includes('token') || msg.toLowerCase().includes('auth') ? 401 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  app.post('/api/ai-friendship/track-click', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      loadStoreFromDisk();
      storeState.metrics.clickedTotal += 1;
      storeState.metrics.updatedAtMs = Date.now();
      saveStoreToDisk();
      await recordUserAppActivity({ uid: authUser.uid, idToken });
      res.json({ ok: true });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized.',
      });
    }
  });

  app.post('/api/ai-friendship/scheduler/run', async (req, res) => {
    try {
      const cronSecret = (process.env.CRON_SECRET || '').trim();
      const headerCron = String(req.headers['x-cron-secret'] || '').trim();
      const isCronAuthorized = Boolean(cronSecret && headerCron && headerCron === cronSecret);

      if (!isCronAuthorized) {
        const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
        const idToken = extractBearerToken(req.headers.authorization);
        if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
          res.status(403).json({ ok: false, error: 'Administrator or cron authorization required.' });
          return;
        }
      }

      const body = (req.body || {}) as { dryRun?: boolean; targetUids?: string[] };
      const result = await runAiFriendshipSchedulerSweep({
        dryRun: Boolean(body.dryRun),
        targetUids: Array.isArray(body.targetUids) ? body.targetUids.map(String) : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Scheduler run failed.',
      });
    }
  });

  app.get('/api/ai-friendship/admin/overview', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }
      loadStoreFromDisk();

      const fsAdminCfg = await fsGetDoc('app_config/ai_friendship_config', idToken).catch(() => null);
      if (fsAdminCfg) {
        storeState.adminConfig = normalizeAdminConfig(fsAdminCfg as Partial<AiFriendshipAdminConfig>);
      }

      // STRICT ADMIN PRIVACY GUARANTEE:
      // Return ONLY aggregate integer counts, configuration, and sanitized diagnostics.
      // NEVER expose userIds, moodProfile values, or private chat messages to Admin.
      const trackedUsers = Object.values(storeState.userSettings);
      const aggregateCounts = {
        totalUsersTracked: Object.keys(storeState.activities).length,
        aiFriendEnabledCount: trackedUsers.filter((s) => s.aiFriendshipEnabled && !s.stoppedAllPersonalized).length,
        moodOptInCount: trackedUsers.filter((s) => s.moodPersonalizationEnabled && s.chatContextConsent).length,
      };

      res.json({
        ok: true,
        config: storeState.adminConfig,
        metrics: storeState.metrics,
        diagnostics: storeState.diagnostics.slice(0, 30),
        aggregateCounts,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized.',
      });
    }
  });

  app.post('/api/ai-friendship/admin/config', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = extractBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }
      loadStoreFromDisk();
      const body = (req.body || {}) as Partial<AiFriendshipAdminConfig>;
      const normalized = normalizeAdminConfig({
        ...storeState.adminConfig,
        ...body,
        updatedAtMs: Date.now(),
        updatedByUid: authUser.uid,
      });
      storeState.adminConfig = normalized;
      saveStoreToDisk();

      await fsCommitSet(
        'app_config/ai_friendship_config',
        normalized as unknown as Record<string, unknown>,
        idToken
      ).catch(() => {});

      res.json({ ok: true, config: normalized });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update AI Friendship configuration.',
      });
    }
  });
}

export function startAiFriendshipSchedulerLoop(): void {
  if (schedulerTimer || isServerlessRuntime() || process.env.NODE_ENV === 'test') {
    return;
  }
  const runSafe = async () => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      await runAiFriendshipSchedulerSweep();
    } catch (err) {
      appendDiagnostic(
        'error',
        'SCHEDULER_SWEEP_ERROR',
        err instanceof Error ? err.message : 'Background AI Friendship sweep encountered an error.'
      );
    } finally {
      schedulerRunning = false;
    }
  };
  schedulerTimer = setInterval(() => {
    void runSafe();
  }, 60 * 60 * 1000);
  schedulerTimer.unref?.();
}
