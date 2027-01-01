import React, { useEffect, useMemo, useState } from 'react';
import {
  BellOff,
  CalendarDays,
  CheckCircle2,
  Clock,
  Coffee,
  Globe,
  Loader2,
  Lock,
  Moon,
  PhoneCall,
  Plus,
  Save,
  ShieldCheck,
  Sun,
  Timer,
  Trash2,
} from 'lucide-react';
import type {
  AdminUserScreenTimeOverride,
  AdminUserSleepOverride,
  ScreenTimeGlobalConfig,
  ScreenTimeUsageRecord,
  SleepDayOfWeek,
  SleepModeGlobalConfig,
  UserScreenTimePrefs,
  UserSleepSchedulePrefs,
} from '../types';
import {
  buildWeeklyUsageSeries,
  evaluateScreenTimeStatus,
  formatDurationShort,
  formatMinutesLabel,
  getDetectedTimezone,
  resolveEffectiveScreenTimePolicy,
  resolveEffectiveTimezone,
  saveUserScreenTimePrefs,
  SCREEN_TIME_PRESETS_MIN,
} from '../services/screenTimeService';
import {
  computeSleepDurationMinutes,
  evaluateSleepSchedule,
  formatSleepDurationLabel,
  formatTime12h,
  resolveEffectiveSleepSchedule,
  saveUserSleepSchedulePrefs,
  SLEEP_DAYS_META,
} from '../services/sleepModeService';

export interface WellbeingEmergencyCandidate {
  uid: string;
  name: string;
  avatar?: string;
}

interface WellbeingSettingsPanelProps {
  uid: string;
  screenTimeGlobal: ScreenTimeGlobalConfig;
  screenTimePrefs: UserScreenTimePrefs | null;
  screenTimeAdminOverride: AdminUserScreenTimeOverride | null;
  screenTimeUsageRecord?: ScreenTimeUsageRecord | null;
  usedSecondsToday: number;
  sleepGlobal: SleepModeGlobalConfig;
  sleepPrefs: UserSleepSchedulePrefs | null;
  sleepAdminOverride: AdminUserSleepOverride | null;
  emergencyCandidates?: WellbeingEmergencyCandidate[];
  onToggleManualSleep?: (next: boolean) => Promise<void>;
}

const BREAK_REMINDER_OPTIONS = [0, 15, 30, 45, 60] as const;

