import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useAnimatedPresence } from './GlobalLiveAnimation';
import {
  ApkDownloadProgress,
  ApkReleaseStatus,
  downloadApkWithProgress,
  fetchApkReleaseStatus,
  formatApkFileSize,
  sdkToAndroidVersionLabel,
} from '../services/apkInstallService';

interface ApkInstallModalProps {
  open: boolean;
  appName?: string;
  logoUrl?: string;
  isInstalled: boolean;
  onClose: () => void;
}

export const ApkInstallModal: React.FC<ApkInstallModalProps> = ({
  open,
  appName = 'NEXUS CHAT PRO',
  logoUrl,
  isInstalled,
  onClose,
}) => {
  const [status, setStatus] = useState<ApkReleaseStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<ApkDownloadProgress | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadDoneInfo, setDownloadDoneInfo] = useState<{ verifiedSha256: boolean } | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const { shouldRender, isClosing } = useAnimatedPresence(open, 165);

  useEffect(() => {
    if (!open) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      return;
    }
    let active = true;
    setLoading(true);
    setFetchError(null);
    setDownloadError(null);
    setDownloadDoneInfo(null);
    setDownloadProgress(null);

    fetchApkReleaseStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch((err) => {
        if (active) {
          setFetchError(
            err instanceof Error ? err.message : 'Unable to check signed APK package status.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!shouldRender) return null;

  const handleDownloadApk = async () => {
    if (!status?.available || downloading) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setDownloading(true);
    setDownloadError(null);
    setDownloadDoneInfo(null);
    setDownloadProgress({
      loadedBytes: 0,
      totalBytes: status.fileSizeBytes ?? null,
      percent: 0,
      stage: 'downloading',
    });

    try {
      const result = await downloadApkWithProgress({
        fileName: status.fileName,
        expectedSha256: status.sha256,
        knownSizeBytes: status.fileSizeBytes,
        signal: controller.signal,
        onProgress: (prog) => setDownloadProgress(prog),
      });
      setDownloadDoneInfo({ verifiedSha256: result.verifiedSha256 });
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Unable to download APK file. Please retry.'
      );
    } finally {
      abortControllerRef.current = null;
      setDownloading(false);
    }
  };

  const handleCancelDownload = () => {
    abortControllerRef.current?.abort();
  };

  const handleCopySha = async () => {
    if (!status?.sha256) return;
    try {
      await navigator.clipboard.writeText(status.sha256);
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-install-title"
      onClick={onClose}
      className={`fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 ${
        isClosing ? 'nx-backdrop-out' : 'animate-welcome-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md max-h-[90dvh] flex flex-col rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] shadow-2xl overflow-hidden text-slate-900 dark:text-[#E9EDEF] ${
          isClosing ? 'nx-modal-out' : 'animate-welcome-spring'
        }`}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#25D366]/85 to-transparent" />

        {/* Header */}
        <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3 border-b border-slate-100 dark:border-[#202C33]">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#0B141A] border border-[#25D366]/40 flex items-center justify-center shrink-0 shadow-md">
              <BrandLogo size={30} src={logoUrl} alt={appName} />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] uppercase text-[#00A884] dark:text-[#25D366]">
                <Smartphone className="w-3 h-3" />
                <span>Direct Android APK</span>
              </div>
              <h2
                id="apk-install-title"
                className="text-lg font-display font-bold leading-tight truncate"
              >
                {appName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                Native signed Android installer package (.apk)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close APK installer"
            className="min-w-[44px] min-h-[44px] rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] flex items-center justify-center text-slate-600 dark:text-[#E9EDEF] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 flex-1 overflow-y-auto custom-scrollbar">
          {isInstalled && (
            <div className="rounded-2xl bg-[#25D366]/12 border border-[#25D366]/35 p-3.5 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#25D366] shrink-0" />
              <div className="text-xs">
                <p className="font-semibold text-[#008069] dark:text-[#25D366]">
                  Running Native Android Package
                </p>
                <p className="text-slate-600 dark:text-[#8696A0] mt-0.5">
                  You can still download the latest signed APK build below to update this device.
                </p>
              </div>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-6 flex items-center justify-center gap-2.5 text-xs text-slate-600 dark:text-[#8696A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
              <span>Verifying signed APK release metadata...</span>
            </div>
          ) : fetchError ? (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4 flex items-start gap-2.5 text-xs text-rose-600 dark:text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Unable to reach APK release service</p>
                <p className="mt-0.5 opacity-90">{fetchError}</p>
              </div>
            </div>
          ) : (
            <>
              {/* Package Metadata Card */}
              <div className="rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileArchive className="w-4 h-4 text-[#25D366] shrink-0" />
                    <span className="text-xs font-mono font-bold truncate">
                      {status?.fileName || 'chat-with-friend-latest.apk'}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      status?.available
                        ? 'bg-[#25D366]/15 text-[#008069] dark:text-[#25D366]'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>
                      {status?.available
                        ? status.signingVerified
                          ? 'Signed APK Ready'
                          : 'Release Ready'
                        : 'Build Pending'}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#202C33] px-2 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                      Version
                    </p>
                    <p className="text-xs font-mono font-bold mt-0.5">
                      v{status?.versionName || '2.27.0'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#202C33] px-2 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                      Size
                    </p>
                    <p className="text-xs font-mono font-bold mt-0.5">
                      {formatApkFileSize(status?.fileSizeBytes)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#202C33] px-2 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                      Min OS
                    </p>
                    <p className="text-xs font-bold mt-0.5">
                      {sdkToAndroidVersionLabel(status?.minAndroidSdk)}
                    </p>
                  </div>
                </div>

                {status?.sha256 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#202C33] px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                        SHA-256 Checksum
                      </p>
                      <p className="text-[11px] font-mono text-slate-700 dark:text-[#E9EDEF] truncate">
                        {status.sha256}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopySha()}
                      className="min-h-[36px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#202C33] text-[11px] font-semibold flex items-center gap-1 shrink-0"
                    >
                      {copiedSha ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#25D366]" />
                          <span className="text-[#25D366]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {status?.releaseNotes && (
                  <p className="text-xs text-slate-600 dark:text-[#B7C4CC] leading-relaxed whitespace-pre-line">
                    {status.releaseNotes}
                  </p>
                )}
              </div>

              {/* Primary CTA */}
              {status?.available ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={downloading}
                      onClick={() => void handleDownloadApk()}
                      className="flex-1 min-h-[48px] rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-[0.98] disabled:opacity-75"
                    >
                      {downloading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>
                        {downloading
                          ? downloadProgress?.stage === 'verifying'
                            ? 'Verifying SHA-256...'
                            : downloadProgress?.percent !== null && downloadProgress?.percent !== undefined
                              ? `Downloading ${downloadProgress.percent}%`
                              : 'Downloading APK...'
                          : downloadError
                            ? 'Retry Download'
                            : 'Download & Install APK'}
                      </span>
                    </button>
                    {downloading && (
                      <button
                        type="button"
                        onClick={handleCancelDownload}
                        className="min-h-[48px] px-4 rounded-2xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-bold text-slate-700 dark:text-[#E9EDEF]"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  {downloading && downloadProgress && (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-3 space-y-1.5">
                      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-[#202C33] overflow-hidden">
                        <div
                          className="h-full bg-[#25D366] transition-all duration-150"
                          style={{ width: `${downloadProgress.percent ?? 25}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-[#8696A0]">
                        <span>
                          {downloadProgress.stage === 'verifying'
                            ? 'Checking SHA-256 signature...'
                            : formatApkFileSize(downloadProgress.loadedBytes)}
                        </span>
                        <span>
                          {downloadProgress.totalBytes
                            ? `${formatApkFileSize(downloadProgress.totalBytes)}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  )}

                  {downloadError && (
                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between gap-2">
                      <span>{downloadError}</span>
                      <button
                        type="button"
                        onClick={() => void handleDownloadApk()}
                        className="inline-flex items-center gap-1 font-bold shrink-0 underline"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retry
                      </button>
                    </div>
                  )}

                  {downloadDoneInfo && (
                    <div className="rounded-xl bg-[#25D366]/12 border border-[#25D366]/35 px-3.5 py-2.5 text-xs text-[#008069] dark:text-[#25D366] font-medium">
                      {downloadDoneInfo.verifiedSha256
                        ? 'APK SHA-256 verified! Open Chrome Downloads or your notification shade and tap the .apk file to install.'
                        : 'Download complete! Open Chrome Downloads or your notification shade and tap the .apk file to install.'}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-2 text-xs">
                  <p className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 shrink-0" />
                    <span>Signed APK Binary Not Uploaded Yet</span>
                  </p>
                  <p className="text-slate-600 dark:text-[#B7C4CC] leading-relaxed">
                    {status?.setupInstructions ||
                      'Generate a real signed Android APK via ./scripts/build-signed-apk.sh or configure an HTTPS release URL in Admin -> App Update Manager.'}
                  </p>
                </div>
              )}

              {/* 2-Step Native Android Package Installer Guide */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                  Android Installation Steps
                </p>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3.5 flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold text-xs flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div className="text-xs leading-relaxed">
                    <p className="font-semibold text-slate-900 dark:text-[#E9EDEF]">
                      Download &amp; open the signed .apk package
                    </p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      Tap Download &amp; Install APK above, then open the completed download from Chrome Downloads or your notification shade.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3.5 flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold text-xs flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="text-xs leading-relaxed">
                    <p className="font-semibold text-slate-900 dark:text-[#E9EDEF]">
                      Confirm Android Package Installer
                    </p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      If Android asks, toggle &ldquo;Allow from this source&rdquo; once for your browser and tap Install.
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-6 rounded-2xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-bold text-slate-800 dark:text-[#E9EDEF] transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
