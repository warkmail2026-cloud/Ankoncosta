/**
 * Centralized Animation System Switch - 120Hz High Refresh Rate Smooth Motion.
 *
 * All Motion transitions, CSS keyframes, page switches, tab animations,
 * and ambient visual effects are fully enabled for ultra-smooth 120Hz experience.
 */
export const ANIMATION_SYSTEM_CONTROL = {
  animationsEnabled: true,
  tabTransitionsEnabled: true,
  pageTransitionsEnabled: true,
  adminTransitionsEnabled: true,
  ambientEffectsEnabled: true,
  refreshRate120Hz: true,
} as const;

export function isAnimationsTemporarilyDisabled(): boolean {
  return !ANIMATION_SYSTEM_CONTROL.animationsEnabled;
}

export function applyInitialAnimationLockAttributes(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-cwf-anim-off', 'false');
  root.setAttribute('data-refresh-rate', '120hz');
  root.setAttribute('data-nx-motion', 'on');
  root.setAttribute('data-cwf-page-anim', 'smooth');
  root.setAttribute('data-cwf-slot-pagetransition', 'smooth');
}

applyInitialAnimationLockAttributes();
