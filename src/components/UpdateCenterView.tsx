import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  History,
  Info,
  LifeBuoy,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { APP_VERSION, normalizeSemver } from '../version';

function semverToVersionCode(ver: string): number {
  const parts = normalizeSemver(ver).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const major = parts[0] || 0;
  const minor = parts[1] || 0;
  const patch = parts[2] || 0;
  return major * 1000 + minor * 10 + patch;
}
const APP_VERSION_CODE = semverToVersionCode(APP_VERSION);
import {
  type ApkDownloadProgress,
  type ApkReleaseStatus,
  type UpdateHistoryEntry,
  detectClientPlatformLabel,
  downloadApkWithProgress,
  fetchLatestUpdateInfo,
  fetchUpdateHistory,
  formatApkFileSize,
  isForceUpdateRequired,
  isRunningAsPwaStandalone,
  isRunningInsideNativeAndroidShell,
  sdkToAndroidVersionLabel,
  trackUpdateEvent,
  validateTelegramChannelUrl,
} from '../services/apkInstallService';
import { applyAppUpdate, checkForAppUpdate, useAppUpdate } from '../services/appUpdateService';
import { SocialBrandIcon } from './SocialBrandIcons';

export interface UpdateCenterViewProps {
  onBack?: () => void;
  onContactSupport?: (prefill: { subject: string; description: string }) => void;
}

