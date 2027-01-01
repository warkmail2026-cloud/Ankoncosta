import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  useState,
} from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AppAnimationConfig,
  DEFAULT_APP_ANIMATION_CONFIG,
  DEFAULT_MOTION_SYSTEM_CONFIG,
  MotionSystemConfig,
} from '../types';
import { normalizeMotionSystemConfig } from '../services/brandingAnimationService';
import {
  ANIMATION_SYSTEM_CONTROL,
  applyInitialAnimationLockAttributes,
} from '../config/animationControl';

export interface MotionRuntimeSnapshot {
  appEnabled: boolean;
  osReducedMotion: boolean;
  effectiveEnabled: boolean;
  motionSystem: MotionSystemConfig;
}

const DEFAULT_SNAPSHOT: MotionRuntimeSnapshot = {
  appEnabled: ANIMATION_SYSTEM_CONTROL.animationsEnabled,
  osReducedMotion: false,
  effectiveEnabled: ANIMATION_SYSTEM_CONTROL.animationsEnabled,
  motionSystem: DEFAULT_MOTION_SYSTEM_CONFIG,
};

let currentSnapshot: MotionRuntimeSnapshot = DEFAULT_SNAPSHOT;
applyInitialAnimationLockAttributes();
const listeners = new Set<() => void>();

function getOsReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function applyRootMotionAttributes(snap: MotionRuntimeSnapshot): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const m = snap.motionSystem;
  const on = snap.effectiveEnabled;
  const speed = Math.max(0.5, Math.min(2.0, m.speedMultiplier || 1));
  const intensity = Math.max(0.25, Math.min(1.5, m.intensity || 1));

  root.setAttribute('data-nx-motion', on ? 'on' : 'off');
  root.setAttribute('data-cwf-anim-off', on ? 'false' : 'true');

  root.setAttribute('data-nx-p-sink', on && m.principles.sinkSpring.enabled ? 'on' : 'off');
  root.setAttribute('data-nx-p-pull', on && m.principles.pullResistance.enabled ? 'on' : 'off');
  root.setAttribute('data-nx-p-roll', on && m.principles.rollingDigits.enabled ? 'on' : 'off');
  root.setAttribute('data-nx-p-lift', on && m.principles.liftReorder.enabled ? 'on' : 'off');
  root.setAttribute('data-nx-p-ease', on && m.principles.easeOutNav.enabled ? 'on' : 'off');
  root.setAttribute('data-nx-p-win', on && m.principles.drawWinSuccess.enabled ? 'on' : 'off');

  const baseSink = m.principles.sinkSpring.pressScale ?? 0.95;
  const scaledSink = Math.max(0.88, Math.min(0.99, 1 - (1 - baseSink) * intensity));
  root.style.setProperty('--nx-sink-scale', String(scaledSink));
  root.style.setProperty('--nx-sink-dur', `${Math.round(300 / speed)}ms`);

  root.style.setProperty(
    '--nx-pull-ratio',
    String(Math.max(0.2, Math.min(0.55, m.principles.pullResistance.ratio ?? 0.35)))
  );

  root.style.setProperty(
    '--nx-roll-stagger',
    `${Math.round((m.principles.rollingDigits.staggerMs ?? 100) / speed)}ms`
  );
  root.style.setProperty(
    '--nx-roll-dur',
    `${Math.round((m.principles.rollingDigits.durationMs ?? 600) / speed)}ms`
  );

  const baseLift = m.principles.liftReorder.liftScale ?? 1.05;
  root.style.setProperty(
    '--nx-lift-scale',
    String(Math.max(1.01, Math.min(1.1, 1 + (baseLift - 1) * intensity)))
  );
  root.style.setProperty(
    '--nx-lift-slide-ms',
    `${Math.round((m.principles.liftReorder.slideMs ?? 200) / speed)}ms`
  );

  root.style.setProperty(
    '--nx-ease-dur',
    `${Math.round((m.principles.easeOutNav.durationMs ?? 350) / speed)}ms`
  );
  root.style.setProperty(
    '--nx-win-dur',
    `${Math.round((m.principles.drawWinSuccess.durationMs ?? 470) / speed)}ms`
  );
  root.style.setProperty('--nx-speed-mult', String(speed));
  root.style.setProperty('--nx-intensity', String(intensity));
}

export function publishMotionRuntime(config: AppAnimationConfig): void {
  const motionSystem = normalizeMotionSystemConfig(config.motionSystem);
  const osReduced = Boolean(
    (config.respectReducedMotion || motionSystem.respectReducedMotion) && getOsReducedMotion()
  );
  const appEnabled = Boolean(
    ANIMATION_SYSTEM_CONTROL.animationsEnabled && config.enabled && motionSystem.masterEnabled
  );
  const effectiveEnabled = appEnabled && !osReduced;

  currentSnapshot = {
    appEnabled,
    osReducedMotion: osReduced,
    effectiveEnabled,
    motionSystem,
  };
  applyRootMotionAttributes(currentSnapshot);
  listeners.forEach((cb) => cb());
}

