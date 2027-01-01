import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronRight,
  Clock,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { AdminSectionId, DiscoveredOptionItem } from '../types';
import type { AdminNavPanelItem, MergedAdminCategory } from './AdminCategoryBoxDashboard';
import {
  expandSmartSearchTokens,
  getGuideForAdminSection,
  getGuideForLiveOption,
  scoreGuideSearch,
} from './adminGuideKnowledge';

interface SearchResultItem {
  id: string;
  kind: 'category' | 'panel' | 'option';
  title: string;
  parentCategoryTitle: string;
  parentCategoryId: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  statusText?: string;
  statusTone?: string;
  badgeCount?: number;
  targetSection?: AdminSectionId;
  score: number;
}

interface RecentEntry {
  id: string;
  title: string;
  parentCategoryTitle: string;
  targetSection?: AdminSectionId;
  parentCategoryId: string;
}

interface NexusUniversalAdminSearchProps {
  categories: MergedAdminCategory[];
  navItems: AdminNavPanelItem[];
  allOptions: DiscoveredOptionItem[];
  pendingBySection?: Partial<Record<AdminSectionId, number>>;
  onOpenSection: (sectionId: AdminSectionId, fromCategoryId?: string) => void;
  onOpenCategory: (categoryId: string) => void;
  onAskAi?: (initialQuery: string) => void;
}

const RECENTS_KEY = 'nx_admin_recent_settings_v1';
const QUICK_SUGGESTIONS = [
  'Animation',
  'Payment',
  'Logo',
  'Firebase',
  'Notification',
  'Bank Card',
  'Pet Store',
  'Security',
  'Quota Guard',
  'Motion Studio',
];

