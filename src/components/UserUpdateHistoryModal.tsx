import React, { useEffect } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  History,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { AppUpdateReleaseRecord, UserUpdateReceiptRecord } from '../types';
import { AppUpdateState, APP_VERSION } from '../version';

interface UserUpdateHistoryModalProps {
  open: boolean;
  onClose: () => void;
  releases: AppUpdateReleaseRecord[];
  receipts: Record<string, UserUpdateReceiptRecord>;
  updateState: AppUpdateState;
  onCheckForUpdates: () => Promise<unknown> | void;
  onUpdateNow: () => Promise<void> | void;
  onMarkRead: (release: AppUpdateReleaseRecord) => Promise<void> | void;
  onMarkAllRead: () => Promise<void> | void;
}

export const UserUpdateHistoryModal: React.FC<UserUpdateHistoryModalProps> = ({
  open,
  onClose,
  releases,
  receipts,
  updateState,
  onCheckForUpdates,
  onUpdateNow,
  onMarkRead,
  onMarkAllRead,
}) => {
  useEffect(() => {
    if (!open) return;
    const unread = releases.filter((r) => !receipts[r.id] || receipts[r.id].status === 'delivered');
    if (unread.length > 0) {
      void onMarkAllRead();
    }
  }, [open, releases, receipts, onMarkAllRead]);

  if (!open) return null;

  const unreadCount = releases.filter(
    (r) => !receipts[r.id] || receipts[r.id].status === 'delivered'
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-update-history-title"
      className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#111B21] border border-[#222E35] text-[#E9EDEF] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#111B21] border-b border-[#222E35] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="user-update-history-title"
                className="text-base font-display font-bold truncate"
              >
                App Updates &amp; Release History
              </h2>
              <p className="text-[11px] text-[#8696A0] truncate">
                Running v{APP_VERSION} · Latest v{updateState.latestVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close update history"
            className="min-w-[36px] min-h-[36px] rounded-full hover:bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Update Action Strip */}
        <div className="px-5 py-3.5 bg-[#0B141A] border-b border-[#222E35] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            {updateState.updateAvailable ? (
              <p className="text-xs font-bold text-[#25D366] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Update ready: v{updateState.latestVersion}</span>
              </p>
            ) : (
              <p className="text-xs font-medium text-[#E9EDEF] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                <span>
                  {updateState.checkResultMessage || `You are running v${APP_VERSION}`}
                </span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-medium flex items-center gap-1"
              >
                <CheckCheck className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Mark Read</span>
              </button>
            )}

            {updateState.updateAvailable ? (
              <button
                type="button"
                disabled={updateState.isUpdating}
                onClick={() => void onUpdateNow()}
                className="px-3.5 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                {updateState.isUpdating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{updateState.isUpdating ? 'Updating...' : 'Update Now'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={updateState.isChecking}
                onClick={() => void onCheckForUpdates()}
                className="px-3.5 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#25D366] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${updateState.isChecking ? 'animate-spin' : ''}`}
                />
                <span>{updateState.isChecking ? 'Checking...' : 'Check Now'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Releases List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3 custom-scrollbar">
          {releases.length === 0 ? (
            <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-6 text-center space-y-2">
              <Bell className="w-7 h-7 text-[#8696A0] mx-auto" />
              <p className="text-sm font-semibold text-[#E9EDEF]">No release announcements yet</p>
              <p className="text-xs text-[#8696A0]">
                Published app updates, version changelogs, and update notifications will appear here.
              </p>
            </div>
          ) : (
            releases.map((rel) => {
              const receipt = receipts[rel.id];
              const isUnread = !receipt || receipt.status === 'delivered';
              const isUpdated = receipt?.status === 'updated';

              return (
                <div
                  key={rel.id}
                  onClick={() => {
                    if (isUnread) void onMarkRead(rel);
                  }}
                  className={`rounded-2xl border p-4 space-y-2 transition-colors ${
                    isUnread
                      ? 'bg-[#25D366]/8 border-[#25D366]/35'
                      : 'bg-[#0B141A] border-[#222E35]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 border border-[#25D366]/30 text-[11px] font-mono font-bold text-[#25D366]">
                        v{rel.version}
                      </span>
                      <h3 className="text-sm font-bold text-[#E9EDEF] truncate">{rel.title}</h3>
                      {rel.forceUpdate && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-semibold inline-flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3" />
                          <span>Required</span>
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[#8696A0] shrink-0">
                      {rel.releaseDate ||
                        new Date(rel.publishedAtMs).toLocaleDateString()}
                    </span>
                  </div>

                  {rel.description && (
                    <p className="text-xs text-[#E9EDEF]/90 leading-relaxed break-words">
                      {rel.description}
                    </p>
                  )}

                  {rel.releaseNotes && (
                    <div className="rounded-xl bg-[#111B21] border border-[#222E35] px-3 py-2 text-xs text-[#B7C4CC] whitespace-pre-line break-words">
                      {rel.releaseNotes}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1 text-[11px] text-[#8696A0]">
                    <span>
                      Published {new Date(rel.publishedAtMs).toLocaleString()}
                    </span>
                    <span
                      className={
                        isUpdated
                          ? 'text-[#25D366] font-semibold'
                          : isUnread
                            ? 'text-amber-300 font-semibold'
                            : 'text-[#8696A0]'
                      }
                    >
                      {isUpdated ? 'Updated' : isUnread ? 'New notification' : 'Seen'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
