import React from 'react';
import { AppNameAnimationStyle } from '../types';
import { useSeasonalAnimation } from './SeasonalAnimationSystem';

interface AnimatedAppNameProps {
  name: string;
  as?: 'h1' | 'h2' | 'h3' | 'span' | 'p';
  className?: string;
  styleOverride?: AppNameAnimationStyle;
  speedOverride?: number;
  directionOverride?: 'left' | 'right' | 'up' | 'down';
  disableGlobalAnim?: boolean;
}

export const AnimatedAppName: React.FC<AnimatedAppNameProps> = ({
  name,
  as = 'span',
  className = '',
  styleOverride,
  speedOverride,
  directionOverride,
  disableGlobalAnim = false,
}) => {
  const Tag = as;
  const { isWinterFreezeActive } = useSeasonalAnimation();
  const showFreeze = isWinterFreezeActive && !disableGlobalAnim;

  const resolvedStyle = styleOverride && styleOverride !== 'none' ? styleOverride : '';
  const overrideClasses = resolvedStyle
    ? `cwf-appname-anim-${resolvedStyle} cwf-appname-dir-${directionOverride || 'left'}`
    : !disableGlobalAnim && !styleOverride
      ? 'cwf-appname-global'
      : '';

  const inlineStyle = speedOverride
    ? ({ '--cwf-name-speed': String(speedOverride) } as React.CSSProperties)
    : undefined;

  return (
    <Tag
      style={inlineStyle}
      className={`cwf-appname-text ${overrideClasses} ${
        showFreeze ? 'cwf-appname-freeze' : ''
      } ${className}`.trim()}
    >
      {showFreeze ? (
        <>
          <span className="cwf-appname-freeze-ink">{name}</span>
          <style>{`
            @keyframes cwfAppNameFreezeShimmer {
              0% { background-position: 0% 50%; }
              50% { background-position: 100% 50%; }
              100% { background-position: 0% 50%; }
            }
            .cwf-appname-freeze-ink {
              display: inline-block;
              background-image: linear-gradient(
                110deg,
                #0284c7 0%,
                #38bdf8 26%,
                #bae6fd 48%,
                #0ea5e9 72%,
                #0369a1 100%
              );
              background-size: 220% 100%;
              -webkit-background-clip: text;
              background-clip: text;
              color: transparent;
              filter: drop-shadow(0 0 8px rgba(56, 189, 248, 0.35));
              animation: cwfAppNameFreezeShimmer 5.2s ease-in-out infinite;
            }
            .dark .cwf-appname-freeze-ink {
              background-image: linear-gradient(
                110deg,
                #e0f2fe 0%,
                #7dd3fc 26%,
                #ffffff 50%,
                #38bdf8 74%,
                #bae6fd 100%
              );
              filter: drop-shadow(0 0 9px rgba(125, 211, 252, 0.45));
            }
          `}</style>
        </>
      ) : (
        name
      )}
    </Tag>
  );
};
