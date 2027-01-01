import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ban,
  Clock,
  Globe,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TimerReset,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  ConnectivityMode,
  GlobalUnlimitedChatConfig,
  UserChatAccessRecord,
} from '../types';
import {
  activateGlobal72HourAccess,
  activateUser72HourAccess,
  evaluateUnlimitedChatStatus,
  extendGlobalUnlimitedAccess,
  extendUserUnlimitedAccess,
  revokeGlobalUnlimitedAccess,
  revokeUserUnlimitedAccess,
  setGlobalUnlimitedEnabled,
  subscribeAllUserChatAccess,
  subscribePendingMessageSyncCount,
} from '../services/unlimitedChatService';
import {
  fetchRegisteredUsersWithGmailForSuperAdmin,
  SuperAdminDirectoryUser,
} from '../services/supportKnowledgeService';
import { getTrustedServerNowMs } from '../services/connectivityService';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface UnlimitedChatAdminPanelProps {
  isPermanentSuperAdmin: boolean;
  globalConfig: GlobalUnlimitedChatConfig;
  connectivityMode: ConnectivityMode;
  pendingLocalQueueCount: number;
  lastSyncAtMs: number;
  onNotify?: (message: string, isError?: boolean) => void;
}

export const UnlimitedChatAdminPanel: React.FC<UnlimitedChatAdminPanelProps> = ({
  isPermanentSuperAdmin,
  globalConfig,
  connectivityMode,
  pendingLocalQueueCount,
  lastSyncAtMs,
  onNotify,
}) => {
  const [userAccessList, setUserAccessList] = useState<UserChatAccessRecord[]>([]);
  const [gmailUsers, setGmailUsers] = useState<SuperAdminDirectoryUser[]>([]);
  const [gmailSearch, setGmailSearch] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [syncedCount, setSyncedCount] = useState(0);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => getTrustedServerNowMs());
  const [confirmRevoke, setConfirmRevoke] = useState<
    | { kind: 'global' }
    | { kind: 'user'; uid: string; email: string }
    | null
  >(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTick(getTrustedServerNowMs());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isPermanentSuperAdmin) return;
    const unsubUsers = subscribeAllUserChatAccess(setUserAccessList);
    const unsubSync = subscribePendingMessageSyncCount((count) => setSyncedCount(count));
    return () => {
      unsubUsers();
      unsubSync();
    };
  }, [isPermanentSuperAdmin]);

  const loadGmailUsers = async () => {
    if (!isPermanentSuperAdmin) return;
    setLoadingUsers(true);
    try {
      const list = await fetchRegisteredUsersWithGmailForSuperAdmin(150);
      setGmailUsers(list);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to load users.', true);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (isPermanentSuperAdmin) {
      void loadGmailUsers();
    }
  }, [isPermanentSuperAdmin]);

  const globalEval = useMemo(
    () => evaluateUnlimitedChatStatus(globalConfig, null, nowTick),
    [globalConfig, nowTick]
  );

  const stats = useMemo(() => {
    let activeCount = 0;
    let expiredCount = 0;
    for (const r of userAccessList) {
      const evalUser = evaluateUnlimitedChatStatus(
        { ...globalConfig, enabled: false, status: 'NOT_ACTIVATED', expiresAtMs: 0 },
        r,
        nowTick
      );
      if (evalUser.status === 'ACTIVE') activeCount += 1;
      else if (evalUser.status === 'EXPIRED') expiredCount += 1;
    }
    return { activeCount, expiredCount };
  }, [userAccessList, globalConfig, nowTick]);

  const accessByUid = useMemo(() => {
    const map = new Map<string, UserChatAccessRecord>();
    for (const r of userAccessList) {
      map.set(r.uid, r);
    }
    return map;
  }, [userAccessList]);

  const filteredUsers = useMemo(() => {
    const q = gmailSearch.trim().toLowerCase();
    if (!q) return gmailUsers;
    return gmailUsers.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [gmailUsers, gmailSearch]);

  if (!isPermanentSuperAdmin) {
    return (
      <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-6 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
        <h3 className="text-base font-bold text-white">Super Admin Exclusive Access</h3>
        <p className="text-xs text-rose-200 max-w-md mx-auto">
          72-Hour Unlimited Chat activation, countdown extensions, and monitoring telemetry are
          restricted strictly to the permanent verified Super Admin account.
        </p>
      </div>
    );
  }

  const runAction = async (key: string, fn: () => Promise<void>, successMsg: string) => {
    setBusyKey(key);
    try {
      await fn();
      onNotify?.(successMsg, false);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Action failed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Real Monitoring Panel (Strict zero-mock telemetry) */}
      <div className="rounded-2xl bg-[#111B21] border border-emerald-500/25 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#25D366]" />
            <div>
              <h3 className="text-base font-bold text-white">Real-Time Messaging & Access Monitor</h3>
              <p className="text-xs text-[#8696A0]">Live network, queue, and 72-hour Unlimited Chat telemetry</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#202C33] border border-white/10">
            {connectivityMode === 'online' ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-[#25D366]" /> Online
              </>
            ) : connectivityMode === 'connecting' ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 text-amber-400 animate-spin" /> Connecting...
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-rose-400" /> Offline Mode
              </>
            )}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-xl bg-[#0B141A] border border-white/10">
            <p className="text-[11px] text-[#8696A0]">Global Access</p>
            <p className="text-sm font-bold text-white mt-1">{globalEval.status}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#0B141A] border border-white/10">
            <p className="text-[11px] text-[#8696A0]">Local Pending Queue</p>
            <p className="text-sm font-bold text-[#25D366] mt-1">{pendingLocalQueueCount} queued</p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#0B141A] border border-white/10">
            <p className="text-[11px] text-[#8696A0]">Active 72h Users</p>
            <p className="text-sm font-bold text-[#25D366] mt-1">{stats.activeCount}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#0B141A] border border-white/10">
            <p className="text-[11px] text-[#8696A0]">Expired Records</p>
            <p className="text-sm font-bold text-amber-300 mt-1">{stats.expiredCount}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#0B141A] border border-white/10">
            <p className="text-[11px] text-[#8696A0]">Last Synced</p>
            <p className="text-xs font-semibold text-white mt-1 truncate">
              {lastSyncAtMs ? new Date(lastSyncAtMs).toLocaleTimeString() : `${syncedCount} synced`}
            </p>
          </div>
        </div>
      </div>

      {/* Global 72-Hour Controls */}
      <div className="rounded-2xl bg-[#111B21] border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-[#25D366]" />
            <div>
              <h4 className="text-sm font-bold text-white">Global 72-Hour Unlimited Chat Access</h4>
              <p className="text-xs text-[#8696A0]">
                {globalEval.status === 'ACTIVE'
                  ? `Active · ${globalEval.remainingFormatted}`
                  : `Current State: ${globalEval.status}`}
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
            <span>Global Switch</span>
            <input
              type="checkbox"
              disabled={busyKey !== null}
              checked={globalConfig.enabled}
              onChange={(e) =>
                void runAction(
                  'toggle_global',
                  () => setGlobalUnlimitedEnabled(e.target.checked),
                  e.target.checked ? 'Global Unlimited Chat enabled for 72 hours.' : 'Global Unlimited Chat disabled.'
                )
              }
              className="w-4 h-4 accent-[#25D366]"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#0B141A] border border-white/10">
            <span className="text-[#8696A0] block">Server Activation Time</span>
            <span className="font-semibold text-white">
              {globalConfig.activatedAtMs
                ? new Date(globalConfig.activatedAtMs).toLocaleString()
                : 'Not Activated'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[#0B141A] border border-white/10">
            <span className="text-[#8696A0] block">Server Expiration Time</span>
            <span className="font-semibold text-white">
              {globalConfig.expiresAtMs
                ? new Date(globalConfig.expiresAtMs).toLocaleString()
                : '—'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[#0B141A] border border-white/10">
            <span className="text-[#8696A0] block">Live Server Countdown</span>
            <span className="font-bold text-[#25D366]">{globalEval.remainingFormatted}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() =>
              void runAction(
                'act_global',
                () => activateGlobal72HourAccess('Global 72-hour pass activated by Super Admin'),
                '72-Hour Global Unlimited Chat activated.'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-40"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Activate / Reset 72 Hours
          </button>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() =>
              void runAction(
                'ext24_global',
                () => extendGlobalUnlimitedAccess(globalConfig.expiresAtMs, 24),
                'Extended Global Unlimited Chat by +24 hours.'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#202C33] text-white border border-white/10 text-xs font-semibold disabled:opacity-40"
          >
            <Clock className="w-3.5 h-3.5 text-[#25D366]" />
            Extend +24h
          </button>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() =>
              void runAction(
                'ext72_global',
                () => extendGlobalUnlimitedAccess(globalConfig.expiresAtMs, 72),
                'Extended Global Unlimited Chat by +72 hours.'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#202C33] text-white border border-white/10 text-xs font-semibold disabled:opacity-40"
          >
            <TimerReset className="w-3.5 h-3.5 text-cyan-400" />
            Extend +72h
          </button>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => setConfirmRevoke({ kind: 'global' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-semibold disabled:opacity-40"
          >
            <Ban className="w-3.5 h-3.5" />
            Revoke Global Access
          </button>
        </div>
      </div>

      {/* User-Specific Unlimited Chat Controls */}
      <div className="rounded-2xl bg-[#111B21] border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#25D366]" />
            <div>
              <h4 className="text-sm font-bold text-white">User-Specific 72-Hour Access Controls</h4>
              <p className="text-xs text-[#8696A0]">
                Search registered users by Gmail to grant, extend, or revoke individual 72-hour passes
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loadingUsers}
            onClick={() => void loadGmailUsers()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#202C33] text-xs font-semibold text-white border border-white/10"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
            Refresh Users
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={gmailSearch}
            onChange={(e) => setGmailSearch(e.target.value)}
            placeholder="Filter users by Gmail address, display name, or UID..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#202C33] border border-white/10 text-xs text-white placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
          />
        </div>

        <div className="space-y-2 max-h-96 overflow-y-auto">
          {filteredUsers.length === 0 ? (
            <p className="text-xs text-[#8696A0] py-6 text-center">
              {loadingUsers ? 'Loading Gmail users...' : 'No matching users found.'}
            </p>
          ) : (
            filteredUsers.map((u) => {
              const rec = accessByUid.get(u.uid) || null;
              const uEval = evaluateUnlimitedChatStatus(
                { ...globalConfig, enabled: false, status: 'NOT_ACTIVATED', expiresAtMs: 0 },
                rec,
                nowTick
              );
              return (
                <div
                  key={u.uid}
                  className="p-3 rounded-xl bg-[#0B141A] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold text-white truncate">{u.name || 'User'}</p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          uEval.status === 'ACTIVE'
                            ? 'bg-emerald-500/20 text-[#25D366]'
                            : uEval.status === 'EXPIRED'
                              ? 'bg-amber-500/20 text-amber-300'
                              : uEval.status === 'DISABLED'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-white/10 text-[#8696A0]'
                        }`}
                      >
                        {uEval.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8696A0] truncate">{u.email}</p>
                    {uEval.status === 'ACTIVE' && (
                      <p className="text-[11px] text-[#25D366] font-medium mt-0.5">
                        {uEval.remainingFormatted}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAction(
                          `act_${u.uid}`,
                          () =>
                            activateUser72HourAccess({
                              uid: u.uid,
                              email: u.email,
                              displayName: u.name,
                              hours: 72,
                            }),
                          `Activated 72h pass for ${u.email}`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-[11px] font-bold"
                    >
                      <ShieldCheck className="w-3 h-3" /> 72h
                    </button>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAction(
                          `ext_${u.uid}`,
                          () =>
                            extendUserUnlimitedAccess({
                              uid: u.uid,
                              email: u.email,
                              currentExpiresAtMs: rec?.expiresAtMs || 0,
                              extraHours: 24,
                            }),
                          `Extended +24h for ${u.email}`
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-white text-[11px] font-semibold border border-white/10"
                    >
                      +24h
                    </button>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => setConfirmRevoke({ kind: 'user', uid: u.uid, email: u.email })}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 text-[11px] font-semibold border border-rose-500/30"
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(confirmRevoke)}
        title={
          confirmRevoke?.kind === 'global'
            ? 'Revoke Global Unlimited Chat'
            : 'Revoke User 72h Pass'
        }
        description={
          confirmRevoke?.kind === 'global'
            ? 'Immediately end global 72-hour Unlimited Chat access for all users across the platform?'
            : `Revoke the 72-hour Unlimited Chat pass for ${confirmRevoke?.kind === 'user' ? confirmRevoke.email : ''}?`
        }
        confirmLabel="Revoke Access"
        tone="danger"
        busy={busyKey !== null}
        onCancel={() => busyKey === null && setConfirmRevoke(null)}
        onConfirm={async () => {
          if (!confirmRevoke) return;
          if (confirmRevoke.kind === 'global') {
            await runAction(
              'rev_global',
              () => revokeGlobalUnlimitedAccess(),
              'Global Unlimited Chat access revoked.'
            );
          } else {
            const { uid, email } = confirmRevoke;
            await runAction(
              `rev_${uid}`,
              () => revokeUserUnlimitedAccess({ uid, email }),
              `Revoked pass for ${email}`
            );
          }
          setConfirmRevoke(null);
        }}
      />
    </div>
  );
};
