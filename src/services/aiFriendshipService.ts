import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import {
  AiFriendshipAdminConfig,
  AiFriendshipAggregateMetrics,
  AiFriendshipDiagnosticEntry,
  AiFriendshipUserSettings,
  AiMessageStyle,
  AiMoodProfileRecord,
  DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG,
  DEFAULT_AI_FRIENDSHIP_METRICS,
  DEFAULT_AI_FRIENDSHIP_USER_SETTINGS,
} from '../types';

export interface AuthorizedChatSummary {
  chatId: string;
  title: string;
  isGroup: boolean;
  recentOwnMessages: Array<{ text: string; createdAtMs: number }>;
}

export interface AiFriendshipAdminBounds {
  enabled: boolean;
  moodAnalysisAllowed: boolean;
  inactivityPresetsDays: number[];
  allowCustomInactivityDays: boolean;
  minCustomDays: number;
  maxCustomDays: number;
  allowedStyles: AiMessageStyle[];
}

export interface AiFriendshipClientStateResponse {
  ok: boolean;
  settings: AiFriendshipUserSettings;
  activity: {
    lastActiveAtMs: number;
    lastOpenDateKey: string;
    lastNotificationSentAtMs: number;
  };
  adminBounds: AiFriendshipAdminBounds;
}

export interface AiFriendshipAdminOverviewResponse {
  ok: boolean;
  config: AiFriendshipAdminConfig;
  metrics: AiFriendshipAggregateMetrics;
  diagnostics: AiFriendshipDiagnosticEntry[];
  aggregateCounts: {
    totalUsersTracked: number;
    aiFriendEnabledCount: number;
    moodOptInCount: number;
  };
}

