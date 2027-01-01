import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  Moon,
  RefreshCw,
  Save,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import {
  DEFAULT_SLEEP_MODE_GLOBAL_CONFIG,
  type AdminUserSleepOverride,
  type SleepDayOfWeek,
  type SleepModeGlobalConfig,
  type SleepModeUserState,
} from '../types';
import {
  computeSleepDurationMinutes,
  fetchAllAdminSleepOverrides,
  fetchAllSleepModeStatesAdmin,
  formatSleepDurationLabel,
  formatTime12h,
  saveAdminSleepOverride,
  saveSleepModeGlobalConfigAdmin,
  SLEEP_DAYS_META,
  subscribeSleepModeGlobalConfig,
} from '../services/sleepModeService';

interface SleepModeAdminPanelProps {
  onAuditLog?: (action: string, target: string, summary: string) => void;
}

export const SleepModeAdminPanel: React.FC<SleepModeAdminPanelProps> = ({ onAuditLog }) => {
  const [config, setConfig] = useState<SleepModeGlobalConfig>(DEFAULT_SLEEP_MODE_GLOBAL_CONFIG);
  const [overrides, setOverrides] = useState<AdminUserSleepOverride[]>([]);
  const [states, setStates] = useState<SleepModeUserState[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [newUid, setNewUid] = useState('');
  const [newName, setNewName] = useState('');
  const [newBedtime, setNewBedtime] = useState('23:00');
  const [newWakeTime, setNewWakeTime] = useState('06:30');
  const [newMandatory, setNewMandatory] = useState(true);
  const [newRepeatDaily, setNewRepeatDaily] = useState(true);
  const [newDays, setNewDays] = useState<SleepDayOfWeek[]>([0, 1, 2, 3, 4, 5, 6]);
  const [busyUid, setBusyUid] = useState('');

  const flash = (msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((c) => (c === msg ? null : c)), 3200);
  };

  const loadAux = useCallback(async () => {
    try {
      const [ov, st] = await Promise.all([
        fetchAllAdminSleepOverrides().catch(() => []),
        fetchAllSleepModeStatesAdmin().catch(() => []),
      ]);
      setOverrides(ov);
      setStates(st);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeSleepModeGlobalConfig((cfg) => {
      setConfig(cfg);
      setLoading(false);
    });
    void loadAux();
    return () => unsub();
  }, [loadAux]);

  const handleSaveGlobal = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await saveSleepModeGlobalConfigAdmin(config);
      setConfig(saved);
      flash('Sleep Mode settings saved & published live!');
      onAuditLog?.(
        'save_sleep_mode_config',
        'app_config/sleep_mode_config',
        `enabled=${saved.enabled}, ${saved.defaultBedtime}-${saved.defaultWakeTime}, blockChat=${saved.blockChatDuringSleep}, allowOverride=${saved.allowUserOverride}`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save Sleep Mode settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddOverride = async () => {
    if (!newUid.trim()) {
      setError('Enter a target User UID.');
      return;
    }
    setBusyUid(newUid.trim());
    setError(null);
    try {
      const ov: AdminUserSleepOverride = {
        uid: newUid.trim(),
        displayName: newName.trim() || undefined,
        mandatory: newMandatory,
        bedtime: newBedtime,
        wakeTime: newWakeTime,
        repeatDaily: newRepeatDaily,
        daysOfWeek: newDays,
        allowOverride: !newMandatory,
        blockChatDuringSleep: config.blockChatDuringSleep,
        updatedAtMs: Date.now(),
      };
      await saveAdminSleepOverride(ov);
      setOverrides((prev) => {
        const exists = prev.some((x) => x.uid === ov.uid);
        return exists ? prev.map((x) => (x.uid === ov.uid ? ov : x)) : [ov, ...prev];
      });
      onAuditLog?.(
        'set_user_sleep_override',
        ov.uid,
        `mandatory=${ov.mandatory}, ${ov.bedtime}-${ov.wakeTime}`
      );
      setNewUid('');
      setNewName('');
      flash(`Saved Sleep Mode schedule for ${ov.displayName || ov.uid}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save user sleep override.');
    } finally {
      setBusyUid('');
    }
  };

  const toggleDay = (d: SleepDayOfWeek) => {
    setNewDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  const mergedUsers = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string;
        displayName: string;
        email: string;
        override?: AdminUserSleepOverride;
        state?: SleepModeUserState;
      }
    >();
    overrides.forEach((ov) => {
      map.set(ov.uid, {
        uid: ov.uid,
        displayName: ov.displayName || ov.email || ov.uid.slice(0, 8),
        email: ov.email || '',
        override: ov,
      });
    });
    states.forEach((st) => {
      const existing = map.get(st.uid);
      map.set(st.uid, {
        uid: st.uid,
        displayName: existing?.displayName || st.displayName || st.email || st.uid.slice(0, 8),
        email: existing?.email || st.email || '',
        override: existing?.override,
        state: st,
      });
    });
    const list = Array.from(map.values());
    const q = userSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.uid.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
    );
  }, [overrides, states, userSearch]);

  const kpis = useMemo(() => {
    const currentlySleeping = states.filter((s) => s.isSleeping).length;
    const mandatorySchedules = overrides.filter((o) => o.mandatory).length;
    return {
      currentlySleeping,
      trackedUsers: states.length,
      mandatorySchedules,
      defaultDur: formatSleepDurationLabel(
        computeSleepDurationMinutes(config.defaultBedtime, config.defaultWakeTime)
      ),
    };
  }, [states, overrides, config.defaultBedtime, config.defaultWakeTime]);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#AEBAC1]">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
        <span>Loading Sleep Mode Control Center...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#22303A]">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shrink-0">
            <Moon className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#E9EDEF] flex items-center gap-2">
              <span>Sleep Mode Control Center</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  config.enabled ? 'bg-indigo-500/20 text-indigo-300' : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {config.enabled ? 'LIVE' : 'OFF'}
              </span>
            </h2>
            <p className="text-xs text-[#8696A0]">
              Timezone-aware bedtime scheduling ({config.timezone}), Screen Time pause priority &amp; wake-up alerts
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAux()}
            className="min-h-[38px] px-3 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveGlobal()}
            className="min-h-[38px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Sleep Policy</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 text-xs font-semibold text-[#25D366] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs font-semibold text-rose-300">
          {error}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          { label: 'Sleeping Now', val: kpis.currentlySleeping, tone: 'text-indigo-300' },
          { label: 'Tracked Users', val: kpis.trackedUsers, tone: 'text-sky-300' },
          { label: 'Mandatory Schedules', val: kpis.mandatorySchedules, tone: 'text-amber-300' },
          { label: 'Default Duration', val: kpis.defaultDur, tone: 'text-[#25D366]' },
        ].map((k) => (
          <div key={k.label} className="p-3.5 rounded-xl bg-[#182229] border border-[#22303A]">
            <p className="text-[11px] text-[#8696A0]">{k.label}</p>
            <p className={`text-xl font-bold tabular-nums mt-1 ${k.tone}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* Global Settings + Live Preview Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-[#182229] border border-[#22303A] p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              { label: 'Enable Sleep Mode Globally', key: 'enabled' as const, val: config.enabled },
              { label: 'Allow Users to Customize Schedule', key: 'allowUserOverride' as const, val: config.allowUserOverride },
              { label: 'Show Sleep Overlay During Sleep', key: 'blockChatDuringSleep' as const, val: config.blockChatDuringSleep },
              { label: 'Quiet Mode Mute by Default', key: 'quietModeByDefault' as const, val: config.quietModeByDefault !== false },
              { label: 'Allow Emergency Contacts Bypass', key: 'allowEmergencyContacts' as const, val: config.allowEmergencyContacts !== false },
              { label: 'Notify on Bedtime', key: 'notifyOnBedtime' as const, val: config.notifyOnBedtime },
              { label: 'Welcome-Back Wake-up Notice', key: 'notifyOnWakeUp' as const, val: config.notifyOnWakeUp },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] cursor-pointer"
              >
                <span className="text-xs font-semibold text-[#E9EDEF]">{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.val}
                  onChange={(e) => setConfig((p) => ({ ...p, [item.key]: e.target.checked }))}
                  className="accent-indigo-500 w-4 h-4 shrink-0"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-1">
              <label className="text-[11px] font-semibold text-[#AEBAC1] flex items-center gap-1">
                <Moon className="w-3 h-3 text-amber-200" /> Default Bedtime
              </label>
              <input
                type="time"
                value={config.defaultBedtime}
                onChange={(e) => setConfig((p) => ({ ...p, defaultBedtime: e.target.value }))}
                className="w-full h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-white"
              />
            </div>
            <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-1">
              <label className="text-[11px] font-semibold text-[#AEBAC1] flex items-center gap-1">
                <Sun className="w-3 h-3 text-[#25D366]" /> Default Wake-up
              </label>
              <input
                type="time"
                value={config.defaultWakeTime}
                onChange={(e) => setConfig((p) => ({ ...p, defaultWakeTime: e.target.value }))}
                className="w-full h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-white"
              />
            </div>
            <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-1 col-span-2 sm:col-span-1">
              <label className="text-[11px] font-semibold text-[#AEBAC1]">Timezone</label>
              <input
                type="text"
                value={config.timezone}
                onChange={(e) => setConfig((p) => ({ ...p, timezone: e.target.value }))}
                className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-white"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#AEBAC1]">Sleep Screen Title</label>
              <input
                type="text"
                value={config.sleepTitle}
                onChange={(e) => setConfig((p) => ({ ...p, sleepTitle: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#AEBAC1]">Good Night Message</label>
              <textarea
                rows={2}
                value={config.goodNightMessage}
                onChange={(e) => setConfig((p) => ({ ...p, goodNightMessage: e.target.value }))}
                className="w-full p-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#AEBAC1]">Welcome-Back Wake-up Message</label>
              <input
                type="text"
                value={config.wakeUpMessage}
                onChange={(e) => setConfig((p) => ({ ...p, wakeUpMessage: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
              />
            </div>
          </div>
        </div>

        {/* Live Sleep Screen Mini Preview */}
        <div className="rounded-2xl bg-gradient-to-b from-[#040914] via-[#081224] to-[#0B141A] border border-indigo-400/25 p-5 flex flex-col items-center justify-center text-center space-y-3 min-h-[260px]">
          <Moon className="w-12 h-12 text-amber-200 drop-shadow-[0_0_14px_rgba(253,230,138,0.6)] animate-pulse" />
          <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
            Live Sleep Screen Preview
          </p>
          <h4 className="text-lg font-bold text-white">{config.sleepTitle || 'Good Night'}</h4>
          <p className="text-xs text-slate-300 leading-relaxed max-w-xs">{config.goodNightMessage}</p>
          <div className="flex items-center gap-3 text-[11px] font-mono text-indigo-200 pt-1">
            <span>🌙 {formatTime12h(config.defaultBedtime)}</span>
            <span>→</span>
            <span>☀️ {formatTime12h(config.defaultWakeTime)}</span>
          </div>
        </div>
      </div>

      {/* Individual & Mandatory User Schedules */}
      <div className="rounded-2xl bg-[#182229] border border-[#22303A] p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
          <Users className="w-4 h-4 text-indigo-300" />
          <span>Individual &amp; Mandatory Sleep Schedules</span>
        </h3>

        <div className="p-3 rounded-xl bg-[#0B141A]/75 border border-[#22303A] space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <input
              type="text"
              placeholder="User UID *"
              value={newUid}
              onChange={(e) => setNewUid(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
            />
            <input
              type="text"
              placeholder="Display Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white"
            />
            <input
              type="time"
              value={newBedtime}
              onChange={(e) => setNewBedtime(e.target.value)}
              className="h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-white"
            />
            <input
              type="time"
              value={newWakeTime}
              onChange={(e) => setNewWakeTime(e.target.value)}
              className="h-9 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-white"
            />
            <button
              type="button"
              onClick={() => setNewMandatory((v) => !v)}
              className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 ${
                newMandatory
                  ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                  : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
              }`}
            >
              <Lock className="w-3 h-3" /> {newMandatory ? 'Mandatory' : 'Optional'}
            </button>
            <button
              type="button"
              disabled={busyUid === newUid.trim()}
              onClick={() => void handleAddOverride()}
              className="h-9 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold"
            >
              Assign
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-[#AEBAC1] cursor-pointer">
              <input
                type="checkbox"
                checked={newRepeatDaily}
                onChange={(e) => setNewRepeatDaily(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>Repeat daily</span>
            </label>
            {!newRepeatDaily &&
              SLEEP_DAYS_META.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => toggleDay(d.id)}
                  className={`px-2 py-1 rounded text-[10px] font-bold border ${
                    newDays.includes(d.id)
                      ? 'bg-indigo-500 border-indigo-400 text-white'
                      : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                  }`}
                >
                  {d.short}
                </button>
              ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            placeholder="Search user UID, name, or email..."
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#0B141A] border border-[#22303A] text-xs text-white"
          />
        </div>

        {mergedUsers.length === 0 ? (
          <p className="text-xs text-[#8696A0] py-4 text-center">No sleep schedule records yet.</p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {mergedUsers.map((u) => (
              <div
                key={u.uid}
                className="p-3 rounded-xl bg-[#0B141A]/75 border border-[#22303A] flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#E9EDEF] truncate">
                    {u.displayName}
                    {u.state?.isSleeping && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px]">
                        SLEEPING
                      </span>
                    )}
                    {u.override?.mandatory && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">
                        MANDATORY {formatTime12h(u.override.bedtime)}–{formatTime12h(u.override.wakeTime)}
                      </span>
                    )}
                  </p>
                  <p className="text-[10.5px] font-mono text-[#8696A0] truncate">
                    {u.uid} {u.email ? `· ${u.email}` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
