import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  Reorder,
  motion,
  useMotionValue,
  useSpring,
} from 'motion/react';
import { ArrowDown, Check, GripVertical, Loader2 } from 'lucide-react';
import { useEffectiveMotionSystem } from './MotionContext';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

// =========================================================================
// 01 · SINK, THEN SPRING (Scale 95% · Springs Back ~300ms)
// =========================================================================
export interface SinkSpringButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  pressScale?: number;
  children: React.ReactNode;
}

export const SinkSpringButton: React.FC<SinkSpringButtonProps> = ({
  pressScale,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}) => {
  const { enabled, config, speed, intensity } = useEffectiveMotionSystem();
  const sinkCfg = config.principles.sinkSpring;
  const active = enabled && sinkCfg.enabled && !disabled;
  const baseScale = pressScale ?? sinkCfg.pressScale ?? 0.95;
  const targetScale = Math.max(0.88, Math.min(0.99, 1 - (1 - baseScale) * intensity));

  return (
    <motion.button
      type={type}
      disabled={disabled}
      data-nx-own-sink="true"
      whileTap={active ? { scale: targetScale } : undefined}
      whileHover={active ? { scale: 1.01 } : undefined}
      transition={{
        type: 'spring',
        stiffness: Math.round(520 * speed),
        damping: 26,
        mass: 0.75,
      }}
      className={className}
      {...(rest as Record<string, unknown>)}
    >
      {children}
    </motion.button>
  );
};

// =========================================================================
// 02 · RESIST THE PULL (Finger 100% -> List 35% · Spring Release)
// =========================================================================
export interface PullResistanceContainerProps {
  onRefresh?: () => Promise<void> | void;
  className?: string;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScroll?: React.UIEventHandler<HTMLDivElement>;
  disabled?: boolean;
  maxPullPx?: number;
  children: React.ReactNode;
}

