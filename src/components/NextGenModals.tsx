import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Calendar,
  Check,
  Clock,
  Edit3,
  FileText,
  Fingerprint,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MapPin,
  MessageSquareText,
  Palette,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {
  ChatCustomizationPrefs,
  CompanionPrivacyConfig,
  DEFAULT_CHAT_CUSTOMIZATION,
  ExperienceBubbleStyleId,
  ExperienceCornerStyleId,
  ExperienceSoundItem,
  GroupEventData,
  MemoryBookmarkRecord,
  Message,
  PasskeyCredentialRecord,
  PerChatUniversePrefs,
  PrivateVaultConfig,
  ScheduledMessageRecord,
} from '../types';
import {
  AiCompanionMode,
  cancelScheduledMessage,
  createScheduledMessage,
  fetchAiCompanion,
  fetchScheduledMessages,
  hashVaultPin,
  TRANSLATION_LANGUAGES,
  updateScheduledMessage,
  verifyVaultPin,
} from '../services/nextGenService';
import {
  BUILTIN_EXPERIENCE_SOUNDS,
  CHAT_THEME_GALLERY,
  compressChatWallpaperFile,
  resolveChatThemeAppearance,
} from '../services/experienceCenterService';
import { verifyPasskeyAssertion } from '../services/securityCenterService';

// ============================================================
// 01. NEXUS AI COMPANION MODAL (Opt-In Privacy Protected)
// ============================================================
interface AiCompanionModalProps {
  open: boolean;
  onClose: () => void;
  conversationName: string;
  messages: Message[];
  initialDraft: string;
  initialMode?: AiCompanionMode;
  preferredLanguage?: string;
  privacyConfig: CompanionPrivacyConfig;
  onUpdatePrivacy: (next: CompanionPrivacyConfig) => Promise<void> | void;
  onInsertDraft: (text: string) => void;
}

