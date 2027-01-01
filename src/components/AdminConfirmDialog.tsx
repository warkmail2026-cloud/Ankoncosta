import React, { useEffect } from 'react';
import { AlertTriangle, Loader2, ShieldAlert, X } from 'lucide-react';

export interface AdminConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const AdminConfirmDialog: React.FC<AdminConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const toneStyles =
    tone === 'danger'
      ? {
          iconWrap: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
          confirmBtn: 'bg-rose-500 hover:bg-rose-600 text-white',
          Icon: ShieldAlert,
        }
      : tone === 'warning'
        ? {
            iconWrap: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
            confirmBtn: 'bg-amber-500 hover:bg-amber-400 text-[#0B141A]',
            Icon: AlertTriangle,
          }
        : {
            iconWrap: 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/30',
            confirmBtn: 'bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A]',
            Icon: ShieldAlert,
          };

  const Icon = toneStyles.Icon;

  return (
    <div
      className="fixed inset-0 z-[1300] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm nx-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#222E35] shadow-2xl p-5 space-y-4 nx-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${toneStyles.iconWrap}`}
            >
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <h3 id="admin-confirm-title" className="text-sm font-display font-bold text-[#E9EDEF]">
                {title}
              </h3>
              <p className="text-xs text-[#8696A0] mt-1 leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close confirmation"
            className="p-1.5 rounded-lg text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#202C33] disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#222E35]">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] disabled:opacity-40"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 ${toneStyles.confirmBtn}`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{busy ? 'Processing...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