export const PullResistanceContainer: React.FC<PullResistanceContainerProps> = ({
  onRefresh,
  className = 'flex-1 overflow-y-auto custom-scrollbar',
  scrollRef,
  onScroll,
  disabled = false,
  maxPullPx = 88,
  children,
}) => {
  const { enabled, config, speed, intensity } = useEffectiveMotionSystem();
  const pullCfg = config.principles.pullResistance;
  const internalRef = useRef<HTMLDivElement | null>(null);
  const activeRef = scrollRef || internalRef;

  const [pullOffset, setPullOffset] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'pulling' | 'ready' | 'refreshing' | 'done'>('idle');
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const offsetRef = useRef(0);
  const refreshingRef = useRef(false);

  const ratio =
    enabled && pullCfg.enabled
      ? Math.max(0.18, Math.min(0.55, (pullCfg.ratio ?? 0.35) * Math.min(1.25, intensity)))
      : 0;
  const TRIGGER_PX = 44;

  const mvY = useMotionValue(0);
  const springY = useSpring(mvY, {
    stiffness: Math.round(360 * speed),
    damping: 30,
    mass: 0.8,
  });

  useEffect(() => {
    mvY.set(pullOffset);
  }, [pullOffset, mvY]);

  const handleTouchStart: React.TouchEventHandler<HTMLDivElement> = (e) => {
    if (disabled || refreshingRef.current) return;
    const el = activeRef.current;
    if (!el || el.scrollTop > 1 || e.touches.length !== 1) return;
    startRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchMove: React.TouchEventHandler<HTMLDivElement> = (e) => {
    if (!startRef.current || disabled || refreshingRef.current) return;
    const el = activeRef.current;
    if (!el || el.scrollTop > 1) {
      startRef.current = null;
      if (offsetRef.current !== 0) {
        offsetRef.current = 0;
        setPullOffset(0);
        setPhase('idle');
      }
      return;
    }

    const dx = e.touches[0].clientX - startRef.current.x;
    const dy = e.touches[0].clientY - startRef.current.y;

    if (dy <= 0 || Math.abs(dx) > Math.abs(dy) * 1.15) {
      if (dy < -4 || Math.abs(dx) > 12) startRef.current = null;
      if (offsetRef.current !== 0) {
        offsetRef.current = 0;
        setPullOffset(0);
        setPhase('idle');
      }
      return;
    }

    if (dy < 8) return;
    if (!onRefresh && ratio <= 0) return;

    const effectiveRatio = ratio > 0 ? ratio : 0.35;
    // Principle 02: Finger 100% -> List 35% + diminishing logarithmic resistance near cap
    const linear = (dy - 8) * effectiveRatio;
    const damped = Math.min(maxPullPx, Math.round(linear / (1 + linear / (maxPullPx * 1.9))));
    offsetRef.current = damped;
    setPullOffset(damped);
    if (onRefresh) {
      setPhase(damped >= TRIGGER_PX ? 'ready' : 'pulling');
    }
  };

  const finishTouch = async () => {
    const start = startRef.current;
    startRef.current = null;
    if (!start || disabled || refreshingRef.current) return;

    if (onRefresh && offsetRef.current >= TRIGGER_PX) {
      refreshingRef.current = true;
      setPhase('refreshing');
      offsetRef.current = 42;
      setPullOffset(42);
      try {
        await Promise.resolve(onRefresh());
      } finally {
        setPhase('done');
        window.setTimeout(() => {
          refreshingRef.current = false;
          offsetRef.current = 0;
          setPullOffset(0);
          setPhase('idle');
        }, 480);
      }
    } else {
      offsetRef.current = 0;
      setPullOffset(0);
      setPhase('idle');
    }
  };

  return (
    <div
      ref={activeRef}
      onScroll={onScroll}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void finishTouch()}
      onTouchCancel={() => void finishTouch()}
      className={`relative touch-pan-x pan-y ${className}`}
    >
      {onRefresh && (phase !== 'idle' || pullOffset > 0) && (
        <div
          aria-live="polite"
          style={{
            transform: `translate3d(-50%, ${Math.max(6, pullOffset - 22)}px, 0)`,
            opacity: Math.min(1, Math.max(0.3, pullOffset / 34)),
          }}
          className="nx-ptr-pill pointer-events-none sticky left-1/2 top-2 z-30 -mb-9 w-fit mx-auto px-3 py-1.5 rounded-full flex items-center gap-2 text-[11px] font-semibold text-[#E9EDEF]"
        >
          {phase === 'refreshing' ? (
            <>
              <Loader2 className="w-3.5 h-3.5 text-[#38BDF8] animate-spin" />
              <span>Refreshing...</span>
            </>
          ) : phase === 'done' ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#25D366]" />
              <span className="text-[#25D366]">Up to date</span>
            </>
          ) : (
            <>
              <ArrowDown
                className={`w-3.5 h-3.5 text-[#25D366] transition-transform duration-150 ${
                  phase === 'ready' ? 'rotate-180' : ''
                }`}
              />
              <span>{phase === 'ready' ? 'Release to refresh' : 'Pull to refresh'}</span>
            </>
          )}
        </div>
      )}
      <motion.div
        style={{ y: enabled && pullCfg.enabled ? springY : 0 }}
        className="w-full"
      >
        {children}
      </motion.div>
    </div>
  );
};

// =========================================================================
// 03 · ROLL, DON'T JUMP (Digits Roll · 100ms Apart · 600ms)
// =========================================================================
export interface RollingNumberProps {
  value: number;
  className?: string;
  prefix?: string;
  suffix?: string;
  format?: (val: number) => string;
}

const DIGIT_STACK = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