export const UpdateCenterView: React.FC<UpdateCenterViewProps> = ({
  onBack,
  onContactSupport,
}) => {
  const webUpdate = useAppUpdate();
  const [status, setStatus] = useState<ApkReleaseStatus | null>(null);
  const [history, setHistory] = useState<UpdateHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedSha, setCopiedSha] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<ApkDownloadProgress | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isNativeAndroid = isRunningInsideNativeAndroidShell();
  const isPwa = isRunningAsPwaStandalone();

  const loadData = useCallback(async (isManualCheck = false) => {
    if (isManualCheck) setChecking(true);
    else setLoading(true);
    setErrorMsg('');
    try {
      const [latest, hist] = await Promise.all([
        fetchLatestUpdateInfo(),
        fetchUpdateHistory().catch(() => ({ ok: false, history: [] })),
      ]);
      setStatus(latest);
      if (hist && Array.isArray(hist.history)) {
        setHistory(hist.history);
      }
      if (isManualCheck) {
        await checkForAppUpdate({ manual: true }).catch(() => undefined);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach the update server right now.'
      );
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadData]);

  const installedVersionCode = APP_VERSION_CODE || 0;
  const latestVersionCode = status?.versionCode || installedVersionCode;
  const hasNewerApkVersion =
    Boolean(status) && latestVersionCode > installedVersionCode && status?.isPublished !== false;
  const hasNewerWebUpdate = webUpdate.updateAvailable;
  const hasAnyUpdate = hasNewerApkVersion || hasNewerWebUpdate;
  const forceRequired = isForceUpdateRequired({
    installedVersionCode,
    latestVersionCode,
    minimumSupportedVersionCode: status?.minimumSupportedVersionCode,
    updateMode: status?.updateMode,
  });
  const telegramUrl = validateTelegramChannelUrl(status?.telegramChannelUrl || '');

  const handleCopySha = async () => {
    if (!status?.sha256) return;
    try {
      await navigator.clipboard.writeText(status.sha256);
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleStartApkDownload = async () => {
    if (!status?.available || downloading) return;
    setDownloading(true);
    setDownloadError('');
    setDownloadSuccess(null);
    setDownloadProgress({ loadedBytes: 0, totalBytes: status.fileSizeBytes, percent: 0, stage: 'downloading' });
    const controller = new AbortController();
    abortRef.current = controller;

    void trackUpdateEvent({
      eventType: 'started',
      versionName: status.versionName,
      versionCode: status.versionCode,
    });

    try {
      const result = await downloadApkWithProgress({
        fileName: status.fileName,
        expectedSha256: status.sha256,
        knownSizeBytes: status.fileSizeBytes,
        signal: controller.signal,
        onProgress: (prog) => setDownloadProgress(prog),
      });
      void trackUpdateEvent({
        eventType: 'completed',
        versionName: status.versionName,
        versionCode: status.versionCode,
      });
      setDownloadSuccess(
        result.verifiedSha256
          ? 'Download complete & SHA-256 verified! Open the downloaded APK file to confirm installation in the Android Package Installer.'
          : result.usedDirectFallback
            ? 'Download started in your browser. Once finished, tap the APK file to confirm installation in the Android Package Installer.'
            : 'Download complete! Open the APK file to confirm installation in the Android Package Installer.'
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setDownloadError('Download cancelled.');
      } else {
        const msg = err instanceof Error ? err.message : 'APK download failed.';
        setDownloadError(msg);
        void trackUpdateEvent({
          eventType: 'failed',
          versionName: status.versionName,
          versionCode: status.versionCode,
        });
      }
    } finally {
      setDownloading(false);
      abortRef.current = null;
    }
  };

  const handleCancelDownload = () => {
    abortRef.current?.abort();
  };

  const handleOpenTelegram = () => {
    if (!telegramUrl) return;
    void trackUpdateEvent({
      eventType: 'telegram_click',
      versionName: status?.versionName || APP_VERSION,
      versionCode: status?.versionCode || installedVersionCode,
    });
    window.open(telegramUrl, '_blank', 'noopener,noreferrer');
  };

  const handleSupportHandoff = (contextLabel: string) => {
    if (!onContactSupport) return;
    const summaryLines = [
      `Issue: ${contextLabel}`,
      `Installed Version: v${APP_VERSION} (build ${installedVersionCode})`,
      `Latest Available: v${status?.versionName || 'unknown'} (build ${status?.versionCode || 0})`,
      `Platform: ${detectClientPlatformLabel()}`,
      `APK Source: ${status?.source || 'unknown'}`,
      downloadError ? `Error: ${downloadError}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    onContactSupport({
      subject: `Update Issue: ${contextLabel}`,
      description: summaryLines,
    });
  };

  return (
    <div className="min-h-full bg-[#0B141A] text-[#E9EDEF] pb-10">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-[#111B21]/95 backdrop-blur border-b border-[#2A3942] px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl hover:bg-[#202C33] text-[#AEBAC1] hover:text-white transition-colors"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-base font-bold text-white truncate flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#25D366]" />
              Update Center
            </h1>
            <p className="text-[11px] text-[#8696A0] truncate">
              NEXUS Auto Update System Pro · APK & PWA Releases
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadData(true)}
          disabled={checking || loading}
          className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin text-[#25D366]' : ''}`} />
          <span className="hidden sm:inline">{checking ? 'Checking...' : 'Check'}</span>
        </button>
      </div>

      <div className="max-w-3xl mx-auto px-4 pt-5 space-y-4">
        {loading && (
          <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-8 flex items-center justify-center gap-2.5 text-sm text-[#AEBAC1]">
            <Loader2 className="w-5 h-5 animate-spin text-[#25D366]" />
            <span>Checking latest release metadata...</span>
          </div>
        )}

        {errorMsg && !loading && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadData(true)}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-white"
              >
                Retry
              </button>
              {onContactSupport && (
                <button
                  type="button"
                  onClick={() => handleSupportHandoff('Update server unreachable')}
                  className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF]"
                >
                  Contact Support
                </button>
              )}
            </div>
          </div>
        )}

        {!loading && (
          <>
            {/* Main Status Hero */}
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        forceRequired
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : hasAnyUpdate
                            ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/35'
                            : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                      }`}
                    >
                      {forceRequired
                        ? 'Required Update'
                        : status?.updateMode === 'recommended' && hasAnyUpdate
                          ? 'Recommended Update'
                          : hasAnyUpdate
                            ? 'Update Available'
                            : 'Up to Date'}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#202C33] text-[#AEBAC1] text-[10px] font-semibold">
                      {isNativeAndroid ? 'Android App' : isPwa ? 'Installed PWA' : 'Web Browser'}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-white pt-1">
                    {hasAnyUpdate
                      ? `NEXUS CHAT PRO v${status?.versionName || webUpdate.latestVersion || APP_VERSION}`
                      : `You're on the latest version`}
                  </h2>
                  <p className="text-xs text-[#8696A0]">
                    {status?.releaseDate
                      ? `Released ${status.releaseDate}`
                      : 'Verified release channel'}
                    {status?.minimumSupportedVersionCode
                      ? ` · Min supported build ${status.minimumSupportedVersionCode}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3 bg-[#0B141A] border border-[#2A3942] rounded-xl px-3.5 py-2.5 shrink-0">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#8696A0]">Installed</p>
                    <p className="text-sm font-bold text-white tabular-nums">v{APP_VERSION}</p>
                    <p className="text-[10px] text-[#8696A0] tabular-nums">Build {installedVersionCode}</p>
                  </div>
                  <div className="w-px h-8 bg-[#2A3942]" />
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#8696A0]">Latest</p>
                    <p className="text-sm font-bold text-[#25D366] tabular-nums">
                      v{status?.versionName || APP_VERSION}
                    </p>
                    <p className="text-[10px] text-[#8696A0] tabular-nums">
                      Build {latestVersionCode}
                    </p>
                  </div>
                </div>
              </div>

              {/* Release details grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] px-3 py-2.5">
                  <p className="text-[10px] text-[#8696A0] uppercase">APK Size</p>
                  <p className="text-xs font-semibold text-white mt-0.5">
                    {status?.fileSizeLabel || formatApkFileSize(status?.fileSizeBytes)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] px-3 py-2.5">
                  <p className="text-[10px] text-[#8696A0] uppercase">Compatibility</p>
                  <p className="text-xs font-semibold text-white mt-0.5">
                    {sdkToAndroidVersionLabel(status?.minAndroidSdk)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] px-3 py-2.5 col-span-2 sm:col-span-1">
                  <p className="text-[10px] text-[#8696A0] uppercase">Distribution</p>
                  <p className="text-xs font-semibold text-white mt-0.5 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#25D366]" />
                    {status?.available
                      ? status.signingVerified
                        ? 'Verified Signed APK'
                        : 'Direct HTTPS APK'
                      : telegramUrl
                        ? 'Telegram Channel'
                        : 'Web / PWA Active'}
                  </p>
                </div>
              </div>

              {/* Release Notes */}
              {status?.releaseNotes && (
                <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3.5 space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#25D366]">
                    What&apos;s New
                  </p>
                  <p className="text-xs text-[#AEBAC1] whitespace-pre-line leading-relaxed">
                    {status.releaseNotes}
                  </p>
                </div>
              )}

              {/* SHA-256 Checksum */}
              {status?.sha256 && (
                <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] text-[#8696A0] uppercase">SHA-256 Checksum</p>
                    <p className="text-[11px] font-mono text-[#AEBAC1] truncate">{status.sha256}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopySha()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedSha ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              {/* Download Progress Bar */}
              {downloading && downloadProgress && (
                <div className="rounded-xl bg-[#0B141A] border border-[#25D366]/40 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#25D366] capitalize">
                      {downloadProgress.stage === 'verifying'
                        ? 'Verifying SHA-256 integrity...'
                        : downloadProgress.stage === 'saving'
                          ? 'Preparing APK file...'
                          : 'Downloading APK...'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelDownload}
                      className="text-rose-400 hover:text-rose-300 inline-flex items-center gap-1 text-[11px] font-semibold"
                    >
                      <X className="w-3.5 h-3.5" /> Cancel
                    </button>
                  </div>
                  <div className="h-2 rounded-full bg-[#202C33] overflow-hidden">
                    <div
                      className="h-full bg-[#25D366] transition-all duration-200"
                      style={{
                        width: `${Math.max(4, Math.min(100, downloadProgress.percent ?? 15))}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-[#8696A0] tabular-nums">
                    {formatApkFileSize(downloadProgress.loadedBytes)}
                    {downloadProgress.totalBytes
                      ? ` / ${formatApkFileSize(downloadProgress.totalBytes)}`
                      : ''}
                    {typeof downloadProgress.percent === 'number'
                      ? ` (${Math.round(downloadProgress.percent)}%)`
                      : ''}
                  </p>
                </div>
              )}

              {downloadSuccess && (
                <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/35 p-3 flex items-start gap-2.5 text-xs text-[#E9EDEF]">
                  <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
                  <span>{downloadSuccess}</span>
                </div>
              )}

              {downloadError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{downloadError}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleStartApkDownload()}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold text-white"
                    >
                      Retry
                    </button>
                    {onContactSupport && (
                      <button
                        type="button"
                        onClick={() => handleSupportHandoff('APK download failed')}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] font-semibold text-[#E9EDEF]"
                      >
                        Report Issue
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Primary Actions */}
              <div className="flex flex-wrap gap-2.5 pt-1">
                {hasNewerWebUpdate && (
                  <button
                    type="button"
                    onClick={() => void applyAppUpdate()}
                    className="flex-1 min-w-[160px] px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Update Web / PWA Now
                  </button>
                )}

                {status?.available && (
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={() => void handleStartApkDownload()}
                    className="flex-1 min-w-[160px] px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    {downloading ? 'Downloading...' : 'Download Android APK'}
                  </button>
                )}

                {telegramUrl && (
                  <button
                    type="button"
                    onClick={handleOpenTelegram}
                    className="flex-1 min-w-[160px] px-4 py-2.5 rounded-xl bg-[#26A5E4] hover:bg-[#1f93cb] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <SocialBrandIcon platform="telegram" className="w-4 h-4" />
                    Telegram Update Channel
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void loadData(true)}
                  className="px-4 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-white inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                  Check for Updates
                </button>
              </div>

              {/* Honest Platform Notice */}
              <div className="rounded-xl bg-sky-500/10 border border-sky-500/25 p-3 flex items-start gap-2.5 text-[11px] text-sky-100 leading-relaxed">
                <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-white mb-0.5">
                    {isNativeAndroid
                      ? 'Android Package Installer Notice'
                      : 'PWA & APK Installation Guidance'}
                  </p>
                  <p>
                    {status?.available
                      ? 'For Android security, downloaded APKs cannot install silently from a browser. After downloading, open the file and confirm installation inside the Android Package Installer.'
                      : 'No signed APK binary is currently hosted on this server. Web & PWA updates apply automatically with one click, and official APK builds are posted on the Telegram Update Channel when configured by the admin.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Release History */}
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-[#25D366]" />
                  Release History
                </h3>
                <span className="text-[11px] text-[#8696A0]">
                  {history.length} published {history.length === 1 ? 'release' : 'releases'}
                </span>
              </div>

              {history.length === 0 ? (
                <p className="text-xs text-[#8696A0] py-4 text-center">
                  No archived releases published yet. Current release v{status?.versionName || APP_VERSION} is active.
                </p>
              ) : (
                <div className="divide-y divide-[#2A3942]">
                  {history.map((rel) => (
                    <div key={rel.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">v{rel.versionName}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[#202C33] text-[#AEBAC1] font-mono">
                            Build {rel.versionCode}
                          </span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${
                              rel.updateMode === 'force'
                                ? 'bg-rose-500/20 text-rose-300'
                                : rel.updateMode === 'recommended'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-[#25D366]/15 text-[#25D366]'
                            }`}
                          >
                            {rel.updateMode}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#8696A0]">{rel.releaseDate}</span>
                      </div>
                      {rel.releaseNotes && (
                        <p className="text-xs text-[#AEBAC1] whitespace-pre-line">{rel.releaseNotes}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Support Handoff Card */}
            {onContactSupport && (
              <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5 text-[#25D366]" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Need help updating?</h4>
                    <p className="text-xs text-[#8696A0]">
                      Open Support Center with your app version and device diagnostics attached automatically.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSupportHandoff('Update or installation help')}
                  className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <LifeBuoy className="w-4 h-4 text-[#25D366]" />
                  Contact Support
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
