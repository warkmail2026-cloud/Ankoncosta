import React, { useState, useEffect } from 'react';
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

interface FloatingBackToTopProps {
  scrollContainerRef: React.RefObject<HTMLElement | null>;
  watchKey?: unknown;
  bottomOffsetClass?: string;
}

export const FloatingBackToTop: React.FC<FloatingBackToTopProps> = ({
  scrollContainerRef,
  watchKey,
  bottomOffsetClass = 'bottom-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom,0px)))] right-4',
}) => {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      setShow(el.scrollTop > 300);
    };
    el.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => {
      el.removeEventListener('scroll', handleScroll);
    };
  }, [scrollContainerRef, watchKey]);

  if (!show) return null;

  return (
    <button
      type="button"
      onClick={() => {
        const el = scrollContainerRef.current;
        if (el && typeof el.scrollTo === 'function') {
          try {
            el.scrollTo({ top: 0, behavior: 'smooth' });
          } catch {
            el.scrollTop = 0;
          }
        } else if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }}
      className={`absolute z-30 w-10 h-10 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 ${bottomOffsetClass}`}
      title="Back to Top"
      aria-label="Back to top"
    >
      <ChevronUp className="w-5 h-5" />
    </button>
  );
};

export interface CollapsibleSectionProps {
  id?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  badge?: React.ReactNode;
  variant?: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  headerClassName?: string;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  subtitle,
  icon,
  defaultOpen = true,
  forceOpen = false,
  badge,
  headerAction,
  children,
  className = '',
  headerClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const effectiveOpen = forceOpen || isOpen;

  return (
    <div id={id} className={`rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] overflow-x-clip shadow-sm ${className}`}>
      <div className={`w-full px-3 sm:px-4 py-3 sm:py-3.5 flex items-center justify-between gap-2.5 sm:gap-3 text-left transition-colors bg-white dark:bg-[#111B21] ${headerClassName}`}>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex-1 flex items-center gap-3 min-w-0 text-left hover:opacity-90"
        >
          {icon && <span className="shrink-0 text-emerald-600 dark:text-[#25D366]">{icon}</span>}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
              {title}
            </div>
            {subtitle && (
              <div className="text-xs text-slate-500 dark:text-[#8696A0] truncate mt-0.5">
                {subtitle}
              </div>
            )}
          </div>
          {badge}
        </button>
        <div className="flex items-center gap-2 shrink-0">
          {headerAction}
          {!forceOpen && (
            <button
              type="button"
              onClick={() => setIsOpen((prev) => !prev)}
              className="p-1 rounded-lg text-slate-400 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#222E35]"
              aria-label="Toggle section"
            >
              {effectiveOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>
      {effectiveOpen && <div className="p-2.5 sm:p-4 border-t border-slate-100 dark:border-[#222E35] space-y-3">{children}</div>}
    </div>
  );
};

export interface SimplePaginationBarProps {
  currentPage?: number;
  page?: number;
  pageSize?: number;
  totalItems?: number;
  totalPages?: number;
  onPageChange: (page: number) => void;
  itemCountLabel?: string;
  itemLabel?: string;
}

export const SimplePaginationBar: React.FC<SimplePaginationBarProps> = ({
  currentPage,
  page,
  pageSize = 20,
  totalItems = 0,
  totalPages: explicitTotalPages,
  onPageChange,
  itemCountLabel,
  itemLabel,
}) => {
  const current = currentPage ?? page ?? 1;
  const total = explicitTotalPages ?? (totalItems > 0 ? Math.ceil(totalItems / pageSize) : 1);
  if (total <= 1) return null;

  return (
    <div className="flex items-center justify-between px-2 py-3 text-xs text-slate-500 dark:text-[#8696A0]">
      <div>{itemCountLabel || itemLabel}</div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-[#222E35] disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-[#222E35]"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="font-medium text-slate-700 dark:text-[#E9EDEF]">
          Page {current} of {total}
        </span>
        <button
          type="button"
          disabled={current >= total}
          onClick={() => onPageChange(current + 1)}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-[#222E35] disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-[#222E35]"
          aria-label="Next page"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export interface StickySubNavProps {
  tabs: Array<{ id: string; label: string; icon?: React.ReactNode; badge?: number | string }>;
  activeTab?: string;
  activeId?: string;
  onTabChange?: (id: string) => void;
  onSelect?: (id: string) => void;
  className?: string;
}

export const StickySubNav: React.FC<StickySubNavProps> = ({
  tabs,
  activeTab,
  activeId,
  onTabChange,
  onSelect,
  className = '',
}) => {
  const currentActive = activeTab || activeId || tabs[0]?.id;
  const handleSelect = (id: string) => {
    if (onTabChange) onTabChange(id);
    if (onSelect) onSelect(id);
  };

  return (
    <div className={`sticky top-0 z-20 bg-white/95 dark:bg-[#111B21]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#222E35] px-3 sm:px-4 py-2 flex items-center gap-1.5 sm:gap-2 overflow-x-auto touch-pan-x no-scrollbar ${className}`}>
      {tabs.map((tab) => {
        const isActive = tab.id === currentActive;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => handleSelect(tab.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 inline-flex items-center gap-2 transition-all ${
              isActive
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-[#222E35] text-slate-700 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${isActive ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-[#111B21] text-slate-600 dark:text-[#8696A0]'}`}>
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
