import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Bell, CheckCircle2, Sparkles, X } from 'lucide-react';

interface MaintenanceCompleteModalProps {
  open: boolean;
  appName: string;
  completedAtMs?: number | null;
  changes: string[];
  onDismiss: () => void;
  onOpenNotifications?: () => void;
}

export const MaintenanceCompleteModal: React.FC<MaintenanceCompleteModalProps> = ({
  open,
  appName,
  completedAtMs,
  changes,
  onDismiss,
  onOpenNotifications,
}) => {
  const cleanChanges = (changes || []).map((c) => c.trim()).filter(Boolean);
  const formattedTime = completedAtMs
    ? new Date(completedAtMs).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="App is back online"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-full max-w-md rounded-3xl bg-[#111B21] border border-[#25D366]/35 p-6 text-[#E9EDEF] shadow-2xl overflow-hidden"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-72 h-40 rounded-full blur-3xl opacity-30 bg-[#25D366]"
            />

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close"
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#1F2C34] hover:bg-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="relative flex flex-col items-center text-center pt-1">
              <div className="w-14 h-14 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366] mb-3.5">
                <CheckCircle2 className="w-8 h-8" />
              </div>

              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#25D366] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{appName} is Back Online</span>
              </p>

              <h2 className="text-xl font-display font-bold text-[#E9EDEF] mt-1.5">
                Maintenance Complete
              </h2>

              <p className="text-sm text-[#AEBAC1] mt-1.5 leading-relaxed">
                Thank you for waiting! All features are active again.
                {formattedTime ? ` Reopened at ${formattedTime}.` : ''}
              </p>
            </div>

            <div className="relative mt-5 rounded-2xl bg-[#0B141A] border border-[#1F2C34] p-4 max-h-56 overflow-y-auto">
              <p className="text-xs font-semibold text-[#E9EDEF] mb-2.5 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[#25D366]" />
                <span>
                  {cleanChanges.length > 0
                    ? `What Admin Changed (${cleanChanges.length})`
                    : 'Status Update'}
                </span>
              </p>

              {cleanChanges.length > 0 ? (
                <ul className="space-y-2">
                  {cleanChanges.map((item, idx) => (
                    <li
                      key={`${item}-${idx}`}
                      className="flex items-start gap-2.5 text-xs text-[#D1D7DB] leading-relaxed"
                    >
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#25D366] shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#8696A0] leading-relaxed">
                  General system maintenance and stability improvements have been applied.
                </p>
              )}
            </div>

            <div className="relative mt-5 flex items-center gap-2.5">
              {onOpenNotifications && (
                <button
                  type="button"
                  onClick={() => {
                    onDismiss();
                    onOpenNotifications();
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Bell className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Notifications</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDismiss}
                className="flex-1 min-h-[44px] rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] transition-colors"
              >
                Got It
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
