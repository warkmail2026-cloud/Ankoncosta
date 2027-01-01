import React from 'react';
import { Bell, BellOff, Clock, Moon, PhoneCall, ShieldCheck, Sun, X } from 'lucide-react';
import { formatDurationShort } from '../services/screenTimeService';

interface SleepModeOverlayProps {
  open: boolean;
  title: string;
  goodNightMessage: string;
  bedtimeLabel: string;
  wakeTimeLabel: string;
  secondsRemaining: number;
  progressPct: number;
  timezone: string;
  isMandatory?: boolean;
  isManualActive?: boolean;
  quietModeEnabled?: boolean;
  muteOptionalNotifications?: boolean;
  emergencyCount?: number;
  blockChatDuringSleep: boolean;
  onTurnOffManualSleep?: () => void;
  onOpenSettingsIfAllowed?: () => void;
}

const STAR_POSITIONS = [
  { top: '9%', left: '12%', size: 3, delay: '0s' },
  { top: '16%', left: '28%', size: 2, delay: '0.8s' },
  { top: '11%', left: '74%', size: 3.5, delay: '1.4s' },
  { top: '21%', left: '88%', size: 2.5, delay: '0.4s' },
  { top: '29%', left: '15%', size: 2, delay: '2.1s' },
  { top: '36%', left: '82%', size: 3, delay: '1.1s' },
  { top: '52%', left: '9%', size: 2.5, delay: '1.8s' },
  { top: '61%', left: '91%', size: 2, delay: '0.6s' },
  { top: '76%', left: '18%', size: 3, delay: '1.6s' },
  { top: '83%', left: '77%', size: 2.5, delay: '2.4s' },
  { top: '44%', left: '6%', size: 2, delay: '0.2s' },
  { top: '68%', left: '85%', size: 3, delay: '1.2s' },
  { top: '14%', left: '54%', size: 2, delay: '1.9s' },
  { top: '88%', left: '42%', size: 2.5, delay: '0.9s' },
];

