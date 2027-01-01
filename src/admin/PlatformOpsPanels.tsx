import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Globe,
  HardDrive,
  Phone,
  RefreshCw,
  Server,
  Shield,
  Trash2,
  Video,
  XCircle,
} from 'lucide-react';
import {
  AdminChatSummary,
  AdminGroupSummary,
  AdminStorySummary,
  AdminCallSummary,
  deleteAdminManagedItem,
  exportFullFirebaseAdminBackup,
  fetchAllAdminPlatformCollections,
  FirebaseServiceHealthItem,
  runFirebaseSystemHealthChecks,
} from '../services/adminGovernanceService';
import { AdminLiveStats, AppBrandingConfig, Community, SystemConfig } from '../types';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { saveAppBrandingToFirestore } from '../services/featureService';
import {
  ApiHealthTelemetrySnapshot,
  clearApiHealthTelemetry,
  clearDiscoveredPublicBackendUrl,
  getApiHealthTelemetry,
  getRuntimeApiBaseUrlOverride,
  isPackagedAppOrigin,
  isPreviewAuthGatedUrl,
  normalizeConfiguredApiBaseUrl,
  resolveApiBaseUrl,
  resolveApiUrl,
  setDiscoveredPublicBackendUrl,
  setRuntimeApiBaseUrlOverride,
} from '../services/apiClient';
import { CloudStorageAdminPanel } from './CloudStorageAdminPanel';
import { FirebaseResilienceAdminCard } from './FirebaseResilienceAdminCard';

interface PlatformOpsPanelsProps {
  mode:
    | 'chats'
    | 'groups'
    | 'communities'
    | 'stories'
    | 'voice_calls'
    | 'video_calls'
    | 'privacy_admin'
    | 'firebase_status'
    | 'storage_admin'
    | 'api_management'
    | 'backups';
  systemConfig: SystemConfig;
  branding?: AppBrandingConfig;
  liveStats?: AdminLiveStats | null;
  onSaveSystemConfig: (next: SystemConfig) => Promise<void>;
  onAuditLog: (action: string, target: string, details: string) => Promise<void>;
}

