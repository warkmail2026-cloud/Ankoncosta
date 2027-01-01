import React from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { CustomPageRecord, DynamicDestinationType } from '../types';
import { DynamicIcon } from './DynamicIcon';

interface CustomPageModalProps {
  page: CustomPageRecord | null;
  onClose: () => void;
  onTriggerAction: (type: DynamicDestinationType, target: string) => void;
}

export const CustomPageModal: React.FC<CustomPageModalProps> = ({
  page,
  onClose,
  onTriggerAction,
}) => {
  if (!page) return null;

  const paragraphs = page.body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] shadow-2xl overflow-hidden animate-sheet-up"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-[#222E35] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] flex items-center justify-center shrink-0">
              <DynamicIcon name={page.iconName} className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                {page.title}
              </h2>
              {page.subtitle && (
                <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                  {page.subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close page"
            className="p-2 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3 text-sm text-slate-700 dark:text-[#E9EDEF] leading-relaxed">
          {paragraphs.length === 0 ? (
            <p className="whitespace-pre-line">{page.body}</p>
          ) : (
            paragraphs.map((para, idx) => (
              <p key={idx} className="whitespace-pre-line">
                {para}
              </p>
            ))
          )}
        </div>

        {page.ctaLabel && page.ctaActionType && (
          <div className="px-5 py-4 border-t border-slate-200 dark:border-[#222E35] flex justify-end shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onTriggerAction(page.ctaActionType!, page.ctaTarget || '');
              }}
              className="px-5 py-2.5 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
            >
              <span>{page.ctaLabel}</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
