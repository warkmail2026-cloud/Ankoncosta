import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  DEFAULT_SCREEN_TIME_GLOBAL_CONFIG,
  type AdminUserScreenTimeOverride,
  type ScreenTimeGlobalConfig,
  type ScreenTimeUsageRecord,
  type UserScreenTimePrefs,
} from '../types';

export const SCREEN_TIME_PRESETS_MIN = [15, 30, 60, 120, 180] as const;
const LOCAL_USAGE_CACHE_PREFIX = 'nx_st_usage_v1_';
const LOCAL_EXPIRED_KEY = 'nx_st_expired_notice_v1';

export function getDetectedTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim() ? tz.trim() : 'Asia/Dhaka';
  } catch {
    return 'Asia/Dhaka';
  }
}

export function resolveEffectiveTimezone(tz?: string | null): string {
  const raw = String(tz || '').trim();
  if (!raw || raw.toLowerCase() === 'auto') {
    return getDetectedTimezone();
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: raw }).format(new Date());
    return raw;
  } catch {
    return getDetectedTimezone();
  }
}

export function getTimezoneDateKey(
  nowMs: number = Date.now(),
  timezone: string = 'auto'
): string {
  const resolvedTz = resolveEffectiveTimezone(timezone);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(nowMs));
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export interface DailyUsageBarPoint {
  dateKey: string;
  dayLabel: string;
  usedSeconds: number;
  usedMinutes: number;
  isToday: boolean;
}

export function buildWeeklyUsageSeries(
  record: ScreenTimeUsageRecord | null | undefined,
  todayUsedSeconds: number,
  timezone: string = 'auto',
  nowMs: number = Date.now()
): DailyUsageBarPoint[] {
  const resolvedTz = resolveEffectiveTimezone(timezone);
  const todayKey = getTimezoneDateKey(nowMs, resolvedTz);
  const weeklyMap: Record<string, number> = {
    ...(record?.weeklyUsage || {}),
  };
  if (record?.dateKey) {
    weeklyMap[record.dateKey] = Math.max(
      Number(weeklyMap[record.dateKey] || 0),
      Math.max(0, Math.floor(record.usedSeconds || 0))
    );
  }
  weeklyMap[todayKey] = Math.max(0, Math.floor(todayUsedSeconds));

  const points: DailyUsageBarPoint[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const targetMs = nowMs - offset * 86_400_000;
    const key = getTimezoneDateKey(targetMs, resolvedTz);
    let dayLabel = 'Day';
    try {
      dayLabel = new Intl.DateTimeFormat('en-US', {
        timeZone: resolvedTz,
        weekday: 'short',
      }).format(new Date(targetMs));
    } catch {
      dayLabel = key.slice(5);
    }
    const sec = Math.max(0, Math.floor(Number(weeklyMap[key] || 0)));
    points.push({
      dateKey: key,
      dayLabel,
      usedSeconds: sec,
      usedMinutes: Math.round(sec / 60),
      isToday: offset === 0,
    });
  }
  return points;
}

export function formatDurationShort(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (m > 0) {
    return s > 0 && m < 5 ? `${m}m ${s}s` : `${m}m`;
  }
  return `${s}s`;
}

