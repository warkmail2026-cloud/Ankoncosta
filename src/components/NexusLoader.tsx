import React from 'react';
import { AppLoaderStyle, AppLoadingControlConfig, DEFAULT_APP_LOADING_CONTROL } from '../types';
import { BrandLogo } from './BrandLogo';

interface NexusLoaderProps {
  config?: AppLoadingControlConfig;
  styleOverride?: AppLoaderStyle;
  textOverride?: string;
  accentColorOverride?: string;
  compact?: boolean;
  fullScreen?: boolean;
  className?: string;
}

export interface BackgroundLoadingBadgeProps {
  active: boolean;
  config?: AppLoadingControlConfig;
  logoUrl?: string;
  appName?: string;
  isPreview?: boolean;
}

export const BackgroundLoadingBadge: React.FC<BackgroundLoadingBadgeProps> = ({
  active,
  config,
  logoUrl,
  appName = 'NEXUS CHAT PRO',
  isPreview = false,
}) => {
  const effective = { ...DEFAULT_APP_LOADING_CONTROL, ...(config || {}) };
  if (!active || effective.cornerLogoEnabled === false) return null;

  const accent = effective.accentColor || '#25D366';
  const pos = effective.cornerPosition || 'top-right';
  const label = (effective.cornerLabel || '').trim();

  const posClass = isPreview
    ? pos === 'top-left'
      ? 'top-2.5 left-2.5'
      : pos === 'bottom-left'
        ? 'bottom-12 left-2.5'
        : pos === 'bottom-right'
          ? 'bottom-12 right-2.5'
          : 'top-2.5 right-2.5'
    : pos === 'top-left'
      ? 'top-[max(0.75rem,env(safe-area-inset-top,0px))] left-[max(0.75rem,env(safe-area-inset-left,0px))]'
      : pos === 'bottom-left'
        ? 'bottom-[max(4.75rem,calc(env(safe-area-inset-bottom,0px)+4.5rem))] left-[max(0.75rem,env(safe-area-inset-left,0px))]'
        : pos === 'bottom-right'
          ? 'bottom-[max(4.75rem,calc(env(safe-area-inset-bottom,0px)+4.5rem))] right-[max(0.75rem,env(safe-area-inset-right,0px))]'
          : 'top-[max(0.75rem,env(safe-area-inset-top,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))]';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label ? `${appName}: ${label}` : `${appName} background sync`}
      className={`${
        isPreview ? 'absolute' : 'fixed'
      } ${posClass} z-[85] pointer-events-none select-none flex items-center gap-2 px-2 py-1.5 rounded-2xl bg-[#0B141A]/90 border border-white/10 shadow-[0_8px_24px_-6px_rgba(0,0,0,0.65)] backdrop-blur-sm animate-fade-in`}
    >
      <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border-2 border-transparent cwf-splash-spinner-ring"
          style={{
            borderTopColor: accent,
            borderRightColor: '#53BDEB',
            borderBottomColor: `${accent}25`,
          }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-[-3px] rounded-full opacity-35 cwf-splash-aura-bloom"
          style={{
            background: `radial-gradient(circle, ${accent}66 0%, transparent 70%)`,
          }}
        />
        <div className="relative z-10 rounded-full overflow-hidden flex items-center justify-center bg-[#111B21] p-0.5">
          <BrandLogo
            size={18}
            src={logoUrl}
            alt={appName}
            disableGlobalAnim
          />
        </div>
      </div>
      {label && (
        <span className="text-[10px] font-medium tracking-wide text-[#E9EDEF] pr-0.5 max-w-[110px] truncate">
          {label}
        </span>
      )}
    </div>
  );
};

