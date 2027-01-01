import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronRight,
  Cpu,
  Info,
  Lightbulb,
  Loader2,
  Power,
  PowerOff,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useBackOverlay } from '../contexts/NavigationContext';
import type { AdminGuideLang, SettingGuideEntry } from './adminGuideKnowledge';

const CLOSE_ANIMATION_MS = 170;

export interface GuideLangToggleProps {
  lang: AdminGuideLang;
  onChangeLang: (lang: AdminGuideLang) => void;
  compact?: boolean;
}

export const GuideLangToggle: React.FC<GuideLangToggleProps> = ({
  lang,
  onChangeLang,
  compact = false,
}) => (
  <div
    role="group"
    aria-label="Guide language"
    className={`inline-flex items-center rounded-lg bg-[#0B141A] border border-[#222E35] p-0.5 shrink-0 ${
      compact ? 'h-8' : 'h-9'
    }`}
  >
    <button
      type="button"
      onClick={() => onChangeLang('bn')}
      aria-pressed={lang === 'bn'}
      className={`h-full px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
        lang === 'bn'
          ? 'bg-[#25D366] text-[#0B141A]'
          : 'text-[#8696A0] hover:text-[#E9EDEF]'
      }`}
    >
      বাংলা
    </button>
    <button
      type="button"
      onClick={() => onChangeLang('en')}
      aria-pressed={lang === 'en'}
      className={`h-full px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
        lang === 'en'
          ? 'bg-[#25D366] text-[#0B141A]'
          : 'text-[#8696A0] hover:text-[#E9EDEF]'
      }`}
    >
      EN
    </button>
  </div>
);

export interface AdminSmartGuideModalProps {
  isOpen: boolean;
  entry: SettingGuideEntry | null;
  lang: AdminGuideLang;
  onChangeLang: (lang: AdminGuideLang) => void;
  onClose: () => void;
  icon?: React.ComponentType<{ className?: string }>;
  categoryLabel?: string;
  toggleState?: {
    isOn: boolean;
    toggleable: boolean;
    busy?: boolean;
    disabled?: boolean;
    onToggle: () => void;
  };
  openSectionAction?: {
    label?: string;
    onOpen: () => void;
  };
}

