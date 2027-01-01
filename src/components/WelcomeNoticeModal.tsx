import React, { useEffect, useState } from 'react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import {
  WelcomeNoticeAnimation,
  WelcomeNoticeConfig,
  WelcomeNoticeCtaAction,
  WelcomeNoticeTheme,
} from '../types';
import { BrandLogo } from './BrandLogo';
import { useAnimatedPresence } from './GlobalLiveAnimation';

interface WelcomeNoticeModalProps {
  notice: WelcomeNoticeConfig | null;
  open: boolean;
  appName?: string;
  logoUrl?: string;
  isPreview?: boolean;
  onDismiss: () => void;
  onAction: (action: WelcomeNoticeCtaAction) => void;
}

const THEME_TOKENS: Record<
  WelcomeNoticeTheme,
  {
    headerBg: string;
    glowBg: string;
    accentText: string;
    badgeBg: string;
    ctaBg: string;
    ctaText: string;
    ringBorder: string;
    topRule: string;
  }
> = {
  emerald: {
    headerBg: 'from-[#005C4B]/90 via-[#0B2A24]/95 to-[#111B21]',
    glowBg: 'bg-[#25D366]/30',
    accentText: 'text-[#00A884] dark:text-[#25D366]',
    badgeBg: 'bg-[#25D366]/15 border-[#25D366]/30',
    ctaBg: 'bg-[#25D366] hover:bg-[#20bd5a]',
    ctaText: 'text-[#0B141A]',
    ringBorder: 'border-[#25D366]/40',
    topRule: 'from-transparent via-[#25D366]/80 to-transparent',
  },
  midnight: {
    headerBg: 'from-[#1D4ED8]/65 via-[#0F1E3A]/95 to-[#111B21]',
    glowBg: 'bg-[#53BDEB]/30',
    accentText: 'text-sky-600 dark:text-[#53BDEB]',
    badgeBg: 'bg-[#53BDEB]/15 border-[#53BDEB]/30',
    ctaBg: 'bg-[#53BDEB] hover:bg-[#3aaee0]',
    ctaText: 'text-[#0B141A]',
    ringBorder: 'border-[#53BDEB]/40',
    topRule: 'from-transparent via-[#53BDEB]/80 to-transparent',
  },
  gold: {
    headerBg: 'from-[#B45309]/65 via-[#2C1E0B]/95 to-[#111B21]',
    glowBg: 'bg-amber-400/30',
    accentText: 'text-amber-600 dark:text-amber-300',
    badgeBg: 'bg-amber-400/15 border-amber-400/30',
    ctaBg: 'bg-amber-400 hover:bg-amber-300',
    ctaText: 'text-[#0B141A]',
    ringBorder: 'border-amber-400/40',
    topRule: 'from-transparent via-amber-400/80 to-transparent',
  },
  crimson: {
    headerBg: 'from-[#BE123C]/65 via-[#2E0F1B]/95 to-[#111B21]',
    glowBg: 'bg-rose-500/30',
    accentText: 'text-rose-600 dark:text-rose-300',
    badgeBg: 'bg-rose-500/15 border-rose-500/30',
    ctaBg: 'bg-rose-500 hover:bg-rose-400',
    ctaText: 'text-white',
    ringBorder: 'border-rose-400/40',
    topRule: 'from-transparent via-rose-400/80 to-transparent',
  },
};

const ANIMATION_CLASS: Record<WelcomeNoticeAnimation, string> = {
  spring: 'animate-welcome-spring',
  float: 'animate-welcome-float',
  slide: 'animate-welcome-slide',
  zoom: 'animate-welcome-zoom',
};