export interface AiFriendshipSchedulerRunResponse {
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

const DEFAULT_ADMIN_BOUNDS: AiFriendshipAdminBounds = {
  enabled: true,
  moodAnalysisAllowed: true,
  inactivityPresetsDays: [1, 2, 3, 5, 7],
  allowCustomInactivityDays: true,
  minCustomDays: 1,
  maxCustomDays: 30,
  allowedStyles: ['sad', 'happy', 'lonely', 'funny', 'friendly', 'unknown'],
};

const ACTIVITY_DEBOUNCE_STORAGE_PREFIX = 'cwf_aif_activity_ts_';
const ACTIVITY_DEBOUNCE_MS = 5 * 60 * 1000;

export function createDefaultUserAiFriendshipSettings(uid: string): AiFriendshipUserSettings {
  return {
    ...DEFAULT_AI_FRIENDSHIP_USER_SETTINGS,
    uid,
    updatedAtMs: Date.now(),
  };
}

export async function recordUserAppActivityClient(
  uid: string,
  preferredLanguage?: 'auto' | 'bn' | 'en',
  force = false
): Promise<void> {
  if (!uid) return;
  const now = Date.now();
  const storageKey = `${ACTIVITY_DEBOUNCE_STORAGE_PREFIX}${uid}`;
  if (!force && typeof window !== 'undefined') {
    try {
      const lastRecorded = Number(localStorage.getItem(storageKey) || '0');
      if (lastRecorded > 0 && now - lastRecorded < ACTIVITY_DEBOUNCE_MS) {
        return;
      }
      localStorage.setItem(storageKey, String(now));
    } catch {
      // Ignore storage quota errors
    }
  }

  try {
    const res = await apiFetch('/api/ai-friendship/activity', {
      method: 'POST',
      withAuth: true,
      silent: true,
      body: JSON.stringify({
        preferredLanguage: preferredLanguage || 'auto',
      }),
    });
    if (res.ok) {
      await parseApiJson<{ ok: boolean }>(res).catch(() => null);
    }
  } catch {
    // Non-fatal background activity heartbeat; never interrupt UX
  }
}

export async function fetchUserAiFriendshipState(
  uid: string
): Promise<AiFriendshipClientStateResponse> {
  try {
    const res = await apiFetch('/api/ai-friendship/settings', {
      method: 'GET',
      withAuth: true,
      silent: true,
    });
    if (res.ok) {
      return await parseApiJson<AiFriendshipClientStateResponse>(
        res,
        'Unable to load AI Friendship settings.'
      );
    }
  } catch {
    // Fall back to direct owner-only Firestore read when backend is cold
  }

  const docPath = `user_ai_friendship/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'user_ai_friendship', uid));
    const data = snap.exists() ? (snap.data() as Partial<AiFriendshipUserSettings> & {
      lastActiveAtMs?: number;
      lastOpenDateKey?: string;
      lastNotificationSentAtMs?: number;
    }) : null;
    const settings: AiFriendshipUserSettings = {
      ...createDefaultUserAiFriendshipSettings(uid),
      ...(data || {}),
      uid,
      // Strict privacy guarantee: mood & chat consent always default false
      moodPersonalizationEnabled: data?.moodPersonalizationEnabled === true,
      chatContextConsent: data?.chatContextConsent === true,
      authorizedChatIds: Array.isArray(data?.authorizedChatIds) ? data.authorizedChatIds : [],
    };
    let adminBounds = { ...DEFAULT_ADMIN_BOUNDS };
    try {
      const cfgSnap = await getDoc(doc(db, 'app_config', 'ai_friendship_config'));
      if (cfgSnap.exists()) {
        const cfg = cfgSnap.data() as Partial<AiFriendshipAdminConfig>;
        adminBounds = {
          enabled: cfg.enabled !== false,
          moodAnalysisAllowed: cfg.moodAnalysisAllowed !== false,
          inactivityPresetsDays: Array.isArray(cfg.inactivityPresetsDays) && cfg.inactivityPresetsDays.length > 0
            ? cfg.inactivityPresetsDays
            : DEFAULT_ADMIN_BOUNDS.inactivityPresetsDays,
          allowCustomInactivityDays: cfg.allowCustomInactivityDays !== false,
          minCustomDays: Number(cfg.minCustomDays) || 1,
          maxCustomDays: Number(cfg.maxCustomDays) || 30,
          allowedStyles: Array.isArray(cfg.allowedStyles) && cfg.allowedStyles.length > 0
            ? cfg.allowedStyles
            : DEFAULT_ADMIN_BOUNDS.allowedStyles,
        };
      }
    } catch {
      // Non-fatal fallback
    }
    return {
      ok: true,
      settings,
      activity: {
        lastActiveAtMs: Number(data?.lastActiveAtMs) || Date.now(),
        lastOpenDateKey: String(data?.lastOpenDateKey || ''),
        lastNotificationSentAtMs: Number(data?.lastNotificationSentAtMs) || 0,
      },
      adminBounds,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
    throw err;
  }
}

export async function saveUserAiFriendshipSettingsClient(
  uid: string,
  patch: Partial<AiFriendshipUserSettings>
): Promise<AiFriendshipUserSettings> {
  const payload = {
    ...patch,
    uid,
    updatedAtMs: Date.now(),
  };

  try {
    const res = await apiFetch('/api/ai-friendship/settings', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify(payload),
    });
    const parsed = await parseApiJson<{ ok: boolean; settings: AiFriendshipUserSettings }>(
      res,
      'Failed to save AI Friendship settings.'
    );
    // Keep owner-only Firestore document synced for Cloud Functions
    await setDoc(doc(db, 'user_ai_friendship', uid), parsed.settings, { merge: true }).catch(() => {});
    return parsed.settings;
  } catch (apiErr) {
    // Offline/API fallback to direct owner-only Firestore document
    const docPath = `user_ai_friendship/${uid}`;
    try {
      const merged: AiFriendshipUserSettings = {
        ...createDefaultUserAiFriendshipSettings(uid),
        ...payload,
        uid,
      };
      await setDoc(doc(db, 'user_ai_friendship', uid), merged, { merge: true });
      return merged;
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.WRITE, docPath);
      throw apiErr;
    }
  }
}

export async function fetchUserMoodProfileClient(
  uid: string
): Promise<AiMoodProfileRecord | null> {
  try {
    const res = await apiFetch('/api/ai-friendship/mood-profile', {
      method: 'GET',
      withAuth: true,
      silent: true,
    });
    if (res.ok) {
      const parsed = await parseApiJson<{ ok: boolean; moodProfile: AiMoodProfileRecord | null }>(res);
      return parsed.moodProfile || null;
    }
  } catch {
    // Fallback to direct owner-only read
  }

  const docPath = `user_ai_mood_profiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'user_ai_mood_profiles', uid));
    if (!snap.exists()) return null;
    return snap.data() as AiMoodProfileRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
    return null;
  }
}