export const AiCompanionModal: React.FC<AiCompanionModalProps> = ({
  open,
  onClose,
  conversationName,
  messages,
  initialDraft,
  initialMode = 'reply_suggestions',
  preferredLanguage = 'en',
  privacyConfig,
  onUpdatePrivacy,
  onInsertDraft,
}) => {
  const [mode, setMode] = useState<AiCompanionMode>(initialMode);
  const [tone, setTone] = useState<'natural' | 'friendly' | 'professional' | 'concise' | 'funny'>('natural');
  const [promptInput, setPromptInput] = useState(initialDraft);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resultText, setResultText] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setPromptInput(initialDraft);
    setError('');
    setResultText('');
    setSuggestions([]);
  }, [open, initialMode, initialDraft]);

  if (!open) return null;

  const needsChatRead = mode === 'reply_suggestions' || mode === 'summarize';
  const hasChatReadPermission =
    mode === 'summarize'
      ? privacyConfig.allowChatReadOnInvoke && privacyConfig.allowConversationSummary
      : privacyConfig.allowChatReadOnInvoke;

  const langLabel =
    TRANSLATION_LANGUAGES.find((l) => l.code === preferredLanguage)?.label || preferredLanguage;

  const handleRun = async () => {
    setError('');
    if (needsChatRead && !hasChatReadPermission) {
      setError('Grant explicit chat-reading permission below before scanning messages.');
      return;
    }
    if ((mode === 'write_assist' || mode === 'rewrite') && !promptInput.trim()) {
      setError(mode === 'rewrite' ? 'Enter a draft message to rewrite.' : 'Describe what you want to write.');
      return;
    }
    setLoading(true);
    try {
      const recentContext =
        needsChatRead && hasChatReadPermission
          ? messages
              .filter((m) => !m.deletedForAll && m.text?.trim())
              .slice(-14)
              .map((m) => ({
                sender: m.isMe ? 'Me' : m.senderName || conversationName,
                text: m.text.slice(0, 320),
              }))
          : undefined;
      const res = await fetchAiCompanion({
        mode,
        text: promptInput.trim() || undefined,
        tone,
        language: langLabel,
        privacyAuthorized: needsChatRead ? hasChatReadPermission : false,
        conversationContext: recentContext,
      });
      setResultText(res.text || '');
      setSuggestions(Array.isArray(res.suggestions) ? res.suggestions : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Companion is currently unavailable.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full max-w-lg max-h-[88dvh] flex flex-col bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#222E35] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-display font-bold text-[#E9EDEF] truncate">
                Nexus AI Companion
              </h3>
              <p className="text-[11px] text-[#8696A0] truncate">
                Privacy-first assistant · {conversationName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Companion"
            className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scrollbar">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                { id: 'reply_suggestions', label: 'Replies' },
                { id: 'write_assist', label: 'Write' },
                { id: 'rewrite', label: 'Rewrite' },
                { id: 'summarize', label: 'Summarize' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError('');
                }}
                className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  mode === tab.id
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Privacy Consent Gate */}
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <Shield className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#E9EDEF]">
                    Allow reading recent messages on tap
                  </p>
                  <p className="text-[11px] text-[#8696A0]">
                    AI never accesses private chats unless you authorize this permission.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={privacyConfig.allowChatReadOnInvoke}
                onChange={(e) =>
                  void onUpdatePrivacy({
                    ...privacyConfig,
                    allowChatReadOnInvoke: e.target.checked,
                    updatedAtMs: Date.now(),
                  })
                }
                aria-label="Allow AI Companion to read recent messages when invoked"
                className="w-4 h-4 accent-[#25D366] shrink-0"
              />
            </div>

            {mode === 'summarize' && (
              <label className="flex items-center justify-between gap-3 pt-2 border-t border-[#222E35]/80 cursor-pointer">
                <span className="text-[11px] text-[#E9EDEF]">Allow conversation summaries</span>
                <input
                  type="checkbox"
                  checked={privacyConfig.allowConversationSummary}
                  onChange={(e) =>
                    void onUpdatePrivacy({
                      ...privacyConfig,
                      allowConversationSummary: e.target.checked,
                      updatedAtMs: Date.now(),
                    })
                  }
                  className="w-4 h-4 accent-[#25D366]"
                />
              </label>
            )}
          </div>

          {/* Prompt / Draft Input */}
          {(mode === 'write_assist' || mode === 'rewrite') && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#8696A0]">
                {mode === 'rewrite' ? 'Message draft to polish' : 'Topic or instruction'}
              </label>
              <textarea
                rows={3}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder={
                  mode === 'rewrite'
                    ? 'Paste or type your message to rewrite...'
                    : 'e.g., Politely reschedule our call to tomorrow at 5 PM...'
                }
                className="w-full p-3 rounded-2xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
              />
              <div className="flex items-center gap-1.5 flex-wrap">
                {(['natural', 'friendly', 'professional', 'concise', 'funny'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTone(t)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize ${
                      tone === t
                        ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                        : 'bg-[#202C33] text-[#8696A0]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 break-words">{error}</span>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleRun()}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 text-rose-100 font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleRun()}
            className="w-full py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            <span>
              {loading
                ? 'Thinking...'
                : mode === 'reply_suggestions'
                  ? 'Generate Reply Suggestions'
                  : mode === 'summarize'
                    ? 'Summarize Conversation'
                    : mode === 'rewrite'
                      ? `Rewrite (${tone})`
                      : 'Write Draft'}
            </span>
          </button>

          {/* Suggestions Output */}
          {suggestions.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-[#8696A0] uppercase tracking-wider">
                Tap a reply to insert
              </p>
              <div className="space-y-1.5">
                {suggestions.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      onInsertDraft(s);
                      onClose();
                    }}
                    className="w-full text-left p-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs text-[#E9EDEF] flex items-center justify-between gap-2"
                  >
                    <span>{s}</span>
                    <Send className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Summary or Draft Output */}
          {resultText && (
            <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-3.5 space-y-3">
              <p className="text-xs text-[#E9EDEF] whitespace-pre-wrap leading-relaxed">
                {resultText}
              </p>
              {mode !== 'summarize' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onInsertDraft(resultText);
                      onClose();
                    }}
                    className="px-4 py-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold"
                  >
                    Use in Composer
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// 05. SCHEDULED MESSAGES MODAL
// ============================================================
function toDateTimeLocalValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface ScheduledMessagesModalProps {
  open: boolean;
  onClose: () => void;
  chatId?: string;
  chatName?: string;
  isGroup?: boolean;
  recipientUid?: string;
  participantIds?: string[];
  senderName: string;
  senderAvatarUrl?: string;
  initialDraft?: string;
  onScheduledCreated?: () => void;
}

export const ScheduledMessagesModal: React.FC<ScheduledMessagesModalProps> = ({
  open,
  onClose,
  chatId,
  chatName,
  isGroup = false,
  recipientUid,
  participantIds = [],
  senderName,
  senderAvatarUrl,
  initialDraft = '',
  onScheduledCreated,
}) => {
  const [items, setItems] = useState<ScheduledMessageRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState(initialDraft);
  const [dateTimeLocal, setDateTimeLocal] = useState(() =>
    toDateTimeLocalValue(Date.now() + 15 * 60 * 1000)
  );
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editDateLocal, setEditDateLocal] = useState('');

  const loadList = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchScheduledMessages(chatId);
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load scheduled messages.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setText(initialDraft);
    setDateTimeLocal(toDateTimeLocalValue(Date.now() + 15 * 60 * 1000));
    setEditingId(null);
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chatId]);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatId || !chatName || !text.trim() || submitting) return;
    const scheduledAtMs = new Date(dateTimeLocal).getTime();
    if (!Number.isFinite(scheduledAtMs) || scheduledAtMs <= Date.now() + 10_000) {
      setError('Pick a future date & time at least 1 minute ahead.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await createScheduledMessage({
        chatId,
        chatName,
        isGroup,
        recipientUid,
        participantIds,
        senderName,
        senderAvatarUrl,
        text: text.trim(),
        scheduledAtMs,
      });
      setText('');
      setDateTimeLocal(toDateTimeLocalValue(Date.now() + 15 * 60 * 1000));
      onScheduledCreated?.();
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule message.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    const scheduledAtMs = new Date(editDateLocal).getTime();
    if (!editText.trim() || !Number.isFinite(scheduledAtMs) || scheduledAtMs <= Date.now()) {
      setError('Enter message text and a valid future time.');
      return;
    }
    try {
      await updateScheduledMessage(id, { text: editText.trim(), scheduledAtMs });
      setEditingId(null);
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update schedule.');
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await cancelScheduledMessage(id);
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel scheduled message.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full max-w-lg max-h-[88dvh] flex flex-col bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#222E35] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-display font-bold text-[#E9EDEF] truncate">
                Scheduled Messages
              </h3>
              <p className="text-[11px] text-[#8696A0] truncate">
                {chatName ? `Queue for ${chatName}` : 'All scheduled messages'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scheduled messages"
            className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scrollbar">
          {chatId && (
            <form
              onSubmit={(e) => void handleCreate(e)}
              className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-3"
            >
              <p className="text-xs font-semibold text-[#E9EDEF]">Schedule new message</p>
              <textarea
                rows={2}
                required
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write message to deliver later..."
                className="w-full p-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
              />
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="datetime-local"
                  value={dateTimeLocal}
                  onChange={(e) => setDateTimeLocal(e.target.value)}
                  className="flex-1 h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
                <button
                  type="submit"
                  disabled={submitting || !text.trim()}
                  className="px-4 h-9 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold shrink-0"
                >
                  {submitting ? 'Scheduling...' : 'Schedule'}
                </button>
              </div>
            </form>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3.5 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#25D366]" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8696A0]">
              No scheduled messages yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const editable = item.status === 'scheduled';
                const isEditing = editingId === item.id;
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                          {item.chatName}
                        </p>
                        <p className="text-[11px] text-[#8696A0] tabular-nums">
                          {new Date(item.scheduledAtMs).toLocaleString()}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          item.status === 'sent'
                            ? 'bg-[#25D366]/15 text-[#25D366]'
                            : item.status === 'cancelled'
                              ? 'bg-slate-600/30 text-[#8696A0]'
                              : item.status === 'failed'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2 pt-1">
                        <textarea
                          rows={2}
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="w-full p-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                        />
                        <input
                          type="datetime-local"
                          value={editDateLocal}
                          onChange={(e) => setEditDateLocal(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1 rounded-lg text-xs text-[#8696A0]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(item.id)}
                            className="px-3 py-1 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[#E9EDEF] whitespace-pre-wrap break-words">
                        {item.text}
                      </p>
                    )}

                    {editable && !isEditing && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditText(item.text);
                            setEditDateLocal(toDateTimeLocalValue(item.scheduledAtMs));
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#111B21] text-[11px] font-medium text-[#E9EDEF] flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCancel(item.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-[11px] font-medium text-rose-300 flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// 06. PERSONAL CHAT UNIVERSE MODAL (Per-Chat Wallpaper & Sounds)
// ============================================================
interface PersonalChatUniverseModalProps {
  open: boolean;
  onClose: () => void;
  chatId: string;
  chatName: string;
  currentPrefs?: PerChatUniversePrefs;
  globalCustomization: ChatCustomizationPrefs;
  customSounds?: ExperienceSoundItem[];
  onSave: (next: PerChatUniversePrefs) => Promise<void> | void;
  onReset: () => Promise<void> | void;
}

export const PersonalChatUniverseModal: React.FC<PersonalChatUniverseModalProps> = ({
  open,
  onClose,
  chatId,
  chatName,
  currentPrefs,
  globalCustomization,
  customSounds = [],
  onSave,
  onReset,
}) => {
  const [draft, setDraft] = useState<PerChatUniversePrefs>({
    ...DEFAULT_CHAT_CUSTOMIZATION,
    ...globalCustomization,
    ...(currentPrefs || {}),
    chatId,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft({
      ...DEFAULT_CHAT_CUSTOMIZATION,
      ...globalCustomization,
      ...(currentPrefs || {}),
      chatId,
    });
    setError('');
  }, [open, chatId, currentPrefs, globalCustomization]);

  if (!open) return null;

  const previewAppearance = resolveChatThemeAppearance(draft);
  const incomingSounds = [
    ...BUILTIN_EXPERIENCE_SOUNDS.filter((s) => s.category === 'incoming'),
    ...customSounds.filter((s) => s.enabled && s.category === 'incoming'),
  ];

  const handleUploadWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const dataUrl = await compressChatWallpaperFile(file);
      setDraft((prev) => ({ ...prev, customWallpaperUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process wallpaper.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full max-w-lg max-h-[90dvh] flex flex-col bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#222E35] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-display font-bold text-[#E9EDEF] truncate">
                Personal Chat Universe
              </h3>
              <p className="text-[11px] text-[#8696A0] truncate">Custom look & sound for {chatName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat universe"
            className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scrollbar">
          {/* Live Preview */}
          <div
            style={previewAppearance.containerStyle}
            className="rounded-2xl border border-[#2A3942] p-4 space-y-2.5 bg-[#0B141A]"
          >
            <div className="flex justify-start">
              <div
                style={
                  previewAppearance.receivedBubbleColor
                    ? { backgroundColor: previewAppearance.receivedBubbleColor }
                    : undefined
                }
                className="px-3.5 py-2 rounded-2xl bg-[#202C33] text-xs text-[#E9EDEF] shadow-xs"
              >
                Hey! Loving our custom vibe here.
              </div>
            </div>
            <div className="flex justify-end">
              <div
                style={
                  previewAppearance.sentBubbleColor
                    ? { backgroundColor: previewAppearance.sentBubbleColor }
                    : undefined
                }
                className="px-3.5 py-2 rounded-2xl bg-[#005C4B] text-xs text-[#E9EDEF] shadow-xs"
              >
                Per-chat theme + sound looks awesome!
              </div>
            </div>
          </div>

          {/* Preset Theme Grid */}
          <div>
            <p className="text-xs font-semibold text-[#8696A0] mb-2">Theme Presets</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {CHAT_THEME_GALLERY.slice(0, 9).map((preset) => {
                const selected = draft.presetThemeId === preset.id && !draft.customWallpaperUrl;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        presetThemeId: preset.id,
                        category: preset.category,
                        customBgColor: '',
                        customWallpaperUrl: '',
                        sentBubbleColor: preset.sentBubbleColor,
                        receivedBubbleColor: preset.receivedBubbleColor,
                      }))
                    }
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'border-[#25D366] bg-[#25D366]/10'
                        : 'border-[#2A3942] bg-[#202C33] hover:border-[#374854]'
                    }`}
                  >
                    <div
                      className="h-6 w-full rounded-lg mb-1.5 border border-white/10"
                      style={{ background: preset.backgroundCss || preset.backgroundColor }}
                    />
                    <p className="text-[11px] font-semibold text-[#E9EDEF] truncate">{preset.name}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Wallpaper Upload & Custom Colors */}
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] text-[#8696A0]">
              My Bubble Color
              <input
                type="color"
                value={draft.sentBubbleColor || '#005C4B'}
                onChange={(e) => setDraft((prev) => ({ ...prev, sentBubbleColor: e.target.value }))}
                className="mt-1 w-full h-9 rounded-lg bg-[#202C33] border border-[#2A3942] cursor-pointer"
              />
            </label>
            <label className="text-[11px] text-[#8696A0]">
              Friend Bubble Color
              <input
                type="color"
                value={draft.receivedBubbleColor || '#202C33'}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, receivedBubbleColor: e.target.value }))
                }
                className="mt-1 w-full h-9 rounded-lg bg-[#202C33] border border-[#2A3942] cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] text-[#8696A0]">
              Bubble Style
              <select
                value={draft.bubbleStyle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    bubbleStyle: e.target.value as ExperienceBubbleStyleId,
                  }))
                }
                className="mt-1 w-full h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="classic">Classic</option>
                <option value="glass">Frosted Glass</option>
                <option value="pill">Pill</option>
                <option value="minimal">Minimal</option>
              </select>
            </label>
            <label className="text-[11px] text-[#8696A0]">
              Corners
              <select
                value={draft.cornerStyle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    cornerStyle: e.target.value as ExperienceCornerStyleId,
                  }))
                }
                className="mt-1 w-full h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="rounded">Rounded</option>
                <option value="soft">Soft</option>
                <option value="sharp">Sharp</option>
              </select>
            </label>
          </div>

          {/* Custom Wallpaper Image */}
          <div className="flex items-center gap-2">
            <input
              ref={wallpaperInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleUploadWallpaper(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => wallpaperInputRef.current?.click()}
              className="flex-1 h-9 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-[#25D366]" />
              <span>{draft.customWallpaperUrl ? 'Change Wallpaper' : 'Upload Wallpaper'}</span>
            </button>
            {draft.customWallpaperUrl && (
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, customWallpaperUrl: '' }))}
                className="h-9 px-3 rounded-xl bg-rose-500/15 text-xs font-semibold text-rose-300"
              >
                Remove
              </button>
            )}
          </div>

          {/* Per-Chat Notification Sound */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#8696A0] mb-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Custom Notification Sound</span>
            </label>
            <select
              value={draft.soundId || ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, soundId: e.target.value || undefined }))}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
            >
              <option value="">Use Default Sound</option>
              <option value="silent">Silent for this chat</option>
              {incomingSounds.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={async () => {
                setSaving(true);
                try {
                  await onReset();
                  onClose();
                } finally {
                  setSaving(false);
                }
              }}
              className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#8696A0] flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore Default</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave({ ...draft, chatId, updatedAtMs: Date.now() });
                  onClose();
                } finally {
                  setSaving(false);
                }
              }}
              className="px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>Apply to Chat</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================
// 07. MEMORY LANE MODAL (Timeline, Filter Media/Links/Files, Bookmarks)
// ============================================================
interface MemoryLaneModalProps {
  open: boolean;
  onClose: () => void;
  chatId: string;
  chatName: string;
  messages: Message[];
  bookmarks: MemoryBookmarkRecord[];
  onToggleBookmark: (msg: Message) => Promise<void> | void;
  onJumpToMessage: (messageId: string) => void;
}

export const MemoryLaneModal: React.FC<MemoryLaneModalProps> = ({
  open,
  onClose,
  chatId,
  chatName,
  messages,
  bookmarks,
  onToggleBookmark,
  onJumpToMessage,
}) => {
  const [filterTab, setFilterTab] = useState<'all' | 'media' | 'files' | 'links' | 'bookmarks'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [queryText, setQueryText] = useState('');

  const bookmarkedIds = useMemo(
    () => new Set(bookmarks.filter((b) => b.chatId === chatId).map((b) => b.messageId)),
    [bookmarks, chatId]
  );

  const filteredItems = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return messages
      .filter((m) => !m.deletedForAll)
      .filter((m) => {
        if (filterTab === 'media') return m.type === 'image' || m.type === 'video';
        if (filterTab === 'files') return m.type === 'document' || m.type === 'audio' || m.type === 'voice';
        if (filterTab === 'links') return /https?:\/\/\S+/i.test(m.text || '');
        if (filterTab === 'bookmarks') return bookmarkedIds.has(m.id);
        return true;
      })
      .filter((m) => {
        if (!dateFilter || !m.createdAtMs) return true;
        const d = new Date(m.createdAtMs);
        const pad = (n: number) => String(n).padStart(2, '0');
        const isoDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        return isoDate === dateFilter;
      })
      .filter((m) => {
        if (!q) return true;
        return (
          (m.text || '').toLowerCase().includes(q) ||
          (m.fileName || '').toLowerCase().includes(q) ||
          (m.senderName || '').toLowerCase().includes(q)
        );
      })
      .slice(-80)
      .reverse();
  }, [messages, filterTab, dateFilter, queryText, bookmarkedIds]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full max-w-lg max-h-[88dvh] flex flex-col bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#222E35] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-display font-bold text-[#E9EDEF] truncate">Memory Lane</h3>
              <p className="text-[11px] text-[#8696A0] truncate">
                {chatName} · Timeline, Media & Bookmarks
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Memory Lane"
            className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 border-b border-[#222E35] shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'Timeline' },
                { id: 'media', label: 'Photos/Videos' },
                { id: 'files', label: 'Files/Audio' },
                { id: 'links', label: 'Links' },
                { id: 'bookmarks', label: `Bookmarks (${bookmarkedIds.size})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  filterTab === tab.id
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search memories..."
              className="h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#25D366]"
            />
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="flex-1 h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  className="px-2.5 h-9 rounded-xl bg-[#202C33] text-xs text-[#8696A0]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5">
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8696A0]">
              No matching memories found for this filter.
            </div>
          ) : (
            filteredItems.map((m) => {
              const isBookmarked = bookmarkedIds.has(m.id);
              return (
                <div
                  key={m.id}
                  className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-3 flex items-start justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToMessage(m.id);
                      onClose();
                    }}
                    className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#111B21] text-[#25D366] flex items-center justify-center shrink-0 mt-0.5">
                      {m.type === 'image' || m.type === 'video' ? (
                        <ImageIcon className="w-4 h-4" />
                      ) : m.type === 'document' || m.type === 'audio' || m.type === 'voice' ? (
                        <FileText className="w-4 h-4" />
                      ) : /https?:\/\//i.test(m.text || '') ? (
                        <Link2 className="w-4 h-4" />
                      ) : (
                        <MessageSquareText className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11px] text-[#8696A0]">
                        <span className="font-semibold text-[#25D366] truncate">
                          {m.isMe ? 'You' : m.senderName || chatName}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {m.createdAtMs ? new Date(m.createdAtMs).toLocaleDateString() : m.timestamp}
                        </span>
                      </div>
                      <p className="text-xs text-[#E9EDEF] line-clamp-2 mt-0.5 break-words">
                        {m.text || m.fileName || m.type}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleBookmark(m)}
                    aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark memory'}
                    className={`p-2 rounded-xl transition-colors shrink-0 ${
                      isBookmarked
                        ? 'bg-amber-500/20 text-amber-400'
                        : 'bg-[#111B21] text-[#8696A0] hover:text-amber-400'
                    }`}
                  >
                    <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-amber-400' : ''}`} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// 08. GROUP EVENT SCHEDULER MODAL
// ============================================================
interface GroupEventModalProps {
  open: boolean;
  onClose: () => void;
  currentUid: string;
  onCreateEvent: (eventData: GroupEventData) => Promise<void>;
}

export const GroupEventModal: React.FC<GroupEventModalProps> = ({
  open,
  onClose,
  currentUid,
  onCreateEvent,
}) => {
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [eventDateTime, setEventDateTime] = useState(() =>
    toDateTimeLocalValue(Date.now() + 2 * 60 * 60 * 1000)
  );
  const [reminderMin, setReminderMin] = useState(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setLocation('');
    setDescription('');
    setEventDateTime(toDateTimeLocalValue(Date.now() + 2 * 60 * 60 * 1000));
    setReminderMin(30);
    setError('');
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const eventAtMs = new Date(eventDateTime).getTime();
    if (!cleanTitle) {
      setError('Enter an event title.');
      return;
    }
    if (!Number.isFinite(eventAtMs) || eventAtMs <= Date.now()) {
      setError('Choose a future date and time for the event.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onCreateEvent({
        id: `evt_${Date.now().toString(36)}`,
        title: cleanTitle.slice(0, 120),
        description: description.trim().slice(0, 400) || undefined,
        location: location.trim().slice(0, 140) || undefined,
        eventAtMs,
        reminderMinutesBefore: reminderMin,
        createdBy: currentUid,
        rsvps: {
          going: [currentUid],
          maybe: [],
          declined: [],
        },
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create event.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleSubmit(e)}
        className="animate-sheet-up w-full max-w-md max-h-[88dvh] overflow-y-auto bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-[#2A3942] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#25D366]" />
            <h3 className="text-base font-display font-bold text-[#E9EDEF]">Schedule Group Event</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event scheduler"
            className="p-1.5 rounded-full text-[#8696A0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>
          <label className="block text-xs text-[#8696A0] mb-1">Event Name *</label>
          <input
            type="text"
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Weekend Meetup or Project Sync"
            className="w-full h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
          />
        </div>

        <div>
          <label className="block text-xs text-[#8696A0] mb-1">Date & Time *</label>
          <input
            type="datetime-local"
            required
            value={eventDateTime}
            onChange={(e) => setEventDateTime(e.target.value)}
            className="w-full h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
          />
        </div>

        <div>
          <label className="block text-xs text-[#8696A0] mb-1">Location / Link (optional)</label>
          <div className="relative">
            <MapPin className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              maxLength={140}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Cafe, address, or call link"
              className="w-full h-10 pl-9 pr-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-[#8696A0] mb-1">Notes (optional)</label>
          <textarea
            rows={2}
            maxLength={400}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Agenda or details for members..."
            className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] resize-none"
          />
        </div>

        <div>
          <label className="block text-xs text-[#8696A0] mb-1">Reminder</label>
          <select
            value={reminderMin}
            onChange={(e) => setReminderMin(Number(e.target.value) || 0)}
            className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
          >
            <option value={15}>15 minutes before</option>
            <option value={30}>30 minutes before</option>
            <option value={60}>1 hour before</option>
            <option value={1440}>1 day before</option>
            <option value={0}>No reminder</option>
          </select>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs text-[#8696A0]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="px-5 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
          >
            {submitting ? 'Creating...' : 'Send Event'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ============================================================
// 09. PRIVATE CHAT VAULT PIN / BIOMETRIC MODAL
// ============================================================
interface PrivateVaultPinModalProps {
  open: boolean;
  mode: 'unlock' | 'setup';
  chatName?: string;
  vaultConfig: PrivateVaultConfig;
  passkeys?: PasskeyCredentialRecord[];
  onClose: () => void;
  onUnlockSuccess?: () => void;
  onSaveVaultConfig?: (next: PrivateVaultConfig) => Promise<void> | void;
}

export const PrivateVaultPinModal: React.FC<PrivateVaultPinModalProps> = ({
  open,
  mode,
  chatName,
  vaultConfig,
  passkeys = [],
  onClose,
  onUnlockSuccess,
  onSaveVaultConfig,
}) => {
  const [pinInput, setPinInput] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [recoveryHint, setRecoveryHint] = useState(vaultConfig.recoveryHint || '');
  const [biometricEnabled, setBiometricEnabled] = useState(Boolean(vaultConfig.biometricEnabled));
  const [showHint, setShowHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPinInput('');
    setConfirmPin('');
    setRecoveryHint(vaultConfig.recoveryHint || '');
    setBiometricEnabled(Boolean(vaultConfig.biometricEnabled));
    setShowHint(false);
    setError('');
  }, [open, vaultConfig]);

  if (!open) return null;

  const canUseBiometric = Boolean(vaultConfig.biometricEnabled && passkeys.length > 0);

  const handleUnlockPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const ok = await verifyVaultPin(pinInput, vaultConfig.pinSalt, vaultConfig.pinHash);
      if (!ok) {
        setError('Incorrect Vault PIN. Try again.');
        return;
      }
      onUnlockSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify Vault PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleBiometricUnlock = async () => {
    if (busy || passkeys.length === 0) return;
    setError('');
    setBusy(true);
    try {
      await verifyPasskeyAssertion(passkeys);
      onUnlockSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric passkey unlock failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveVaultConfig || busy) return;
    setError('');
    if (!/^\d{4,12}$/.test(pinInput.trim())) {
      setError('Enter a 4 to 12 digit PIN.');
      return;
    }
    if (pinInput.trim() !== confirmPin.trim()) {
      setError('PIN confirmation does not match.');
      return;
    }
    setBusy(true);
    try {
      const { pinHash, pinSalt } = await hashVaultPin(pinInput);
      await onSaveVaultConfig({
        ...vaultConfig,
        pinHash,
        pinSalt,
        biometricEnabled,
        recoveryHint: recoveryHint.trim().slice(0, 100),
        updatedAtMs: Date.now(),
      });
      onUnlockSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Vault PIN.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full max-w-sm bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-[#2A3942] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-display font-bold text-[#E9EDEF] truncate">
                {mode === 'unlock' ? 'Unlock Private Chat' : 'Configure Chat Vault PIN'}
              </h3>
              <p className="text-[11px] text-[#8696A0] truncate">
                {mode === 'unlock'
                  ? chatName || 'Protected conversation'
                  : 'Secured with salted PBKDF2-HMAC-SHA256'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close vault dialog"
            className="p-1.5 rounded-full text-[#8696A0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {mode === 'unlock' ? (
          <form onSubmit={(e) => void handleUnlockPin(e)} className="space-y-3">
            <div>
              <label className="block text-xs text-[#8696A0] mb-1">Vault PIN</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  maxLength={12}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="Enter Vault PIN"
                  className="w-full h-11 pl-9 pr-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] tracking-widest focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>
            </div>

            {vaultConfig.recoveryHint && (
              <div className="text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className="text-[#53BDEB] hover:underline"
                >
                  {showHint ? 'Hide recovery hint' : 'Forgot PIN? Show hint'}
                </button>
                {showHint && (
                  <p className="mt-1 p-2 rounded-xl bg-[#202C33] text-[#E9EDEF]">
                    Hint: {vaultConfig.recoveryHint}
                  </p>
                )}
              </div>
            )}

            {error && <p className="text-xs text-rose-400">{error}</p>}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="submit"
                disabled={busy || !pinInput.trim()}
                className="w-full py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold"
              >
                {busy ? 'Verifying...' : 'Unlock Chat'}
              </button>
              {canUseBiometric && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBiometricUnlock()}
                  className="w-full py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center justify-center gap-2"
                >
                  <Fingerprint className="w-4 h-4 text-[#25D366]" />
                  <span>Unlock with Passkey / Biometrics</span>
                </button>
              )}
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleSaveSetup(e)} className="space-y-3">
            <div>
              <label className="block text-xs text-[#8696A0] mb-1">New Vault PIN (4–12 digits)</label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={12}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="Enter PIN"
                className="w-full h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#8696A0] mb-1">Confirm Vault PIN</label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={12}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="Re-enter PIN"
                className="w-full h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#8696A0] mb-1">Recovery Hint (optional)</label>
              <input
                type="text"
                maxLength={100}
                value={recoveryHint}
                onChange={(e) => setRecoveryHint(e.target.value)}
                placeholder="e.g., First pet birth year"
                className="w-full h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </div>
            {passkeys.length > 0 && (
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#202C33] cursor-pointer">
                <span className="text-xs text-[#E9EDEF]">Allow Passkey / Biometric unlock</span>
                <input
                  type="checkbox"
                  checked={biometricEnabled}
                  onChange={(e) => setBiometricEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#25D366]"
                />
              </label>
            )}
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full text-xs text-[#8696A0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
              >
                {busy ? 'Encrypting...' : 'Save Vault PIN'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
