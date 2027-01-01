import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  DEFAULT_SLEEP_MODE_GLOBAL_CONFIG,
  type AdminUserSleepOverride,
  type SleepDayOfWeek,
  type SleepModeGlobalConfig,
  type SleepModeUserState,
  type UserSleepSchedulePrefs,
} from '../types';
import { resolveEffectiveTimezone } from './screenTimeService';

export const SLEEP_DAYS_META: Array<{ id: SleepDayOfWeek; short: string; label: string }> = [
  { id: 0, short: 'Sun', label: 'Sunday' },
  { id: 1, short: 'Mon', label: 'Monday' },
  { id: 2, short: 'Tue', label: 'Tuesday' },
  { id: 3, short: 'Wed', label: 'Wednesday' },
  { id: 4, short: 'Thu', label: 'Thursday' },
  { id: 5, short: 'Fri', label: 'Friday' },
  { id: 6, short: 'Sat', label: 'Saturday' },
];

export function isValidTimeHHMM(val: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(val.trim());
}

export function timeStringToMinutes(val: string, fallbackMinutes = 0): number {
  if (!isValidTimeHHMM(val)) return fallbackMinutes;
  const [h, m] = val.trim().split(':').map(Number);
  return h * 60 + m;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime12h(hhmm: string): string {
  const mins = timeStringToMinutes(hhmm, 0);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function computeSleepDurationMinutes(bedtime: string, wakeTime: string): number {
  const bed = timeStringToMinutes(bedtime, 23 * 60);
  const wake = timeStringToMinutes(wakeTime, 6 * 60 + 30);
  if (bed === wake) return 0;
  return wake > bed ? wake - bed : 1440 - bed + wake;
}

export function formatSleepDurationLabel(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function getZonedClockParts(
  nowMs: number = Date.now(),
  timezone: string = 'auto'
): { dateKey: string; dayOfWeek: SleepDayOfWeek; minutesOfDay: number; seconds: number } {
  const resolvedTz = resolveEffectiveTimezone(timezone);
  try {
    const dt = new Date(nowMs);
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const mo = parts.find((p) => p.type === 'month')?.value || '01';
    const da = parts.find((p) => p.type === 'day')?.value || '01';
    const wk = (parts.find((p) => p.type === 'weekday')?.value || 'Sun').slice(0, 3).toLowerCase();
    const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const hour = hourRaw === 24 ? 0 : hourRaw;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    const second = Number(parts.find((p) => p.type === 'second')?.value || '0');
    const dayMap: Record<string, SleepDayOfWeek> = {
      sun: 0,
      mon: 1,
      tue: 2,
      wed: 3,
      thu: 4,
      fri: 5,
      sat: 6,
    };
    return {
      dateKey: `${y}-${mo}-${da}`,
      dayOfWeek: dayMap[wk] ?? 0,
      minutesOfDay: hour * 60 + minute,
      seconds: second,
    };
  } catch {
    const dt = new Date(nowMs);
    return {
      dateKey: dt.toISOString().slice(0, 10),
      dayOfWeek: dt.getDay() as SleepDayOfWeek,
      minutesOfDay: dt.getHours() * 60 + dt.getMinutes(),
      seconds: dt.getSeconds(),
    };
  }
}

export function normalizeSleepModeGlobalConfig(
  raw?: Partial<SleepModeGlobalConfig> | null
): SleepModeGlobalConfig {
  const d = DEFAULT_SLEEP_MODE_GLOBAL_CONFIG;
  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : d.enabled,
    defaultBedtime: isValidTimeHHMM(String(raw?.defaultBedtime || ''))
      ? String(raw!.defaultBedtime).trim()
      : d.defaultBedtime,
    defaultWakeTime: isValidTimeHHMM(String(raw?.defaultWakeTime || ''))
      ? String(raw!.defaultWakeTime).trim()
      : d.defaultWakeTime,
    allowUserOverride:
      raw?.allowUserOverride !== undefined ? Boolean(raw.allowUserOverride) : d.allowUserOverride,
    blockChatDuringSleep:
      raw?.blockChatDuringSleep !== undefined
        ? Boolean(raw.blockChatDuringSleep)
        : d.blockChatDuringSleep,
    notifyOnBedtime:
      raw?.notifyOnBedtime !== undefined ? Boolean(raw.notifyOnBedtime) : d.notifyOnBedtime,
    notifyOnWakeUp:
      raw?.notifyOnWakeUp !== undefined ? Boolean(raw.notifyOnWakeUp) : d.notifyOnWakeUp,
    sleepTitle: String(raw?.sleepTitle || d.sleepTitle).slice(0, 64),
    goodNightMessage: String(raw?.goodNightMessage || d.goodNightMessage).slice(0, 280),
    wakeUpMessage: String(raw?.wakeUpMessage || d.wakeUpMessage).slice(0, 220),
    quietModeByDefault:
      raw?.quietModeByDefault !== undefined ? Boolean(raw.quietModeByDefault) : true,
    allowEmergencyContacts:
      raw?.allowEmergencyContacts !== undefined ? Boolean(raw.allowEmergencyContacts) : true,
    timezone: String(raw?.timezone || d.timezone || 'auto').slice(0, 64) || 'auto',
    updatedAtMs: Number(raw?.updatedAtMs || 0),
  };
}

export interface EffectiveSleepSchedule {
  active: boolean; // whether sleep schedule or manual sleep is enabled
  manualActive: boolean; // whether user toggled immediate manual Sleep Mode ON
  isMandatory: boolean;
  bedtime: string;
  wakeTime: string;
  repeatDaily: boolean;
  daysOfWeek: SleepDayOfWeek[];
  blockChatDuringSleep: boolean;
  quietModeEnabled: boolean;
  muteOptionalNotifications: boolean;
  emergencyContactUids: string[];
  timezone: string;
  source: 'disabled' | 'manual_user' | 'admin_mandatory' | 'admin_default' | 'user_custom';
}

export function resolveEffectiveSleepSchedule(
  globalCfg: SleepModeGlobalConfig,
  userPrefs?: UserSleepSchedulePrefs | null,
  adminOverride?: AdminUserSleepOverride | null
): EffectiveSleepSchedule {
  const g = normalizeSleepModeGlobalConfig(globalCfg);
  const resolvedTz = resolveEffectiveTimezone(userPrefs?.timezone || g.timezone);
  const emergencyContactUids = Array.isArray(userPrefs?.emergencyContactUids)
    ? userPrefs!.emergencyContactUids.filter((id) => typeof id === 'string' && id.trim().length > 0)
    : [];
  const quietModeEnabled =
    userPrefs?.quietModeEnabled !== undefined
      ? Boolean(userPrefs.quietModeEnabled)
      : g.quietModeByDefault !== false;
  const muteOptionalNotifications =
    userPrefs?.muteOptionalNotifications !== undefined
      ? Boolean(userPrefs.muteOptionalNotifications)
      : quietModeEnabled;
  const manualActive = Boolean(userPrefs?.manualActive);

  // Admin mandatory schedule always wins (strictest policy)
  if (adminOverride?.mandatory) {
    return {
      active: true,
      manualActive: false,
      isMandatory: true,
      bedtime: isValidTimeHHMM(adminOverride.bedtime) ? adminOverride.bedtime : g.defaultBedtime,
      wakeTime: isValidTimeHHMM(adminOverride.wakeTime) ? adminOverride.wakeTime : g.defaultWakeTime,
      repeatDaily: adminOverride.repeatDaily !== false,
      daysOfWeek:
        Array.isArray(adminOverride.daysOfWeek) && adminOverride.daysOfWeek.length > 0
          ? adminOverride.daysOfWeek
          : [0, 1, 2, 3, 4, 5, 6],
      blockChatDuringSleep:
        adminOverride.blockChatDuringSleep !== undefined
          ? adminOverride.blockChatDuringSleep
          : g.blockChatDuringSleep,
      quietModeEnabled,
      muteOptionalNotifications,
      emergencyContactUids,
      timezone: resolvedTz,
      source: 'admin_mandatory',
    };
  }

  if (!g.enabled && !manualActive) {
    return {
      active: false,
      manualActive: false,
      isMandatory: false,
      bedtime: userPrefs?.bedtime && isValidTimeHHMM(userPrefs.bedtime) ? userPrefs.bedtime : g.defaultBedtime,
      wakeTime: userPrefs?.wakeTime && isValidTimeHHMM(userPrefs.wakeTime) ? userPrefs.wakeTime : g.defaultWakeTime,
      repeatDaily: userPrefs?.repeatDaily ?? true,
      daysOfWeek:
        Array.isArray(userPrefs?.daysOfWeek) && userPrefs.daysOfWeek.length > 0
          ? userPrefs.daysOfWeek
          : [0, 1, 2, 3, 4, 5, 6],
      blockChatDuringSleep: g.blockChatDuringSleep,
      quietModeEnabled,
      muteOptionalNotifications,
      emergencyContactUids,
      timezone: resolvedTz,
      source: 'disabled',
    };
  }

  const canUserCustomize =
    adminOverride?.allowOverride !== undefined ? adminOverride.allowOverride : g.allowUserOverride;

  // Manual user toggle immediately enters Sleep Mode whenever turned ON
  if (manualActive) {
    return {
      active: true,
      manualActive: true,
      isMandatory: false,
      bedtime: isValidTimeHHMM(userPrefs?.bedtime || '') ? userPrefs!.bedtime : g.defaultBedtime,
      wakeTime: isValidTimeHHMM(userPrefs?.wakeTime || '') ? userPrefs!.wakeTime : g.defaultWakeTime,
      repeatDaily: userPrefs?.repeatDaily !== false,
      daysOfWeek:
        Array.isArray(userPrefs?.daysOfWeek) && userPrefs.daysOfWeek.length > 0
          ? userPrefs.daysOfWeek
          : [0, 1, 2, 3, 4, 5, 6],
      blockChatDuringSleep: g.blockChatDuringSleep,
      quietModeEnabled,
      muteOptionalNotifications,
      emergencyContactUids,
      timezone: resolvedTz,
      source: 'manual_user',
    };
  }

  if (canUserCustomize && userPrefs) {
    return {
      active: Boolean(userPrefs.enabled),
      manualActive: false,
      isMandatory: false,
      bedtime: isValidTimeHHMM(userPrefs.bedtime) ? userPrefs.bedtime : g.defaultBedtime,
      wakeTime: isValidTimeHHMM(userPrefs.wakeTime) ? userPrefs.wakeTime : g.defaultWakeTime,
      repeatDaily: userPrefs.repeatDaily !== false,
      daysOfWeek:
        Array.isArray(userPrefs.daysOfWeek) && userPrefs.daysOfWeek.length > 0
          ? userPrefs.daysOfWeek
          : [0, 1, 2, 3, 4, 5, 6],
      blockChatDuringSleep: g.blockChatDuringSleep,
      quietModeEnabled,
      muteOptionalNotifications,
      emergencyContactUids,
      timezone: resolvedTz,
      source: userPrefs.enabled ? 'user_custom' : 'disabled',
    };
  }

  if (adminOverride && !canUserCustomize) {
    return {
      active: true,
      manualActive: false,
      isMandatory: true,
      bedtime: isValidTimeHHMM(adminOverride.bedtime) ? adminOverride.bedtime : g.defaultBedtime,
      wakeTime: isValidTimeHHMM(adminOverride.wakeTime) ? adminOverride.wakeTime : g.defaultWakeTime,
      repeatDaily: adminOverride.repeatDaily !== false,
      daysOfWeek:
        Array.isArray(adminOverride.daysOfWeek) && adminOverride.daysOfWeek.length > 0
          ? adminOverride.daysOfWeek
          : [0, 1, 2, 3, 4, 5, 6],
      blockChatDuringSleep:
        adminOverride.blockChatDuringSleep !== undefined
          ? adminOverride.blockChatDuringSleep
          : g.blockChatDuringSleep,
      quietModeEnabled,
      muteOptionalNotifications,
      emergencyContactUids,
      timezone: resolvedTz,
      source: 'admin_mandatory',
    };
  }

  return {
    active: false,
    manualActive: false,
    isMandatory: false,
    bedtime: g.defaultBedtime,
    wakeTime: g.defaultWakeTime,
    repeatDaily: true,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    blockChatDuringSleep: g.blockChatDuringSleep,
    quietModeEnabled,
    muteOptionalNotifications,
    emergencyContactUids,
    timezone: resolvedTz,
    source: 'admin_default',
  };
}

export interface SleepEvaluationResult {
  isSleeping: boolean;
  dateKey: string;
  minutesRemaining: number;
  secondsRemaining: number;
  progressPct: number;
  bedtimeLabel: string;
  wakeTimeLabel: string;
  totalSleepDurationMin: number;
}

export function shouldSuppressNotificationForSleep(params: {
  isSleeping: boolean;
  muteOptionalNotifications: boolean;
  emergencyContactUids: string[];
  senderUid?: string;
}): boolean {
  if (!params.isSleeping || !params.muteOptionalNotifications) return false;
  if (params.senderUid && params.emergencyContactUids.includes(params.senderUid)) {
    return false; // Emergency contact bypasses Sleep Mode mute
  }
  return true;
}

/**
 * Pure timezone-aware Sleep Mode evaluator (handles manual instant activation,
 * overnight wraps like 23:00 -> 06:30 AND same-day naps like 13:00 -> 15:00).
 */
export function evaluateSleepSchedule(
  schedule: EffectiveSleepSchedule,
  nowMs: number = Date.now()
): SleepEvaluationResult {
  const clock = getZonedClockParts(nowMs, schedule.timezone || 'auto');
  const bed = timeStringToMinutes(schedule.bedtime, 23 * 60);
  const wake = timeStringToMinutes(schedule.wakeTime, 6 * 60 + 30);
  const totalDur = computeSleepDurationMinutes(schedule.bedtime, schedule.wakeTime);

  const baseResult = {
    dateKey: clock.dateKey,
    bedtimeLabel: formatTime12h(schedule.bedtime),
    wakeTimeLabel: formatTime12h(schedule.wakeTime),
    totalSleepDurationMin: totalDur,
  };

  // Manual instant Sleep Mode activation takes effect immediately
  if (schedule.manualActive) {
    const nowMin = clock.minutesOfDay;
    let remainingMin = 0;
    if (nowMin < wake) {
      remainingMin = wake - nowMin;
    } else {
      remainingMin = 1440 - nowMin + wake;
    }
    const remainingSec = Math.max(0, remainingMin * 60 - clock.seconds);
    return {
      ...baseResult,
      isSleeping: true,
      minutesRemaining: Math.ceil(remainingSec / 60),
      secondsRemaining: remainingSec,
      progressPct: 35,
    };
  }

  if (!schedule.active || totalDur <= 0) {
    return {
      ...baseResult,
      isSleeping: false,
      minutesRemaining: 0,
      secondsRemaining: 0,
      progressPct: 0,
    };
  }

  const nowMin = clock.minutesOfDay;
  const activeDays = new Set<SleepDayOfWeek>(
    schedule.repeatDaily ? [0, 1, 2, 3, 4, 5, 6] : schedule.daysOfWeek
  );
  const prevDay = (((clock.dayOfWeek - 1) + 7) % 7) as SleepDayOfWeek;

  let isSleeping = false;
  let elapsedMin = 0;

  if (bed < wake) {
    // Same-day window (e.g., 13:00 -> 15:00)
    if (activeDays.has(clock.dayOfWeek) && nowMin >= bed && nowMin < wake) {
      isSleeping = true;
      elapsedMin = nowMin - bed;
    }
  } else {
    // Overnight window (e.g., 23:00 -> 06:30)
    if (nowMin >= bed && activeDays.has(clock.dayOfWeek)) {
      isSleeping = true;
      elapsedMin = nowMin - bed;
    } else if (nowMin < wake && activeDays.has(prevDay)) {
      isSleeping = true;
      elapsedMin = 1440 - bed + nowMin;
    }
  }

  if (!isSleeping) {
    return {
      ...baseResult,
      isSleeping: false,
      minutesRemaining: 0,
      secondsRemaining: 0,
      progressPct: 0,
    };
  }

  const totalSec = totalDur * 60;
  const elapsedSec = elapsedMin * 60 + clock.seconds;
  const remainingSec = Math.max(0, totalSec - elapsedSec);
  const progressPct = Math.round(Math.max(0, Math.min(100, (elapsedSec / Math.max(1, totalSec)) * 100)));

  return {
    ...baseResult,
    isSleeping: true,
    minutesRemaining: Math.ceil(remainingSec / 60),
    secondsRemaining: remainingSec,
    progressPct,
  };
}

// ============================================================
// FIRESTORE SUBSCRIPTIONS & PERSISTENCE
// ============================================================

export function subscribeSleepModeGlobalConfig(
  onUpdate: (cfg: SleepModeGlobalConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'sleep_mode_config'),
    (snap) => {
      if (snap.exists()) {
        onUpdate(normalizeSleepModeGlobalConfig(snap.data() as Partial<SleepModeGlobalConfig>));
      } else {
        onUpdate(DEFAULT_SLEEP_MODE_GLOBAL_CONFIG);
      }
    },
    () => onUpdate(DEFAULT_SLEEP_MODE_GLOBAL_CONFIG)
  );
}

export async function saveSleepModeGlobalConfigAdmin(
  cfg: SleepModeGlobalConfig
): Promise<SleepModeGlobalConfig> {
  const clean = {
    ...normalizeSleepModeGlobalConfig(cfg),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'app_config', 'sleep_mode_config'), {
    ...clean,
    updatedAt: serverTimestamp(),
  });
  return clean;
}

