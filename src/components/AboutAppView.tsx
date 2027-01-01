import React, { useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Headphones,
  History,
  Mail,
  Phone,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AppInfoConfig, DEFAULT_APP_INFO_CONFIG } from '../types';
import { APP_SHORT_BUILD_ID, APP_VERSION } from '../version';
import { BrandLogo } from './BrandLogo';
import { AnimatedAppName } from './AnimatedAppName';

interface AboutAppViewProps {
  appInfo?: AppInfoConfig;
  fallbackAppName?: string;
  fallbackLogoUrl?: string;
  fallbackTagline?: string;
  isAppInstalled?: boolean;
  installPromptAvailable?: boolean;
  platformBadge?: string;
  onTriggerInstall?: () => Promise<void> | void;
  updateState: {
    updateAvailable: boolean;
    latestTitle?: string;
    latestVersion?: string;
    description?: string;
    releaseNotes?: string;
    isUpdating: boolean;
    isChecking: boolean;
    checkResultMessage?: string | null;
    error?: string | null;
    applyUpdate: () => Promise<void> | void;
    checkForUpdates: () => Promise<unknown>;
  };
  onOpenUpdateHistory?: () => void;
  unreadUpdateCount?: number;
  onOpenShareApp?: () => void;
}

export const AboutAppView: React.FC<AboutAppViewProps> = ({
  appInfo,
  fallbackAppName,
  fallbackLogoUrl,
  fallbackTagline,
  isAppInstalled,
  installPromptAvailable,
  platformBadge,
  onTriggerInstall,
  updateState,
  onOpenUpdateHistory,
  unreadUpdateCount = 0,
  onOpenShareApp,
}) => {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const info = appInfo && appInfo.published !== false ? appInfo : DEFAULT_APP_INFO_CONFIG;
  const resolvedName = (info.appName || fallbackAppName || 'NEXUS CHAT PRO').trim();
  const resolvedLogo = info.appLogoUrl || fallbackLogoUrl || '/pwa-192x192.png';
  const resolvedVersion = (info.appVersion || APP_VERSION).trim();
  const resolvedDescription =
    info.appDescription?.trim() ||
    fallbackTagline?.trim() ||
    DEFAULT_APP_INFO_CONFIG.appDescription;

  const resolvedStudioName =
    info.developerName?.trim() && info.developerName.trim() !== 'Ankon Studio'
      ? info.developerName.trim()
      : "Ankon's Studio";

  const handleCopyText = (key: string, value?: string) => {
    const clean = String(value || '').trim();
    if (!clean) return;
    void navigator.clipboard
      ?.writeText(clean)
      .then(() => {
        setCopiedKey(key);
        window.setTimeout(() => {
          setCopiedKey((prev) => (prev === key ? null : prev));
        }, 1800);
      })
      .catch(() => {});
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 animate-nexus-panel">
      {/* 1-4. Hero Identity: App Logo, App Name, App Version, App Description */}
      <div className="rounded-3xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-6 text-center space-y-3 shadow-xs">
        <BrandLogo size={64} src={resolvedLogo} alt={resolvedName} className="mx-auto" />
        <div>
          <h3 className="text-xl font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
            <AnimatedAppName name={resolvedName} as="span" />
          </h3>
          <div className="mt-1 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-200/70 dark:bg-[#202C33] text-[11px] font-mono text-slate-700 dark:text-[#AEBAC1]">
            <span>Version {resolvedVersion}</span>
            <span className="opacity-50">•</span>
            <span>Build {APP_SHORT_BUILD_ID}</span>
          </div>
        </div>
        {resolvedDescription && (
          <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#8696A0] max-w-md mx-auto leading-relaxed">
            {resolvedDescription}
          </p>
        )}

        {/* Install & Live Update Controls */}
        <div className="pt-2 flex flex-col items-center gap-2.5">
          {!isAppInstalled && onTriggerInstall ? (
            <button
              type="button"
              onClick={() => void onTriggerInstall()}
              className="animate-install-pop px-5 py-2.5 min-h-[44px] rounded-full bg-[#25D366] text-[#0B141A] text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-md"
            >
              <Download className="w-4 h-4" />
              <span>
                {installPromptAvailable
                  ? 'Install App (1-Click)'
                  : platformBadge
                    ? `Download Center (${platformBadge})`
                    : 'Install App / Download Center'}
              </span>
            </button>
          ) : isAppInstalled ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-semibold">
                <Check className="w-3.5 h-3.5" />
                <span>App Installed</span>
              </span>
              {onTriggerInstall && (
                <button
                  type="button"
                  onClick={() => void onTriggerInstall()}
                  className="px-3.5 py-1.5 rounded-full bg-slate-200/70 dark:bg-[#202C33] text-xs font-medium text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]"
                >
                  Download Center
                </button>
              )}
            </div>
          ) : null}

          {updateState.updateAvailable ? (
            <div className="w-full max-w-sm rounded-2xl bg-[#25D366]/12 border border-[#25D366]/35 p-4 space-y-2.5 text-center">
              <p className="text-xs font-bold text-[#008069] dark:text-[#25D366]">
                {updateState.latestTitle || `Update Available · v${updateState.latestVersion}`}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-[#B7C4CC] leading-relaxed">
                {updateState.description ||
                  updateState.releaseNotes ||
                  'A newer build is ready. Update now without losing chats or login.'}
              </p>
              <button
                type="button"
                disabled={updateState.isUpdating}
                onClick={() => void updateState.applyUpdate()}
                className="w-full py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${updateState.isUpdating ? 'animate-spin' : ''}`} />
                <span>{updateState.isUpdating ? 'Updating & Reloading...' : 'Update Now'}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={updateState.isChecking}
                onClick={() => void updateState.checkForUpdates()}
                className="px-4 py-2 rounded-full bg-slate-200/70 dark:bg-[#202C33] text-xs font-medium text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942] flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${updateState.isChecking ? 'animate-spin' : ''}`} />
                <span>{updateState.isChecking ? 'Checking...' : 'Check for updates'}</span>
              </button>

              {onOpenUpdateHistory && (
                <button
                  type="button"
                  onClick={onOpenUpdateHistory}
                  className="px-4 py-2 rounded-full bg-slate-200/70 dark:bg-[#202C33] text-xs font-medium text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942] flex items-center gap-1.5"
                >
                  <History className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Release History</span>
                  {unreadUpdateCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#25D366] text-[#0B141A] text-[10px] font-bold">
                      {unreadUpdateCount}
                    </span>
                  )}
                </button>
              )}

              {onOpenShareApp && (
                <button
                  type="button"
                  onClick={onOpenShareApp}
                  className="px-4 py-2 rounded-full bg-[#25D366]/15 border border-[#25D366]/35 text-xs font-semibold text-[#008069] dark:text-[#25D366] hover:bg-[#25D366]/25 flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share App Link</span>
                </button>
              )}
            </div>
          )}

          {updateState.checkResultMessage && !updateState.updateAvailable && (
            <p className="text-xs text-[#25D366] font-medium">{updateState.checkResultMessage}</p>
          )}
          {updateState.error && (
            <p className="text-xs text-rose-400 font-medium">{updateState.error}</p>
          )}
        </div>
      </div>

      {/* UPGRADED ULTRA-PREMIUM DEVELOPER STUDIO & CONTACT SUPPORT GLASSMORPHISM CARD */}
      <div className="relative overflow-hidden rounded-3xl nexus-glass-card p-5 sm:p-6 space-y-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-16 w-44 h-44 rounded-full bg-[#25D366]/14 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 -left-12 w-40 h-40 rounded-full bg-[#53BDEB]/14 blur-2xl"
        />

        {/* Studio Header */}
        <div className="relative flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#25D366]/25 via-[#00A884]/20 to-[#53BDEB]/25 border border-[#25D366]/40 flex items-center justify-center shadow-[0_0_24px_-6px_rgba(37,211,102,0.5)] shrink-0">
              <Code2 className="w-6 h-6 text-[#25D366]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-base sm:text-lg font-display font-bold text-white truncate">
                  {resolvedStudioName}
                </h4>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#25D366]/20 to-[#53BDEB]/20 border border-[#53BDEB]/35 text-[10px] font-bold uppercase tracking-wider text-[#53BDEB]">
                  <Sparkles className="w-3 h-3 text-[#25D366]" />
                  Developer
                </span>
              </div>
              <p className="text-xs font-medium bg-gradient-to-r from-[#25D366] to-[#53BDEB] bg-clip-text text-transparent mt-0.5">
                Creativity Meets Technology
              </p>
            </div>
          </div>

          <div className="hidden sm:flex flex-col items-end text-right shrink-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8696A0]">
              <Calendar className="w-3.5 h-3.5 text-[#53BDEB]" />
              {info.releaseDate || 'Current Release'}
            </span>
            <span className="text-[10px] text-[#8696A0]/80 mt-0.5 font-mono">
              v{APP_VERSION} {info.updatedAtMs ? `• ${new Date(info.updatedAtMs).toLocaleDateString()}` : ''}
            </span>
          </div>
        </div>

        {/* Contact & Links Grid */}
        <div className="relative space-y-2.5 pt-1">
          {info.developerEmail && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#111B21]/75 border border-white/10 hover:border-[#25D366]/40 px-3.5 py-2.5 transition-colors">
              <a
                href={`mailto:${info.developerEmail}`}
                className="flex items-center gap-3 min-w-0 flex-1 group"
              >
                <span className="w-8 h-8 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-[#8696A0] font-semibold">
                    Developer Email
                  </span>
                  <span className="block text-xs font-medium text-[#E9EDEF] group-hover:text-[#25D366] truncate">
                    {info.developerEmail}
                  </span>
                </span>
              </a>
              <button
                type="button"
                onClick={() => handleCopyText('dev_email', info.developerEmail)}
                aria-label="Copy developer email"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-[#E9EDEF] shrink-0 transition-colors"
              >
                {copiedKey === 'dev_email' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#25D366]" />
                    <span className="text-[#25D366]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#53BDEB]" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}

          {info.contactSupportEmail && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#111B21]/75 border border-white/10 hover:border-[#53BDEB]/40 px-3.5 py-2.5 transition-colors">
              <a
                href={`mailto:${info.contactSupportEmail}`}
                className="flex items-center gap-3 min-w-0 flex-1 group"
              >
                <span className="w-8 h-8 rounded-xl bg-[#53BDEB]/15 text-[#53BDEB] flex items-center justify-center shrink-0">
                  <Headphones className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-[#8696A0] font-semibold">
                    Support Email
                  </span>
                  <span className="block text-xs font-medium text-[#E9EDEF] group-hover:text-[#53BDEB] truncate">
                    {info.contactSupportEmail}
                  </span>
                </span>
              </a>
              <button
                type="button"
                onClick={() => handleCopyText('supp_email', info.contactSupportEmail)}
                aria-label="Copy support email"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-[#E9EDEF] shrink-0 transition-colors"
              >
                {copiedKey === 'supp_email' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#25D366]" />
                    <span className="text-[#25D366]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#53BDEB]" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}

          {info.contactSupportPhone && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#111B21]/75 border border-white/10 hover:border-[#25D366]/40 px-3.5 py-2.5 transition-colors">
              <a
                href={`tel:${info.contactSupportPhone}`}
                className="flex items-center gap-3 min-w-0 flex-1 group"
              >
                <span className="w-8 h-8 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                  <Phone className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-[#8696A0] font-semibold">
                    Support Phone
                  </span>
                  <span className="block text-xs font-medium text-[#E9EDEF] group-hover:text-[#25D366] truncate">
                    {info.contactSupportPhone}
                  </span>
                </span>
              </a>
              <button
                type="button"
                onClick={() => handleCopyText('supp_phone', info.contactSupportPhone)}
                aria-label="Copy support phone number"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-[#E9EDEF] shrink-0 transition-colors"
              >
                {copiedKey === 'supp_phone' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#25D366]" />
                    <span className="text-[#25D366]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#53BDEB]" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Action Website Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {info.developerWebsite && (
              <a
                href={info.developerWebsite}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-[#25D366]/15 to-[#00A884]/10 hover:from-[#25D366]/25 hover:to-[#00A884]/20 border border-[#25D366]/35 px-3.5 py-2.5 text-xs font-semibold text-[#E9EDEF] transition-all"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Code2 className="w-4 h-4 text-[#25D366] shrink-0" />
                  <span className="truncate">Visit Studio Website</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
              </a>
            )}

            {info.officialWebsite && (
              <a
                href={info.officialWebsite}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-[#53BDEB]/15 to-[#06B6D4]/10 hover:from-[#53BDEB]/25 hover:to-[#06B6D4]/20 border border-[#53BDEB]/35 px-3.5 py-2.5 text-xs font-semibold text-[#E9EDEF] transition-all"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Globe className="w-4 h-4 text-[#53BDEB] shrink-0" />
                  <span className="truncate">Visit Official Website</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-[#53BDEB] shrink-0" />
              </a>
            )}

            {info.contactSupportUrl && (
              <a
                href={info.contactSupportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sm:col-span-2 min-h-[42px] flex items-center justify-between gap-2 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 px-3.5 py-2.5 text-xs font-semibold text-[#E9EDEF] transition-all"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Headphones className="w-4 h-4 text-[#25D366] shrink-0" />
                  <span className="truncate">Open Online Support Portal</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-[#8696A0] shrink-0" />
              </a>
            )}
          </div>
        </div>

        {/* Studio Passion Footer */}
        <div className="relative pt-3 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-[11px]">
          <p className="font-medium text-[#E9EDEF]/90">
            Designed &amp; Developed with Passion by{' '}
            <span className="text-[#25D366] font-semibold">Ankon Costa</span>.
          </p>
          <span className="sm:hidden text-[10px] text-[#8696A0] font-mono">
            Release: {info.releaseDate || 'Current'}
          </span>
        </div>
      </div>

      {/* 7 & 8. Latest Updates & What's New */}
      {(info.latestUpdatesSummary?.trim() || (info.whatsNewItems && info.whatsNewItems.length > 0)) && (
        <div className="rounded-2xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#25D366]" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
              Latest Updates &amp; What&apos;s New
            </h4>
          </div>

          {info.latestUpdatesSummary?.trim() && (
            <p className="text-xs text-slate-600 dark:text-[#B7C4CC] leading-relaxed whitespace-pre-line">
              {info.latestUpdatesSummary}
            </p>
          )}

          {info.whatsNewItems && info.whatsNewItems.length > 0 && (
            <ul className="space-y-1.5 pt-1 border-t border-slate-200/70 dark:border-[#222E35]">
              {info.whatsNewItems.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-slate-700 dark:text-[#E9EDEF]">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#25D366] shrink-0" />
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 9 & 10. Privacy Policy & Terms & Conditions */}
      <div className="rounded-2xl bg-slate-50 dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] divide-y divide-slate-200/70 dark:divide-[#222E35] overflow-hidden">
        <div>
          <button
            type="button"
            onClick={() => setPrivacyOpen((p) => !p)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-100/70 dark:hover:bg-[#202C33]/50 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-[#25D366] shrink-0" />
              <span className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                Privacy Policy
              </span>
            </div>
            {privacyOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>
          {privacyOpen && (
            <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-[#B7C4CC] leading-relaxed whitespace-pre-line">
              {info.privacyPolicyText || 'Privacy policy details are maintained by the app administrator.'}
            </div>
          )}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setTermsOpen((p) => !p)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-100/70 dark:hover:bg-[#202C33]/50 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText className="w-4 h-4 text-[#25D366] shrink-0" />
              <span className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                Terms &amp; Conditions
              </span>
            </div>
            {termsOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>
          {termsOpen && (
            <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-[#B7C4CC] leading-relaxed whitespace-pre-line">
              {info.termsConditionsText || 'Terms & Conditions are maintained by the app administrator.'}
            </div>
          )}
        </div>
      </div>

      {/* 13. Copyright Information */}
      <p className="text-center text-[11px] text-slate-500 dark:text-[#8696A0] pb-4">
        {info.copyrightText || `© ${new Date().getFullYear()} ${resolvedName}. All rights reserved.`}
      </p>
    </div>
  );
};