function readRecents(): RecentEntry[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecent(entry: RecentEntry): void {
  try {
    const prev = readRecents().filter((x) => x.id !== entry.id);
    const next = [entry, ...prev].slice(0, 6);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'ig'));
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        className="rounded bg-[#25D366]/25 px-0.5 text-[#25D366]"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const NexusUniversalAdminSearch: React.FC<NexusUniversalAdminSearchProps> = ({
  categories,
  navItems,
  allOptions,
  pendingBySection = {},
  onOpenSection,
  onOpenCategory,
  onAskAi,
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recents, setRecents] = useState<RecentEntry[]>(() => readRecents());
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  // Global shortcut: Ctrl/Cmd+K focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const panelLookup = useMemo(() => {
    const map = new Map<AdminSectionId, AdminNavPanelItem>();
    for (const item of navItems) map.set(item.id, item);
    return map;
  }, [navItems]);

  const results = useMemo<SearchResultItem[]>(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const lower = trimmed.toLowerCase();
    const smartTokens = expandSmartSearchTokens(trimmed);
    const hits: SearchResultItem[] = [];

    // 1. Categories
    for (const cat of categories) {
      const hay = `${cat.title} ${cat.shortTitle} ${cat.description}`.toLowerCase();
      let score = 0;
      if (cat.title.toLowerCase().includes(lower)) score += 90;
      if (hay.includes(lower)) score += 45;
      for (const t of smartTokens) {
        if (hay.includes(t)) score += 20;
      }
      if (score > 0) {
        hits.push({
          id: `cat_${cat.id}`,
          kind: 'category',
          title: cat.title,
          parentCategoryTitle: 'Main Category',
          parentCategoryId: cat.id,
          description: cat.description,
          icon: cat.icon || Sparkles,
          statusText: `${cat.totalOptionCount} settings`,
          statusTone: 'text-[#8696A0]',
          badgeCount: cat.alertCount > 0 ? cat.alertCount : undefined,
          score,
        });
      }
    }

    // 2. All Admin Section Panels (with English + Bangla guide scoring!)
    for (const cat of categories) {
      for (const p of cat.panels) {
        const guide = getGuideForAdminSection(p.id, p.label);
        let score = scoreGuideSearch(
          smartTokens,
          trimmed,
          guide,
          `${p.label} ${p.subtitle} ${p.id} ${cat.title}`
        );
        if (p.label.toLowerCase().includes(lower)) score += 80;
        if (p.id.toLowerCase().includes(lower)) score += 40;
        if (score > 0) {
          const pendingCount = Math.max(p.badge || 0, pendingBySection[p.id] || 0);
          hits.push({
            id: `panel_${p.id}`,
            kind: 'panel',
            title: p.label,
            parentCategoryTitle: cat.title,
            parentCategoryId: cat.id,
            description: p.subtitle,
            icon: p.icon,
            badgeCount: pendingCount > 0 ? pendingCount : undefined,
            targetSection: p.id,
            score,
          });
        }
      }
    }

    // 3. Individual live options / toggles / feature flags
    for (const opt of allOptions) {
      if (opt.source === 'admin_section') continue;
      const ownerCat =
        categories.find((c) => c.settings.some((s) => s.id === opt.id)) ||
        categories.find((c) => c.panels.some((p) => p.id === opt.targetAdminSection));
      const guide = getGuideForLiveOption(opt);
      let score = scoreGuideSearch(
        smartTokens,
        trimmed,
        guide,
        `${opt.label} ${opt.description} ${opt.key} ${opt.subcategory} ${ownerCat?.title || ''}`
      );
      if (opt.label.toLowerCase().includes(lower)) score += 55;
      if (score > 0) {
        const panelIcon =
          (opt.targetAdminSection && panelLookup.get(opt.targetAdminSection)?.icon) ||
          ownerCat?.icon ||
          Sparkles;
        const isActive = opt.status === 'active' || opt.enabledValue === true;
        hits.push({
          id: `opt_${opt.id}`,
          kind: 'option',
          title: opt.label,
          parentCategoryTitle: ownerCat?.title || 'Settings',
          parentCategoryId: ownerCat?.id || 'app_features_modules',
          description: opt.description || opt.subcategory || opt.sourcePath,
          icon: panelIcon,
          statusText: isActive ? 'ON' : opt.status === 'disabled' ? 'OFF' : opt.status,
          statusTone: isActive ? 'text-[#25D366]' : 'text-[#8696A0]',
          targetSection: opt.targetAdminSection && opt.targetAdminSection !== 'overview'
            ? opt.targetAdminSection
            : undefined,
          score,
        });
      }
    }

    return hits.sort((a, b) => b.score - a.score).slice(0, 18);
  }, [allOptions, categories, panelLookup, pendingBySection, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [results.length, query]);

  const selectResult = useCallback(
    (item: SearchResultItem) => {
      saveRecent({
        id: item.id,
        title: item.title,
        parentCategoryTitle: item.parentCategoryTitle,
        targetSection: item.targetSection,
        parentCategoryId: item.parentCategoryId,
      });
      setRecents(readRecents());
      setOpen(false);
      setQuery('');
      if (item.targetSection) {
        onOpenSection(item.targetSection, item.parentCategoryId);
      } else {
        onOpenCategory(item.parentCategoryId);
      }
    },
    [onOpenCategory, onOpenSection]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[activeIndex];
      if (target) selectResult(target);
    }
  };

  return (
    <div ref={containerRef} className="relative flex-1 max-w-xl min-w-0">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#8696A0]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search anything in Admin Panel..."
          aria-label="Search anything in Admin Panel"
          className="h-9 w-full rounded-xl border border-[#22303A] bg-[#0B141A] pl-9 pr-14 text-xs sm:text-[13px] text-[#E9EDEF] placeholder:text-[#667781] focus:border-[#25D366] focus:outline-none transition-colors"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2 rounded-lg p-1 text-[#8696A0] hover:text-[#E9EDEF]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="pointer-events-none absolute right-2.5 hidden sm:inline-block rounded-md border border-[#2A3942] bg-[#111B21] px-1.5 py-0.5 text-[10px] font-medium text-[#667781]">
            Ctrl+K
          </span>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-[1300] max-h-[68vh] overflow-y-auto rounded-2xl border border-[#2A3942] bg-[#111B21] shadow-2xl">
          {!query.trim() ? (
            <div className="p-3 space-y-3">
              {recents.length > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 px-2 text-[10px] font-semibold uppercase tracking-wide text-[#667781]">
                    <Clock className="h-3 w-3" /> Recently Accessed
                  </div>
                  <div className="space-y-1">
                    {recents.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          if (r.targetSection) onOpenSection(r.targetSection, r.parentCategoryId);
                          else onOpenCategory(r.parentCategoryId);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs hover:bg-[#19262E]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#E9EDEF]">{r.title}</div>
                          <div className="truncate text-[10px] text-[#8696A0]">
                            {r.parentCategoryTitle}
                          </div>
                        </div>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#667781]" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-wide text-[#667781]">
                  Quick Suggestions
                </div>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {QUICK_SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setQuery(s);
                        inputRef.current?.focus();
                      }}
                      className="rounded-lg border border-[#2A3942] bg-[#0B141A] px-2.5 py-1 text-[11px] text-[#AEBAC1] hover:border-[#25D366] hover:text-[#25D366]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="px-6 py-8 text-center space-y-3">
              <Search className="mx-auto h-7 w-7 text-[#667781] opacity-60" />
              <div>
                <p className="text-xs font-semibold text-[#E9EDEF]">No direct keyword results found</p>
                <p className="mt-1 text-[11px] text-[#8696A0]">
                  Let AI analyze both your Admin Panel and Main App to locate "{query.trim()}".
                </p>
              </div>
              {onAskAi && (
                <button
                  type="button"
                  onClick={() => {
                    const q = query.trim();
                    setOpen(false);
                    onAskAi(q);
                  }}
                  className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] px-4 text-xs font-bold text-[#0B141A] shadow-lg shadow-[#25D366]/20 transition-colors"
                >
                  <Bot className="h-4 w-4" />
                  Ask AI Setting Finder
                </button>
              )}
            </div>
          ) : (
            <div className="p-1.5">
              {onAskAi && query.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    const q = query.trim();
                    setOpen(false);
                    onAskAi(q);
                  }}
                  className="mb-1.5 flex w-full items-center justify-between gap-2 rounded-xl border border-[#25D366]/35 bg-[#25D366]/10 px-3 py-2 text-left text-xs hover:bg-[#25D366]/15 transition-colors"
                >
                  <span className="flex items-center gap-2 font-semibold text-[#25D366] min-w-0 truncate">
                    <Bot className="h-4 w-4 shrink-0" />
                    <span className="truncate">Ask AI to analyze Admin + Main App for "{query.trim()}"</span>
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#25D366]" />
                </button>
              )}
              {results.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectResult(item)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active ? 'bg-[#202C33]' : 'hover:bg-[#19262E]'
                    }`}
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#25D366]/12 text-[#25D366]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold text-[#E9EDEF]">
                          {highlightMatch(item.title, query)}
                        </span>
                        <span className="shrink-0 rounded bg-[#0B141A] px-1.5 py-0.5 text-[9.5px] font-medium text-[#8696A0]">
                          {item.parentCategoryTitle}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-[#8696A0]">
                        {highlightMatch(item.description, query)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white tabular-nums">
                          {item.badgeCount > 99 ? '99+' : item.badgeCount}
                        </span>
                      )}
                      {item.statusText && (
                        <span className={`text-[10px] font-semibold ${item.statusTone || 'text-[#8696A0]'}`}>
                          {item.statusText}
                        </span>
                      )}
                      <ChevronRight className="h-3.5 w-3.5 text-[#667781]" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