export function subscribeUserSleepSchedulePrefs(
  uid: string,
  onUpdate: (prefs: UserSleepSchedulePrefs | null) => void
): () => void {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'user_sleep_prefs', uid),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as UserSleepSchedulePrefs) : null);
    },
    () => onUpdate(null)
  );
}

export async function saveUserSleepSchedulePrefs(prefs: UserSleepSchedulePrefs): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== prefs.uid) {
    throw new Error('Authentication required to save Sleep Mode schedule.');
  }
  const cleanDays = Array.isArray(prefs.daysOfWeek)
    ? Array.from(new Set(prefs.daysOfWeek.filter((d) => d >= 0 && d <= 6))).sort()
    : [0, 1, 2, 3, 4, 5, 6];
  const cleanEmergencyUids = Array.isArray(prefs.emergencyContactUids)
    ? Array.from(
        new Set(
          prefs.emergencyContactUids
            .map((x) => String(x || '').trim())
            .filter((x) => x.length > 0 && x.length <= 128)
        )
      ).slice(0, 25)
    : [];
  const clean: UserSleepSchedulePrefs = {
    uid: user.uid,
    enabled: Boolean(prefs.enabled),
    manualActive: Boolean(prefs.manualActive),
    bedtime: isValidTimeHHMM(prefs.bedtime) ? prefs.bedtime : '23:00',
    wakeTime: isValidTimeHHMM(prefs.wakeTime) ? prefs.wakeTime : '06:30',
    repeatDaily: Boolean(prefs.repeatDaily),
    daysOfWeek: (cleanDays.length > 0 ? cleanDays : [0, 1, 2, 3, 4, 5, 6]) as SleepDayOfWeek[],
    quietModeEnabled:
      prefs.quietModeEnabled !== undefined ? Boolean(prefs.quietModeEnabled) : true,
    muteOptionalNotifications:
      prefs.muteOptionalNotifications !== undefined
        ? Boolean(prefs.muteOptionalNotifications)
        : true,
    emergencyContactUids: cleanEmergencyUids,
    timezone: resolveEffectiveTimezone(prefs.timezone || 'auto'),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'user_sleep_prefs', user.uid), {
    ...clean,
    updatedAt: serverTimestamp(),
  });
}

