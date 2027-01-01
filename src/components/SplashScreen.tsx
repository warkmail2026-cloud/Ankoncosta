import React, { useEffect, useState } from 'react';
import { AnimatedAppName } from './AnimatedAppName';
import {
  DEFAULT_SPLASH_SCREEN_CONFIG,
  SplashAnimationType,
  SplashScreenConfig,
} from '../types';

interface SplashScreenProps {
  config: SplashScreenConfig;
  fadingOut?: boolean;
  isPreview?: boolean;
  replayKey?: number;
  onSkip?: () => void;
}

const ANIMATION_CLASS_MAP: Record<SplashAnimationType, string> = {
  'fade-in': 'splash-anim-fade-in',
  'zoom-in': 'splash-anim-zoom-in',
  bounce: 'splash-anim-bounce',
  'slide-up': 'splash-anim-slide-up',
  rotate: 'splash-anim-rotate',
  pulse: 'splash-anim-pulse',
  glow: 'splash-anim-glow',
  '3d': 'splash-anim-3d',
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  let r = 37;
  let g = 211;
  let b = 102;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 0;
    g = parseInt(clean[1] + clean[1], 16) || 0;
    b = parseInt(clean[2] + clean[2], 16) || 0;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) || 0;
    g = parseInt(clean.slice(2, 4), 16) || 0;
    b = parseInt(clean.slice(4, 6), 16) || 0;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  config,
  fadingOut = false,
  isPreview = false,
  replayKey = 0,
  onSkip,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [progress, setProgress] = useState(20);

  const logoSrc = (config.logoUrl || '').trim();
  useEffect(() => {
    setImgFailed(false);
  }, [logoSrc]);

  const loadingStyle = config.loadingStyle || 'none';
  const showProgress = config.showProgressIndicator === true;

  useEffect(() => {
    if (loadingStyle === 'none' && !showProgress) return;
    setProgress(20);
    const totalMs = Math.max(400, Math.min(4000, Number(config.durationMs) || 550));
    const start = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - start;
      const pct = Math.min(100, Math.round(20 + (elapsed / totalMs) * 80));
      setProgress(pct);
      if (pct >= 100) window.clearInterval(timer);
    }, 45);
    return () => window.clearInterval(timer);
  }, [config.durationMs, loadingStyle, showProgress, replayKey]);

  const bgColor = config.backgroundColor || DEFAULT_SPLASH_SCREEN_CONFIG.backgroundColor;
  const textColor = config.textColor || DEFAULT_SPLASH_SCREEN_CONFIG.textColor;
  const brandName = (config.brandName || DEFAULT_SPLASH_SCREEN_CONFIG.brandName).trim();
  const speed = Math.min(2.5, Math.max(0.5, Number(config.animationSpeed) || 1));
  const entranceDurMs = Math.round(360 / speed);
  const loopDurMs = Math.round(1400 / speed);
  const animClass = ANIMATION_CLASS_MAP[config.animation] || 'splash-anim-fade-in';
  const glowColor = hexToRgba(textColor, 0.35);

  const rootStyle = {
    backgroundColor: bgColor,
    color: textColor,
    '--splash-dur': `${entranceDurMs}ms`,
    '--splash-loop-dur': `${loopDurMs}ms`,
    '--splash-glow-color': glowColor,
  } as React.CSSProperties;

  const resolvedSplashLogo =
    logoSrc && logoSrc !== '/cwf-logo.svg' && !imgFailed ? logoSrc : '/pwa-512x512.png';
  const logoSize = isPreview ? 64 : 76;
  const fromMatch = brandName.match(/^(from)\s+(.+)$/i);
  const bottomPrefix = fromMatch ? fromMatch[1] : 'from';
  const bottomTitle = fromMatch ? fromMatch[2].trim() : brandName;
  const bgEffect = config.bgEffect || 'none';
  const customBgImage = (config.customBgImageUrl || '').trim();
  const loadingText = (config.loadingText || '').trim();
  const canTapToSkip = Boolean(!isPreview && onSkip && config.tapToSkip !== false && !fadingOut);
  const showAmbientRings = bgEffect === 'glow' || config.animation === 'glow';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${bottomTitle || brandName}`}
      style={rootStyle}
      onClick={canTapToSkip ? onSkip : undefined}
      className={`${
        isPreview
          ? 'relative w-full h-full'
          : 'fixed inset-0 z-[100] min-h-dvh h-dvh w-full safe-x'
      } ${canTapToSkip ? 'cursor-pointer' : ''} flex flex-col items-center justify-between overflow-hidden select-none transition-opacity duration-150 ease-out will-change-[opacity] ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Optional Admin Custom Splash Background Image */}
      {customBgImage && (
        <img
          src={customBgImage}
          alt=""
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-30"
        />
      )}

      {/* Optional Background Effect Overlay */}
      {bgEffect !== 'none' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ${
            bgEffect === 'gradient-wave' ? 'cwf-bg-gradient-wave' : ''
          }`}
          style={{
            background:
              bgEffect === 'gradient-wave'
                ? `radial-gradient(circle at 30% 30%, ${hexToRgba(textColor, 0.14)} 0%, transparent 55%), radial-gradient(circle at 75% 75%, ${hexToRgba(textColor, 0.1)} 0%, transparent 55%)`
                : `radial-gradient(circle at 50% 45%, ${hexToRgba(textColor, 0.12)} 0%, transparent 62%)`,
          }}
        />
      )}

      {bgEffect === 'particles' && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {[18, 34, 58, 76, 86].map((leftPct, idx) => (
            <span
              key={idx}
              className="cwf-bg-particle absolute rounded-full"
              style={{
                left: `${leftPct}%`,
                top: `${20 + idx * 14}%`,
                width: 4,
                height: 4,
                backgroundColor: textColor,
                opacity: 0.4,
                animationDelay: `${idx * 0.4}s`,
              }}
            />
          ))}
        </div>
      )}

      {/* Top safe spacer */}
      <div className={`${isPreview ? 'h-6' : 'pt-[max(2rem,env(safe-area-inset-top,0px))]'} shrink-0`} />

      {/* Centered WhatsApp-Style Minimal Brand Logo */}
      <div
        key={`${config.animation}-${replayKey}`}
        className={`relative z-10 flex flex-col items-center justify-center px-6 gap-4 w-full ${animClass}`}
      >
        {showAmbientRings && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-[-18px] rounded-full cwf-splash-aura-bloom"
              style={{
                background: `radial-gradient(circle, ${hexToRgba(textColor, 0.24)} 0%, transparent 72%)`,
              }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-[-8px] rounded-[24px] border border-transparent cwf-splash-halo-ring"
              style={{
                borderTopColor: hexToRgba(textColor, 0.75),
                borderRightColor: hexToRgba(textColor, 0.35),
              }}
            />
          </>
        )}

        {loadingStyle === 'pulse-ring' && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[-16px] rounded-full border-2 cwf-splash-pulse-ring"
            style={{ borderColor: hexToRgba(textColor, 0.45) }}
          />
        )}

        <div className="relative z-10 rounded-2xl p-2 flex items-center justify-center">
          <img
            src={resolvedSplashLogo}
            alt={`${bottomTitle || brandName} logo`}
            referrerPolicy="no-referrer"
            onError={() => {
              if (resolvedSplashLogo !== '/pwa-512x512.png') {
                setImgFailed(true);
              }
            }}
            style={{ width: logoSize, height: logoSize }}
            className="relative z-10 object-contain rounded-2xl"
          />
        </div>

        {/* Optional Admin Loading Indicator */}
        {loadingStyle !== 'none' && (
          <div className="flex flex-col items-center gap-1.5 mt-1">
            {loadingStyle === 'bar' && (
              <div
                className="w-28 h-1 rounded-full overflow-hidden"
                style={{ backgroundColor: hexToRgba(textColor, 0.16) }}
              >
                <div
                  className="h-full rounded-full transition-all duration-100"
                  style={{
                    width: `${progress}%`,
                    backgroundColor: textColor,
                  }}
                />
              </div>
            )}
            {loadingStyle === 'spinner' && (
              <div
                className="w-5 h-5 rounded-full border-2 cwf-splash-spinner-ring"
                style={{
                  borderColor: hexToRgba(textColor, 0.2),
                  borderTopColor: textColor,
                }}
              />
            )}
            {loadingStyle === 'dots' && (
              <div className="flex items-center gap-1.5">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="w-1.5 h-1.5 rounded-full cwf-splash-dot"
                    style={{
                      backgroundColor: textColor,
                      animationDelay: `${i * 0.18}s`,
                    }}
                  />
                ))}
              </div>
            )}
            {loadingStyle === 'orbit' && (
              <div className="relative w-7 h-7 flex items-center justify-center" aria-hidden="true">
                <span
                  className="absolute inset-0 rounded-full border-2 border-transparent cwf-loader-orbit-outer"
                  style={{ borderTopColor: textColor, borderRightColor: hexToRgba(textColor, 0.4) }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: textColor }}
                />
              </div>
            )}
            {loadingStyle === 'skeleton-shimmer' && (
              <div
                className="w-36 h-2 rounded-full overflow-hidden nx-skeleton"
                style={{ backgroundColor: hexToRgba(textColor, 0.14) }}
                aria-hidden="true"
              />
            )}
            {loadingText && (
              <span
                className="text-[11px] font-medium tracking-wide opacity-75 max-w-[240px] text-center truncate"
                style={{ color: '#8696A0' }}
              >
                {loadingText}
              </span>
            )}
            {showProgress && (
              <span
                className="text-[10px] font-mono opacity-65 tabular-nums"
                style={{ color: '#8696A0' }}
              >
                {progress}%
              </span>
            )}
          </div>
        )}
      </div>

      {/* Bottom "from NEXUS" Lockup */}
      <div
        key={`text-${replayKey}`}
        className={`relative z-10 ${
          isPreview ? 'pb-7 sm:pb-9' : 'pb-[max(2rem,env(safe-area-inset-bottom,0px))]'
        } px-6 text-center max-w-full splash-text-enter`}
      >
        <p className="text-xs leading-tight">
          <span
            className={`text-[#8696A0] font-normal ${
              fromMatch && bottomPrefix === bottomPrefix.toUpperCase()
                ? 'tracking-[0.2em] uppercase text-[10px]'
                : 'tracking-wide'
            }`}
          >
            {bottomPrefix}
          </span>
          <AnimatedAppName
            name={bottomTitle}
            as="span"
            disableGlobalAnim={isPreview}
            className="block mt-0.5 text-sm sm:text-base font-display font-bold tracking-wider break-words"
          />
        </p>
      </div>
    </div>
  );
};