export function formatMinutesLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h} hr${h > 1 ? 's' : ''}`;
  return `${m} min`;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function normalizeScreenTimeGlobalConfig(
  raw?: Partial<ScreenTimeGlobalConfig> | null
): ScreenTimeGlobalConfig {
  const d = DEFAULT_SCREEN_TIME_GLOBAL_CONFIG;
  const minAllowed = Math.round(clamp(Number(raw?.minAllowedMinutes ?? d.minAllowedMinutes), 5, 240));
  const maxAllowed = Math.round(
    clamp(Number(raw?.maxAllowedMinutes ?? d.maxAllowedMinutes), Math.max(minAllowed, 15), 1440)
  );
  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : d.enabled,
    defaultDailyLimitMinutes: Math.round(
      clamp(Number(raw?.defaultDailyLimitMinutes ?? d.defaultDailyLimitMinutes), minAllowed, maxAllowed)
    ),
    minAllowedMinutes: minAllowed,
    maxAllowedMinutes: maxAllowed,
    allowCustomDuration:
      raw?.allowCustomDuration !== undefined ? Boolean(raw.allowCustomDuration) : d.allowCustomDuration,
    autoLogoutEnabled:
      raw?.autoLogoutEnabled !== undefined ? Boolean(raw.autoLogoutEnabled) : d.autoLogoutEnabled,
    warningBeforeMinutes: Math.round(
      clamp(Number(raw?.warningBeforeMinutes ?? d.warningBeforeMinutes), 1, 30)
    ),
    warningMessage: String(raw?.warningMessage || d.warningMessage).slice(0, 220),
    expiredTitle: String(raw?.expiredTitle || d.expiredTitle).slice(0, 80),
    expiredMessage: String(raw?.expiredMessage || d.expiredMessage).slice(0, 320),
    timezone: String(raw?.timezone || d.timezone || 'auto').slice(0, 64) || 'auto',
    flushIntervalSec: Math.round(clamp(Number(raw?.flushIntervalSec ?? d.flushIntervalSec), 30, 180)),
    updatedAtMs: Number(raw?.updatedAtMs || 0),
  };
}

export interface EffectiveScreenTimePolicy {
  active: boolean;
  isMandatory: boolean;
  dailyLimitMinutes: number;
  dailyLimitSeconds: number;
  autoLogoutEnabled: boolean;
  warningBeforeSeconds: number;
  source: 'disabled' | 'admin_mandatory' | 'user_custom' | 'default';
}

/**
 * Resolves the strictest applicable Screen Time rule between global config,
 * Admin mandatory user override, and user's own preference.
 */
export function resolveEffectiveScreenTimePolicy(
  globalCfg: ScreenTimeGlobalConfig,
  userPrefs?: UserScreenTimePrefs | null,
  adminOverride?: AdminUserScreenTimeOverride | null
): EffectiveScreenTimePolicy {
  const g = normalizeScreenTimeGlobalConfig(globalCfg);

  // Admin mandatory override applies even if user turned their own limit OFF
  if (adminOverride?.mandatory) {
    const limitMin = Math.round(clamp(adminOverride.dailyLimitMinutes, 5, 1440));
    return {
      active: true,
      isMandatory: true,
      dailyLimitMinutes: limitMin,
      dailyLimitSeconds: limitMin * 60,
      autoLogoutEnabled:
        adminOverride.autoLogoutEnabled !== undefined
          ? adminOverride.autoLogoutEnabled
          : g.autoLogoutEnabled,
      warningBeforeSeconds: Math.min(limitMin * 60 - 15, g.warningBeforeMinutes * 60),
      source: 'admin_mandatory',
    };
  }

  if (!g.enabled) {
    return {
      active: false,
      isMandatory: false,
      dailyLimitMinutes: g.defaultDailyLimitMinutes,
      dailyLimitSeconds: g.defaultDailyLimitMinutes * 60,
      autoLogoutEnabled: false,
      warningBeforeSeconds: g.warningBeforeMinutes * 60,
      source: 'disabled',
    };
  }

  // If user configured personal Screen Time
  if (userPrefs) {
    if (!userPrefs.enabled) {
      return {
        active: false,
        isMandatory: false,
        dailyLimitMinutes: clamp(userPrefs.dailyLimitMinutes, g.minAllowedMinutes, g.maxAllowedMinutes),
        dailyLimitSeconds:
          clamp(userPrefs.dailyLimitMinutes, g.minAllowedMinutes, g.maxAllowedMinutes) * 60,
        autoLogoutEnabled: g.autoLogoutEnabled,
        warningBeforeSeconds: g.warningBeforeMinutes * 60,
        source: 'disabled',
      };
    }
    const clampedMin = Math.round(
      clamp(userPrefs.dailyLimitMinutes, g.minAllowedMinutes, g.maxAllowedMinutes)
    );
    const adminCap =
      adminOverride && adminOverride.dailyLimitMinutes > 0
        ? Math.min(clampedMin, adminOverride.dailyLimitMinutes)
        : clampedMin;
    const warnMin = clamp(
      userPrefs.warningMinutesOverride ?? g.warningBeforeMinutes,
      1,
      Math.max(1, Math.min(30, adminCap - 1))
    );
    return {
      active: true,
      isMandatory: false,
      dailyLimitMinutes: adminCap,
      dailyLimitSeconds: adminCap * 60,
      autoLogoutEnabled:
        adminOverride?.autoLogoutEnabled !== undefined
          ? adminOverride.autoLogoutEnabled
          : g.autoLogoutEnabled,
      warningBeforeSeconds: Math.max(15, warnMin * 60),
      source: 'user_custom',
    };
  }

  // Default fallback when feature enabled globally and no explicit user preference saved yet
  return {
    active: false,
    isMandatory: false,
    dailyLimitMinutes: g.defaultDailyLimitMinutes,
    dailyLimitSeconds: g.defaultDailyLimitMinutes * 60,
    autoLogoutEnabled: g.autoLogoutEnabled,
    warningBeforeSeconds: Math.min(g.defaultDailyLimitMinutes * 60 - 15, g.warningBeforeMinutes * 60),
    source: 'default',
  };
}

export interface ScreenTimeEvaluation {
  usedSeconds: number;
  limitSeconds: number;
  remainingSeconds: number;
  progressPct: number;
  isWarning: boolean;
  isExpired: boolean;
}

export function evaluateScreenTimeStatus(
  usedSeconds: number,
  policy: EffectiveScreenTimePolicy
): ScreenTimeEvaluation {
  const safeUsed = Math.max(0, Math.floor(usedSeconds));
  const limitSeconds = Math.max(60, policy.dailyLimitSeconds);
  const remainingSeconds = Math.max(0, limitSeconds - safeUsed);
  const progressPct = Math.round(clamp((safeUsed / limitSeconds) * 100, 0, 100));
  const isExpired = policy.active && remainingSeconds <= 0;
  const isWarning =
    policy.active && !isExpired && remainingSeconds <= Math.max(15, policy.warningBeforeSeconds);
  return {
    usedSeconds: safeUsed,
    limitSeconds,
    remainingSeconds,
    progressPct,
    isWarning,
    isExpired,
  };
}

// ============================================================
// LOCAL ANTI-RESET CACHE & EXPIRED NOTICE PERSISTENCE
// ============================================================

export function readLocalUsageCache(uid: string, dateKey: string): number {
  try {
    const raw = localStorage.getItem(`${LOCAL_USAGE_CACHE_PREFIX}${uid}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { dateKey?: string; usedSeconds?: number };
    if (parsed.dateKey === dateKey && typeof parsed.usedSeconds === 'number') {
      return Math.max(0, Math.floor(parsed.usedSeconds));
    }
    return 0;
  } catch {
    return 0;
  }
}

