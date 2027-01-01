import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  Check,
  Compass,
  Copy,
  Headphones,
  ImagePlus,
  MoreVertical,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useAppGuide } from '../contexts/GuideContext';
import { VerifiedBadge } from './VerifiedBadge';
import { PortalDropdown } from './PortalDropdown';
import {
  AiJobRecord,
  AiSupportAssistantConfig,
  SupportConversationDoc,
  SupportMessageRecord,
  SupportRequestRecord,
} from '../types';
import {
  clearMySupportMemory,
  clearMySupportThread,
  escalateSupportToHumanAdmin,
  fetchMySupportMemory,
  saveSupportUserMessageOnly,
  SupportConversationMemoryState,
} from '../services/supportKnowledgeService';
import {
  makeClientRequestId,
  retryBackgroundAiJob,
  submitBackgroundAiJob,
  subscribeUserAiJobs,
} from '../services/aiJobService';
import { compressImageFile } from '../services/chatMediaService';
import { APP_VERSION } from '../version';

interface SupportAiThreadViewProps {
  uid: string;
  userName: string;
  userHandle: string;
  userEmail: string;
  assistantConfig: AiSupportAssistantConfig;
  conversation: SupportConversationDoc | null;
  messages: SupportMessageRecord[];
  myRequests: SupportRequestRecord[];
  superAdminOnline: boolean;
  adminChatVisibleToUser: boolean;
  onBack: () => void;
}

