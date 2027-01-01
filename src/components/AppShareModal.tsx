import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Globe,
  Link2,
  Mail,
  MessageCircle,
  QrCode,
  Send,
  Share2,
  Smartphone,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import {
  getDiscoveredPublicBackendUrl,
  isPackagedAppOrigin,
  isPreviewAuthGatedUrl,
  normalizeConfiguredApiBaseUrl,
} from '../services/apiClient';
import { generateQrDataUrl } from '../services/qrConnectService';
import { BrandLogo } from './BrandLogo';
import { useAnimatedPresence } from './GlobalLiveAnimation';

export interface AppShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  appName?: string;
  appTagline?: string;
  logoUrl?: string;
  publicAppUrl?: string;
  username?: string;
  displayName?: string;
}

type ShareLinkMode = 'invite' | 'direct';

function resolveShareBaseOrigin(configuredPublicUrl?: string): {
  baseOrigin: string;
  isPublicHttps: boolean;
} {
  const cleanConfigured = (() => {
    const candidate = String(configuredPublicUrl || '').trim() || getDiscoveredPublicBackendUrl();
    if (!candidate || isPreviewAuthGatedUrl(candidate)) return '';
    return normalizeConfiguredApiBaseUrl(candidate, { allowLoopback: false });
  })();

  if (typeof window === 'undefined') {
    return {
      baseOrigin: cleanConfigured || 'https://nexuschatx.app',
      isPublicHttps: Boolean(cleanConfigured),
    };
  }

  const origin = String(window.location?.origin || '').replace(/\/+$/, '');
  const hostname = String(window.location?.hostname || '').toLowerCase();
  const isLocalHost =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
  const packaged = isPackagedAppOrigin();

  // Live public web deployment (custom domain, Netlify, Cloud Run public URL, etc.)
  if (
    origin.startsWith('https://') &&
    !isLocalHost &&
    !packaged &&
    !isPreviewAuthGatedUrl(origin)
  ) {
    return { baseOrigin: origin, isPublicHttps: true };
  }

  // Admin-configured public production URL (best for APKs and localhost)
  if (cleanConfigured) {
    return { baseOrigin: cleanConfigured, isPublicHttps: true };
  }

  // Convert gated preview host (ais-dev-*) to its public share equivalent (ais-pre-*)
  if (origin.startsWith('https://') && /^ais-dev-/i.test(hostname)) {
    const publicHost = hostname.replace(/^ais-dev-/i, 'ais-pre-');
    const portSuffix = window.location.port ? `:${window.location.port}` : '';
    return {
      baseOrigin: `https://${publicHost}${portSuffix}`,
      isPublicHttps: true,
    };
  }

  return {
    baseOrigin: origin || 'https://nexuschatx.app',
    isPublicHttps: origin.startsWith('https://') && !isLocalHost && !packaged,
  };
}

