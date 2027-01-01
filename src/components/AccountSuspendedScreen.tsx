import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Crown,
  Headphones,
  Home,
  Info,
  MessageSquareWarning,
  MoreVertical,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchMySupportChat,
  fetchMySuspensionStatus,
  sendMySupportChatMessage,
  submitUserAppeal,
  SuspensionSupportMessage,
  UserSuspensionAppeal,
  UserSuspensionRestriction,
} from '../services/ai360Service';
import { PortalDropdown } from './PortalDropdown';

interface Props {
  restriction: UserSuspensionRestriction;
  initialAppeals?: UserSuspensionAppeal[];
  onRestored: () => void;
  onSignOut: () => void;
}

function getTimeParts(targetMs: number, nowMs: number) {
  const diff = Math.max(0, targetMs - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return { diff, days, hours, mins, secs };
}

function pad2(n: number): string {
  return String(Math.max(0, n)).padStart(2, '0');
}

function formatDateBadge(ms: number): string {
  if (!ms || ms <= 0) return '—';
  const d = new Date(ms);
  const datePart = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} • ${timePart}`;
}

function formatReasonTitle(r: UserSuspensionRestriction): string {
  switch (r.triggerType) {
    case 'repeat_harassment':
      return 'Harassment / Abusive Language';
    case 'severe_harassment':
      return 'Severe Threat / Intimidation';
    case 'banned_phrase':
      return 'Blocked Safety Rule Violation';
    case 'spam':
      return 'Spam / Unwanted Messaging';
    case 'admin_manual':
      return r.permanent ? 'Permanent Ban by Admin' : 'Admin Moderation Action';
    default:
      return 'Harassment / Abusive Language';
  }
}

function formatDurationLabel(r: UserSuspensionRestriction): string {
  if (r.permanent) return 'Permanent';
  if (typeof r.durationHours === 'number' && r.durationHours > 0) {
    return `${r.durationHours} ${r.durationHours === 1 ? 'Hour' : 'Hours'}`;
  }
  const start = r.startedAtMs || r.updatedAtMs || 0;
  if (start > 0 && r.restrictedUntilMs > start) {
    const hrs = Math.max(1, Math.round((r.restrictedUntilMs - start) / 3_600_000));
    return `${hrs} ${hrs === 1 ? 'Hour' : 'Hours'}`;
  }
  return '24 Hours';
}

export const AccountSuspendedScreen: React.FC<Props> = ({
  restriction: initialRestriction,
  initialAppeals = [],
  onRestored,
  onSignOut,
}) => {
  const [restriction, setRestriction] = useState<UserSuspensionRestriction>(initialRestriction);
  const [appeals, setAppeals] = useState<UserSuspensionAppeal[]>(initialAppeals);
  const [supportMessages, setSupportMessages] = useState<SuspensionSupportMessage[]>([]);
  const [dailyWarningsUsed, setDailyWarningsUsed] = useState<number | null>(null);
  const [dailyWarningLimit, setDailyWarningLimit] = useState<number>(3);
  const [view, setView] = useState<'overview' | 'contact' | 'appeal'>('overview');
  const [showGuidelines, setShowGuidelines] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [appealText, setAppealText] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatRefreshing, setChatRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const autoRestoreTriggeredRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setRestriction(initialRestriction);
    autoRestoreTriggeredRef.current = false;
  }, [initialRestriction]);

  const applyStatus = useCallback(
    (status: Awaited<ReturnType<typeof fetchMySuspensionStatus>>) => {
      if (!status) return false;
      if (typeof status.serverTimeMs === 'number' && status.serverTimeMs > 0) {
        const offset = status.serverTimeMs - Date.now();
        setServerOffsetMs(offset);
        setNowMs(Date.now() + offset);
      }
      if (!status.suspended || !status.restriction) {
        onRestored();
        return true;
      }
      setRestriction(status.restriction);
      setAppeals(status.appeals || []);
      if (Array.isArray(status.supportMessages)) {
        setSupportMessages(status.supportMessages);
      }
      if (typeof status.dailyWarningsUsed === 'number') {
        setDailyWarningsUsed(status.dailyWarningsUsed);
      }
      if (typeof status.dailyWarningLimit === 'number') {
        setDailyWarningLimit(status.dailyWarningLimit);
      }
      return false;
    },
    [onRestored]
  );

  const handleRefresh = useCallback(
    async (silent = false) => {
      if (!silent) {
        setRefreshing(true);
        setError('');
        setNotice('');
      }
      try {
        const status = await fetchMySuspensionStatus();
        if (!status) {
          if (!silent) setError('Could not check your account status right now.');
          return;
        }
        const restored = applyStatus(status);
        if (!restored && !silent) setNotice('Status synced with server.');
      } catch {
        if (!silent) setError('Unable to reach server. Please try again.');
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [applyStatus]
  );

  // Trusted server-time countdown tick + automatic restore check at 0
  useEffect(() => {
    if (restriction.permanent) return;
    const timer = window.setInterval(() => {
      const trustedNow = Date.now() + serverOffsetMs;
      setNowMs(trustedNow);
      if (
        restriction.restrictedUntilMs > 0 &&
        trustedNow >= restriction.restrictedUntilMs &&
        !autoRestoreTriggeredRef.current
      ) {
        autoRestoreTriggeredRef.current = true;
        void handleRefresh(true);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [restriction.permanent, restriction.restrictedUntilMs, serverOffsetMs, handleRefresh]);

  useEffect(() => {
    void fetchMySuspensionStatus().then((status) => {
      applyStatus(status);
    });
  }, [applyStatus]);

  // Poll Admin contact chat every 12s while viewing Contact Admin
  useEffect(() => {
    if (view !== 'contact') return;
    let cancelled = false;
    const syncChat = async () => {
      try {
        const msgs = await fetchMySupportChat();
        if (!cancelled) setSupportMessages(msgs);
      } catch {
        // Silent retry
      }
    };
    void syncChat();
    const poll = window.setInterval(() => {
      void syncChat();
      void handleRefresh(true);
    }, 12000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [view, handleRefresh]);

  useEffect(() => {
    if (view === 'contact') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [supportMessages.length, view]);

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = appealText.trim();
    if (!clean) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      await submitUserAppeal({
        referenceId: restriction.incidentId || restriction.uid,
        referenceType: 'restriction',
        reason: clean,
      });
      setAppealText('');
      setNotice('Your appeal request has been sent to Admin.');
      applyStatus(await fetchMySuspensionStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit appeal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendAdminMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatInput.trim();
    if (!clean || chatSending) return;
    setChatSending(true);
    setError('');
    try {
      const updated = await sendMySupportChatMessage(clean);
      setSupportMessages(updated);
      setChatInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setChatSending(false);
    }
  };

  const handleRefreshChat = async () => {
    setChatRefreshing(true);
    setError('');
    try {
      setSupportMessages(await fetchMySupportChat());
    } catch {
      setError('Could not refresh chat right now.');
    } finally {
      setChatRefreshing(false);
    }
  };

  const isPermanent = Boolean(restriction.permanent);
  const hasPendingAppeal = appeals.some((a) => a.status === 'pending');
  const timeLeft = getTimeParts(restriction.restrictedUntilMs, nowMs);
  const startedMs = restriction.startedAtMs || restriction.updatedAtMs || 0;
  const adminRepliesCount = supportMessages.filter((m) => m.senderRole === 'admin').length;

  const handleHeaderBack = () => {
    if (view !== 'overview') {
      setView('overview');
      setError('');
      setNotice('');
      return;
    }
    onSignOut();
  };

  return (
    <div className="fixed inset-0 z-[9999] h-[100dvh] w-full bg-[#090F15] text-white overflow-y-auto overflow-x-hidden overscroll-y-contain scroll-smooth [-webkit-overflow-scrolling:touch]">
      <div className="w-full max-w-md mx-auto flex flex-col min-h-full px-5 pt-4 pb-10 relative">
        {/* Top Bar matching reference */}
        <header className="flex items-center justify-between h-12 shrink-0 relative z-20">
          <button
            type="button"
            onClick={handleHeaderBack}
            aria-label={view === 'overview' ? 'Go back to login' : 'Back to suspension details'}
            className="h-10 w-10 -ml-2 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 active:scale-95 transition"
          >
            {view === 'overview' ? (
              <ChevronLeft className="h-6 w-6" />
            ) : (
              <ArrowLeft className="h-5 w-5" />
            )}
          </button>

          <div className="flex items-center gap-2 select-none">
            <div className="relative flex items-center justify-center">
              <Crown className="h-3.5 w-3.5 text-amber-400 fill-amber-400 absolute -top-2.5 left-1/2 -translate-x-1/2 -rotate-12" />
              <div className="h-7 w-7 rounded-full rounded-bl-sm bg-[#22C55E] flex items-center justify-center font-black text-sm text-[#090F15] shadow-md shadow-emerald-500/20">
                N
              </div>
            </div>
            <span className="text-[15px] font-extrabold tracking-wide text-white">
              NEXUS CHAT <span className="text-[#22C55E]">PRO</span>
            </span>
          </div>

          <div className="relative">
            <button
              ref={menuBtnRef}
              type="button"
              data-no-ripple="true"
              data-no-sink="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu((p) => !p);
              }}
              aria-label="More options"
              aria-expanded={showMenu}
              aria-haspopup="menu"
              className="h-10 w-10 -mr-2 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 transition"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
            <PortalDropdown
              open={showMenu}
              onClose={() => setShowMenu(false)}
              anchorRef={menuBtnRef}
              className="w-48 rounded-2xl border border-white/10 bg-[#141D26] shadow-2xl py-1.5 text-xs"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShowMenu(false);
                  void handleRefresh(false);
                }}
                className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 flex items-center gap-2.5 text-slate-100"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Check Status
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShowMenu(false);
                  setView('appeal');
                }}
                className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 flex items-center gap-2.5 text-slate-100"
              >
                <Send className="h-3.5 w-3.5" />
                Submit Appeal
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShowMenu(false);
                  setShowGuidelines(true);
                }}
                className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 flex items-center gap-2.5 text-slate-100"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Guidelines
              </button>
              <div className="my-1 border-t border-white/10" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShowMenu(false);
                  onSignOut();
                }}
                className="w-full px-3.5 py-2.5 text-left hover:bg-rose-500/15 flex items-center gap-2.5 text-rose-300"
              >
                <Home className="h-3.5 w-3.5" />
                Go to Login
              </button>
            </PortalDropdown>
          </div>
        </header>

        {/* Global status messages */}
        {error && (
          <div className="mt-2 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* VIEW 1: OVERVIEW (EXACTLY INSPIRED BY REFERENCE MOCKUP) */}
        {view === 'overview' && (
          <div className="flex-1 flex flex-col justify-between gap-4 pt-3">
            <div className="space-y-4">
              {/* Hero Blue Shield + Padlock + Red Alert Badge */}
              <div className="flex flex-col items-center text-center pt-1">
                <div className="relative w-40 h-32 flex items-center justify-center mb-1">
                  {/* Soft cloud blob behind shield */}
                  <div className="absolute w-32 h-20 rounded-full bg-[#192433] -left-0.5 bottom-4 blur-[1px]" />
                  <div className="absolute w-24 h-20 rounded-full bg-[#1D2A3C] right-2 top-3 blur-[1px]" />
                  {/* Subtle radiating lines top-right */}
                  <svg
                    className="absolute top-1 right-4 w-12 h-12 text-[#33465E] animate-pulse"
                    viewBox="0 0 48 48"
                    fill="none"
                  >
                    <path d="M10 18L18 6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                    <path d="M20 22L36 14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                    <path d="M23 31L40 31" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                  {/* Main Shield SVG */}
                  <svg
                    className="relative z-10 w-24 h-28 drop-shadow-[0_12px_28px_rgba(14,116,255,0.45)]"
                    viewBox="0 0 96 112"
                    fill="none"
                  >
                    <defs>
                      <linearGradient id="nexusShieldGrad" x1="12" y1="8" x2="84" y2="104" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor={isPermanent ? '#EF4444' : '#3B82F6'} />
                        <stop offset="100%" stopColor={isPermanent ? '#B91C1C' : '#1D4ED8'} />
                      </linearGradient>
                    </defs>
                    <path
                      d="M48 6L12 20V50C12 74.5 27.6 96.6 48 104C68.4 96.6 84 74.5 84 50V20L48 6Z"
                      fill="url(#nexusShieldGrad)"
                    />
                    <path
                      d="M48 14L20 25V49C20 69.5 32.3 87.9 48 94.5C63.7 87.9 76 69.5 76 49V25L48 14Z"
                      fill="white"
                      fillOpacity="0.1"
                    />
                    {/* Padlock shackle */}
                    <path
                      d="M36 48V40C36 33.4 41.4 28 48 28C54.6 28 60 33.4 60 40V48"
                      stroke="white"
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                    {/* Padlock body */}
                    <rect x="30" y="46" width="36" height="28" rx="6" fill="white" />
                    <circle cx="48" cy="58" r="4" fill={isPermanent ? '#B91C1C' : '#1D4ED8'} />
                    <path
                      d="M46.5 60H49.5L50.5 67H45.5L46.5 60Z"
                      fill={isPermanent ? '#B91C1C' : '#1D4ED8'}
                    />
                  </svg>
                  {/* Red exclamation badge */}
                  <div className="absolute right-7 bottom-2.5 z-20 h-11 w-11 rounded-full bg-[#EF4444] border-[3px] border-[#090F15] shadow-lg shadow-rose-600/40 flex items-center justify-center animate-pulse">
                    <span className="text-2xl font-black text-white leading-none">!</span>
                  </div>
                </div>

                <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-white">
                  {isPermanent ? 'Account Banned' : 'Account Suspended'}
                </h1>
                <p className="mt-2 text-[14px] leading-relaxed text-[#9BA8B7] max-w-[320px]">
                  {isPermanent
                    ? 'Your NEXUS account has been permanently banned due to severe or repeated violations of our community guidelines.'
                    : 'Your NEXUS account has been temporarily suspended due to a violation of our community guidelines.'}
                </p>
              </div>

              {/* Stacked Info Card */}
              <div className="rounded-2xl bg-[#131B24] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden shadow-lg">
                {/* Reason */}
                <div className="flex items-start gap-3.5 px-4 py-3.5">
                  <div className="h-9 w-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[#EF4444]">
                    <Ban className="h-6 w-6 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-medium text-[#9BA8B7]">Reason</div>
                    <div className="text-[15px] font-bold text-white leading-snug mt-0.5">
                      {formatReasonTitle(restriction)}
                    </div>
                  </div>
                </div>

                {/* Duration + Live Server Countdown */}
                <div className="flex items-start gap-3.5 px-4 py-3.5">
                  <div className="h-9 w-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[#DCE3EC]">
                    <Clock className="h-6 w-6 stroke-[2]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[#9BA8B7]">Suspension Duration</span>
                      {!isPermanent && timeLeft.diff > 0 && (
                        <span className="font-mono text-[11px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/25 px-2 py-0.5 rounded-lg">
                          {pad2(timeLeft.days * 24 + timeLeft.hours)}:{pad2(timeLeft.mins)}:{pad2(timeLeft.secs)}
                        </span>
                      )}
                    </div>
                    <div className="text-[15px] font-bold text-white leading-snug mt-0.5">
                      {formatDurationLabel(restriction)}
                    </div>
                  </div>
                </div>

                {/* Suspension Ends & Starts */}
                <div className="flex items-start gap-3.5 px-4 py-3.5">
                  <div className="h-9 w-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[#DCE3EC]">
                    <Calendar className="h-6 w-6 stroke-[2]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-medium text-[#9BA8B7]">
                      {isPermanent ? 'Status' : 'Suspension Ends'}
                    </div>
                    <div className="text-[15px] font-bold text-white leading-snug mt-0.5">
                      {isPermanent
                        ? 'Permanent Ban (Admin Review Only)'
                        : timeLeft.diff <= 0
                          ? 'Expired — Restoring now...'
                          : formatDateBadge(restriction.restrictedUntilMs)}
                    </div>
                    {startedMs > 0 && (
                      <div className="text-[11px] text-[#6E7E91] mt-0.5">
                        Started: {formatDateBadge(startedMs)}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Exact Offending SMS / Threat Card (explicitly requested by user) */}
              <div className="rounded-2xl bg-[#1A1318] border border-rose-500/30 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-300">
                    <MessageSquareWarning className="h-4 w-4 shrink-0" />
                    <span>Message / Threat Evidence</span>
                  </div>
                  {dailyWarningsUsed !== null && !isPermanent && (
                    <span className="text-[10px] font-semibold text-amber-200 bg-amber-500/15 px-2 py-0.5 rounded-md">
                      Warnings {dailyWarningsUsed}/{dailyWarningLimit}
                    </span>
                  )}
                </div>
                {restriction.offendingMessage ? (
                  <div className="rounded-xl bg-black/35 border border-rose-500/25 px-3 py-2.5 text-[13px] font-semibold text-white break-words">
                    &ldquo;{restriction.offendingMessage}&rdquo;
                  </div>
                ) : (
                  <div className="text-[12px] text-rose-100/90 leading-relaxed">
                    {restriction.reason}
                  </div>
                )}
                {restriction.offendingMessage && (
                  <div className="text-[11px] text-[#B8C2CC] leading-relaxed">
                    {restriction.reason}
                  </div>
                )}
                {restriction.matchedPhrase && (
                  <div className="text-[10px] text-amber-200/90">
                    Matched rule: <span className="font-mono">{restriction.matchedPhrase}</span>
                  </div>
                )}
              </div>

              {/* Info Banner */}
              <div className="rounded-2xl bg-[#131B24] border border-white/[0.06] px-4 py-3 flex items-center gap-3">
                <div className="h-7 w-7 rounded-full bg-[#1D4ED8]/25 text-[#3B82F6] flex items-center justify-center shrink-0">
                  <Info className="h-4 w-4" />
                </div>
                <p className="text-[12.5px] leading-snug text-[#CBD5E1]">
                  {isPermanent
                    ? 'Normal messaging and app features are blocked. Only an Admin can lift this permanent ban.'
                    : 'You will be able to use all features again after the suspension expires.'}
                </p>
              </div>

              {/* Community Guidelines */}
              <div className="px-1 flex items-start gap-3">
                <div className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 text-[#0A84FF] mt-0.5">
                  <ShieldCheck className="h-6 w-6 fill-[#0A84FF]/20" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-[14px] font-bold text-white">Community Guidelines</div>
                  <p className="text-[12px] leading-relaxed text-[#9BA8B7]">
                    Please avoid using abusive language, harassment, threats, or any form of harmful content.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowGuidelines(true)}
                    className="text-[12px] font-semibold text-[#3B82F6] hover:text-[#60A5FA] transition inline-flex items-center gap-1 pt-0.5"
                  >
                    Learn more about our guidelines →
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Actions matching reference */}
            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={() => setView('contact')}
                className="w-full h-14 rounded-2xl bg-[#0A84FF] hover:bg-[#1E90FF] active:scale-[0.99] transition flex items-center justify-center gap-3 shadow-lg shadow-blue-600/25 relative"
              >
                <Headphones className="h-5 w-5 text-white shrink-0" />
                <div className="text-left leading-tight">
                  <div className="text-[15px] font-bold text-white">Contact Admin</div>
                  <div className="text-[11px] text-white/85 font-medium">
                    Talk with our team for support
                  </div>
                </div>
                {adminRepliesCount > 0 && (
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 h-5 min-w-5 px-1.5 rounded-full bg-emerald-400 text-[#060B10] text-[10px] font-extrabold flex items-center justify-center">
                    {adminRepliesCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className="w-full h-12 rounded-2xl bg-[#18212B] hover:bg-[#212D3B] border border-white/[0.08] active:scale-[0.99] transition flex items-center justify-center gap-2.5 text-[14px] font-semibold text-white"
              >
                <Home className="h-4 w-4 text-white/90" />
                <span>Go Back</span>
              </button>
            </div>
          </div>
        )}

        {/* VIEW 2: DEDICATED ADMIN CONTACT SUPPORT CHAT */}
        {view === 'contact' && (
          <div className="flex-1 flex flex-col pt-3 gap-3 min-h-0">
            <div className="rounded-2xl bg-[#131B24] border border-white/[0.08] px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-full bg-[#0A84FF]/20 border border-[#0A84FF]/40 flex items-center justify-center text-[#3B82F6] shrink-0">
                  <Headphones className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">Official NEXUS Admin</div>
                  <div className="text-[11px] text-emerald-300">
                    Support &amp; Unsuspend Review Chat
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshChat()}
                disabled={chatRefreshing}
                className="h-8 px-2.5 rounded-xl bg-white/5 border border-white/10 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5 hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${chatRefreshing ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {restriction.offendingMessage && (
              <div className="rounded-xl bg-[#1A1318] border border-rose-500/25 px-3.5 py-2 text-[11px] text-rose-100">
                <span className="font-semibold text-rose-300">Blocked SMS: </span>
                &ldquo;{restriction.offendingMessage}&rdquo;
              </div>
            )}

            <div className="flex-1 min-h-[260px] max-h-[50dvh] rounded-2xl bg-[#0D141C] border border-white/[0.06] overflow-y-auto p-3.5 space-y-2.5">
              {supportMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-5 py-10 space-y-2">
                  <Headphones className="h-8 w-8 text-[#475569]" />
                  <p className="text-xs font-semibold text-slate-200">
                    Write to the official NEXUS Admin
                  </p>
                  <p className="text-[11px] text-[#8696A0]">
                    Explain what happened or request an early unsuspend review. Only this support conversation is active while your account is restricted.
                  </p>
                </div>
              ) : (
                supportMessages.map((msg) => {
                  const isUser = msg.senderRole === 'user';
                  return (
                    <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                          isUser
                            ? 'bg-[#0A84FF] text-white rounded-br-sm'
                            : 'bg-[#1B2632] text-slate-100 border border-emerald-500/30 rounded-bl-sm'
                        }`}
                      >
                        {!isUser && (
                          <div className="text-[10px] font-bold text-emerald-300 mb-0.5">
                            {msg.senderLabel || 'NEXUS Admin'}
                          </div>
                        )}
                        <p>{msg.text}</p>
                      </div>
                      <span className="text-[9px] text-[#64748B] mt-0.5 px-1">
                        {new Date(msg.createdAtMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={(e) => void handleSendAdminMessage(e)} className="flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={600}
                placeholder="Explain your situation to Admin..."
                className="flex-1 h-12 rounded-2xl bg-[#131B24] border border-white/10 px-4 text-xs text-white placeholder:text-[#6E7E91] focus:outline-none focus:border-[#0A84FF]"
              />
              <button
                type="submit"
                disabled={chatSending || !chatInput.trim()}
                className="h-12 px-4 rounded-2xl bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
              >
                <Send className="h-4 w-4" />
                Send
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setView('appeal')}
                className="h-11 rounded-2xl bg-[#18212B] border border-white/10 text-xs font-semibold text-white hover:bg-[#212D3B]"
              >
                Formal Appeal
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="h-11 rounded-2xl bg-[#18212B] border border-white/10 text-xs font-semibold text-white hover:bg-[#212D3B] inline-flex items-center justify-center gap-1.5"
              >
                <Home className="h-3.5 w-3.5" />
                Go Back
              </button>
            </div>
          </div>
        )}

        {/* VIEW 3: FORMAL APPEAL */}
        {view === 'appeal' && (
          <div className="flex-1 flex flex-col pt-3 gap-4">
            <div className="rounded-2xl bg-[#131B24] border border-white/[0.08] p-4 space-y-3">
              <h2 className="text-base font-bold text-white">Submit Formal Appeal</h2>
              {appeals.length > 0 && (
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {appeals.map((apl) => (
                    <div key={apl.id} className="rounded-xl bg-[#090F15] border border-white/10 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[#9BA8B7]">{formatDateBadge(apl.createdAtMs)}</span>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                            apl.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : apl.status === 'rejected'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-cyan-500/20 text-cyan-300'
                          }`}
                        >
                          {apl.status}
                        </span>
                      </div>
                      <p className="text-white break-words">{apl.reason}</p>
                      {apl.decisionNote && (
                        <p className="text-[11px] text-amber-200">Admin note: {apl.decisionNote}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {restriction.allowAppeal !== false ? (
                hasPendingAppeal ? (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3.5 text-xs text-cyan-200">
                    Your appeal is currently pending Admin review. You can also message Admin directly under Contact Admin.
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleSubmitAppeal(e)} className="space-y-3">
                    <textarea
                      value={appealText}
                      onChange={(e) => setAppealText(e.target.value)}
                      rows={4}
                      maxLength={500}
                      placeholder="Explain why you believe this suspension should be lifted..."
                      className="w-full rounded-xl bg-[#090F15] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-[#6E7E91] focus:outline-none focus:border-[#0A84FF]"
                    />
                    <button
                      type="submit"
                      disabled={submitting || !appealText.trim()}
                      className="w-full h-12 rounded-2xl bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" />
                      {submitting ? 'Submitting...' : 'Submit Appeal'}
                    </button>
                  </form>
                )
              ) : (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>Formal appeals are disabled for this permanent ban. You can still message Admin in Contact Admin.</span>
                </div>
              )}
            </div>

            <div className="mt-auto grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setView('contact')}
                className="h-12 rounded-2xl bg-[#0A84FF] text-xs font-bold text-white"
              >
                Contact Admin
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="h-12 rounded-2xl bg-[#18212B] border border-white/10 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
              >
                <Home className="h-4 w-4" />
                Go Back
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Community Guidelines Modal */}
      {showGuidelines && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#131B24] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <ShieldCheck className="h-5 w-5 text-[#0A84FF]" />
                <span>NEXUS Community Guidelines</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuidelines(false)}
                className="h-8 w-8 rounded-full hover:bg-white/10 flex items-center justify-center text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="space-y-2.5 text-xs text-[#CBD5E1] leading-relaxed">
              <li>• <strong className="text-white">No Abusive Language or Insults:</strong> Respect every member in Bangla, Banglish, or English.</li>
              <li>• <strong className="text-white">No Threats or Intimidation:</strong> Any threat of harm, blackmail, or leaking private info is strictly prohibited.</li>
              <li>• <strong className="text-white">3–4 Warning Policy:</strong> Up to 3 warnings in 24 hours; the 4th violation triggers an automatic 24-hour suspension.</li>
              <li>• <strong className="text-white">Auto-Restore &amp; Appeals:</strong> Temporary suspensions lift automatically after expiry. Contact Admin anytime if a warning was a mistake.</li>
            </ul>
            <button
              type="button"
              onClick={() => setShowGuidelines(false)}
              className="w-full h-11 rounded-2xl bg-[#0A84FF] text-xs font-bold text-white"
            >
              Understood
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
