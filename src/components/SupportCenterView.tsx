import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  Star,
  XCircle,
} from 'lucide-react';
import { APP_VERSION } from '../version';
import { submitUserFeedback } from '../services/feedbackService';
import {
  DEFAULT_SUPPORT_CENTER_CONFIG,
  SUPPORT_FAQ_CATEGORIES,
  SUPPORT_TICKET_STATUS_LABELS,
  type ServiceStatusResponse,
  type SupportCategoryConfig,
  type SupportCenterConfig,
  type SupportFaqCategoryId,
  type SupportFaqItem,
  type SupportTicketItem,
  type SupportTicketPriority,
  type SupportTicketReply,
  addTicketReply,
  collectClientDiagnostics,
  createSupportTicket,
  fetchServiceHealthStatus,
  rateSupportTicket,
  subscribeMySupportTickets,
  subscribeSupportCenterConfig,
  subscribeSupportFaqs,
  subscribeTicketReplies,
  trackSocialLinkClick,
  validateExternalSupportUrl,
} from '../services/supportCenterService';
import { SocialBrandIcon } from './SocialBrandIcons';
import { SupportCategoryIcon } from './SupportCategoryIcon';

export type SupportModuleId =
  | 'overview'
  | 'ai'
  | 'human'
  | 'create_ticket'
  | 'my_tickets'
  | 'bug_report'
  | 'help_center'
  | 'faq'
  | 'service_status'
  | 'feedback'
  | 'social_links'
  | 'category_detail';

export interface SupportCenterViewProps {
  currentUid: string;
  userName: string;
  userEmail: string;
  userHandle?: string;
  initialModule?: SupportModuleId;
  prefillSubject?: string;
  prefillDescription?: string;
  onBack?: () => void;
  onOpenAiSupportChat?: () => void;
  onOpenUpdateCenter?: () => void;
}

const HELP_GUIDES = [
  {
    id: 'guide_updates',
    title: 'How to Update the App (APK & PWA)',
    body: 'Open Settings → Update Center to view your installed version vs the latest release. Web & PWA updates refresh with one click without clearing your chats. For Android APK builds, download the verified file or use the Official Telegram channel, then confirm installation inside the Android Package Installer.',
  },
  {
    id: 'guide_chats',
    title: 'Messaging, Voice Notes & Reactions',
    body: 'Start a direct chat from the Chats tab or scan a friend QR code. Hover or long-press any message to reply, react, forward, edit, or delete.',
  },
  {
    id: 'guide_privacy',
    title: 'Privacy, Security & Passkeys',
    body: 'Configure Last Seen, Read Receipts, and Profile Photo visibility in Settings → Privacy. Add biometric Passkeys or 2FA Authenticator codes in Settings → Security Center.',
  },
  {
    id: 'guide_bank_card',
    title: 'NEXUS 16-Digit Virtual Card',
    body: 'Every approved NEXUS Bank Card receives a unique formatted virtual card identifier separate from your Card ID. Use Show/Hide to view your number securely anytime.',
  },
  {
    id: 'guide_pets_games',
    title: 'Pet System & Games Leaderboard',
    body: 'Visit Settings → Pet Store to adopt and level up pets using your existing XP progress. Open the Games Hub and select the Leaderboard tab to view global and per-game rankings.',
  },
  {
    id: 'guide_subscriptions',
    title: 'Subscriptions & Verified Badges',
    body: 'Active plans and VIP badges display cleanly on your profile with remaining validity time and automatically expire when their duration ends.',
  },
];

const TICKET_STATUS_STYLE: Record<string, string> = {
  open: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  in_progress: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  waiting_for_user: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  resolved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  closed: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
};

function findNearestScrollParent(el: HTMLElement | null): HTMLElement | null {
  let node: HTMLElement | null = el?.parentElement || null;
  while (node) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight >= node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function getScrollOffset(container: HTMLElement | null): number {
  if (container) return container.scrollTop;
  return typeof window !== 'undefined' ? window.scrollY || document.documentElement.scrollTop || 0 : 0;
}

function setScrollOffset(container: HTMLElement | null, top: number): void {
  const safeTop = Math.max(0, Math.round(top));
  if (container) {
    container.scrollTop = safeTop;
    return;
  }
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: safeTop, left: 0, behavior: 'instant' as ScrollBehavior });
  }
}

