import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  type ApkReleaseConfig,
  DEFAULT_APK_RELEASE_CONFIG,
  type UpdateAdminStatsResponse,
  type AppUpdateMode,
  fetchAdminUpdateStats,
  fetchApkReleaseConfig,
  formatApkFileSize,
  publishUpdateReleaseAdmin,
  saveApkReleaseConfig,
  validateTelegramChannelUrl,
} from '../services/apkInstallService';

export interface NexusUpdateManagementAddonProps {
  adminEmail?: string;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

export const NexusUpdateManagementAddon: React.FC<NexusUpdateManagementAddonProps> = ({
  adminEmail = '',
  onAuditLog,
}) => {
  const [cfg, setCfg] = useState<ApkReleaseConfig>(DEFAULT_APK_RELEASE_CONFIG);
  const [stats, setStats] = useState<UpdateAdminStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [fsCfg, adminStats] = await Promise.all([
        fetchApkReleaseConfig(),
        fetchAdminUpdateStats().catch(() => null),
      ]);
      setCfg({
        ...DEFAULT_APK_RELEASE_CONFIG,
        ...fsCfg,
        ...(adminStats?.meta && (adminStats.meta.updatedAtMs || 0) >= (fsCfg.updatedAtMs || 0)
          ? adminStats.meta
          : {}),
      });
      if (adminStats) setStats(adminStats);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handlePublish = async (publishState?: boolean) => {
    setSaving(true);
    setNotice(null);
    const trimmedTelegram = (cfg.telegramChannelUrl || '').trim();
    if (trimmedTelegram && !validateTelegramChannelUrl(trimmedTelegram)) {
      setNotice({ ok: false, msg: 'Telegram URL must start with https://t.me/ or https://telegram.me/' });
      setSaving(false);
      return;
    }

    const nextCfg: ApkReleaseConfig = {
      ...cfg,
      isPublished: publishState !== undefined ? publishState : cfg.isPublished !== false,
      publishedAtMs: (publishState ?? cfg.isPublished) ? Date.now() : cfg.publishedAtMs || 0,
      releaseDate: cfg.releaseDate || new Date().toISOString().slice(0, 10),
      createdBy: adminEmail || cfg.createdBy || 'admin',
      updatedAtMs: Date.now(),
    };

    try {
      await Promise.all([
        saveApkReleaseConfig(nextCfg),
        publishUpdateReleaseAdmin({ ...nextCfg, recordHistory: true }),
      ]);
      setCfg(nextCfg);
      setNotice({
        ok: true,
        msg: nextCfg.isPublished
          ? `Published v${nextCfg.versionName} (build ${nextCfg.versionCode}) — mode: ${nextCfg.updateMode?.toUpperCase()}.`
          : `Release v${nextCfg.versionName} saved as unpublished draft.`,
      });
      void onAuditLog?.(
        'update_center_publish',
        `v${nextCfg.versionName}`,
        `mode=${nextCfg.updateMode}; published=${String(nextCfg.isPublished)}`
      );
      await loadAll();
    } catch (err) {
      setNotice({
        ok: false,
        msg: err instanceof Error ? err.message : 'Unable to save/publish update metadata.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-6 flex items-center gap-2 text-xs text-[#AEBAC1]">
        <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
        <span>Loading NEXUS Update Management...</span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#25D366]/35 p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#25D366]" />
            NEXUS UPDATE MANAGEMENT (Auto Update Pro & Telegram APK)
          </h3>
          <p className="text-[11px] text-[#8696A0]">
            Configure Telegram APK channel, update mode, minimum supported build, SHA-256, and live download statistics.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Stats
        </button>
      </div>

      {/* Live Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
          <p className="text-[10px] uppercase text-[#8696A0]">APK Downloads</p>
          <p className="text-lg font-bold text-[#25D366] tabular-nums">
            {stats?.stats.downloadCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
          <p className="text-[10px] uppercase text-[#8696A0]">Completed</p>
          <p className="text-lg font-bold text-white tabular-nums">
            {stats?.stats.completedCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
          <p className="text-[10px] uppercase text-[#8696A0]">Telegram Clicks</p>
          <p className="text-lg font-bold text-[#26A5E4] tabular-nums">
            {stats?.stats.telegramClickCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
          <p className="text-[10px] uppercase text-[#8696A0]">Server APK</p>
          <p className="text-xs font-bold text-white mt-1">
            {stats?.serverApkAvailable
              ? formatApkFileSize(stats.serverApkSizeBytes)
              : 'Not uploaded'}
          </p>
        </div>
      </div>

      {/* Release Configuration Form */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">Latest Version Name</span>
          <input
            type="text"
            value={cfg.versionName}
            onChange={(e) => setCfg({ ...cfg, versionName: e.target.value })}
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">Latest Version Code</span>
          <input
            type="number"
            min={1}
            value={cfg.versionCode}
            onChange={(e) => setCfg({ ...cfg, versionCode: Number(e.target.value) || 1 })}
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">Min Supported Version Code</span>
          <input
            type="number"
            min={0}
            value={cfg.minimumSupportedVersionCode || 0}
            onChange={(e) =>
              setCfg({ ...cfg, minimumSupportedVersionCode: Number(e.target.value) || 0 })
            }
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">Update Mode</span>
          <select
            value={cfg.updateMode || 'optional'}
            onChange={(e) => setCfg({ ...cfg, updateMode: e.target.value as AppUpdateMode })}
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          >
            <option value="optional">Optional</option>
            <option value="recommended">Recommended</option>
            <option value="force">Force (Required below min build)</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">Release Date</span>
          <input
            type="date"
            value={cfg.releaseDate || ''}
            onChange={(e) => setCfg({ ...cfg, releaseDate: e.target.value })}
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">File Size Label</span>
          <input
            type="text"
            placeholder="e.g. 24.5 MB"
            value={cfg.fileSizeLabel || ''}
            onChange={(e) => setCfg({ ...cfg, fileSizeLabel: e.target.value })}
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">Telegram APK Channel URL (https://t.me/...)</span>
          <input
            type="url"
            placeholder="https://t.me/your_nexus_channel"
            value={cfg.telegramChannelUrl || ''}
            onChange={(e) => setCfg({ ...cfg, telegramChannelUrl: e.target.value })}
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[#8696A0] font-semibold">Direct HTTPS APK URL (optional)</span>
          <input
            type="url"
            placeholder="https://cdn.example.com/nexus-latest.apk"
            value={cfg.externalApkUrl}
            onChange={(e) => setCfg({ ...cfg, externalApkUrl: e.target.value })}
            className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
          />
        </label>
      </div>

      <label className="space-y-1 text-xs block">
        <span className="text-[#8696A0] font-semibold">SHA-256 Checksum (optional)</span>
        <input
          type="text"
          maxLength={64}
          placeholder="64-character hex checksum"
          value={cfg.sha256}
          onChange={(e) => setCfg({ ...cfg, sha256: e.target.value })}
          className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white font-mono"
        />
      </label>

      <label className="space-y-1 text-xs block">
        <span className="text-[#8696A0] font-semibold">Release Notes</span>
        <textarea
          rows={3}
          value={cfg.releaseNotes}
          onChange={(e) => setCfg({ ...cfg, releaseNotes: e.target.value })}
          placeholder="Highlights, fixes, and compatibility notes..."
          className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white resize-none"
        />
      </label>

      <div className="flex items-center gap-4 text-xs flex-wrap">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.enabled}
            onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })}
            className="accent-[#25D366]"
          />
          <span className="text-white font-semibold">Update System Enabled</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.signingVerified)}
            onChange={(e) => setCfg({ ...cfg, signingVerified: e.target.checked })}
            className="accent-[#25D366]"
          />
          <span className="text-white font-semibold">APK Signing Verified</span>
        </label>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold ${
            notice.ok
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
          }`}
        >
          {notice.msg}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handlePublish(true)}
          className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          Save & Publish Release
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handlePublish(false)}
          className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-white"
        >
          Save Unpublished Draft
        </button>
      </div>

      {stats && stats.history.length > 0 && (
        <div className="border-t border-[#2A3942] pt-3 space-y-2">
          <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-[#25D366]" /> Published Update History ({stats.history.length})
          </h4>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {stats.history.map((h) => (
              <div
                key={h.id}
                className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold text-white">v{h.versionName}</span>
                  <span className="text-[#8696A0]">b{h.versionCode}</span>
                  <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-[#202C33] text-[#25D366] font-bold">
                    {h.updateMode}
                  </span>
                  {!h.isPublished && (
                    <span className="text-[10px] text-amber-300 font-semibold">Draft</span>
                  )}
                </div>
                <span className="text-[#8696A0] tabular-nums shrink-0">
                  {h.downloadCount || 0} dl · {h.releaseDate}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 flex items-start gap-2 text-[11px] text-amber-200">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <span>
          Android package ID: <code className="font-mono">com.nexus.chatwithfriend</code>. No release keystore (.jks) is stored in this repository — sign APKs externally via your own keystore in CI/local build before uploading.
        </span>
      </div>
    </div>
  );
};
