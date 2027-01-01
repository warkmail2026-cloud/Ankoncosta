import React from 'react';
import {
  AlertTriangle,
  History,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { AppUpdateState, APP_VERSION } from '../version';
import { BrandLogo } from './BrandLogo';

interface ForceUpdateOverlayProps {
  open: boolean;
  appName: string;
  logoUrl?: string;
  updateState: AppUpdateState;
  isAdmin?: boolean;
  onUpdateNow: () => Promise<void> | void;
  onViewHistory?: () => void;
  onOpenAdminPanel?: () => void;
}

export const ForceUpdateOverlay: React.FC<ForceUpdateOverlayProps> = ({
  open,
  appName,
  logoUrl,
  updateState,
  isAdmin = false,
  onUpdateNow,
  onViewHistory,
  onOpenAdminPanel,
}) => {
  if (!open) return null;

  const stageLabel =
    updateState.updateStage === 'clearing-cache'
      ? 'Refreshing app cache...'
      : updateState.updateStage === 'activating-sw'
        ? 'Activating latest build...'
        : updateState.updateStage === 'reloading'
          ? 'Reloading application...'
          : 'Applying update...';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="force-update-title"
      className="fixed inset-0 z-[98] h-dvh w-full max-w-full overflow-y-auto bg-[#0B141A]/98 backdrop-blur-xl text-[#E9EDEF] flex flex-col items-center justify-center p-5 safe-top safe-bottom-bar safe-x"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-amber-500/35 shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden">
        <div className="h-1 w-full bg-gradient-to-r from-amber-500 via-[#25D366] to-amber-500" />
        <div className="p-6 sm:p-7 space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-[#202C33] border border-[#2A3942] flex items-center justify-center overflow-hidden shrink-0">
              {logoUrl && logoUrl !== '/cwf-logo.svg' ? (
                <BrandLogo size={42} src={logoUrl} alt={appName} />
              ) : (
                <ShieldAlert className="w-7 h-7 text-amber-400" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Required Update</span>
              </div>
              <h2
                id="force-update-title"
                className="text-lg sm:text-xl font-display font-bold text-[#E9EDEF] truncate mt-0.5"
              >
                {updateState.latestTitle || `Update ${appName}`}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] px-3.5 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[#8696A0] font-semibold">
                Your Version
              </p>
              <p className="text-sm font-mono font-bold text-[#E9EDEF] mt-0.5">
                v{APP_VERSION}
              </p>
            </div>
            <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/35 px-3.5 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[#25D366] font-semibold">
                Required Version
              </p>
              <p className="text-sm font-mono font-bold text-[#25D366] mt-0.5">
                v{updateState.latestVersion}
              </p>
              {updateState.minRequiredVersion && updateState.minRequiredVersion !== '1.0.0' && (
                <p className="text-[10px] font-mono text-[#8696A0] mt-0.5">
                  Min: v{updateState.minRequiredVersion}
                </p>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 space-y-2">
            <p className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
              <span>What&apos;s New</span>
            </p>
            {updateState.description && (
              <p className="text-xs text-[#E9EDEF]/90 leading-relaxed break-words">
                {updateState.description}
              </p>
            )}
            <p className="text-xs text-[#8696A0] leading-relaxed whitespace-pre-line break-words">
              {updateState.releaseNotes ||
                'This mandatory update includes critical security, stability, and compatibility improvements. Your account session and messages will remain intact.'}
            </p>
            {updateState.releaseDate && (
              <p className="text-[11px] text-[#8696A0]/80 pt-1">
                Release date: {updateState.releaseDate}
              </p>
            )}
          </div>

          {updateState.error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
              {updateState.error}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={updateState.isUpdating}
              onClick={() => void onUpdateNow()}
              className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-[0.99] disabled:opacity-70"
            >
              {updateState.isUpdating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>{updateState.isUpdating ? stageLabel : 'Update Now'}</span>
            </button>

            {onViewHistory && (
              <button
                type="button"
                disabled={updateState.isUpdating}
                onClick={onViewHistory}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <History className="w-3.5 h-3.5 text-[#8696A0]" />
                <span>View Update History</span>
              </button>
            )}

            {isAdmin && onOpenAdminPanel && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="w-full py-1.5 text-[11px] text-[#8696A0] hover:text-[#25D366] underline underline-offset-2 text-center"
              >
                Admin bypass: Open Admin Dashboard
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