export function subscribeAdminSleepOverride(
  uid: string,
  onUpdate: (ov: AdminUserSleepOverride | null) => void
): () => void {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'admin_sleep_overrides', uid),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as AdminUserSleepOverride) : null);
    },
    () => onUpdate(null)
  );
}

export async function saveAdminSleepOverride(ov: AdminUserSleepOverride): Promise<void> {
  if (!ov.uid.trim()) throw new Error('Target User UID is required.');
  const cleanDays = Array.isArray(ov.daysOfWeek)
    ? Array.from(new Set(ov.daysOfWeek.filter((d) => d >= 0 && d <= 6))).sort()
    : [0, 1, 2, 3, 4, 5, 6];
  const clean: AdminUserSleepOverride = {
    uid: ov.uid.trim(),
    displayName: (ov.displayName || '').slice(0, 80),
    email: (ov.email || '').slice(0, 120),
    mandatory: Boolean(ov.mandatory),
    bedtime: isValidTimeHHMM(ov.bedtime) ? ov.bedtime : '23:00',
    wakeTime: isValidTimeHHMM(ov.wakeTime) ? ov.wakeTime : '06:30',
    repeatDaily: Boolean(ov.repeatDaily),
    daysOfWeek: (cleanDays.length > 0 ? cleanDays : [0, 1, 2, 3, 4, 5, 6]) as SleepDayOfWeek[],
    allowOverride: ov.allowOverride,
    blockChatDuringSleep: ov.blockChatDuringSleep,
    note: (ov.note || '').slice(0, 200),
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'admin_sleep_overrides', clean.uid), {
    ...clean,
    updatedAt: serverTimestamp(),
  });
}

