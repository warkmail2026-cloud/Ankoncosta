import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ImagePlus,
  Info,
  Mic,
  MicOff,
  MoreVertical,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import { AiFriendBadge, MetaAiAvatar } from './MetaAiAvatar';
import { MetaAiProfileModal } from './MetaAiProfileModal';
import { PortalDropdown } from './PortalDropdown';
import {
  META_AI_PERSONALITIES,
  META_AI_STARTER_PROMPTS,
  MetaAiMessage,
  sanitizeAiErrorMessage,
} from '../services/metaAiService';
import {
  fetchPublicAiSupportStatus,
  getCachedPublicAiSupportStatus,
} from '../services/aiAdminService';
import {
  AiJobRecord,
  DEFAULT_META_AI_FRIEND_CONFIG,
  MetaAiFriendConfig,
  MetaAiPersonalityId,
  PublicAiSupportStatus,
} from '../types';
import { compressImageFile } from '../services/chatMediaService';
import {
  makeClientRequestId,
  retryBackgroundAiJob,
  submitBackgroundAiJob,
  subscribeUserAiJobs,
} from '../services/aiJobService';

interface MetaAiThreadViewProps {
  userName: string;
  messages: MetaAiMessage[];
  metaAiConfig?: MetaAiFriendConfig;
  onChangeMessages: (updater: (prev: MetaAiMessage[]) => MetaAiMessage[]) => void;
  onClearHistory: () => void;
  onDeleteChat?: () => Promise<void> | void;
  onBack: () => void;
  focusSignal?: number;
}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderFormattedLine(line: string, lineKey: string) {
  if (!line.includes('**') && !line.includes('`')) {
    return <React.Fragment key={lineKey}>{line}</React.Fragment>;
  }
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <React.Fragment key={lineKey}>
      {tokens.map((tok, i) => {
        if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
          return (
            <strong key={i} className="font-semibold">
              {tok.slice(2, -2)}
            </strong>
          );
        }
        if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
          return (
            <code
              key={i}
              className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[12.5px] break-all"
            >
              {tok.slice(1, -1)}
            </code>
          );
        }
        return <React.Fragment key={i}>{tok}</React.Fragment>;
      })}
    </React.Fragment>
  );
}

