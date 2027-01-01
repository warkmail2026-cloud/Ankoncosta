import React from 'react';
import { Coffee, Clock, ShieldCheck, Sparkles, Timer, X } from 'lucide-react';
import { formatDurationShort, formatMinutesLabel } from '../services/screenTimeService';

interface ScreenTimeWarningBannerProps {
  open: boolean;
  remainingSeconds: number;
  message: string;
  isIntervalBreak?: boolean;
  autoLogoutEnabled?: boolean;
  onDismiss: () => void;
  onOpenSettings?: () => void;
}

export const ScreenTimeWarningBanner: React.FC<ScreenTimeWarningBannerProps> = ({
  open,
  remainingSeconds,
  message,
  isIntervalBreak,
  onDismiss,
  onOpenSettings,
}) => {
  if (!open) return null;

  return (
    <div className="fixed top-3 inset-x-3 sm:left-auto sm:right-4 sm:max-w-sm z-[120] animate-sheet-up">
      <div className="rounded-2xl bg-[#111B21]/95 backdrop-blur-md border border-[#25D366]/45 shadow-2xl p-3.5 flex items-start gap-3">
        <span className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366] shrink-0">
          {isIntervalBreak ? <Coffee className="w-4.5 h-4.5" /> : <Timer className="w-4.5 h-4.5" />}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#E9EDEF]">
              {isIntervalBreak
                ? 'Mindful Break Reminder'
                : `${formatDurationShort(remainingSeconds)} left in daily goal`}
            </p>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss break reminder"
              className="p-1 rounded-lg text-[#8696A0] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-[#AEBAC1] leading-snug">
            {isIntervalBreak
              ? 'Stretch your shoulders, blink gently, and sip some water.'
              : message}
          </p>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10.5px] font-medium text-[#25D366]">
              Gentle reminder · Stay signed in
            </span>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-[11px] font-semibold text-[#25D366] hover:underline"
              >
                Screen Time
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface ScreenTimeExpiredOverlayProps {
  open: boolean;
  appName: string;
  logoUrl?: string;
  title: string;
  message: string;
  usedSeconds: number;
  limitMinutes: number;
  autoLogoutCountdownSec?: number;
  isMandatory?: boolean;
  onLogoutNow?: () => void;
  onContinueIfAllowed?: () => void;
  onOpenSettings?: () => void;
}

export const ScreenTimeExpiredOverlay: React.FC<ScreenTimeExpiredOverlayProps> = ({
  open,
  appName,
  logoUrl,
  title,
  message,
  usedSeconds,
  limitMinutes,
  isMandatory,
  onLogoutNow,
  onContinueIfAllowed,
  onOpenSettings,
}) => {
  if (!open) return null;

  const handleDismiss = onContinueIfAllowed || onLogoutNow;

  return (
    <div
      className="fixed inset-0 z-[260] bg-[#0B141A]/94 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Daily Screen Time Break Reminder"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-[#22303A] shadow-2xl overflow-hidden text-center p-6 sm:p-7 space-y-5">
        <div className="flex flex-col items-center gap-3">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={appName}
              className="w-12 h-12 rounded-2xl object-cover border border-[#25D366]/35"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-[#25D366]/12 border border-[#25D366]/35 flex items-center justify-center text-[#25D366]">
              <Coffee className="w-8 h-8" />
            </div>
          )}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#25D366]">
              {appName} · Healthy Break
            </p>
            <h2 className="text-xl font-bold text-[#E9EDEF] mt-1">
              {title || 'Time for a Healthy Break'}
            </h2>
          </div>
        </div>

        <p className="text-sm text-[#AEBAC1] leading-relaxed">{message}</p>

        {/* Daily Summary Strip */}
        <div className="grid grid-cols-2 gap-2.5 text-left">
          <div className="rounded-2xl bg-[#182229] border border-[#22303A] p-3.5">
            <p className="text-[11px] text-[#8696A0] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Used Today</span>
            </p>
            <p className="text-base font-bold text-[#E9EDEF] tabular-nums mt-1">
              {formatDurationShort(usedSeconds)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#182229] border border-[#22303A] p-3.5">
            <p className="text-[11px] text-[#8696A0] flex items-center gap-1.5">
              <Timer className="w-3.5 h-3.5 text-amber-300" />
              <span>{isMandatory ? 'Daily Goal (Admin)' : 'Daily Goal'}</span>
            </p>
            <p className="text-base font-bold text-[#E9EDEF] tabular-nums mt-1">
              {formatMinutesLabel(limitMinutes)}
            </p>
          </div>
        </div>

        {/* Non-destructive assurance bar */}
        <div className="rounded-2xl bg-[#25D366]/10 border border-[#25D366]/25 px-3.5 py-2.5 text-[11.5px] text-emerald-200 flex items-center justify-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#25D366] shrink-0" />
          <span>
            You stay signed in and all chats &amp; data remain safe. Dismiss anytime to continue.
          </span>
        </div>

        <div className="space-y-2 pt-1">
          {handleDismiss && (
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full min-h-[46px] rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              <span>Dismiss &amp; Continue Using App</span>
            </button>
          )}

          {onOpenSettings && (
            <button
              type="button"
              onClick={() => {
                handleDismiss?.();
                onOpenSettings();
              }}
              className="w-full min-h-[42px] rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#AEBAC1] transition-colors"
            >
              Adjust Screen Time &amp; Break Limit
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