export async function fetchAllAdminSleepOverrides(): Promise<AdminUserSleepOverride[]> {
  const snap = await getDocs(
    query(collection(db, 'admin_sleep_overrides'), orderBy('updatedAtMs', 'desc'), limit(200))
  );
  return snap.docs.map((d) => d.data() as AdminUserSleepOverride);
}

export async function recordSleepModeUserState(params: {
  uid: string;
  isSleeping: boolean;
  displayName?: string;
  email?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== params.uid) return;
  const nowMs = Date.now();
  try {
    await setDoc(
      doc(db, 'sleep_mode_states', params.uid),
      {
        uid: params.uid,
        displayName: (params.displayName || '').slice(0, 80),
        email: (params.email || user.email || '').slice(0, 120),
        isSleeping: Boolean(params.isSleeping),
        ...(params.isSleeping ? { lastSleepStartedMs: nowMs } : { lastWakeUpMs: nowMs }),
        updatedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking stats write
  }
}

export async function fetchAllSleepModeStatesAdmin(): Promise<SleepModeUserState[]> {
  const snap = await getDocs(
    query(collection(db, 'sleep_mode_states'), orderBy('updatedAtMs', 'desc'), limit(250))
  );
  return snap.docs.map((d) => d.data() as SleepModeUserState);
}
