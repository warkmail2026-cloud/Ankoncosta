import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  Compass,
  ExternalLink,
  FolderOpen,
  Layers,
  Loader2,
  Power,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import type { AdminSectionId, DiscoveredOptionItem } from '../types';
import { useBackOverlay } from '../contexts/NavigationContext';
import type { AdminNavPanelItem, MergedAdminCategory } from './AdminCategoryBoxDashboard';
import {
  askAdminAiSettingFinder,
  type AiSettingFinderInventoryItem,
  type AiSettingFinderMainAppItem,
  type AiSettingFinderMatch,
} from '../services/aiAdminControlService';
import { MAIN_APP_SETTINGS_CATALOG } from '../services/mainAppSettingsCatalog';
import { expandSmartSearchTokens, isSensitiveLiveOption } from './adminGuideKnowledge';

interface FinderChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  analysisSummary?: string;
  matches?: AiSettingFinderMatch[];
  followUpSuggestions?: string[];
  meta?: string;
  isError?: boolean;
  failedQuery?: string;
  isLocalFallback?: boolean;
}

export interface AdminAiSettingFinderModalProps {
  open: boolean;
  initialQuery?: string;
  categories: MergedAdminCategory[];
  navItems: AdminNavPanelItem[];
  allOptions: DiscoveredOptionItem[];
  onClose: () => void;
  onOpenSection: (sectionId: AdminSectionId, categoryId?: string) => void;
  onOpenCategory: (categoryId: string) => void;
  onToggleOption?: (option: DiscoveredOptionItem, nextEnabled: boolean) => Promise<void>;
  onOpenMainAppTarget: (match: {
    categoryId: string;
    targetSection: string;
    navTab?: string;
  }) => void;
}

const QUICK_STARTERS = [
  'Passkey ও Security Center কোথায় পাবো?',
  'Blue Tick / VIP ও bKash Payment কোথায়?',
  'Snowfall / Seasonal animation কোথায় বন্ধ করবো?',
  'Pet Store ও XP setting কোথায়?',
  'Main App এর Privacy ও Read Receipts কোথায়?',
  'Notification sound, Ringtone ও Push কোথায়?',
];