const RollingDigitColumn: React.FC<{
  digit: number;
  delaySec: number;
  durationSec: number;
}> = ({ digit, delaySec, durationSec }) => {
  return (
    <span
      className="relative inline-block h-[1.15em] overflow-hidden align-top leading-[1.15em]"
      style={{ width: '0.62em' }}
      aria-hidden="true"
    >
      <motion.span
        className="flex flex-col items-center will-change-transform"
        initial={false}
        animate={{ y: `-${digit * 10}%` }}
        transition={{
          duration: durationSec,
          delay: delaySec,
          ease: EASE_OUT_EXPO,
        }}
      >
        {DIGIT_STACK.map((d) => (
          <span key={d} className="block h-[1.15em] leading-[1.15em]">
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
};

export const RollingNumber: React.FC<RollingNumberProps> = ({
  value,
  className = '',
  prefix = '',
  suffix = '',
  format,
}) => {
  const { enabled, config, speed } = useEffectiveMotionSystem();
  const rollCfg = config.principles.rollingDigits;
  const active = enabled && rollCfg.enabled;

  const safeNum = Number.isFinite(value) ? value : 0;
  const formatted = useMemo(() => {
    if (format) return format(safeNum);
    return String(Math.round(safeNum));
  }, [safeNum, format]);

  if (!active) {
    return (
      <span className={`tabular-nums inline-flex items-baseline ${className}`}>
        {prefix}
        {formatted}
        {suffix}
      </span>
    );
  }

  const chars = formatted.split('');
  const durationSec = Math.max(0.18, (rollCfg.durationMs ?? 600) / 1000 / speed);
  const staggerSec = Math.max(0.02, (rollCfg.staggerMs ?? 100) / 1000 / speed);
  let digitOrder = 0;

  return (
    <span
      aria-label={`${prefix}${formatted}${suffix}`}
      className={`tabular-nums inline-flex items-baseline ${className}`}
    >
      {prefix && <span>{prefix}</span>}
      {chars.map((ch, idx) => {
        if (ch >= '0' && ch <= '9') {
          const delaySec = digitOrder * staggerSec;
          digitOrder += 1;
          return (
            <RollingDigitColumn
              key={`pos-${chars.length - idx}`}
              digit={Number(ch)}
              delaySec={delaySec}
              durationSec={durationSec}
            />
          );
        }
        return (
          <span key={`sep-${idx}-${ch}`} aria-hidden="true">
            {ch}
          </span>
        );
      })}
      {suffix && <span>{suffix}</span>}
    </span>
  );
};

// =========================================================================
// 04 · LIFT, THEN MAKE ROOM (Lift 105% · Others Slide 200ms)
// =========================================================================
export interface LiftReorderListProps<T> {
  items: T[];
  onReorder: (nextItems: T[]) => void;
  keyExtractor: (item: T) => string;
  renderItem: (item: T, index: number, helpers: { dragEnabled: boolean }) => React.ReactNode;
  className?: string;
}

export function LiftReorderList<T>({
  items,
  onReorder,
  keyExtractor,
  renderItem,
  className = 'space-y-1.5',
}: LiftReorderListProps<T>) {
  const { enabled, config, speed, intensity } = useEffectiveMotionSystem();
  const liftCfg = config.principles.liftReorder;
  const active = enabled && liftCfg.enabled;

  const baseLift = liftCfg.liftScale ?? 1.05;
  const liftScale = Math.max(1.01, Math.min(1.1, 1 + (baseLift - 1) * intensity));
  const slideSec = Math.max(0.1, (liftCfg.slideMs ?? 200) / 1000 / speed);

  if (!active) {
    return (
      <div className={className}>
        {items.map((item, idx) => (
          <div key={keyExtractor(item)}>{renderItem(item, idx, { dragEnabled: false })}</div>
        ))}
      </div>
    );
  }

  return (
    <Reorder.Group
      axis="y"
      values={items}
      onReorder={onReorder}
      className={className}
    >
      {items.map((item, idx) => (
        <Reorder.Item
          key={keyExtractor(item)}
          value={item}
          whileDrag={{
            scale: liftScale,
            zIndex: 40,
            boxShadow: '0 14px 32px rgba(0, 0, 0, 0.42)',
          }}
          layout
          transition={{
            layout: { duration: slideSec, ease: EASE_OUT_EXPO },
            scale: { duration: 0.16, ease: EASE_OUT_EXPO },
          }}
          className="relative"
        >
          {renderItem(item, idx, { dragEnabled: true })}
        </Reorder.Item>
      ))}
    </Reorder.Group>
  );
}

export const LiftDragHandle: React.FC<{ label?: string; className?: string }> = ({
  label = 'Drag to reorder',
  className = '',
}) => (
  <span
    aria-label={label}
    title={label}
    className={`inline-flex items-center justify-center p-1 text-slate-400 dark:text-[#8696A0] cursor-grab active:cursor-grabbing ${className}`}
  >
    <GripVertical className="w-4 h-4" />
  </span>
);

// =========================================================================
// 05 · FAST, THEN SLOW (Ease-Out · 350ms · cubic-bezier(0.16, 1, 0.3, 1))
// =========================================================================
export interface EaseOutSurfaceProps {
  children: React.ReactNode;
  className?: string;
  direction?: 'up' | 'left' | 'none';
  distancePx?: number;
  motionKey?: string | number;
}

export const EaseOutSurface: React.FC<EaseOutSurfaceProps> = ({
  children,
  className = '',
  direction = 'up',
  distancePx = 10,
  motionKey,
}) => {
  const { enabled, config, speed, intensity } = useEffectiveMotionSystem();
  const easeCfg = config.principles.easeOutNav;
  const active = enabled && easeCfg.enabled;
  const durSec = Math.max(0.14, (easeCfg.durationMs ?? 350) / 1000 / speed);
  const dist = Math.round(distancePx * Math.min(1.4, intensity));

  if (!active) {
    return <div className={className}>{children}</div>;
  }

  const initial =
    direction === 'up'
      ? { opacity: 0, y: dist }
      : direction === 'left'
        ? { opacity: 0, x: dist }
        : { opacity: 0 };

  return (
    <motion.div
      key={motionKey}
      initial={initial}
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={{ duration: durSec, ease: EASE_OUT_EXPO }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export interface EaseOutPresenceProps {
  open: boolean;
  children: React.ReactNode;
  className?: string;
  variant?: 'sheet' | 'modal' | 'dropdown';
}

export const EaseOutPresence: React.FC<EaseOutPresenceProps> = ({
  open,
  children,
  className = '',
  variant = 'modal',
}) => {
  const { enabled, config, speed } = useEffectiveMotionSystem();
  const easeCfg = config.principles.easeOutNav;
  const active = enabled && easeCfg.enabled;
  const durSec = active ? Math.max(0.14, (easeCfg.durationMs ?? 350) / 1000 / speed) : 0.01;

  const initial =
    !active
      ? false
      : variant === 'sheet'
        ? { opacity: 0, y: 28 }
        : variant === 'dropdown'
          ? { opacity: 0, scale: 0.96, y: -6 }
          : { opacity: 0, scale: 0.96, y: 12 };

  const exit = !active
    ? undefined
    : variant === 'sheet'
      ? { opacity: 0, y: 24 }
      : variant === 'dropdown'
        ? { opacity: 0, scale: 0.96, y: -4 }
        : { opacity: 0, scale: 0.97, y: 10 };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={initial}
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          exit={exit}
          transition={{ duration: durSec, ease: EASE_OUT_EXPO }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

// =========================================================================
// 06 · DRAW THE WIN (Circle, then tick · 470ms · Verified Success Only)
// =========================================================================
export interface DrawWinCheckmarkProps {
  visible?: boolean;
  size?: number;
  color?: string;
  label?: string;
  playKey?: string | number;
  className?: string;
}

export const DrawWinCheckmark: React.FC<DrawWinCheckmarkProps> = ({
  visible = true,
  size = 44,
  color = '#25D366',
  label,
  playKey = 1,
  className = '',
}) => {
  const { enabled, config, speed } = useEffectiveMotionSystem();
  const winCfg = config.principles.drawWinSuccess;
  const active = enabled && winCfg.enabled;
  const totalSec = Math.max(0.2, (winCfg.durationMs ?? 470) / 1000 / speed);

  if (!visible) return null;

  return (
    <div
      className={`inline-flex items-center gap-2 ${className}`}
      role={label ? 'status' : undefined}
      aria-label={label}
    >
      <svg
        key={playKey}
        width={size}
        height={size}
        viewBox="0 0 40 40"
        className="shrink-0 overflow-visible"
      >
        <motion.circle
          cx="20"
          cy="20"
          r="16.5"
          fill="none"
          stroke={color}
          strokeWidth="2.8"
          strokeLinecap="round"
          initial={{ pathLength: active ? 0 : 1, opacity: active ? 0.5 : 1 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: active ? totalSec * 0.57 : 0.01, ease: EASE_OUT_EXPO }}
        />
        <motion.path
          d="M12.5 20.5 L17.6 25.4 L27.6 14.8"
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: active ? 0 : 1, opacity: active ? 0 : 1 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{
            delay: active ? totalSec * 0.42 : 0,
            duration: active ? totalSec * 0.48 : 0.01,
            ease: EASE_OUT_EXPO,
          }}
        />
      </svg>
      {label && <span className="text-xs font-semibold text-[#E9EDEF]">{label}</span>}
    </div>
  );
};