const QUICK_SUPPORT_TOPICS = [
  'How do WhatsApp-style large emojis & Stories work?',
  'How do I connect Spotify inside Discover Music?',
  'Where can I check for App Updates & About App info?',
  'How do I secure my account with Passkeys & Privacy settings?',
];

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const SupportAiThreadView: React.FC<SupportAiThreadViewProps> = ({
  uid,
  userName,
  userHandle,
  userEmail,
  assistantConfig,
  conversation,
  messages,
  myRequests,
  superAdminOnline,
  adminChatVisibleToUser,
  onBack,
}) => {
  const { openDrawer: openGuideDrawer } = useAppGuide();
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const [noticeBanner, setNoticeBanner] = useState('');
  const [lastFailedRequest, setLastFailedRequest] = useState<{
    text: string;
    imageDataUrl?: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [memoryState, setMemoryState] = useState<SupportConversationMemoryState | null>(null);
  const [memoryExpanded, setMemoryExpanded] = useState(false);
  const [followUpSuggestions, setFollowUpSuggestions] = useState<string[]>([]);

  const [activeSupportJob, setActiveSupportJob] = useState<AiJobRecord | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const isHumanMode = conversation?.handlerMode === 'human_admin';
  const activeTicket = myRequests.find(
    (r) => r.status === 'pending' || r.status === 'in_progress'
  );

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (input) {
      el.style.height = `${Math.min(el.scrollHeight, 116)}px`;
    }
  }, [input]);

  useEffect(() => {
    let active = true;
    void fetchMySupportMemory().then((mem) => {
      if (active && mem) setMemoryState(mem);
    });
    const unsubJobs = subscribeUserAiJobs(uid, (jobs) => {
      if (!active) return;
      const latest = jobs.find((j) => j.kind === 'support_ai') || null;
      setActiveSupportJob(latest);
      if (latest && (latest.status === 'pending' || latest.status === 'processing' || latest.status === 'generating')) {
        setSending(true);
      } else if (latest && latest.status === 'completed') {
        setSending(false);
      } else if (latest && latest.status === 'failed' && Date.now() - latest.updatedAtMs < 60_000) {
        setSending(false);
        if (latest.error) setErrorBanner(latest.error);
      }
    });
    return () => {
      active = false;
      unsubJobs();
    };
  }, [uid]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 960, 0.72);
      if (compressed.length > 340_000) {
        setErrorBanner('Image is still too large. Please pick a smaller screenshot.');
        return;
      }
      setAttachedImage(compressed);
      setErrorBanner('');
    } catch {
      setErrorBanner('Could not process selected image.');
    }
  };

  const handleSend = async (overrideText?: string, overrideImage?: string) => {
    const clean = (overrideText ?? input).trim();
    const pendingImg = overrideImage ?? attachedImage;
    if (!clean && !pendingImg) return;
    if (sending) return;

    setSending(true);
    setErrorBanner('');
    setNoticeBanner('');
    setLastFailedRequest(null);
    if (!overrideText) setInput('');
    if (!overrideImage) setAttachedImage('');

    try {
      const saved = await saveSupportUserMessageOnly({
        uid,
        userName,
        userHandle,
        userEmail,
        text: clean,
        imageDataUrl: pendingImg || undefined,
      });

      if (saved.handlerMode === 'human_admin') {
        setNoticeBanner('Delivered directly to the Super Admin.');
        setSending(false);
        return;
      }

      if (!assistantConfig.aiSupportEnabled) {
        setNoticeBanner('AI Support is disabled. Your message is queued for the Super Admin.');
        setSending(false);
        return;
      }

      const job = await submitBackgroundAiJob({
        kind: 'support_ai',
        clientRequestId: makeClientRequestId('support'),
        payload: {
          message: clean,
          imageDataUrl: pendingImg || undefined,
          userName,
          userHandle,
          history: messages.slice(-20).map((m) => ({
            role: m.senderRole === 'user' ? 'user' : 'assistant',
            text: m.text.slice(0, 1200),
          })),
        },
      });
      setActiveSupportJob(job);
    } catch (err) {
      setSending(false);
      const raw = err instanceof Error ? err.message : 'Unable to send support message right now.';
      setErrorBanner(
        raw.trim().startsWith('{')
          ? 'Support AI is experiencing temporary high demand. Please tap Retry in a moment.'
          : raw
      );
      setLastFailedRequest({ text: clean, imageDataUrl: pendingImg || undefined });
      if (!overrideText) setInput(clean);
      if (!overrideImage) setAttachedImage(pendingImg);
    }
  };

  const handleEscalateToHuman = async () => {
    if (escalating) return;
    setEscalating(true);
    setErrorBanner('');
    setNoticeBanner('');
    try {
      const reqId = await escalateSupportToHumanAdmin({
        uid,
        userName,
        userHandle,
        userEmail,
        subject: activeTicket?.subject || 'Human Super Admin Assistance Requested',
        reason: input.trim() || 'User requested direct review from the Super Admin.',
        history: messages,
      });
      setNoticeBanner(
        `Ticket #${reqId} submitted. The Super Admin has been notified and can reply directly here.`
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Could not create human support request.'
      );
    } finally {
      setEscalating(false);
      setMenuOpen(false);
    }
  };

  const handleClearThread = async () => {
    setMenuOpen(false);
    try {
      await clearMySupportThread(uid);
      setMemoryState(null);
      setMemoryExpanded(false);
      setFollowUpSuggestions([]);
      setNoticeBanner('Support conversation history and remembered context cleared.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to clear conversation.');
    }
  };

  const handleResetMemoryOnly = async () => {
    await clearMySupportMemory();
    setMemoryState(null);
    setMemoryExpanded(false);
    setFollowUpSuggestions([]);
    setNoticeBanner('Agent conversation memory reset.');
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const assistantDisplayName = assistantConfig.assistantName || 'NEXUS AI SUPPORT';
  const assistantDisplayBadge = assistantConfig.assistantBadge || 'Verified AI Assistant';

  return (
    <div className="flex flex-col h-full w-full bg-[#EFEAE2] dark:bg-[#0B141A] relative">
      {/* Header */}
      <header className="relative z-20 shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 bg-[#F0F2F5] dark:bg-[#202C33] border-b border-slate-200 dark:border-[#2A3942]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="md:hidden p-2 -ml-1 rounded-full hover:bg-black/5 dark:hover:bg-white/5 text-slate-600 dark:text-[#AEBAC1]"
            aria-label="Back to chats"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="relative shrink-0 w-10 h-10 rounded-full bg-gradient-to-br from-[#00A884] via-[#0082FB] to-[#6366F1] flex items-center justify-center text-white shadow-sm">
            {isHumanMode ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <Headphones className="w-5 h-5" />
            )}
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#F0F2F5] dark:border-[#202C33] ${
                isHumanMode || superAdminOnline ? 'bg-[#25D366]' : 'bg-[#53BDEB]'
              }`}
            />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-semibold text-[15px] text-slate-900 dark:text-[#E9EDEF] truncate">
                {isHumanMode
                  ? adminChatVisibleToUser && conversation?.activeAdminName
                    ? conversation.activeAdminName
                    : 'Super Admin Support'
                  : assistantDisplayName}
              </h2>
              <VerifiedBadge size="sm" />
              <span className="px-1.5 py-0.5 rounded bg-[#00A884]/15 text-[#008069] dark:text-[#25D366] text-[10px] font-semibold">
                {isHumanMode ? 'SUPER ADMIN' : assistantDisplayBadge}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-500 dark:text-[#8696A0] truncate">
              {isHumanMode
                ? 'Human Super Admin joined this support thread'
                : superAdminOnline
                  ? 'Smart Support Ready • Super Admin Online'
                  : '24/7 Smart Offline AI Support • Escalates complex issues'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          {!activeTicket ? (
            <button
              type="button"
              onClick={handleEscalateToHuman}
              disabled={escalating}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00A884]/15 hover:bg-[#00A884]/25 text-[#008069] dark:text-[#25D366] text-xs font-medium transition-colors"
            >
              <UserCheck className="w-3.5 h-3.5" />
              {escalating ? 'Requesting...' : 'Request Human Admin'}
            </button>
          ) : (
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-medium">
              Ticket {activeTicket.status === 'in_progress' ? 'In Review' : 'Pending'}: #
              {activeTicket.id.slice(-6)}
            </span>
          )}

          <button
            type="button"
            onClick={() => openGuideDrawer('guides')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-medium transition-colors"
            title="Open Interactive Step-by-Step App Guide"
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Guide</span>
          </button>
          <button
            ref={menuBtnRef}
            type="button"
            data-no-ripple="true"
            data-no-sink="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((v) => !v);
            }}
            className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/5 text-slate-600 dark:text-[#AEBAC1]"
            aria-label="Support options"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          <PortalDropdown
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            anchorRef={menuBtnRef}
            className="w-56 rounded-xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-xl py-1.5"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void handleEscalateToHuman();
              }}
              disabled={escalating}
              className="w-full px-3.5 py-2 text-left text-sm text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229] flex items-center gap-2"
            >
              <UserCheck className="w-4 h-4 text-[#00A884]" />
              Request Human Admin
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void handleClearThread();
              }}
              className="w-full px-3.5 py-2 text-left text-sm text-rose-600 dark:text-rose-400 hover:bg-slate-100 dark:hover:bg-[#182229] flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Clear Support History
            </button>
          </PortalDropdown>
        </div>
      </header>

      {/* Banners */}
      {isHumanMode && (
        <div className="px-3 py-1.5 bg-emerald-500/15 border-b border-emerald-500/20 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            Human Super Admin takeover active — your messages are delivered directly to the Administrator.
          </span>
        </div>
      )}

      {errorBanner && (
        <div className="px-3 py-2 bg-rose-500/15 border-b border-rose-500/25 text-rose-700 dark:text-rose-200 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{errorBanner}</span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {activeSupportJob?.status === 'failed' && activeSupportJob.retryAvailable ? (
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  const lastUserMsg = [...messages].reverse().find((m) => m.senderRole === 'user');
                  const retryMessage =
                    lastFailedRequest?.text?.trim() ||
                    lastUserMsg?.text?.trim() ||
                    (activeSupportJob.promptPreview !== '[Image Prompt]'
                      ? activeSupportJob.promptPreview
                      : '');
                  const retryImage = lastFailedRequest?.imageDataUrl || lastUserMsg?.imageDataUrl;
                  const compactHistory = messages
                    .filter((m) => m.id !== lastUserMsg?.id)
                    .slice(-20)
                    .map((m) => ({
                      role: m.senderRole === 'user' ? 'user' : 'assistant',
                      text: m.text.slice(0, 1200),
                    }));

                  setErrorBanner('');
                  setSending(true);
                  void retryBackgroundAiJob(activeSupportJob.id, {
                    kind: 'support_ai',
                    fallbackPayload: {
                      message: retryMessage,
                      imageDataUrl: retryImage,
                      userName,
                      userHandle,
                      history: compactHistory,
                    },
                  })
                    .then((updatedJob) => {
                      setActiveSupportJob(updatedJob);
                      if (updatedJob.status === 'failed') {
                        setSending(false);
                        setErrorBanner(
                          updatedJob.error || 'Unable to retry. Please resend your support message.'
                        );
                      } else if (updatedJob.status === 'completed') {
                        setSending(false);
                      }
                    })
                    .catch((e) => {
                      setSending(false);
                      setErrorBanner(e instanceof Error ? e.message : 'Retry failed.');
                    });
                }}
                className="px-2.5 py-1 rounded-full bg-rose-500 hover:bg-rose-600 text-white font-semibold text-[11px] disabled:opacity-50"
              >
                Retry Job
              </button>
            ) : (
              lastFailedRequest && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() =>
                    void handleSend(lastFailedRequest.text, lastFailedRequest.imageDataUrl)
                  }
                  className="px-2.5 py-1 rounded-full bg-rose-500 hover:bg-rose-600 text-white font-semibold text-[11px] disabled:opacity-50"
                >
                  Retry
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => {
                setErrorBanner('');
                setLastFailedRequest(null);
              }}
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {noticeBanner && (
        <div className="px-3 py-2 bg-[#00A884]/15 border-b border-[#00A884]/25 text-[#008069] dark:text-[#25D366] text-xs flex items-center justify-between gap-2">
          <span>{noticeBanner}</span>
          <button type="button" onClick={() => setNoticeBanner('')}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!isHumanMode && (messages.length > 0 || (memoryState && (memoryState.summaryFacts.length > 0 || memoryState.turnCount > 0))) && (
        <div className="px-3 py-1.5 bg-white/80 dark:bg-[#182229]/90 border-b border-slate-200/70 dark:border-[#2A3942] text-[11.5px]">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setMemoryExpanded((v) => !v)}
              className="flex items-center gap-1.5 text-[#008069] dark:text-[#25D366] font-medium truncate"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Context Memory Active · {Math.max(messages.length, memoryState?.turnCount || 0)} turns remembered
                {memoryState && memoryState.summaryFacts.length > 0
                  ? ` · ${memoryState.summaryFacts.length} key facts`
                  : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleResetMemoryOnly()}
              className="text-[11px] text-slate-500 dark:text-[#8696A0] hover:text-rose-500 shrink-0"
            >
              Reset Memory
            </button>
          </div>
          {memoryExpanded && memoryState && memoryState.summaryFacts.length > 0 && (
            <div className="mt-1.5 pt-1.5 border-t border-slate-200/60 dark:border-[#2A3942]/80 flex flex-wrap gap-1.5">
              {memoryState.summaryFacts.map((fact, idx) => (
                <span
                  key={`${fact}-${idx}`}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB] text-[11px]"
                >
                  {fact}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3">
        {/* Welcome Card */}
        <div className="max-w-xl mx-auto rounded-2xl bg-white/95 dark:bg-[#182229]/95 border border-slate-200/80 dark:border-[#2A3942] p-4 shadow-xs text-center space-y-2.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#00A884]/10 text-[#008069] dark:text-[#25D366] text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            {assistantDisplayName} • {assistantDisplayBadge}
          </div>
          <p className="text-sm text-slate-700 dark:text-[#D1D7DB] leading-relaxed">
            {assistantConfig.welcomeMessage}
          </p>
          {messages.length === 0 && (
            <div className="pt-2 flex flex-wrap justify-center gap-2">
              {QUICK_SUPPORT_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => handleSend(topic)}
                  className="text-left text-xs px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-[#00A884]/15 text-slate-700 dark:text-[#E9EDEF] border border-slate-200/70 dark:border-[#2A3942] transition-colors"
                >
                  {topic}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Message List */}
        {messages.map((msg) => {
          const isUser = msg.senderRole === 'user';
          const isAdmin = msg.senderRole === 'admin';
          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] sm:max-w-[74%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                  isUser
                    ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-slate-900 dark:text-[#E9EDEF] rounded-tr-sm'
                    : isAdmin
                      ? 'bg-emerald-50 dark:bg-[#15312B] text-slate-900 dark:text-[#E9EDEF] rounded-tl-sm border border-emerald-400/40'
                      : 'bg-white dark:bg-[#202C33] text-slate-900 dark:text-[#E9EDEF] rounded-tl-sm border border-slate-200/60 dark:border-[#2A3942]'
                }`}
              >
                {!isUser && (
                  <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                    {isAdmin ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                    ) : (
                      <Bot className="w-3.5 h-3.5 text-[#53BDEB]" />
                    )}
                    <span className="text-[11px] font-semibold text-[#008069] dark:text-[#25D366]">
                      {isAdmin && !adminChatVisibleToUser ? 'Super Admin' : msg.senderName}
                    </span>
                    <VerifiedBadge size="xs" />
                    {msg.senderBadge && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/5 dark:bg-white/10 text-slate-600 dark:text-[#AEBAC1] font-medium">
                        {msg.senderBadge}
                      </span>
                    )}
                  </div>
                )}

                {msg.imageDataUrl && (
                  <img
                    src={msg.imageDataUrl}
                    alt="Support attachment"
                    className="max-h-60 w-auto rounded-xl object-contain mb-2 bg-black/5"
                  />
                )}

                <p className="text-[14px] leading-relaxed whitespace-pre-wrap break-words">
                  {msg.text}
                </p>

                {msg.escalated && msg.requestId && (
                  <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-200 text-[11px] font-medium">
                    Escalated to Super Admin • Ticket #{msg.requestId}
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 mt-1.5 pt-1 border-t border-black/5 dark:border-white/5 text-[10.5px] text-slate-500 dark:text-[#8696A0]">
                  <span>{formatTime(msg.createdAtMs)}</span>
                  {!isUser && (
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-[#E9EDEF]"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="w-3 h-3 text-[#25D366]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-tl-sm px-4 py-2.5 bg-white dark:bg-[#202C33] border border-slate-200/60 dark:border-[#2A3942] text-xs text-slate-500 dark:text-[#AEBAC1] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#25D366] animate-pulse" />
              {isHumanMode
                ? 'Sending to Super Admin...'
                : `${assistantDisplayName} is checking the Knowledge Base...`}
            </div>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Context-aware follow-up suggestions */}
      {!isHumanMode && !sending && followUpSuggestions.length > 0 && (
        <div className="shrink-0 px-3 sm:px-4 py-2 bg-[#F0F2F5]/95 dark:bg-[#182229] border-t border-slate-200/80 dark:border-[#2A3942] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <Sparkles className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366] shrink-0" />
          {followUpSuggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void handleSend(s)}
              className="shrink-0 px-3 py-1 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] hover:border-[#00A884] text-xs font-medium text-slate-700 dark:text-[#E9EDEF] transition-colors"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <div className="shrink-0 bg-[#F0F2F5] dark:bg-[#202C33] border-t border-slate-200 dark:border-[#2A3942] p-2.5 sm:px-4">
        {attachedImage && (
          <div className="mb-2 inline-flex items-center gap-2 p-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942]">
            <img
              src={attachedImage}
              alt="Preview"
              className="w-12 h-12 rounded-lg object-cover"
            />
            <button
              type="button"
              onClick={() => setAttachedImage('')}
              className="p-1 rounded-full hover:bg-black/10 text-slate-500"
              aria-label="Remove attachment"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-1.5 sm:gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePickImage}
          />
          <div className="nx-wa-composer-pill flex-1 min-w-0 flex items-end px-1.5 py-[3px] min-h-[46px]">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-9 h-[40px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/5 text-slate-500 dark:text-[#8696A0] shrink-0"
              title="Attach screenshot"
            >
              <ImagePlus className="w-5 h-5" />
            </button>

            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.currentTarget.style.height = 'auto';
                e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 116)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={
                isHumanMode
                  ? 'Message Super Admin directly...'
                  : `Ask ${assistantDisplayName} anything about the app...`
              }
              className="nx-chat-pill-input flex-1 min-w-0 resize-none bg-transparent text-slate-900 dark:text-[#E9EDEF] placeholder-slate-400 dark:placeholder-[#8696A0] px-2 py-[9px] text-[16px] sm:text-[15px] leading-[1.35] max-h-[116px]"
            />
          </div>

          <button
            type="button"
            onClick={() => handleSend()}
            disabled={sending || (!input.trim() && !attachedImage)}
            className="w-[46px] h-[46px] rounded-full bg-[#00A884] hover:bg-[#009676] disabled:opacity-45 text-white shrink-0 flex items-center justify-center shadow-md active:scale-95 transition-all"
            aria-label="Send support message"
          >
            <Send className="w-5 h-5 ml-0.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
