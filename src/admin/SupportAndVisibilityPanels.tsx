import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  Headphones,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Wand2,
} from 'lucide-react';
import {
  AdminAiControlAction,
  AdminVisibilityConfig,
  AiAssistantPersonality,
  AiSupportAssistantConfig,
  AppBrandingConfig,
  AppInfoConfig,
  DEFAULT_ADMIN_VISIBILITY_CONFIG,
  DiscoverModuleConfig,
  FeatureFlagsConfig,
  KnowledgeBaseArticle,
  KnowledgeBaseCategory,
  SupportConversationDoc,
  SupportMessageRecord,
  SupportRequestRecord,
  SystemConfig,
  UserAdminVisibilityRule,
} from '../types';
import {
  callAdminAiAssistantApi,
  deleteKnowledgeArticle,
  deleteUserVisibilityRule,
  fetchRegisteredUsersWithGmailForSuperAdmin,
  handBackSupportToAi,
  KNOWLEDGE_CATEGORY_META,
  resolveSupportRequest,
  saveAdminVisibilityConfig,
  saveAiSupportConfig,
  saveKnowledgeArticle,
  sendAdminSupportReply,
  setUserVisibilityRule,
  subscribeAllSupportConversations,
  subscribeAllSupportRequests,
  subscribeAllUserVisibilityRules,
  subscribeKnowledgeBase,
  subscribeSupportMessages,
  SuperAdminDirectoryUser,
  syncAppKnowledgeFromState,
  takeOverSupportThread,
} from '../services/supportKnowledgeService';
import { PRIMARY_SUPER_ADMIN_EMAIL } from '../services/firebaseUserService';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import {
  OfficialAdminAvatarRing,
  OfficialAdminBadges,
  OfficialAdminSubtitle,
} from '../components/OfficialAdminBadges';

// ============================================================
// 1. SUPPORT INBOX, TAKEOVER, ADMIN AI ASSISTANT & SETTINGS
// ============================================================

interface SupportInboxAdminPanelProps {
  currentUid: string;
  currentEmail: string;
  currentDisplayName: string;
  isSuperAdmin: boolean;
  aiSupportConfig: AiSupportAssistantConfig;
  appControlState?: Record<string, unknown>;
  onApplyAiAdminActions?: (actions: AdminAiControlAction[]) => Promise<string[]>;
  onOpenAiApiManagement?: () => void;
  onStatusToast: (msg: string, isError?: boolean) => void;
}

const ADMIN_COPILOT_QUICK_PROMPTS = [
  'Make it funny! Switch background to floating-orbs & enable Funny AI Mode',
  'Set a funny Welcome Voice line and post a cheerful announcement',
  'Summarize open support tickets & next actions',
  'Draft a friendly maintenance & app update notice',
];

interface CopilotHistoryItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  model?: string;
  provider?: string;
  pendingActions?: AdminAiControlAction[];
  appliedResults?: string[];
  applying?: boolean;
}

