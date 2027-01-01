import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { AppUpdateState } from '../version';

interface UpdateNotificationBannerProps {
  updateState: AppUpdateState;
  hasBottomNav?: boolean;
  hasActiveCall?: boolean;
  onUpdateNow: () => Promise<void> | void;
  onDismiss: () => void;
  onViewHistory?: () => void;
}

export const UpdateNotificationBanner: React.FC<UpdateNotificationBannerProps> = ({
  updateState,
  hasBottomNav = false,
  hasActiveCall = false,
  onUpdateNow,
  onDismiss,
  onViewHistory,
}) => {
  const [idleCountdown, setIdleCountdown] = useState<number | null>(null);

  const shouldShow =
    updateState.updateAvailable && (!updateState.dismissed || updateState.mandatory);

  // Optional smooth auto-update countdown when enabled by admin policy and user is not in a call
  useEffect(() => {
    if (
      !shouldShow ||
      !updateState.autoApplyWhenIdle ||
      updateState.isUpdating ||
      hasActiveCall
    ) {
      setIdleCountdown(null);
      return;
    }

    let remaining = 6;
    setIdleCountdown(remaining);

    const resetTimer = () => {
      remaining = 8;
      setIdleCountdown(remaining);
    };

    window.addEventListener('keydown', resetTimer);
    window.addEventListener('pointerdown', resetTimer);

    const interval = window.setInterval(() => {
      remaining -= 1;
      setIdleCountdown(Math.max(0, remaining));
      if (remaining <= 0) {
        window.clearInterval(interval);
        void onUpdateNow();
      }
    }, 1000);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('pointerdown', resetTimer);
    };
  }, [
    shouldShow,
    updateState.autoApplyWhenIdle,
    updateState.isUpdating,
    hasActiveCall,
    onUpdateNow,
  ]);

  if (!shouldShow) return null;

  const bottomPositionClass = hasBottomNav
    ? 'bottom-[calc(72px+env(safe-area-inset-bottom,0px))]'
    : 'bottom-[max(14px,env(safe-area-inset-bottom,0px))]';

  const statusLabel = updateState.isUpdating
    ? updateState.updateStage === 'clearing-cache'
      ? 'Refreshing app cache...'
      : updateState.updateStage === 'activating-sw'
        ? 'Activating latest build...'
        : 'Reloading app...'
    : updateState.description || updateState.releaseNotes
      ? updateState.description || updateState.releaseNotes
      : idleCountdown !== null
        ? `Applying latest version automatically in ${idleCountdown}s...`
        : 'A newer version with the latest fixes and improvements is ready.';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed ${bottomPositionClass} left-1/2 -translate-x-1/2 z-[88] w-[calc(100%-24px)] max-w-md safe-x animate-install-pop`}
    >
      <div className="rounded-2xl bg-[#111B21]/95 dark:bg-[#111B21]/95 backdrop-blur-xl border border-[#25D366]/45 shadow-[0_18px_48px_rgba(0,0,0,0.55)] overflow-hidden">
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#25D366] to-transparent" />
        <div className="p-3.5 sm:px-4 sm:py-3.5 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center shrink-0 text-[#25D366]">
            {updateState.isUpdating ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Sparkles className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-display font-bold text-[#E9EDEF] leading-tight">
                {updateState.isUpdating
                  ? 'Updating App...'
                  : updateState.latestTitle || 'Update Available'}
              </p>
              <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 border border-[#25D366]/30 text-[10px] font-mono font-bold text-[#25D366]">
                v{updateState.latestVersion}
              </span>
            </div>

            <p className="text-xs text-[#B7C4CC] mt-1 leading-relaxed break-words">
              {statusLabel}
            </p>

            {updateState.error && (
              <p className="text-[11px] text-rose-400 mt-1 break-words">
                {updateState.error}
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={updateState.isUpdating}
                onClick={() => void onUpdateNow()}
                className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 shadow-md transition-transform active:scale-[0.98] disabled:opacity-70"
              >
                {updateState.isUpdating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{updateState.isUpdating ? 'Updating...' : 'Update Now'}</span>
              </button>

              {onViewHistory && !updateState.isUpdating && (
                <button
                  type="button"
                  onClick={onViewHistory}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-medium transition-colors"
                >
                  Release Notes
                </button>
              )}

              {!updateState.mandatory && !updateState.isUpdating && (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-medium transition-colors"
                >
                  Later
                </button>
              )}
            </div>
          </div>

          {!updateState.mandatory && !updateState.isUpdating && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss update notification"
              className="p-1.5 rounded-full text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#202C33] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
