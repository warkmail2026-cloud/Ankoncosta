import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SCREEN_TIME_GLOBAL_CONFIG,
  DEFAULT_SLEEP_MODE_GLOBAL_CONFIG,
  type AdminUserScreenTimeOverride,
  type AdminUserSleepOverride,
  type ScreenTimeGlobalConfig,
  type ScreenTimeUsageRecord,
  type SleepModeGlobalConfig,
  type UserScreenTimePrefs,
  type UserSleepSchedulePrefs,
} from '../types';
import {
  clearScreenTimeExpiredNotice,
  evaluateScreenTimeStatus,
  fetchScreenTimeUsage,
  flushScreenTimeUsageAtomic,
  getTimezoneDateKey,
  readLocalUsageCache,
  resolveEffectiveScreenTimePolicy,
  resolveEffectiveTimezone,
  setScreenTimeExpiredNotice,
  subscribeAdminScreenTimeOverride,
  subscribeScreenTimeGlobalConfig,
  subscribeUserScreenTimePrefs,
  writeLocalUsageCache,
} from '../services/screenTimeService';
import {
  evaluateSleepSchedule,
  recordSleepModeUserState,
  resolveEffectiveSleepSchedule,
  saveUserSleepSchedulePrefs,
  shouldSuppressNotificationForSleep,
  subscribeAdminSleepOverride,
  subscribeSleepModeGlobalConfig,
  subscribeUserSleepSchedulePrefs,
} from '../services/sleepModeService';

interface UseDigitalWellbeingParams {
  uid: string | null;
  displayName?: string;
  email?: string;
  isAuthenticated: boolean;
  isAdminSurface: boolean;
  isAdminUser: boolean;
  /** Kept optional for API compatibility — Screen Time NEVER auto-logs users out. */
  onAutoLogout?: () => Promise<void> | void;
}