export function publishMotionSystemDraft(motionSystem: MotionSystemConfig): void {
  const normalized = normalizeMotionSystemConfig(motionSystem);
  const osReduced = Boolean(normalized.respectReducedMotion && getOsReducedMotion());
  const appEnabled = Boolean(
    ANIMATION_SYSTEM_CONTROL.animationsEnabled && normalized.masterEnabled
  );
  const effectiveEnabled = appEnabled && !osReduced;
  currentSnapshot = {
    appEnabled,
    osReducedMotion: osReduced,
    effectiveEnabled,
    motionSystem: normalized,
  };
  applyRootMotionAttributes(currentSnapshot);
  listeners.forEach((cb) => cb());
}

function subscribeSnapshot(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot(): MotionRuntimeSnapshot {
  return currentSnapshot;
}

export function useMotionRuntime(): MotionRuntimeSnapshot {
  return useSyncExternalStore(subscribeSnapshot, getSnapshot, getSnapshot);
}

const MotionOverrideContext = createContext<MotionSystemConfig | null>(null);

export function useEffectiveMotionSystem(): {
  enabled: boolean;
  reduced: boolean;
  config: MotionSystemConfig;
  speed: number;
  intensity: number;
} {
  const snap = useMotionRuntime();
  const override = useContext(MotionOverrideContext);
  return useMemo(() => {
    const cfg = override || snap.motionSystem;
    const osReduced = Boolean(cfg.respectReducedMotion && snap.osReducedMotion);
    const enabled = Boolean(
      ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
        snap.appEnabled &&
        cfg.masterEnabled &&
        !osReduced
    );
    return {
      enabled,
      reduced: !enabled || osReduced,
      config: cfg,
      speed: Math.max(0.5, Math.min(2.0, cfg.speedMultiplier || 1)),
      intensity: Math.max(0.25, Math.min(1.5, cfg.intensity || 1)),
    };
  }, [snap, override]);
}

export const MotionOverrideProvider: React.FC<{
  motionSystem: MotionSystemConfig;
  children: React.ReactNode;
}> = ({ motionSystem, children }) => (
  <MotionOverrideContext.Provider value={motionSystem}>{children}</MotionOverrideContext.Provider>
);

// === Principle 06 Global Verified Success Host ===
interface WinToastPayload {
  id: number;
  message: string;
}

const winToastListeners = new Set<(payload: WinToastPayload) => void>();

/**
 * Triggers the Principle 06 circular outline + checkmark draw notification.
 * ONLY call after an actual verified success (confirmed message, save, payment, or win).
 */
export function triggerDrawWinToast(message: string): void {
  if (!message || !message.trim()) return;
  const payload: WinToastPayload = { id: Date.now() + Math.random(), message: message.trim() };
  winToastListeners.forEach((fn) => fn(payload));
}

export const DrawWinSuccessHost: React.FC = () => {
  const [active, setActive] = useState<WinToastPayload | null>(null);
  const { enabled, config, speed } = useEffectiveMotionSystem();

  useEffect(() => {
    let hideTimer: number | null = null;
    const onToast = (payload: WinToastPayload) => {
      setActive(payload);
      if (hideTimer) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        setActive((prev) => (prev?.id === payload.id ? null : prev));
      }, 2400);
    };
    winToastListeners.add(onToast);
    return () => {
      winToastListeners.delete(onToast);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, []);

  const drawEnabled = enabled && config.principles.drawWinSuccess.enabled;
  const drawSec = Math.max(0.2, (config.principles.drawWinSuccess.durationMs || 470) / 1000 / speed);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed top-4 left-1/2 -translate-x-1/2 z-[12000] px-3 max-w-sm w-full flex justify-center"
    >
      <AnimatePresence mode="wait">
        {active && (
          <motion.div
            key={active.id}
            initial={enabled ? { opacity: 0, y: -12, scale: 0.96 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={enabled ? { opacity: 0, y: -10, scale: 0.96 } : undefined}
            transition={{ duration: enabled ? 0.28 / speed : 0.01, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[#111B21]/95 border border-[#25D366]/55 text-[#E9EDEF] shadow-2xl backdrop-blur-md"
          >
            <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" aria-hidden="true">
              <motion.circle
                cx="16"
                cy="16"
                r="13"
                fill="none"
                stroke="#25D366"
                strokeWidth="2.4"
                strokeLinecap="round"
                initial={{ pathLength: drawEnabled ? 0 : 1, opacity: drawEnabled ? 0.5 : 1 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: drawEnabled ? drawSec * 0.58 : 0.01, ease: [0.16, 1, 0.3, 1] }}
              />
              <motion.path
                d="M10.2 16.4 L14.2 20.4 L22 12.2"
                fill="none"
                stroke="#25D366"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: drawEnabled ? 0 : 1, opacity: drawEnabled ? 0 : 1 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{
                  delay: drawEnabled ? drawSec * 0.42 : 0,
                  duration: drawEnabled ? drawSec * 0.48 : 0.01,
                  ease: [0.16, 1, 0.3, 1],
                }}
              />
            </svg>
            <span className="text-xs font-semibold text-[#E9EDEF] leading-snug">
              {active.message}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

/**
 * Principle 01 · Sink, then spring (Global Tap Physics)
 * Attaches once at the root and delivers GPU-composited tactile sink (`scale 0.95` -> spring back)
 * across interactive buttons cleanly without mutating React trees or colliding with CSS transitions.
 */
export const GlobalSinkController: React.FC = () => {
  const { enabled, config, speed, intensity } = useEffectiveMotionSystem();

  useEffect(() => {
    if (!enabled || !config.principles.sinkSpring.enabled) return;

    const baseScale = config.principles.sinkSpring.pressScale ?? 0.95;
    const targetScale = Math.max(0.88, Math.min(0.99, 1 - (1 - baseScale) * intensity));
    const releaseMs = Math.round(300 / speed);

    let activeEl: HTMLElement | null = null;
    let activeAnim: Animation | null = null;

    const releaseActive = () => {
      if (!activeEl) return;
      const el = activeEl;
      activeEl = null;
      if (activeAnim) {
        try {
          activeAnim.cancel();
        } catch {
          // ignore
        }
        activeAnim = null;
      }
      if (!el.isConnected || typeof el.animate !== 'function') return;
      try {
        el.animate(
          [
            { transform: `scale(${targetScale})` },
            { transform: 'scale(1.015)', offset: 0.58 },
            { transform: 'scale(1)' },
          ],
          {
            duration: releaseMs,
            easing: 'cubic-bezier(0.22, 1.35, 0.36, 1)',
          }
        );
      } catch {
        // fallback cleanly
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const raw = e.target as HTMLElement | null;
      if (!raw) return;
      const el = raw.closest<HTMLElement>(
        'button, [role="button"], [role="tab"], [role="switch"]'
      );
      if (!el) return;
      if (
        el.hasAttribute('disabled') ||
        el.getAttribute('aria-disabled') === 'true' ||
        el.getAttribute('aria-haspopup') === 'menu' ||
        el.getAttribute('role') === 'menuitem' ||
        el.hasAttribute('data-no-sink') ||
        el.hasAttribute('data-no-ripple') ||
        el.classList.contains('nx-no-press') ||
        el.hasAttribute('data-nx-own-sink') ||
        el.closest('[data-nx-own-sink]') ||
        el.closest('[data-portal-dropdown="true"]') ||
        el.closest('[role="menu"]') ||
        el.closest('.chat-message-bubble')
      ) {
        return;
      }

      const rect = el.getBoundingClientRect();
      if (rect.width < 18 || rect.height < 18) return;
      if (rect.width > window.innerWidth * 0.9 && rect.height > window.innerHeight * 0.7) {
        return;
      }

      if (activeEl && activeEl !== el) {
        releaseActive();
      }
      activeEl = el;
      if (typeof el.animate === 'function') {
        try {
          activeAnim = el.animate(
            [{ transform: 'scale(1)' }, { transform: `scale(${targetScale})` }],
            {
              duration: Math.max(55, Math.round(90 / speed)),
              fill: 'forwards',
              easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            }
          );
        } catch {
          activeAnim = null;
        }
      }
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', releaseActive, { passive: true });
    window.addEventListener('pointercancel', releaseActive, { passive: true });
    return () => {
      releaseActive();
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', releaseActive);
      window.removeEventListener('pointercancel', releaseActive);
    };
  }, [enabled, config.principles.sinkSpring.enabled, config.principles.sinkSpring.pressScale, speed, intensity]);

  return null;
};

export const MotionSystemProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const snap = useMotionRuntime();

  useEffect(() => {
    applyRootMotionAttributes(snap);
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      publishMotionRuntime({
        ...DEFAULT_APP_ANIMATION_CONFIG,
        enabled: currentSnapshot.appEnabled,
        respectReducedMotion: currentSnapshot.motionSystem.respectReducedMotion,
        motionSystem: currentSnapshot.motionSystem,
      });
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return (
    <MotionConfig reducedMotion={snap.effectiveEnabled ? 'never' : 'always'}>
      <GlobalSinkController />
      {children}
      <DrawWinSuccessHost />
    </MotionConfig>
  );
};