export const AdminAiSettingFinderModal: React.FC<AdminAiSettingFinderModalProps> = ({
  open,
  initialQuery = '',
  categories,
  navItems,
  allOptions,
  onClose,
  onOpenSection,
  onOpenCategory,
  onToggleOption,
  onOpenMainAppTarget,
}) => {
  useBackOverlay(open, onClose, 'admin-ai-setting-finder');

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<FinderChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [surfaceFilter, setSurfaceFilter] = useState<'all' | 'admin' | 'main_app'>('all');
  const [togglingOptionId, setTogglingOptionId] = useState<string | null>(null);
  const [toggleConfirmOption, setToggleConfirmOption] = useState<{
    option: DiscoveredOptionItem;
    nextEnabled: boolean;
  } | null>(null);
  const [statusNote, setStatusNote] = useState<{ text: string; isError?: boolean } | null>(null);

  const listEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastInitialTriggerRef = useRef<string>('');

  // Build live Admin inventory (panels + categories + all discovered options)
  const { adminInventory, optionByInventoryId } = useMemo(() => {
    const items: AiSettingFinderInventoryItem[] = [];
    const optMap = new Map<string, DiscoveredOptionItem>();
    const seenIds = new Set<string>();

    // 1. All Admin Panels grouped inside merged categories
    for (const cat of categories) {
      for (const panel of cat.panels) {
        const id = `panel:${panel.id}`;
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        items.push({
          id,
          title: panel.label,
          subtitle: panel.subtitle || cat.description,
          categoryId: cat.id,
          categoryTitle: cat.title,
          targetSection: panel.id,
          kind: 'panel',
          status: panel.badge && panel.badge > 0 ? `${panel.badge} pending` : 'active',
        });
      }
    }

    // Also include any navItem not inside merged categories
    for (const navItem of navItems) {
      const id = `panel:${navItem.id}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      items.push({
        id,
        title: navItem.label,
        subtitle: navItem.subtitle,
        categoryId: 'overview',
        categoryTitle: navItem.category,
        targetSection: navItem.id,
        kind: 'panel',
        status: 'active',
      });
    }

    // 2. All individual live settings / toggles / feature flags / games / screen time / sleep / pet controls
    for (const opt of allOptions) {
      if (opt.source === 'admin_section') continue;
      const optInvId = `opt:${opt.id}`;
      if (seenIds.has(optInvId)) continue;
      seenIds.add(optInvId);

      const ownerCat =
        categories.find((c) => c.settings.some((s) => s.id === opt.id)) ||
        categories.find((c) => c.panels.some((p) => p.id === opt.targetAdminSection));

      optMap.set(optInvId, opt);
      items.push({
        id: optInvId,
        title: opt.label,
        subtitle: opt.description || opt.subcategory || opt.sourcePath,
        categoryId: ownerCat?.id || 'app_features_modules',
        categoryTitle: ownerCat?.title || opt.subcategory || 'Admin Settings',
        targetSection: opt.targetAdminSection || ownerCat?.panels[0]?.id || 'overview',
        kind: 'option',
        status:
          opt.enabledValue === true || opt.status === 'active'
            ? 'active'
            : opt.status === 'disabled'
              ? 'disabled'
              : opt.status,
      });

      if (items.length >= 215) break;
    }

    return { adminInventory: items, optionByInventoryId: optMap };
  }, [allOptions, categories, navItems]);

  const mainAppSettings = useMemo<AiSettingFinderMainAppItem[]>(
    () =>
      MAIN_APP_SETTINGS_CATALOG.map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        category: item.category,
        categoryLabel: item.categoryLabel,
        targetId: item.targetId,
        navTab: item.navTab,
        pathLabel: item.pathLabel,
        keywords: item.keywords,
      })),
    []
  );

  const runSearchQuery = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim();
      if (!q || loading) return;

      setInput('');
      setSurfaceFilter('all');
      setStatusNote(null);

      const userMsg: FinderChatMessage = {
        id: `uf_${Date.now()}`,
        role: 'user',
        text: q,
      };

      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setLoading(true);

      try {
        const res = await askAdminAiSettingFinder({
          query: q,
          history: historyPayload,
          adminInventory,
          mainAppSettings,
        });

        setMessages((prev) => [
          ...prev,
          {
            id: `af_${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            analysisSummary: res.analysisSummary,
            matches: res.matches,
            followUpSuggestions: res.followUpSuggestions,
            meta: `${res.modelUsed} · ${res.latencyMs}ms`,
          },
        ]);
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Unable to reach AI Setting Finder.';
        setMessages((prev) => [
          ...prev,
          {
            id: `ef_${Date.now()}`,
            role: 'assistant',
            text: errMsg,
            isError: true,
            failedQuery: q,
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [adminInventory, loading, mainAppSettings, messages]
  );

  // Explicit user-triggered local keyword search when AI is unavailable
  const runLocalKeywordMatch = useCallback(
    (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      const tokens = expandSmartSearchTokens(trimmed);
      const lower = trimmed.toLowerCase();

      const scored: Array<{ score: number; match: AiSettingFinderMatch }> = [];

      for (const item of adminInventory) {
        const hay = `${item.title} ${item.subtitle} ${item.categoryTitle} ${item.targetSection}`.toLowerCase();
        let score = 0;
        if (item.title.toLowerCase().includes(lower)) score += 90;
        if (hay.includes(lower)) score += 45;
        for (const t of tokens) {
          if (hay.includes(t)) score += 20;
        }
        if (score > 0) {
          scored.push({
            score,
            match: {
              id: item.id,
              surface: 'admin',
              title: item.title,
              exactPath: `Admin Panel → ${item.categoryTitle} → ${item.title}`,
              categoryId: item.categoryId,
              categoryTitle: item.categoryTitle,
              targetSection: item.targetSection,
              status: item.status,
              whyItMatches: item.subtitle,
              confidence: score >= 60 ? 'high' : 'medium',
            },
          });
        }
      }

      for (const m of mainAppSettings) {
        const hay = `${m.title} ${m.description} ${m.categoryLabel} ${m.keywords}`.toLowerCase();
        let score = 0;
        if (m.title.toLowerCase().includes(lower)) score += 90;
        if (hay.includes(lower)) score += 45;
        for (const t of tokens) {
          if (hay.includes(t)) score += 20;
        }
        if (score > 0) {
          scored.push({
            score,
            match: {
              id: m.id,
              surface: 'main_app',
              title: m.title,
              exactPath: m.pathLabel,
              categoryId: m.category,
              categoryTitle: m.categoryLabel,
              targetSection: m.targetId,
              navTab: m.navTab,
              status: 'active',
              whyItMatches: m.description,
              confidence: score >= 60 ? 'high' : 'medium',
            },
          });
        }
      }

      const top = scored
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map((x) => x.match);

      setMessages((prev) => [
        ...prev,
        {
          id: `loc_${Date.now()}`,
          role: 'assistant',
          text:
            top.length > 0
              ? `Local keyword match found ${top.length} setting(s) for "${trimmed}".`
              : `No exact local keyword matches found for "${trimmed}". Try shorter English or Banglish keywords.`,
          analysisSummary: `Local scan: ${adminInventory.length} Admin + ${mainAppSettings.length} Main App items`,
          matches: top,
          isLocalFallback: true,
        },
      ]);
    },
    [adminInventory, mainAppSettings]
  );

  useEffect(() => {
    if (!open) {
      lastInitialTriggerRef.current = '';
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 80);

    const trimmedInit = initialQuery.trim();
    if (trimmedInit && lastInitialTriggerRef.current !== trimmedInit) {
      lastInitialTriggerRef.current = trimmedInit;
      void runSearchQuery(trimmedInit);
    }

    return () => window.clearTimeout(timer);
  }, [initialQuery, open, runSearchQuery]);

  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [loading, messages, open]);

  const executeToggle = async (option: DiscoveredOptionItem, nextEnabled: boolean) => {
    if (!onToggleOption) return;
    setTogglingOptionId(`opt:${option.id}`);
    setStatusNote(null);
    try {
      await onToggleOption(option, nextEnabled);
      setStatusNote({
        text: `${option.label} turned ${nextEnabled ? 'ON' : 'OFF'}.`,
      });
    } catch (err) {
      setStatusNote({
        text: err instanceof Error ? err.message : `Failed to update ${option.label}.`,
        isError: true,
      });
    } finally {
      setTogglingOptionId(null);
      setToggleConfirmOption(null);
    }
  };

  const handleInlineToggleClick = (option: DiscoveredOptionItem) => {
    const currentlyOn = option.status === 'active' || option.enabledValue === true;
    const nextEnabled = !currentlyOn;
    if (isSensitiveLiveOption(option)) {
      setToggleConfirmOption({ option, nextEnabled });
      return;
    }
    void executeToggle(option, nextEnabled);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="NEXUS AI Setting Finder"
    >
      <div className="relative flex h-[92dvh] sm:h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[#2A3942] bg-[#0B141A] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#222E35] bg-gradient-to-r from-[#111B21] via-[#102620] to-[#111B21] px-4 py-3.5 sm:px-5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#25D366]/40 bg-[#25D366]/15 text-[#25D366]">
              <Bot className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-display font-bold text-[#E9EDEF] truncate">
                  NEXUS AI Setting Finder
                </h2>
                <span className="rounded-full bg-[#25D366]/15 border border-[#25D366]/35 px-2 py-0.5 text-[10px] font-bold text-[#25D366]">
                  ADMIN + MAIN APP
                </span>
              </div>
              <p className="text-[11px] text-[#8696A0] truncate">
                Live scan: {adminInventory.length} Admin controls & {mainAppSettings.length} Main App settings (Bangla / Banglish / English)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Setting Finder"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#222E35] bg-[#111B21] text-[#AEBAC1] hover:text-[#E9EDEF] hover:border-[#2A3942]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Status Toast inside Modal */}
        {statusNote && (
          <div
            className={`mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              statusNote.isError
                ? 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                : 'border-[#25D366]/35 bg-[#25D366]/10 text-[#25D366]'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              {statusNote.isError ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Check className="h-3.5 w-3.5 shrink-0" />
              )}
              {statusNote.text}
            </span>
            <button
              type="button"
              onClick={() => setStatusNote(null)}
              className="opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Sensitive inline confirmation banner */}
        {toggleConfirmOption && (
          <div className="mx-4 mt-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#E9EDEF]">
                  Confirm: {toggleConfirmOption.option.label} →{' '}
                  {toggleConfirmOption.nextEnabled ? 'ON' : 'OFF'}?
                </p>
                <p className="text-[11px] text-amber-200/80 mt-0.5">
                  This is a sensitive control that immediately affects live app behavior.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setToggleConfirmOption(null)}
                className="h-8 px-3 rounded-lg border border-[#2A3942] bg-[#111B21] text-xs text-[#AEBAC1] hover:text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(togglingOptionId)}
                onClick={() =>
                  void executeToggle(toggleConfirmOption.option, toggleConfirmOption.nextEnabled)
                }
                className="h-8 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                {togglingOptionId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Yes, Apply
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Conversation Area */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 sm:px-5 space-y-4 custom-scrollbar">
          {messages.length === 0 ? (
            <div className="space-y-4 py-2">
              <div className="rounded-2xl border border-[#222E35] bg-[#111B21] p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#25D366]">
                  <Sparkles className="h-4 w-4" />
                  কোন সেটিং খুঁজছেন বলুন — আমি Admin Panel এবং Main App দুটোই চেক করে দিচ্ছি
                </div>
                <p className="text-xs text-[#AEBAC1] leading-relaxed">
                  বাংলা, Banglish বা English-এ আপনার যেকোনো সেটিংয়ের নাম বা কাজের কথা লিখুন। আমি সাথে সাথে সঠিক ক্যাটাগরি, প্যানেল, ওপেন বাটন এবং Main App-এর exact লোকেশন বের করে দেবো।
                </p>
              </div>

              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#8696A0]">
                  Quick Ask Examples
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {QUICK_STARTERS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void runSearchQuery(q)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#222E35] bg-[#111B21] px-3 py-2.5 text-left text-xs text-[#E9EDEF] hover:border-[#25D366]/60 hover:bg-[#162229] transition-colors"
                    >
                      <span className="line-clamp-2">{q}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#25D366]" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#005C4B] px-3.5 py-2.5 text-xs sm:text-[13px] text-[#E9EDEF] shadow-sm">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              const allMatches = msg.matches || [];
              const filteredMatches =
                surfaceFilter === 'all'
                  ? allMatches
                  : allMatches.filter((m) => m.surface === surfaceFilter);
              const adminHits = allMatches.filter((m) => m.surface === 'admin').length;
              const mainHits = allMatches.filter((m) => m.surface === 'main_app').length;

              return (
                <div key={msg.id} className="space-y-3">
                  <div
                    className={`rounded-2xl border p-3.5 sm:p-4 space-y-2.5 ${
                      msg.isError
                        ? 'border-rose-500/35 bg-rose-500/10'
                        : 'border-[#222E35] bg-[#111B21]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#25D366]">
                        <Bot className="h-3.5 w-3.5" />
                        {msg.isLocalFallback ? 'Local Catalog Search' : 'AI Setting Analyzer'}
                      </span>
                      {msg.meta && (
                        <span className="text-[10px] text-[#667781] tabular-nums">{msg.meta}</span>
                      )}
                    </div>

                    <p
                      className={`text-xs sm:text-[13px] leading-relaxed ${
                        msg.isError ? 'text-rose-200' : 'text-[#E9EDEF]'
                      }`}
                    >
                      {msg.text}
                    </p>

                    {msg.analysisSummary && (
                      <p className="text-[11px] text-[#8696A0]">{msg.analysisSummary}</p>
                    )}

                    {msg.isError && msg.failedQuery && (
                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => runLocalKeywordMatch(msg.failedQuery!)}
                          className="h-8 px-3 rounded-xl bg-[#19262E] border border-[#2A3942] hover:border-[#25D366] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5"
                        >
                          <Search className="h-3.5 w-3.5 text-[#25D366]" />
                          Find with Local Keyword Scan
                        </button>
                      </div>
                    )}

                    {allMatches.length > 0 && (
                      <div className="space-y-2.5 pt-1">
                        {/* Scope Filter */}
                        {adminHits > 0 && mainHits > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSurfaceFilter('all')}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                surfaceFilter === 'all'
                                  ? 'bg-[#25D366] text-[#0B141A]'
                                  : 'bg-[#0B141A] text-[#AEBAC1] border border-[#222E35]'
                              }`}
                            >
                              All ({allMatches.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setSurfaceFilter('admin')}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                surfaceFilter === 'admin'
                                  ? 'bg-[#25D366] text-[#0B141A]'
                                  : 'bg-[#0B141A] text-[#AEBAC1] border border-[#222E35]'
                              }`}
                            >
                              Admin Panel ({adminHits})
                            </button>
                            <button
                              type="button"
                              onClick={() => setSurfaceFilter('main_app')}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                surfaceFilter === 'main_app'
                                  ? 'bg-sky-400 text-slate-950'
                                  : 'bg-[#0B141A] text-[#AEBAC1] border border-[#222E35]'
                              }`}
                            >
                              Main App ({mainHits})
                            </button>
                          </div>
                        )}

                        {/* Matched Cards */}
                        <div className="space-y-2">
                          {filteredMatches.map((m) => {
                            const isMain = m.surface === 'main_app';
                            const liveOpt = !isMain ? optionByInventoryId.get(m.id) : undefined;
                            const isToggling = togglingOptionId === m.id;
                            const isOptActive = liveOpt
                              ? liveOpt.status === 'active' || liveOpt.enabledValue === true
                              : m.status === 'active';

                            return (
                              <div
                                key={`${msg.id}_${m.id}`}
                                className="rounded-xl border border-[#22303A] bg-[#0B141A] p-3 space-y-2"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                          isMain
                                            ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                            : 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30'
                                        }`}
                                      >
                                        {isMain ? (
                                          <Smartphone className="h-2.5 w-2.5" />
                                        ) : (
                                          <Layers className="h-2.5 w-2.5" />
                                        )}
                                        {isMain ? 'MAIN APP' : 'ADMIN PANEL'}
                                      </span>
                                      {!isMain && (
                                        <span
                                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#111B21] border border-[#222E35] ${
                                            isOptActive ? 'text-[#25D366]' : 'text-[#8696A0]'
                                          }`}
                                        >
                                          {liveOpt?.toggleable
                                            ? isOptActive
                                              ? 'ON'
                                              : 'OFF'
                                            : m.status}
                                        </span>
                                      )}
                                    </div>
                                    <h4 className="text-xs sm:text-[13px] font-bold text-[#E9EDEF]">
                                      {m.title}
                                    </h4>
                                    <p className="text-[11px] font-medium text-[#25D366]/90">
                                      {m.exactPath}
                                    </p>
                                    <p className="text-[11px] text-[#8696A0] leading-relaxed">
                                      {m.whyItMatches}
                                    </p>
                                  </div>
                                </div>

                                {/* Direct Actions */}
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {!isMain ? (
                                    <>
                                      {m.targetSection && m.targetSection !== 'overview' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onClose();
                                            onOpenSection(
                                              m.targetSection as AdminSectionId,
                                              m.categoryId
                                            );
                                          }}
                                          className="h-8 px-3 rounded-lg bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
                                        >
                                          Open Panel
                                          <ArrowRight className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {m.categoryId && m.categoryId !== 'overview' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onClose();
                                            onOpenCategory(m.categoryId);
                                          }}
                                          className="h-8 px-3 rounded-lg border border-[#2A3942] bg-[#111B21] hover:border-[#25D366]/60 text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5"
                                        >
                                          <FolderOpen className="h-3.5 w-3.5 text-[#25D366]" />
                                          View in Category
                                        </button>
                                      )}
                                      {liveOpt?.toggleable && onToggleOption && (
                                        <button
                                          type="button"
                                          disabled={isToggling}
                                          onClick={() => handleInlineToggleClick(liveOpt)}
                                          className={`h-8 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                                            isOptActive
                                              ? 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                              : 'border-[#25D366]/40 bg-[#25D366]/10 text-[#25D366] hover:bg-[#25D366]/20'
                                          }`}
                                        >
                                          {isToggling ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                          ) : (
                                            <Power className="h-3.5 w-3.5" />
                                          )}
                                          {isOptActive ? 'Turn OFF' : 'Turn ON'}
                                        </button>
                                      )}
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onClose();
                                        onOpenMainAppTarget({
                                          categoryId: m.categoryId,
                                          targetSection: m.targetSection,
                                          navTab: m.navTab,
                                        });
                                      }}
                                      className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
                                    >
                                      <Compass className="h-3.5 w-3.5" />
                                      Open in Main App
                                      <ExternalLink className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Follow-up chips */}
                    {msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.followUpSuggestions.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => void runSearchQuery(s)}
                            className="rounded-lg border border-[#22303A] bg-[#0B141A] px-2.5 py-1 text-[11px] text-[#AEBAC1] hover:border-[#25D366] hover:text-[#25D366] transition-colors"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {loading && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-[#222E35] bg-[#111B21] px-4 py-3 text-xs text-[#AEBAC1]">
              <Loader2 className="h-4 w-4 animate-spin text-[#25D366]" />
              <span>Analyzing Admin Panel & Main App settings...</span>
            </div>
          )}

          <div ref={listEndRef} />
        </div>

        {/* Bottom Prompt Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearchQuery(input);
          }}
          className="border-t border-[#222E35] bg-[#111B21] p-3 sm:px-5 sm:py-3.5 shrink-0"
        >
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="কোন সেটিং খুঁজছেন লিখুন (যেমন: Passkey, Snowfall, Blue Tick, Pet XP)..."
              className="h-10 flex-1 min-w-0 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3.5 text-xs sm:text-[13px] text-[#E9EDEF] placeholder:text-[#667781] focus:border-[#25D366] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="h-10 px-4 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span className="hidden sm:inline">Find</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