export function writeLocalUsageCache(uid: string, dateKey: string, usedSeconds: number): void {
  try {
    localStorage.setItem(
      `${LOCAL_USAGE_CACHE_PREFIX}${uid}`,
      JSON.stringify({ dateKey, usedSeconds: Math.max(0, Math.floor(usedSeconds)), savedAt: Date.now() })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function setScreenTimeExpiredNotice(payload: {
  title: string;
  message: string;
  dateKey: string;
  limitMinutes: number;
}): void {
  try {
    localStorage.setItem(LOCAL_EXPIRED_KEY, JSON.stringify({ ...payload, createdAtMs: Date.now() }));
  } catch {
    // ignore
  }
}

export function readScreenTimeExpiredNotice(): {
  title: string;
  message: string;
  dateKey: string;
  limitMinutes: number;
  createdAtMs: number;
} | null {
  try {
    const raw = localStorage.getItem(LOCAL_EXPIRED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.dateKey) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearScreenTimeExpiredNotice(): void {
  try {
    localStorage.removeItem(LOCAL_EXPIRED_KEY);
  } catch {
    // ignore
  }
}

// ============================================================
// FIRESTORE SUBSCRIPTIONS & PERSISTENCE
// ============================================================

export function subscribeScreenTimeGlobalConfig(
  onUpdate: (cfg: ScreenTimeGlobalConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'screen_time_config'),
    (snap) => {
      if (snap.exists()) {
        onUpdate(normalizeScreenTimeGlobalConfig(snap.data() as Partial<ScreenTimeGlobalConfig>));
      } else {
        onUpdate(DEFAULT_SCREEN_TIME_GLOBAL_CONFIG);
      }
    },
    () => {
      onUpdate(DEFAULT_SCREEN_TIME_GLOBAL_CONFIG);
    }
  );
}

export async function saveScreenTimeGlobalConfigAdmin(
  cfg: ScreenTimeGlobalConfig
): Promise<ScreenTimeGlobalConfig> {
  const clean = {
    ...normalizeScreenTimeGlobalConfig(cfg),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'app_config', 'screen_time_config'), {
    ...clean,
    updatedAt: serverTimestamp(),
  });
  return clean;
}

export function subscribeUserScreenTimePrefs(
  uid: string,
  onUpdate: (prefs: UserScreenTimePrefs | null) => void
): () => void {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'user_screen_time_prefs', uid),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as UserScreenTimePrefs) : null);
    },
    () => onUpdate(null)
  );
}

