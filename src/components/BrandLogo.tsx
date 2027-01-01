import React, { useEffect, useState } from 'react';
import { LogoAnimationStyle } from '../types';
import { useSeasonalAnimation } from './SeasonalAnimationSystem';

interface BrandLogoProps {
  size?: number;
  className?: string;
  src?: string;
  alt?: string;
  animationStyle?: LogoAnimationStyle;
  speed?: number;
  sizeScale?: number;
  disableGlobalAnim?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  className = '',
  src,
  alt = 'NEXUS CHAT PRO',
  animationStyle,
  speed,
  sizeScale,
  disableGlobalAnim = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const { isWinterFreezeActive } = useSeasonalAnimation();
  const showFreeze = isWinterFreezeActive && !disableGlobalAnim;

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const localAnimClass =
    animationStyle && animationStyle !== 'none'
      ? `cwf-logo-anim-${animationStyle}`
      : disableGlobalAnim
        ? ''
        : 'cwf-brand-logo-global';

  const scaledSize = sizeScale ? Math.round(size * sizeScale) : size;
  const wrapStyle = speed
    ? ({ '--cwf-local-logo-speed': String(speed) } as React.CSSProperties)
    : undefined;

  const trimmedSrc = (src || '').trim();
  const resolvedSrc =
    trimmedSrc && trimmedSrc !== '/cwf-logo.svg' && !imgFailed
      ? trimmedSrc
      : '/pwa-192x192.png';

  return (
    <span
      className={`cwf-brand-logo-wrap relative inline-flex items-center justify-center shrink-0 ${localAnimClass} ${
        showFreeze
          ? 'cwf-logo-freeze rounded-xl ring-1 ring-sky-300/75 dark:ring-sky-200/70 shadow-[0_0_16px_rgba(56,189,248,0.48)]'
          : ''
      } ${className}`}
      style={{
        ...wrapStyle,
        width: scaledSize,
        height: scaledSize,
        minWidth: scaledSize,
        minHeight: scaledSize,
      }}
    >
      <img
        src={resolvedSrc}
        alt={alt}
        width={scaledSize}
        height={scaledSize}
        decoding="async"
        onError={() => {
          if (resolvedSrc !== '/pwa-192x192.png') {
            setImgFailed(true);
          }
        }}
        className={`block shrink-0 max-w-none rounded-xl object-contain opacity-100 ${
          showFreeze ? 'brightness-[1.04] contrast-[1.03]' : ''
        }`}
        style={{
          width: scaledSize,
          height: scaledSize,
          minWidth: scaledSize,
          minHeight: scaledSize,
        }}
      />
      {showFreeze && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-xl overflow-hidden"
          >
            <span className="cwf-logo-ice-glint absolute -inset-y-1 -left-2/3 w-2/3 bg-gradient-to-r from-transparent via-sky-100/50 to-transparent skew-x-[-20deg]" />
            <span className="absolute inset-0 rounded-xl bg-gradient-to-tr from-sky-400/15 via-transparent to-cyan-200/20" />
          </span>
          {scaledSize >= 20 && (
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              className="cwf-logo-crystal-twinkle pointer-events-none absolute -top-1 -right-1 w-2.5 h-2.5 text-sky-200 drop-shadow-[0_0_4px_rgba(56,189,248,0.9)]"
            >
              <path
                d="M8 1V15M2 4.5L14 11.5M14 4.5L2 11.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          )}
          <style>{`
            @keyframes cwfLogoIceGlint {
              0% { transform: translate3d(-40%, 0, 0); opacity: 0; }
              25% { opacity: 0.75; }
              60% { transform: translate3d(250%, 0, 0); opacity: 0.55; }
              100% { transform: translate3d(250%, 0, 0); opacity: 0; }
            }
            @keyframes cwfLogoCrystalTwinkle {
              0%, 100% { opacity: 0.55; transform: scale(0.85) rotate(0deg); }
              50% { opacity: 1; transform: scale(1.12) rotate(18deg); }
            }
            .cwf-logo-ice-glint {
              animation: cwfLogoIceGlint 5.6s ease-in-out infinite;
              will-change: transform, opacity;
            }
            .cwf-logo-crystal-twinkle {
              animation: cwfLogoCrystalTwinkle 3.8s ease-in-out infinite;
              will-change: transform, opacity;
            }
          `}</style>
        </>
      )}
    </span>
  );
};