export function useDigitalWellbeing({
  uid,
  displayName,
  email,
  isAuthenticated,
  isAdminSurface,
  isAdminUser,
}: UseDigitalWellbeingParams) {
  const [stGlobal, setStGlobal] = useState<ScreenTimeGlobalConfig>(DEFAULT_SCREEN_TIME_GLOBAL_CONFIG);
  const [stPrefs, setStPrefs] = useState<UserScreenTimePrefs | null>(null);
  const [stAdminOverride, setStAdminOverride] = useState<AdminUserScreenTimeOverride | null>(null);
  const [stUsageRecord, setStUsageRecord] = useState<ScreenTimeUsageRecord | null>(null);

  const [slGlobal, setSlGlobal] = useState<SleepModeGlobalConfig>(DEFAULT_SLEEP_MODE_GLOBAL_CONFIG);
  const [slPrefs, setSlPrefs] = useState<UserSleepSchedulePrefs | null>(null);
  const [slAdminOverride, setSlAdminOverride] = useState<AdminUserSleepOverride | null>(null);

  const [usedSeconds, setUsedSeconds] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [warningDismissed, setWarningDismissed] = useState(false);
  const [expiredDismissed, setExpiredDismissed] = useState(false);
  const [intervalBreakOpen, setIntervalBreakOpen] = useState(false);
  const [wakeBannerOpen, setWakeBannerOpen] = useState(false);
  const [allowSleepSettingsJump, setAllowSleepSettingsJump] = useState(false);

  const activeTimezone = useMemo(
    () => resolveEffectiveTimezone(stPrefs?.timezone || stGlobal.timezone),
    [stPrefs?.timezone, stGlobal.timezone]
  );

  const pendingDeltaRef = useRef(0);
  const lastFlushMsRef = useRef(Date.now());
  const dateKeyRef = useRef(getTimezoneDateKey(Date.now(), activeTimezone));
  const prevSleepingRef = useRef<boolean | null>(null);
  const isForegroundRef = useRef(
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );
  const breakRecordedForDayRef = useRef(false);
  const lastIntervalReminderSecRef = useRef(0);
  const lastLocalSaveRef = useRef(0);
  const flushUsageNowRef = useRef<(expired?: boolean) => Promise<void>>(async () => {});

  // Clear legacy login expired banner on auth transitions (non-destructive policy)
  useEffect(() => {
    if (!isAuthenticated) {
      breakRecordedForDayRef.current = false;
      setExpiredDismissed(false);
      setIntervalBreakOpen(false);
      clearScreenTimeExpiredNotice();
    }
  }, [isAuthenticated]);

  // Subscribe to global configs + user prefs + admin overrides only when signed in
  useEffect(() => {
    if (!isAuthenticated || !uid) {
      setStPrefs(null);
      setStAdminOverride(null);
      setStUsageRecord(null);
      setSlPrefs(null);
      setSlAdminOverride(null);
      return;
    }

    const unsubs = [
      subscribeScreenTimeGlobalConfig(setStGlobal),
      subscribeUserScreenTimePrefs(uid, setStPrefs),
      subscribeAdminScreenTimeOverride(uid, setStAdminOverride),
      subscribeSleepModeGlobalConfig(setSlGlobal),
      subscribeUserSleepSchedulePrefs(uid, setSlPrefs),
      subscribeAdminSleepOverride(uid, setSlAdminOverride),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isAuthenticated, uid]);

  // Hydrate today's usage + 7-day weekly history from Firestore + anti-reset local cache on mount/auth
  useEffect(() => {
    if (!isAuthenticated || !uid) return;
    let cancelled = false;
    const today = getTimezoneDateKey(Date.now(), activeTimezone);
    dateKeyRef.current = today;

    const cached = readLocalUsageCache(uid, today);
    setUsedSeconds(cached);
    lastIntervalReminderSecRef.current = cached;

    void fetchScreenTimeUsage(uid, today).then((rec) => {
      if (cancelled) return;
      if (rec) {
        setStUsageRecord(rec);
        const recentReset = rec.lastResetAtMs && Date.now() - rec.lastResetAtMs < 60_000;
        const resolved = recentReset ? rec.usedSeconds : Math.max(rec.usedSeconds, cached);
        setUsedSeconds(resolved);
        lastIntervalReminderSecRef.current = resolved;
        writeLocalUsageCache(uid, today, resolved);
      }
    });

    // Record session start asynchronously (single write)
    void flushScreenTimeUsageAtomic({
      uid,
      dateKey: today,
      deltaSeconds: 0,
      displayName,
      email,
      incrementSession: true,
    }).then((rec) => {
      if (!cancelled && rec) {
        setStUsageRecord(rec);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, uid, activeTimezone]);

  const effectiveStPolicy = useMemo(
    () => resolveEffectiveScreenTimePolicy(stGlobal, stPrefs, stAdminOverride),
    [stGlobal, stPrefs, stAdminOverride]
  );

  const effectiveSleepSchedule = useMemo(
    () => resolveEffectiveSleepSchedule(slGlobal, slPrefs, slAdminOverride),
    [slGlobal, slPrefs, slAdminOverride]
  );

  const sleepEval = useMemo(
    () => evaluateSleepSchedule(effectiveSleepSchedule, nowMs),
    [effectiveSleepSchedule, nowMs]
  );

  const stEval = useMemo(
    () => evaluateScreenTimeStatus(usedSeconds, effectiveStPolicy),
    [usedSeconds, effectiveStPolicy]
  );

  const flushUsageNow = useCallback(
    async (expired = false) => {
      if (!isAuthenticated || !uid) return;
      const delta = pendingDeltaRef.current;
      if (delta <= 0 && !expired) return;
      pendingDeltaRef.current = 0;
      lastFlushMsRef.current = Date.now();
      const today = getTimezoneDateKey(Date.now(), activeTimezone);
      const updated = await flushScreenTimeUsageAtomic({
        uid,
        dateKey: today,
        deltaSeconds: delta,
        displayName,
        email,
        expired,
      });
      if (updated) {
        setStUsageRecord(updated);
        setUsedSeconds((cur) => Math.max(cur, updated.usedSeconds));
      }
    },
    [isAuthenticated, uid, activeTimezone, displayName, email]
  );
  flushUsageNowRef.current = flushUsageNow;

  // Foreground/background lifecycle tracking (pauses cleanly when backgrounded/screen off)
  useEffect(() => {
    if (!isAuthenticated || !uid) return;

    const handleVisibilityOrFocus = () => {
      const visible = document.visibilityState === 'visible';
      isForegroundRef.current = visible;
      setNowMs(Date.now());
      if (!visible) {
        void flushUsageNow(false);
      }
    };

    const handlePageHide = () => {
      isForegroundRef.current = false;
      void flushUsageNow(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('blur', handleVisibilityOrFocus);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('blur', handleVisibilityOrFocus);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
    };
  }, [isAuthenticated, uid, flushUsageNow]);

  // Lightweight 1s foreground ticker (NO per-second Firestore writes!)
  useEffect(() => {
    if (!isAuthenticated || !uid) return;
    const interval = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);

      // Local midnight rollover detection in resolved timezone
      const curKey = getTimezoneDateKey(t, activeTimezone);
      if (curKey !== dateKeyRef.current) {
        const previousKey = dateKeyRef.current;
        dateKeyRef.current = curKey;
        pendingDeltaRef.current = 0;
        setUsedSeconds((prevSec) => {
          setStUsageRecord((prevRec) => {
            const nextWeekly = { ...(prevRec?.weeklyUsage || {}) };
            if (previousKey && prevSec > 0) {
              nextWeekly[previousKey] = Math.max(Number(nextWeekly[previousKey] || 0), prevSec);
            }
            nextWeekly[curKey] = 0;
            return prevRec
              ? { ...prevRec, dateKey: curKey, usedSeconds: 0, weeklyUsage: nextWeekly }
              : null;
          });
          return 0;
        });
        writeLocalUsageCache(uid, curKey, 0);
        setWarningDismissed(false);
        setExpiredDismissed(false);
        setIntervalBreakOpen(false);
        lastIntervalReminderSecRef.current = 0;
        breakRecordedForDayRef.current = false;
        clearScreenTimeExpiredNotice();
        return;
      }

      // Pause Screen Time counting when backgrounded or while Sleep Mode is active
      if (!isForegroundRef.current) return;
      if (isAdminSurface && isAdminUser) return;
      if (sleepEval.isSleeping) return;

      pendingDeltaRef.current += 1;
      setUsedSeconds((prev) => {
        const next = prev + 1;
        if (t - lastLocalSaveRef.current >= 5000) {
          lastLocalSaveRef.current = t;
          writeLocalUsageCache(uid, curKey, next);
        }

        // Custom interval break reminder check
        const breakMin = Number(stPrefs?.breakReminderIntervalMin || 0);
        if (breakMin > 0 && next - lastIntervalReminderSecRef.current >= breakMin * 60) {
          lastIntervalReminderSecRef.current = next;
          setIntervalBreakOpen(true);
        }

        return next;
      });

      const flushMs = Math.max(30, stGlobal.flushIntervalSec || 60) * 1000;
      if (t - lastFlushMsRef.current >= flushMs) {
        void flushUsageNow(false);
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    isAuthenticated,
    uid,
    activeTimezone,
    stGlobal.flushIntervalSec,
    stPrefs?.breakReminderIntervalMin,
    sleepEval.isSleeping,
    isAdminSurface,
    isAdminUser,
    flushUsageNow,
  ]);

  // Track Sleep Mode transitions (bedtime entry & wake-up restoration)
  useEffect(() => {
    if (!isAuthenticated || !uid) {
      prevSleepingRef.current = null;
      return;
    }
    const cur = sleepEval.isSleeping;
    const prev = prevSleepingRef.current;
    prevSleepingRef.current = cur;

    if (prev !== null && prev !== cur) {
      void recordSleepModeUserState({ uid, isSleeping: cur, displayName, email });
      if (cur) {
        setAllowSleepSettingsJump(false);
        void flushUsageNow(false);
      } else {
        setAllowSleepSettingsJump(false);
        if (slGlobal.notifyOnWakeUp) {
          setWakeBannerOpen(true);
        }
      }
    }
  }, [isAuthenticated, uid, sleepEval.isSleeping, slGlobal.notifyOnWakeUp, flushUsageNow, displayName, email]);

  // Non-destructive Screen Time Break Reminder when daily limit reached (NEVER logs user out!)
  const shouldLockForScreenTime =
    isAuthenticated &&
    !isAdminSurface &&
    effectiveStPolicy.active &&
    stEval.isExpired &&
    !expiredDismissed &&
    !sleepEval.isSleeping;

  useEffect(() => {
    if (!shouldLockForScreenTime) return;
    if (breakRecordedForDayRef.current) return;
    breakRecordedForDayRef.current = true;
    setScreenTimeExpiredNotice({
      title: stGlobal.expiredTitle,
      message: stGlobal.expiredMessage,
      dateKey: dateKeyRef.current,
      limitMinutes: effectiveStPolicy.dailyLimitMinutes,
    });
    void flushUsageNowRef.current(true);
  }, [
    shouldLockForScreenTime,
    effectiveStPolicy.dailyLimitMinutes,
    stGlobal.expiredTitle,
    stGlobal.expiredMessage,
  ]);

  const toggleManualSleepMode = useCallback(
    async (nextActive: boolean) => {
      if (!uid || effectiveSleepSchedule.isMandatory) return;
      const base: UserSleepSchedulePrefs = slPrefs
        ? {
            ...slPrefs,
            manualActive: nextActive,
            updatedAtMs: Date.now(),
          }
        : {
            uid,
            enabled: false,
            manualActive: nextActive,
            bedtime: slGlobal.defaultBedtime,
            wakeTime: slGlobal.defaultWakeTime,
            repeatDaily: true,
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            quietModeEnabled: slGlobal.quietModeByDefault !== false,
            muteOptionalNotifications: slGlobal.quietModeByDefault !== false,
            emergencyContactUids: [],
            timezone: activeTimezone,
            updatedAtMs: Date.now(),
          };
      // Optimistically reflect immediately
      setSlPrefs(base);
      if (!nextActive) {
        setAllowSleepSettingsJump(false);
      }
      await saveUserSleepSchedulePrefs(base);
    },
    [uid, effectiveSleepSchedule.isMandatory, slPrefs, slGlobal, activeTimezone]
  );

  const shouldMuteNotificationForSender = useCallback(
    (senderUid?: string) =>
      shouldSuppressNotificationForSleep({
        isSleeping: sleepEval.isSleeping,
        muteOptionalNotifications: effectiveSleepSchedule.muteOptionalNotifications,
        emergencyContactUids: effectiveSleepSchedule.emergencyContactUids,
        senderUid,
      }),
    [
      sleepEval.isSleeping,
      effectiveSleepSchedule.muteOptionalNotifications,
      effectiveSleepSchedule.emergencyContactUids,
    ]
  );

  const shouldShowSleepOverlay =
    isAuthenticated &&
    !isAdminSurface &&
    sleepEval.isSleeping &&
    effectiveSleepSchedule.blockChatDuringSleep &&
    !allowSleepSettingsJump;

  const shouldShowWarningBanner =
    isAuthenticated &&
    !isAdminSurface &&
    !sleepEval.isSleeping &&
    ((effectiveStPolicy.active && stEval.isWarning && !warningDismissed) || intervalBreakOpen);

  return {
    screenTimeGlobal: stGlobal,
    screenTimePrefs: stPrefs,
    screenTimeAdminOverride: stAdminOverride,
    screenTimeUsageRecord: stUsageRecord,
    screenTimePolicy: effectiveStPolicy,
    screenTimeEval: stEval,
    screenTimeUsedSeconds: usedSeconds,
    activeTimezone,
    sleepGlobal: slGlobal,
    sleepPrefs: slPrefs,
    sleepAdminOverride: slAdminOverride,
    sleepSchedule: effectiveSleepSchedule,
    sleepEval,
    shouldShowSleepOverlay,
    shouldShowWarningBanner,
    intervalBreakOpen,
    shouldLockForScreenTime,
    logoutCountdown: undefined as number | undefined,
    wakeBannerOpen,
    loginExpiredBanner: null as { title: string; message: string } | null,
    dismissWarning: () => {
      setWarningDismissed(true);
      setIntervalBreakOpen(false);
    },
    dismissExpiredIfAllowed: () => setExpiredDismissed(true),
    dismissWakeBanner: () => setWakeBannerOpen(false),
    dismissLoginExpiredBanner: () => clearScreenTimeExpiredNotice(),
    allowJumpToSleepSettings: () => setAllowSleepSettingsJump(true),
    toggleManualSleepMode,
    shouldMuteNotificationForSender,
    triggerManualExpiredLogout: async () => {
      setExpiredDismissed(true);
    },
  };
}