export const AppShareModal: React.FC<AppShareModalProps> = ({
  isOpen,
  onClose,
  appName = 'NEXUS CHAT PRO',
  appTagline = 'Fast, secure real-time messaging, calls & digital wallet.',
  logoUrl,
  publicAppUrl,
  username,
  displayName,
}) => {
  const { shouldRender, isClosing } = useAnimatedPresence(isOpen, 165);
  const cleanHandle = useMemo(() => {
    return String(username || '')
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._-]/g, '');
  }, [username]);

  const [mode, setMode] = useState<ShareLinkMode>(() => (cleanHandle ? 'invite' : 'direct'));
  const [copiedType, setCopiedType] = useState<'link' | 'message' | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrVisible, setQrVisible] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setMode(cleanHandle ? 'invite' : 'direct');
    setCopiedType(null);
    setShareFeedback(null);
  }, [isOpen, cleanHandle]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const resolvedOrigin = useMemo(
    () => resolveShareBaseOrigin(publicAppUrl),
    [publicAppUrl]
  );

  const shareUrl = useMemo(() => {
    if (mode === 'invite' && cleanHandle) {
      return `${resolvedOrigin.baseOrigin}/?invite=1&ref=${encodeURIComponent(cleanHandle)}`;
    }
    return `${resolvedOrigin.baseOrigin}/`;
  }, [mode, cleanHandle, resolvedOrigin.baseOrigin]);

  const shareText = useMemo(() => {
    const senderLabel = displayName?.trim() || (cleanHandle ? `@${cleanHandle}` : 'A friend');
    if (mode === 'invite' && cleanHandle) {
      return `${senderLabel} invited you to join ${appName}! Chat, call, and connect using @${cleanHandle}: ${shareUrl}`;
    }
    return `Join me on ${appName} — ${appTagline} Open app: ${shareUrl}`;
  }, [mode, cleanHandle, displayName, appName, appTagline, shareUrl]);

  useEffect(() => {
    if (!isOpen || !qrVisible) return;
    let active = true;
    void generateQrDataUrl(shareUrl, 320)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, qrVisible, shareUrl]);

  if (!shouldRender) return null;

  const copyToClipboard = async (value: string, type: 'link' | 'message'): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedType(type);
      setShareFeedback(
        type === 'link'
          ? 'App link copied! Paste and share it with anyone.'
          : 'Invite message copied! Ready to paste in any chat.'
      );
      window.setTimeout(() => {
        setCopiedType((prev) => (prev === type ? null : prev));
      }, 2200);
      return true;
    } catch {
      setShareFeedback('Select the link box above and copy it manually.');
      return false;
    }
  };

  const handleNativeShare = async () => {
    setShareFeedback(null);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: appName,
          text:
            mode === 'invite' && cleanHandle
              ? `Join me on ${appName} (@${cleanHandle})`
              : `Join me on ${appName}`,
          url: shareUrl,
        });
        setShareFeedback('Thanks for sharing!');
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Fallback smoothly to clipboard copy when Web Share fails (e.g. iframe restrictions)
      }
    }
    await copyToClipboard(shareUrl, 'link');
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(
    mode === 'invite' && cleanHandle
      ? `Join me on ${appName} (@${cleanHandle})`
      : `Join me on ${appName}`
  )}`;
  const smsHref = `sms:?body=${encodeURIComponent(shareText)}`;
  const mailHref = `mailto:?subject=${encodeURIComponent(`Join me on ${appName}`)}&body=${encodeURIComponent(shareText)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-app-modal-title"
      onClick={onClose}
      className={`fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 ${
        isClosing ? 'nx-backdrop-out' : 'animate-welcome-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md max-h-[92dvh] flex flex-col rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] shadow-2xl overflow-hidden text-slate-900 dark:text-[#E9EDEF] ${
          isClosing ? 'nx-modal-out' : 'animate-welcome-spring'
        }`}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#25D366]/85 to-transparent" />

        {/* Header */}
        <div className="px-5 pt-4 pb-3.5 flex items-center justify-between gap-3 border-b border-slate-100 dark:border-[#202C33]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#0B141A] border border-[#25D366]/40 flex items-center justify-center shrink-0 shadow-md">
              <BrandLogo size={28} src={logoUrl || '/pwa-192x192.png'} alt={appName} />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] uppercase text-[#00A884] dark:text-[#25D366]">
                <Share2 className="w-3 h-3" />
                <span>Share App</span>
              </div>
              <h2
                id="share-app-modal-title"
                className="text-base sm:text-lg font-display font-bold leading-tight truncate"
              >
                Invite Friends to {appName}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="min-w-[44px] min-h-[44px] rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] flex items-center justify-center text-slate-600 dark:text-[#E9EDEF] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 overflow-y-auto custom-scrollbar">
          {/* Link Type Selector */}
          {cleanHandle && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35]">
              <button
                type="button"
                onClick={() => {
                  setMode('invite');
                  setCopiedType(null);
                  setShareFeedback(null);
                }}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  mode === 'invite'
                    ? 'bg-[#25D366] text-[#0B141A] shadow-sm'
                    : 'text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>My Invite Link</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('direct');
                  setCopiedType(null);
                  setShareFeedback(null);
                }}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  mode === 'direct'
                    ? 'bg-[#25D366] text-[#0B141A] shadow-sm'
                    : 'text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>App Home Link</span>
              </button>
            </div>
          )}

          {/* Share URL Box */}
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                <Link2 className="w-3.5 h-3.5 text-[#25D366]" />
                {mode === 'invite' && cleanHandle
                  ? `Personal Invite (@${cleanHandle})`
                  : 'Official App Link'}
              </span>
              {resolvedOrigin.isPublicHttps && (
                <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] text-[10px] font-bold">
                  Live Link
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] px-3 py-2">
              <p className="flex-1 text-xs font-mono text-slate-800 dark:text-[#E9EDEF] break-all select-all leading-relaxed">
                {shareUrl}
              </p>
              <button
                type="button"
                onClick={() => void copyToClipboard(shareUrl, 'link')}
                aria-label="Copy app share link"
                className="min-h-[36px] px-3 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
              >
                {copiedType === 'link' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] leading-relaxed">
              {mode === 'invite' && cleanHandle
                ? 'Anyone opening this link can launch the app and view your profile right away.'
                : 'Share this link so anyone can open or install the app on Android, iOS, or Desktop.'}
            </p>
          </div>

          {/* Primary Native Share + Copy Invite Message */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="min-h-[46px] px-4 rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all"
            >
              <Share2 className="w-4 h-4" />
              <span>Share Now</span>
            </button>
            <button
              type="button"
              onClick={() => void copyToClipboard(shareText, 'message')}
              className="min-h-[46px] px-4 rounded-2xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] border border-slate-200 dark:border-[#2A3942] text-xs sm:text-sm font-semibold text-slate-800 dark:text-[#E9EDEF] flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
            >
              {copiedType === 'message' ? (
                <>
                  <Check className="w-4 h-4 text-[#25D366]" />
                  <span>Message Copied</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-[#25D366]" />
                  <span>Copy Invite Text</span>
                </>
              )}
            </button>
          </div>

          {shareFeedback && (
            <div className="rounded-xl bg-[#25D366]/12 border border-[#25D366]/35 px-3.5 py-2 text-xs font-medium text-[#008069] dark:text-[#25D366] flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{shareFeedback}</span>
            </div>
          )}

          {/* Direct App Platforms */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
              Quick Share Via
            </p>
            <div className="grid grid-cols-4 gap-2">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[54px] rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] hover:border-[#25D366]/50 flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-700 dark:text-[#E9EDEF] transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-[#25D366]" />
                <span>WhatsApp</span>
              </a>
              <a
                href={telegramHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[54px] rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] hover:border-sky-400/50 flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-700 dark:text-[#E9EDEF] transition-colors"
              >
                <Send className="w-4 h-4 text-sky-400" />
                <span>Telegram</span>
              </a>
              <a
                href={smsHref}
                className="min-h-[54px] rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] hover:border-emerald-400/50 flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-700 dark:text-[#E9EDEF] transition-colors"
              >
                <Smartphone className="w-4 h-4 text-emerald-400" />
                <span>SMS</span>
              </a>
              <a
                href={mailHref}
                className="min-h-[54px] rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] hover:border-amber-400/50 flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-700 dark:text-[#E9EDEF] transition-colors"
              >
                <Mail className="w-4 h-4 text-amber-400" />
                <span>Email</span>
              </a>
            </div>
          </div>

          {/* Scannable QR Code Section */}
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#25D366]" />
                <span className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF]">
                  Scan to Open App
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQrVisible((v) => !v)}
                className="text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] hover:underline"
              >
                {qrVisible ? 'Hide QR' : 'Show QR'}
              </button>
            </div>

            {qrVisible && (
              <div className="flex flex-col items-center gap-2.5 pt-1">
                {qrDataUrl ? (
                  <div className="p-2.5 rounded-2xl bg-white shadow-sm border border-slate-200">
                    <img
                      src={qrDataUrl}
                      alt={`QR code to open ${appName}`}
                      className="w-40 h-40 object-contain"
                    />
                  </div>
                ) : (
                  <div className="w-44 h-44 rounded-2xl bg-slate-200 dark:bg-[#202C33] animate-pulse" />
                )}
                {qrDataUrl && (
                  <a
                    href={qrDataUrl}
                    download={`${appName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-share-qr.png`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-200/80 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-[11px] font-semibold text-slate-700 dark:text-[#E9EDEF] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>Save QR Image</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