export async function analyzeAuthorizedChatsMoodClient(
  uid: string,
  authorizedMessages: Array<{ chatId: string; text: string; createdAtMs: number }>
): Promise<AiMoodProfileRecord> {
  const res = await apiFetch('/api/ai-friendship/analyze-mood', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ authorizedMessages }),
  });
  const parsed = await parseApiJson<{ ok: boolean; moodProfile: AiMoodProfileRecord }>(
    res,
    'Unable to analyze authorized chat context right now.'
  );
  if (parsed.moodProfile) {
    await setDoc(doc(db, 'user_ai_mood_profiles', uid), parsed.moodProfile, { merge: true }).catch(() => {});
  }
  return parsed.moodProfile;
}

export async function deleteUserMoodProfileClient(uid: string): Promise<void> {
  const docPath = `user_ai_mood_profiles/${uid}`;
  try {
    const res = await apiFetch('/api/ai-friendship/mood-profile', {
      method: 'DELETE',
      withAuth: true,
    });
    await parseApiJson<{ ok: boolean }>(res, 'Unable to delete AI mood profile.');
  } finally {
    await deleteDoc(doc(db, 'user_ai_mood_profiles', uid)).catch((err) => {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    });
  }
}

export async function trackAiFriendNotificationClick(uid: string): Promise<void> {
  if (!uid) return;
  try {
    await apiFetch('/api/ai-friendship/track-click', {
      method: 'POST',
      withAuth: true,
      silent: true,
      body: JSON.stringify({}),
    });
  } catch {
    // Non-fatal metric ping
  }
}

export async function fetchAiFriendshipAdminOverview(): Promise<AiFriendshipAdminOverviewResponse> {
  try {
    const res = await apiFetch('/api/ai-friendship/admin/overview', {
      method: 'GET',
      withAuth: true,
    });
    return await parseApiJson<AiFriendshipAdminOverviewResponse>(
      res,
      'Failed to load AI Friendship admin configuration.'
    );
  } catch {
    // Fallback to public app_config + admin metrics if backend is offline
    const [cfgSnap, metricsSnap] = await Promise.all([
      getDoc(doc(db, 'app_config', 'ai_friendship_config')).catch(() => null),
      getDoc(doc(db, 'ai_friendship_metrics', 'global')).catch(() => null),
    ]);
    return {
      ok: true,
      config: cfgSnap?.exists()
        ? { ...DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG, ...(cfgSnap.data() as Partial<AiFriendshipAdminConfig>) }
        : { ...DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG },
      metrics: metricsSnap?.exists()
        ? { ...DEFAULT_AI_FRIENDSHIP_METRICS, ...(metricsSnap.data() as Partial<AiFriendshipAggregateMetrics>) }
        : { ...DEFAULT_AI_FRIENDSHIP_METRICS },
      diagnostics: [],
      aggregateCounts: {
        totalUsersTracked: 0,
        aiFriendEnabledCount: 0,
        moodOptInCount: 0,
      },
    };
  }
}

export async function saveAiFriendshipAdminConfig(
  config: Partial<AiFriendshipAdminConfig>
): Promise<AiFriendshipAdminConfig> {
  const res = await apiFetch('/api/ai-friendship/admin/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(config),
  });
  const parsed = await parseApiJson<{ ok: boolean; config: AiFriendshipAdminConfig }>(
    res,
    'Unable to save AI Friendship admin configuration.'
  );
  await setDoc(doc(db, 'app_config', 'ai_friendship_config'), parsed.config, { merge: true }).catch(() => {});
  return parsed.config;
}

export async function triggerAiFriendshipSchedulerRun(
  dryRun = false
): Promise<AiFriendshipSchedulerRunResponse> {
  const res = await apiFetch('/api/ai-friendship/scheduler/run', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ dryRun }),
  });
  return await parseApiJson<AiFriendshipSchedulerRunResponse>(
    res,
    'Scheduler sweep failed.'
  );
}
