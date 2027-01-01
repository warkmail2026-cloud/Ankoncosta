import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  Globe,
  Laptop,
  Loader2,
  Monitor,
  PlusSquare,
  RotateCcw,
  Share,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { DesktopOS, PWAPlatform } from '../hooks/usePWAInstall';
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

export interface DownloadCenterModalProps {
  open: boolean;
  appName?: string;
  logoUrl?: string;
  platform: PWAPlatform;
  desktopOS: DesktopOS;
  browserName?: string;
  isIOS: boolean;
  isIOSInAppOrOtherBrowser: boolean;
  isInIframe: boolean;
  hasNativePrompt: boolean;
  isInstalled: boolean;
  isStandalonePwa?: boolean;
  isNativeApkShell?: boolean;
  onNativeInstall: () => Promise<'accepted' | 'dismissed' | 'guide' | 'installed'>;
  onShareApp?: () => void;
  onClose: () => void;
}

type GuideTab = 'android' | 'desktop' | 'ios';

function getDesktopOsLabel(os: DesktopOS): string {
  if (os === 'windows') return 'Windows';
  if (os === 'mac') return 'macOS';
  if (os === 'linux') return 'Linux';
  return 'Desktop';
}

export const DownloadCenterModal: React.FC<DownloadCenterModalProps> = ({
  open,
  appName = 'NEXUS CHAT PRO',
  logoUrl,
  platform,
  desktopOS,
  browserName = 'Web Browser',
  isIOS,
  isIOSInAppOrOtherBrowser,
  isInIframe,
  hasNativePrompt,
  isInstalled,
  isStandalonePwa = false,
  isNativeApkShell = false,
  onNativeInstall,
  onShareApp,
  onClose,
}) => {
  const [guideTab, setGuideTab] = useState<GuideTab>(() =>
    platform === 'ios' ? 'ios' : platform === 'android' ? 'android' : 'desktop'
  );
  const [pwaInstalling, setPwaInstalling] = useState(false);
  const [pwaFeedback, setPwaFeedback] = useState<{
    kind: 'success' | 'info';
    text: string;
  } | null>(null);

  const [apkStatus, setApkStatus] = useState<ApkReleaseStatus | null>(null);
  const [loadingApk, setLoadingApk] = useState(false);
  const [apkFetchError, setApkFetchError] = useState<string | null>(null);
  const [downloadingApk, setDownloadingApk] = useState(false);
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

    setGuideTab(platform === 'ios' ? 'ios' : platform === 'android' ? 'android' : 'desktop');
    setPwaFeedback(null);

    let active = true;
    setLoadingApk(true);
    setApkFetchError(null);
    setDownloadError(null);
    setDownloadDoneInfo(null);
    setDownloadProgress(null);

    fetchApkReleaseStatus()
      .then((res) => {
        if (active) setApkStatus(res);
      })
      .catch((err) => {
        if (active) {
          setApkFetchError(
            err instanceof Error ? err.message : 'Unable to check Android APK release metadata.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingApk(false);
      });

    return () => {
      active = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [open, platform]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!shouldRender) return null;

  const detectedDeviceLabel =
    platform === 'ios'
      ? 'iPhone / iPad (iOS)'
      : platform === 'android'
        ? 'Android Device'
        : `${getDesktopOsLabel(desktopOS)} Computer`;

  const handleOneClickPwaInstall = async () => {
    if (pwaInstalling) return;
    setPwaInstalling(true);
    setPwaFeedback(null);
    try {
      const outcome = await onNativeInstall();
      if (outcome === 'accepted') {
        setPwaFeedback({
          kind: 'success',
          text: `${appName} was installed! You can now launch it directly from your Home Screen or Apps menu.`,
        });
      } else if (outcome === 'installed') {
        setPwaFeedback({
          kind: 'success',
          text: `${appName} is already installed on this device.`,
        });
      } else if (outcome === 'dismissed') {
        setPwaFeedback({
          kind: 'info',
          text: 'Installation prompt dismissed. You can tap Install again anytime or follow the manual steps below.',
        });
      } else {
        setPwaFeedback({
          kind: 'info',
          text: 'Automatic browser prompt is not active right now. Follow the quick manual steps below.',
        });
      }
    } finally {
      setPwaInstalling(false);
    }
  };

  const handleDownloadApk = async () => {
    if (!apkStatus?.available || downloadingApk) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setDownloadingApk(true);
    setDownloadError(null);
    setDownloadDoneInfo(null);
    setDownloadProgress({
      loadedBytes: 0,
      totalBytes: apkStatus.fileSizeBytes ?? null,
      percent: 0,
      stage: 'downloading',
    });

    try {
      const result = await downloadApkWithProgress({
        fileName: apkStatus.fileName,
        expectedSha256: apkStatus.sha256,
        knownSizeBytes: apkStatus.fileSizeBytes,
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
      setDownloadingApk(false);
    }
  };

  const handleCancelApkDownload = () => {
    abortControllerRef.current?.abort();
  };

  const handleCopySha = async () => {
    if (!apkStatus?.sha256) return;
    try {
      await navigator.clipboard.writeText(apkStatus.sha256);
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const renderPwaSectionFirst = platform !== 'android' || hasNativePrompt || isIOS;
  const externalAppHref = typeof window !== 'undefined' ? window.location.href : '/';

  const pwaInstallCard = (
    <div className="rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] flex items-center justify-center shrink-0">
            {platform === 'desktop' ? (
              <Monitor className="w-4.5 h-4.5" />
            ) : (
              <Globe className="w-4.5 h-4.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                {platform === 'desktop'
                  ? `Install ${getDesktopOsLabel(desktopOS)} App`
                  : platform === 'ios'
                    ? 'Install iOS Web App'
                    : 'One-Click Web App (PWA)'}
              </h3>
              {renderPwaSectionFirst && !isInstalled && (
                <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] text-[10px] font-bold uppercase tracking-wider">
                  Recommended
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
              Fast fullscreen experience, offline support &amp; instant launch
            </p>
          </div>
        </div>
      </div>

      {isStandalonePwa || isNativeApkShell ? (
        <div className="rounded-xl bg-[#25D366]/12 border border-[#25D366]/35 px-3.5 py-2.5 flex items-center gap-2.5 text-xs">
          <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" />
          <span className="font-medium text-[#008069] dark:text-[#25D366]">
            {isNativeApkShell
              ? `Running native Android app (${appName}).`
              : `${appName} is installed and running in standalone app mode.`}
          </span>
        </div>
      ) : hasNativePrompt ? (
        <button
          type="button"
          disabled={pwaInstalling}
          onClick={() => void handleOneClickPwaInstall()}
          className="w-full min-h-[48px] rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-transform active:scale-[0.98] disabled:opacity-70"
        >
          {pwaInstalling ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          <span>
            {pwaInstalling
              ? 'Opening Installer...'
              : platform === 'desktop'
                ? `Install ${appName} on ${getDesktopOsLabel(desktopOS)}`
                : `Install ${appName} (1-Click)`}
          </span>
        </button>
      ) : (
        <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] p-3 space-y-2 text-xs">
          <p className="font-semibold text-slate-800 dark:text-[#E9EDEF]">
            {isInIframe
              ? 'Embedded Preview Detected'
              : isIOS
                ? isIOSInAppOrOtherBrowser
                  ? 'Open in Safari to Install on iPhone / iPad'
                  : 'Install via Safari Share Menu'
                : `Quick ${browserName} Install`}
          </p>
          <p className="text-slate-600 dark:text-[#8696A0] leading-relaxed">
            {isInIframe
              ? 'Browsers disable one-click app prompts inside embedded previews. Open this page in your main browser tab to install with one click.'
              : isIOS
                ? 'Apple iOS requires adding web apps from Safari: tap the Share icon below, then choose "Add to Home Screen".'
                : desktopOS === 'mac' && browserName === 'Safari'
                  ? 'In macOS Safari, click File → "Add to Dock..." in the menu bar to install as a standalone Mac app.'
                  : browserName === 'Google Chrome' || browserName === 'Microsoft Edge'
                    ? 'Click the Install App icon in your browser address bar or open the browser menu (⋮) → "Install app".'
                    : `Your current browser (${browserName}) does not expose a native one-click prompt here. Open in Chrome or Edge for 1-click install, or use the steps below.`}
          </p>
          {isInIframe && (
            <a
              href={externalAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] font-bold text-xs transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in Browser Tab</span>
            </a>
          )}
        </div>
      )}

      {pwaFeedback && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border ${
            pwaFeedback.kind === 'success'
              ? 'bg-[#25D366]/12 border-[#25D366]/35 text-[#008069] dark:text-[#25D366]'
              : 'bg-slate-200/60 dark:bg-[#202C33] border-slate-300 dark:border-[#2A3942] text-slate-700 dark:text-[#E9EDEF]'
          }`}
        >
          {pwaFeedback.text}
        </div>
      )}
    </div>
  );

  const apkDownloadCard = (
    <div className="rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] flex items-center justify-center shrink-0">
            <Smartphone className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                Android APK Package
              </h3>
              {platform === 'android' && !isInstalled && (
                <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] text-[10px] font-bold uppercase tracking-wider">
                  Native Installer
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
              Direct signed Android installer (.apk)
            </p>
          </div>
        </div>

        {!loadingApk && !apkFetchError && (
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
              apkStatus?.available
                ? 'bg-[#25D366]/15 text-[#008069] dark:text-[#25D366]'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            <ShieldCheck className="w-3 h-3" />
            <span>
              {apkStatus?.available
                ? apkStatus.signingVerified
                  ? 'Signed APK Ready'
                  : 'APK Ready'
                : 'Unavailable'}
            </span>
          </span>
        )}
      </div>

      {loadingApk ? (
        <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] p-4 flex items-center justify-center gap-2 text-xs text-slate-600 dark:text-[#8696A0]">
          <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
          <span>Checking latest Android APK build...</span>
        </div>
      ) : apkFetchError ? (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-start gap-2 text-xs text-rose-600 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Unable to check APK release</p>
            <p className="mt-0.5 opacity-90">{apkFetchError}</p>
          </div>
        </div>
      ) : apkStatus?.available ? (
        <>
          <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#E9EDEF] font-mono bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#202C33] rounded-xl px-3 py-2">
            <FileArchive className="w-4 h-4 text-[#25D366] shrink-0" />
            <span className="truncate flex-1">{apkStatus.fileName}</span>
            <span className="text-[11px] text-[#8696A0] shrink-0">
              v{apkStatus.versionName} · {formatApkFileSize(apkStatus.fileSizeBytes)} ·{' '}
              {sdkToAndroidVersionLabel(apkStatus.minAndroidSdk)}
            </span>
          </div>

          {apkStatus.sha256 && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200/80 dark:border-[#202C33] px-3 py-2">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                  SHA-256 Checksum
                </p>
                <p className="text-[11px] font-mono text-slate-700 dark:text-[#E9EDEF] truncate">
                  {apkStatus.sha256}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySha()}
                className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#202C33] text-[11px] font-semibold flex items-center gap-1 shrink-0"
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

          {apkStatus.releaseNotes && (
            <p className="text-xs text-slate-600 dark:text-[#B7C4CC] leading-relaxed whitespace-pre-line">
              {apkStatus.releaseNotes}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloadingApk}
              onClick={() => void handleDownloadApk()}
              className={`flex-1 min-h-[46px] rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.98] disabled:opacity-75 ${
                platform === 'android' && !hasNativePrompt
                  ? 'bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] shadow-md'
                  : 'bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF]'
              }`}
            >
              {downloadingApk ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {downloadingApk
                  ? downloadProgress?.stage === 'verifying'
                    ? 'Verifying SHA-256...'
                    : downloadProgress?.percent !== null && downloadProgress?.percent !== undefined
                      ? `Downloading ${downloadProgress.percent}%`
                      : 'Downloading APK...'
                  : downloadError
                    ? 'Retry APK Download'
                    : 'Download Android APK'}
              </span>
            </button>
            {downloadingApk && (
              <button
                type="button"
                onClick={handleCancelApkDownload}
                className="min-h-[46px] px-4 rounded-2xl bg-slate-200 dark:bg-[#202C33] text-xs font-bold text-slate-700 dark:text-[#E9EDEF]"
              >
                Cancel
              </button>
            )}
          </div>

          {downloadingApk && downloadProgress && (
            <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] p-3 space-y-1.5">
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-[#202C33] overflow-hidden">
                <div
                  className="h-full bg-[#25D366] transition-all duration-150"
                  style={{ width: `${downloadProgress.percent ?? 25}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-[#8696A0]">
                <span>
                  {downloadProgress.stage === 'verifying'
                    ? 'Verifying SHA-256 checksum...'
                    : formatApkFileSize(downloadProgress.loadedBytes)}
                </span>
                <span>
                  {downloadProgress.totalBytes
                    ? formatApkFileSize(downloadProgress.totalBytes)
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
                ? 'APK verified (SHA-256)! Open Downloads or your notification shade and tap the .apk file to install.'
                : 'APK download complete! Open your Downloads folder and tap the .apk file to install.'}
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-1.5 text-xs">
          <p className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
            <Terminal className="w-3.5 h-3.5 shrink-0" />
            <span>Direct APK Binary Not Hosted Yet</span>
          </p>
          <p className="text-slate-600 dark:text-[#B7C4CC] leading-relaxed">
            {apkStatus?.setupInstructions ||
              'Admins can configure a signed .apk download URL in Admin Panel → App Update Manager. You can still install the Web App above right now.'}
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-center-title"
      onClick={onClose}
      className={`fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 ${
        isClosing ? 'nx-backdrop-out' : 'animate-welcome-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg max-h-[92dvh] flex flex-col rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] shadow-2xl overflow-hidden text-slate-900 dark:text-[#E9EDEF] ${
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
                <Download className="w-3 h-3" />
                <span>Download Center</span>
              </div>
              <h2
                id="download-center-title"
                className="text-lg font-display font-bold leading-tight truncate"
              >
                Install {appName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                Detected: {detectedDeviceLabel} · {browserName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Download Center"
            className="min-w-[44px] min-h-[44px] rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] flex items-center justify-center text-slate-600 dark:text-[#E9EDEF] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 flex-1 overflow-y-auto custom-scrollbar">
          {renderPwaSectionFirst ? (
            <>
              {pwaInstallCard}
              {!isIOS && apkDownloadCard}
            </>
          ) : (
            <>
              {apkDownloadCard}
              {pwaInstallCard}
            </>
          )}

          {/* Device-Specific Installation Guides */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                Installation Guide
              </p>
              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#0B141A] p-0.5 border border-slate-200 dark:border-[#222E35]">
                {(
                  [
                    { id: 'android', label: 'Android', icon: Smartphone },
                    { id: 'desktop', label: 'Desktop', icon: Laptop },
                    { id: 'ios', label: 'iPhone / iPad', icon: Compass },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = guideTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setGuideTab(tab.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                        active
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {guideTab === 'android' && (
              <div className="space-y-2">
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 flex items-start gap-3 text-xs">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div className="leading-relaxed">
                    <p className="font-semibold">Choose 1-Click Web App or Android APK</p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      Tap &ldquo;Install (1-Click)&rdquo; for instant Chrome home-screen installation, or download the signed .apk package.
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 flex items-start gap-3 text-xs">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="leading-relaxed">
                    <p className="font-semibold">Allow Browser Install (APK only)</p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      Open Chrome Downloads, tap the downloaded .apk file, and enable &ldquo;Allow from this source&rdquo; if prompted.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {guideTab === 'desktop' && (
              <div className="space-y-2">
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 flex items-start gap-3 text-xs">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div className="leading-relaxed">
                    <p className="font-semibold">Windows / Linux (Chrome or Edge)</p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      Click the Install button above or look for the monitor install icon on the right side of your address bar.
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 flex items-start gap-3 text-xs">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="leading-relaxed">
                    <p className="font-semibold">macOS (Safari or Chrome)</p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      In Safari click File → &ldquo;Add to Dock...&rdquo;, or in Chrome click the address-bar Install icon to launch as a native desktop window.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {guideTab === 'ios' && (
              <div className="space-y-2">
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 flex items-start gap-3 text-xs">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div className="leading-relaxed">
                    <p className="font-semibold flex items-center gap-1.5">
                      <span>Open in Safari &amp; tap Share</span>
                      <Share className="w-3.5 h-3.5 text-[#25D366]" />
                    </p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      Tap the Share icon at the bottom (or top-right on iPad) inside Apple Safari.
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33]/75 border border-slate-200 dark:border-[#2A3942] p-3 flex items-start gap-3 text-xs">
                  <span className="w-6 h-6 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="leading-relaxed">
                    <p className="font-semibold flex items-center gap-1.5">
                      <span>Tap &ldquo;Add to Home Screen&rdquo;</span>
                      <PlusSquare className="w-3.5 h-3.5 text-[#25D366]" />
                    </p>
                    <p className="text-slate-500 dark:text-[#8696A0] mt-0.5">
                      Scroll down the Share sheet, select &ldquo;Add to Home Screen&rdquo;, then tap Add in the top-right corner.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="pt-1 flex items-center justify-between gap-2">
            {onShareApp ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onShareApp();
                }}
                className="min-h-[44px] px-5 rounded-2xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/35 text-xs font-bold text-[#008069] dark:text-[#25D366] flex items-center gap-2 transition-colors"
              >
                <Share2 className="w-4 h-4" />
                <span>Share App Link</span>
              </button>
            ) : (
              <span />
            )}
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