export const WelcomeNoticeModal: React.FC<WelcomeNoticeModalProps> = ({
  notice,
  open,
  appName = 'NEXUS CHAT PRO',
  logoUrl,
  isPreview = false,
  onDismiss,
  onAction,
}) => {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [notice?.imageUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onDismiss]);

  const { shouldRender, isClosing } = useAnimatedPresence(Boolean(open && notice), 165);

  if (!shouldRender || !notice) return null;

  const theme = THEME_TOKENS[notice.theme] || THEME_TOKENS.emerald;
  const animClass = ANIMATION_CLASS[notice.animationStyle] || ANIMATION_CLASS.spring;
  const hasBanner = Boolean(notice.imageUrl && notice.imageUrl.trim() && !imageFailed);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-notice-title"
      onClick={onDismiss}
      className={`fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 ${
        isClosing ? 'nx-backdrop-out' : 'animate-welcome-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-md max-h-[90dvh] overflow-y-auto pb-[max(0.25rem,env(safe-area-inset-bottom,0px))] rounded-3xl bg-white dark:bg-[#111B21] border ${theme.ringBorder} shadow-2xl text-slate-900 dark:text-[#E9EDEF] ${
          isClosing ? 'nx-modal-out' : animClass
        }`}
      >
        <div className={`h-[2px] w-full bg-gradient-to-r ${theme.topRule}`} />

        {/* Close Button (44px+ touch target) */}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close welcome notice"
          className="absolute top-3 right-3 z-20 min-w-[44px] min-h-[44px] rounded-full bg-black/45 hover:bg-black/70 text-[#E9EDEF] flex items-center justify-center transition-colors backdrop-blur-xs"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Hero / Banner Media or Animated Emblem */}
        {hasBanner ? (
          <div className="relative h-44 sm:h-48 w-full bg-[#0B141A] overflow-hidden">
            <img
              src={notice.imageUrl}
              alt={notice.title || appName}
              onError={() => setImageFailed(true)}
              className="w-full h-full object-cover animate-ken-burns"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-white dark:from-[#111B21] via-black/25 to-transparent" />
          </div>
        ) : (
          <div
            className={`relative pt-8 pb-6 px-6 bg-gradient-to-b ${theme.headerBg} flex flex-col items-center justify-center overflow-hidden`}
          >
            {/* Subtle sparkle accents */}
            <span className="absolute top-5 left-10 w-1.5 h-1.5 rounded-full bg-white/40 animate-ping" />
            <span className="absolute bottom-5 right-12 w-2 h-2 rounded-full bg-[#25D366]/50 animate-pulse" />
            <div className="relative flex items-center justify-center">
              <div
                className={`absolute w-28 h-28 rounded-full blur-xl ${theme.glowBg} animate-welcome-halo`}
              />
              <div
                className={`relative w-18 h-18 rounded-2xl bg-[#0B141A]/95 border ${theme.ringBorder} flex items-center justify-center shadow-xl`}
              >
                <BrandLogo size={40} src={logoUrl} alt={appName} />
              </div>
            </div>
          </div>
        )}

        {/* Content */}
        <div className="px-6 pt-4 pb-6 space-y-4">
          <div className="space-y-2.5 text-center animate-welcome-stagger-1">
            {(notice.badgeText.trim() || isPreview) && (
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${theme.badgeBg} text-[11px] font-bold tracking-[0.12em] uppercase ${theme.accentText}`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{notice.badgeText.trim() || 'ADMIN PREVIEW'}</span>
              </div>
            )}

            <h2
              id="welcome-notice-title"
              className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-[#E9EDEF] leading-tight"
            >
              {notice.title.trim() || `Welcome to ${appName}`}
            </h2>
          </div>

          {notice.message.trim() && (
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B141A]/65 border border-slate-100 dark:border-[#202C33] px-4 py-3 animate-welcome-stagger-2">
              <p className="text-sm text-slate-600 dark:text-[#C9D4DA] leading-relaxed text-center whitespace-pre-line max-h-56 overflow-y-auto custom-scrollbar">
                {notice.message}
              </p>
            </div>
          )}

          <div className="pt-1 flex flex-col sm:flex-row gap-2.5 animate-welcome-stagger-3">
            <button
              type="button"
              onClick={() => onAction(notice.ctaAction)}
              className={`w-full min-h-[46px] px-5 py-3 rounded-2xl ${theme.ctaBg} ${theme.ctaText} text-sm font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.98] shadow-lg`}
            >
              <span>{notice.ctaLabel.trim() || 'Got it'}</span>
              {notice.ctaAction !== 'dismiss' && <ArrowRight className="w-4 h-4" />}
            </button>

            {notice.ctaAction !== 'dismiss' && (
              <button
                type="button"
                onClick={onDismiss}
                className="sm:w-auto min-h-[46px] px-5 py-3 rounded-2xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-sm font-semibold text-slate-800 dark:text-[#E9EDEF] transition-colors"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