function renderMessageBody(text: string) {
  if (!text.includes('```') && !text.includes('**') && !text.includes('`') && !/^[-*•]\s+/m.test(text)) {
    return (
      <div className="text-[14.5px] leading-relaxed whitespace-pre-wrap break-words">
        {text}
      </div>
    );
  }

  const blocks = text.includes('```') ? text.split(/(```[\s\S]*?```)/g) : [text];
  return (
    <div className="space-y-2 text-[14.5px] leading-relaxed break-words">
      {blocks.map((block, bIdx) => {
        if (block.startsWith('```') && block.endsWith('```') && block.length > 6) {
          const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '');
          return (
            <pre
              key={`code_${bIdx}`}
              className="p-2.5 rounded-xl bg-slate-900 text-slate-100 text-[12.5px] font-mono overflow-x-auto max-w-full leading-snug"
            >
              <code>{inner}</code>
            </pre>
          );
        }
        const lines = block.split('\n');
        return (
          <div key={`txt_${bIdx}`} className="space-y-1">
            {lines.map((ln, lIdx) => {
              const trimmed = ln.trim();
              if (!trimmed) {
                return <div key={`sp_${lIdx}`} className="h-1" />;
              }
              if (/^[-*•]\s+/.test(trimmed)) {
                return (
                  <div key={`li_${lIdx}`} className="flex items-start gap-2 pl-0.5">
                    <span className="text-[#00A884] dark:text-[#25D366] mt-0.5 shrink-0">•</span>
                    <span className="flex-1 min-w-0">
                      {renderFormattedLine(trimmed.replace(/^[-*•]\s+/, ''), `li_${bIdx}_${lIdx}`)}
                    </span>
                  </div>
                );
              }
              return (
                <p key={`p_${lIdx}`} className="whitespace-pre-wrap">
                  {renderFormattedLine(ln, `p_${bIdx}_${lIdx}`)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

interface MetaAiMessageRowProps {
  msg: MetaAiMessage;
  aiName: string;
  aiAvatarUrl?: string;
  isLastAssistant: boolean;
  isThinking: boolean;
  isCopied: boolean;
  isSpeaking: boolean;
  voiceSupported: boolean;
  onCopy: (id: string, text: string) => void;
  onSpeak: (id: string, text: string) => void;
  onRegenerate: () => void;
}

const MetaAiMessageRow = memo<MetaAiMessageRowProps>(
  ({
    msg,
    aiName,
    aiAvatarUrl,
    isLastAssistant,
    isThinking,
    isCopied,
    isSpeaking,
    voiceSupported,
    onCopy,
    onSpeak,
    onRegenerate,
  }) => {
    const isUser = msg.role === 'user';
    return (
      <div className={`flex animate-fade-in ${isUser ? 'justify-end' : 'justify-start'}`}>
        <div
          className={`max-w-[88%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
            isUser
              ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-slate-900 dark:text-[#E9EDEF] rounded-tr-sm'
              : 'bg-white dark:bg-[#202C33] text-slate-900 dark:text-[#E9EDEF] rounded-tl-sm border border-slate-200/60 dark:border-[#2A3942]/70'
          }`}
        >
          {!isUser && (
            <div className="flex items-center gap-1.5 mb-1">
              <MetaAiAvatar size="xs" animate={false} avatarUrl={aiAvatarUrl} className="!w-4 !h-4" />
              <span className="text-[11px] font-semibold text-[#0082FB] dark:text-[#53BDEB]">
                {aiName}
              </span>
            </div>
          )}

          {msg.imageDataUrl && (
            <img
              src={msg.imageDataUrl}
              alt="Prompt attachment"
              className="max-h-60 w-auto rounded-xl object-contain mb-2 bg-black/5"
            />
          )}

          {isUser ? (
            <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap break-words">
              {msg.text}
            </p>
          ) : (
            renderMessageBody(msg.text)
          )}

          {!isUser ? (
            <div className="flex items-center justify-between gap-2 mt-1.5 pt-1 border-t border-black/5 dark:border-white/5">
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => onCopy(msg.id, msg.text)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF]"
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3 h-3 text-[#25D366]" />
                      <span className="text-[#25D366]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                {voiceSupported && (
                  <button
                    type="button"
                    onClick={() => onSpeak(msg.id, msg.text)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF]"
                  >
                    {isSpeaking ? (
                      <>
                        <VolumeX className="w-3 h-3 text-[#0082FB]" />
                        <span className="text-[#0082FB]">Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3 h-3" />
                        <span>Listen</span>
                      </>
                    )}
                  </button>
                )}
                {isLastAssistant && !isThinking && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Regenerate</span>
                  </button>
                )}
              </div>
              <span className="text-[10.5px] text-slate-500 dark:text-[#8696A0] tabular-nums ml-auto">
                {formatTime(msg.createdAtMs)}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-end mt-1 pt-0.5">
              <span className="text-[10.5px] text-slate-500 dark:text-[#8696A0] tabular-nums">
                {formatTime(msg.createdAtMs)}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }
);
MetaAiMessageRow.displayName = 'MetaAiMessageRow';

export const MetaAiThreadView: React.FC<MetaAiThreadViewProps> = ({
  userName,
  messages,
  metaAiConfig = DEFAULT_META_AI_FRIEND_CONFIG,
  onChangeMessages,
  onClearHistory,
  onDeleteChat,
  onBack,
  focusSignal = 0,
}) => {
  const aiName = (metaAiConfig.displayName || 'Meta AI').trim();
  const badgeText = (metaAiConfig.badgeText || 'AI').trim();
  const isAiAvailable =
    metaAiConfig.enabled !== false &&
    metaAiConfig.availability !== 'paused' &&
    true;
  const allowVision = metaAiConfig.imageUnderstandingEnabled !== false;
  const allowVoice = metaAiConfig.voiceChatEnabled !== false;

  const [draft, setDraft] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | undefined>(undefined);
  const [isThinking, setIsThinking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [personalityMenuOpen, setPersonalityMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<{
    text: string;
    imageDataUrl?: string;
  } | null>(null);
  const [streamingReply, setStreamingReply] = useState<{
    id: string;
    text: string;
    createdAtMs: number;
  } | null>(null);
  const streamingReplyRef = useRef<{
    id: string;
    text: string;
    createdAtMs: number;
  } | null>(null);
  streamingReplyRef.current = streamingReply;
  const [aiStatus, setAiStatus] = useState<PublicAiSupportStatus | null>(() =>
    getCachedPublicAiSupportStatus()
  );
  const [personality, setPersonality] = useState<MetaAiPersonalityId>(
    metaAiConfig.defaultPersonality || 'friendly'
  );
  const [activeMetaJob, setActiveMetaJob] = useState<AiJobRecord | null>(null);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const personalityBtnRef = useRef<HTMLButtonElement | null>(null);
  const personalityRef = useRef<MetaAiPersonalityId>(personality);
  personalityRef.current = personality;
  const autoSpeakRef = useRef(autoSpeakReplies);
  autoSpeakRef.current = autoSpeakReplies;
  const abortSeqRef = useRef(0);
  const activeAbortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const rafPendingRef = useRef<number | null>(null);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);

  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const sttSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition
    );

  const stopSpeech = useCallback(() => {
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore TTS cancel error
      }
    }
    setSpeakingMsgId(null);
  }, [ttsSupported]);

  const speakText = useCallback(
    (msgId: string, rawText: string) => {
      if (!ttsSupported) return;
      if (speakingMsgId === msgId) {
        stopSpeech();
        return;
      }
      stopSpeech();
      const cleaned = rawText.replace(/[*_`#]/g, '').trim();
      if (!cleaned) return;
      try {
        const utter = new SpeechSynthesisUtterance(cleaned.slice(0, 1800));
        utter.lang = /[\u0980-\u09FF]/.test(cleaned) ? 'bn-BD' : 'en-US';
        utter.rate = 1.0;
        utter.onend = () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
        utter.onerror = () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
        setSpeakingMsgId(msgId);
        window.speechSynthesis.speak(utter);
      } catch {
        setSpeakingMsgId(null);
      }
    },
    [speakingMsgId, stopSpeech, ttsSupported]
  );

  const toggleVoiceInput = () => {
    if (!allowVoice) return;
    if (!sttSupported) {
      setErrorMsg('Voice dictation is not supported in this browser. You can type or attach images.');
      return;
    }
    if (isListeningVoice) {
      recognitionRef.current?.stop?.();
      setIsListeningVoice(false);
      return;
    }
    try {
      const Win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      };
      const RecognitionCtor = Win.SpeechRecognition || Win.webkitSpeechRecognition;
      if (!RecognitionCtor) return;
      const rec = new RecognitionCtor();
      rec.lang = /[\u0980-\u09FF]/.test(draft) ? 'bn-BD' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      const seedDraft = draft.trim();
      rec.onresult = (ev) => {
        let transcript = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          transcript += ev.results[i][0]?.transcript || '';
        }
        setDraft(seedDraft ? `${seedDraft} ${transcript.trim()}` : transcript.trim());
      };
      rec.onerror = () => {
        setIsListeningVoice(false);
        setErrorMsg('Could not capture voice audio. Check microphone permissions.');
      };
      rec.onend = () => {
        setIsListeningVoice(false);
      };
      recognitionRef.current = rec;
      setErrorMsg(null);
      setIsListeningVoice(true);
      rec.start();
    } catch {
      setIsListeningVoice(false);
      setErrorMsg('Unable to start microphone voice input.');
    }
  };

  const abortActiveStream = () => {
    abortSeqRef.current += 1;
    inFlightRef.current = false;
    if (rafPendingRef.current !== null) {
      cancelAnimationFrame(rafPendingRef.current);
      rafPendingRef.current = null;
    }
    if (activeAbortControllerRef.current) {
      activeAbortControllerRef.current.abort();
      activeAbortControllerRef.current = null;
    }
  };

  const stopAndSaveStreamingReply = () => {
    const partial = streamingReplyRef.current;
    abortActiveStream();
    setStreamingReply(null);
    setIsThinking(false);
    if (partial && partial.text.trim()) {
      onChangeMessages((prev) => [
        ...prev,
        {
          id: partial.id,
          role: 'assistant',
          text: `${partial.text.trim()}\n\n_(Response stopped)_`,
          createdAtMs: partial.createdAtMs,
        },
      ]);
    }
  };

  useEffect(() => {
    let active = true;
    const currentUser = auth.currentUser;
    if (currentUser) {
      void currentUser.getIdToken().catch(() => {});
      void fetchPublicAiSupportStatus()
        .then((s) => {
          if (active) setAiStatus(s);
        })
        .catch(() => {});
    }
    const uid = auth.currentUser?.uid || '';
    const unsubJobs = uid
      ? subscribeUserAiJobs(uid, (jobs) => {
          if (!active) return;
          const latestMeta = jobs.find((j) => j.kind === 'meta_ai') || null;
          setActiveMetaJob(latestMeta);
          if (latestMeta && (latestMeta.status === 'pending' || latestMeta.status === 'processing' || latestMeta.status === 'generating')) {
            setIsThinking(true);
            setErrorMsg(null);
          } else if (latestMeta && latestMeta.status === 'completed') {
            inFlightRef.current = false;
            setIsThinking(false);
          } else if (latestMeta && latestMeta.status === 'failed' && Date.now() - latestMeta.updatedAtMs < 60_000) {
            inFlightRef.current = false;
            setIsThinking(false);
            if (latestMeta.error) {
              setErrorMsg(sanitizeAiErrorMessage(latestMeta.error, 502));
            }
          }
        })
      : () => {};
    return () => {
      active = false;
      // Intentionally do NOT abort background AI jobs on navigation/unmount!
      recognitionRef.current?.stop?.();
      stopSpeech();
      unsubJobs();
    };
  }, [stopSpeech]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({
      behavior: streamingReply ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [messages.length, isThinking, Boolean(streamingReply)]);

  useEffect(() => {
    if (focusSignal > 0) {
      inputRef.current?.focus();
    }
  }, [focusSignal]);

  const runBackgroundCleanupNote = () => {};
  void runBackgroundCleanupNote;

  const submitPrompt = async (promptText: string, imageDataUrl?: string, skipAppendUser = false) => {
    const cleanText = promptText.trim();
    const jobRunning =
      isThinking ||
      Boolean(
        activeMetaJob &&
          (activeMetaJob.status === 'pending' ||
            activeMetaJob.status === 'processing' ||
            activeMetaJob.status === 'generating')
      );
    if (
      (!cleanText && !imageDataUrl) ||
      inFlightRef.current ||
      jobRunning ||
      !isAiAvailable ||
      aiStatus?.enabled === false
    ) {
      return;
    }

    inFlightRef.current = true;
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setIsThinking(true);
    const historyBefore = skipAppendUser
      ? messages
      : messages.filter((m) => !m.error);

    if (!skipAppendUser) {
      const userMsg: MetaAiMessage = {
        id: `mai_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: cleanText || 'Analyze this image',
        imageDataUrl,
        createdAtMs: Date.now(),
      };
      onChangeMessages((prev) => [...prev, userMsg]);
      setDraft('');
      setAttachedImage(undefined);
      if (inputRef.current) {
        inputRef.current.style.height = 'auto';
      }
    }

    const compactHistory = historyBefore
      .filter((m) => !m.error && m.text.trim().length > 0)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 1000) }));

    try {
      const job = await submitBackgroundAiJob({
        kind: 'meta_ai',
        clientRequestId: makeClientRequestId('meta'),
        payload: {
          message: cleanText || 'Analyze this image and describe it helpfully.',
          history: compactHistory,
          imageDataUrl,
          userName,
          personality: personalityRef.current,
        },
      });
      setActiveMetaJob(job);
    } catch (err) {
      inFlightRef.current = false;
      setIsThinking(false);
      const rawMsg = err instanceof Error ? err.message : `Unable to reach ${aiName} right now.`;
      setErrorMsg(sanitizeAiErrorMessage(rawMsg, 503));
      setLastFailedPrompt({ text: promptText, imageDataUrl });
    }
  };

  const handleRegenerateLast = useCallback(async () => {
    if (inFlightRef.current || isThinking || messages.length === 0) return;
    const lastUserIndex = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIndex < 0) return;
    const realIndex = messages.length - 1 - lastUserIndex;
    const targetUserMsg = messages[realIndex];
    const priorHistory = messages.slice(0, realIndex);
    onChangeMessages(() => messages.slice(0, realIndex + 1));

    inFlightRef.current = true;
    setErrorMsg(null);
    setIsThinking(true);
    try {
      const job = await submitBackgroundAiJob({
        kind: 'meta_ai',
        clientRequestId: makeClientRequestId('meta_regen'),
        payload: {
          message: targetUserMsg.text,
          history: priorHistory
            .filter((m) => !m.error && m.text.trim())
            .slice(-8)
            .map((m) => ({ role: m.role, text: m.text.slice(0, 1000) })),
          imageDataUrl: targetUserMsg.imageDataUrl,
          userName,
          personality: personalityRef.current,
        },
      });
      setActiveMetaJob(job);
    } catch (err) {
      inFlightRef.current = false;
      setIsThinking(false);
      setErrorMsg(sanitizeAiErrorMessage(err instanceof Error ? err.message : '', 503));
    }
  }, [isThinking, messages, onChangeMessages, userName]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !allowVision) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select an image file (PNG, JPG, or WebP).');
      return;
    }
    try {
      const compressed = await compressImageFile(file, 1024, 0.8);
      setAttachedImage(compressed);
      setErrorMsg(null);
      inputRef.current?.focus();
    } catch {
      setErrorMsg('Could not process that image. Please try another photo.');
    }
  };

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (draft) {
      el.style.height = `${Math.min(el.scrollHeight, 116)}px`;
    }
  }, [draft]);

  const handleCopy = useCallback((id: string, text: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
      })
      .catch(() => {});
  }, []);

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const activePersonalityMeta =
    META_AI_PERSONALITIES.find((p) => p.id === personality) || META_AI_PERSONALITIES[0];
  const engineSubtitle =
    !isAiAvailable || aiStatus?.enabled === false
      ? 'Temporarily paused by admin'
      : isThinking
        ? streamingReply
          ? `${aiName} is typing...`
          : `${aiName} is thinking...`
        : aiStatus
          ? aiStatus.activeProvider === 'gemini'
            ? 'Online · Nexus AI Engine'
            : `Online · Powered by ${
                aiStatus.activeProvider === 'openai'
                  ? 'OpenAI'
                  : aiStatus.activeLabel
              } · ${aiStatus.activeModel}`
          : 'Online · Nexus AI Engine';

  return (
    <div className="flex flex-col h-full w-full max-w-full overflow-hidden bg-[#EFEAE2] dark:bg-[#0B141A] chat-doodle-bg">
      {/* Header matching ChatThreadView */}
      <header className="relative z-20 safe-header flex items-center justify-between gap-2 px-2 sm:px-3 bg-white dark:bg-[#202C33] border-b border-slate-200 dark:border-[#222E35] shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#2A3942] shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left py-1 rounded-xl hover:bg-slate-50/70 dark:hover:bg-[#2A3942]/40 px-1 transition-colors"
          >
            <MetaAiAvatar
              size="sm"
              animate={isThinking}
              avatarUrl={metaAiConfig.avatarUrl}
              showOnlineDot={isAiAvailable && aiStatus?.enabled !== false}
            />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                  {aiName}
                </h2>
                <AiFriendBadge label={badgeText} size="xs" />
              </div>
              <p className="text-[12px] text-[#00A884] dark:text-[#25D366] truncate">
                {engineSubtitle}
              </p>
            </div>
          </button>
        </div>

        <div className="relative flex items-center gap-1 shrink-0">
          <button
            ref={personalityBtnRef}
            type="button"
            data-no-ripple="true"
            data-no-sink="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setPersonalityMenuOpen((p) => !p);
            }}
            title="Switch AI Personality"
            aria-haspopup="menu"
            aria-expanded={personalityMenuOpen}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 bg-slate-100 dark:bg-[#2A3942]/80 border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#E9EDEF] hover:border-[#0082FB]/50"
          >
            <span>{activePersonalityMeta.emoji}</span>
            <span className="hidden sm:inline">{activePersonalityMeta.label}</span>
          </button>

          <PortalDropdown
            open={personalityMenuOpen}
            onClose={() => setPersonalityMenuOpen(false)}
            anchorRef={personalityBtnRef}
            className="w-56 rounded-2xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-xl py-1.5 overflow-hidden"
          >
            <div className="px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#8696A0]">
              AI Personality
            </div>
            {META_AI_PERSONALITIES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPersonality(p.id);
                  setPersonalityMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-[#182229] ${
                  personality === p.id
                    ? 'text-[#0082FB] dark:text-[#53BDEB] font-semibold'
                    : 'text-slate-700 dark:text-[#E9EDEF]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span>{p.emoji}</span>
                  <span className="truncate">{p.label}</span>
                </span>
                {personality === p.id && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            ))}
          </PortalDropdown>

          <button
            ref={menuBtnRef}
            type="button"
            data-no-ripple="true"
            data-no-sink="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((p) => !p);
            }}
            aria-label={`${aiName} chat options`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-600 dark:text-[#AEBAC1] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          <PortalDropdown
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            anchorRef={menuBtnRef}
            className="w-56 rounded-2xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-xl py-1.5 overflow-hidden"
          >
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setProfileOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229] text-left"
            >
              <Info className="w-4 h-4 text-[#0082FB] shrink-0" />
              <span>AI Friend Profile</span>
            </button>
            {allowVoice && ttsSupported && (
              <button
                type="button"
                onClick={() => {
                  setAutoSpeakReplies((prev) => {
                    if (prev) stopSpeech();
                    return !prev;
                  });
                  setMenuOpen(false);
                }}
                className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#182229] text-left"
              >
                <span className="flex items-center gap-2.5">
                  {autoSpeakReplies ? (
                    <Volume2 className="w-4 h-4 text-[#00A884] shrink-0" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <span>Auto-speak replies</span>
                </span>
                <span className="text-[11px] font-semibold text-[#00A884]">
                  {autoSpeakReplies ? 'ON' : 'OFF'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                abortActiveStream();
                stopSpeech();
                setIsThinking(false);
                setStreamingReply(null);
                setMenuOpen(false);
                setErrorMsg(null);
                setLastFailedPrompt(null);
                onClearHistory();
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-amber-600 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-[#182229] text-left"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Clear conversation</span>
            </button>
            {onDeleteChat && (
              <button
                type="button"
                onClick={() => {
                  abortActiveStream();
                  stopSpeech();
                  setIsThinking(false);
                  setStreamingReply(null);
                  setMenuOpen(false);
                  setErrorMsg(null);
                  setLastFailedPrompt(null);
                  void onDeleteChat();
                }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-rose-500 hover:bg-slate-100 dark:hover:bg-[#182229] text-left"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Delete AI chat</span>
              </button>
            )}
          </PortalDropdown>
        </div>
      </header>

      {/* Scrollable Messages */}
      <div className="flex-1 min-h-0 overflow-y-auto ios-scroll custom-scrollbar px-3 sm:px-6 py-4 space-y-3">
        {messages.length === 0 && !streamingReply ? (
          <div className="max-w-lg mx-auto my-6 flex flex-col items-center text-center">
            <div className="p-4 rounded-3xl bg-white/95 dark:bg-[#182229]/95 border border-slate-200/80 dark:border-[#2A3942] shadow-sm w-full">
              <div className="flex justify-center mb-3">
                <MetaAiAvatar
                  size="lg"
                  avatarUrl={metaAiConfig.avatarUrl}
                  showOnlineDot={isAiAvailable && aiStatus?.enabled !== false}
                />
              </div>
              <div className="flex items-center justify-center gap-1.5">
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                  {aiName}
                </h3>
                <AiFriendBadge label={badgeText} size="sm" />
              </div>
              <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#8696A0] mt-1.5 leading-relaxed max-w-sm mx-auto">
                {metaAiConfig.welcomeMessage ||
                  'Ask questions in English or বাংলা, brainstorm ideas, translate messages, speak by voice, or attach an image.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-5 text-left">
                {META_AI_STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isThinking || !isAiAvailable}
                    onClick={() => void submitPrompt(item.prompt)}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-[#202C33] hover:bg-slate-100 dark:hover:bg-[#2A3942] border border-slate-200/80 dark:border-[#2A3942] transition-colors text-left group"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#00A884] dark:text-[#25D366]">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-[#8696A0] mt-1 line-clamp-2 leading-snug">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <MetaAiMessageRow
                key={msg.id}
                msg={msg}
                aiName={aiName}
                aiAvatarUrl={metaAiConfig.avatarUrl}
                isLastAssistant={msg.role === 'assistant' && msg.id === lastAssistantId}
                isThinking={isThinking}
                isCopied={copiedId === msg.id}
                isSpeaking={speakingMsgId === msg.id}
                voiceSupported={allowVoice && ttsSupported}
                onCopy={handleCopy}
                onSpeak={speakText}
                onRegenerate={handleRegenerateLast}
              />
            ))}

            {streamingReply && (
              <div className="flex justify-start animate-fade-in">
                <div className="max-w-[88%] sm:max-w-[75%] rounded-2xl rounded-tl-sm px-3.5 py-2.5 shadow-xs bg-white dark:bg-[#202C33] text-slate-900 dark:text-[#E9EDEF] border border-slate-200/60 dark:border-[#2A3942]/70">
                  <div className="flex items-center gap-1.5 mb-1">
                    <MetaAiAvatar
                      size="xs"
                      animate={true}
                      avatarUrl={metaAiConfig.avatarUrl}
                      className="!w-4 !h-4"
                    />
                    <span className="text-[11px] font-semibold text-[#0082FB] dark:text-[#53BDEB]">
                      {aiName}
                    </span>
                  </div>
                  {renderMessageBody(streamingReply.text)}
                  <div className="flex items-center justify-between gap-3 mt-1.5 pt-1 border-t border-black/5 dark:border-white/5">
                    <span className="text-[10.5px] text-[#00A884] dark:text-[#25D366] font-medium">
                      Streaming...
                    </span>
                    <span className="text-[10.5px] text-slate-500 dark:text-[#8696A0] tabular-nums ml-auto">
                      {formatTime(streamingReply.createdAtMs)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {isThinking && !streamingReply && (
          <div className="flex justify-start animate-fade-in">
            <div className="bg-white dark:bg-[#202C33] rounded-2xl rounded-tl-sm px-4 py-2.5 border border-slate-200/60 dark:border-[#2A3942]/70 shadow-xs flex items-center gap-2.5">
              <MetaAiAvatar size="xs" animate avatarUrl={metaAiConfig.avatarUrl} />
              <div className="flex flex-col gap-0.5">
                <div className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0082FB] animate-typing-dot" />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#00C4FF] animate-typing-dot"
                    style={{ animationDelay: '0.16s' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#25D366] animate-typing-dot"
                    style={{ animationDelay: '0.32s' }}
                  />
                  <span className="text-[11px] font-medium text-[#00A884] dark:text-[#25D366] ml-1">
                    {activeMetaJob?.status === 'generating'
                      ? 'Generating reply...'
                      : activeMetaJob?.status === 'processing'
                        ? 'Processing prompt...'
                        : 'Queued in background...'}
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 dark:text-[#8696A0]">
                  Safe to switch chats or minimize — reply auto-saves here
                </span>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="max-w-md mx-auto rounded-2xl bg-rose-500/12 border border-rose-500/30 px-4 py-3 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between gap-3">
            <p className="leading-relaxed">{errorMsg}</p>
            {activeMetaJob?.status === 'failed' && activeMetaJob.retryAvailable ? (
              <button
                type="button"
                onClick={() => {
                  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
                  const retryMessage =
                    lastFailedPrompt?.text?.trim() ||
                    lastUserMsg?.text?.trim() ||
                    (activeMetaJob.promptPreview !== '[Image Prompt]' ? activeMetaJob.promptPreview : '');
                  const retryImage = lastFailedPrompt?.imageDataUrl || lastUserMsg?.imageDataUrl;
                  const compactHistory = messages
                    .filter((m) => !m.error && m.text.trim().length > 0 && m.id !== lastUserMsg?.id)
                    .slice(-8)
                    .map((m) => ({ role: m.role, text: m.text.slice(0, 1000) }));

                  setErrorMsg(null);
                  setIsThinking(true);
                  void retryBackgroundAiJob(activeMetaJob.id, {
                    kind: 'meta_ai',
                    fallbackPayload: {
                      message: retryMessage,
                      imageDataUrl: retryImage,
                      history: compactHistory,
                      userName,
                      personality: personalityRef.current,
                    },
                  })
                    .then((updatedJob) => {
                      setActiveMetaJob(updatedJob);
                      if (updatedJob.status === 'failed') {
                        setIsThinking(false);
                        setErrorMsg(updatedJob.error || 'Unable to retry. Please resend your message.');
                      } else if (updatedJob.status === 'completed') {
                        setIsThinking(false);
                      }
                    })
                    .catch((e) => {
                      setIsThinking(false);
                      setErrorMsg(e instanceof Error ? e.message : 'Retry failed.');
                    });
                }}
                className="px-3 py-1.5 rounded-full bg-rose-500 text-white font-semibold shrink-0 hover:bg-rose-600"
              >
                Retry Job
              </button>
            ) : (
              lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() =>
                    void submitPrompt(lastFailedPrompt.text, lastFailedPrompt.imageDataUrl, true)
                  }
                  className="px-3 py-1.5 rounded-full bg-rose-500 text-white font-semibold shrink-0 hover:bg-rose-600"
                >
                  Retry
                </button>
              )
            )}
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Attached Image Preview Strip */}
      {attachedImage && (
        <div className="px-3 py-2 bg-slate-100/90 dark:bg-[#182229] border-t border-slate-200 dark:border-[#2A3942] flex items-center gap-3 shrink-0">
          <img
            src={attachedImage}
            alt="Selected attachment"
            className="w-12 h-12 rounded-xl object-cover border border-slate-300 dark:border-[#2A3942]"
          />
          <p className="text-xs text-slate-600 dark:text-[#8696A0] flex-1 truncate">
            Image ready to ask {aiName}
          </p>
          <button
            type="button"
            onClick={() => setAttachedImage(undefined)}
            aria-label="Remove attached image"
            className="p-1.5 rounded-full text-slate-500 hover:text-slate-800 dark:hover:text-[#E9EDEF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer matching ChatThreadView */}
      {!isAiAvailable || aiStatus?.enabled === false ? (
        <div className="px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] bg-slate-100 dark:bg-[#202C33] border-t border-slate-200 dark:border-[#2A3942] text-center shrink-0">
          <p className="text-xs font-medium text-slate-600 dark:text-[#8696A0]">
            {aiName} is currently paused by an administrator. Your previous conversation history is preserved.
          </p>
        </div>
      ) : (
        <div className="px-2 sm:px-3 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] bg-slate-100/95 dark:bg-[#111B21]/95 flex items-end gap-1.5 sm:gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImagePick}
            className="hidden"
          />

          <div className="nx-wa-composer-pill flex-1 min-w-0 flex items-end px-1.5 py-[3px] min-h-[46px]">
            {allowVision && (
              <button
                type="button"
                disabled={isThinking}
                onClick={() => fileInputRef.current?.click()}
                aria-label={`Attach image for ${aiName}`}
                className="w-9 h-[40px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0] hover:text-slate-800 dark:hover:text-[#E9EDEF] disabled:opacity-40 shrink-0"
              >
                <ImagePlus className="w-5 h-5" />
              </button>
            )}

            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onFocus={() => {
                window.setTimeout(() => {
                  if (window.scrollY !== 0) window.scrollTo(0, 0);
                  scrollEndRef.current?.scrollIntoView({ block: 'end' });
                }, 120);
              }}
              onChange={(e) => {
                setDraft(e.target.value);
                e.currentTarget.style.height = 'auto';
                e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 116)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!isThinking) {
                    void submitPrompt(draft, attachedImage);
                  }
                }
              }}
              placeholder={
                isListeningVoice
                  ? 'Listening... speak in English or বাংলা'
                  : isThinking
                    ? `${aiName} is replying... type your next message`
                    : `Message ${aiName} in English or বাংলা...`
              }
              aria-label={`Message ${aiName}`}
              className="nx-chat-pill-input flex-1 min-w-0 bg-transparent px-2 py-[9px] max-h-[116px] text-[16px] sm:text-[15px] text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] resize-none leading-[1.35]"
            />

            {allowVoice && (
              <button
                type="button"
                disabled={isThinking}
                onClick={toggleVoiceInput}
                aria-label={isListeningVoice ? 'Stop voice dictation' : 'Start AI voice chat'}
                title={isListeningVoice ? 'Stop listening' : 'Speak to AI'}
                className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full transition-colors disabled:opacity-40 ${
                  isListeningVoice
                    ? 'bg-rose-500/15 text-rose-500 animate-pulse'
                    : 'text-slate-500 dark:text-[#8696A0] hover:text-[#0082FB] dark:hover:text-[#53BDEB]'
                }`}
              >
                {isListeningVoice ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
            )}
          </div>

          {isThinking ? (
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={stopAndSaveStreamingReply}
              aria-label={`Stop ${aiName} response`}
              title="Stop generating"
              className="w-12 h-12 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center active:scale-95 transition-all shrink-0 shadow-md"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!draft.trim() && !attachedImage}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => void submitPrompt(draft, attachedImage)}
              aria-label={`Send message to ${aiName}`}
              className="w-12 h-12 rounded-full bg-gradient-to-tr from-[#0082FB] via-[#00A884] to-[#25D366] text-white flex items-center justify-center active:scale-95 transition-all shrink-0 shadow-md disabled:opacity-40"
            >
              <Send className="w-5 h-5 ml-0.5" />
            </button>
          )}
        </div>
      )}

      <MetaAiProfileModal
        isOpen={profileOpen}
        onClose={() => setProfileOpen(false)}
        config={metaAiConfig}
        aiStatus={aiStatus}
        activePersonality={personality}
        onSelectPersonality={(p) => setPersonality(p)}
        messageCount={messages.length}
        onClearHistory={() => {
          abortActiveStream();
          stopSpeech();
          onClearHistory();
        }}
      />
    </div>
  );
};