export async function saveUserScreenTimePrefs(prefs: UserScreenTimePrefs): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== prefs.uid) {
    throw new Error('Authentication required to save Screen Time settings.');
  }
  const clean: UserScreenTimePrefs = {
    uid: user.uid,
    enabled: Boolean(prefs.enabled),
    dailyLimitMinutes: Math.round(clamp(Number(prefs.dailyLimitMinutes || 120), 5, 1440)),
    customDuration: Boolean(prefs.customDuration),
    warningMinutesOverride:
      prefs.warningMinutesOverride !== undefined
        ? Math.round(clamp(Number(prefs.warningMinutesOverride), 1, 30))
        : undefined,
    breakReminderIntervalMin:
      prefs.breakReminderIntervalMin !== undefined
        ? Math.round(clamp(Number(prefs.breakReminderIntervalMin), 0, 180))
        : 0,
    timezone: resolveEffectiveTimezone(prefs.timezone || 'auto'),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'user_screen_time_prefs', user.uid), {
    ...clean,
    updatedAt: serverTimestamp(),
  });
}

export function subscribeAdminScreenTimeOverride(
  uid: string,
  onUpdate: (ov: AdminUserScreenTimeOverride | null) => void
): () => void {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'admin_screen_time_overrides', uid),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as AdminUserScreenTimeOverride) : null);
    },
    () => onUpdate(null)
  );
}

export async function saveAdminScreenTimeOverride(
  ov: AdminUserScreenTimeOverride
): Promise<void> {
  if (!ov.uid.trim()) throw new Error('Target User UID is required.');
  const clean: AdminUserScreenTimeOverride = {
    uid: ov.uid.trim(),
    displayName: (ov.displayName || '').slice(0, 80),
    email: (ov.email || '').slice(0, 120),
    mandatory: Boolean(ov.mandatory),
    dailyLimitMinutes: Math.round(clamp(Number(ov.dailyLimitMinutes || 120), 5, 1440)),
    autoLogoutEnabled: ov.autoLogoutEnabled,
    note: (ov.note || '').slice(0, 200),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'admin_screen_time_overrides', clean.uid), {
    ...clean,
    updatedAt: serverTimestamp(),
  });
}

export async function fetchAllAdminScreenTimeOverrides(): Promise<AdminUserScreenTimeOverride[]> {
  const snap = await getDocs(
    query(collection(db, 'admin_screen_time_overrides'), orderBy('updatedAtMs', 'desc'), limit(200))
  );
  return snap.docs.map((d) => d.data() as AdminUserScreenTimeOverride);
}

export async function fetchScreenTimeUsage(
  uid: string,
  dateKey: string
): Promise<ScreenTimeUsageRecord | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'screen_time_usage', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as ScreenTimeUsageRecord;
    // Detect Admin reset or new day, preserving weekly history map
    if (data.dateKey !== dateKey) {
      const archivedWeekly: Record<string, number> = {
        ...(data.weeklyUsage || {}),
      };
      if (data.dateKey && data.usedSeconds > 0) {
        archivedWeekly[data.dateKey] = Math.max(
          Number(archivedWeekly[data.dateKey] || 0),
          Math.floor(data.usedSeconds)
        );
      }
      return {
        ...data,
        dateKey,
        usedSeconds: 0,
        sessionsCount: 0,
        weeklyUsage: archivedWeekly,
      };
    }
    return data;
  } catch {
    return null;
  }
}

export async function fetchAllScreenTimeUsageAdmin(): Promise<ScreenTimeUsageRecord[]> {
  const snap = await getDocs(
    query(collection(db, 'screen_time_usage'), orderBy('updatedAtMs', 'desc'), limit(250))
  );
  return snap.docs.map((d) => d.data() as ScreenTimeUsageRecord);
}

