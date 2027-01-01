import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Cloud,
  Database,
  ExternalLink,
  Flame,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  AdminHybridStorageOverview,
  AdminR2CredentialsOverview,
  cleanupExpiredStoryMedia,
  fetchAdminHybridStorageOverview,
  fetchAdminR2CredentialsOverview,
  retryAdminStorageBackups,
  saveAdminR2Credentials,
  testAdminR2Connection,
  updateAdminHybridStorageConfig,
} from '../services/hybridStorageService';

function formatBytesHuman(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const CloudStorageAdminPanel: React.FC = () => {
  const [data, setData] = useState<AdminHybridStorageOverview | null>(null);
  const [r2Creds, setR2Creds] = useState<AdminR2CredentialsOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [actionBusy, setActionBusy] = useState<'retry' | 'cleanup' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs: number; detail: string; error?: string } | null>(null);

  // Form Fields
  const [accountId, setAccountId] = useState('');
  const [bucketName, setBucketName] = useState('');
  const [accessKeyId, setAccessKeyId] = useState('');
  const [secretAccessKey, setSecretAccessKey] = useState('');
  const [publicUrl, setPublicUrl] = useState('');
  const [r2Enabled, setR2Enabled] = useState(true);
  const [storagePriority, setStoragePriority] = useState<
    'firebase_primary_r2_failover' | 'r2_primary_firebase_failover' | 'firebase_only' | 'r2_only'
  >('firebase_primary_r2_failover');

  // Policy Settings
  const [thresholdDraft, setThresholdDraft] = useState(80);
  const [autoAvatars, setAutoAvatars] = useState(true);
  const [autoDocs, setAutoDocs] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [overview, creds] = await Promise.all([
        fetchAdminHybridStorageOverview().catch(() => null),
        fetchAdminR2CredentialsOverview().catch(() => null),
      ]);
      if (overview) {
        setData(overview);
        setThresholdDraft(overview.policy.warningThresholdPct);
        setAutoAvatars(overview.policy.autoBackupAvatars);
        setAutoDocs(overview.policy.autoBackupDocuments);
      }
      if (creds) {
        setR2Creds(creds);
        setAccountId(creds.accountId || '');
        setBucketName(creds.bucketName || '');
        setAccessKeyId(creds.accessKeyId || '');
        setPublicUrl(creds.publicUrl || '');
        setR2Enabled(creds.enabled);
        setStoragePriority(creds.priority || 'firebase_primary_r2_failover');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Super Admin authorization required to load storage control center.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const showToast = (msg: string, isError = false) => {
    if (isError) {
      setError(msg);
      window.setTimeout(() => setError(''), 4500);
    } else {
      setNotice(msg);
      window.setTimeout(() => setNotice(''), 3500);
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCreds(true);
    setError('');
    setTestResult(null);
    try {
      await saveAdminR2Credentials({
        accountId,
        bucketName,
        accessKeyId,
        ...(secretAccessKey.trim() ? { secretAccessKey: secretAccessKey.trim() } : {}),
        publicUrl,
        enabled: r2Enabled,
        priority: storagePriority,
      });
      showToast('Cloudflare R2 storage credentials securely encrypted and saved.');
      setSecretAccessKey('');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save R2 credentials.', true);
    } finally {
      setSavingCreds(false);
    }
  };

  const handleTestR2 = async () => {
    setTestingConnection(true);
    setTestResult(null);
    setError('');
    try {
      const res = await testAdminR2Connection(
        accountId && bucketName && accessKeyId
          ? {
              accountId,
              bucketName,
              accessKeyId,
              secretAccessKey,
            }
          : undefined
      );
      setTestResult(res);
      if (res.ok) {
        showToast(res.detail || 'Cloudflare R2 connection verified successfully.');
      } else {
        showToast(res.error || res.detail || 'Connection test failed.', true);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Connection test request failed.', true);
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSavePolicy = async () => {
    setSavingPolicy(true);
    setError('');
    try {
      const updated = await updateAdminHybridStorageConfig({
        warningThresholdPct: thresholdDraft,
        autoBackupAvatars: autoAvatars,
        autoBackupDocuments: autoDocs,
        preferredStorageMode: storagePriority.includes('r2') ? 'hybrid_r2' : 'firebase_only',
      });
      setData((prev) => (prev ? { ...prev, policy: updated } : prev));
      showToast('Storage policy and failover thresholds saved successfully.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save storage configuration.', true);
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleRetryBackups = async () => {
    setActionBusy('retry');
    setError('');
    try {
      const res = await retryAdminStorageBackups();
      showToast(
        `Backup retry completed: ${res.succeeded} succeeded, ${res.failed} failed (${res.remaining} remaining).`
      );
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Retry failed.', true);
    } finally {
      setActionBusy(null);
    }
  };

  const handleCleanupStories = async () => {
    setActionBusy('cleanup');
    setError('');
    try {
      const count = await cleanupExpiredStoryMedia();
      showToast(`Cleaned up ${count} expired Story media object(s) from storage.`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Story cleanup failed.', true);
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 sm:p-6 space-y-6 text-[#E9EDEF]">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#222E35]">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5 text-[#25D366]" />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#25D366]/10 text-[#25D366] text-[11px] font-bold mb-1">
              <Zap className="w-3 h-3" />
              <span>Smart Dual Cloud Storage System</span>
            </div>
            <h2 className="text-lg font-bold text-white tracking-tight">NEXUS SMART STORAGE CONTROL CENTER</h2>
            <p className="text-xs text-[#8696A0]">
              Unified Multi-Cloud Media Pipeline: Firebase Storage (Primary) + Cloudflare R2 (Secondary Automatic Failover)
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void load()}
          className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-2"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#25D366]' : ''}`} />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-300 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 p-3.5 text-xs text-[#25D366] flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Provider Health & Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Firebase Storage Card */}
        <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 flex items-center justify-center text-amber-400">
                <Flame className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">Firebase Storage (Primary)</h4>
                <p className="text-[11px] font-mono text-[#8696A0]">
                  {r2Creds?.firebaseBucket || 'gen-lang-client-0877564950.firebasestorage.app'}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30">
              Active / Preferred
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs bg-[#111B21] rounded-xl p-3 border border-[#1E2A32]">
            <div>
              <span className="text-[#8696A0] block text-[11px]">Daily Quota</span>
              <span className="font-mono text-white font-semibold">5 GB / day (Free Tier)</span>
            </div>
            <div>
              <span className="text-[#8696A0] block text-[11px]">Failover Trigger</span>
              <span className="font-mono text-[#25D366] font-semibold">Auto R2 on 429/Exhaustion</span>
            </div>
          </div>
          <p className="text-[11px] text-[#8696A0]">
            Normal operations upload directly to Firebase Storage. If Firebase returns quota exhaustion, uploads smoothly transition to Cloudflare R2 without user disruption.
          </p>
        </div>

        {/* Cloudflare R2 Card */}
        <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#F38020]/15 flex items-center justify-center text-[#F38020]">
                <Cloud className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">Cloudflare R2 (Secondary / S3)</h4>
                <p className="text-[11px] font-mono text-[#8696A0]">
                  {r2Creds?.configured ? r2Creds.bucketName : 'Credentials pending setup'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                r2Creds?.configured
                  ? 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}
            >
              {r2Creds?.configured ? (r2Enabled ? 'Ready for Failover' : 'Disabled') : 'Awaiting Keys'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs bg-[#111B21] rounded-xl p-3 border border-[#1E2A32]">
            <div>
              <span className="text-[#8696A0] block text-[11px]">R2 Free Storage</span>
              <span className="font-mono text-white font-semibold">10 GB / month (Zero Egress)</span>
            </div>
            <div>
              <span className="text-[#8696A0] block text-[11px]">S3 API Host</span>
              <span className="font-mono text-[#53BDEB] truncate block">
                {r2Creds?.endpointHost || 'account.r2.cloudflarestorage.com'}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-[#8696A0]">
            Cloudflare R2 provides zero-egress cost S3-compatible object storage with direct presigned uploads for chats, media, reels, stories, and documents.
          </p>
        </div>
      </div>

      {/* Cloudflare R2 Credentials & Configuration Form */}
      <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#25D366]" />
            <div>
              <h3 className="text-sm font-bold text-white">Cloudflare R2 S3 API Connection &amp; Credentials</h3>
              <p className="text-xs text-[#8696A0]">
                All secret keys are encrypted with AES-256-GCM on the server and never exposed in client code.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testingConnection}
              onClick={handleTestR2}
              className="px-3.5 py-1.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#53BDEB] inline-flex items-center gap-1.5"
            >
              {testingConnection ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
              <span>Test Connection</span>
            </button>
          </div>
        </div>

        {testResult && (
          <div
            className={`p-3.5 rounded-xl text-xs border flex items-start gap-2.5 ${
              testResult.ok
                ? 'bg-[#25D366]/10 border-[#25D366]/30 text-emerald-200'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
            }`}
          >
            {testResult.ok ? <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />}
            <div>
              <div className="font-semibold">{testResult.detail}</div>
              {testResult.error && <div className="text-[11px] text-rose-300 mt-0.5">{testResult.error}</div>}
              {testResult.latencyMs > 0 && <div className="text-[11px] text-[#8696A0] mt-0.5">Probe latency: {testResult.latencyMs} ms</div>}
            </div>
          </div>
        )}

        <form onSubmit={handleSaveCredentials} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <label className="text-[#8696A0] font-medium">Cloudflare R2 Account ID</label>
              <input
                type="text"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                placeholder="e.g. 8f4a123bc456def789..."
                className="w-full rounded-xl bg-[#111B21] border border-[#222E35] text-white px-3 py-2.5 font-mono focus:outline-none focus:border-[#25D366]"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-[#8696A0] font-medium">R2 Bucket Name</label>
              <input
                type="text"
                value={bucketName}
                onChange={(e) => setBucketName(e.target.value)}
                placeholder="e.g. nexus-chat-media"
                className="w-full rounded-xl bg-[#111B21] border border-[#222E35] text-white px-3 py-2.5 font-mono focus:outline-none focus:border-[#25D366]"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-[#8696A0] font-medium">R2 Access Key ID</label>
              <input
                type="text"
                value={accessKeyId}
                onChange={(e) => setAccessKeyId(e.target.value)}
                placeholder="e.g. 4a8b...2f1"
                className="w-full rounded-xl bg-[#111B21] border border-[#222E35] text-white px-3 py-2.5 font-mono focus:outline-none focus:border-[#25D366]"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-[#8696A0] font-medium">
                R2 Secret Access Key {r2Creds?.secretAccessKeyMasked ? `(Current: ${r2Creds.secretAccessKeyMasked})` : ''}
              </label>
              <input
                type="password"
                value={secretAccessKey}
                onChange={(e) => setSecretAccessKey(e.target.value)}
                placeholder={r2Creds?.secretAccessKeyMasked ? 'Leave blank to preserve existing key' : 'Enter secret key'}
                className="w-full rounded-xl bg-[#111B21] border border-[#222E35] text-white px-3 py-2.5 font-mono focus:outline-none focus:border-[#25D366]"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label className="text-[#8696A0] font-medium">
                Public Delivery Domain / Custom Domain (Optional)
              </label>
              <input
                type="url"
                value={publicUrl}
                onChange={(e) => setPublicUrl(e.target.value)}
                placeholder="https://pub-xxxxxx.r2.dev or https://media.yourdomain.com"
                className="w-full rounded-xl bg-[#111B21] border border-[#222E35] text-white px-3 py-2.5 font-mono focus:outline-none focus:border-[#25D366]"
              />
              <p className="text-[11px] text-[#8696A0]">
                If omitted, secure signed URLs are generated automatically for media access.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 cursor-pointer text-xs text-[#AEBAC1]">
              <input
                type="checkbox"
                checked={r2Enabled}
                onChange={(e) => setR2Enabled(e.target.checked)}
                className="w-4 h-4 rounded text-[#25D366] bg-[#111B21] border-[#222E35] focus:ring-0"
              />
              <span>Enable Cloudflare R2 Secondary Provider</span>
            </label>

            <button
              type="submit"
              disabled={savingCreds}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-[#0B141A] text-xs font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              {savingCreds ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>Save R2 Credentials</span>
            </button>
          </div>
        </form>
      </div>

      {/* Failover Priority & Routing Policies */}
      <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="w-5 h-5 text-[#53BDEB]" />
          <div>
            <h3 className="text-sm font-bold text-white">Storage Failover Priority &amp; Policy</h3>
            <p className="text-xs text-[#8696A0]">Configure automated failover rules between Firebase Storage and Cloudflare R2.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            {
              id: 'firebase_primary_r2_failover',
              label: 'Firebase Primary',
              subtitle: 'Auto R2 Failover (Recommended)',
            },
            {
              id: 'r2_primary_firebase_failover',
              label: 'Cloudflare R2 Primary',
              subtitle: 'Firebase Fallback',
            },
            {
              id: 'firebase_only',
              label: 'Firebase Only',
              subtitle: 'No external failover',
            },
            {
              id: 'r2_only',
              label: 'Cloudflare R2 Only',
              subtitle: 'Direct R2 exclusive',
            },
          ].map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setStoragePriority(mode.id as typeof storagePriority)}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                storagePriority === mode.id
                  ? 'bg-[#25D366]/15 border-[#25D366]/50 text-white'
                  : 'bg-[#111B21] border-[#222E35] text-[#8696A0] hover:text-white'
              }`}
            >
              <div className="font-semibold text-white">{mode.label}</div>
              <div className="text-[11px] text-[#8696A0] mt-0.5">{mode.subtitle}</div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1E2A32]">
          <div className="flex items-center gap-4 text-xs text-[#8696A0]">
            <span>Quota Warning Threshold: <strong className="text-white">{thresholdDraft}%</strong></span>
            <input
              type="range"
              min={50}
              max={95}
              value={thresholdDraft}
              onChange={(e) => setThresholdDraft(Number(e.target.value))}
              className="w-32 accent-[#25D366]"
            />
          </div>

          <button
            type="button"
            disabled={savingPolicy}
            onClick={handleSavePolicy}
            className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            {savingPolicy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 text-[#25D366]" />}
            <span>Save Routing Policy</span>
          </button>
        </div>
      </div>

      {/* Usage Dashboard & Telemetry */}
      {data && (
        <div className="space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#25D366]" />
            <span>Multi-Cloud Usage Dashboard &amp; Telemetry</span>
          </h3>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4">
              <span className="text-[#8696A0] block">R2 Stored Objects</span>
              <span className="text-xl font-bold font-mono text-white mt-1 block">
                {data.r2.objectCount}
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4">
              <span className="text-[#8696A0] block">R2 Storage Used</span>
              <span className="text-xl font-bold font-mono text-[#53BDEB] mt-1 block">
                {formatBytesHuman(data.r2.usedBytes)}
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4">
              <span className="text-[#8696A0] block">R2 Tier Limit</span>
              <span className="text-xl font-bold font-mono text-[#25D366] mt-1 block">
                {formatBytesHuman(data.r2.limitBytes)} (10 GB)
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4">
              <span className="text-[#8696A0] block">R2 Free Tier Usage</span>
              <span className="text-xl font-bold font-mono text-amber-300 mt-1 block">
                {data.r2.usagePct}%
              </span>
            </div>
          </div>

          {/* Media Breakdown by Type */}
          {data.byType && Object.keys(data.byType).length > 0 && (
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
              <span className="text-xs font-semibold text-[#8696A0] uppercase tracking-wider">
                Media Distribution by Type
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                {Object.entries(data.byType).map(([type, stats]) => (
                  <div key={type} className="p-3 rounded-lg bg-[#111B21] border border-[#1E2A32]">
                    <span className="text-[#8696A0] capitalize block">{type}</span>
                    <span className="font-mono text-white font-bold block mt-0.5">
                      {stats.count} items
                    </span>
                    <span className="text-[11px] font-mono text-[#53BDEB] block">
                      {formatBytesHuman(stats.bytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Maintenance Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="text-xs text-[#8696A0]">
              Pending backup retries: <strong className="text-white">{data.retryQueue?.length || 0}</strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={handleRetryBackups}
                className="px-3.5 py-1.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-[#53BDEB] inline-flex items-center gap-1.5"
              >
                {actionBusy === 'retry' ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                <span>Retry Backups</span>
              </button>
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={handleCleanupStories}
                className="px-3.5 py-1.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-rose-300 inline-flex items-center gap-1.5"
              >
                {actionBusy === 'cleanup' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                <span>Cleanup Expired Stories</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