export const SupportInboxAdminPanel: React.FC<SupportInboxAdminPanelProps> = ({
  currentDisplayName,
  isSuperAdmin,
  aiSupportConfig,
  appControlState,
  onApplyAiAdminActions,
  onOpenAiApiManagement,
  onStatusToast,
}) => {
  const [subTab, setSubTab] = useState<'queue' | 'copilot' | 'settings'>('queue');
  const [conversations, setConversations] = useState<SupportConversationDoc[]>([]);
  const [requests, setRequests] = useState<SupportRequestRecord[]>([]);
  const [selectedUid, setSelectedUid] = useState<string>('');
  const [threadMessages, setThreadMessages] = useState<SupportMessageRecord[]>([]);
  const [replyText, setReplyText] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Admin AI Copilot state
  const [copilotHistory, setCopilotHistory] = useState<CopilotHistoryItem[]>([]);
  const [copilotInput, setCopilotInput] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotError, setCopilotError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [copilotPersonality, setCopilotPersonality] = useState<AiAssistantPersonality>('funny');
  const [autoApplyControls, setAutoApplyControls] = useState(true);
  const [draftError, setDraftError] = useState('');
  const copilotEndRef = useRef<HTMLDivElement | null>(null);

  // Support settings draft
  const [draftCfg, setDraftCfg] = useState<AiSupportAssistantConfig>(aiSupportConfig);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setDraftCfg(aiSupportConfig);
  }, [aiSupportConfig]);

  useEffect(() => {
    if (subTab === 'copilot') {
      copilotEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [subTab, copilotHistory.length, copilotLoading, copilotError]);

  useEffect(() => {
    const unsubConvs = subscribeAllSupportConversations((list) => {
      setConversations(list);
      setSelectedUid((prev) => prev || list[0]?.uid || '');
    });
    const unsubReqs = subscribeAllSupportRequests(setRequests);
    return () => {
      unsubConvs();
      unsubReqs();
    };
  }, []);

  useEffect(() => {
    if (!selectedUid) {
      setThreadMessages([]);
      return;
    }
    return subscribeSupportMessages(selectedUid, setThreadMessages);
  }, [selectedUid]);

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pending' || r.status === 'in_progress'),
    [requests]
  );

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.uid === selectedUid) || null,
    [conversations, selectedUid]
  );

  const selectedTicket = useMemo(
    () =>
      requests.find(
        (r) =>
          r.uid === selectedUid && (r.status === 'pending' || r.status === 'in_progress')
      ) ||
      requests.find((r) => r.uid === selectedUid) ||
      null,
    [requests, selectedUid]
  );

  const handleTakeOver = async () => {
    if (!selectedUid || actionBusy) return;
    setActionBusy(true);
    try {
      await takeOverSupportThread({
        targetUid: selectedUid,
        adminName: currentDisplayName || 'Super Admin',
        requestId: selectedTicket?.id,
      });
      onStatusToast('Taken over conversation. AI automatic replies paused for this user.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Failed to take over thread.', true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleHandBack = async () => {
    if (!selectedUid || actionBusy) return;
    setActionBusy(true);
    try {
      await handBackSupportToAi(selectedUid);
      onStatusToast('Conversation handed back to NEXUS AI SUPPORT.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Failed to hand back to AI.', true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendAdminReply = async () => {
    if (!selectedUid || !replyText.trim() || actionBusy) return;
    setActionBusy(true);
    try {
      await sendAdminSupportReply({
        targetUid: selectedUid,
        adminName: currentDisplayName || 'Super Admin',
        adminBadge: isSuperAdmin ? 'SUPER ADMIN' : 'SUPPORT ADMIN',
        text: replyText,
        requestId: selectedTicket?.id,
      });
      setReplyText('');
      onStatusToast('Direct Admin reply sent to user.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Failed to send reply.', true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleDraftWithAi = async () => {
    if (!selectedUid || copilotLoading) return;
    setCopilotLoading(true);
    setDraftError('');
    try {
      const transcript = threadMessages
        .slice(-10)
        .map((m) => `${m.senderRole.toUpperCase()} (${m.senderName}): ${m.text}`)
        .join('\n');
      const res = await callAdminAiAssistantApi({
        mode: 'draft_reply',
        prompt: 'Draft a helpful, polite direct reply for this user.',
        ticketContext: {
          userName: selectedConversation?.userName || selectedTicket?.userName,
          userEmail: selectedConversation?.userEmail || selectedTicket?.userEmail,
          subject: selectedTicket?.subject,
          reason: selectedTicket?.reason,
          transcript,
        },
      });
      setReplyText(res.reply);
      onStatusToast('AI drafted a reply in the composer.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI draft failed.';
      setDraftError(msg);
      onStatusToast(msg, true);
    } finally {
      setCopilotLoading(false);
    }
  };

  const handleResolve = async () => {
    if (!selectedUid || actionBusy) return;
    setActionBusy(true);
    try {
      await resolveSupportRequest({
        targetUid: selectedUid,
        requestId: selectedTicket?.id,
      });
      onStatusToast('Support ticket marked resolved and returned to AI ready mode.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Failed to resolve ticket.', true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleApplyCopilotActions = async (
    msgId: string,
    actions: AdminAiControlAction[]
  ) => {
    if (!onApplyAiAdminActions || actions.length === 0) return;
    setCopilotHistory((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, applying: true } : m))
    );
    try {
      const appliedResults = await onApplyAiAdminActions(actions);
      setCopilotHistory((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, applying: false, appliedResults } : m
        )
      );
      onStatusToast(`Applied ${appliedResults.length} AI control update(s) live.`);
    } catch (err) {
      setCopilotHistory((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, applying: false } : m))
      );
      onStatusToast(
        err instanceof Error ? err.message : 'Failed to apply AI control actions.',
        true
      );
    }
  };

  const handleCopilotSend = async (overridePrompt?: string, isRetry = false) => {
    const clean = (overridePrompt ?? copilotInput).trim();
    if (!clean || copilotLoading) return;
    setCopilotLoading(true);
    setCopilotError('');
    setLastFailedPrompt('');
    if (!overridePrompt) setCopilotInput('');

    const lastMsg = copilotHistory[copilotHistory.length - 1];
    const alreadyHasSameUserTurn =
      isRetry && lastMsg?.role === 'user' && lastMsg.text.trim() === clean;
    const priorHistory = alreadyHasSameUserTurn
      ? copilotHistory.slice(0, -1)
      : copilotHistory;
    const nextHist: CopilotHistoryItem[] = alreadyHasSameUserTurn
      ? copilotHistory
      : [
          ...copilotHistory,
          { id: `cp_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, role: 'user', text: clean },
        ];
    if (!alreadyHasSameUserTurn) {
      setCopilotHistory(nextHist);
    }

    try {
      const res = await callAdminAiAssistantApi({
        mode: 'chat',
        personality: copilotPersonality,
        prompt: clean,
        appControlState,
        history: priorHistory.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        ticketContext: selectedUid
          ? {
              userName: selectedConversation?.userName,
              userEmail: selectedConversation?.userEmail,
              subject: selectedTicket?.subject,
              reason: selectedTicket?.reason,
              transcript: threadMessages
                .slice(-6)
                .map((m) => `${m.senderRole}: ${m.text}`)
                .join('\n'),
            }
          : undefined,
      });

      const assistantMsgId = `cp_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const actions = res.pendingActions || [];
      let appliedResults: string[] | undefined;

      if (autoApplyControls && actions.length > 0 && onApplyAiAdminActions) {
        try {
          appliedResults = await onApplyAiAdminActions(actions);
          onStatusToast(`AI auto-applied ${appliedResults.length} live control update(s).`);
        } catch (applyErr) {
          onStatusToast(
            applyErr instanceof Error ? applyErr.message : 'Auto-apply action failed.',
            true
          );
        }
      }

      setCopilotHistory([
        ...nextHist,
        {
          id: assistantMsgId,
          role: 'assistant',
          text: res.reply,
          model: res.model,
          provider: res.provider,
          pendingActions: actions.length > 0 ? actions : undefined,
          appliedResults,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Admin AI error.';
      setCopilotError(msg);
      setLastFailedPrompt(clean);
      onStatusToast(msg, true);
    } finally {
      setCopilotLoading(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await saveAiSupportConfig({
        aiSupportEnabled: draftCfg.aiSupportEnabled,
        autoReplyEnabled: draftCfg.autoReplyEnabled,
        escalationEnabled: draftCfg.escalationEnabled,
        assistantName: draftCfg.assistantName,
        assistantBadge: draftCfg.assistantBadge,
        welcomeMessage: draftCfg.welcomeMessage,
        aiPersonality: draftCfg.aiPersonality || 'professional',
      });
      onStatusToast('AI Support settings saved and synchronized in real time.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Failed to save AI Support settings.', true);
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Online Alert Banner */}
      {pendingRequests.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-amber-200">
                {pendingRequests.length} Pending Support{' '}
                {pendingRequests.length === 1 ? 'Escalation' : 'Escalations'} Requiring Admin Review
              </h4>
              <p className="text-xs text-amber-200/80 mt-0.5">
                AI Assistant handled initial questions offline and logged unresolved tickets below.
                Select any conversation to inspect history, take over, or reply directly.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setSubTab('queue');
              if (pendingRequests[0]?.uid) setSelectedUid(pendingRequests[0].uid);
            }}
            className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs shrink-0"
          >
            Inspect Next Ticket
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#2A3942] pb-3">
        <button
          type="button"
          onClick={() => setSubTab('queue')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'queue'
              ? 'bg-[#00A884] text-white'
              : 'bg-[#202C33] text-[#AEBAC1] hover:text-white'
          }`}
        >
          <Headphones className="w-4 h-4" />
          Support Requests & AI Threads ({conversations.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('copilot')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'copilot'
              ? 'bg-[#00A884] text-white'
              : 'bg-[#202C33] text-[#AEBAC1] hover:text-white'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          AI Admin Assistant
        </button>
        <button
          type="button"
          onClick={() => setSubTab('settings')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'settings'
              ? 'bg-[#00A884] text-white'
              : 'bg-[#202C33] text-[#AEBAC1] hover:text-white'
          }`}
        >
          <Bot className="w-4 h-4" />
          AI Support Controls
        </button>
      </div>

      {subTab === 'queue' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Queue */}
          <div className="lg:col-span-5 rounded-2xl bg-[#182229] border border-[#2A3942] overflow-hidden flex flex-col max-h-[650px]">
            <div className="px-4 py-3 border-b border-[#2A3942] flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#8696A0]">
                Active Support Queue
              </span>
              <span className="text-[11px] text-[#25D366] font-medium">
                {pendingRequests.length} escalated
              </span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#2A3942]/70">
              {conversations.length === 0 && (
                <div className="p-6 text-center text-xs text-[#8696A0]">
                  No user support conversations yet. When users message{' '}
                  {aiSupportConfig.assistantName}, conversations and escalations appear here in real time.
                </div>
              )}
              {conversations.map((conv) => {
                const ticket = requests.find(
                  (r) =>
                    r.uid === conv.uid &&
                    (r.status === 'pending' || r.status === 'in_progress')
                );
                const selected = conv.uid === selectedUid;
                return (
                  <button
                    key={conv.uid}
                    type="button"
                    onClick={() => setSelectedUid(conv.uid)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      selected ? 'bg-[#202C33]' : 'hover:bg-[#1E2A31]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-sm text-[#E9EDEF] truncate">
                        {conv.userName}
                      </div>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                          conv.handlerMode === 'human_admin'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : ticket
                              ? 'bg-amber-500/20 text-amber-300'
                              : conv.status === 'resolved'
                                ? 'bg-slate-600/30 text-slate-300'
                                : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {conv.handlerMode === 'human_admin'
                          ? 'HUMAN ADMIN'
                          : ticket
                            ? `TICKET (${ticket.priority.toUpperCase()})`
                            : conv.status === 'resolved'
                              ? 'RESOLVED'
                              : 'AI HANDLED'}
                      </span>
                    </div>
                    {conv.userEmail && (
                      <div className="text-[11px] text-[#8696A0] truncate">{conv.userEmail}</div>
                    )}
                    {ticket && (
                      <div className="text-xs text-amber-300 font-medium mt-1 truncate">
                        {ticket.subject}
                      </div>
                    )}
                    <p className="text-xs text-[#AEBAC1] truncate mt-1">
                      {conv.lastMessageText}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Conversation Inspector & Takeover */}
          <div className="lg:col-span-7 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-col h-[650px]">
            {selectedConversation ? (
              <>
                <div className="px-4 py-3 border-b border-[#2A3942] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-semibold text-[#E9EDEF]">
                        {selectedConversation.userName}
                      </h4>
                      {selectedConversation.userHandle && (
                        <span className="text-xs text-[#8696A0]">
                          @{selectedConversation.userHandle}
                        </span>
                      )}
                    </div>
                    {selectedTicket && (
                      <p className="text-xs text-amber-300 mt-0.5">
                        #{selectedTicket.id} • {selectedTicket.subject} — {selectedTicket.reason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedConversation.handlerMode !== 'human_admin' ? (
                      <button
                        type="button"
                        onClick={handleTakeOver}
                        disabled={actionBusy}
                        className="px-3 py-1.5 rounded-lg bg-[#00A884] hover:bg-[#008F72] text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Take Over Conversation
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleHandBack}
                        disabled={actionBusy}
                        className="px-3 py-1.5 rounded-lg bg-[#2A3942] hover:bg-[#344651] text-[#E9EDEF] text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Bot className="w-3.5 h-3.5" />
                        Hand Back to AI
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleResolve}
                      disabled={actionBusy}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-xs font-semibold flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Resolve
                    </button>
                  </div>
                </div>

                {/* Transcript */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0B141A]/60">
                  {threadMessages.map((msg) => {
                    const isUser = msg.senderRole === 'user';
                    const isAdminMsg = msg.senderRole === 'admin';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isUser ? 'justify-start' : 'justify-end'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs ${
                            isUser
                              ? 'bg-[#202C33] text-[#E9EDEF]'
                              : isAdminMsg
                                ? 'bg-[#005C4B] text-[#E9EDEF]'
                                : 'bg-[#1D2B36] border border-sky-500/30 text-[#E9EDEF]'
                          }`}
                        >
                          <div className="font-semibold text-[10.5px] text-[#25D366] mb-1">
                            {msg.senderName} {msg.senderBadge ? `• ${msg.senderBadge}` : ''}
                          </div>
                          {msg.imageDataUrl && (
                            <img
                              src={msg.imageDataUrl}
                              alt="Attachment"
                              className="max-h-40 rounded-lg mb-1.5 object-contain"
                            />
                          )}
                          <p className="whitespace-pre-wrap leading-relaxed text-[13px]">
                            {msg.text}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Direct Reply Composer */}
                <div className="p-3 border-t border-[#2A3942] space-y-2">
                  {draftError && (
                    <div className="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-300 flex items-center justify-between gap-2">
                      <span>{draftError}</span>
                      {onOpenAiApiManagement && (
                        <button
                          type="button"
                          onClick={onOpenAiApiManagement}
                          className="underline font-semibold shrink-0"
                        >
                          AI API Settings
                        </button>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#8696A0]">
                      Replying directly as{' '}
                      <strong className="text-[#E9EDEF]">
                        {isSuperAdmin ? 'SUPER ADMIN' : 'Admin'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={handleDraftWithAi}
                      disabled={copilotLoading}
                      className="text-xs text-[#53BDEB] hover:underline flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {copilotLoading ? 'Drafting...' : 'Draft Reply with AI'}
                    </button>
                  </div>
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a direct Admin reply to this user..."
                      className="flex-1 rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884] resize-none"
                    />
                    <button
                      type="button"
                      onClick={handleSendAdminReply}
                      disabled={actionBusy || !replyText.trim()}
                      className="px-4 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#008F72] disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Send className="w-4 h-4" />
                      Send
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#8696A0]">
                <MessageSquare className="w-10 h-10 mb-2 opacity-40" />
                <p className="text-sm font-medium text-[#E9EDEF]">
                  Select a support conversation
                </p>
                <p className="text-xs mt-1 max-w-sm">
                  Review full AI support transcripts, inspect escalated tickets, take over live
                  conversations, or draft direct replies.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'copilot' && (
        <div className="rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-col h-[600px]">
          <div className="px-4 py-3 border-b border-[#2A3942] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#25D366] shrink-0" />
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-[#E9EDEF] truncate">
                  NEXUS Admin AI Assistant &amp; Live Control
                </h4>
                <p className="text-[11px] text-[#8696A0] truncate">
                  Ask questions, draft support replies, or control live app settings with humor
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setCopilotPersonality((p) => (p === 'funny' ? 'professional' : 'funny'))
                }
                aria-pressed={copilotPersonality === 'funny'}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors ${
                  copilotPersonality === 'funny'
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                    : 'bg-[#202C33] border-[#2A3942] text-[#AEBAC1] hover:text-white'
                }`}
              >
                <Smile className="w-3.5 h-3.5" />
                <span>{copilotPersonality === 'funny' ? 'Funny Mode ON' : 'Funny Mode OFF'}</span>
              </button>
              {onApplyAiAdminActions && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#202C33] border border-[#2A3942] text-[11px] text-[#AEBAC1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoApplyControls}
                    onChange={(e) => setAutoApplyControls(e.target.checked)}
                    className="accent-[#25D366] w-3.5 h-3.5"
                  />
                  <span>Auto-Apply AI Controls</span>
                </label>
              )}
              {onOpenAiApiManagement && (
                <button
                  type="button"
                  onClick={onOpenAiApiManagement}
                  className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-medium text-[#53BDEB]"
                >
                  AI API Settings
                </button>
              )}
              {copilotHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCopilotHistory([]);
                    setCopilotError('');
                    setLastFailedPrompt('');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-medium text-[#AEBAC1] hover:text-white"
                >
                  Clear Chat
                </button>
              )}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {onApplyAiAdminActions && (
              <div className="mb-3 rounded-xl bg-[#111B21] border border-[#2A3942] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                    <Smile className="w-3.5 h-3.5" />
                    <span>One-Click Funny Control Presets (Live)</span>
                  </span>
                  <span className="text-[10px] text-[#8696A0]">Instant apply</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        const res = await onApplyAiAdminActions([
                          {
                            type: 'set_ai_personality',
                            summary: 'Switched AI personality to Funny Mode',
                            personality: 'funny',
                          },
                          {
                            type: 'set_background_animation',
                            summary: 'Activated Funny Floating Orbs background',
                            effect: 'floating-orbs',
                            speed: 1.3,
                            opacity: 0.45,
                            intensity: 75,
                          },
                        ]);
                        onStatusToast(`Funny Mode applied: ${res.join(' · ')}`);
                      } catch (err) {
                        onStatusToast(err instanceof Error ? err.message : 'Failed to apply preset.', true);
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
                  >
                    Funny Orbs + Mood
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        const res = await onApplyAiAdminActions([
                          {
                            type: 'set_welcome_voice',
                            summary: 'Set funny Welcome Voice greeting',
                            enabled: true,
                            mode: 'tts',
                            text: 'Beep boop! Welcome back, legend! Your messages missed you!',
                          },
                          {
                            type: 'set_goodbye_voice',
                            summary: 'Set funny Goodbye Voice farewell',
                            enabled: true,
                            mode: 'tts',
                            text: 'Signing off already? Stay awesome and come back soon!',
                          },
                        ]);
                        onStatusToast(`Voice comedy applied: ${res.join(' · ')}`);
                      } catch (err) {
                        onStatusToast(err instanceof Error ? err.message : 'Failed to apply voice preset.', true);
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
                  >
                    Comedy Welcome &amp; Goodbye Voice
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        const res = await onApplyAiAdminActions([
                          {
                            type: 'set_app_animation',
                            summary: 'Enabled Bouncy Funny preset across 14 UI animation slots',
                            masterEnabled: true,
                            lightweightMode: false,
                            preset: 'bouncy-funny',
                          },
                          {
                            type: 'set_splash_style',
                            summary: 'Switched Splash Screen to energetic bounce style',
                            enabled: true,
                            animationStyle: 'bounce',
                          },
                        ]);
                        onStatusToast(`Party animations live: ${res.join(' · ')}`);
                      } catch (err) {
                        onStatusToast(err instanceof Error ? err.message : 'Failed to apply animations.', true);
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
                  >
                    Bouncy 14-Slot Party
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        const res = await onApplyAiAdminActions([
                          {
                            type: 'create_announcement',
                            summary: 'Broadcasted cheerful live notice',
                            title: 'NEXUS Vibe Check!',
                            message: 'Live themes, smart offline sync, and 72h Unlimited Chat are purring like a caffeinated cheetah.',
                            level: 'success',
                          },
                        ]);
                        onStatusToast(`Cheerful notice posted: ${res.join(' · ')}`);
                      } catch (err) {
                        onStatusToast(err instanceof Error ? err.message : 'Failed to post announcement.', true);
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
                  >
                    Cheerful Announcement
                  </button>
                </div>
              </div>
            )}
            {copilotHistory.length === 0 && (
              <div className="rounded-xl bg-[#202C33] p-4 text-xs text-[#AEBAC1] space-y-3">
                <p className="font-semibold text-[#E9EDEF]">
                  Ask the Admin AI Assistant or trigger live Funny App Controls:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ADMIN_COPILOT_QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={copilotLoading}
                      onClick={() => void handleCopilotSend(q)}
                      className="text-left px-3 py-2 rounded-xl bg-[#182229] hover:bg-[#0B141A] border border-[#2A3942] hover:border-[#00A884]/60 text-[11.5px] text-[#E9EDEF] transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {copilotHistory.map((item) => (
              <div
                key={item.id}
                className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                    item.role === 'user'
                      ? 'bg-[#005C4B] text-[#E9EDEF]'
                      : 'bg-[#202C33] text-[#E9EDEF] border border-[#2A3942]'
                  }`}
                >
                  {item.text}

                  {item.role === 'assistant' &&
                    item.pendingActions &&
                    item.pendingActions.length > 0 && (
                      <div className="mt-3 rounded-xl bg-[#111B21] border border-[#2A3942] p-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#25D366]">
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>Live App Control Actions</span>
                        </div>
                        <ul className="space-y-1 text-xs text-[#E9EDEF]">
                          {item.pendingActions.map((act, aIdx) => (
                            <li key={`${item.id}_act_${aIdx}`} className="flex items-start gap-1.5">
                              <span className="text-[#53BDEB]">•</span>
                              <span>{act.summary}</span>
                            </li>
                          ))}
                        </ul>
                        {item.appliedResults && item.appliedResults.length > 0 ? (
                          <div className="pt-1 text-[11px] text-[#25D366] font-semibold flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Applied live: {item.appliedResults.join(' · ')}</span>
                          </div>
                        ) : (
                          onApplyAiAdminActions && (
                            <button
                              type="button"
                              disabled={Boolean(item.applying)}
                              onClick={() =>
                                void handleApplyCopilotActions(item.id, item.pendingActions || [])
                              }
                              className="px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              {item.applying ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Wand2 className="w-3.5 h-3.5" />
                              )}
                              <span>{item.applying ? 'Applying...' : 'Apply Live Changes'}</span>
                            </button>
                          )
                        )}
                      </div>
                    )}

                  {item.role === 'assistant' && item.model && (
                    <div className="mt-1.5 text-[10px] text-[#8696A0] font-mono">
                      {item.provider?.toUpperCase()} • {item.model}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {copilotLoading && (
              <div className="text-xs text-[#8696A0] flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
                Thinking...
              </div>
            )}
            {copilotError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
                <span className="flex-1 min-w-[200px]">{copilotError}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {lastFailedPrompt && (
                    <button
                      type="button"
                      onClick={() => void handleCopilotSend(lastFailedPrompt, true)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 text-rose-100 font-semibold"
                    >
                      Retry
                    </button>
                  )}
                  {onOpenAiApiManagement && (
                    <button
                      type="button"
                      onClick={onOpenAiApiManagement}
                      className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#53BDEB] font-semibold"
                    >
                      Configure AI Key
                    </button>
                  )}
                </div>
              </div>
            )}
            <div ref={copilotEndRef} />
          </div>
          <div className="p-3 border-t border-[#2A3942] flex items-center gap-2">
            <input
              type="text"
              value={copilotInput}
              onChange={(e) => setCopilotInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCopilotSend();
              }}
              placeholder="Ask Admin AI or say: 'Change background to stars and make Welcome Voice funny'..."
              className="flex-1 rounded-xl bg-[#202C33] border border-[#2A3942] px-3.5 py-2.5 text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
            />
            <button
              type="button"
              onClick={() => void handleCopilotSend()}
              disabled={copilotLoading || !copilotInput.trim()}
              className="px-4 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#008F72] disabled:opacity-45 text-white text-xs font-semibold"
            >
              Ask AI
            </button>
          </div>
        </div>
      )}

      {subTab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl bg-[#182229] border border-[#2A3942] p-5 space-y-5 max-w-2xl"
        >
          <div>
            <h4 className="text-base font-semibold text-[#E9EDEF]">
              AI Support & Offline Automation Settings
            </h4>
            <p className="text-xs text-[#8696A0] mt-1">
              Changes sync immediately to all users in real time via Firestore.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex items-center justify-between p-3 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
              <span className="text-xs font-medium text-[#E9EDEF]">Enable AI Support</span>
              <input
                type="checkbox"
                checked={draftCfg.aiSupportEnabled}
                onChange={(e) =>
                  setDraftCfg((p) => ({ ...p, aiSupportEnabled: e.target.checked }))
                }
                className="accent-[#00A884] w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
              <span className="text-xs font-medium text-[#E9EDEF]">Automatic Replies</span>
              <input
                type="checkbox"
                checked={draftCfg.autoReplyEnabled}
                onChange={(e) =>
                  setDraftCfg((p) => ({ ...p, autoReplyEnabled: e.target.checked }))
                }
                className="accent-[#00A884] w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
              <span className="text-xs font-medium text-[#E9EDEF]">Smart Escalation</span>
              <input
                type="checkbox"
                checked={draftCfg.escalationEnabled}
                onChange={(e) =>
                  setDraftCfg((p) => ({ ...p, escalationEnabled: e.target.checked }))
                }
                className="accent-[#00A884] w-4 h-4"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#AEBAC1] mb-1.5">
                AI Assistant Name
              </label>
              <input
                type="text"
                maxLength={60}
                value={draftCfg.assistantName}
                onChange={(e) =>
                  setDraftCfg((p) => ({ ...p, assistantName: e.target.value }))
                }
                className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#AEBAC1] mb-1.5">
                AI Verified Badge Label
              </label>
              <input
                type="text"
                maxLength={60}
                value={draftCfg.assistantBadge}
                onChange={(e) =>
                  setDraftCfg((p) => ({ ...p, assistantBadge: e.target.value }))
                }
                className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#AEBAC1] mb-1.5">
              AI Support Personality &amp; Humor Mode
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'professional', label: 'Professional', hint: 'Clear & structured' },
                  { id: 'friendly', label: 'Friendly', hint: 'Warm & encouraging' },
                  { id: 'funny', label: 'Funny AI Mode 😂', hint: 'Witty jokes + helpful' },
                ] as const
              ).map((opt) => {
                const selected = (draftCfg.aiPersonality || 'professional') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraftCfg((p) => ({ ...p, aiPersonality: opt.id }))
                    }
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'bg-[#00A884]/15 border-[#00A884] text-[#E9EDEF]'
                        : 'bg-[#202C33] border-[#2A3942] text-[#AEBAC1] hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="text-[11px] text-[#8696A0] mt-0.5">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#AEBAC1] mb-1.5">
              AI Welcome Message
            </label>
            <textarea
              rows={3}
              maxLength={800}
              value={draftCfg.welcomeMessage}
              onChange={(e) =>
                setDraftCfg((p) => ({ ...p, welcomeMessage: e.target.value }))
              }
              className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
            />
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="px-5 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#008F72] text-white text-sm font-semibold disabled:opacity-50"
          >
            {savingSettings ? 'Saving...' : 'Save AI Support Configuration'}
          </button>
        </form>
      )}
    </div>
  );
};

// ============================================================
// 2. CENTRALIZED APP KNOWLEDGE BASE PANEL
// ============================================================

interface KnowledgeBaseAdminPanelProps {
  systemConfig: SystemConfig;
  branding: AppBrandingConfig;
  featureFlags: FeatureFlagsConfig;
  discoverConfig: DiscoverModuleConfig;
  appInfo: AppInfoConfig;
  onStatusToast: (msg: string, isError?: boolean) => void;
}

export const KnowledgeBaseAdminPanel: React.FC<KnowledgeBaseAdminPanelProps> = ({
  systemConfig,
  branding,
  featureFlags,
  discoverConfig,
  appInfo,
  onStatusToast,
}) => {
  const [articles, setArticles] = useState<KnowledgeBaseArticle[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<KnowledgeBaseCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [syncing, setSyncing] = useState(false);

  const [editingId, setEditingId] = useState<string>('');
  const [category, setCategory] = useState<KnowledgeBaseCategory>('help_articles');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [published, setPublished] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiTopic, setAiTopic] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [kbAiError, setKbAiError] = useState('');
  const [pendingDeleteArticle, setPendingDeleteArticle] = useState<KnowledgeBaseArticle | null>(null);
  const [deletingArticle, setDeletingArticle] = useState(false);

  useEffect(() => {
    return subscribeKnowledgeBase(true, setArticles);
  }, []);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.content.toLowerCase().includes(q)
      );
    });
  }, [articles, categoryFilter, searchQuery]);

  const resetForm = () => {
    setEditingId('');
    setCategory('help_articles');
    setTitle('');
    setSummary('');
    setContent('');
    setKeywordsText('');
    setPublished(true);
  };

  const handleLoadEdit = (art: KnowledgeBaseArticle) => {
    setEditingId(art.id);
    setCategory(art.category);
    setTitle(art.title);
    setSummary(art.summary);
    setContent(art.content);
    setKeywordsText(art.keywords.join(', '));
    setPublished(art.published);
  };

  const handleSyncAllFeatures = async () => {
    setSyncing(true);
    try {
      const count = await syncAppKnowledgeFromState({
        systemConfig,
        branding,
        featureFlags,
        discoverConfig,
        appInfo,
      });
      onStatusToast(`Synchronized ${count} core App Knowledge articles from live settings.`);
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Sync failed.', true);
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      onStatusToast('Title and article content are required.', true);
      return;
    }
    setSaving(true);
    try {
      await saveKnowledgeArticle({
        id: editingId || undefined,
        category,
        title,
        summary,
        content,
        keywords: keywordsText
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
        published,
        autoSynced: false,
        sourceKey: editingId ? 'admin:updated' : 'admin:manual',
      });
      onStatusToast(editingId ? 'Knowledge Base article updated.' : 'Knowledge Base article published.');
      resetForm();
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Failed to save article.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleAiGenerateDraft = async () => {
    if (!aiTopic.trim() || generatingAi) return;
    setGeneratingAi(true);
    setKbAiError('');
    try {
      const res = await callAdminAiAssistantApi({
        mode: 'generate_kb',
        prompt: `Write a concise, accurate NEXUS CHAT PRO Knowledge Base article about: ${aiTopic.trim()}`,
      });
      if (res.kbDraft) {
        if (res.kbDraft.category && res.kbDraft.category in KNOWLEDGE_CATEGORY_META) {
          setCategory(res.kbDraft.category);
        }
        setTitle(res.kbDraft.title || aiTopic);
        setSummary(res.kbDraft.summary || '');
        setContent(res.kbDraft.content || res.reply);
        setKeywordsText((res.kbDraft.keywords || []).join(', '));
        onStatusToast('AI generated a draft article below. Review and save.');
      } else {
        setContent(res.reply);
        onStatusToast('AI generated content into the editor.');
      }
      setAiTopic('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI article generation failed.';
      setKbAiError(msg);
      onStatusToast(msg, true);
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteKnowledgeArticle(id);
      if (editingId === id) resetForm();
      onStatusToast('Knowledge Base article removed.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Delete failed.', true);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-base font-semibold text-[#E9EDEF] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#25D366]" />
            Centralized App Knowledge Base ({articles.length} articles)
          </h4>
          <p className="text-xs text-[#8696A0] mt-0.5">
            NEXUS AI SUPPORT reads only published articles here to answer user questions accurately.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSyncAllFeatures}
          disabled={syncing}
          className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#008F72] text-white text-xs font-semibold flex items-center gap-2 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Synchronizing...' : 'Sync All App Features & Updates'}
        </button>
      </div>

      {/* Editor + List Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Form */}
        <div className="xl:col-span-5 rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h5 className="text-sm font-semibold text-[#E9EDEF]">
              {editingId ? 'Edit Knowledge Article' : 'Create Help Article'}
            </h5>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-[#8696A0] hover:text-white"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={aiTopic}
              onChange={(e) => setAiTopic(e.target.value)}
              placeholder="Topic for AI draft (e.g., How Passkeys work)"
              className="flex-1 rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
            />
            <button
              type="button"
              onClick={handleAiGenerateDraft}
              disabled={generatingAi || !aiTopic.trim()}
              className="px-3 py-2 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generatingAi ? '...' : 'Draft AI'}
            </button>
          </div>
          {kbAiError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11px] text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1">{kbAiError}</span>
            </div>
          )}

          <form onSubmit={handleSaveArticle} className="space-y-3">
            <div>
              <label className="block text-xs text-[#AEBAC1] mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as KnowledgeBaseCategory)}
                className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none"
              >
                {Object.entries(KNOWLEDGE_CATEGORY_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#AEBAC1] mb-1">Title</label>
              <input
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Article title"
                className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#AEBAC1] mb-1">Short Summary</label>
              <input
                type="text"
                maxLength={360}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="One-line overview for AI context"
                className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#AEBAC1] mb-1">Content</label>
              <textarea
                rows={6}
                maxLength={6000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Detailed steps, navigation paths, and policy facts..."
                className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#AEBAC1] mb-1">
                Keywords (comma separated)
              </label>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="spotify, music, discover, login"
                className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-[#E9EDEF] cursor-pointer">
              <input
                type="checkbox"
                checked={published}
                onChange={(e) => setPublished(e.target.checked)}
                className="accent-[#00A884]"
              />
              Published (available to NEXUS AI SUPPORT)
            </label>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#008F72] text-white text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {saving ? 'Saving...' : editingId ? 'Update Article' : 'Publish Knowledge Article'}
            </button>
          </form>
        </div>

        {/* Articles List */}
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Knowledge Base..."
                className="w-full rounded-xl bg-[#182229] border border-[#2A3942] pl-9 pr-3 py-2 text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as KnowledgeBaseCategory | 'all')
              }
              className="rounded-xl bg-[#182229] border border-[#2A3942] px-3 py-2 text-xs text-[#E9EDEF]"
            >
              <option value="all">All 10 Categories</option>
              {Object.entries(KNOWLEDGE_CATEGORY_META).map(([key, meta]) => (
                <option key={key} value={key}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
            {filteredArticles.length === 0 && (
              <div className="rounded-2xl bg-[#182229] border border-[#2A3942] p-8 text-center text-xs text-[#8696A0]">
                No articles match your filter. Click{' '}
                <strong className="text-[#E9EDEF]">Sync All App Features & Updates</strong> to
                auto-populate all 10 core knowledge areas immediately.
              </div>
            )}
            {filteredArticles.map((art) => (
              <div
                key={art.id}
                className="rounded-2xl bg-[#182229] border border-[#2A3942] p-4 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="text-[10px] px-2 py-0.5 rounded bg-[#202C33] text-[#53BDEB] font-semibold">
                      {KNOWLEDGE_CATEGORY_META[art.category]?.label || art.category}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                        art.published
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-slate-600/30 text-slate-300'
                      }`}
                    >
                      {art.published ? 'PUBLISHED' : 'DRAFT'}
                    </span>
                    {art.autoSynced && (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 font-semibold">
                        AUTO-SYNCED
                      </span>
                    )}
                  </div>
                  <h6 className="text-sm font-semibold text-[#E9EDEF]">{art.title}</h6>
                  {art.summary && (
                    <p className="text-xs text-[#AEBAC1] mt-0.5">{art.summary}</p>
                  )}
                  <p className="text-xs text-[#8696A0] mt-1.5 line-clamp-2">{art.content}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLoadEdit(art)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs text-[#E9EDEF]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteArticle(art)}
                    className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400"
                    title="Delete article"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(pendingDeleteArticle)}
        title="Delete Knowledge Base Article"
        description={`Remove "${pendingDeleteArticle?.title || ''}" from the App Knowledge Base? NEXUS AI Support will immediately stop referencing this article.`}
        confirmLabel="Delete Article"
        tone="danger"
        busy={deletingArticle}
        onCancel={() => !deletingArticle && setPendingDeleteArticle(null)}
        onConfirm={async () => {
          if (!pendingDeleteArticle) return;
          setDeletingArticle(true);
          try {
            await handleDelete(pendingDeleteArticle.id);
            setPendingDeleteArticle(null);
          } finally {
            setDeletingArticle(false);
          }
        }}
      />
    </div>
  );
};

// ============================================================
// 3. SUPER ADMIN VISIBILITY MANAGER (EXCLUSIVE TO ankoncosta65@gmail.com)
// ============================================================

interface AdminVisibilityManagerPanelProps {
  currentUid: string;
  currentEmail: string;
  isSuperAdmin: boolean;
  visibilityConfig: AdminVisibilityConfig;
  onNavigateToRoles?: () => void;
  onStatusToast: (msg: string, isError?: boolean) => void;
}

export const AdminVisibilityManagerPanel: React.FC<AdminVisibilityManagerPanelProps> = ({
  currentUid,
  currentEmail,
  isSuperAdmin,
  visibilityConfig,
  onNavigateToRoles,
  onStatusToast,
}) => {
  const [draftConfig, setDraftConfig] = useState<AdminVisibilityConfig>(visibilityConfig);
  const [syncPublicProfile, setSyncPublicProfile] = useState(true);
  const [savingCfg, setSavingCfg] = useState(false);

  const [directoryUsers, setDirectoryUsers] = useState<SuperAdminDirectoryUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [gmailSearch, setGmailSearch] = useState('');
  const [rulesMap, setRulesMap] = useState<Record<string, UserAdminVisibilityRule>>({});
  const [selectedUserUid, setSelectedUserUid] = useState<string>('');
  const [updatingUid, setUpdatingUid] = useState<string>('');
  const [confirmResetRuleUser, setConfirmResetRuleUser] = useState<SuperAdminDirectoryUser | null>(null);

  useEffect(() => {
    setDraftConfig({
      ...DEFAULT_ADMIN_VISIBILITY_CONFIG,
      ...visibilityConfig,
      officialBadgeEnabled: visibilityConfig.officialBadgeEnabled !== false,
      officialTitle:
        visibilityConfig.officialTitle || DEFAULT_ADMIN_VISIBILITY_CONFIG.officialTitle,
    });
  }, [visibilityConfig]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    const unsub = subscribeAllUserVisibilityRules(setRulesMap);
    return unsub;
  }, [isSuperAdmin]);

  const loadDirectory = async () => {
    if (!isSuperAdmin) return;
    setLoadingUsers(true);
    try {
      const users = await fetchRegisteredUsersWithGmailForSuperAdmin(150);
      setDirectoryUsers(users);
      if (!selectedUserUid && users.length > 0) {
        const firstOther = users.find((u) => u.uid !== currentUid) || users[0];
        setSelectedUserUid(firstOther.uid);
      }
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Unable to load Gmail directory.', true);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    loadDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdmin]);

  const filteredUsers = useMemo(() => {
    const q = gmailSearch.trim().toLowerCase();
    return directoryUsers.filter((u) => {
      if (u.uid === currentUid) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q)
      );
    });
  }, [directoryUsers, gmailSearch, currentUid]);

  const selectedUser = useMemo(
    () => directoryUsers.find((u) => u.uid === selectedUserUid) || filteredUsers[0] || null,
    [directoryUsers, filteredUsers, selectedUserUid]
  );

  if (!isSuperAdmin) {
    return (
      <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-6 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
        <h4 className="text-sm font-semibold text-rose-200">
          Exclusive Super Admin Control Locked
        </h4>
        <p className="text-xs text-rose-200/80 max-w-md mx-auto">
          Only a verified permanent Super Admin account can inspect or
          configure Admin Profile &amp; Admin Chat Visibility.
        </p>
      </div>
    );
  }

  const handleSaveGlobalConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    try {
      await saveAdminVisibilityConfig({
        superAdminUid: currentUid,
        superAdminUids: Array.from(
          new Set([...(draftConfig.superAdminUids || []), currentUid].filter(Boolean))
        ),
        superAdminDisplayName: draftConfig.superAdminDisplayName,
        superAdminBio: draftConfig.superAdminBio,
        superAdminBadge: draftConfig.superAdminBadge,
        officialBadgeEnabled: draftConfig.officialBadgeEnabled !== false,
        officialTitle:
          draftConfig.officialTitle || DEFAULT_ADMIN_VISIBILITY_CONFIG.officialTitle,
        defaultAdminProfileVisible: draftConfig.defaultAdminProfileVisible,
        defaultAdminChatVisible: draftConfig.defaultAdminChatVisible,
        syncPublicProfile,
      });
      onStatusToast('Official Super Admin identity & visibility policy saved cleanly.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Save failed.', true);
    } finally {
      setSavingCfg(false);
    }
  };

  const handleToggleUserRule = async (
    targetUser: SuperAdminDirectoryUser,
    field: 'adminProfileVisible' | 'adminChatVisible',
    value: boolean
  ) => {
    setUpdatingUid(targetUser.uid);
    const existingRule = rulesMap[targetUser.uid];
    const nextProfileVisible =
      field === 'adminProfileVisible'
        ? value
        : existingRule
          ? existingRule.adminProfileVisible
          : draftConfig.defaultAdminProfileVisible;
    const nextChatVisible =
      field === 'adminChatVisible'
        ? value
        : existingRule
          ? existingRule.adminChatVisible
          : draftConfig.defaultAdminChatVisible;
    try {
      await setUserVisibilityRule({
        targetUid: targetUser.uid,
        email: targetUser.email,
        displayName: targetUser.name,
        adminProfileVisible: nextProfileVisible,
        adminChatVisible: nextChatVisible,
      });
      onStatusToast(
        `Updated visibility for ${targetUser.email || targetUser.name}.`
      );
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Rule update failed.', true);
    } finally {
      setUpdatingUid('');
    }
  };

  const handleResetUserRule = async (targetUid: string) => {
    setUpdatingUid(targetUid);
    try {
      await deleteUserVisibilityRule(targetUid);
      onStatusToast('User reverted to default Super Admin visibility policy.');
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Failed to reset user rule.', true);
    } finally {
      setUpdatingUid('');
    }
  };

  const selectedRule = selectedUser ? rulesMap[selectedUser.uid] : undefined;
  const effectiveSelectedProfileVisible = selectedRule
    ? selectedRule.adminProfileVisible
    : draftConfig.defaultAdminProfileVisible;
  const effectiveSelectedChatVisible = selectedRule
    ? selectedRule.adminChatVisible
    : draftConfig.defaultAdminChatVisible;

  return (
    <div className="space-y-6">
      {/* Unique Premium Official Admin Account Showcase */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0F2A22] via-[#152229] to-[#0E181E] border border-[#25D366]/45 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_8px_32px_rgba(0,168,132,0.12)]">
        <div className="flex items-start gap-4">
          <OfficialAdminAvatarRing size="lg">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#00A884] to-[#047857] flex items-center justify-center text-white font-bold text-lg">
              {(draftConfig.superAdminDisplayName || 'SA').slice(0, 2).toUpperCase()}
            </div>
          </OfficialAdminAvatarRing>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-[#E9EDEF]">
                {draftConfig.superAdminDisplayName || 'Super Admin'}
              </h3>
              {draftConfig.officialBadgeEnabled !== false && (
                <OfficialAdminBadges size="sm" showPill />
              )}
              <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-amber-500/90 to-emerald-500/90 text-slate-950 text-[10px] font-extrabold tracking-wide">
                {draftConfig.superAdminBadge || 'SUPER ADMIN'}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <OfficialAdminSubtitle
                title={draftConfig.officialTitle || 'OFFICIAL NEXUS ADMIN'}
              />
              <span className="text-[11px] text-[#AEBAC1] font-mono">
                • {draftConfig.superAdminEmail || currentEmail || PRIMARY_SUPER_ADMIN_EMAIL}
              </span>
            </div>
            <p className="text-xs text-[#8696A0] mt-1">{draftConfig.superAdminBio}</p>
            <p className="text-[11px] text-emerald-300/80 mt-1.5">
              Verified Super Admin privilege enforced via Firebase Auth + Firestore Security Rules — normal users cannot forge or assign Official Admin badges.
            </p>
          </div>
        </div>
        {onNavigateToRoles && (
          <button
            type="button"
            onClick={onNavigateToRoles}
            className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#25D366]/35 text-xs font-semibold text-[#E9EDEF] flex items-center gap-2 shrink-0"
          >
            <Shield className="w-4 h-4 text-[#25D366]" />
            Manage Authorized Admin Roles
          </button>
        )}
      </div>

      {/* Default Super Admin Visibility & Official Identity Form */}
      <form
        onSubmit={handleSaveGlobalConfig}
        className="rounded-2xl bg-[#182229] border border-[#2A3942] p-5 space-y-4"
      >
        <h4 className="text-sm font-semibold text-[#E9EDEF]">
          Official Admin Identity &amp; Global Visibility Defaults
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs text-[#AEBAC1] mb-1">Admin Display Name</label>
            <input
              type="text"
              maxLength={80}
              value={draftConfig.superAdminDisplayName}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, superAdminDisplayName: e.target.value }))
              }
              className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#AEBAC1] mb-1">Official Subtitle</label>
            <input
              type="text"
              maxLength={50}
              value={draftConfig.officialTitle ?? 'OFFICIAL NEXUS ADMIN'}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, officialTitle: e.target.value }))
              }
              placeholder="OFFICIAL NEXUS ADMIN"
              className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#AEBAC1] mb-1">Exclusive Badge Label</label>
            <input
              type="text"
              maxLength={40}
              value={draftConfig.superAdminBadge}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, superAdminBadge: e.target.value }))
              }
              className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#AEBAC1] mb-1">Admin Bio</label>
            <input
              type="text"
              maxLength={240}
              value={draftConfig.superAdminBio}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, superAdminBio: e.target.value }))
              }
              className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] px-3 py-2 text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#25D366]/35 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[#E9EDEF]">
                Official Crown, Green Shield &amp; OFFICIAL Pill
              </div>
              <div className="text-[11px] text-[#8696A0]">
                Display premium Official Admin badges, glowing green ring &amp; highlighted chat identity
              </div>
            </div>
            <input
              type="checkbox"
              checked={draftConfig.officialBadgeEnabled !== false}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, officialBadgeEnabled: e.target.checked }))
              }
              className="accent-[#00A884] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[#E9EDEF]">
                Sync Name &amp; Bio to My Chat Profile
              </div>
              <div className="text-[11px] text-[#8696A0]">
                Update your public user profile name and bio alongside Official Admin settings
              </div>
            </div>
            <input
              type="checkbox"
              checked={syncPublicProfile}
              onChange={(e) => setSyncPublicProfile(e.target.checked)}
              className="accent-[#00A884] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[#E9EDEF]">
                Default Admin Profile Visibility
              </div>
              <div className="text-[11px] text-[#8696A0]">
                Allow users without a custom rule to view your Admin profile card
              </div>
            </div>
            <input
              type="checkbox"
              checked={draftConfig.defaultAdminProfileVisible}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, defaultAdminProfileVisible: e.target.checked }))
              }
              className="accent-[#00A884] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[#E9EDEF]">
                Default Admin Chat Visibility
              </div>
              <div className="text-[11px] text-[#8696A0]">
                Allow users without a custom rule to start direct chats with Super Admin
              </div>
            </div>
            <input
              type="checkbox"
              checked={draftConfig.defaultAdminChatVisible}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, defaultAdminChatVisible: e.target.checked }))
              }
              className="accent-[#00A884] w-4 h-4"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={savingCfg}
          className="px-5 py-2 rounded-xl bg-[#00A884] hover:bg-[#008F72] text-white text-xs font-semibold"
        >
          {savingCfg ? 'Saving...' : 'Save Official Identity & Visibility Policy'}
        </button>
      </form>

      {/* Gmail User Search & Specific User Visibility Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 rounded-2xl bg-[#182229] border border-[#2A3942] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[#E9EDEF] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#25D366]" />
              Search Users by Gmail ({filteredUsers.length})
            </h4>
            <button
              type="button"
              onClick={loadDirectory}
              disabled={loadingUsers}
              className="text-xs text-[#53BDEB] hover:underline flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={gmailSearch}
              onChange={(e) => setGmailSearch(e.target.value)}
              placeholder="Search Gmail address or user name..."
              className="w-full rounded-xl bg-[#202C33] border border-[#2A3942] pl-9 pr-3 py-2 text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
            />
          </div>

          <div className="max-h-[360px] overflow-y-auto divide-y divide-[#2A3942]/60 rounded-xl border border-[#2A3942]">
            {loadingUsers && directoryUsers.length === 0 && (
              <div className="p-6 text-center text-xs text-[#8696A0]">
                Loading registered user accounts & Gmail addresses...
              </div>
            )}
            {!loadingUsers && filteredUsers.length === 0 && (
              <div className="p-6 text-center text-xs text-[#8696A0]">
                No matching user accounts found.
              </div>
            )}
            {filteredUsers.map((u) => {
              const rule = rulesMap[u.uid];
              const isSelected = selectedUser?.uid === u.uid;
              return (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => setSelectedUserUid(u.uid)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                    isSelected ? 'bg-[#202C33]' : 'hover:bg-[#1E2A31]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E9EDEF] truncate">{u.name}</div>
                    <div className="text-[11px] font-mono text-[#53BDEB] truncate">
                      {u.email || 'No verified Gmail'}
                    </div>
                  </div>
                  {rule ? (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold shrink-0">
                      CUSTOM RULE
                    </span>
                  ) : (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-[#2A3942] text-[#8696A0] shrink-0">
                      DEFAULT
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected User Controls */}
        <div className="lg:col-span-6 rounded-2xl bg-[#182229] border border-[#2A3942] p-5 flex flex-col justify-between">
          {selectedUser ? (
            <div className="space-y-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#8696A0]">
                  Selected User Visibility Permissions
                </div>
                <h5 className="text-base font-bold text-[#E9EDEF] mt-1">{selectedUser.name}</h5>
                <p className="text-xs font-mono text-[#53BDEB]">
                  {selectedUser.email || selectedUser.uid}
                </p>
              </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {effectiveSelectedProfileVisible ? (
                      <Eye className="w-4 h-4 text-[#25D366] mt-0.5" />
                    ) : (
                      <EyeOff className="w-4 h-4 text-rose-400 mt-0.5" />
                    )}
                    <div>
                      <div className="text-xs font-semibold text-[#E9EDEF]">
                        Admin Profile Visibility
                      </div>
                      <div className="text-[11px] text-[#8696A0]">
                        Can this user see your Super Admin profile photo, badge, and bio?
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={updatingUid === selectedUser.uid}
                    onClick={() =>
                      handleToggleUserRule(
                        selectedUser,
                        'adminProfileVisible',
                        !effectiveSelectedProfileVisible
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      effectiveSelectedProfileVisible
                        ? 'bg-[#00A884] text-white'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {effectiveSelectedProfileVisible ? 'Enabled' : 'Hidden'}
                  </button>
                </div>

                <div className="p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <MessageSquare
                      className={`w-4 h-4 mt-0.5 ${
                        effectiveSelectedChatVisible ? 'text-[#25D366]' : 'text-rose-400'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-semibold text-[#E9EDEF]">
                        Admin Chat Visibility
                      </div>
                      <div className="text-[11px] text-[#8696A0]">
                        Can this user message Super Admin directly or only use NEXUS AI SUPPORT?
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={updatingUid === selectedUser.uid}
                    onClick={() =>
                      handleToggleUserRule(
                        selectedUser,
                        'adminChatVisible',
                        !effectiveSelectedChatVisible
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      effectiveSelectedChatVisible
                        ? 'bg-[#00A884] text-white'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {effectiveSelectedChatVisible ? 'Enabled' : 'Hidden'}
                  </button>
                </div>
              </div>

              {selectedRule && (
                <button
                  type="button"
                  disabled={updatingUid === selectedUser.uid}
                  onClick={() => setConfirmResetRuleUser(selectedUser)}
                  className="text-xs text-[#8696A0] hover:text-white underline"
                >
                  Clear custom override (use global default)
                </button>
              )}
            </div>
          ) : (
            <div className="text-center text-xs text-[#8696A0] py-12">
              Select a user from the Gmail search list to manage Admin Profile & Chat visibility.
            </div>
          )}
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(confirmResetRuleUser)}
        title="Clear Custom Visibility Override"
        description={`Reset custom Admin Profile & Chat visibility settings for ${confirmResetRuleUser?.email || confirmResetRuleUser?.name || ''} back to global Super Admin defaults?`}
        confirmLabel="Clear Override"
        tone="warning"
        busy={Boolean(confirmResetRuleUser && updatingUid === confirmResetRuleUser.uid)}
        onCancel={() => !updatingUid && setConfirmResetRuleUser(null)}
        onConfirm={async () => {
          if (!confirmResetRuleUser) return;
          await handleResetUserRule(confirmResetRuleUser.uid);
          setConfirmResetRuleUser(null);
        }}
      />
    </div>
  );
};