/**
 * Atomically persists monotonically increasing foreground Screen Time usage to Firestore.
 * Uses serverTimestamp() and guards against client rollback or impossible jumps (> 180s per flush).
 */
export async function flushScreenTimeUsageAtomic(params: {
  uid: string;
  dateKey: string;
  deltaSeconds: number;
  displayName?: string;
  email?: string;
  incrementSession?: boolean;
  expired?: boolean;
}): Promise<ScreenTimeUsageRecord | null> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) return null;
  const safeDelta = Math.max(0, Math.min(300, Math.floor(params.deltaSeconds)));
  if (safeDelta === 0 && !params.incrementSession && !params.expired) return null;

  const ref = doc(db, 'screen_time_usage', params.uid);
  const nowMs = Date.now();
  try {
    const updated = await runTransaction(db, async (trx) => {
      const snap = await trx.get(ref);
      const prev = snap.exists() ? (snap.data() as ScreenTimeUsageRecord) : null;
      const sameDay = prev?.dateKey === params.dateKey;
      const baseUsed = sameDay ? Math.max(0, Math.floor(prev?.usedSeconds || 0)) : 0;
      const nextUsed = Math.min(86400, baseUsed + safeDelta);
      const localCached = readLocalUsageCache(params.uid, params.dateKey);
      // Respect Admin resets (if lastResetAtMs is very recent, server value wins)
      const adminJustReset = prev?.lastResetAtMs && nowMs - prev.lastResetAtMs < 60_000;
      const finalUsed = adminJustReset
        ? nextUsed
        : Math.max(nextUsed, Math.min(86400, localCached));

      const recWeekly: Record<string, number> = {
        ...(prev?.weeklyUsage || {}),
      };
      if (prev?.dateKey && !sameDay && prev.usedSeconds > 0) {
        recWeekly[prev.dateKey] = Math.max(
          Number(recWeekly[prev.dateKey] || 0),
          Math.floor(prev.usedSeconds)
        );
      }
      recWeekly[params.dateKey] = finalUsed;
      // Keep last 14 days sorted descending to keep Firestore doc compact
      const prunedWeekly: Record<string, number> = {};
      Object.keys(recWeekly)
        .sort()
        .slice(-14)
        .forEach((k) => {
          prunedWeekly[k] = recWeekly[k];
        });

      const rec: ScreenTimeUsageRecord = {
        uid: params.uid,
        displayName: (params.displayName || prev?.displayName || '').slice(0, 80),
        email: (params.email || user.email || prev?.email || '').slice(0, 120),
        dateKey: params.dateKey,
        usedSeconds: finalUsed,
        sessionsCount:
          (sameDay ? prev?.sessionsCount || 0 : 0) + (params.incrementSession ? 1 : 0),
        weeklyUsage: prunedWeekly,
        breakRemindersCount:
          (sameDay ? prev?.breakRemindersCount || 0 : 0) + (params.expired ? 1 : 0),
        lastBreakAtMs: params.expired ? nowMs : sameDay ? prev?.lastBreakAtMs || 0 : 0,
        lastHeartbeatMs: nowMs,
        lastFlushAtMs: nowMs,
        lastResetAtMs: prev?.lastResetAtMs || 0,
        expiredAtMs: params.expired ? nowMs : sameDay ? prev?.expiredAtMs || 0 : 0,
        updatedAtMs: nowMs,
      };
      trx.set(ref, { ...rec, updatedAt: serverTimestamp() });
      return rec;
    });
    writeLocalUsageCache(params.uid, params.dateKey, updated.usedSeconds);
    return updated;
  } catch (err) {
    console.warn('[ScreenTime] Usage flush warning:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function adminResetUserScreenTimeUsage(
  targetUid: string,
  timezone = 'Asia/Dhaka'
): Promise<void> {
  if (!targetUid.trim()) return;
  const nowMs = Date.now();
  const dateKey = getTimezoneDateKey(nowMs, timezone);
  await setDoc(
    doc(db, 'screen_time_usage', targetUid.trim()),
    {
      uid: targetUid.trim(),
      dateKey,
      usedSeconds: 0,
      sessionsCount: 0,
      expiredAtMs: 0,
      lastResetAtMs: nowMs,
      lastHeartbeatMs: nowMs,
      lastFlushAtMs: nowMs,
      updatedAtMs: nowMs,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