export const AdminSmartGuideModal: React.FC<AdminSmartGuideModalProps> = ({
  isOpen,
  entry,
  lang,
  onChangeLang,
  onClose,
  icon: IconComp,
  categoryLabel,
  toggleState,
  openSectionAction,
}) => {
  const [rendered, setRendered] = useState(isOpen && Boolean(entry));
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const lastEntryRef = useRef<SettingGuideEntry | null>(entry);

  if (entry) {
    lastEntryRef.current = entry;
  }

  const clearTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (isOpen && entry) {
      clearTimer();
      setIsClosing(false);
      setRendered(true);
    } else if (rendered && !isClosing) {
      setIsClosing(true);
      clearTimer();
      closeTimerRef.current = window.setTimeout(() => {
        setRendered(false);
        setIsClosing(false);
        closeTimerRef.current = null;
      }, CLOSE_ANIMATION_MS);
    }
    return () => {
      clearTimer();
    };
  }, [isOpen, entry, rendered, isClosing]);

  const requestClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    clearTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setRendered(false);
      setIsClosing(false);
      closeTimerRef.current = null;
      onClose();
    }, CLOSE_ANIMATION_MS);
  }, [isClosing, onClose]);

  useBackOverlay(isOpen && Boolean(entry), requestClose, 'admin-smart-guide-modal');

  useEffect(() => {
    if (!isOpen || !entry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, entry, requestClose]);

  const active = entry || lastEntryRef.current;
  if (!rendered || !active) return null;

  const isBn = lang === 'bn';
  const warningText = isBn ? active.warningBn : active.warningEn;
  const severityStyles =
    active.severity === 'high'
      ? {
          iconBg: 'bg-amber-500/15 text-amber-400 border border-amber-500/30',
          badgeText: isBn ? 'গুরুত্বপূর্ণ' : 'High Impact',
          badgeClass: 'bg-amber-500/12 text-amber-300 border border-amber-500/30',
        }
      : active.severity === 'medium'
        ? {
            iconBg: 'bg-sky-500/15 text-sky-400 border border-sky-500/30',
            badgeText: isBn ? 'মাঝারি ঝুঁকি' : 'Medium Impact',
            badgeClass: 'bg-sky-500/12 text-sky-300 border border-sky-500/30',
          }
        : {
            iconBg: 'bg-[#25D366]/12 text-[#25D366] border border-[#25D366]/30',
            badgeText: isBn ? 'নিরাপদ' : 'Safe Control',
            badgeClass: 'bg-[#25D366]/12 text-[#25D366] border border-[#25D366]/30',
          };

  const DisplayIcon = IconComp || Info;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="nx-smart-guide-title"
      onClick={requestClose}
      className={`fixed inset-0 z-[1300] bg-black/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        isClosing ? 'nx-guide-backdrop-out' : 'nx-guide-backdrop-in'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-lg max-h-[88dvh] rounded-t-2xl sm:rounded-2xl bg-[#111B21] border-t sm:border border-[#222E35] shadow-2xl flex flex-col overflow-hidden ${
          isClosing ? 'nx-guide-sheet-out' : 'nx-guide-sheet-in'
        }`}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#2A3942]" />
        </div>

        {/* Header */}
        <div className="px-4 pt-3 pb-3 border-b border-[#222E35] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 nx-guide-icon-pop ${severityStyles.iconBg}`}
            >
              <DisplayIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                {categoryLabel && (
                  <span className="text-[11px] font-medium text-[#8696A0] truncate max-w-[160px]">
                    {categoryLabel}
                  </span>
                )}
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md leading-none ${severityStyles.badgeClass}`}
                >
                  {severityStyles.badgeText}
                </span>
              </div>
              <h3
                id="nx-smart-guide-title"
                className="text-[15px] font-display font-bold text-[#E9EDEF] leading-snug break-words"
              >
                {active.title}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <GuideLangToggle lang={lang} onChangeLang={onChangeLang} compact />
            <button
              type="button"
              onClick={requestClose}
              aria-label={isBn ? 'বন্ধ করুন' : 'Close guide'}
              className="w-8 h-8 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[#AEBAC1] hover:text-[#E9EDEF] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body with Staggered Section Transitions */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
          {/* 1. What is this? */}
          <section
            style={{ animationDelay: '30ms' }}
            className="nx-guide-section-in rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#25D366]">
              <BookOpen className="w-3.5 h-3.5" />
              <span>{isBn ? 'সেটিংসটি কী? (সহজ ভাষায়)' : 'What is this setting?'}</span>
            </div>
            <p className="text-[13px] text-[#E9EDEF] leading-relaxed">
              {isBn ? active.whatBn : active.whatEn}
            </p>
          </section>

          {/* 2. How it works */}
          <section
            style={{ animationDelay: '75ms' }}
            className="nx-guide-section-in rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#AEBAC1]">
              <Cpu className="w-3.5 h-3.5 text-[#25D366]" />
              <span>{isBn ? 'কীভাবে কাজ করে' : 'How it works'}</span>
            </div>
            <p className="text-xs text-[#CBD5DC] leading-relaxed">
              {isBn ? active.howItWorksBn : active.howItWorksEn}
            </p>
            {active.sourcePath && (
              <p className="text-[10.5px] font-mono text-[#667781] pt-1 break-all">
                {active.sourcePath}
              </p>
            )}
          </section>

          {/* 3. ON / OFF Effects side-by-side */}
          <section
            style={{ animationDelay: '120ms' }}
            className="nx-guide-section-in grid grid-cols-1 sm:grid-cols-2 gap-2.5"
          >
            <div className="rounded-xl bg-[#25D366]/[0.06] border border-[#25D366]/25 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#25D366]">
                <Power className="w-3.5 h-3.5" />
                <span>{isBn ? 'ON করলে কী হবে' : 'When ON'}</span>
              </div>
              <p className="text-xs text-[#E9EDEF] leading-relaxed">
                {isBn ? active.onEffectBn : active.onEffectEn}
              </p>
            </div>
            <div className="rounded-xl bg-[#19252C]/70 border border-[#2A3942] p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#AEBAC1]">
                <PowerOff className="w-3.5 h-3.5 text-rose-400" />
                <span>{isBn ? 'OFF করলে কী হবে' : 'When OFF'}</span>
              </div>
              <p className="text-xs text-[#CBD5DC] leading-relaxed">
                {isBn ? active.offEffectBn : active.offEffectEn}
              </p>
            </div>
          </section>

          {/* 4. When to use */}
          <section
            style={{ animationDelay: '165ms' }}
            className="nx-guide-section-in rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-1"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#AEBAC1]">
              <Sparkles className="w-3.5 h-3.5 text-[#25D366]" />
              <span>{isBn ? 'কখন ব্যবহার করবেন' : 'When to use'}</span>
            </div>
            <p className="text-xs text-[#CBD5DC] leading-relaxed">
              {isBn ? active.whenToUseBn : active.whenToUseEn}
            </p>
          </section>

          {/* 5. Practical Example */}
          <section
            style={{ animationDelay: '210ms' }}
            className="nx-guide-section-in rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-1"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
              <Lightbulb className="w-3.5 h-3.5" />
              <span>{isBn ? 'সহজ উদাহরণ' : 'Practical example'}</span>
            </div>
            <p className="text-xs text-[#CBD5DC] leading-relaxed">
              {isBn ? active.exampleBn : active.exampleEn}
            </p>
          </section>

          {/* 6. Warning (shown only when risk exists) */}
          {warningText && (
            <section
              style={{ animationDelay: '250ms' }}
              className="nx-guide-section-in rounded-xl bg-amber-500/[0.09] border border-amber-500/35 p-3.5 space-y-1"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'সতর্কবার্তা' : 'Warning'}</span>
              </div>
              <p className="text-xs text-amber-100/90 leading-relaxed">{warningText}</p>
            </section>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[#222E35] bg-[#0F181E] flex flex-wrap items-center justify-between gap-2.5 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {toggleState?.toggleable ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                role="switch"
                aria-checked={toggleState.isOn}
                disabled={toggleState.disabled || toggleState.busy}
                onClick={toggleState.onToggle}
                className={`relative w-11 h-6 rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] disabled:opacity-50 ${
                  toggleState.isOn ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-150 flex items-center justify-center ${
                    toggleState.isOn ? 'translate-x-5' : 'translate-x-0'
                  }`}
                >
                  {toggleState.busy && (
                    <Loader2 className="w-3 h-3 text-[#0B141A] animate-spin" />
                  )}
                </span>
              </button>
              <span className="text-xs font-semibold text-[#E9EDEF]">
                {toggleState.isOn
                  ? isBn
                    ? 'এখন চালু (ON)'
                    : 'Currently ON'
                  : isBn
                    ? 'এখন বন্ধ (OFF)'
                    : 'Currently OFF'}
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-[#667781]">
              {isBn ? 'টিপস: যেকোনো ⓘ আইকনে চাপুন' : 'Tip: Tap any ⓘ icon for help'}
            </span>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {openSectionAction && (
              <button
                type="button"
                onClick={() => {
                  requestClose();
                  openSectionAction.onOpen();
                }}
                className="h-9 px-3.5 rounded-lg bg-[#25D366] hover:bg-[#1FB857] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
              >
                <span>
                  {openSectionAction.label || (isBn ? 'প্যানেল খুলুন' : 'Open Panel')}
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={requestClose}
              className="h-9 px-3.5 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[#E9EDEF] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {isBn ? 'বুঝেছি' : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface SensitiveActionRequest {
  titleBn: string;
  titleEn: string;
  targetLabel: string;
  descriptionBn: string;
  descriptionEn: string;
  warningBn?: string;
  warningEn?: string;
  sourcePath?: string;
  confirmLabelBn?: string;
  confirmLabelEn?: string;
  severity?: 'medium' | 'high';
  onConfirm: () => Promise<void> | void;
}

export interface AdminSensitiveActionModalProps {
  request: SensitiveActionRequest | null;
  lang: AdminGuideLang;
  busy?: boolean;
  onClose: () => void;
}

export const AdminSensitiveActionModal: React.FC<AdminSensitiveActionModalProps> = ({
  request,
  lang,
  busy = false,
  onClose,
}) => {
  const [rendered, setRendered] = useState(Boolean(request));
  const [isClosing, setIsClosing] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const lastRequestRef = useRef<SensitiveActionRequest | null>(request);
  const closeTimerRef = useRef<number | null>(null);

  if (request) {
    lastRequestRef.current = request;
  }

  const clearTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (request) {
      clearTimer();
      setIsClosing(false);
      setRendered(true);
    } else if (rendered && !isClosing) {
      setIsClosing(true);
      clearTimer();
      closeTimerRef.current = window.setTimeout(() => {
        setRendered(false);
        setIsClosing(false);
        closeTimerRef.current = null;
      }, CLOSE_ANIMATION_MS);
    }
    return () => clearTimer();
  }, [request, rendered, isClosing]);

  const effectiveBusy = busy || localBusy;

  const requestClose = useCallback(() => {
    if (effectiveBusy || isClosing) return;
    setIsClosing(true);
    clearTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setRendered(false);
      setIsClosing(false);
      closeTimerRef.current = null;
      onClose();
    }, CLOSE_ANIMATION_MS);
  }, [effectiveBusy, isClosing, onClose]);

  useBackOverlay(Boolean(request), requestClose, 'admin-sensitive-confirm-modal');

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !effectiveBusy) {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request, effectiveBusy, requestClose]);

  const active = request || lastRequestRef.current;
  if (!rendered || !active) return null;

  const isBn = lang === 'bn';
  const isHigh = active.severity !== 'medium';

  const handleConfirm = async () => {
    if (effectiveBusy) return;
    setLocalBusy(true);
    try {
      await active.onConfirm();
      setIsClosing(true);
      clearTimer();
      closeTimerRef.current = window.setTimeout(() => {
        setRendered(false);
        setIsClosing(false);
        closeTimerRef.current = null;
        onClose();
      }, CLOSE_ANIMATION_MS);
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="nx-sensitive-confirm-title"
      onClick={requestClose}
      className={`fixed inset-0 z-[1350] bg-black/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        isClosing ? 'nx-guide-backdrop-out' : 'nx-guide-backdrop-in'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#111B21] border-t sm:border border-[#222E35] shadow-2xl overflow-hidden ${
          isClosing ? 'nx-guide-sheet-out' : 'nx-guide-sheet-in'
        }`}
      >
        <div className="p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 nx-guide-icon-pop ${
                isHigh
                  ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                  : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
              }`}
            >
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3
                id="nx-sensitive-confirm-title"
                className="text-[15px] font-display font-bold text-[#E9EDEF] leading-snug"
              >
                {isBn ? active.titleBn : active.titleEn}
              </h3>
              <p className="text-xs font-medium text-[#25D366] mt-0.5 truncate">
                {active.targetLabel}
              </p>
            </div>
          </div>

          <p className="text-[13px] text-[#CBD5DC] leading-relaxed">
            {isBn ? active.descriptionBn : active.descriptionEn}
          </p>

          {(isBn ? active.warningBn : active.warningEn) && (
            <div className="rounded-xl bg-amber-500/[0.09] border border-amber-500/35 p-3 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-100/90 leading-relaxed">
                {isBn ? active.warningBn : active.warningEn}
              </p>
            </div>
          )}

          {active.sourcePath && (
            <p className="text-[10.5px] font-mono text-[#667781] break-all">
              {active.sourcePath}
            </p>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-[#222E35] bg-[#0F181E] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={effectiveBusy}
            onClick={requestClose}
            className="h-9 px-3.5 rounded-lg bg-[#19252C] hover:bg-[#22323B] text-[#E9EDEF] text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {isBn ? 'বাতিল করুন' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={effectiveBusy}
            onClick={() => void handleConfirm()}
            className={`h-9 px-4 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
              isHigh
                ? 'bg-rose-500 hover:bg-rose-600 text-white'
                : 'bg-amber-500 hover:bg-amber-400 text-[#0B141A]'
            }`}
          >
            {effectiveBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {isBn
                ? active.confirmLabelBn || 'নিশ্চিত করুন'
                : active.confirmLabelEn || 'Confirm'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