export const WellbeingSettingsPanel: React.FC<WellbeingSettingsPanelProps> = ({
  uid,
  screenTimeGlobal,
  screenTimePrefs,
  screenTimeAdminOverride,
  screenTimeUsageRecord,
  usedSecondsToday,
  sleepGlobal,
  sleepPrefs,
  sleepAdminOverride,
  emergencyCandidates = [],
  onToggleManualSleep,
}) => {
  const detectedTz = useMemo(() => getDetectedTimezone(), []);
  const activeTimezone = useMemo(
    () => resolveEffectiveTimezone(screenTimePrefs?.timezone || screenTimeGlobal.timezone),
    [screenTimePrefs?.timezone, screenTimeGlobal.timezone]
  );

  // Screen Time local draft
  const [stEnabled, setStEnabled] = useState(screenTimePrefs?.enabled ?? false);
  const [stLimitMin, setStLimitMin] = useState(
    screenTimePrefs?.dailyLimitMinutes ?? screenTimeGlobal.defaultDailyLimitMinutes
  );
  const [stCustomMode, setStCustomMode] = useState(screenTimePrefs?.customDuration ?? false);
  const [stCustomInput, setStCustomInput] = useState(
    String(screenTimePrefs?.dailyLimitMinutes ?? screenTimeGlobal.defaultDailyLimitMinutes)
  );
  const [stBreakIntervalMin, setStBreakIntervalMin] = useState(
    screenTimePrefs?.breakReminderIntervalMin ?? 30
  );
  const [stSaving, setStSaving] = useState(false);

  // Sleep Mode local draft
  const [slEnabled, setSlEnabled] = useState(sleepPrefs?.enabled ?? false);
  const [slManualActive, setSlManualActive] = useState(sleepPrefs?.manualActive ?? false);
  const [slBedtime, setSlBedtime] = useState(sleepPrefs?.bedtime ?? sleepGlobal.defaultBedtime);
  const [slWakeTime, setSlWakeTime] = useState(sleepPrefs?.wakeTime ?? sleepGlobal.defaultWakeTime);
  const [slRepeatDaily, setSlRepeatDaily] = useState(sleepPrefs?.repeatDaily ?? true);
  const [slDays, setSlDays] = useState<SleepDayOfWeek[]>(
    sleepPrefs?.daysOfWeek?.length ? sleepPrefs.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]
  );
  const [slQuietMode, setSlQuietMode] = useState(
    sleepPrefs?.quietModeEnabled ?? (sleepGlobal.quietModeByDefault !== false)
  );
  const [slMuteOptional, setSlMuteOptional] = useState(
    sleepPrefs?.muteOptionalNotifications ?? (sleepGlobal.quietModeByDefault !== false)
  );
  const [slEmergencyUids, setSlEmergencyUids] = useState<string[]>(
    sleepPrefs?.emergencyContactUids ?? []
  );
  const [emergencyUidInput, setEmergencyUidInput] = useState('');
  const [slSaving, setSlSaving] = useState(false);
  const [manualToggleBusy, setManualToggleBusy] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (screenTimePrefs) {
      setStEnabled(screenTimePrefs.enabled);
      setStLimitMin(screenTimePrefs.dailyLimitMinutes);
      setStCustomMode(screenTimePrefs.customDuration);
      setStCustomInput(String(screenTimePrefs.dailyLimitMinutes));
      setStBreakIntervalMin(screenTimePrefs.breakReminderIntervalMin ?? 0);
    }
  }, [screenTimePrefs]);

  useEffect(() => {
    if (sleepPrefs) {
      setSlEnabled(sleepPrefs.enabled);
      setSlManualActive(Boolean(sleepPrefs.manualActive));
      setSlBedtime(sleepPrefs.bedtime);
      setSlWakeTime(sleepPrefs.wakeTime);
      setSlRepeatDaily(sleepPrefs.repeatDaily);
      setSlDays(sleepPrefs.daysOfWeek?.length ? sleepPrefs.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]);
      setSlQuietMode(sleepPrefs.quietModeEnabled ?? true);
      setSlMuteOptional(sleepPrefs.muteOptionalNotifications ?? true);
      setSlEmergencyUids(
        Array.isArray(sleepPrefs.emergencyContactUids) ? sleepPrefs.emergencyContactUids : []
      );
    }
  }, [sleepPrefs]);

  const effectiveStPolicy = resolveEffectiveScreenTimePolicy(
    screenTimeGlobal,
    screenTimePrefs,
    screenTimeAdminOverride
  );
  const stEval = evaluateScreenTimeStatus(usedSecondsToday, effectiveStPolicy);

  const weeklySeries = useMemo(
    () => buildWeeklyUsageSeries(screenTimeUsageRecord, usedSecondsToday, activeTimezone),
    [screenTimeUsageRecord, usedSecondsToday, activeTimezone]
  );
  const weeklyTotalSeconds = useMemo(
    () => weeklySeries.reduce((sum, p) => sum + p.usedSeconds, 0),
    [weeklySeries]
  );
  const maxDaySeconds = useMemo(
    () => Math.max(60, ...weeklySeries.map((p) => p.usedSeconds), effectiveStPolicy.dailyLimitSeconds),
    [weeklySeries, effectiveStPolicy.dailyLimitSeconds]
  );

  const effectiveSleep = resolveEffectiveSleepSchedule(
    sleepGlobal,
    sleepPrefs,
    sleepAdminOverride
  );
  const sleepEval = evaluateSleepSchedule(effectiveSleep);
  const sleepLockedByAdmin =
    Boolean(sleepAdminOverride?.mandatory) ||
    sleepAdminOverride?.allowOverride === false ||
    !sleepGlobal.allowUserOverride;

  const flash = (msg: string) => {
    setNotice(msg);
    setErr(null);
    window.setTimeout(() => setNotice((c) => (c === msg ? null : c)), 3200);
  };

  const handleSaveScreenTime = async () => {
    if (!uid || effectiveStPolicy.isMandatory) return;
    const minM = screenTimeGlobal.minAllowedMinutes;
    const maxM = screenTimeGlobal.maxAllowedMinutes;
    const parsed = stCustomMode ? Number(stCustomInput) : stLimitMin;
    if (!Number.isFinite(parsed) || parsed < minM || parsed > maxM) {
      setErr(`Please pick a daily limit between ${minM} and ${maxM} minutes.`);
      return;
    }
    setStSaving(true);
    setErr(null);
    try {
      await saveUserScreenTimePrefs({
        uid,
        enabled: stEnabled,
        dailyLimitMinutes: Math.round(parsed),
        customDuration: stCustomMode,
        breakReminderIntervalMin: stBreakIntervalMin,
        timezone: detectedTz,
        updatedAtMs: Date.now(),
      });
      flash('Screen Time & Break Reminder preferences saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save Screen Time settings.');
    } finally {
      setStSaving(false);
    }
  };

  const handleToggleManualSleepNow = async () => {
    if (!uid || effectiveSleep.isMandatory) return;
    const nextManual = !slManualActive;
    setManualToggleBusy(true);
    setErr(null);
    try {
      if (onToggleManualSleep) {
        await onToggleManualSleep(nextManual);
      } else {
        await saveUserSleepSchedulePrefs({
          uid,
          enabled: slEnabled,
          manualActive: nextManual,
          bedtime: slBedtime,
          wakeTime: slWakeTime,
          repeatDaily: slRepeatDaily,
          daysOfWeek: slDays,
          quietModeEnabled: slQuietMode,
          muteOptionalNotifications: slMuteOptional,
          emergencyContactUids: slEmergencyUids,
          timezone: detectedTz,
          updatedAtMs: Date.now(),
        });
      }
      setSlManualActive(nextManual);
      flash(nextManual ? 'Sleep Mode turned ON.' : 'Sleep Mode turned OFF.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to toggle Sleep Mode.');
    } finally {
      setManualToggleBusy(false);
    }
  };

  const handleSaveSleep = async () => {
    if (!uid || sleepLockedByAdmin) return;
    if (!slRepeatDaily && slDays.length === 0) {
      setErr('Select at least one day of the week or turn on Repeat Every Day.');
      return;
    }
    setSlSaving(true);
    setErr(null);
    try {
      await saveUserSleepSchedulePrefs({
        uid,
        enabled: slEnabled,
        manualActive: slManualActive,
        bedtime: slBedtime,
        wakeTime: slWakeTime,
        repeatDaily: slRepeatDaily,
        daysOfWeek: slDays,
        quietModeEnabled: slQuietMode,
        muteOptionalNotifications: slMuteOptional,
        emergencyContactUids: slEmergencyUids,
        timezone: detectedTz,
        updatedAtMs: Date.now(),
      });
      flash('Sleep Mode schedule & Quiet Mode settings saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save Sleep Mode schedule.');
    } finally {
      setSlSaving(false);
    }
  };

  const toggleDay = (day: SleepDayOfWeek) => {
    setSlDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  };

  const toggleEmergencyUid = (targetUid: string) => {
    setSlEmergencyUids((prev) =>
      prev.includes(targetUid) ? prev.filter((u) => u !== targetUid) : [...prev, targetUid]
    );
  };

  const handleAddEmergencyUid = () => {
    const clean = emergencyUidInput.trim();
    if (!clean || clean === uid) return;
    if (!slEmergencyUids.includes(clean)) {
      setSlEmergencyUids((prev) => [...prev, clean]);
    }
    setEmergencyUidInput('');
  };

  const draftSleepDurationMin = computeSleepDurationMinutes(slBedtime, slWakeTime);

  // Daily Usage SVG Progress Ring geometry
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const activePct = effectiveStPolicy.active
    ? Math.max(0, Math.min(100, stEval.progressPct))
    : Math.min(100, Math.round((usedSecondsToday / Math.max(60, stLimitMin * 60)) * 100));
  const strokeDashoffset = ringCircumference - (activePct / 100) * ringCircumference;
  const ringStrokeColor =
    stEval.isExpired && effectiveStPolicy.active
      ? '#F59E0B'
      : stEval.isWarning && effectiveStPolicy.active
        ? '#FBBF24'
        : '#25D366';

  return (
    <div className="p-4 sm:p-5 space-y-5">
      {notice && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 text-xs font-semibold text-[#00A884] dark:text-[#25D366] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {err && (
        <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs font-semibold text-rose-500 dark:text-rose-300">
          {err}
        </div>
      )}

      {/* ============================================================
          SECTION 1: SCREEN TIME PROGRESS RING, WEEKLY CHART & SETTINGS
          ============================================================ */}
      <div className="rounded-2xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#00A884] dark:text-[#25D366] shrink-0">
              <Timer className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                Screen Time &amp; Break Reminders
              </h3>
              <p className="text-[11.5px] text-slate-500 dark:text-[#8696A0] flex items-center gap-1">
                <Globe className="w-3 h-3 text-[#25D366]" />
                <span>Foreground active time · {activeTimezone}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            disabled={effectiveStPolicy.isMandatory}
            aria-checked={effectiveStPolicy.isMandatory ? true : stEnabled}
            onClick={() => setStEnabled((v) => !v)}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${
              effectiveStPolicy.isMandatory || stEnabled
                ? 'bg-[#25D366]'
                : 'bg-slate-300 dark:bg-[#2A3942]'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                effectiveStPolicy.isMandatory || stEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Daily Progress Ring + Today Metrics */}
        <div className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#22303A] p-4 flex flex-col sm:flex-row items-center gap-4">
          <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
            <svg className="w-28 h-28 -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
              <circle
                cx="50"
                cy="50"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="9"
                className="text-slate-200 dark:text-[#202C33]"
              />
              <circle
                cx="50"
                cy="50"
                r={ringRadius}
                fill="none"
                stroke={ringStrokeColor}
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-all duration-700"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-lg font-extrabold text-slate-900 dark:text-[#E9EDEF] tabular-nums">
                {activePct}%
              </span>
              <span className="text-[10px] text-slate-500 dark:text-[#8696A0]">Today</span>
            </div>
          </div>

          <div className="w-full flex-1 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] p-2.5">
              <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">Used Today</p>
              <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums mt-0.5">
                {formatDurationShort(stEval.usedSeconds)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] p-2.5">
              <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">Remaining</p>
              <p className="text-sm font-bold text-[#00A884] dark:text-[#25D366] tabular-nums mt-0.5">
                {effectiveStPolicy.active ? formatDurationShort(stEval.remainingSeconds) : 'Off'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] p-2.5">
              <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">Daily Goal</p>
              <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] tabular-nums mt-0.5">
                {formatMinutesLabel(effectiveStPolicy.dailyLimitMinutes)}
              </p>
            </div>
            <div className="col-span-3 text-[11px] text-slate-500 dark:text-[#8696A0] flex items-center justify-between pt-0.5">
              <span>
                {sleepEval.isSleeping
                  ? 'Paused while Sleep Mode is active'
                  : effectiveStPolicy.active
                    ? 'Healthy Break Reminder active'
                    : 'Goal reminder paused'}
              </span>
              <span className="text-[#25D366] font-semibold">Zero auto-logout</span>
            </div>
          </div>
        </div>

        {/* 7-Day Weekly Usage History Bar Chart */}
        <div className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#22303A] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-[#25D366]" />
              <span>7-Day Screen Time History</span>
            </span>
            <span className="text-[11px] font-mono text-slate-500 dark:text-[#8696A0]">
              Total: {formatDurationShort(weeklyTotalSeconds)} · Avg:{' '}
              {formatDurationShort(Math.round(weeklyTotalSeconds / 7))}/day
            </span>
          </div>

          <div className="grid grid-cols-7 gap-1.5 items-end h-28 pt-2">
            {weeklySeries.map((day) => {
              const barPct = Math.max(
                day.usedSeconds > 0 ? 10 : 4,
                Math.min(100, Math.round((day.usedSeconds / maxDaySeconds) * 100))
              );
              return (
                <div
                  key={day.dateKey}
                  className="flex flex-col items-center justify-end h-full gap-1"
                  title={`${day.dateKey}: ${formatDurationShort(day.usedSeconds)}`}
                >
                  <span className="text-[9.5px] font-mono text-slate-500 dark:text-[#8696A0] tabular-nums">
                    {day.usedMinutes > 0 ? `${day.usedMinutes}m` : '0m'}
                  </span>
                  <div className="w-full max-w-[26px] flex-1 flex items-end justify-center bg-slate-100 dark:bg-[#111B21] rounded-lg overflow-hidden p-0.5">
                    <div
                      className={`w-full rounded-md transition-all duration-500 ${
                        day.isToday
                          ? 'bg-[#25D366]'
                          : day.usedSeconds > 0
                            ? 'bg-[#25D366]/55'
                            : 'bg-slate-300/40 dark:bg-[#22303A]'
                      }`}
                      style={{ height: `${barPct}%` }}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-semibold ${
                      day.isToday
                        ? 'text-[#00A884] dark:text-[#25D366]'
                        : 'text-slate-500 dark:text-[#8696A0]'
                    }`}
                  >
                    {day.dayLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {effectiveStPolicy.isMandatory && (
          <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-400/35 text-[11.5px] text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              Daily reminder goal ({formatMinutesLabel(effectiveStPolicy.dailyLimitMinutes)}) is configured by administrator policy.
            </span>
          </div>
        )}

        {/* Preset Duration Chips */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-[#AEBAC1]">
            Choose Daily Limit
          </p>
          <div className="flex flex-wrap gap-2">
            {SCREEN_TIME_PRESETS_MIN.filter(
              (m) => m >= screenTimeGlobal.minAllowedMinutes && m <= screenTimeGlobal.maxAllowedMinutes
            ).map((mins) => {
              const active = !stCustomMode && stLimitMin === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  disabled={effectiveStPolicy.isMandatory}
                  onClick={() => {
                    setStCustomMode(false);
                    setStLimitMin(mins);
                    setStCustomInput(String(mins));
                  }}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-50 ${
                    active
                      ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                      : 'bg-white dark:bg-[#182229] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1]'
                  }`}
                >
                  {formatMinutesLabel(mins)}
                </button>
              );
            })}

            {screenTimeGlobal.allowCustomDuration && (
              <button
                type="button"
                disabled={effectiveStPolicy.isMandatory}
                onClick={() => setStCustomMode(true)}
                className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-50 ${
                  stCustomMode
                    ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                    : 'bg-white dark:bg-[#182229] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1]'
                }`}
              >
                Custom
              </button>
            )}
          </div>

          {stCustomMode && screenTimeGlobal.allowCustomDuration && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="number"
                disabled={effectiveStPolicy.isMandatory}
                min={screenTimeGlobal.minAllowedMinutes}
                max={screenTimeGlobal.maxAllowedMinutes}
                value={stCustomInput}
                onChange={(e) => setStCustomInput(e.target.value)}
                className="w-28 h-10 px-3 rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#25D366]"
              />
              <span className="text-xs text-slate-500 dark:text-[#8696A0]">
                minutes ({screenTimeGlobal.minAllowedMinutes}–{screenTimeGlobal.maxAllowedMinutes} allowed)
              </span>
            </div>
          )}
        </div>

        {/* Interval Break Reminders */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-[#AEBAC1] flex items-center gap-1.5">
            <Coffee className="w-3.5 h-3.5 text-[#25D366]" />
            <span>Custom Break Reminder Interval</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {BREAK_REMINDER_OPTIONS.map((mins) => {
              const active = stBreakIntervalMin === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setStBreakIntervalMin(mins)}
                  className={`min-h-[34px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                      : 'bg-white dark:bg-[#182229] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1]'
                  }`}
                >
                  {mins === 0 ? 'Off' : `Every ${mins}m`}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-3 py-2 rounded-xl bg-[#25D366]/10 border border-[#25D366]/25 text-[11px] text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#25D366] shrink-0" />
          <span>
            Screen Time tracks only active foreground time, resets at local midnight, and never logs you out or deletes messages.
          </span>
        </div>

        <button
          type="button"
          disabled={effectiveStPolicy.isMandatory || stSaving}
          onClick={() => void handleSaveScreenTime()}
          className="w-full min-h-[42px] rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
        >
          {stSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>Save Screen Time Settings</span>
        </button>
      </div>

      {/* ============================================================
          SECTION 2: SLEEP MODE, QUIET MODE & EMERGENCY CONTACTS
          ============================================================ */}
      <div className="rounded-2xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#22303A] p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-400 shrink-0">
              <Moon className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-2">
                <span>Sleep Mode &amp; Quiet Mode</span>
                {sleepEval.isSleeping && (
                  <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 border border-[#25D366]/35 text-[10px] font-bold text-[#25D366]">
                    ACTIVE NOW
                  </span>
                )}
              </h3>
              <p className="text-[11.5px] text-slate-500 dark:text-[#8696A0]">
                Manual toggle &amp; bedtime schedule · {effectiveSleep.timezone}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            disabled={sleepLockedByAdmin}
            aria-checked={effectiveSleep.isMandatory ? true : slEnabled}
            onClick={() => setSlEnabled((v) => !v)}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${
              effectiveSleep.isMandatory || slEnabled
                ? 'bg-[#25D366]'
                : 'bg-slate-300 dark:bg-[#2A3942]'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                effectiveSleep.isMandatory || slEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Manual Instant Sleep Mode ON / OFF Button */}
        {!effectiveSleep.isMandatory && (
          <div className="p-3.5 rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#22303A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">
                Instant Manual Sleep Mode
              </p>
              <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                {slManualActive
                  ? 'Manual Sleep Mode is currently ON. Quiet Mode pauses optional notifications.'
                  : 'Turn on Sleep Mode anytime without waiting for bedtime.'}
              </p>
            </div>
            <button
              type="button"
              disabled={manualToggleBusy}
              onClick={() => void handleToggleManualSleepNow()}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-all ${
                slManualActive
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-[#111B21] dark:bg-[#0B141A] border border-[#25D366]/50 text-[#25D366] hover:bg-[#25D366]/10'
              }`}
            >
              {manualToggleBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : slManualActive ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
              <span>{slManualActive ? 'Wake Up (Turn OFF)' : 'Sleep Now (Turn ON)'}</span>
            </button>
          </div>
        )}

        {sleepLockedByAdmin && (
          <div className="px-3 py-2 rounded-xl bg-indigo-500/12 border border-indigo-400/30 text-[11.5px] text-indigo-600 dark:text-indigo-200 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              Sleep schedule ({formatTime12h(effectiveSleep.bedtime)} –{' '}
              {formatTime12h(effectiveSleep.wakeTime)}) is managed by your administrator.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#22303A] space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-[#AEBAC1] flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 text-amber-300" />
              <span>Bedtime</span>
            </label>
            <input
              type="time"
              disabled={sleepLockedByAdmin}
              value={slBedtime}
              onChange={(e) => setSlBedtime(e.target.value)}
              className="w-full h-9 px-2 rounded-lg bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#2A3942] text-sm font-mono text-slate-900 dark:text-white"
            />
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#22303A] space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-[#AEBAC1] flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Wake-up Time</span>
            </label>
            <input
              type="time"
              disabled={sleepLockedByAdmin}
              value={slWakeTime}
              onChange={(e) => setSlWakeTime(e.target.value)}
              className="w-full h-9 px-2 rounded-lg bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#2A3942] text-sm font-mono text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-[#25D366]/10 border border-[#25D366]/25">
          <span className="text-slate-600 dark:text-[#AEBAC1] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#25D366]" />
            <span>Scheduled sleep duration</span>
          </span>
          <span className="font-bold text-[#00A884] dark:text-[#25D366] tabular-nums">
            {formatSleepDurationLabel(draftSleepDurationMin)}
          </span>
        </div>

        <div className="space-y-2">
          <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] cursor-pointer">
            <span>Repeat every day</span>
            <input
              type="checkbox"
              disabled={sleepLockedByAdmin}
              checked={slRepeatDaily}
              onChange={(e) => setSlRepeatDaily(e.target.checked)}
              className="accent-[#25D366] w-4 h-4"
            />
          </label>

          {!slRepeatDaily && (
            <div className="grid grid-cols-7 gap-1">
              {SLEEP_DAYS_META.map((day) => {
                const active = slDays.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    disabled={sleepLockedByAdmin}
                    onClick={() => toggleDay(day.id)}
                    className={`min-h-[34px] rounded-lg text-[10.5px] font-bold border transition-colors ${
                      active
                        ? 'bg-[#25D366] border-[#25D366] text-[#0B141A]'
                        : 'bg-white dark:bg-[#182229] border-slate-200 dark:border-[#2A3942] text-slate-500 dark:text-[#8696A0]'
                    }`}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Quiet Mode & Optional Notification Muting */}
        <div className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#22303A] p-3.5 space-y-2.5">
          <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] cursor-pointer">
            <span className="flex items-center gap-2">
              <BellOff className="w-4 h-4 text-[#25D366]" />
              <span>Quiet Mode &amp; Mute Optional Notifications</span>
            </span>
            <input
              type="checkbox"
              checked={slMuteOptional}
              onChange={(e) => {
                setSlMuteOptional(e.target.checked);
                setSlQuietMode(e.target.checked);
              }}
              className="accent-[#25D366] w-4 h-4"
            />
          </label>

          {/* Emergency Contacts Allowlist */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#22303A] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold text-slate-700 dark:text-[#AEBAC1] flex items-center gap-1.5">
                <PhoneCall className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Emergency Contacts (Always Allowed)</span>
              </span>
              <span className="text-[10.5px] font-mono text-[#25D366]">
                {slEmergencyUids.length} selected
              </span>
            </div>

            {emergencyCandidates.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {emergencyCandidates.slice(0, 18).map((c) => {
                  const selected = slEmergencyUids.includes(c.uid);
                  return (
                    <button
                      key={c.uid}
                      type="button"
                      onClick={() => toggleEmergencyUid(c.uid)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                        selected
                          ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                          : 'bg-slate-50 dark:bg-[#111B21] border-slate-200 dark:border-[#2A3942] text-slate-600 dark:text-[#AEBAC1]'
                      }`}
                    >
                      {selected ? '✓ ' : ''}
                      {c.name}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={emergencyUidInput}
                onChange={(e) => setEmergencyUidInput(e.target.value)}
                placeholder="Add emergency contact UID..."
                className="flex-1 h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-[11px] text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={handleAddEmergencyUid}
                className="h-8 px-2.5 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 text-[#25D366] text-[11px] font-bold flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add
              </button>
            </div>

            {slEmergencyUids.some((id) => !emergencyCandidates.some((c) => c.uid === id)) && (
              <div className="flex flex-wrap gap-1">
                {slEmergencyUids
                  .filter((id) => !emergencyCandidates.some((c) => c.uid === id))
                  .map((id) => (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#111B21] border border-[#2A3942] text-[10px] font-mono text-[#AEBAC1]"
                    >
                      {id.slice(0, 12)}
                      <button
                        type="button"
                        onClick={() => toggleEmergencyUid(id)}
                        aria-label={`Remove emergency UID ${id}`}
                        className="text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={sleepLockedByAdmin || slSaving}
          onClick={() => void handleSaveSleep()}
          className="w-full min-h-[42px] rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
        >
          {slSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>Save Sleep Mode Schedule</span>
        </button>
      </div>
    </div>
  );
};