export const SupportCenterView: React.FC<SupportCenterViewProps> = ({
  currentUid,
  userName,
  userEmail,
  userHandle = '',
  initialModule = 'overview',
  prefillSubject = '',
  prefillDescription = '',
  onBack,
  onOpenAiSupportChat,
  onOpenUpdateCenter,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const overviewScrollTopRef = useRef<number>(0);

  const [activeModule, setActiveModule] = useState<SupportModuleId>(
    prefillSubject || prefillDescription ? 'create_ticket' : initialModule
  );
  const [selectedCategory, setSelectedCategory] = useState<SupportCategoryConfig | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('');
  const [categorySearch, setCategorySearch] = useState('');

  const [config, setConfig] = useState<SupportCenterConfig>(DEFAULT_SUPPORT_CENTER_CONFIG);
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketReplies, setTicketReplies] = useState<SupportTicketReply[]>([]);
  const [ticketReplyInput, setTicketReplyInput] = useState('');
  const [ticketFilter, setTicketFilter] = useState<string>('all');
  const [faqs, setFaqs] = useState<SupportFaqItem[]>([]);
  const [faqCategory, setFaqCategory] = useState<SupportFaqCategoryId | 'all'>('all');
  const [faqQuery, setFaqQuery] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [helpQuery, setHelpQuery] = useState('');
  const [serviceStatus, setServiceStatus] = useState<ServiceStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  // Create Ticket form
  const [ticketCategory, setTicketCategory] = useState('updates_apk');
  const [ticketPriority, setTicketPriority] = useState<SupportTicketPriority>('normal');
  const [ticketSubject, setTicketSubject] = useState(prefillSubject);
  const [ticketDesc, setTicketDesc] = useState(prefillDescription);
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketNotice, setTicketNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // Bug Report form
  const [bugSubject, setBugSubject] = useState('');
  const [bugSteps, setBugSteps] = useState('');
  const [bugExpected, setBugExpected] = useState('');
  const [bugActual, setBugActual] = useState('');
  const [bugBusy, setBugBusy] = useState(false);
  const [bugNotice, setBugNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // Feedback form
  const [fbRating, setFbRating] = useState(5);
  const [fbType, setFbType] = useState<'feedback' | 'suggestion' | 'bug'>('feedback');
  const [fbSubject, setFbSubject] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [fbBusy, setFbBusy] = useState(false);
  const [fbNotice, setFbNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const diagnosticsSnapshot = useMemo(() => collectClientDiagnostics(APP_VERSION), []);

  // Live Firestore config sync (never touches scroll position)
  useEffect(() => {
    const unsub = subscribeSupportCenterConfig((nextCfg) => {
      setConfig(nextCfg);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!currentUid) return;
    const unsub = subscribeMySupportTickets(currentUid, setTickets);
    return () => unsub();
  }, [currentUid]);

  useEffect(() => {
    const unsub = subscribeSupportFaqs(setFaqs, false);
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!selectedTicketId) {
      setTicketReplies([]);
      return;
    }
    const unsub = subscribeTicketReplies(selectedTicketId, setTicketReplies);
    return () => unsub();
  }, [selectedTicketId]);

  const loadServiceStatus = useCallback(async (fresh = false) => {
    setLoadingStatus(true);
    try {
      const data = await fetchServiceHealthStatus(fresh);
      setServiceStatus(data);
    } catch {
      setServiceStatus(null);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    if (activeModule === 'service_status' || activeModule === 'overview') {
      void loadServiceStatus(false);
    }
  }, [activeModule, loadServiceStatus]);

  // Keep open category synced cleanly if Admin edits it live
  useEffect(() => {
    if (!selectedCategory) return;
    const updated = config.categories.find((c) => c.id === selectedCategory.id);
    if (updated) {
      setSelectedCategory(updated);
    }
  }, [config.categories, selectedCategory]);

  // Navigation helpers with exact scroll save/restore on the SINGLE primary scroll container
  const scrollToTopImmediate = useCallback(() => {
    const container = findNearestScrollParent(rootRef.current);
    requestAnimationFrame(() => {
      setScrollOffset(container, 0);
    });
  }, []);

  const restoreOverviewScroll = useCallback(() => {
    const saved = overviewScrollTopRef.current;
    const container = findNearestScrollParent(rootRef.current);
    requestAnimationFrame(() => {
      setScrollOffset(container, saved);
    });
  }, []);

  const openModule = useCallback(
    (nextModule: SupportModuleId, options?: { category?: SupportCategoryConfig; ticketCat?: string; subject?: string }) => {
      if (activeModule === 'overview' && nextModule !== 'overview') {
        const container = findNearestScrollParent(rootRef.current);
        overviewScrollTopRef.current = getScrollOffset(container);
      }
      if (options?.category) {
        setSelectedCategory(options.category);
        setSelectedSubcategory('');
      }
      if (options?.ticketCat) {
        setTicketCategory(options.ticketCat);
      }
      if (options?.subject !== undefined) {
        setTicketSubject(options.subject);
      }
      setActiveModule(nextModule);
      if (nextModule === 'overview') {
        restoreOverviewScroll();
      } else {
        scrollToTopImmediate();
      }
    },
    [activeModule, restoreOverviewScroll, scrollToTopImmediate]
  );

  const handleOpenCategoryCard = useCallback(
    (cat: SupportCategoryConfig) => {
      if (cat.destination === 'category_detail') {
        openModule('category_detail', { category: cat });
        return;
      }
      if (cat.destination === 'create_ticket') {
        openModule('create_ticket', {
          category: cat,
          ticketCat: cat.ticketCategory || 'chat_messaging',
        });
        return;
      }
      openModule(cat.destination, { category: cat });
    },
    [openModule]
  );

  const handleBack = useCallback(() => {
    if (activeModule === 'overview') {
      onBack?.();
      return;
    }
    setActiveModule('overview');
    setSelectedCategory(null);
    setSelectedSubcategory('');
    restoreOverviewScroll();
  }, [activeModule, onBack, restoreOverviewScroll]);

  const enabledCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    return [...config.categories]
      .filter((c) => c.enabled)
      .sort((a, b) => a.order - b.order)
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.subcategories.some((s) => s.toLowerCase().includes(q))
        );
      });
  }, [config.categories, categorySearch]);

  const enabledSocialLinks = useMemo(
    () => config.socialLinks.filter((s) => s.enabled),
    [config.socialLinks]
  );

  const filteredFaqs = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    return faqs.filter((f) => {
      if (faqCategory !== 'all' && f.category !== faqCategory) return false;
      if (!q) return true;
      return (
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q) ||
        f.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [faqs, faqCategory, faqQuery]);

  const categoryDetailFaqs = useMemo(() => {
    if (!selectedCategory?.faqCategory) return [];
    return faqs.filter((f) => f.category === selectedCategory.faqCategory);
  }, [faqs, selectedCategory]);

  const filteredTickets = useMemo(() => {
    if (ticketFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === ticketFilter);
  }, [tickets, ticketFilter]);

  const filteredHelpGuides = useMemo(() => {
    const q = helpQuery.trim().toLowerCase();
    if (!q) return HELP_GUIDES;
    return HELP_GUIDES.filter(
      (g) => g.title.toLowerCase().includes(q) || g.body.toLowerCase().includes(q)
    );
  }, [helpQuery]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const headerTitle = useMemo(() => {
    if (activeModule === 'overview') return 'NEXUS Support Center';
    if (activeModule === 'category_detail' && selectedCategory) return selectedCategory.title;
    if (selectedCategory && selectedCategory.destination === activeModule) return selectedCategory.title;
    switch (activeModule) {
      case 'ai':
        return 'NEXUS AI Support';
      case 'human':
        return 'Human Live Support';
      case 'create_ticket':
        return 'Create Support Ticket';
      case 'my_tickets':
        return 'My Tickets';
      case 'bug_report':
        return 'Bug Report';
      case 'help_center':
        return 'Help Center';
      case 'faq':
        return 'FAQ';
      case 'service_status':
        return 'Service Status';
      case 'feedback':
        return 'Feedback & Ratings';
      case 'social_links':
        return 'Official Channels';
      default:
        return 'Support Center';
    }
  }, [activeModule, selectedCategory]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid || !ticketSubject.trim() || !ticketDesc.trim() || ticketBusy) return;
    setTicketBusy(true);
    setTicketNotice(null);
    try {
      const id = await createSupportTicket({
        uid: currentUid,
        userName,
        userEmail,
        category: ticketCategory,
        subject: ticketSubject,
        description: ticketDesc,
        priority: ticketPriority,
        diagnostics: diagnosticsSnapshot,
      });
      setTicketSubject('');
      setTicketDesc('');
      setTicketNotice({ ok: true, msg: `Ticket created (#${id.slice(-6)}). Track replies in My Tickets.` });
      setSelectedTicketId(id);
      openModule('my_tickets');
    } catch (err) {
      setTicketNotice({
        ok: false,
        msg: err instanceof Error ? err.message : 'Unable to create ticket right now.',
      });
    } finally {
      setTicketBusy(false);
    }
  };

  const handleSubmitBugReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid || !bugSubject.trim() || !bugSteps.trim() || bugBusy) return;
    setBugBusy(true);
    setBugNotice(null);
    try {
      const id = await createSupportTicket({
        uid: currentUid,
        userName,
        userEmail,
        category: 'bug_report',
        subject: `[Bug] ${bugSubject.trim()}`,
        description: bugActual.trim() || bugSteps.trim(),
        priority: 'high',
        isBugReport: true,
        stepsToReproduce: bugSteps,
        expectedResult: bugExpected,
        actualResult: bugActual,
        diagnostics: diagnosticsSnapshot,
      });
      setBugSubject('');
      setBugSteps('');
      setBugExpected('');
      setBugActual('');
      setBugNotice({
        ok: true,
        msg: `Bug report submitted (#${id.slice(-6)}) with sanitized diagnostics attached.`,
      });
    } catch (err) {
      setBugNotice({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to submit bug report.',
      });
    } finally {
      setBugBusy(false);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid || !fbSubject.trim() || !fbMessage.trim() || fbBusy) return;
    setFbBusy(true);
    setFbNotice(null);
    try {
      await submitUserFeedback({
        uid: currentUid,
        userName,
        userHandle,
        userEmail,
        type: fbType,
        subject: `[${fbRating} Star] ${fbSubject.trim()}`,
        message: fbMessage.trim(),
      });
      setFbSubject('');
      setFbMessage('');
      setFbNotice({ ok: true, msg: 'Thank you! Your feedback and rating have been received.' });
    } catch (err) {
      setFbNotice({
        ok: false,
        msg: err instanceof Error ? err.message : 'Could not send feedback right now.',
      });
    } finally {
      setFbBusy(false);
    }
  };

  const handleSendTicketReply = async () => {
    if (!selectedTicket || !ticketReplyInput.trim()) return;
    const msg = ticketReplyInput;
    setTicketReplyInput('');
    await addTicketReply({
      ticketId: selectedTicket.id,
      senderRole: 'user',
      senderUid: currentUid,
      senderName: userName,
      text: msg,
      nextStatus: 'open',
    });
  };

  const renderStatusBadge = (st: string) => {
    if (st === 'operational') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
          <CheckCircle2 className="w-3 h-3" /> Operational
        </span>
      );
    }
    if (st === 'degraded') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
          <AlertTriangle className="w-3 h-3" /> Degraded
        </span>
      );
    }
    if (st === 'down') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0">
          <XCircle className="w-3 h-3" /> Offline
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-500/15 text-slate-300 border border-slate-500/30 shrink-0">
        {st === 'unconfigured' ? 'Checking' : 'Standby'}
      </span>
    );
  };

  const renderCategoryMetaLine = (cat: SupportCategoryConfig) => {
    if (cat.destination === 'my_tickets') {
      return `${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'}`;
    }
    if (cat.destination === 'service_status') {
      return serviceStatus ? `Status: ${serviceStatus.overallStatus.toUpperCase()}` : 'Live system check';
    }
    const subCount = cat.subcategories.length;
    return subCount > 0 ? `${subCount} topics` : 'Open category';
  };

  const renderSocialBrandCard = (link: SupportCenterConfig['socialLinks'][number]) => {
    const safeUrl = validateExternalSupportUrl(link.url);
    const configured = Boolean(safeUrl);
    const isMailOrTel = /^mailto:|^tel:/i.test(safeUrl);
    const actionText =
      link.id === 'email'
        ? 'Send Email'
        : link.id === 'phone'
          ? 'Call Now'
          : link.id === 'website'
            ? 'Visit Website'
            : 'Open Channel';

    return (
      <div
        key={link.id}
        className="rounded-2xl bg-[#111B21] border border-[#2A3942] hover:border-[#25D366]/45 p-4 flex flex-col justify-between gap-3.5 transition-all duration-200 active:scale-[0.985]"
      >
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-center shrink-0">
            <SocialBrandIcon platform={link.id} className="w-7 h-7" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-white truncate">{link.title}</h3>
            <p className="text-[11px] text-[#8696A0] mt-0.5 leading-relaxed line-clamp-2">
              {link.description}
            </p>
          </div>
        </div>

        {configured ? (
          <a
            href={safeUrl}
            target={isMailOrTel ? undefined : '_blank'}
            rel={isMailOrTel ? undefined : 'noopener noreferrer'}
            onClick={() => void trackSocialLinkClick(link.id)}
            className="w-full py-2.5 rounded-xl bg-[#202C33] hover:bg-[#25D366] text-xs font-bold text-white hover:text-[#0B141A] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>{actionText}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        ) : (
          <div className="w-full py-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-[11px] font-semibold text-[#8696A0] text-center">
            Link not set by Admin yet
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={rootRef} className="w-full bg-[#0B141A] text-[#E9EDEF] pb-[max(2.5rem,calc(1.5rem+env(safe-area-inset-bottom,0px)))]">
      {/* Sticky Header inside single parent vertical scroll container */}
      <div className="sticky top-0 z-20 bg-[#111B21]/95 backdrop-blur-md border-b border-[#2A3942] px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          { (activeModule !== 'overview' || onBack) && (
            <button
              type="button"
              onClick={handleBack}
              className="p-2 -ml-1 rounded-xl hover:bg-[#202C33] text-[#AEBAC1] hover:text-white transition-colors shrink-0 active:scale-95"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-base font-bold text-white truncate">{headerTitle}</h1>
            <p className="text-[11px] text-[#8696A0] truncate h-4 leading-4">
              {activeModule === 'overview'
                ? 'Help, AI Support, Tickets, Updates & Official Channels'
                : 'NEXUS CHAT PRO · Support Center'}
            </p>
          </div>
        </div>
        {onOpenUpdateCenter && (
          <button
            type="button"
            onClick={onOpenUpdateCenter}
            className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#25D366] shrink-0 active:scale-95 transition-transform"
          >
            Updates
          </button>
        )}
      </div>

      {/* Continuous top-to-bottom body (no nested vertical scroll containers) */}
      <div className="px-3.5 sm:px-5 pt-4 space-y-6">
        {/* ================= OVERVIEW: 20 CATEGORIES + 9 SOCIAL BRANDS ================= */}
        {activeModule === 'overview' && (
          <>
            {/* Compact Status & Search Bar (stable height to avoid layout shifts) */}
            <div className="space-y-3">
              <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-3.5 flex items-center justify-between gap-3 flex-wrap min-h-[60px]">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">How can we help today?</p>
                  <p className="text-[11px] text-[#8696A0] truncate min-h-[16px]">
                    {config.expectedReplyTimeText} · {enabledCategories.length} categories
                  </p>
                </div>
                {renderStatusBadge(serviceStatus?.overallStatus || 'unconfigured')}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  placeholder="Search support categories or topics..."
                  className="w-full h-11 pl-10 pr-4 rounded-2xl bg-[#111B21] border border-[#2A3942] focus:border-[#25D366]/60 focus:outline-none text-xs text-white placeholder:text-[#8696A0]"
                />
              </div>
            </div>

            {/* Support Categories Grid (20 independent rounded cards in configured order) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                  Support Categories
                </h2>
                <span className="text-[11px] text-[#8696A0] tabular-nums">
                  {enabledCategories.length} available
                </span>
              </div>

              {enabledCategories.length === 0 ? (
                <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-8 text-center text-xs text-[#8696A0]">
                  No categories match &ldquo;{categorySearch}&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {enabledCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleOpenCategoryCard(cat)}
                      className="text-left rounded-2xl bg-[#111B21] hover:bg-[#182229] border border-[#2A3942] hover:border-[#25D366]/50 p-4 flex items-start gap-3.5 transition-all duration-200 active:scale-[0.985] group"
                    >
                      <div
                        className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
                        style={{
                          backgroundColor: `${cat.accentColor}22`,
                          color: cat.accentColor,
                          border: `1px solid ${cat.accentColor}44`,
                        }}
                      >
                        <SupportCategoryIcon iconKey={cat.iconKey} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-white group-hover:text-[#25D366] transition-colors truncate">
                            {cat.title}
                          </h3>
                          <ChevronRight className="w-4 h-4 text-[#8696A0] group-hover:text-[#25D366] group-hover:translate-x-0.5 transition-all shrink-0" />
                        </div>
                        <p className="text-[11px] text-[#8696A0] mt-1 leading-relaxed line-clamp-2 min-h-[30px]">
                          {cat.description}
                        </p>
                        <p className="text-[10px] font-semibold text-[#AEBAC1] mt-2 min-h-[14px]">
                          {renderCategoryMetaLine(cat)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Social Media & Official Contact Channels (9 individual branded cards) */}
            <section className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                    Social Media & Official Channels
                  </h2>
                  <p className="text-[11px] text-[#8696A0] mt-0.5">
                    Connect with NEXUS CHAT PRO using our verified channels.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {enabledSocialLinks.map(renderSocialBrandCard)}
              </div>
            </section>
          </>
        )}

        {/* ================= CATEGORY DETAIL PAGE (Dynamic + Subcategories) ================= */}
        {activeModule === 'category_detail' && selectedCategory && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 flex items-start gap-4">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: `${selectedCategory.accentColor}22`,
                  color: selectedCategory.accentColor,
                  border: `1px solid ${selectedCategory.accentColor}44`,
                }}
              >
                <SupportCategoryIcon iconKey={selectedCategory.iconKey} className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-base font-bold text-white">{selectedCategory.title}</h2>
                <p className="text-xs text-[#AEBAC1] leading-relaxed">{selectedCategory.description}</p>
              </div>
            </div>

            {selectedCategory.subcategories.length > 0 && (
              <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                  Topics & Subcategories
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {selectedCategory.subcategories.map((sub) => {
                    const active = selectedSubcategory === sub;
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setSelectedSubcategory(active ? '' : sub)}
                        className={`text-left rounded-xl px-3.5 py-2.5 border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#0B141A] border-[#2A3942] text-[#E9EDEF] hover:border-[#25D366]/40'
                        }`}
                      >
                        <span className="truncate">{sub}</span>
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Actions */}
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() =>
                  openModule('create_ticket', {
                    ticketCat: selectedCategory.ticketCategory || selectedCategory.faqCategory || 'general',
                    subject: selectedSubcategory
                      ? `${selectedCategory.title}: ${selectedSubcategory}`
                      : `${selectedCategory.title} Help`,
                  })
                }
                className="px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <MessageSquarePlus className="w-4 h-4" />
                Submit Ticket
              </button>

              {selectedCategory.externalAction === 'update_center' && onOpenUpdateCenter && (
                <button
                  type="button"
                  onClick={onOpenUpdateCenter}
                  className="px-4 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4 text-[#25D366]" />
                  Open Update Center
                </button>
              )}

              {onOpenAiSupportChat && (
                <button
                  type="button"
                  onClick={onOpenAiSupportChat}
                  className="px-4 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Bot className="w-4 h-4 text-[#25D366]" />
                  Ask AI Support
                </button>
              )}
            </div>

            {/* Category-Specific FAQs */}
            {categoryDetailFaqs.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#8696A0] px-0.5">
                  Related FAQs
                </h3>
                {categoryDetailFaqs.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-[#111B21] border border-[#2A3942]"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(openFaqId === item.id ? null : item.id)}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left text-xs font-bold text-white"
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#8696A0] shrink-0 transition-transform ${
                          openFaqId === item.id ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {openFaqId === item.id && (
                      <p className="px-4 pb-3.5 text-xs text-[#AEBAC1] leading-relaxed">
                        {item.answer}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= 1. AI SUPPORT ================= */}
        {activeModule === 'ai' && (
          <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center shrink-0">
                <Bot className="w-6 h-6 text-[#25D366]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">NEXUS AI Support Assistant</h2>
                <p className="text-xs text-[#8696A0] mt-1">
                  Ask anything in <strong className="text-white">English, বাংলা, or Banglish</strong> about app updates, APK/PWA install, chat features, privacy, pets, or games.
                </p>
              </div>
            </div>
            <p className="text-[11px] text-[#AEBAC1] bg-[#0B141A] border border-[#2A3942] rounded-xl p-3">
              Privacy reminder: Never share passwords, OTP codes, or private keys in chat. Escalate to a human admin anytime inside the thread.
            </p>
            {onOpenAiSupportChat ? (
              <button
                type="button"
                onClick={onOpenAiSupportChat}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center justify-center gap-2"
              >
                <Bot className="w-4 h-4" />
                Open Live AI Support Chat
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openModule('create_ticket')}
                className="px-4 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
              >
                Create Support Ticket
              </button>
            )}
          </div>
        )}

        {/* ================= 2. LIVE HUMAN / CONTACT SUPPORT ================= */}
        {activeModule === 'human' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-base font-bold text-white">Live Human Support Team</h2>
                  <p className="text-xs text-[#8696A0] mt-1">{config.expectedReplyTimeText}</p>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    config.humanOnlineStatus === 'online'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                      : 'bg-slate-500/15 text-slate-300 border border-slate-500/30'
                  }`}
                >
                  {config.humanOnlineStatus === 'online'
                    ? 'Support Online'
                    : config.humanOnlineStatus === 'offline'
                      ? 'Offline — Leave a Ticket'
                      : 'Schedule Below'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3.5 space-y-1">
                  <p className="text-[#8696A0] flex items-center gap-1.5 font-semibold">
                    <Clock className="w-3.5 h-3.5 text-[#25D366]" /> Support Hours
                  </p>
                  <p className="text-white font-semibold">{config.supportHoursText}</p>
                </div>
                <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3.5 space-y-1">
                  <p className="text-[#8696A0] font-semibold">Support Email</p>
                  <p className="text-white font-semibold truncate">{config.supportEmail}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => openModule('create_ticket')}
                  className="px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold"
                >
                  Create Support Ticket
                </button>
                {onOpenAiSupportChat && (
                  <button
                    type="button"
                    onClick={onOpenAiSupportChat}
                    className="px-4 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-white"
                  >
                    Open Live Support Thread
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366] px-0.5">
                Direct Contact & Social Channels
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {enabledSocialLinks.map(renderSocialBrandCard)}
              </div>
            </div>
          </div>
        )}

        {/* ================= 3. CREATE TICKET ================= */}
        {activeModule === 'create_ticket' && (
          <form
            onSubmit={handleSubmitTicket}
            className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3.5"
          >
            <h2 className="text-base font-bold text-white">Create Support Ticket</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-[#8696A0] font-semibold">Category</span>
                <select
                  value={ticketCategory}
                  onChange={(e) => setTicketCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                >
                  {SUPPORT_FAQ_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                  <option value="nexus_bank_card">NEXUS Bank Card</option>
                  <option value="general">General</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-[#8696A0] font-semibold">Priority</span>
                <select
                  value={ticketPriority}
                  onChange={(e) => setTicketPriority(e.target.value as SupportTicketPriority)}
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
            </div>
            <label className="space-y-1 text-xs block">
              <span className="text-[#8696A0] font-semibold">Subject</span>
              <input
                type="text"
                required
                maxLength={140}
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                placeholder="Brief summary of your issue"
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </label>
            <label className="space-y-1 text-xs block">
              <span className="text-[#8696A0] font-semibold">Description</span>
              <textarea
                rows={4}
                required
                maxLength={3000}
                value={ticketDesc}
                onChange={(e) => setTicketDesc(e.target.value)}
                placeholder="Describe what happened. Do not include passwords or OTPs."
                className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white resize-none"
              />
            </label>
            {ticketNotice && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold ${
                  ticketNotice.ok
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}
              >
                {ticketNotice.msg}
              </div>
            )}
            <button
              type="submit"
              disabled={ticketBusy}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center gap-2"
            >
              <Send className="w-3.5 h-3.5" />
              {ticketBusy ? 'Submitting...' : 'Submit Ticket'}
            </button>
          </form>
        )}

        {/* ================= 4. MY TICKETS (NO NESTED VERTICAL SCROLL TRAP) ================= */}
        {activeModule === 'my_tickets' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {['all', 'open', 'pending', 'in_progress', 'waiting_for_user', 'resolved', 'closed'].map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTicketFilter(st)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        ticketFilter === st
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-[#111B21] border border-[#2A3942] text-[#AEBAC1]'
                      }`}
                    >
                      {st === 'all'
                        ? 'All'
                        : SUPPORT_TICKET_STATUS_LABELS[st as keyof typeof SUPPORT_TICKET_STATUS_LABELS]}
                    </button>
                  )
                )}
              </div>
              <button
                type="button"
                onClick={() => openModule('create_ticket')}
                className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" /> New Ticket
              </button>
            </div>

            {filteredTickets.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-8 text-center text-xs text-[#8696A0]">
                No tickets found for this filter.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2">
                  {filteredTickets.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTicketId(t.id)}
                      className={`w-full text-left rounded-2xl border p-4 transition-colors ${
                        selectedTicketId === t.id
                          ? 'bg-[#182229] border-[#25D366]/50'
                          : 'bg-[#111B21] border-[#2A3942] hover:bg-[#182229]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">{t.subject}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                            TICKET_STATUS_STYLE[t.status] || TICKET_STATUS_STYLE.open
                          }`}
                        >
                          {SUPPORT_TICKET_STATUS_LABELS[t.status] || t.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#8696A0] line-clamp-2 mt-1">{t.description}</p>
                      <div className="flex items-center justify-between text-[10px] text-[#8696A0] mt-2">
                        <span>#{t.id.slice(-6)} · {t.priority.toUpperCase()}</span>
                        <span>{new Date(t.updatedAtMs).toLocaleDateString()}</span>
                      </div>
                    </button>
                  ))}
                </div>

                {selectedTicket && (
                  <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">{selectedTicket.subject}</h3>
                      <p className="text-xs text-[#AEBAC1] mt-1 whitespace-pre-line">
                        {selectedTicket.description}
                      </p>
                    </div>
                    <div className="border-t border-[#2A3942] pt-3 space-y-2">
                      {ticketReplies.length === 0 ? (
                        <p className="text-xs text-[#8696A0]">No replies yet.</p>
                      ) : (
                        ticketReplies.map((r) => (
                          <div
                            key={r.id}
                            className={`rounded-xl p-2.5 text-xs ${
                              r.senderRole === 'admin'
                                ? 'bg-[#25D366]/10 border border-[#25D366]/30'
                                : 'bg-[#0B141A] border border-[#2A3942]'
                            }`}
                          >
                            <p className="font-bold text-[10px] text-[#25D366] mb-0.5">
                              {r.senderName} ({r.senderRole === 'admin' ? 'Support Team' : 'You'})
                            </p>
                            <p className="text-[#E9EDEF] whitespace-pre-line">{r.text}</p>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="flex items-center gap-2 w-full min-w-0">
                      <input
                        type="text"
                        value={ticketReplyInput}
                        onChange={(e) => setTicketReplyInput(e.target.value)}
                        placeholder="Add a reply..."
                        className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSendTicketReply()}
                        className="h-10 px-3.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold shrink-0"
                      >
                        Send
                      </button>
                    </div>
                    {selectedTicket.status === 'resolved' && !selectedTicket.rating && (
                      <div className="border-t border-[#2A3942] pt-3 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#8696A0]">Rate support resolution:</span>
                        <div className="flex gap-1">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => void rateSupportTicket({ ticketId: selectedTicket.id, rating: n })}
                              className="p-1 text-amber-400 hover:scale-110 transition-transform"
                              aria-label={`Rate ${n} stars`}
                            >
                              <Star className="w-4 h-4 fill-amber-400" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= 5. BUG REPORT ================= */}
        {activeModule === 'bug_report' && (
          <form
            onSubmit={handleSubmitBugReport}
            className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3.5"
          >
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Bug className="w-5 h-5 text-rose-400" /> Report a Bug
            </h2>
            <input
              type="text"
              required
              maxLength={120}
              value={bugSubject}
              onChange={(e) => setBugSubject(e.target.value)}
              placeholder="Bug title (e.g., APK download stuck at 50%)"
              className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
            />
            <textarea
              rows={3}
              required
              value={bugSteps}
              onChange={(e) => setBugSteps(e.target.value)}
              placeholder="Steps to reproduce..."
              className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white resize-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={bugExpected}
                onChange={(e) => setBugExpected(e.target.value)}
                placeholder="Expected behavior"
                className="h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
              />
              <input
                type="text"
                value={bugActual}
                onChange={(e) => setBugActual(e.target.value)}
                placeholder="Actual behavior"
                className="h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
              />
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3 text-[11px] text-[#8696A0]">
              <p className="font-bold text-[#AEBAC1] mb-1">Auto-attached Diagnostics (No secrets/passwords):</p>
              <p>
                Version: v{diagnosticsSnapshot.appVersion} · Platform: {diagnosticsSnapshot.platform} · Screen: {diagnosticsSnapshot.screen} · Online: {String(diagnosticsSnapshot.online)}
              </p>
            </div>
            {bugNotice && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold ${
                  bugNotice.ok
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}
              >
                {bugNotice.msg}
              </div>
            )}
            <button
              type="submit"
              disabled={bugBusy}
              className="px-5 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 disabled:opacity-50 text-white text-xs font-bold"
            >
              {bugBusy ? 'Submitting...' : 'Submit Bug Report'}
            </button>
          </form>
        )}

        {/* ================= 6. HELP CENTER ================= */}
        {activeModule === 'help_center' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={helpQuery}
                onChange={(e) => setHelpQuery(e.target.value)}
                placeholder="Search Help Center guides..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredHelpGuides.map((g) => (
                <div key={g.id} className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-1.5">
                  <h3 className="text-sm font-bold text-white">{g.title}</h3>
                  <p className="text-xs text-[#AEBAC1] leading-relaxed">{g.body}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= 7. FAQ (12 CATEGORIES) ================= */}
        {activeModule === 'faq' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqQuery}
                onChange={(e) => setFaqQuery(e.target.value)}
                placeholder="Search FAQs across all 12 categories..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-white"
              />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFaqCategory('all')}
                className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                  faqCategory === 'all'
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#111B21] border border-[#2A3942] text-[#AEBAC1]'
                }`}
              >
                All Categories
              </button>
              {SUPPORT_FAQ_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFaqCategory(cat.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
                    faqCategory === cat.id
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-[#111B21] border border-[#2A3942] text-[#AEBAC1]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div className="space-y-2">
              {filteredFaqs.length === 0 ? (
                <p className="text-xs text-[#8696A0] text-center py-6">No matching FAQs found.</p>
              ) : (
                filteredFaqs.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-[#111B21] border border-[#2A3942]"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(openFaqId === item.id ? null : item.id)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left text-xs font-bold text-white"
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#8696A0] shrink-0 transition-transform ${
                          openFaqId === item.id ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {openFaqId === item.id && (
                      <p className="px-4 pb-3.5 text-xs text-[#AEBAC1] leading-relaxed">
                        {item.answer}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ================= 8. SERVICE STATUS ================= */}
        {activeModule === 'service_status' && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-white">Live Service Health</h2>
                <p className="text-[11px] text-[#8696A0]">
                  {serviceStatus
                    ? `Last checked ${new Date(serviceStatus.checkedAtMs).toLocaleTimeString()}`
                    : 'Running live backend & Firebase probes...'}
                </p>
              </div>
              <button
                type="button"
                disabled={loadingStatus}
                onClick={() => void loadServiceStatus(true)}
                className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin text-[#25D366]' : ''}`} />
                Refresh
              </button>
            </div>

            {loadingStatus && !serviceStatus ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#AEBAC1]">
                <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                <span>Probing live endpoints...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(serviceStatus?.services || []).map((svc) => (
                  <div
                    key={svc.id}
                    className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{svc.name}</span>
                      {renderStatusBadge(svc.status)}
                    </div>
                    <p className="text-[11px] text-[#8696A0]">{svc.detail}</p>
                    <p className="text-[10px] text-[#8696A0] tabular-nums">
                      {svc.category}
                      {typeof svc.latencyMs === 'number' ? ` · ${svc.latencyMs}ms` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= 9. FEEDBACK & RATINGS ================= */}
        {activeModule === 'feedback' && (
          <form
            onSubmit={handleSubmitFeedback}
            className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4"
          >
            <h2 className="text-base font-bold text-white">Feedback & Experience Rating</h2>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setFbRating(star)}
                  className="p-1 transition-transform hover:scale-110"
                  aria-label={`${star} stars`}
                >
                  <Star
                    className={`w-7 h-7 ${
                      star <= fbRating ? 'text-amber-400 fill-amber-400' : 'text-[#2A3942]'
                    }`}
                  />
                </button>
              ))}
              <span className="text-xs font-bold text-amber-300 ml-2">{fbRating} / 5</span>
            </div>
            <select
              value={fbType}
              onChange={(e) => setFbType(e.target.value as 'feedback' | 'suggestion' | 'bug')}
              className="h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
            >
              <option value="feedback">General Feedback</option>
              <option value="suggestion">Feature Suggestion</option>
              <option value="bug">Issue Feedback</option>
            </select>
            <input
              type="text"
              required
              value={fbSubject}
              onChange={(e) => setFbSubject(e.target.value)}
              placeholder="Short title"
              className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
            />
            <textarea
              rows={3}
              required
              value={fbMessage}
              onChange={(e) => setFbMessage(e.target.value)}
              placeholder="Tell us what you love or what we can improve..."
              className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white resize-none"
            />
            {fbNotice && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold ${
                  fbNotice.ok
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}
              >
                {fbNotice.msg}
              </div>
            )}
            <button
              type="submit"
              disabled={fbBusy}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold"
            >
              {fbBusy ? 'Sending...' : 'Send Feedback'}
            </button>
          </form>
        )}

        {/* ================= 10. SOCIAL LINKS DIRECT VIEW ================= */}
        {activeModule === 'social_links' && (
          <div className="space-y-3">
            <p className="text-xs text-[#8696A0]">
              Connect with NEXUS CHAT PRO across all 9 official social and contact channels.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {enabledSocialLinks.map(renderSocialBrandCard)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
