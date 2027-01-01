import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Calendar,
  Sliders,
  Power,
  RefreshCw,
  Sun,
  Snowflake,
  CloudRain,
  Flower2,
  Check,
  BellRing,
  ShieldAlert,
  X,
} from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

export const SEASONAL_CONFIG_STORAGE_KEY = 'cwf_seasonal_config';
export const SEASONAL_CONFIG_EVENT = 'cwf:seasonal-config-updated';
export const SUMMER_NOTICE_ACK_STORAGE_KEY = 'cwf_summer_season_notice_ack_year';

export type SeasonMode = 'auto' | 'winter' | 'summer' | 'monsoon' | 'spring';

export interface SeasonalAnimationConfig {
  enabled: boolean;
  mode: SeasonMode;
  intensity: number; // 1 to 5
  speed: number; // 1 to 3
  profileAnimationsEnabled: boolean;
  typingBoxAnimationsEnabled: boolean;
  summerNoticeAckYear?: number;
  customDates: {
    winter: { startMonth: number; startDay: number; endMonth: number; endDay: number };
    summer: { startMonth: number; startDay: number; endMonth: number; endDay: number };
    monsoon: { startMonth: number; startDay: number; endMonth: number; endDay: number };
    spring: { startMonth: number; startDay: number; endMonth: number; endDay: number };
  };
}

export const DEFAULT_SEASONAL_CONFIG: SeasonalAnimationConfig = {
  enabled: true,
  mode: 'auto',
  intensity: 3,
  speed: 2,
  profileAnimationsEnabled: true,
  typingBoxAnimationsEnabled: true,
  customDates: {
    winter: { startMonth: 12, startDay: 1, endMonth: 2, endDay: 28 },
    summer: { startMonth: 3, startDay: 1, endMonth: 6, endDay: 30 },
    monsoon: { startMonth: 7, startDay: 1, endMonth: 8, endDay: 31 },
    spring: { startMonth: 9, startDay: 1, endMonth: 11, endDay: 30 },
  },
};

export function loadSeasonalConfigLocal(): SeasonalAnimationConfig {
  if (typeof window === 'undefined') return DEFAULT_SEASONAL_CONFIG;
  try {
    const raw = window.localStorage.getItem(SEASONAL_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SeasonalAnimationConfig>;
      return {
        ...DEFAULT_SEASONAL_CONFIG,
        ...parsed,
        customDates: {
          ...DEFAULT_SEASONAL_CONFIG.customDates,
          ...(parsed.customDates || {}),
        },
      };
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_SEASONAL_CONFIG;
}

export function saveSeasonalConfigLocal(config: SeasonalAnimationConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEASONAL_CONFIG_STORAGE_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent(SEASONAL_CONFIG_EVENT, { detail: config }));
  } catch {
    // Ignore storage quota errors
  }
}

