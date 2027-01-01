import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Clock, Hourglass, LogOut, RefreshCw, Shield } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { AppControlMode } from '../services/quotaGuardService';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_MAINTENANCE_TITLE,
  formatCountdownParts,
} from '../utils/maintenanceHelpers';

interface MaintenanceOverlayProps {
  open: boolean;
  appName: string;
  logoUrl?: string;
  mode?: AppControlMode;
  title: string;
  subheadline?: string;
  message: string;
  windowLabel?: string;
  timerEnabled?: boolean;
  startedAtMs?: number | null;
  endTimeMs?: number | null;
  autoResume?: boolean;
  previewMode?: boolean;
  checkingStatus?: boolean;
  onTimerExpired?: () => void;
  onRefreshStatus?: () => void;
  onAdminLogin?: () => void;
  isAdminBypassAvailable?: boolean;
  onAdminEnterApp?: () => void;
  onLogout?: () => void;
}

export const MaintenanceOverlay: React.FC<MaintenanceOverlayProps> = ({
  open,
  appName,
  logoUrl,
  mode = 'technical',
  title,
  subheadline,
  message,
  windowLabel,
  timerEnabled = false,
  startedAtMs = null,
  endTimeMs = null,
  autoResume = true,
  previewMode = false,
  checkingStatus = false,
  onTimerExpired,
  onRefreshStatus,
  onAdminLogin,
  isAdminBypassAvailable = false,
  onAdminEnterApp,
  onLogout,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [restarting, setRestarting] = useState(false);
  const expiredTriggeredRef = useRef(false);

  const hasValidTimer = Boolean(
    timerEnabled && typeof endTimeMs === 'number' && Number.isFinite(endTimeMs) && endTimeMs > 0
  );

  useEffect(() => {
    if (!open || !hasValidTimer) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, hasValidTimer, endTimeMs]);

  useEffect(() => {
    // Reset guard when admin sets a new future end time
    if (hasValidTimer && endTimeMs && Date.now() < endTimeMs) {
      expiredTriggeredRef.current = false;
      setRestarting(false);
    }
  }, [hasValidTimer, endTimeMs]);

  const remainingMs = hasValidTimer && endTimeMs ? endTimeMs - nowMs : 0;
  const countdown = hasValidTimer ? formatCountdownParts(remainingMs) : null;

  useEffect(() => {
    if (!open || previewMode || !hasValidTimer || !autoResume || !countdown?.expired) return;
    if (expiredTriggeredRef.current) return;
    expiredTriggeredRef.current = true;
    setRestarting(true);
    const timeoutId = window.setTimeout(() => {
      onTimerExpired?.();
    }, 1350);
    return () => window.clearTimeout(timeoutId);
  }, [open, previewMode, hasValidTimer, autoResume, countdown?.expired, onTimerExpired]);

  if (!open) return null;

  const isQuotaMode = mode === 'quota_exhausted';
  const isEmergencyMode = mode === 'emergency';

  const modeLabel = isQuotaMode
    ? 'Daily Service Capacity Guard'
    : isEmergencyMode
      ? 'Emergency Maintenance Protection'
      : 'Maintenance Mode';

  const defaultHeadline = isQuotaMode
    ? 'YOUR DAILY LIMIT IS OVER'
    : isEmergencyMode
      ? 'SERVICE TEMPORARILY PAUSED'
      : DEFAULT_MAINTENANCE_TITLE;

  const defaultSubheadline = isQuotaMode ? 'SEE YOU TOMORROW!' : '';

  const defaultMessage = isQuotaMode
    ? 'NEXUS CHAT PRO has temporarily reached its daily service limit.\nOur system is protecting your data and services.\nPlease come back tomorrow.'
    : isEmergencyMode
      ? 'Our independent safety guard has temporarily paused features to preserve your data and stability.'
      : DEFAULT_MAINTENANCE_MESSAGE;

  const progressPct = (() => {
    if (!hasValidTimer || !endTimeMs) return 0;
    if (remainingMs <= 0) return 100;
    if (startedAtMs && endTimeMs > startedAtMs) {
      const total = endTimeMs - startedAtMs;
      const elapsed = Math.max(0, nowMs - startedAtMs);
      return Math.min(100, Math.max(2, Math.round((elapsed / total) * 100)));
    }
    return 50;
  })();

  const estimatedReopenText =
    hasValidTimer && endTimeMs
      ? new Date(endTimeMs).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : '';

  const digitUnits = countdown
    ? [
        ...(countdown.daysNum > 0 ? [{ label: 'DAYS', value: countdown.days }] : []),
        { label: 'HOURS', value: countdown.hours },
        { label: 'MIN', value: countdown.minutes },
        { label: 'SEC', value: countdown.seconds },
      ]
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || defaultHeadline}
      className="fixed inset-0 z-[120] bg-[#0B141A] text-[#E9EDEF] flex items-center justify-center p-4 sm:p-6 overflow-y-auto safe-top safe-bottom-bar"
    >
      {/* Ambient radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-70"
        style={{
          background: restarting
            ? 'radial-gradient(circle at 50% 22%, rgba(37,211,102,0.20), transparent 58%)'
            : isEmergencyMode
              ? 'radial-gradient(circle at 50% 18%, rgba(244,63,94,0.14), transparent 55%)'
              : 'radial-gradient(circle at 50% 18%, rgba(245,158,11,0.13), transparent 56%)',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-md rounded-3xl bg-[#111B21]/95 backdrop-blur-md border border-[#1F2C34] p-6 sm:p-8 text-center shadow-2xl"
      >
        {/* Top Brand + Animated Shield / Hourglass */}
        <div className="flex flex-col items-center justify-center gap-3 pb-5 border-b border-[#1F2C34]">
          <div className="flex items-center gap-3">
            <BrandLogo size={42} src={logoUrl} alt={appName} />
            <motion.div
              animate={restarting ? { scale: [1, 1.08, 1] } : { scale: [1, 1.04, 1] }}
              transition={{ duration: restarting ? 0.9 : 3, repeat: Infinity, ease: 'easeInOut' }}
              className={`w-11 h-11 rounded-2xl bg-[#0B141A] border flex items-center justify-center ${
                restarting
                  ? 'border-[#25D366]/50 text-[#25D366]'
                  : isEmergencyMode
                    ? 'border-rose-500/40 text-rose-400'
                    : hasValidTimer
                      ? 'border-amber-500/40 text-amber-400'
                      : 'border-[#25D366]/35 text-[#25D366]'
              }`}
            >
              {restarting ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : hasValidTimer ? (
                <motion.div
                  animate={{ rotate: [0, 180, 180, 360] }}
                  transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
                >
                  <Hourglass className="w-5 h-5" />
                </motion.div>
              ) : (
                <svg viewBox="0 0 36 36" className="w-6 h-6" fill="none" aria-hidden="true">
                  <path
                    d="M18 3L6 8.2V17.4C6 25.1 11.1 31.8 18 33.8C24.9 31.8 30 25.1 30 17.4V8.2L18 3Z"
                    stroke={isEmergencyMode ? '#FB7185' : '#F59E0B'}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    fill={isEmergencyMode ? 'rgba(244,63,94,0.08)' : 'rgba(245,158,11,0.08)'}
                  />
                  <path
                    d="M12.5 18.2L16.1 21.8L23.5 14.4"
                    stroke={isEmergencyMode ? '#FB7185' : '#25D366'}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </motion.div>
          </div>

          <div className="text-[11px] font-medium tracking-wide text-[#8696A0] flex items-center justify-center gap-2">
            <span className="text-[#25D366] font-semibold">{appName}</span>
            <span aria-hidden="true">·</span>
            <span className={restarting ? 'text-[#25D366]' : 'text-amber-400/90'}>
              {restarting ? 'Back Online' : modeLabel}
            </span>
          </div>
        </div>

        {/* Core Message / Restarting State */}
        {restarting ? (
          <div className="py-8 space-y-3">
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-[#25D366]">
              Maintenance Complete!
            </h1>
            <p className="text-sm text-[#D1D7DB] leading-relaxed">
              The timer has ended. Restarting the app automatically and opening your updates...
            </p>
            <div className="pt-2 flex items-center justify-center gap-2 text-xs font-medium text-[#8696A0]">
              <RefreshCw className="w-4 h-4 animate-spin text-[#25D366]" />
              <span>Restarting app...</span>
            </div>
          </div>
        ) : (
          <div className="py-5 space-y-3">
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-[#E9EDEF]">
              {title || defaultHeadline}
            </h1>
            {(subheadline || defaultSubheadline) && (
              <p className="text-sm font-display font-semibold tracking-wider text-[#25D366]">
                {subheadline || defaultSubheadline}
              </p>
            )}
            <p className="text-sm text-[#D1D7DB] leading-relaxed whitespace-pre-line pt-0.5">
              {message?.trim() ? message : defaultMessage}
            </p>

            {/* Live Countdown Timer Block */}
            {hasValidTimer && countdown && (
              <div className="mt-4 rounded-2xl bg-[#0B141A] border border-amber-500/25 p-4 space-y-3">
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-400">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {countdown.expired ? 'Finishing maintenance...' : 'App Reopens In'}
                  </span>
                </div>

                <div className="flex items-center justify-center gap-2">
                  {digitUnits.map((unit, idx) => (
                    <React.Fragment key={unit.label}>
                      <div className="min-w-[56px] sm:min-w-[62px] rounded-xl bg-[#111B21] border border-[#222E35] py-2.5 px-2">
                        <div className="text-2xl sm:text-[26px] font-mono font-bold tabular-nums text-[#E9EDEF] leading-none">
                          {unit.value}
                        </div>
                        <div className="text-[9px] font-semibold tracking-[0.14em] text-[#8696A0] mt-1.5">
                          {unit.label}
                        </div>
                      </div>
                      {idx < digitUnits.length - 1 && (
                        <span className="text-lg font-mono font-bold text-amber-400/70 pb-3">:</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>

                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="w-full h-1.5 rounded-full bg-[#1F2C34] overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 via-amber-400 to-[#25D366]"
                      initial={false}
                      animate={{ width: `${progressPct}%` }}
                      transition={{ duration: 0.6, ease: 'easeOut' }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#8696A0] px-0.5">
                    <span>
                      {autoResume
                        ? 'Auto-restarts when timer ends'
                        : 'Waiting for Admin to reopen'}
                    </span>
                    {estimatedReopenText && (
                      <span className="font-mono text-[#AEBAC1]">{estimatedReopenText}</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {windowLabel && !hasValidTimer && (
              <p className="text-xs font-mono tabular-nums text-amber-400/90 pt-1">
                Estimated Window · {windowLabel}
              </p>
            )}
          </div>
        )}

        {/* Actions */}
        {!restarting && (
          <div className="space-y-3 pt-3 border-t border-[#1F2C34]">
            {isAdminBypassAvailable && onAdminEnterApp && (
              <div className="rounded-2xl bg-[#25D366]/10 border border-[#25D366]/35 p-3 space-y-2.5 text-left">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[#25D366]">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span>Admin Account — Maintenance lock active for regular users</span>
                </div>
                <button
                  type="button"
                  onClick={onAdminEnterApp}
                  className="w-full min-h-[42px] rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] active:scale-[0.99] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-2 transition-all"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Enter App (Admin Bypass)</span>
                </button>
              </div>
            )}

            {onRefreshStatus && (
              <button
                type="button"
                onClick={onRefreshStatus}
                disabled={checkingStatus}
                className={`w-full min-h-[44px] rounded-2xl active:scale-[0.99] disabled:opacity-60 text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                  isAdminBypassAvailable
                    ? 'bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[#E9EDEF]'
                    : 'bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A]'
                }`}
              >
                <RefreshCw className={`w-4 h-4 ${checkingStatus ? 'animate-spin' : ''}`} />
                <span>{checkingStatus ? 'Checking Status...' : 'Check Status'}</span>
              </button>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {onAdminLogin && (
                <button
                  type="button"
                  onClick={onAdminLogin}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-[#E9EDEF] flex items-center gap-2 transition-colors"
                >
                  <Shield className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>{isAdminBypassAvailable ? 'Open Admin Panel' : 'Admin Access'}</span>
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#1F2C34] text-xs font-medium text-rose-400 flex items-center gap-2 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Log Out</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-[#667781] pt-1">
              Only Admins can access the app during maintenance. Your data stays completely safe.
            </p>
          </div>
        )}
      </motion.div>
    </div>
  );
};
