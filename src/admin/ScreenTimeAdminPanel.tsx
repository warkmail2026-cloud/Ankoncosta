import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Timer,
  Users,
} from 'lucide-react';
import {
  DEFAULT_SCREEN_TIME_GLOBAL_CONFIG,
  type AdminUserScreenTimeOverride,
  type ScreenTimeGlobalConfig,
  type ScreenTimeUsageRecord,
} from '../types';
import {
  adminResetUserScreenTimeUsage,
  fetchAllAdminScreenTimeOverrides,
  fetchAllScreenTimeUsageAdmin,
  formatDurationShort,
  formatMinutesLabel,
  getTimezoneDateKey,
  saveAdminScreenTimeOverride,
  saveScreenTimeGlobalConfigAdmin,
  subscribeScreenTimeGlobalConfig,
} from '../services/screenTimeService';

interface ScreenTimeAdminPanelProps {
  onAuditLog?: (action: string, target: string, summary: string) => void;
}

export const ScreenTimeAdminPanel: React.FC<ScreenTimeAdminPanelProps> = ({ onAuditLog }) => {
  const [config, setConfig] = useState<ScreenTimeGlobalConfig>(DEFAULT_SCREEN_TIME_GLOBAL_CONFIG);
  const [overrides, setOverrides] = useState<AdminUserScreenTimeOverride[]>([]);
  const [usageList, setUsageList] = useState<ScreenTimeUsageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [newUid, setNewUid] = useState('');
  const [newName, setNewName] = useState('');
  const [newLimitMin, setNewLimitMin] = useState(60);
  const [newMandatory, setNewMandatory] = useState(true);
  const [newAutoLogout, setNewAutoLogout] = useState(false);
  const [busyUid, setBusyUid] = useState('');
  const [confirmResetUid, setConfirmResetUid] = useState<string | null>(null);

  const flash = (msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((c) => (c === msg ? null : c)), 3200);
  };

  const loadAux = useCallback(async () => {
    try {
      const [ov, usage] = await Promise.all([
        fetchAllAdminScreenTimeOverrides().catch(() => []),
        fetchAllScreenTimeUsageAdmin().catch(() => []),
      ]);
      setOverrides(ov);
      setUsageList(usage);
    } catch {
      // ignore non-fatal read error
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeScreenTimeGlobalConfig((cfg) => {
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
      const saved = await saveScreenTimeGlobalConfigAdmin(config);
      setConfig(saved);
      flash('Screen Time policy saved & published live!');
      onAuditLog?.(
        'save_screen_time_config',
        'app_config/screen_time_config',
        `enabled=${saved.enabled}, default=${saved.defaultDailyLimitMinutes}m, autoLogout=${saved.autoLogoutEnabled}, warn=${saved.warningBeforeMinutes}m`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save Screen Time config.');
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
      const ov: AdminUserScreenTimeOverride = {
        uid: newUid.trim(),
        displayName: newName.trim() || undefined,
        mandatory: newMandatory,
        dailyLimitMinutes: Math.max(5, Math.min(1440, Math.round(newLimitMin))),
        autoLogoutEnabled: newAutoLogout,
        updatedAtMs: Date.now(),
      };
      await saveAdminScreenTimeOverride(ov);
      setOverrides((prev) => {
        const exists = prev.some((x) => x.uid === ov.uid);
        return exists ? prev.map((x) => (x.uid === ov.uid ? ov : x)) : [ov, ...prev];
      });
      onAuditLog?.(
        'set_user_screen_time_override',
        ov.uid,
        `mandatory=${ov.mandatory}, limit=${ov.dailyLimitMinutes}m, autoLogout=${ov.autoLogoutEnabled}`
      );
      setNewUid('');
      setNewName('');
      flash(`Saved Screen Time policy for ${ov.displayName || ov.uid}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save user override.');
    } finally {
      setBusyUid('');
    }
  };

  const handleResetUsage = async (uid: string, label?: string) => {
    setBusyUid(uid);
    try {
      await adminResetUserScreenTimeUsage(uid, config.timezone);
      setUsageList((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, usedSeconds: 0, expiredAtMs: 0 } : u))
      );
      setConfirmResetUid(null);
      flash(`Reset daily screen time usage for ${label || uid}.`);
      onAuditLog?.('reset_user_screen_time_usage', uid, `Reset today's screen time to 0s`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to reset usage.');
    } finally {
      setBusyUid('');
    }
  };

  const todayKey = getTimezoneDateKey(Date.now(), config.timezone);

  const mergedUsers = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string;
        displayName: string;
        email: string;
        override?: AdminUserScreenTimeOverride;
        usage?: ScreenTimeUsageRecord;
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
    usageList.forEach((u) => {
      const existing = map.get(u.uid);
      map.set(u.uid, {
        uid: u.uid,
        displayName: existing?.displayName || u.displayName || u.email || u.uid.slice(0, 8),
        email: existing?.email || u.email || '',
        override: existing?.override,
        usage: u,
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
  }, [overrides, usageList, userSearch]);

  const kpis = useMemo(() => {
    let totalUsedSecToday = 0;
    let activeToday = 0;
    let expiredToday = 0;
    usageList.forEach((u) => {
      if (u.dateKey === todayKey) {
        totalUsedSecToday += Math.max(0, u.usedSeconds || 0);
        if (u.usedSeconds > 0) activeToday += 1;
        if (u.expiredAtMs && u.expiredAtMs > 0) expiredToday += 1;
      }
    });
    const mandatoryCount = overrides.filter((o) => o.mandatory).length;
    return { totalUsedSecToday, activeToday, expiredToday, mandatoryCount };
  }, [usageList, overrides, todayKey]);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#AEBAC1]">
        <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
        <span>Loading Screen Time Control Center...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#22303A]">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366] shrink-0">
            <Timer className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#E9EDEF] flex items-center gap-2">
              <span>Screen Time &amp; Break Reminder Control</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  config.enabled ? 'bg-[#25D366]/20 text-[#25D366]' : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {config.enabled ? 'LIVE' : 'OFF'}
              </span>
            </h2>
            <p className="text-xs text-[#8696A0]">
              Daily usage goals, 7-day history tracking &amp; dismissible break reminders (never logs users out) · {config.timezone}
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
            <span>Save Policy</span>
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
          { label: 'Active Today', val: kpis.activeToday, tone: 'text-[#25D366]' },
          { label: 'Total Screen Time', val: formatDurationShort(kpis.totalUsedSecToday), tone: 'text-sky-300' },
          { label: 'Limits Reached', val: kpis.expiredToday, tone: 'text-rose-300' },
          { label: 'Mandatory Limits', val: kpis.mandatoryCount, tone: 'text-amber-300' },
        ].map((k) => (
          <div key={k.label} className="p-3.5 rounded-xl bg-[#182229] border border-[#22303A]">
            <p className="text-[11px] text-[#8696A0]">{k.label}</p>
            <p className={`text-xl font-bold tabular-nums mt-1 ${k.tone}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* Global Settings */}
      <div className="rounded-2xl bg-[#182229] border border-[#22303A] p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#25D366]" />
          <span>Global Screen Time Policy</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {[
            { label: 'Enable Screen Time Feature', key: 'enabled' as const, val: config.enabled },
            { label: 'Allow Custom Duration', key: 'allowCustomDuration' as const, val: config.allowCustomDuration },
            { label: 'Full-Screen Dismissible Break Modal', key: 'autoLogoutEnabled' as const, val: config.autoLogoutEnabled },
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
                className="accent-[#25D366] w-4 h-4 shrink-0"
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-1">
            <label className="text-[11px] font-semibold text-[#AEBAC1]">Default Limit (min)</label>
            <input
              type="number"
              min={5}
              max={1440}
              value={config.defaultDailyLimitMinutes}
              onChange={(e) => setConfig((p) => ({ ...p, defaultDailyLimitMinutes: Number(e.target.value) }))}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#25D366]"
            />
          </div>
          <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-1">
            <label className="text-[11px] font-semibold text-[#AEBAC1]">Min Allowed (min)</label>
            <input
              type="number"
              min={5}
              max={240}
              value={config.minAllowedMinutes}
              onChange={(e) => setConfig((p) => ({ ...p, minAllowedMinutes: Number(e.target.value) }))}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-white"
            />
          </div>
          <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-1">
            <label className="text-[11px] font-semibold text-[#AEBAC1]">Max Allowed (min)</label>
            <input
              type="number"
              min={15}
              max={1440}
              value={config.maxAllowedMinutes}
              onChange={(e) => setConfig((p) => ({ ...p, maxAllowedMinutes: Number(e.target.value) }))}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-white"
            />
          </div>
          <div className="p-3 rounded-xl bg-[#0B141A]/70 border border-[#22303A] space-y-1">
            <label className="text-[11px] font-semibold text-[#AEBAC1]">Warning Before (min)</label>
            <input
              type="number"
              min={1}
              max={30}
              value={config.warningBeforeMinutes}
              onChange={(e) => setConfig((p) => ({ ...p, warningBeforeMinutes: Number(e.target.value) }))}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-amber-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#AEBAC1]">Warning Notification Message</label>
            <input
              type="text"
              value={config.warningMessage}
              onChange={(e) => setConfig((p) => ({ ...p, warningMessage: e.target.value }))}
              className="w-full h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#AEBAC1]">Expired Screen Title</label>
            <input
              type="text"
              value={config.expiredTitle}
              onChange={(e) => setConfig((p) => ({ ...p, expiredTitle: e.target.value }))}
              className="w-full h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
            />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-[#AEBAC1]">Expired Screen Message</label>
          <input
            type="text"
            value={config.expiredMessage}
            onChange={(e) => setConfig((p) => ({ ...p, expiredMessage: e.target.value }))}
            className="w-full h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
          />
        </div>
      </div>

      {/* Individual & Mandatory User Limits */}
      <div className="rounded-2xl bg-[#182229] border border-[#22303A] p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
          <Users className="w-4 h-4 text-[#25D366]" />
          <span>Individual &amp; Mandatory User Limits</span>
        </h3>

        <div className="p-3 rounded-xl bg-[#0B141A]/75 border border-[#22303A] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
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
            type="number"
            min={5}
            max={1440}
            value={newLimitMin}
            onChange={(e) => setNewLimitMin(Number(e.target.value))}
            placeholder="Limit (min)"
            className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#25D366]"
          />
          <button
            type="button"
            onClick={() => setNewMandatory((v) => !v)}
            className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 ${
              newMandatory
                ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
            }`}
          >
            <Lock className="w-3 h-3" /> {newMandatory ? 'Mandatory' : 'Optional'}
          </button>
          <button
            type="button"
            onClick={() => setNewAutoLogout((v) => !v)}
            className={`h-9 rounded-lg border text-xs font-semibold ${
              newAutoLogout
                ? 'bg-[#25D366]/15 border-[#25D366]/35 text-[#25D366]'
                : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
            }`}
          >
            {newAutoLogout ? 'Break Modal' : 'Banner Reminder'}
          </button>
          <button
            type="button"
            disabled={busyUid === newUid.trim()}
            onClick={() => void handleAddOverride()}
            className="h-9 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold"
          >
            Set Limit
          </button>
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
          <p className="text-xs text-[#8696A0] py-4 text-center">No screen time usage records yet.</p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {mergedUsers.map((u) => {
              const isToday = u.usage?.dateKey === todayKey;
              const usedSec = isToday ? u.usage?.usedSeconds || 0 : 0;
              const confirming = confirmResetUid === u.uid;
              return (
                <div
                  key={u.uid}
                  className="p-3 rounded-xl bg-[#0B141A]/75 border border-[#22303A] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#E9EDEF] truncate">
                      {u.displayName}{' '}
                      <span className="text-[#25D366] font-mono">
                        · {formatDurationShort(usedSec)} today
                      </span>
                      {u.override?.mandatory && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">
                          MANDATORY {formatMinutesLabel(u.override.dailyLimitMinutes)}
                        </span>
                      )}
                    </p>
                    <p className="text-[10.5px] font-mono text-[#8696A0] truncate flex items-center gap-1.5">
                      <Clock className="w-3 h-3" /> {u.uid} {u.email ? `· ${u.email}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          disabled={busyUid === u.uid}
                          onClick={() => void handleResetUsage(u.uid, u.displayName)}
                          className="h-8 px-2.5 rounded-lg bg-rose-500 text-white text-[11px] font-bold"
                        >
                          Confirm Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetUid(null)}
                          className="h-8 px-2 rounded-lg bg-[#182229] text-[#AEBAC1] text-[11px]"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busyUid === u.uid}
                        onClick={() => setConfirmResetUid(u.uid)}
                        className="h-8 px-2.5 rounded-lg bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[11px] font-semibold text-[#AEBAC1] flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset Today
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
