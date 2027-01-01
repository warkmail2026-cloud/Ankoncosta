import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bluetooth,
  Check,
  Database,
  Gauge,
  Globe2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserX,
  Wifi,
} from 'lucide-react';
import {
  DEFAULT_FREE_CHAT_CONFIG,
  FreeChatAdminUserRecord,
  FreeChatGlobalConfig,
  FreeChatHybridStats,
  FreeChatSystemErrorRecord,
} from '../types';
import {
  clearFreeChatSystemErrors,
  fetchFreeChatAdminOverview,
  fetchFreeChatAdminStats,
  performFreeChatAdminUserAction,
  saveFreeChatConfig,
} from '../services/freeChatService';
import { detectNearbyCapabilities } from '../services/nativeNearbyBridge';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface FreeChatAdminPanelProps {
  config: FreeChatGlobalConfig;
  onConfigSaved?: (cfg: FreeChatGlobalConfig) => void;
  onStatusToast?: (msg: string, isError?: boolean) => void;
}

export const FreeChatAdminPanel: React.FC<FreeChatAdminPanelProps> = ({
  config,
  onConfigSaved,
  onStatusToast,
}) => {
  const [draft, setDraft] = useState<FreeChatGlobalConfig>(
    config || DEFAULT_FREE_CHAT_CONFIG
  );
  const [saving, setSaving] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);
  const [stats, setStats] = useState<{ threadCount: number; configUpdatedMs: number }>({
    threadCount: 0,
    configUpdatedMs: config.updatedAtMs || 0,
  });
  const [adminOverview, setAdminOverview] = useState<{
    hybridStats: FreeChatHybridStats;
    users: FreeChatAdminUserRecord[];
    errors: FreeChatSystemErrorRecord[];
  }>({
    hybridStats: {
      onlineMessagesSent: 0,
      offlineMessagesSent: 0,
      offlineMessagesReceived: 0,
      pendingSyncCount: 0,
      syncedMessagesCount: 0,
      lastSyncAtMs: 0,
      activeNearbyDevices: 0,
      connectedNearbyLinks: 0,
      devices: [],
    },
    users: [],
    errors: [],
  });
  const [errorSourceFilter, setErrorSourceFilter] = useState<string>('all');
  const [userActionBusyUid, setUserActionBusyUid] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'user_action'; uid: string; label: string; action: 'reset_allowance' | 'suspend' }
    | { kind: 'clear_logs' }
    | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [serverHealth, setServerHealth] = useState<{
    checked: boolean;
    ok: boolean;
    zeroRatedActive: boolean;
    disclaimer: string;
  }>({
    checked: false,
    ok: false,
    zeroRatedActive: false,
    disclaimer: '',
  });

  useEffect(() => {
    setDraft(config || DEFAULT_FREE_CHAT_CONFIG);
  }, [config]);

  const refreshSystemStatus = async () => {
    setLoadingStats(true);
    try {
      const { resolveApiUrl } = await import('../services/apiClient');
      const [fsStats, healthRes, overview] = await Promise.all([
        fetchFreeChatAdminStats(),
        fetch(resolveApiUrl('/api/free-chat/carrier-config')).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetchFreeChatAdminOverview().catch(() => ({
          hybridStats: {
            onlineMessagesSent: 0,
            offlineMessagesSent: 0,
            offlineMessagesReceived: 0,
            pendingSyncCount: 0,
            syncedMessagesCount: 0,
            lastSyncAtMs: 0,
            activeNearbyDevices: 0,
            connectedNearbyLinks: 0,
            devices: [],
          },
          users: [],
          errors: [],
        })),
      ]);
      setStats(fsStats);
      setAdminOverview({
        hybridStats: overview.hybridStats,
        users: overview.users || [],
        errors: overview.errors || [],
      });
      if (healthRes?.ok) {
        setServerHealth({
          checked: true,
          ok: true,
          zeroRatedActive: Boolean(healthRes.zeroRated?.activeAgreementVerified),
          disclaimer: String(healthRes.zeroRated?.disclaimer || ''),
        });
      } else {
        setServerHealth({
          checked: true,
          ok: false,
          zeroRatedActive: false,
          disclaimer: 'Low-data API endpoint did not respond.',
        });
      }
    } finally {
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    void refreshSystemStatus();
  }, []);

  const handleUserAction = async (
    targetUid: string,
    action: 'suspend' | 'restore' | 'reset_allowance' | 'approve' | 'revoke_approval'
  ) => {
    setUserActionBusyUid(targetUid);
    try {
      await performFreeChatAdminUserAction({ targetUid, action });
      onStatusToast?.(`Updated Free Chat access (${action.replace('_', ' ')}).`);
      void refreshSystemStatus();
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : 'User action failed.', true);
    } finally {
      setUserActionBusyUid(null);
    }
  };

  const handleSave = async () => {
    if (
      draft.zeroRatedPartnerEnabled &&
      draft.zeroRatedEndpointUrl.trim() &&
      !draft.zeroRatedEndpointUrl.trim().startsWith('https://')
    ) {
      onStatusToast?.('Zero-rated gateway URL must start with https://', true);
      return;
    }

    setSaving(true);
    try {
      const saved = await saveFreeChatConfig(draft);
      setDraft(saved);
      onConfigSaved?.(saved);
      onStatusToast?.('NEXUS Free Chat configuration saved to Firestore.');
      void refreshSystemStatus();
    } catch (err) {
      onStatusToast?.(
        err instanceof Error ? err.message : 'Failed to save Free Chat config.',
        true
      );
    } finally {
      setSaving(false);
    }
  };

  const nearbyCaps = detectNearbyCapabilities();

  const ToggleRow: React.FC<{
    title: string;
    subtitle: string;
    checked: boolean;
    onChange: (next: boolean) => void;
  }> = ({ title, subtitle, checked, onChange }) => (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b border-[#222E35] last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[#E9EDEF]">{title}</p>
        <p className="text-xs text-[#8696A0] mt-0.5 leading-relaxed">{subtitle}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-12 h-7 min-h-[28px] rounded-full transition-colors shrink-0 ${
          checked ? 'bg-[#25D366]' : 'bg-[#2A3942]'
        }`}
      >
        <span
          className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="max-w-4xl space-y-5">
      {/* Header & Live System Summary */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Wifi className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                NEXUS FREE CHAT · System Controls
              </h2>
              <p className="text-xs text-[#8696A0] mt-0.5">
                Configure low-data messaging limits, Smart Data Saver availability, Nearby Offline
                discovery, and carrier zero-rating readiness.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshSystemStatus()}
            disabled={loadingStats}
            className="min-h-[44px] px-3.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            <span>Refresh Status</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5">
            <div className="flex items-center gap-2 text-xs text-[#8696A0]">
              <Database className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Firestore Free Threads</span>
            </div>
            <p className="text-xl font-display font-bold text-[#E9EDEF] tabular-nums mt-1">
              {stats.threadCount}
            </p>
            <p className="text-[11px] text-[#8696A0] mt-0.5">
              Low-payload threads stored
            </p>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5">
            <div className="flex items-center gap-2 text-xs text-[#8696A0]">
              <Activity className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Low-Data API Endpoint</span>
            </div>
            <p className="text-sm font-bold text-[#E9EDEF] mt-1.5">
              {serverHealth.checked
                ? serverHealth.ok
                  ? 'Healthy (/api/free-chat/carrier-config)'
                  : 'Unreachable'
                : 'Checking...'}
            </p>
            <p className="text-[11px] text-[#8696A0] mt-0.5">
              X-Nexus-Low-Data header active
            </p>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5">
            <div className="flex items-center gap-2 text-xs text-[#8696A0]">
              <Smartphone className="w-3.5 h-3.5 text-sky-400" />
              <span>Nearby Runtime Host</span>
            </div>
            <p className="text-sm font-bold text-[#E9EDEF] mt-1.5">
              {nearbyCaps.nativeAndroidBridge
                ? 'Native Android Bridge'
                : 'Web Browser Session'}
            </p>
            <p className="text-[11px] text-[#8696A0] mt-0.5">
              {nearbyCaps.webBluetooth ? 'Web Bluetooth available' : 'WebRTC P2P ready'}
            </p>
          </div>
        </div>
      </div>

      {/* Hybrid Messaging Analytics & Synchronization Monitor */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              Hybrid Messaging Telemetry & Synchronization Status
            </h3>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Real-time online vs offline nearby message statistics, synchronization backlog, and connected client devices.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#8696A0] tabular-nums">
            Last sync:{' '}
            {adminOverview.hybridStats.lastSyncAtMs > 0
              ? new Date(adminOverview.hybridStats.lastSyncAtMs).toLocaleTimeString()
              : 'Not synced yet'}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5">
            <p className="text-[11px] text-[#8696A0]">Online Messages Sent</p>
            <p className="text-lg font-display font-bold text-[#E9EDEF] tabular-nums mt-1">
              {adminOverview.hybridStats.onlineMessagesSent}
            </p>
          </div>
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5">
            <p className="text-[11px] text-[#8696A0]">Offline Nearby Packets</p>
            <p className="text-lg font-display font-bold text-sky-300 tabular-nums mt-1">
              {adminOverview.hybridStats.offlineMessagesSent} /{' '}
              {adminOverview.hybridStats.offlineMessagesReceived}
            </p>
            <p className="text-[10px] text-[#8696A0]">Sent / Received</p>
          </div>
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5">
            <p className="text-[11px] text-[#8696A0]">Cloud Sync Status</p>
            <p className="text-lg font-display font-bold text-[#25D366] tabular-nums mt-1">
              {adminOverview.hybridStats.syncedMessagesCount} synced
            </p>
            <p className="text-[10px] text-amber-300 tabular-nums">
              {adminOverview.hybridStats.pendingSyncCount} pending upload
            </p>
          </div>
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5">
            <p className="text-[11px] text-[#8696A0]">Nearby Device Links</p>
            <p className="text-lg font-display font-bold text-[#E9EDEF] tabular-nums mt-1">
              {adminOverview.hybridStats.connectedNearbyLinks} active
            </p>
            <p className="text-[10px] text-[#8696A0] tabular-nums">
              {adminOverview.hybridStats.activeNearbyDevices} reporting device(s)
            </p>
          </div>
        </div>

        <div className="border-t border-[#222E35] pt-3">
          <h4 className="text-xs font-semibold text-[#E9EDEF] mb-2">
            Nearby Device Connection Status ({adminOverview.hybridStats.devices.length})
          </h4>
          {adminOverview.hybridStats.devices.length === 0 ? (
            <p className="text-xs text-[#8696A0]">
              No active Nearby device sessions reported yet. Devices appear once a user opens NEXUS FREE CHAT while online or syncs after an offline session.
            </p>
          ) : (
            <div className="divide-y divide-[#222E35] max-h-56 overflow-y-auto">
              {adminOverview.hybridStats.devices.map((dev) => (
                <div
                  key={`${dev.uid}_${dev.deviceId}`}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#E9EDEF] truncate">
                      {dev.displayName} · <span className="text-[#8696A0]">{dev.platform}</span>
                    </p>
                    <p className="text-[11px] text-[#8696A0] tabular-nums">
                      BT: {dev.bluetoothEnabled ? 'On' : 'Off'} · Wi-Fi Direct:{' '}
                      {dev.wifiDirectEnabled ? 'Ready' : 'Web/Off'} · Discovery:{' '}
                      {dev.discoveryActive ? 'Scanning' : 'Idle'} · Transports:{' '}
                      {dev.activeTransports.join(', ') || 'none'}
                    </p>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <p
                      className={`font-semibold ${
                        dev.connectedPeersCount > 0 ? 'text-[#25D366]' : 'text-[#8696A0]'
                      }`}
                    >
                      {dev.connectedPeersCount} peer(s)
                    </p>
                    <p className="text-[10px] text-[#8696A0]">
                      Sync: {dev.syncedCount} ok / {dev.pendingSyncCount} pending
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Feature Availability Toggles */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5">
        <div className="flex items-center gap-2 mb-2">
          <Gauge className="w-4 h-4 text-[#25D366]" />
          <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
            Feature Availability & Data Controls
          </h3>
        </div>

        <ToggleRow
          title="Enable NEXUS FREE CHAT"
          subtitle="Allow authenticated users to open the dedicated low-data NEXUS FREE CHAT workspace."
          checked={draft.freeChatEnabled}
          onChange={(v) => setDraft((d) => ({ ...d, freeChatEnabled: v }))}
        />
        <ToggleRow
          title="Allow Smart Data Saver"
          subtitle="Permit users to disable automatic media downloads, compress uploads, and cut background sync."
          checked={draft.dataSaverAllowed}
          onChange={(v) => setDraft((d) => ({ ...d, dataSaverAllowed: v }))}
        />
        <ToggleRow
          title="Default Data Saver Enabled"
          subtitle="Automatically recommend or enable Data Saver for newly initialized sessions."
          checked={draft.forceDataSaverDefault}
          onChange={(v) => setDraft((d) => ({ ...d, forceDataSaverDefault: v }))}
        />
        <ToggleRow
          title="Enable Offline Nearby Chat"
          subtitle="Allow local P2P WebRTC, Web Bluetooth GATT, and Native Android Nearby discovery."
          checked={draft.offlineNearbyEnabled}
          onChange={(v) => setDraft((d) => ({ ...d, offlineNearbyEnabled: v }))}
        />

        <div className="pt-4">
          <label className="block text-xs font-semibold text-[#E9EDEF] mb-1.5">
            Maximum Free Chat Message Length (120 – 1,000 chars)
          </label>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={120}
              max={1000}
              step={20}
              value={draft.maxFreeMessageChars}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  maxFreeMessageChars: Number(e.target.value) || 500,
                }))
              }
              className="flex-1 accent-[#25D366]"
            />
            <span className="text-xs font-bold tabular-nums text-[#25D366] min-w-[74px] text-right">
              {draft.maxFreeMessageChars} chars
            </span>
          </div>
          <p className="text-[11px] text-[#8696A0] mt-1">
            Enforced strictly by client validation and Firestore Security Rules (byteSize ≤ 4 KB).
          </p>
        </div>

        {/* Backend Free Chat Allowance Limits & Access Permissions */}
        <div className="pt-4 mt-4 border-t border-[#222E35] space-y-4">
          <ToggleRow
            title="Enforce Backend Free Chat Limits"
            subtitle="Track every user's duration & message allowance securely on the server (tamper-proof across reloads/devices)."
            checked={draft.enforceLimits !== false}
            onChange={(v) => setDraft((d) => ({ ...d, enforceLimits: v }))}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#E9EDEF] mb-1.5">
                Allowance Duration (Minutes)
              </label>
              <input
                type="number"
                min={1}
                max={43200}
                value={draft.allowanceDurationMinutes}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    allowanceDurationMinutes: Math.max(1, Number(e.target.value) || 4320),
                  }))
                }
                className="w-full h-11 px-3 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#E9EDEF] mb-1.5">
                Max Messages Per User (0 = Unlimited)
              </label>
              <input
                type="number"
                min={0}
                max={50000}
                value={draft.maxMessagesPerUser}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    maxMessagesPerUser: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full h-11 px-3 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#E9EDEF] mb-1.5">
                Free Chat Access Scope
              </label>
              <select
                value={draft.accessMode || 'all'}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    accessMode:
                      e.target.value === 'verified_only' || e.target.value === 'approved_users'
                        ? e.target.value
                        : 'all',
                  }))
                }
                className="w-full h-11 px-3 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF]"
              >
                <option value="all">All Authenticated Users</option>
                <option value="verified_only">Verified Users Only</option>
                <option value="approved_users">Approved Users Only</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Live Backend Usage & User Controls */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              User Allowance Governance ({adminOverview.users.length})
            </h3>
            <p className="text-xs text-[#8696A0]">
              Admin-only usage visibility (hidden from regular users). Approve, suspend, or reset quotas.
            </p>
          </div>
        </div>
        {adminOverview.users.length === 0 ? (
          <p className="text-xs text-[#8696A0]">No Free Chat usage recorded yet.</p>
        ) : (
          <div className="divide-y divide-[#222E35] max-h-72 overflow-y-auto">
            {adminOverview.users.map((u) => (
              <div key={u.uid} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                    {u.displayName || u.email || u.uid}
                  </p>
                  <p className="text-[11px] text-[#8696A0] tabular-nums">
                    Used: {u.usedMessages} msgs · Status: {u.expired ? 'Expired' : 'Active'}
                    {u.suspended ? ' · Suspended' : ''}
                    {u.approved ? ' · Approved' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={userActionBusyUid === u.uid}
                    onClick={() =>
                      setPendingConfirm({
                        kind: 'user_action',
                        uid: u.uid,
                        label: u.displayName || u.email || u.uid,
                        action: 'reset_allowance',
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
                  >
                    Reset Quota
                  </button>
                  <button
                    type="button"
                    disabled={userActionBusyUid === u.uid}
                    onClick={() =>
                      void handleUserAction(u.uid, u.approved ? 'revoke_approval' : 'approve')
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#25D366] inline-flex items-center gap-1"
                  >
                    <UserCheck className="w-3 h-3" />
                    <span>{u.approved ? 'Unapprove' : 'Approve'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={userActionBusyUid === u.uid}
                    onClick={() => {
                      if (u.suspended) {
                        void handleUserAction(u.uid, 'restore');
                      } else {
                        setPendingConfirm({
                          kind: 'user_action',
                          uid: u.uid,
                          label: u.displayName || u.email || u.uid,
                          action: 'suspend',
                        });
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[11px] font-semibold text-rose-300 inline-flex items-center gap-1"
                  >
                    <UserX className="w-3 h-3" />
                    <span>{u.suspended ? 'Unsuspend' : 'Suspend'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* System Error Logs */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
            Free Chat & Nearby System Error Logs ({adminOverview.errors.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={errorSourceFilter}
              onChange={(e) => setErrorSourceFilter(e.target.value)}
              aria-label="Filter error logs by source"
              className="h-8 px-2.5 rounded-lg bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF]"
            >
              <option value="all">All Sources</option>
              <option value="crypto">Crypto / E2EE</option>
              <option value="bluetooth">Bluetooth</option>
              <option value="wifi_direct">Wi-Fi Direct</option>
              <option value="webrtc">WebRTC</option>
              <option value="nearby_bridge">Native Bridge</option>
              <option value="sync">Firebase Sync</option>
              <option value="free_chat_send">Online Send</option>
            </select>
            {adminOverview.errors.length > 0 && (
              <button
                type="button"
                onClick={() => setPendingConfirm({ kind: 'clear_logs' })}
                className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Logs</span>
              </button>
            )}
          </div>
        </div>
        {adminOverview.errors.filter((e) => errorSourceFilter === 'all' || e.source === errorSourceFilter)
          .length === 0 ? (
          <p className="text-xs text-[#8696A0]">No matching Free Chat system errors reported.</p>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {adminOverview.errors
              .filter((e) => errorSourceFilter === 'all' || e.source === errorSourceFilter)
              .map((err) => (
                <div
                  key={err.id}
                  className="p-2.5 rounded-xl bg-[#0B141A] border border-rose-500/25 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-rose-300 font-semibold">
                    <span>
                      {err.source} · {err.code}
                    </span>
                    <span className="text-[10px] text-[#8696A0] tabular-nums">
                      {new Date(err.tsMs).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[#E9EDEF] mt-1">{err.message}</p>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Zero-Rated Operator Partnership Readiness */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex items-start gap-3">
          <Globe2 className="w-5 h-5 text-[#25D366] shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              Zero-Rated Mobile Operator Architecture
            </h3>
            <p className="text-xs text-[#8696A0] mt-0.5 leading-relaxed">
              Configure operator zero-rating gateway parameters for future telco billing integrations.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            Users cannot bypass carrier mobile data billing without an active IP/SNI zero-rating
            agreement signed with their mobile operator. Only toggle{' '}
            <strong className="text-amber-100">Active Operator Agreement Verified</strong> once a real
            telco contract and gateway endpoint are live.
          </div>
        </div>

        <ToggleRow
          title="Enable Zero-Rated Gateway Configuration"
          subtitle="Expose configured carrier gateway metadata to /api/free-chat/carrier-config."
          checked={draft.zeroRatedPartnerEnabled}
          onChange={(v) => setDraft((d) => ({ ...d, zeroRatedPartnerEnabled: v }))}
        />

        <ToggleRow
          title="Active Operator Agreement Verified"
          subtitle="Mark only when an official mobile carrier zero-rating agreement is legally active."
          checked={draft.activeAgreementVerified}
          onChange={(v) => setDraft((d) => ({ ...d, activeAgreementVerified: v }))}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#E9EDEF] mb-1.5">
              Carrier Partner Name
            </label>
            <input
              type="text"
              maxLength={80}
              value={draft.zeroRatedPartnerName}
              onChange={(e) =>
                setDraft((d) => ({ ...d, zeroRatedPartnerName: e.target.value }))
              }
              placeholder="e.g. Grameenphone / Robi / Telco Partner"
              className="w-full h-11 px-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#E9EDEF] mb-1.5">
              Zero-Rated HTTPS Gateway URL
            </label>
            <input
              type="url"
              maxLength={240}
              value={draft.zeroRatedEndpointUrl}
              onChange={(e) =>
                setDraft((d) => ({ ...d, zeroRatedEndpointUrl: e.target.value }))
              }
              placeholder="https://free.nexus-partner.example"
              className="w-full h-11 px-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#E9EDEF] mb-1.5">
            Operator Transparency Notes (Shown to Users)
          </label>
          <textarea
            rows={2}
            maxLength={400}
            value={draft.zeroRatedNotes}
            onChange={(e) => setDraft((d) => ({ ...d, zeroRatedNotes: e.target.value }))}
            className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
          />
        </div>
      </div>

      {/* Nearby Hardware Matrix */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Bluetooth className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
            Platform Capability Matrix (Web vs Native Android)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {nearbyCaps.matrix.map((item) => (
            <div
              key={item.id}
              className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#E9EDEF]">{item.label}</span>
                <span
                  className={`text-[11px] font-semibold ${
                    item.availableHere ? 'text-[#25D366]' : 'text-amber-400'
                  }`}
                >
                  {item.availableHere ? 'Active here' : item.runtime}
                </span>
              </div>
              <p className="text-[11px] text-[#8696A0] leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Save Footer */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-xs text-[#8696A0]">
          <ShieldCheck className="w-4 h-4 text-[#25D366]" />
          <span>Protected by Firebase Admin Rules & Server Validation</span>
        </div>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="min-h-[44px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1EC65B] text-[#0B141A] text-sm font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Check className="w-4 h-4" />
          )}
          <span>{saving ? 'Saving...' : 'Save Free Chat Config'}</span>
        </button>
      </div>

      <AdminConfirmDialog
        open={Boolean(pendingConfirm)}
        title={
          pendingConfirm?.kind === 'clear_logs'
            ? 'Clear Free Chat Error Logs'
            : pendingConfirm?.action === 'suspend'
              ? 'Suspend User Free Chat Access'
              : 'Reset User Free Chat Quota'
        }
        description={
          pendingConfirm?.kind === 'clear_logs'
            ? `Permanently delete all ${adminOverview.errors.length} recorded Free Chat & Nearby system error log entries?`
            : pendingConfirm?.action === 'suspend'
              ? `Suspend Free Chat & Nearby access for "${pendingConfirm.label}"? They will no longer be able to send zero-cost or offline messages until restored.`
              : `Reset the Free Chat message quota for "${pendingConfirm?.kind === 'user_action' ? pendingConfirm.label : ''}" back to zero?`
        }
        confirmLabel={
          pendingConfirm?.kind === 'clear_logs'
            ? 'Clear Logs'
            : pendingConfirm?.action === 'suspend'
              ? 'Suspend User'
              : 'Reset Quota'
        }
        tone={pendingConfirm?.kind === 'user_action' && pendingConfirm.action === 'reset_allowance' ? 'warning' : 'danger'}
        busy={confirmBusy}
        onCancel={() => !confirmBusy && setPendingConfirm(null)}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          setConfirmBusy(true);
          try {
            if (pendingConfirm.kind === 'clear_logs') {
              await clearFreeChatSystemErrors();
              setAdminOverview((prev) => ({ ...prev, errors: [] }));
              onStatusToast?.('Cleared Free Chat error logs.');
            } else {
              await handleUserAction(pendingConfirm.uid, pendingConfirm.action);
            }
            setPendingConfirm(null);
          } catch (err) {
            onStatusToast?.(err instanceof Error ? err.message : 'Action failed.', true);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </div>
  );
};