export const SleepModeOverlay: React.FC<SleepModeOverlayProps> = ({
  open,
  title,
  goodNightMessage,
  bedtimeLabel,
  wakeTimeLabel,
  secondsRemaining,
  progressPct,
  timezone,
  isMandatory,
  isManualActive,
  quietModeEnabled = true,
  muteOptionalNotifications = true,
  emergencyCount = 0,
  blockChatDuringSleep,
  onTurnOffManualSleep,
  onOpenSettingsIfAllowed,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[240] overflow-hidden flex items-center justify-center p-4 bg-gradient-to-b from-[#040914] via-[#081224] to-[#0B141A]"
      role="dialog"
      aria-modal="true"
      aria-label="Sleep Mode Active"
    >
      {/* Twinkling Starfield */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {STAR_POSITIONS.map((star, idx) => (
          <span
            key={idx}
            className="absolute rounded-full bg-indigo-100/90 animate-pulse"
            style={{
              top: star.top,
              left: star.left,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDuration: `${2.2 + (idx % 3) * 0.9}s`,
              animationDelay: star.delay,
              boxShadow: '0 0 8px rgba(199,210,254,0.8)',
            }}
          />
        ))}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[360px] h-[360px] rounded-full bg-indigo-500/12 blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-md rounded-3xl bg-[#0E1826]/90 backdrop-blur-md border border-indigo-400/20 shadow-2xl p-6 sm:p-8 text-center space-y-5">
        {/* Animated Crescent Moon */}
        <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
          <div
            className="absolute inset-0 rounded-full bg-indigo-400/15 animate-ping"
            style={{ animationDuration: '4.5s' }}
          />
          <div className="absolute inset-2 rounded-full bg-gradient-to-tr from-indigo-950 to-slate-900 border border-indigo-300/25 shadow-inner flex items-center justify-center">
            <Moon
              className="w-12 h-12 text-amber-200 drop-shadow-[0_0_20px_rgba(253,230,138,0.65)] animate-pulse"
              style={{ animationDuration: '3.8s' }}
            />
          </div>
          <span className="absolute -top-1 right-2 text-base animate-bounce" style={{ animationDuration: '3.2s' }}>
            ✨
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-[10.5px] font-bold uppercase tracking-wider text-indigo-200">
              {isManualActive ? 'Manual Sleep Mode' : 'Sleep Mode Active'} · {timezone}
            </span>
            {quietModeEnabled && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#25D366]/15 border border-[#25D366]/35 text-[10.5px] font-bold text-[#25D366] flex items-center gap-1">
                <BellOff className="w-3 h-3" />
                Quiet Mode ON
              </span>
            )}
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {title || 'Good Night'}
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed max-w-sm mx-auto">
            {goodNightMessage}
          </p>
        </div>

        {/* Bedtime / Wake-up Cards */}
        <div className="grid grid-cols-2 gap-3 text-left">
          <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5">
            <p className="text-[11px] text-indigo-200/80 flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 text-amber-200" />
              <span>Bedtime</span>
            </p>
            <p className="text-base font-bold text-white tabular-nums mt-1">{bedtimeLabel}</p>
          </div>
          <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5">
            <p className="text-[11px] text-emerald-200/80 flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Wake-up</span>
            </p>
            <p className="text-base font-bold text-white tabular-nums mt-1">{wakeTimeLabel}</p>
          </div>
        </div>

        {/* Remaining Sleep Progress */}
        <div className="space-y-2 text-left">
          <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-indigo-300" />
              <span>Until wake-up</span>
            </span>
            <span className="font-bold text-white">
              {formatDurationShort(secondsRemaining)}
            </span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-400 to-[#25D366] transition-all duration-700"
              style={{ width: `${Math.max(4, progressPct)}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl bg-[#25D366]/10 border border-[#25D366]/25 px-3.5 py-2.5 text-[11.5px] text-emerald-200 space-y-1">
          <div className="flex items-center justify-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#25D366] shrink-0" />
            <span>
              {muteOptionalNotifications
                ? 'Optional alerts muted · Screen Time paused · Stay signed in'
                : blockChatDuringSleep
                  ? 'Chats resting until morning · Account stays signed in'
                  : 'Sleep overlay active · Account stays signed in'}
            </span>
          </div>
          {emergencyCount > 0 && (
            <p className="text-[10.5px] text-[#25D366] flex items-center justify-center gap-1">
              <PhoneCall className="w-3 h-3" />
              <span>{emergencyCount} emergency contact{emergencyCount > 1 ? 's' : ''} allowed</span>
            </p>
          )}
        </div>

        <div className="space-y-2">
          {isManualActive && onTurnOffManualSleep && (
            <button
              type="button"
              onClick={onTurnOffManualSleep}
              className="w-full min-h-[44px] rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold transition-colors flex items-center justify-center gap-2"
            >
              <Sun className="w-4 h-4" />
              <span>Turn Off Sleep Mode Now</span>
            </button>
          )}

          {onOpenSettingsIfAllowed && (
            <button
              type="button"
              onClick={onOpenSettingsIfAllowed}
              className="w-full min-h-[42px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-semibold text-slate-200 transition-colors"
            >
              {isMandatory ? 'View Sleep Mode Settings' : 'Adjust Sleep Schedule & Contacts'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface WakeUpWelcomeBannerProps {
  open: boolean;
  message: string;
  onDismiss: () => void;
}

export const WakeUpWelcomeBanner: React.FC<WakeUpWelcomeBannerProps> = ({
  open,
  message,
  onDismiss,
}) => {
  if (!open) return null;

  return (
    <div className="fixed top-3 inset-x-3 sm:left-auto sm:right-4 sm:max-w-sm z-[130] animate-sheet-up">
      <div className="rounded-2xl bg-[#111B21]/95 backdrop-blur-md border border-[#25D366]/45 shadow-2xl p-3.5 flex items-start gap-3">
        <span className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366] shrink-0">
          <Bell className="w-4.5 h-4.5" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#E9EDEF]">Welcome Back</p>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss wake-up notification"
              className="p-1 rounded-lg text-[#8696A0] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-[#AEBAC1] leading-snug">{message}</p>
        </div>
      </div>
    </div>
  );
};