export const NexusLoader: React.FC<NexusLoaderProps> = ({
  config,
  styleOverride,
  textOverride,
  accentColorOverride,
  compact = false,
  fullScreen = false,
  className = '',
}) => {
  const effective = config || DEFAULT_APP_LOADING_CONTROL;
  const loaderStyle: AppLoaderStyle = styleOverride || effective.loaderStyle || 'spinner';
  const accent = accentColorOverride || effective.accentColor || '#25D366';
  const label =
    textOverride !== undefined
      ? textOverride
      : effective.loadingText || 'Loading NEXUS CHAT PRO...';
  const animEnabled = effective.enabled !== false;

  const renderGraphic = () => {
    if (!animEnabled) {
      return (
        <div
          className="w-5 h-5 rounded-full border-2"
          style={{ borderColor: `${accent}44`, borderTopColor: accent }}
        />
      );
    }

    switch (loaderStyle) {
      case 'dots':
        return (
          <div className="flex items-center gap-1.5 py-1" aria-hidden="true">
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className="w-2.5 h-2.5 rounded-full cwf-splash-dot"
                style={{
                  backgroundColor: accent,
                  animationDelay: `${idx * 0.16}s`,
                  boxShadow: `0 0 10px ${accent}66`,
                }}
              />
            ))}
          </div>
        );

      case 'pulse-ring':
        return (
          <div className="relative w-10 h-10 flex items-center justify-center" aria-hidden="true">
            <span
              className="absolute inset-0 rounded-full border-2 cwf-splash-pulse-ring"
              style={{ borderColor: accent }}
            />
            <span
              className="absolute inset-1.5 rounded-full border cwf-splash-pulse-ring"
              style={{ borderColor: '#53BDEB', animationDelay: '0.45s' }}
            />
            <span
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: accent, boxShadow: `0 0 12px ${accent}` }}
            />
          </div>
        );

      case 'orbit':
        return (
          <div className="relative w-11 h-11 flex items-center justify-center" aria-hidden="true">
            <span
              className="absolute inset-0 rounded-full border-2 border-transparent cwf-loader-orbit-outer"
              style={{ borderTopColor: accent, borderRightColor: `${accent}66` }}
            />
            <span
              className="absolute inset-2 rounded-full border-2 border-transparent cwf-loader-orbit-inner"
              style={{ borderBottomColor: '#53BDEB', borderLeftColor: '#53BDEB66' }}
            />
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: accent }}
            />
          </div>
        );

      case 'bar':
        return (
          <div
            className={`${compact ? 'w-32' : 'w-44'} h-1.5 rounded-full overflow-hidden bg-white/10`}
            aria-hidden="true"
          >
            <div
              className="h-full w-1/2 rounded-full cwf-loader-bar-sweep"
              style={{
                background: `linear-gradient(90deg, transparent, ${accent}, #53BDEB, transparent)`,
              }}
            />
          </div>
        );

      case 'skeleton':
        return (
          <div className={`${compact ? 'w-44' : 'w-60'} space-y-2`} aria-hidden="true">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full nx-skeleton shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-2.5 rounded-full nx-skeleton w-3/4" />
                <div className="h-2 rounded-full nx-skeleton w-1/2" />
              </div>
            </div>
            {!compact && <div className="h-2.5 rounded-full nx-skeleton w-full" />}
          </div>
        );

      case 'spinner':
      default:
        return (
          <div className="relative w-8 h-8 flex items-center justify-center" aria-hidden="true">
            <div
              className="w-8 h-8 rounded-full border-2 cwf-splash-spinner-ring"
              style={{
                borderColor: `${accent}30`,
                borderTopColor: accent,
                borderRightColor: '#53BDEB',
              }}
            />
          </div>
        );
    }
  };

  const inner = (
    <div
      role="status"
      aria-live="polite"
      className={`cwf-slot-target-loading flex flex-col items-center justify-center gap-2.5 text-center ${className}`}
    >
      {renderGraphic()}
      {label && (
        <span className="text-xs font-medium tracking-wide text-[#8696A0]">
          {label}
        </span>
      )}
    </div>
  );

  if (!fullScreen) return inner;

  return (
    <div className="relative min-h-dvh h-dvh w-full overflow-hidden bg-[#0B141A] flex flex-col items-center justify-center px-6">
      {inner}
    </div>
  );
};