export async function saveSeasonalConfigToFirestore(
  config: SeasonalAnimationConfig
): Promise<void> {
  saveSeasonalConfigLocal(config);
  try {
    await setDoc(
      doc(db, 'app_config', 'seasonal_animation'),
      {
        ...config,
        updatedAtMs: Date.now(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Seasonal animation Firestore sync warning:', err);
  }
}

export function subscribeSeasonalConfig(
  onUpdate: (config: SeasonalAnimationConfig) => void,
  listenRemote = true
): () => void {
  const handleCustom = (ev: Event) => {
    const detail = (ev as CustomEvent<SeasonalAnimationConfig>).detail;
    if (detail) {
      onUpdate({ ...DEFAULT_SEASONAL_CONFIG, ...detail });
    } else {
      onUpdate(loadSeasonalConfigLocal());
    }
  };
  const handleStorage = (ev: StorageEvent) => {
    if (ev.key === SEASONAL_CONFIG_STORAGE_KEY) {
      onUpdate(loadSeasonalConfigLocal());
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(SEASONAL_CONFIG_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
  }

  let unsubFirestore: (() => void) | null = null;
  if (listenRemote) {
    unsubFirestore = onSnapshot(
      doc(db, 'app_config', 'seasonal_animation'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<SeasonalAnimationConfig>;
        const merged: SeasonalAnimationConfig = {
          ...DEFAULT_SEASONAL_CONFIG,
          ...data,
          customDates: {
            ...DEFAULT_SEASONAL_CONFIG.customDates,
            ...(data.customDates || {}),
          },
        };
        try {
          window.localStorage.setItem(SEASONAL_CONFIG_STORAGE_KEY, JSON.stringify(merged));
        } catch {
          // Ignore storage error
        }
        onUpdate(merged);
      },
      () => {
        // Ignore transient permission / offline snapshot warnings
      }
    );
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(SEASONAL_CONFIG_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    }
    if (unsubFirestore) unsubFirestore();
  };
}

function getDhakaCalendarParts(): { year: number; month: number; day: number } {
  try {
    const dStr = new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' });
    const now = new Date(dStr);
    if (!Number.isNaN(now.getTime())) {
      return {
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        day: now.getDate(),
      };
    }
  } catch {
    // Fallback to local clock
  }
  const local = new Date();
  return {
    year: local.getFullYear(),
    month: local.getMonth() + 1,
    day: local.getDate(),
  };
}

function isMonthDayInRange(
  month: number,
  day: number,
  range: { startMonth: number; startDay: number; endMonth: number; endDay: number }
): boolean {
  const md = month * 100 + day;
  const start = range.startMonth * 100 + range.startDay;
  const end = range.endMonth * 100 + range.endDay;
  if (start <= end) {
    return md >= start && md <= end;
  }
  return md >= start || md <= end;
}

export function getCalendarSeason(
  config?: SeasonalAnimationConfig
): 'winter' | 'summer' | 'monsoon' | 'spring' {
  const { month, day } = getDhakaCalendarParts();
  const dates = config?.customDates || DEFAULT_SEASONAL_CONFIG.customDates;
  if (isMonthDayInRange(month, day, dates.summer)) return 'summer';
  if (isMonthDayInRange(month, day, dates.monsoon)) return 'monsoon';
  if (isMonthDayInRange(month, day, dates.spring)) return 'spring';
  if (isMonthDayInRange(month, day, dates.winter)) return 'winter';
  if (month === 12 || month === 1 || month === 2) return 'winter';
  if (month >= 3 && month <= 6) return 'summer';
  if (month === 7 || month === 8) return 'monsoon';
  return 'spring';
}

export function getCurrentSeason(
  config: SeasonalAnimationConfig
): 'winter' | 'summer' | 'monsoon' | 'spring' {
  if (config.mode !== 'auto') {
    return config.mode;
  }
  return getCalendarSeason(config);
}

export interface SummerSeasonNotificationState {
  shouldNotify: boolean;
  calendarSeason: 'winter' | 'summer' | 'monsoon' | 'spring';
  activeSeason: 'winter' | 'summer' | 'monsoon' | 'spring';
  year: number;
  acked: boolean;
  lockedOnWinter: boolean;
}

export function readLocalSummerAckYear(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return Number(window.localStorage.getItem(SUMMER_NOTICE_ACK_STORAGE_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

export function writeLocalSummerAckYear(year: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SUMMER_NOTICE_ACK_STORAGE_KEY, String(year));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSummerSeasonNotificationState(
  config: SeasonalAnimationConfig
): SummerSeasonNotificationState {
  const { year } = getDhakaCalendarParts();
  const calendarSeason = getCalendarSeason(config);
  const activeSeason = getCurrentSeason(config);
  const localAck = readLocalSummerAckYear();
  const remoteAck = Number(config.summerNoticeAckYear || 0) || 0;
  const acked = localAck >= year || remoteAck >= year;
  const lockedOnWinter = calendarSeason === 'summer' && config.mode === 'winter';
  const shouldNotify =
    calendarSeason === 'summer' &&
    !acked &&
    config.mode !== 'summer';
  return {
    shouldNotify,
    calendarSeason,
    activeSeason,
    year,
    acked,
    lockedOnWinter,
  };
}

interface SnowflakeSeed {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
  opacity: number;
  layer: 'far' | 'mid' | 'crystal';
  spinDeg: number;
}

const CrystalSnowflakeSvg: React.FC<{ size: number }> = ({ size }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <line x1="12" y1="2" x2="12" y2="22" />
    <line x1="3.34" y1="7" x2="20.66" y2="17" />
    <line x1="20.66" y1="7" x2="3.34" y2="17" />
    <polyline points="9.5 4.5 12 7 14.5 4.5" />
    <polyline points="9.5 19.5 12 17 14.5 19.5" />
    <polyline points="5.5 10.5 7.5 9.5 6.8 7.3" />
    <polyline points="17.2 16.7 16.5 14.5 18.5 13.5" />
    <polyline points="18.5 10.5 16.5 9.5 17.2 7.3" />
    <polyline points="6.8 16.7 7.5 14.5 5.5 13.5" />
  </svg>
);

interface SeasonOverlayProps {
  config: SeasonalAnimationConfig;
  className?: string;
}

export const SeasonalOverlayLayer: React.FC<SeasonOverlayProps> = ({
  config,
  className = '',
}) => {
  const season = useMemo(() => getCurrentSeason(config), [config]);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', handler);

    const onVisibility = () => {
      setTabVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      mq.removeEventListener('change', handler);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const intensity = Math.min(5, Math.max(1, Number(config.intensity) || 3));
  const speedScale = config.speed === 1 ? 1.42 : config.speed === 3 ? 0.68 : 1;

  const snowSeeds = useMemo<SnowflakeSeed[]>(() => {
    const total = Math.min(56, Math.max(14, intensity * 10));
    return Array.from({ length: total }, (_, i) => {
      const mod = i % 7;
      const layer: SnowflakeSeed['layer'] =
        mod === 0 ? 'crystal' : mod <= 3 ? 'mid' : 'far';
      const sizePx =
        layer === 'crystal'
          ? 12 + (i % 3) * 3
          : layer === 'mid'
            ? 4.5 + (i % 3) * 1.4
            : 2 + (i % 2) * 1;
      const baseDur =
        layer === 'crystal'
          ? 8.5 + (i % 4) * 1.8
          : layer === 'mid'
            ? 6.4 + (i % 5) * 1.3
            : 9.2 + (i % 4) * 1.5;
      const swayBase = layer === 'crystal' ? 36 : layer === 'mid' ? 24 : 16;
      const swayDir = i % 2 === 0 ? 1 : -1;
      return {
        id: i,
        leftPct: Number((((i * 17.37 + 5.1) % 98) + 1).toFixed(2)),
        sizePx,
        durationSec: Number((baseDur * speedScale).toFixed(2)),
        delaySec: Number((((-i * 0.73) % baseDur)).toFixed(2)),
        swayPx: swayDir * (swayBase + (i % 5) * 6),
        opacity:
          layer === 'crystal'
            ? 0.52 + (i % 3) * 0.1
            : layer === 'mid'
              ? 0.58 + (i % 3) * 0.12
              : 0.38 + (i % 3) * 0.1,
        layer,
        spinDeg: (i % 2 === 0 ? 1 : -1) * (180 + (i % 3) * 90),
      };
    });
  }, [intensity, speedScale]);

  if (!config.enabled || reducedMotion) return null;

  const particleCount = intensity * 12;
  const playState: 'running' | 'paused' = tabVisible ? 'running' : 'paused';

  return (
    <div
      className={`pointer-events-none overflow-hidden select-none ${
        className ? className : 'fixed inset-0 z-[35]'
      }`}
      aria-hidden="true"
    >
      {season === 'winter' && (
        <div className="absolute inset-0">
          {/* Subtle top frost sheen & winter twilight atmosphere */}
          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-sky-300/[0.07] via-cyan-200/[0.025] to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-sky-200/[0.05] to-transparent" />

          {snowSeeds.map((flake) =>
            flake.layer === 'crystal' ? (
              <div
                key={`winter-crystal-${flake.id}`}
                className="cwf-winter-crystal absolute -top-8 text-sky-100/90 drop-shadow-[0_0_6px_rgba(186,230,253,0.45)]"
                style={
                  {
                    left: `${flake.leftPct}%`,
                    opacity: flake.opacity,
                    animationDuration: `${flake.durationSec}s`,
                    animationDelay: `${flake.delaySec}s`,
                    animationPlayState: playState,
                    '--w-sway': `${flake.swayPx}px`,
                    '--w-spin': `${flake.spinDeg}deg`,
                  } as React.CSSProperties
                }
              >
                <CrystalSnowflakeSvg size={flake.sizePx} />
              </div>
            ) : (
              <span
                key={`winter-orb-${flake.id}`}
                className="cwf-winter-flake absolute -top-4 rounded-full"
                style={
                  {
                    left: `${flake.leftPct}%`,
                    width: `${flake.sizePx}px`,
                    height: `${flake.sizePx}px`,
                    opacity: flake.opacity,
                    background:
                      flake.layer === 'mid'
                        ? 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(186,230,253,0.5) 70%, transparent 100%)'
                        : 'rgba(224,242,254,0.88)',
                    boxShadow:
                      flake.layer === 'mid'
                        ? '0 0 6px rgba(186,230,253,0.35)'
                        : undefined,
                    animationDuration: `${flake.durationSec}s`,
                    animationDelay: `${flake.delaySec}s`,
                    animationPlayState: playState,
                    '--w-sway': `${flake.swayPx}px`,
                  } as React.CSSProperties
                }
              />
            )
          )}
        </div>
      )}

      {season === 'summer' && (
        <div className="absolute inset-0">
          <div className="absolute inset-0 bg-gradient-to-tr from-amber-500/5 via-yellow-400/5 to-cyan-500/5" />
          {Array.from({ length: particleCount }).map((_, i) => (
            <div
              key={`summer-sparkle-${i}`}
              className="absolute bg-amber-300 rounded-full opacity-60 blur-[1px] animate-float-slow"
              style={{
                left: `${(i * 9.1) % 100}%`,
                top: `${(i * 13.5) % 100}%`,
                width: `${Math.max(3, (i % 5) + 3)}px`,
                height: `${Math.max(3, (i % 5) + 3)}px`,
                animationDuration: `${(4 + (i % 4) * 1.5) * speedScale}s`,
                animationDelay: `${(i * 0.4) % 3}s`,
                animationIterationCount: 'infinite',
                animationPlayState: playState,
              }}
            />
          ))}
        </div>
      )}

      {season === 'monsoon' && (
        <div className="absolute inset-0">
          <div className="absolute inset-0 bg-blue-950/10" />
          {Array.from({ length: particleCount }).map((_, i) => (
            <div
              key={`rain-${i}`}
              className="absolute bg-gradient-to-b from-cyan-200 to-blue-400 opacity-60 w-[1px] h-[18px] animate-rain-fall"
              style={{
                left: `${(i * 5.7) % 100}%`,
                top: `-25px`,
                animationDuration: `${0.8 * speedScale}s`,
                animationDelay: `${(i * 0.15) % 2}s`,
                animationIterationCount: 'infinite',
                animationPlayState: playState,
              }}
            />
          ))}
        </div>
      )}

      {season === 'spring' && (
        <div className="absolute inset-0">
          <div className="absolute inset-0 bg-gradient-to-tr from-pink-500/5 via-rose-400/5 to-emerald-500/5" />
          {Array.from({ length: particleCount }).map((_, i) => (
            <div
              key={`petal-${i}`}
              className="absolute bg-pink-300/80 rounded-full w-[6px] h-[4px] rotate-45 blur-[0.2px] animate-petal-drift"
              style={{
                left: `${(i * 8.2) % 100}%`,
                top: `-10px`,
                animationDuration: `${(5 + (i % 3) * 2) * speedScale}s`,
                animationDelay: `${(i * 0.5) % 5}s`,
                animationIterationCount: 'infinite',
                animationPlayState: playState,
              }}
            />
          ))}
        </div>
      )}

      <style>{`
        @keyframes cwfWinterFall {
          0% {
            transform: translate3d(0, -4vh, 0);
            opacity: 0;
          }
          10% {
            opacity: 0.9;
          }
          35% {
            transform: translate3d(calc(var(--w-sway, 20px) * 0.65), 34vh, 0);
          }
          70% {
            transform: translate3d(calc(var(--w-sway, 20px) * -0.45), 72vh, 0);
          }
          92% {
            opacity: 0.75;
          }
          100% {
            transform: translate3d(var(--w-sway, 20px), 106vh, 0);
            opacity: 0;
          }
        }
        @keyframes cwfWinterCrystalFall {
          0% {
            transform: translate3d(0, -5vh, 0) rotate(0deg) scale(0.9);
            opacity: 0;
          }
          12% {
            opacity: 0.85;
          }
          40% {
            transform: translate3d(calc(var(--w-sway, 26px) * 0.75), 38vh, 0) rotate(calc(var(--w-spin, 180deg) * 0.4)) scale(1);
          }
          75% {
            transform: translate3d(calc(var(--w-sway, 26px) * -0.4), 76vh, 0) rotate(calc(var(--w-spin, 180deg) * 0.75)) scale(0.96);
          }
          92% {
            opacity: 0.7;
          }
          100% {
            transform: translate3d(var(--w-sway, 26px), 106vh, 0) rotate(var(--w-spin, 180deg)) scale(0.88);
            opacity: 0;
          }
        }
        @keyframes rainFall {
          0% { transform: translateY(-20px); opacity: 0; }
          50% { opacity: 0.7; }
          100% { transform: translateY(102vh); opacity: 0.1; }
        }
        @keyframes petalDrift {
          0% { transform: translateY(-10px) translateX(0px) rotate(0deg); opacity: 0; }
          30% { opacity: 0.9; }
          100% { transform: translateY(102vh) translateX(60px) rotate(360deg); opacity: 0.2; }
        }
        @keyframes floatSlow {
          0%, 100% { transform: translateY(0px) scale(1); opacity: 0.4; }
          50% { transform: translateY(-15px) scale(1.2); opacity: 0.8; }
        }
        .cwf-winter-flake {
          animation-name: cwfWinterFall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
          will-change: transform, opacity;
        }
        .cwf-winter-crystal {
          animation-name: cwfWinterCrystalFall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
          will-change: transform, opacity;
        }
        .animate-rain-fall { animation-name: rainFall; animation-timing-function: linear; }
        .animate-petal-drift { animation-name: petalDrift; animation-timing-function: ease-in-out; }
        .animate-float-slow { animation-name: floatSlow; animation-timing-function: ease-in-out; }
      `}</style>
    </div>
  );
};

export const AnimatedAvatarBorder: React.FC<{
  season: 'winter' | 'summer' | 'monsoon' | 'spring';
  children: React.ReactNode;
  className?: string;
}> = ({ season, children, className = '' }) => {
  const borderColor =
    season === 'winter'
      ? 'from-sky-400 via-indigo-300 to-cyan-500 shadow-sky-500/30'
      : season === 'summer'
        ? 'from-amber-400 via-yellow-300 to-orange-500 shadow-amber-500/30'
        : season === 'monsoon'
          ? 'from-blue-400 via-cyan-400 to-indigo-600 shadow-blue-500/30'
          : 'from-pink-400 via-rose-300 to-emerald-400 shadow-pink-500/30';

  return (
    <div
      className={`relative p-[2px] rounded-full bg-gradient-to-r ${borderColor} shadow-lg animate-spin-slow ${className}`}
    >
      <div className="bg-[#111B21] rounded-full p-[1px]">{children}</div>
      <style>{`
        @keyframes spinSlow {
          0% { filter: hue-rotate(0deg); }
          50% { filter: hue-rotate(45deg); }
          100% { filter: hue-rotate(0deg); }
        }
        .animate-spin-slow { animation: spinSlow 8s infinite linear; }
      `}</style>
    </div>
  );
};

export const SeasonalTypingRobot: React.FC<{
  season: 'winter' | 'summer' | 'monsoon' | 'spring';
}> = ({ season }) => {
  const icon =
    season === 'winter'
      ? '⛄'
      : season === 'summer'
        ? '🤖☀️'
        : season === 'monsoon'
          ? '🤖☔'
          : '🤖🌸';

  return (
    <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-emerald-400 animate-bounce shrink-0 select-none shadow-sm">
      <span className="text-sm">{icon}</span>
      <span className="text-[10px] font-mono tracking-tight text-slate-300 hidden sm:inline">
        NEXUS AI
      </span>
    </div>
  );
};

interface SeasonalAnimationContextValue {
  config: SeasonalAnimationConfig;
  season: 'winter' | 'summer' | 'monsoon' | 'spring';
  isWinterFreezeActive: boolean;
  isProfileFreezeActive: boolean;
}

const DEFAULT_ACTIVE_SEASON = getCurrentSeason(DEFAULT_SEASONAL_CONFIG);

const SeasonalAnimationContext = createContext<SeasonalAnimationContextValue>({
  config: DEFAULT_SEASONAL_CONFIG,
  season: DEFAULT_ACTIVE_SEASON,
  isWinterFreezeActive:
    DEFAULT_SEASONAL_CONFIG.enabled && DEFAULT_ACTIVE_SEASON === 'winter',
  isProfileFreezeActive:
    DEFAULT_SEASONAL_CONFIG.enabled &&
    DEFAULT_SEASONAL_CONFIG.profileAnimationsEnabled &&
    DEFAULT_ACTIVE_SEASON === 'winter',
});

export const SeasonalAnimationProvider: React.FC<{
  config: SeasonalAnimationConfig;
  children: React.ReactNode;
}> = ({ config, children }) => {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const value = useMemo<SeasonalAnimationContextValue>(() => {
    const season = getCurrentSeason(config);
    const freezeOn = Boolean(config.enabled && season === 'winter' && !reducedMotion);
    return {
      config,
      season,
      isWinterFreezeActive: freezeOn,
      isProfileFreezeActive: Boolean(freezeOn && config.profileAnimationsEnabled),
    };
  }, [config, reducedMotion]);

  return (
    <SeasonalAnimationContext.Provider value={value}>
      {children}
    </SeasonalAnimationContext.Provider>
  );
};

export function useSeasonalAnimation(): SeasonalAnimationContextValue {
  return useContext(SeasonalAnimationContext);
}

const PROFILE_FROST_SPECKS = [
  { left: '9%', top: '22%', size: 4, delay: '0s', dur: '4.6s' },
  { left: '24%', top: '62%', size: 3, delay: '0.9s', dur: '5.2s' },
  { left: '42%', top: '28%', size: 5, delay: '1.6s', dur: '4.4s' },
  { left: '58%', top: '68%', size: 3.5, delay: '0.5s', dur: '5.5s' },
  { left: '74%', top: '24%', size: 4.5, delay: '1.2s', dur: '4.8s' },
  { left: '89%', top: '56%', size: 3, delay: '2.1s', dur: '5.1s' },
];

export const WinterFreezeProfileBackdrop: React.FC<{
  variant?: 'cover' | 'header';
  className?: string;
}> = ({ variant = 'cover', className = '' }) => {
  const { isProfileFreezeActive, isWinterFreezeActive } = useSeasonalAnimation();
  const active = variant === 'header' ? isWinterFreezeActive : isProfileFreezeActive;
  if (!active) return null;

  if (variant === 'cover') {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none z-[1] ${className}`}
      >
        {/* Frosted ice tint & crisp glass sheen */}
        <div className="absolute inset-0 bg-gradient-to-b from-sky-200/[0.22] via-cyan-300/[0.08] to-sky-950/[0.24]" />
        <div className="cwf-frost-shimmer absolute -inset-y-4 -left-1/3 w-2/3 bg-gradient-to-r from-transparent via-sky-100/[0.16] to-transparent skew-x-[-18deg]" />

        {/* Delicate top frost icicle rim */}
        <svg
          viewBox="0 0 600 28"
          preserveAspectRatio="none"
          className="absolute inset-x-0 top-0 w-full h-5 sm:h-6 text-sky-100/45 drop-shadow-[0_2px_6px_rgba(125,211,252,0.35)]"
        >
          <path
            fill="currentColor"
            d="M0,0 L600,0 L600,7 C582,11 572,22 562,9 C551,18 538,26 525,8 C510,16 498,12 484,21 C471,10 458,19 442,7 C426,20 412,26 396,8 C382,14 366,19 352,7 C335,17 318,24 301,9 C286,16 268,21 253,8 C238,19 224,25 208,9 C191,15 178,20 162,7 C146,18 131,24 114,8 C99,15 84,21 69,7 C52,18 36,24 21,9 C11,14 5,11 0,7 Z"
          />
        </svg>

        {/* Subtle icy frost border & crystal glints */}
        <div className="absolute inset-0 ring-1 ring-inset ring-sky-200/35" />
        {PROFILE_FROST_SPECKS.map((pt, idx) => (
          <span
            key={`cover-frost-${idx}`}
            className="cwf-frost-sparkle absolute rounded-full bg-white shadow-[0_0_8px_rgba(186,230,253,0.9)]"
            style={{
              left: pt.left,
              top: pt.top,
              width: `${pt.size}px`,
              height: `${pt.size}px`,
              animationDelay: pt.delay,
              animationDuration: pt.dur,
            }}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none z-0 ${className}`}
    >
      <div className="absolute inset-0 bg-gradient-to-b from-sky-300/[0.11] via-cyan-200/[0.04] to-transparent" />
      <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-sky-200/60 to-transparent" />
      {PROFILE_FROST_SPECKS.slice(0, 4).map((pt, idx) => (
        <span
          key={`hdr-frost-${idx}`}
          className="cwf-frost-sparkle absolute rounded-full bg-sky-100/85 shadow-[0_0_6px_rgba(125,211,252,0.75)]"
          style={{
            left: pt.left,
            top: pt.top,
            width: `${Math.max(2.5, pt.size - 1)}px`,
            height: `${Math.max(2.5, pt.size - 1)}px`,
            animationDelay: pt.delay,
            animationDuration: pt.dur,
          }}
        />
      ))}
      <style>{`
        @keyframes cwfFrostShimmer {
          0% { transform: translate3d(-40%, 0, 0); opacity: 0.3; }
          50% { opacity: 0.75; }
          100% { transform: translate3d(220%, 0, 0); opacity: 0.25; }
        }
        @keyframes cwfFrostSparkle {
          0%, 100% { transform: scale(0.75) translate3d(0, 0, 0); opacity: 0.25; }
          50% { transform: scale(1.25) translate3d(0, -3px, 0); opacity: 0.92; }
        }
        .cwf-frost-shimmer {
          animation: cwfFrostShimmer 7.5s ease-in-out infinite;
          will-change: transform, opacity;
        }
        .cwf-frost-sparkle {
          animation-name: cwfFrostSparkle;
          animation-timing-function: ease-in-out;
          animation-iteration-count: infinite;
          will-change: transform, opacity;
        }
      `}</style>
    </div>
  );
};

export const WinterFreezeAvatarFrame: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const { isProfileFreezeActive } = useSeasonalAnimation();
  if (!isProfileFreezeActive) {
    return <>{children}</>;
  }

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full p-[3px] shadow-[0_0_24px_-2px_rgba(125,211,252,0.55)] ${className}`}
    >
      {/* Rotating frosted crystal border */}
      <div
        aria-hidden="true"
        className="cwf-ice-ring-spin pointer-events-none absolute inset-0 rounded-full"
        style={{
          background:
            'conic-gradient(from 0deg, rgba(224,242,254,0.95), rgba(56,189,248,0.85), rgba(186,230,253,0.95), rgba(103,232,249,0.75), rgba(224,242,254,0.95))',
        }}
      />
      <div className="relative z-10 rounded-full p-[2px] bg-white dark:bg-[#08131B] ring-1 ring-sky-200/60">
        {children}
      </div>

      {/* Tiny frozen crystal accents */}
      <span
        aria-hidden="true"
        className="cwf-frost-sparkle pointer-events-none absolute -top-1 -right-0.5 z-20 text-sky-100 drop-shadow-[0_0_6px_rgba(56,189,248,0.9)]"
      >
        <CrystalSnowflakeSvg size={14} />
      </span>
      <span
        aria-hidden="true"
        className="cwf-frost-sparkle pointer-events-none absolute -bottom-0.5 -left-1 z-20 text-cyan-200 drop-shadow-[0_0_5px_rgba(125,211,252,0.85)]"
        style={{ animationDelay: '1.1s' }}
      >
        <CrystalSnowflakeSvg size={11} />
      </span>

      <style>{`
        @keyframes cwfIceRingSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes cwfFrostSparkle {
          0%, 100% { transform: scale(0.75) translate3d(0, 0, 0); opacity: 0.35; }
          50% { transform: scale(1.25) translate3d(0, -3px, 0); opacity: 0.95; }
        }
        .cwf-ice-ring-spin {
          animation: cwfIceRingSpin 10s linear infinite;
          will-change: transform;
        }
        .cwf-frost-sparkle {
          animation-name: cwfFrostSparkle;
          animation-timing-function: ease-in-out;
          animation-iteration-count: infinite;
          will-change: transform, opacity;
        }
      `}</style>
    </div>
  );
};

const CornerFrostCrystalSvg: React.FC<{ className?: string; gradId: string }> = ({
  className = '',
  gradId,
}) => (
  <svg
    viewBox="0 0 140 140"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <radialGradient id={gradId} cx="0%" cy="0%" r="100%">
        <stop offset="0%" stopColor="#BAE6FD" stopOpacity="0.68" />
        <stop offset="45%" stopColor="#38BDF8" stopOpacity="0.28" />
        <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
      </radialGradient>
    </defs>
    <path d="M0,0 L140,0 A140,140 0 0,1 0,140 Z" fill={`url(#${gradId})`} />
    <g
      stroke="rgba(224,242,254,0.92)"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="cwf-frost-branch-stroke"
    >
      {/* Main diagonal frost fern */}
      <path d="M4,4 Q34,24 68,64" strokeWidth="1.6" strokeOpacity="0.82" />
      <path d="M18,14 L36,6 M28,22 L48,17 M40,34 L61,32 M52,48 L70,48" strokeWidth="1.2" strokeOpacity="0.7" />
      <path d="M14,18 L6,36 M22,28 L17,48 M34,40 L32,61 M48,52 L48,70" strokeWidth="1.2" strokeOpacity="0.7" />
      {/* Secondary top frost tendril */}
      <path d="M10,3 Q56,8 98,24" strokeWidth="1.35" strokeOpacity="0.72" />
      <path d="M36,6 L49,2 M56,10 L71,6 M76,16 L90,13 M44,8 L52,18 M66,13 L73,23" strokeWidth="1.05" strokeOpacity="0.6" />
      {/* Secondary left frost tendril */}
      <path d="M3,10 Q8,56 24,98" strokeWidth="1.35" strokeOpacity="0.72" />
      <path d="M6,36 L2,49 M10,56 L6,71 M16,76 L13,90 M8,44 L18,52 M13,66 L23,73" strokeWidth="1.05" strokeOpacity="0.6" />
    </g>
  </svg>
);

const PERIMETER_GLINTS = [
  { left: '4%', top: '8%', size: 5, delay: '0.2s', dur: '4.1s' },
  { left: '12%', top: '3%', size: 4, delay: '1.1s', dur: '4.9s' },
  { left: '88%', top: '4%', size: 4.5, delay: '0.6s', dur: '4.4s' },
  { left: '95%', top: '11%', size: 5, delay: '1.7s', dur: '5.1s' },
  { left: '3%', top: '89%', size: 4.5, delay: '0.9s', dur: '4.7s' },
  { left: '10%', top: '95%', size: 4, delay: '1.9s', dur: '4.3s' },
  { left: '90%', top: '94%', size: 5, delay: '0.4s', dur: '5.0s' },
  { left: '96%', top: '87%', size: 4, delay: '1.4s', dur: '4.6s' },
];

export const WinterFreezeScreenOverlay: React.FC<{
  className?: string;
}> = ({ className = '' }) => {
  const { isWinterFreezeActive } = useSeasonalAnimation();
  if (!isWinterFreezeActive) return null;

  return (
    <div
      aria-hidden="true"
      className={`cwf-ai-freeze-overlay pointer-events-none absolute inset-0 overflow-hidden select-none z-[30] ${className}`}
    >
      {/* Frosted glass vignette creeping from all 4 borders */}
      <div
        className="cwf-ai-freeze-vignette absolute inset-0"
        style={{
          boxShadow:
            'inset 0 0 38px rgba(125,211,252,0.42), inset 0 0 92px rgba(14,165,233,0.22), inset 0 0 12px rgba(224,242,254,0.52)',
        }}
      />

      {/* Crisp crystalline top & edge frost halo */}
      <div className="absolute inset-0 ring-1 ring-inset ring-sky-300/50 dark:ring-sky-200/45 rounded-[inherit]" />
      <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-sky-300/[0.2] via-cyan-300/[0.06] to-transparent dark:from-sky-200/[0.15]" />
      <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-sky-300/[0.18] via-cyan-300/[0.05] to-transparent dark:from-sky-200/[0.13]" />
      <div className="absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-sky-300/[0.16] to-transparent dark:from-sky-200/[0.12]" />
      <div className="absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-sky-300/[0.16] to-transparent dark:from-sky-200/[0.12]" />

      {/* 4 Corner Dendritic Frost Fern Branches (outer wrapper keeps mirror orientation) */}
      <div className="absolute top-0 left-0 w-28 h-28 sm:w-36 sm:h-36">
        <CornerFrostCrystalSvg
          gradId="cwfCornerTL"
          className="cwf-corner-crystal w-full h-full drop-shadow-[0_0_6px_rgba(14,165,233,0.55)]"
        />
      </div>
      <div className="absolute top-0 right-0 w-28 h-28 sm:w-36 sm:h-36 -scale-x-100">
        <CornerFrostCrystalSvg
          gradId="cwfCornerTR"
          className="cwf-corner-crystal w-full h-full drop-shadow-[0_0_6px_rgba(14,165,233,0.55)]"
        />
      </div>
      <div className="absolute bottom-0 left-0 w-24 h-24 sm:w-32 sm:h-32 -scale-y-100">
        <CornerFrostCrystalSvg
          gradId="cwfCornerBL"
          className="cwf-corner-crystal w-full h-full drop-shadow-[0_0_6px_rgba(14,165,233,0.5)]"
        />
      </div>
      <div className="absolute bottom-0 right-0 w-24 h-24 sm:w-32 sm:h-32 -scale-x-100 -scale-y-100">
        <CornerFrostCrystalSvg
          gradId="cwfCornerBR"
          className="cwf-corner-crystal w-full h-full drop-shadow-[0_0_6px_rgba(14,165,233,0.5)]"
        />
      </div>

      {/* Frost crystalline sparkles along the frozen edges */}
      {PERIMETER_GLINTS.map((pt, idx) => (
        <span
          key={`freeze-glint-${idx}`}
          className="cwf-frost-sparkle absolute rounded-full bg-sky-100 dark:bg-white ring-1 ring-sky-400/45 shadow-[0_0_8px_rgba(56,189,248,0.85)]"
          style={{
            left: pt.left,
            top: pt.top,
            width: `${pt.size}px`,
            height: `${pt.size}px`,
            animationDelay: pt.delay,
            animationDuration: pt.dur,
          }}
        />
      ))}

      <style>{`
        @keyframes cwfAiFreezeVignette {
          0% {
            opacity: 0;
            transform: scale(1.045);
          }
          100% {
            opacity: 1;
            transform: scale(1);
          }
        }
        @keyframes cwfFrostBranchDraw {
          0% {
            stroke-dasharray: 180;
            stroke-dashoffset: 180;
            opacity: 0;
          }
          100% {
            stroke-dasharray: 180;
            stroke-dashoffset: 0;
            opacity: 1;
          }
        }
        @keyframes cwfFrostBreath {
          0%, 100% { opacity: 0.78; }
          50% { opacity: 1; }
        }
        @keyframes cwfFrostSparkle {
          0%, 100% { transform: scale(0.75) translate3d(0, 0, 0); opacity: 0.35; }
          50% { transform: scale(1.25) translate3d(0, -3px, 0); opacity: 0.95; }
        }
        .cwf-ai-freeze-vignette {
          animation: cwfAiFreezeVignette 1.25s cubic-bezier(0.16, 1, 0.3, 1) both,
            cwfFrostBreath 6s ease-in-out 1.25s infinite;
          will-change: transform, opacity;
        }
        .cwf-corner-crystal {
          animation: cwfAiFreezeVignette 1.4s cubic-bezier(0.16, 1, 0.3, 1) both,
            cwfFrostBreath 6.5s ease-in-out 1.4s infinite;
          will-change: transform, opacity;
        }
        .cwf-frost-branch-stroke path {
          animation: cwfFrostBranchDraw 1.65s cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .cwf-frost-sparkle {
          animation-name: cwfFrostSparkle;
          animation-timing-function: ease-in-out;
          animation-iteration-count: infinite;
          will-change: transform, opacity;
        }
      `}</style>
    </div>
  );
};

export const SeasonalAnimationAdminPanel: React.FC<{
  config: SeasonalAnimationConfig;
  onSave: (next: SeasonalAnimationConfig) => Promise<void>;
  onNotifyToast: (msg: string, isError?: boolean) => void;
  canManage?: boolean;
  globalAnimationsEnabled?: boolean;
  onToggleGlobalAnimations?: (enabled: boolean) => Promise<void>;
}> = ({
  config,
  onSave,
  onNotifyToast,
  canManage = true,
  globalAnimationsEnabled = true,
  onToggleGlobalAnimations,
}) => {
  const [draft, setDraft] = useState<SeasonalAnimationConfig>(config);
  const [saving, setSaving] = useState(false);
  const [togglingMaster, setTogglingMaster] = useState(false);
  const [localAckTick, setLocalAckTick] = useState(0);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const handleSave = async (overrideDraft?: SeasonalAnimationConfig) => {
    if (!canManage) {
      onNotifyToast('You do not have animation management permission.', true);
      return;
    }
    const payload = overrideDraft || draft;
    setSaving(true);
    try {
      await onSave(payload);
      onNotifyToast('Seasonal animation settings saved successfully.', false);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Failed to save settings.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleMasterDisableAll = async (nextEnabled: boolean) => {
    if (!canManage) {
      onNotifyToast('You do not have animation management permission.', true);
      return;
    }
    setTogglingMaster(true);
    try {
      const nextSeasonal: SeasonalAnimationConfig = {
        ...draft,
        enabled: nextEnabled,
      };
      setDraft(nextSeasonal);
      await onSave(nextSeasonal);
      if (onToggleGlobalAnimations) {
        await onToggleGlobalAnimations(nextEnabled);
      }
      onNotifyToast(
        nextEnabled
          ? 'All seasonal, winter freeze, and UI animations turned ON.'
          : 'All seasonal, winter freeze, logo, and UI animations turned OFF.',
        false
      );
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : 'Failed to update global animation state.',
        true
      );
    } finally {
      setTogglingMaster(false);
    }
  };

  const activeSeason = getCurrentSeason(draft);
  const calendarSeason = getCalendarSeason(draft);
  const summerNotice = useMemo(
    () => getSummerSeasonNotificationState(draft),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, localAckTick]
  );

  const handleSummerAction = async (action: 'summer' | 'auto' | 'off' | 'dismiss') => {
    if (!canManage) {
      onNotifyToast('You do not have animation management permission.', true);
      return;
    }
    writeLocalSummerAckYear(summerNotice.year);
    setLocalAckTick((t) => t + 1);
    const nextConfig: SeasonalAnimationConfig =
      action === 'summer'
        ? { ...draft, enabled: true, mode: 'summer', summerNoticeAckYear: summerNotice.year }
        : action === 'auto'
          ? { ...draft, enabled: true, mode: 'auto', summerNoticeAckYear: summerNotice.year }
          : action === 'off'
            ? { ...draft, enabled: false, summerNoticeAckYear: summerNotice.year }
            : { ...draft, summerNoticeAckYear: summerNotice.year };
    setDraft(nextConfig);
    await handleSave(nextConfig);
  };

  const allFreezeEnabled = Boolean(draft.enabled && globalAnimationsEnabled);

  return (
    <div className="space-y-6 max-w-4xl mx-auto p-4 sm:p-6 bg-[#111B21] border border-[#2A3942] rounded-3xl text-slate-100 shadow-2xl">
      {!canManage && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 flex items-center gap-3 text-xs text-amber-200">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Read-only mode: Your admin role does not have &ldquo;Control &amp; Disable Animations&rdquo; permission. Ask a Super Admin to enable it in Roles &amp; Permissions.
          </span>
        </div>
      )}

      {summerNotice.shouldNotify && (
        <div className="rounded-2xl bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-amber-500/10 border border-amber-400/45 p-4 space-y-3 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-amber-200">
                  ☀️ Auto Summer Season Alert ({summerNotice.year})
                </h3>
                <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">
                  {summerNotice.lockedOnWinter
                    ? 'Summer season has arrived on the calendar, while Winter Freeze is still manually active. Switch to Summer animations or turn animations off?'
                    : 'Summer season has automatically arrived! You can confirm Summer animations, keep Auto mode, or turn off seasonal animations.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={!canManage || saving}
              onClick={() => void handleSummerAction('dismiss')}
              aria-label="Dismiss Summer alert"
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canManage || saving}
              onClick={() => void handleSummerAction('summer')}
              className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <Sun className="w-3.5 h-3.5" />
              Switch to Summer
            </button>
            <button
              type="button"
              disabled={!canManage || saving}
              onClick={() => void handleSummerAction('auto')}
              className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-amber-400/30 text-amber-100 font-semibold text-xs transition disabled:opacity-50"
            >
              Confirm Auto Season
            </button>
            <button
              type="button"
              disabled={!canManage || saving}
              onClick={() => void handleSummerAction('off')}
              className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-semibold text-xs transition disabled:opacity-50"
            >
              Turn Off Animations
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2A3942] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#25D366]" />
            <h2 className="text-lg font-bold">Seasonal Live &amp; Freeze Animation System</h2>
          </div>
          <p className="text-xs text-slate-400">
            Control snowfall, Google AI-style Chat List / Profile / Logo / App Name freeze, and auto season switching across NEXUS CHAT.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!canManage || togglingMaster || saving}
            onClick={() => void handleMasterDisableAll(!allFreezeEnabled)}
            className={`px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-50 ${
              allFreezeEnabled
                ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/45 text-rose-200'
                : 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/45 text-emerald-200'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {allFreezeEnabled ? 'Turn Off All Animations' : 'Turn On All Animations'}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!canManage || saving}
            className="px-4 py-2 bg-[#25D366] hover:bg-[#22bf5b] text-slate-950 font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-lg disabled:opacity-50"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Save Configuration
          </button>
        </div>
      </div>

      {/* Active Freeze Coverage Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        {[
          {
            label: 'Snowfall & Weather',
            active: allFreezeEnabled,
          },
          {
            label: 'Chat List Freeze',
            active: allFreezeEnabled && activeSeason === 'winter',
          },
          {
            label: 'Profile Freeze',
            active: allFreezeEnabled && activeSeason === 'winter' && draft.profileAnimationsEnabled,
          },
          {
            label: 'App Logo & Name Freeze',
            active: allFreezeEnabled && activeSeason === 'winter',
          },
        ].map((item) => (
          <div
            key={item.label}
            className="px-3 py-2 rounded-xl bg-[#1F2C34] border border-[#2A3942] flex items-center justify-between gap-2"
          >
            <span className="text-[11px] text-slate-300 truncate">{item.label}</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                item.active
                  ? 'bg-sky-400/20 text-sky-300'
                  : 'bg-slate-700/60 text-slate-400'
              }`}
            >
              {item.active ? 'ON' : 'OFF'}
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-4 bg-[#1F2C34] p-5 rounded-2xl border border-[#2A3942]">
          <h3 className="text-sm font-bold text-[#25D366] flex items-center gap-2">
            <Power className="w-4 h-4" /> Global Master Controls
          </h3>
          <div className="flex items-center justify-between py-2">
            <div>
              <div className="text-sm font-medium">Enable Seasonal &amp; Freeze Animations</div>
              <div className="text-xs text-slate-400">
                Turn off to disable snowfall, Chat List freeze, Logo &amp; Name freeze everywhere
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!canManage}
              checked={draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              className="w-5 h-5 accent-[#25D366] rounded cursor-pointer disabled:opacity-50"
            />
          </div>
          <div className="flex items-center justify-between py-2 border-t border-[#2A3942]">
            <div>
              <div className="text-sm font-medium">Profile Freeze &amp; Avatar Borders</div>
              <div className="text-xs text-slate-400">Animated frost cover, avatar halo &amp; crystal frame</div>
            </div>
            <input
              type="checkbox"
              disabled={!canManage}
              checked={draft.profileAnimationsEnabled}
              onChange={(e) => setDraft({ ...draft, profileAnimationsEnabled: e.target.checked })}
              className="w-5 h-5 accent-[#25D366] rounded cursor-pointer disabled:opacity-50"
            />
          </div>
          <div className="flex items-center justify-between py-2 border-t border-[#2A3942]">
            <div>
              <div className="text-sm font-medium">Typing Box Animations</div>
              <div className="text-xs text-slate-400">Animated tiny robots &amp; glowing neon border</div>
            </div>
            <input
              type="checkbox"
              disabled={!canManage}
              checked={draft.typingBoxAnimationsEnabled}
              onChange={(e) => setDraft({ ...draft, typingBoxAnimationsEnabled: e.target.checked })}
              className="w-5 h-5 accent-[#25D366] rounded cursor-pointer disabled:opacity-50"
            />
          </div>
        </div>

        <div className="space-y-4 bg-[#1F2C34] p-5 rounded-2xl border border-[#2A3942]">
          <h3 className="text-sm font-bold text-[#25D366] flex items-center gap-2">
            <Calendar className="w-4 h-4" /> Season Selection Mode
          </h3>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300">Mode</label>
            <select
              disabled={!canManage}
              value={draft.mode}
              onChange={(e) => setDraft({ ...draft, mode: e.target.value as SeasonMode })}
              className="w-full bg-[#111B21] border border-[#2A3942] rounded-xl px-3 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-[#25D366] disabled:opacity-50"
            >
              <option value="auto">Automatic (Asia/Dhaka Timezone)</option>
              <option value="winter">Manual: Winter (❄️ Snow &amp; Freeze)</option>
              <option value="summer">Manual: Summer (☀️ Sun &amp; Warm Glow)</option>
              <option value="monsoon">Manual: Monsoon (🌧️ Rain &amp; Ripples)</option>
              <option value="spring">Manual: Spring (🌸 Petals &amp; Blossoms)</option>
            </select>
          </div>
          <div className="p-3 bg-[#111B21] rounded-xl border border-[#2A3942] text-xs space-y-1.5">
            <div className="flex items-center justify-between text-slate-400">
              <span>Currently Active Theme:</span>
              <span className="text-[11px] text-slate-400">
                Calendar: <strong className="text-slate-200 uppercase">{calendarSeason}</strong>
              </span>
            </div>
            <div className="font-bold text-[#25D366] uppercase tracking-wider flex items-center gap-2">
              {activeSeason === 'winter' && <Snowflake className="w-4 h-4 text-sky-400" />}
              {activeSeason === 'summer' && <Sun className="w-4 h-4 text-amber-400" />}
              {activeSeason === 'monsoon' && <CloudRain className="w-4 h-4 text-blue-400" />}
              {activeSeason === 'spring' && <Flower2 className="w-4 h-4 text-pink-400" />}
              {draft.enabled ? `${activeSeason} mode` : 'Animations Disabled (OFF)'}
            </div>
          </div>
        </div>

        <div className="space-y-4 bg-[#1F2C34] p-5 rounded-2xl border border-[#2A3942] md:col-span-2">
          <h3 className="text-sm font-bold text-[#25D366] flex items-center gap-2">
            <Sliders className="w-4 h-4" /> Animation Intensity &amp; Speed
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Particle Intensity</span>
                <span className="font-bold text-[#25D366]">{draft.intensity} / 5</span>
              </div>
              <input
                type="range"
                min="1"
                max="5"
                disabled={!canManage}
                value={draft.intensity}
                onChange={(e) => setDraft({ ...draft, intensity: Number(e.target.value) })}
                className="w-full accent-[#25D366] cursor-pointer disabled:opacity-50"
              />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Animation Speed</span>
                <span className="font-bold text-[#25D366]">
                  {draft.speed === 1 ? 'Relaxed' : draft.speed === 2 ? 'Normal' : 'Dynamic'}
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="3"
                disabled={!canManage}
                value={draft.speed}
                onChange={(e) => setDraft({ ...draft, speed: Number(e.target.value) })}
                className="w-full accent-[#25D366] cursor-pointer disabled:opacity-50"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