export const PlatformOpsPanels: React.FC<PlatformOpsPanelsProps> = ({
  mode,
  systemConfig,
  branding,
  liveStats,
  onSaveSystemConfig,
  onAuditLog,
}) => {
  const [loading, setLoading] = useState(false);
  const [chats, setChats] = useState<AdminChatSummary[]>([]);
  const [groups, setGroups] = useState<AdminGroupSummary[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [stories, setStories] = useState<AdminStorySummary[]>([]);
  const [calls, setCalls] = useState<AdminCallSummary[]>([]);
  const [health, setHealth] = useState<FirebaseServiceHealthItem[]>([]);
  const [apiResults, setApiResults] = useState<
    Record<
      string,
      {
        ok: boolean;
        status: number;
        latencyMs: number;
        contentType: string;
        isHtmlFallback: boolean;
        summary: string;
        checkedAtMs: number;
      }
    >
  >({});
  const [checkingAllApis, setCheckingAllApis] = useState(false);
  const [apiTelemetry, setApiTelemetry] = useState<ApiHealthTelemetrySnapshot>(() =>
    getApiHealthTelemetry()
  );
  const [backupBusy, setBackupBusy] = useState(false);
  const [msgToast, setMsgToast] = useState('');
  const [errToast, setErrToast] = useState('');
  const [savingCfg, setSavingCfg] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    col: 'chats' | 'groupChats' | 'communities' | 'stories' | 'call_logs';
    id: string;
    label: string;
  } | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // TURN / Config draft
  const [cfgDraft, setCfgDraft] = useState<SystemConfig>(systemConfig);
  const [apiBaseDraft, setApiBaseDraft] = useState(() => getRuntimeApiBaseUrlOverride());
  const [globalBackendDraft, setGlobalBackendDraft] = useState(
    () => systemConfig.publicBackendUrl || branding?.publicBackendUrl || ''
  );
  const [savingGlobalBackend, setSavingGlobalBackend] = useState(false);
  useEffect(() => {
    setCfgDraft(systemConfig);
    setGlobalBackendDraft(systemConfig.publicBackendUrl || branding?.publicBackendUrl || '');
  }, [systemConfig, branding?.publicBackendUrl]);

  const showToast = (msg: string, isErr = false) => {
    if (isErr) {
      setErrToast(msg);
      window.setTimeout(() => setErrToast(''), 4000);
    } else {
      setMsgToast(msg);
      window.setTimeout(() => setMsgToast(''), 2800);
    }
  };

  const loadCollections = async () => {
    setLoading(true);
    try {
      const data = await fetchAllAdminPlatformCollections();
      setChats(data.chats);
      setGroups(data.groups);
      setCommunities(data.communities);
      setStories(data.stories);
      setCalls(data.calls);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load platform collections.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (['chats', 'groups', 'communities', 'stories', 'voice_calls', 'video_calls', 'storage_admin'].includes(mode)) {
      void loadCollections();
    }
    if (mode === 'firebase_status') {
      void runFirebaseSystemHealthChecks()
        .then(setHealth)
        .catch((err) => showToast(err instanceof Error ? err.message : 'Diagnostics failed.', true));
    }
    if (mode === 'api_management') {
      setApiTelemetry(getApiHealthTelemetry());
    }
  }, [mode]);

  const executeConfirmedDelete = async () => {
    if (!pendingDelete || deletingBusy) return;
    setDeletingBusy(true);
    try {
      await deleteAdminManagedItem(pendingDelete.col, pendingDelete.id);
      await onAuditLog(`delete_${pendingDelete.col}`, pendingDelete.id, `Deleted ${pendingDelete.label}`);
      showToast(`Removed ${pendingDelete.label}.`);
      setPendingDelete(null);
      void loadCollections();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove item.', true);
    } finally {
      setDeletingBusy(false);
    }
  };

  const confirmModal = (
    <AdminConfirmDialog
      open={Boolean(pendingDelete)}
      title={`Delete ${pendingDelete?.label || 'item'}?`}
      description="This action permanently deletes this record from Firestore and cannot be undone."
      confirmLabel="Delete Permanently"
      tone="danger"
      busy={deletingBusy}
      onConfirm={executeConfirmedDelete}
      onCancel={() => setPendingDelete(null)}
    />
  );

  if (mode === 'chats') {
    return (
      <div className="space-y-4 max-w-5xl">
        <div className="flex items-center justify-between">
          <p className="text-xs text-[#8696A0]">
            Real private chat threads in Firestore ({chats.length} indexed)
          </p>
          <button
            type="button"
            onClick={() => void loadCollections()}
            className="px-3 py-1.5 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-semibold text-[#25D366] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
        {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
        {msgToast && <p className="text-xs text-[#25D366]">{msgToast}</p>}
        <div className="space-y-2">
          {chats.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
              No private chat documents found.
            </div>
          ) : (
            chats.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#E9EDEF] truncate">{c.participantsLabel}</p>
                  <p className="text-xs text-[#8696A0] truncate mt-0.5">
                    Last ({c.lastMessageType}): {c.lastMessageText} · {c.lastUpdatedText}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingDelete({ col: 'chats', id: c.id, label: `chat ${c.id}` })}
                  aria-label={`Delete chat ${c.id}`}
                  className="p-2 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
        {confirmModal}
      </div>
    );
  }

  if (mode === 'groups') {
    return (
      <div className="space-y-4 max-w-5xl">
        <div className="flex items-center justify-between">
          <p className="text-xs text-[#8696A0]">Active group chats ({groups.length})</p>
          <button
            type="button"
            onClick={() => void loadCollections()}
            className="px-3 py-1.5 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-semibold text-[#25D366] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
        {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
        {msgToast && <p className="text-xs text-[#25D366]">{msgToast}</p>}
        <div className="space-y-2">
          {groups.map((g) => (
            <div
              key={g.id}
              className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#E9EDEF]">{g.name}</p>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  {g.membersCount} members · {g.adminsCount} admins · Updated {g.lastUpdatedText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDelete({ col: 'groupChats', id: g.id, label: `group ${g.name}` })}
                aria-label={`Delete group ${g.name}`}
                className="p-2 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        {confirmModal}
      </div>
    );
  }

  if (mode === 'communities') {
    return (
      <div className="space-y-4 max-w-5xl">
        <div className="flex items-center justify-between">
          <p className="text-xs text-[#8696A0]">Registered communities ({communities.length})</p>
          <button
            type="button"
            onClick={() => void loadCollections()}
            className="px-3 py-1.5 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-semibold text-[#25D366] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
        {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
        {msgToast && <p className="text-xs text-[#25D366]">{msgToast}</p>}
        <div className="space-y-2">
          {communities.map((cm) => (
            <div
              key={cm.id}
              className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#E9EDEF]">{cm.name}</p>
                <p className="text-xs text-[#8696A0] truncate mt-0.5">
                  {cm.membersCount} members · {cm.groups.length} subgroups · {cm.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDelete({ col: 'communities', id: cm.id, label: `community ${cm.name}` })}
                aria-label={`Delete community ${cm.name}`}
                className="p-2 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        {confirmModal}
      </div>
    );
  }

  if (mode === 'stories') {
    return (
      <div className="space-y-4 max-w-5xl">
        <div className="flex items-center justify-between">
          <p className="text-xs text-[#8696A0]">Status stories in Firestore ({stories.length})</p>
          <button
            type="button"
            onClick={() => void loadCollections()}
            className="px-3 py-1.5 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-semibold text-[#25D366] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
        {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
        {msgToast && <p className="text-xs text-[#25D366]">{msgToast}</p>}
        <div className="space-y-2">
          {stories.map((st) => (
            <div
              key={st.id}
              className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#E9EDEF]">
                  {st.authorName} · <span className="uppercase text-xs text-[#25D366]">{st.type}</span>
                </p>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Privacy: {st.privacy} · {st.viewsCount} views · {st.createdAtText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDelete({ col: 'stories', id: st.id, label: `story by ${st.authorName}` })}
                aria-label={`Delete story ${st.id}`}
                className="p-2 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        {confirmModal}
      </div>
    );
  }

  if (mode === 'voice_calls' || mode === 'video_calls') {
    const targetType = mode === 'video_calls' ? 'video' : 'audio';
    const filteredCalls = calls.filter((c) => c.callType === targetType);
    return (
      <div className="space-y-5 max-w-5xl">
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center gap-2">
            {targetType === 'video' ? (
              <Video className="w-5 h-5 text-[#25D366]" />
            ) : (
              <Phone className="w-5 h-5 text-[#25D366]" />
            )}
            <div>
              <h2 className="text-base font-display font-bold">
                {targetType === 'video' ? 'WebRTC Video Calls & TURN Relay' : 'WebRTC Voice Calls & ICE Config'}
              </h2>
              <p className="text-xs text-[#8696A0]">
                Real peer-to-peer RTDB WebRTC signaling + optional dedicated STUN/TURN servers
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={cfgDraft.turnServers || ''}
              onChange={(e) => setCfgDraft((p) => ({ ...p, turnServers: e.target.value }))}
              placeholder="turn:relay.domain.com:3478"
              className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
            />
            <input
              type="text"
              value={cfgDraft.turnUsername || ''}
              onChange={(e) => setCfgDraft((p) => ({ ...p, turnUsername: e.target.value }))}
              placeholder="TURN Username (optional)"
              className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
            <input
              type="password"
              value={cfgDraft.turnCredential || ''}
              onChange={(e) => setCfgDraft((p) => ({ ...p, turnCredential: e.target.value }))}
              placeholder="TURN Credential (optional)"
              className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={async () => {
                try {
                  await onSaveSystemConfig(cfgDraft);
                  showToast('WebRTC STUN/TURN configuration updated.');
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : 'Failed to update WebRTC configuration.',
                    true
                  );
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d]"
            >
              Save WebRTC ICE Config
            </button>
          </div>
          {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
          {msgToast && <p className="text-xs text-[#25D366]">{msgToast}</p>}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#8696A0]">
            Real {targetType === 'video' ? 'Video' : 'Voice'} Call Logs ({filteredCalls.length})
          </p>
          {filteredCalls.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
              No {targetType} call records logged yet.
            </div>
          ) : (
            filteredCalls.map((cl) => (
              <div
                key={cl.id}
                className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3.5 flex items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#E9EDEF]">
                    {cl.contactName} {cl.isGroupCall ? '(Group)' : ''}
                  </p>
                  <p className="text-[#8696A0]">
                    {cl.direction} · Duration: {cl.duration} · {cl.createdAtText}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingDelete({ col: 'call_logs', id: cl.id, label: `call log with ${cl.contactName}` })}
                  aria-label={`Delete call log ${cl.id}`}
                  className="p-2 rounded-lg text-[#8696A0] hover:text-rose-400"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
        {confirmModal}
      </div>
    );
  }

  if (mode === 'privacy_admin') {
    return (
      <div className="max-w-3xl rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#25D366]" />
          <div>
            <h2 className="text-base font-display font-bold">Global Privacy & Data Retention</h2>
            <p className="text-xs text-[#8696A0]">Configure platform retention periods & attachment size limits</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="text-xs text-[#8696A0]">
            Max file upload size (MB)
            <input
              type="number"
              min={1}
              max={2000}
              value={cfgDraft.maxUploadSizeMb}
              onChange={(e) =>
                setCfgDraft((p) => ({ ...p, maxUploadSizeMb: Number(e.target.value) || 300 }))
              }
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
            />
          </label>
          <label className="text-xs text-[#8696A0]">
            Default message retention (Days)
            <input
              type="number"
              min={1}
              max={3650}
              value={cfgDraft.messageRetentionDays}
              onChange={(e) =>
                setCfgDraft((p) => ({ ...p, messageRetentionDays: Number(e.target.value) || 90 }))
              }
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
            />
          </label>
        </div>
        <div className="flex items-center justify-between pt-2">
          {errToast ? (
            <span className="text-xs text-rose-400">{errToast}</span>
          ) : msgToast ? (
            <span className="text-xs text-[#25D366]">{msgToast}</span>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={async () => {
              try {
                await onSaveSystemConfig(cfgDraft);
                showToast('Global privacy & retention caps saved.');
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Failed to save retention policy.',
                  true
                );
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d]"
          >
            Save Retention Policy
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'firebase_status') {
    return (
      <div className="space-y-4 max-w-4xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-[#25D366]" />
            <div>
              <h2 className="text-base font-display font-bold">Live Firebase & Backend Diagnostics</h2>
              <p className="text-xs text-[#8696A0]">Real round-trip latency measurements across all services</p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await runFirebaseSystemHealthChecks();
                setHealth(res);
                setErrToast('');
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Diagnostics failed.', true);
              }
            }}
            className="px-3.5 py-2 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-semibold text-[#25D366] flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Re-run Diagnostics</span>
          </button>
        </div>
        {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
        <div className="space-y-2.5">
          {health.map((item) => (
            <div
              key={item.service}
              className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex items-center justify-between gap-4"
            >
              <div>
                <p className="text-sm font-semibold text-[#E9EDEF]">{item.service}</p>
                <p className="text-xs text-[#8696A0] mt-0.5">{item.detail}</p>
              </div>
              <div className="text-right shrink-0">
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                    item.status === 'operational'
                      ? 'bg-[#25D366]/15 text-[#25D366]'
                      : item.status === 'degraded'
                        ? 'bg-amber-500/15 text-amber-400'
                        : 'bg-rose-500/15 text-rose-400'
                  }`}
                >
                  {item.status}
                </span>
                <p className="text-[11px] font-mono text-[#8696A0] mt-1">{item.latencyMs} ms</p>
              </div>
            </div>
          ))}
        </div>

        <FirebaseResilienceAdminCard />
      </div>
    );
  }

  if (mode === 'storage_admin') {
    const uploadLimit = Math.max(1, Math.min(2000, Number(cfgDraft.maxUploadSizeMb) || 300));
    const retentionDays = Math.max(1, Math.min(3650, Number(cfgDraft.messageRetentionDays) || 90));
    return (
      <div className="max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-bold text-[#E9EDEF]">
              Storage &amp; Media Quota Governance
            </h2>
            <p className="text-xs text-[#8696A0]">
              Monitor indexed media collections and enforce global file size &amp; retention policies across all clients.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadCollections()}
            className="px-3.5 py-2 rounded-xl bg-[#111B21] border border-[#222E35] text-xs font-semibold text-[#25D366] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Counts</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {[
            { label: 'Indexed Messages', value: liveStats?.totalMessages ?? 0, icon: HardDrive },
            { label: 'Active Stories', value: stories.length, icon: Server },
            { label: 'Private Chats', value: chats.length, icon: Database },
            { label: 'Group Chats', value: groups.length, icon: Globe },
            { label: 'Max Upload Cap', value: `${systemConfig.maxUploadSizeMb} MB`, icon: CheckCircle2 },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.label} className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
                <Icon className="w-4 h-4 text-[#25D366] mb-2" />
                <p className="text-xs text-[#8696A0]">{card.label}</p>
                <p className="text-2xl font-display font-bold text-[#E9EDEF] mt-1 tabular-nums">
                  {card.value}
                </p>
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-[#53BDEB]" />
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Global Storage &amp; Upload Limits</h3>
              <p className="text-xs text-[#8696A0]">
                Applied immediately to attachment uploads, video sharing, and platform retention checks.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#E9EDEF]">Max Attachment Size</span>
                <span className="font-mono font-bold text-[#25D366]">{uploadLimit} MB</span>
              </div>
              <input
                type="range"
                min={20}
                max={2000}
                step={20}
                value={Math.min(2000, Math.max(20, uploadLimit))}
                onChange={(e) =>
                  setCfgDraft((p) => ({ ...p, maxUploadSizeMb: Number(e.target.value) || 300 }))
                }
                className="w-full accent-[#25D366]"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[300, 500, 1000, 2000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCfgDraft((p) => ({ ...p, maxUploadSizeMb: preset }))}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono border ${
                      uploadLimit === preset
                        ? 'border-[#25D366] bg-[#25D366]/15 text-[#25D366]'
                        : 'border-[#2A3942] bg-[#111B21] text-[#8696A0]'
                    }`}
                  >
                    {preset >= 1000 ? `${preset / 1000} GB` : `${preset} MB`}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#8696A0]">
                Enforced for direct Firebase Storage resumable uploads across videos, Reels, photos, and chat files.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#E9EDEF]">Media Retention Window</span>
                <span className="font-mono font-bold text-[#53BDEB]">{retentionDays} days</span>
              </div>
              <input
                type="number"
                min={1}
                max={3650}
                value={retentionDays}
                onChange={(e) =>
                  setCfgDraft((p) => ({
                    ...p,
                    messageRetentionDays: Math.max(1, Math.min(3650, Number(e.target.value) || 90)),
                  }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
              />
              <p className="text-[11px] text-[#8696A0]">
                Standard retention period (1 – 3,650 days) for chat media and logs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#222E35]">
            <div className="text-xs">
              {errToast && <span className="text-rose-400">{errToast}</span>}
              {msgToast && <span className="text-[#25D366]">{msgToast}</span>}
            </div>
            <button
              type="button"
              disabled={savingCfg}
              onClick={async () => {
                setSavingCfg(true);
                try {
                  const normalized: SystemConfig = {
                    ...cfgDraft,
                    maxUploadSizeMb: uploadLimit,
                    messageRetentionDays: retentionDays,
                  };
                  await onSaveSystemConfig(normalized);
                  await onAuditLog(
                    'update_storage_policy',
                    'app_config/system',
                    `maxUploadSizeMb=${uploadLimit}, messageRetentionDays=${retentionDays}`
                  );
                  showToast('Storage upload & retention policy saved.');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Failed to save storage policy.', true);
                } finally {
                  setSavingCfg(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold disabled:opacity-50"
            >
              {savingCfg ? 'Saving...' : 'Save Storage Policy'}
            </button>
          </div>
        </div>

        <CloudStorageAdminPanel />
      </div>
    );
  }

  if (mode === 'api_management') {
    const resolvedInfo = resolveApiBaseUrl();
    const packagedShell = isPackagedAppOrigin();
    const endpoints = [
      { id: 'health', label: 'GET /api/health', url: '/api/health', desc: 'Core API & runtime status' },
      { id: 'mkt_health', label: 'GET /api/marketplace/health', url: '/api/marketplace/health', desc: 'Marketplace service & storage mode' },
      { id: 'mkt_public', label: 'GET /api/marketplace/public-info', url: '/api/marketplace/public-info', desc: 'Marketplace public config JSON' },
      { id: 'quota_guard', label: 'GET /api/quota-guard/status', url: '/api/quota-guard/status', desc: 'Quota Guard status endpoint' },
      { id: 'session', label: 'GET /api/session-context', url: '/api/session-context', desc: 'Session context route' },
      { id: 'version', label: 'GET /api/version', url: '/api/version', desc: 'Deployed backend version' },
    ];

    const probeEndpoint = async (ep: { id: string; url: string }) => {
      const target = resolveApiUrl(ep.url);
      const started = performance.now();
      try {
        const res = await fetch(target, { cache: 'no-store', headers: { Accept: 'application/json' } });
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const txt = await res.text();
        const isHtmlFallback = ct.includes('text/html') || txt.trimStart().startsWith('<');
        let isValidJson = false;
        let parsedSummary = txt.slice(0, 260);
        if (!isHtmlFallback) {
          try {
            const parsed = JSON.parse(txt);
            isValidJson = true;
            parsedSummary = JSON.stringify(parsed, null, 2).slice(0, 500);
          } catch {
            isValidJson = false;
          }
        }
        const ok = res.ok && !isHtmlFallback && isValidJson;
        setApiResults((p) => ({
          ...p,
          [ep.id]: {
            ok,
            status: res.status,
            latencyMs,
            contentType: ct || 'unknown',
            isHtmlFallback,
            summary: isHtmlFallback
              ? `HTML returned instead of JSON (HTTP ${res.status}). Check Netlify Functions redirect or VITE_API_BASE_URL.`
              : parsedSummary,
            checkedAtMs: Date.now(),
          },
        }));
      } catch (err) {
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        setApiResults((p) => ({
          ...p,
          [ep.id]: {
            ok: false,
            status: 0,
            latencyMs,
            contentType: 'network-error',
            isHtmlFallback: false,
            summary: `Request failed: ${err instanceof Error ? err.message : 'Network error'}`,
            checkedAtMs: Date.now(),
          },
        }));
      }
      setApiTelemetry(getApiHealthTelemetry());
    };

    const runAllEndpointChecks = async () => {
      setCheckingAllApis(true);
      try {
        await Promise.all(endpoints.map((ep) => probeEndpoint(ep)));
      } finally {
        setCheckingAllApis(false);
      }
    };

    const checkedList = Object.values(apiResults);
    const healthyCount = checkedList.filter((r) => r.ok).length;
    const htmlFallbackCount = checkedList.filter((r) => r.isHtmlFallback).length;
    const overallStatus: 'unknown' | 'online' | 'degraded' | 'offline' =
      checkedList.length === 0
        ? 'unknown'
        : healthyCount === checkedList.length
          ? 'online'
          : healthyCount > 0
            ? 'degraded'
            : 'offline';

    const lastProbeSuccessMs = checkedList
      .filter((r) => r.ok)
      .reduce<number | null>((acc, r) => (acc === null || r.checkedAtMs > acc ? r.checkedAtMs : acc), null);
    const effectiveLastSuccessMs =
      lastProbeSuccessMs && (!apiTelemetry.lastSuccessMs || lastProbeSuccessMs > apiTelemetry.lastSuccessMs)
        ? lastProbeSuccessMs
        : apiTelemetry.lastSuccessMs;

    return (
      <div className="space-y-4 max-w-4xl">
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#25D366]" />
              <div>
                <h2 className="text-base font-display font-bold">API Health Monitor</h2>
                <p className="text-xs text-[#8696A0]">
                  Live backend JSON health, Marketplace endpoint availability, and error logs
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                  overallStatus === 'online'
                    ? 'bg-emerald-500/15 text-[#25D366] border-emerald-500/40'
                    : overallStatus === 'degraded'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      : overallStatus === 'offline'
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                        : 'bg-[#202C33] text-[#8696A0] border-[#2A3942]'
                }`}
              >
                {overallStatus === 'online' ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : overallStatus === 'degraded' ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : overallStatus === 'offline' ? (
                  <XCircle className="w-3.5 h-3.5" />
                ) : (
                  <Globe className="w-3.5 h-3.5" />
                )}
                {overallStatus === 'online'
                  ? 'API Online'
                  : overallStatus === 'degraded'
                    ? 'API Degraded'
                    : overallStatus === 'offline'
                      ? 'API Offline'
                      : 'Not Checked Yet'}
              </span>
              <button
                type="button"
                disabled={checkingAllApis}
                onClick={() => void runAllEndpointChecks()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingAllApis ? 'animate-spin' : ''}`} />
                {checkingAllApis ? 'Checking...' : 'Check All Endpoints'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
              <p className="text-[#8696A0] mb-1">Endpoint Availability</p>
              <p className="font-mono font-bold text-[#E9EDEF]">
                {checkedList.length > 0 ? `${healthyCount} / ${endpoints.length} JSON OK` : 'Run Check All'}
              </p>
              {htmlFallbackCount > 0 && (
                <p className="text-[11px] text-rose-400 mt-0.5">
                  {htmlFallbackCount} returned HTML instead of JSON
                </p>
              )}
            </div>
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
              <p className="text-[#8696A0] mb-1">Last Successful Connection</p>
              <p className="font-mono font-semibold text-[#25D366]">
                {effectiveLastSuccessMs
                  ? new Date(effectiveLastSuccessMs).toLocaleTimeString()
                  : 'No successful call yet'}
              </p>
              {apiTelemetry.lastSuccessLatencyMs !== null && (
                <p className="text-[11px] text-[#8696A0] mt-0.5">
                  Last latency: {apiTelemetry.lastSuccessLatencyMs}ms
                </p>
              )}
            </div>
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
              <p className="text-[#8696A0] mb-1">Captured Error Logs</p>
              <p className="font-mono font-bold text-[#E9EDEF]">
                {apiTelemetry.errorLogs.length} recent
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-[#25D366]" />
            <div>
              <h2 className="text-base font-display font-bold">Mobile APK & Production API Routing</h2>
              <p className="text-xs text-[#8696A0]">
                Standalone Android APKs and split-origin deploys require an HTTPS backend URL in <code className="text-[#E9EDEF]">VITE_API_BASE_URL</code> or below.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
              <p className="text-[#8696A0] mb-1">Execution Origin</p>
              <p className="font-mono font-semibold text-[#E9EDEF]">
                {packagedShell ? 'Packaged APK / Native Shell' : 'Web / Same-Origin Server'}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
              <p className="text-[#8696A0] mb-1">Active Resolution Source</p>
              <p className="font-mono font-semibold text-[#25D366]">{resolvedInfo.source}</p>
            </div>
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
              <p className="text-[#8696A0] mb-1">Resolved API Base</p>
              <p className="font-mono text-[#E9EDEF] truncate">
                {resolvedInfo.baseUrl || (packagedShell ? 'Not configured' : 'Same-Origin (/)')}
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-[#222E35]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="block text-xs font-semibold text-[#E9EDEF]">
                  Global Production APK Backend URL (Firestore Auto-Discovery)
                </label>
                <p className="text-[11px] text-[#8696A0]">
                  Saved in Firebase so all installed release APKs automatically discover your deployed HTTPS Express/AI server.
                </p>
              </div>
              {typeof window !== 'undefined' &&
                window.location.protocol === 'https:' &&
                !isPreviewAuthGatedUrl(window.location.origin) &&
                normalizeConfiguredApiBaseUrl(window.location.origin, { allowLoopback: false }) && (
                  <button
                    type="button"
                    onClick={() => setGlobalBackendDraft(window.location.origin)}
                    className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-semibold text-[#25D366]"
                  >
                    Use Current HTTPS Origin
                  </button>
                )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={globalBackendDraft}
                onChange={(e) => setGlobalBackendDraft(e.target.value)}
                placeholder="https://your-production-server.run.app"
                className="flex-1 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
              <button
                type="button"
                disabled={savingGlobalBackend}
                onClick={async () => {
                  const trimmed = globalBackendDraft.trim();
                  if (trimmed) {
                    if (isPreviewAuthGatedUrl(trimmed)) {
                      showToast(
                        'Protected preview URLs (ais-dev-*) require browser login and cannot serve APKs. Enter your published HTTPS URL.',
                        true
                      );
                      return;
                    }
                    const clean = normalizeConfiguredApiBaseUrl(trimmed, { allowLoopback: false });
                    if (!clean) {
                      showToast('Enter a valid public HTTPS URL (localhost is not allowed for APKs).', true);
                      return;
                    }
                    setSavingGlobalBackend(true);
                    try {
                      await onSaveSystemConfig({
                        ...systemConfig,
                        publicBackendUrl: clean,
                      });
                      if (branding) {
                        await saveAppBrandingToFirestore({
                          ...branding,
                          publicBackendUrl: clean,
                        });
                      }
                      setDiscoveredPublicBackendUrl(clean);
                      setGlobalBackendDraft(clean);
                      await onAuditLog(
                        'save_global_apk_backend',
                        'app_config/system+branding',
                        `Set global publicBackendUrl=${clean}`
                      );
                      showToast(`Global APK Backend URL saved: ${clean}`);
                    } catch (err) {
                      showToast(
                        err instanceof Error ? err.message : 'Failed to save global APK backend URL.',
                        true
                      );
                    } finally {
                      setSavingGlobalBackend(false);
                    }
                  } else {
                    setSavingGlobalBackend(true);
                    try {
                      await onSaveSystemConfig({
                        ...systemConfig,
                        publicBackendUrl: '',
                      });
                      if (branding) {
                        await saveAppBrandingToFirestore({
                          ...branding,
                          publicBackendUrl: '',
                        });
                      }
                      clearDiscoveredPublicBackendUrl();
                      setGlobalBackendDraft('');
                      await onAuditLog(
                        'clear_global_apk_backend',
                        'app_config/system+branding',
                        'Cleared global publicBackendUrl'
                      );
                      showToast('Cleared global APK backend URL.');
                    } catch (err) {
                      showToast(
                        err instanceof Error ? err.message : 'Failed to clear global APK backend URL.',
                        true
                      );
                    } finally {
                      setSavingGlobalBackend(false);
                    }
                  }
                }}
                className="px-4 h-10 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold shrink-0 disabled:opacity-50"
              >
                {savingGlobalBackend ? 'Saving...' : 'Save Global URL'}
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#222E35]">
            <label className="block text-xs font-semibold text-[#E9EDEF]">
              Device Runtime HTTPS Backend Override (This Device Only)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={apiBaseDraft}
                onChange={(e) => setApiBaseDraft(e.target.value)}
                placeholder="https://your-deployed-server.run.app"
                className="flex-1 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
              <button
                type="button"
                onClick={() => {
                  try {
                    const saved = setRuntimeApiBaseUrlOverride(apiBaseDraft);
                    setApiBaseDraft(saved);
                    showToast(
                      saved
                        ? `Runtime API Base URL set to ${saved}`
                        : 'Cleared runtime API override (using default build/origin routing).'
                    );
                  } catch (err) {
                    showToast(
                      err instanceof Error ? err.message : 'Invalid backend URL.',
                      true
                    );
                  }
                }}
                className="px-4 h-10 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] text-xs font-bold shrink-0"
              >
                Save Override
              </button>
            </div>
            <p className="text-[11px] text-[#8696A0]">
              For distributed release APKs or Netlify split deploys, set <code className="text-[#E9EDEF]">VITE_API_BASE_URL</code> during build or save the Global Production Backend URL above. Never use <code className="text-[#E9EDEF]">localhost</code> or preview-gated URLs.
            </p>
            {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
            {msgToast && <p className="text-xs text-[#25D366]">{msgToast}</p>}
          </div>
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#25D366]" />
            <div>
              <h2 className="text-base font-display font-bold">Backend API Endpoint Tester</h2>
              <p className="text-xs text-[#8696A0]">
                Verify core and Marketplace API routes return valid JSON (never HTML) in the active runtime
              </p>
            </div>
          </div>
          {endpoints.map((ep) => {
            const result = apiResults[ep.id];
            return (
              <div
                key={ep.id}
                className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs text-[#E9EDEF] font-semibold">{ep.label}</span>
                      {result && (
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold ${
                            result.ok
                              ? 'bg-emerald-500/15 text-[#25D366]'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {result.isHtmlFallback
                            ? `HTML FALLBACK (${result.status})`
                            : `HTTP ${result.status || 'ERR'}`}{' '}
                          · {result.latencyMs}ms
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#8696A0]">{ep.desc}</p>
                    <p className="text-[11px] font-mono text-[#667781] truncate">
                      {resolveApiUrl(ep.url)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void probeEndpoint(ep)}
                    className="px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold shrink-0"
                  >
                    Test Endpoint
                  </button>
                </div>
                {result && (
                  <pre
                    className={`text-[11px] font-mono whitespace-pre-wrap break-all p-2.5 rounded-lg bg-[#111B21] border ${
                      result.ok
                        ? 'text-[#25D366] border-emerald-500/20'
                        : 'text-rose-300 border-rose-500/30'
                    }`}
                  >
                    {result.summary}
                  </pre>
                )}
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-bold">Recent API Error Logs</h2>
              <p className="text-xs text-[#8696A0]">
                Session-captured backend errors, timeouts, and HTML-fallback events
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setApiTelemetry(getApiHealthTelemetry())}
                className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                Refresh
              </button>
              {apiTelemetry.errorLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearApiHealthTelemetry();
                    setApiTelemetry(getApiHealthTelemetry());
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-rose-500/20 border border-[#2A3942] text-xs text-rose-300"
                >
                  Clear Logs
                </button>
              )}
            </div>
          </div>

          {apiTelemetry.errorLogs.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#0B141A] border border-[#222E35] text-xs text-[#8696A0] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" />
              <span>No API errors recorded in this session.</span>
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {apiTelemetry.errorLogs.map((entry, idx) => (
                <div
                  key={`${entry.timestampMs}-${idx}`}
                  className="p-3 rounded-xl bg-[#0B141A] border border-rose-500/25 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-rose-300">
                      {entry.method} · {entry.code} (HTTP {entry.status || 'ERR'})
                    </span>
                    <span className="font-mono text-[11px] text-[#8696A0]">
                      {new Date(entry.timestampMs).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#E9EDEF] break-all">{entry.url}</p>
                  <p className="text-[11px] text-[#8696A0]">{entry.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // mode === 'backups'
  return (
    <div className="max-w-3xl rounded-2xl bg-[#111B21] border border-[#222E35] p-6 space-y-4">
      <div className="flex items-center gap-2.5">
        <Download className="w-5 h-5 text-[#25D366]" />
        <div>
          <h2 className="text-base font-display font-bold">Full Firebase Backup & Export</h2>
          <p className="text-xs text-[#8696A0]">
            Export users, chats, groups, stories, communities, videos, reports & system config as a real JSON archive
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={backupBusy}
        onClick={async () => {
          setBackupBusy(true);
          try {
            const json = await exportFullFirebaseAdminBackup();
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `chat-with-friend-backup-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            await onAuditLog('export_backup', 'all_collections', 'Downloaded full Firebase JSON backup');
            setMsgToast('JSON backup exported cleanly.');
            window.setTimeout(() => setMsgToast(''), 3000);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Backup export failed.', true);
          } finally {
            setBackupBusy(false);
          }
        }}
        className="px-5 py-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-2 disabled:opacity-50"
      >
        <Download className="w-4 h-4" />
        <span>{backupBusy ? 'Generating Backup...' : 'Download Full Firebase JSON Backup'}</span>
      </button>
      {errToast && <p className="text-xs text-rose-400">{errToast}</p>}
      {msgToast && <p className="text-xs text-[#25D366]">{msgToast}</p>}
    </div>
  );
};
