import React, { useEffect, useState } from 'react';
import { PullResistanceContainer } from '../motion/motionPrimitives';

function isAnimationsGloballyDisabled(): boolean {
  if (typeof window === 'undefined') return false;
  const root = document.documentElement;
  if (
    root.getAttribute('data-cwf-anim-off') === 'true' ||
    root.getAttribute('data-nx-motion') === 'off' ||
    root.getAttribute('data-nx-p-ease') === 'off'
  ) {
    return true;
  }
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * GlobalAnimationController
 * Retained as a lightweight backwards-compatible export; tactile button press physics
 * are driven by GlobalSinkController inside MotionSystemProvider.
 */
export const GlobalAnimationController: React.FC = () => null;

/**
 * useAnimatedPresence
 * Provides smooth enter/exit transitions for conditionally rendered modals & sheets
 * honoring the unified Ease-Out motion toggle and OS reduced-motion preference.
 */
export function useAnimatedPresence(open: boolean, durationMs = 220): {
  shouldRender: boolean;
  isClosing: boolean;
} {
  const [shouldRender, setShouldRender] = useState(open);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setShouldRender(true);
      setIsClosing(false);
      return;
    }
    if (!shouldRender) return;
    if (isAnimationsGloballyDisabled()) {
      setIsClosing(false);
      setShouldRender(false);
      return;
    }
    setIsClosing(true);
    const timer = window.setTimeout(() => {
      setIsClosing(false);
      setShouldRender(false);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [open, shouldRender, durationMs]);

  return { shouldRender, isClosing };
}

interface PullToRefreshContainerProps {
  onRefresh?: () => Promise<void> | void;
  className?: string;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScroll?: React.UIEventHandler<HTMLDivElement>;
  disabled?: boolean;
  children: React.ReactNode;
}

/**
 * PullToRefreshContainer
 * Delegates to Principle 02 PullResistanceContainer (Finger 100% -> List 35% with spring return).
 */
export const PullToRefreshContainer: React.FC<PullToRefreshContainerProps> = (props) => (
  <PullResistanceContainer {...props} />
);
