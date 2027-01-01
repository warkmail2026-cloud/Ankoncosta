import React, { useRef, useState } from 'react';
import {
  Brain,
  Check,
  Clock,
  Globe2,
  Loader2,
  Mic,
  Palette,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { Conversation, ExpansionConfig, ExpansionThemeStoreItem } from '../../types';
import {
  createScheduledMessage,
  fetchAiCompanion,
  transcribeVoiceAudio,
  translateMessageText,
  TRANSLATION_LANGUAGES,
} from '../../services/nextGenService';
import {
  getLocalHologramEnabled,
  playExpansionSfx,
  setLocalHologramEnabled,
} from '../../services/expansionService';

// ===== 3. HOLOGRAM MESSAGES =====
export const HologramMessagesSection: React.FC = () => {
  const [enabled, setEnabled] = useState(() => getLocalHologramEnabled());

  const handleToggle = () => {
    const next = !enabled;
    setEnabled(next);
    setLocalHologramEnabled(next);
    if (next) playExpansionSfx('hologram');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">Hologram Bubble FX</p>
          <p className="text-xs text-slate-500 dark:text-[#8696A0]">
            Add subtle iridescent 3D aura borders to your outgoing chat messages without slowing scrolling.
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggle}
          className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 ${
            enabled ? 'bg-[#25D366] text-[#111B21]' : 'bg-slate-200 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF]'
          }`}
        >
          {enabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>

      <div className="rounded-2xl bg-[#0B141A] p-5 flex justify-end">
        <div
          className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm text-white bg-[#005C4B] transition-all ${
            enabled
              ? 'ring-2 ring-cyan-400/70 shadow-[0_0_20px_rgba(34,211,238,0.35)] bg-gradient-to-br from-[#005C4B] via-[#0F4C5C] to-[#1D2D50]'
              : ''
          }`}
        >
          ✨ Hologram preview message! Ready inside every chat thread.
        </div>
      </div>
    </div>
  );
};

// ===== 7. AI VOICE ASSISTANT (OPT-IN) =====
export const AiVoiceAssistantSection: React.FC = () => {
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [replyText, setReplyText] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  const handleVoiceCapture = () => {
    if (!permissionGranted) return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Speech-to-text recognition is unavailable on this browser — type your request below instead.');
      return;
    }

    try {
      const rec = new SpeechRec() as {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      rec.lang = 'en-US';
      setListening(true);
      setError('');
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setPromptText(transcript);
          void handleAskAi(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
        setError('Could not capture microphone speech.');
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleAskAi = async (customText?: string) => {
    const q = (customText ?? promptText).trim();
    if (!q || !permissionGranted || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchAiCompanion({
        mode: 'write_assist',
        text: `Respond concisely as a helpful spoken voice assistant to: ${q}`,
        tone: 'friendly',
        privacyAuthorized: true,
      });
      const out = res.text || 'Here to help!';
      setReplyText(out);
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(out);
        window.speechSynthesis.speak(utt);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Voice Assistant request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {!permissionGranted ? (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/40 p-4 space-y-3">
          <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">
            Voice Assistant Permission Required
          </p>
          <p className="text-xs text-slate-600 dark:text-[#D1D7DB]">
            Your voice or prompt is only sent to the AI assistant when you explicitly tap Speak or Ask.
          </p>
          <button
            type="button"
            onClick={() => setPermissionGranted(true)}
            className="px-4 py-2 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold"
          >
            Allow AI Voice Assistant
          </button>
        </div>
      ) : (
        <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleVoiceCapture}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                listening ? 'bg-rose-500 text-white' : 'bg-[#25D366] text-[#111B21]'
              }`}
            >
              <Mic className="w-4 h-4" />
              <span>{listening ? 'Listening...' : 'Speak'}</span>
            </button>
            <input
              type="text"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="Or type a voice command..."
              className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
            />
            <button
              type="button"
              onClick={() => void handleAskAi()}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-sky-500 text-white text-xs font-bold"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Ask'}
            </button>
          </div>
          {error && <p className="text-xs text-rose-500">{error}</p>}
          {replyText && (
            <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] p-3 text-xs text-slate-800 dark:text-[#E9EDEF] flex items-start gap-2">
              <Volume2 className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
              <span>{replyText}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ===== 18. PERSONAL AI SUMMARY & 19. SMART TRANSLATOR =====
export const PersonalAiSummarySection: React.FC<{ activeConversation?: Conversation | null }> = ({
  activeConversation,
}) => {
  const [summary, setSummary] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSummarize = async () => {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const sampleText = activeConversation
        ? `Conversation with ${activeConversation.name}. Latest message: ${activeConversation.lastMessageText || 'Active chat'}`
        : 'User requested a concise personal daily productivity & friendship check-in summary.';
      const res = await fetchAiCompanion({
        mode: 'summarize',
        text: sampleText,
        privacyAuthorized: true,
        conversationName: activeConversation?.name,
        conversationContext: [{ sender: activeConversation?.name || 'Friend', text: sampleText }],
      });
      setSummary(res.text || 'Summary ready.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to summarize right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-1.5">
            <Brain className="w-4 h-4 text-[#25D366]" />
            <span>Opt-In Personal AI Summary</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
            {activeConversation ? `Ready to recap ${activeConversation.name}` : 'Create an on-demand AI recap'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSummarize()}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold flex items-center gap-1.5"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>Generate Recap</span>
        </button>
      </div>
      {error && <p className="text-xs text-rose-500">{error}</p>}
      {summary && (
        <div className="rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] p-3 text-xs text-slate-800 dark:text-[#E9EDEF] whitespace-pre-wrap">
          {summary}
        </div>
      )}
    </div>
  );
};

export const SmartTranslatorSection: React.FC<{ expansionConfig: ExpansionConfig }> = ({
  expansionConfig,
}) => {
  const [sourceText, setSourceText] = useState('');
  const [targetLang, setTargetLang] = useState(
    expansionConfig.supportedTranslatorLangs?.[0] || 'bn'
  );
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const allowedLangs = TRANSLATION_LANGUAGES.filter((l) =>
    expansionConfig.supportedTranslatorLangs.includes(l.code)
  );
  const langOptions = allowedLangs.length > 0 ? allowedLangs : TRANSLATION_LANGUAGES;

  const handleTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceText.trim() || loading) return;
    setLoading(true);
    setError('');
    try {
      const targetLabel = langOptions.find((l) => l.code === targetLang)?.label || targetLang;
      const res = await translateMessageText({
        text: sourceText.trim(),
        targetLang: targetLabel,
      });
      setResult(res.translatedText);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      onSubmit={handleTranslate}
      className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
    >
      <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-1.5">
        <Globe2 className="w-4 h-4 text-[#25D366]" />
        <span>Smart Translator (Original Preserved)</span>
      </p>
      <textarea
        rows={3}
        required
        value={sourceText}
        onChange={(e) => setSourceText(e.target.value)}
        placeholder="Paste or type any message in Bangla, English, or any language..."
        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
      />
      <div className="flex flex-wrap gap-2">
        <select
          value={targetLang}
          onChange={(e) => setTargetLang(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        >
          {langOptions.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label} ({l.nativeLabel})
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold flex items-center gap-1.5"
        >
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Translate</span>
        </button>
      </div>
      {error && <p className="text-xs text-rose-500">{error}</p>}
      {result && (
        <div className="rounded-xl bg-white dark:bg-[#111B21] border border-[#25D366]/40 p-3 space-y-1">
          <p className="text-xs font-bold text-[#008069] dark:text-[#25D366]">Translated:</p>
          <p className="text-sm text-slate-900 dark:text-[#E9EDEF]">{result}</p>
        </div>
      )}
    </form>
  );
};

// ===== 21. VOICE NOTE TRANSCRIBER =====
export const VoiceTranscriberSection: React.FC = () => {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState('');

  const toggleRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    setError('');
    setTranscript('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          setLoading(true);
          try {
            const res = await transcribeVoiceAudio({
              messageId: `studio_trn_${Date.now()}`,
              mediaUrl: String(reader.result || ''),
              mimeType: blob.type || 'audio/webm',
            });
            setTranscript(res.text);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Transcription failed.');
          } finally {
            setLoading(false);
          }
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setError('Microphone permission denied or unavailable.');
    }
  };

  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
      <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">Voice Note Transcriber</p>
      <p className="text-xs text-slate-500 dark:text-[#8696A0]">
        Record a voice clip directly here or tap &ldquo;Transcribe&rdquo; under any voice bubble inside chat threads.
      </p>
      <button
        type="button"
        onClick={() => void toggleRecording()}
        disabled={loading}
        className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
          recording ? 'bg-rose-500 text-white' : 'bg-[#25D366] text-[#111B21]'
        }`}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : recording ? (
          <Square className="w-4 h-4" />
        ) : (
          <Mic className="w-4 h-4" />
        )}
        <span>{loading ? 'Transcribing...' : recording ? 'Stop & Transcribe' : 'Record Voice Clip'}</span>
      </button>
      {error && <p className="text-xs text-rose-500">{error}</p>}
      {transcript && (
        <div className="rounded-xl bg-white dark:bg-[#111B21] border border-[#25D366]/40 p-3 text-xs text-slate-800 dark:text-[#E9EDEF]">
          {transcript}
        </div>
      )}
    </div>
  );
};

// ===== 15. MESSAGE SCHEDULER =====
export const MessageSchedulerQuickSection: React.FC<{
  uid: string;
  userName: string;
  userAvatar?: string;
  conversations: Conversation[];
  activeChatId?: string | null;
}> = ({ uid, userName, userAvatar, conversations, activeChatId }) => {
  const realChats = conversations.filter((c) => c.id && c.id !== 'meta_ai_friend' && c.id !== 'nexus_support_ai');
  const [targetChatId, setTargetChatId] = useState(activeChatId || realChats[0]?.id || '');
  const [text, setText] = useState('');
  const [delayMinutes, setDelayMinutes] = useState(10);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const conv = realChats.find((c) => c.id === targetChatId);
    if (!conv || !text.trim() || saving) return;
    setSaving(true);
    setStatusMsg('');
    try {
      await createScheduledMessage({
        chatId: conv.id,
        chatName: conv.name,
        isGroup: conv.isGroup,
        recipientUid: conv.peerUid,
        participantIds: conv.participantIds || [uid],
        senderName: userName,
        senderAvatarUrl: userAvatar,
        text: text.trim(),
        scheduledAtMs: Date.now() + delayMinutes * 60_000,
      });
      setText('');
      setStatusMsg(`Scheduled for ${conv.name} in ${delayMinutes} min!`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to schedule message.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSchedule}
      className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
    >
      <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-1.5">
        <Clock className="w-4 h-4 text-[#25D366]" />
        <span>Schedule Future Message</span>
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <select
          value={targetChatId}
          onChange={(e) => setTargetChatId(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        >
          {realChats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={delayMinutes}
          onChange={(e) => setDelayMinutes(Number(e.target.value))}
          className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        >
          <option value={2}>In 2 minutes</option>
          <option value={10}>In 10 minutes</option>
          <option value={30}>In 30 minutes</option>
          <option value={60}>In 1 hour</option>
          <option value={1440}>Tomorrow (24h)</option>
        </select>
      </div>
      <textarea
        rows={2}
        required
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Message to deliver automatically..."
        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
      />
      {statusMsg && <p className="text-xs font-semibold text-[#008069] dark:text-[#25D366]">{statusMsg}</p>}
      <button
        type="submit"
        disabled={saving || !targetChatId}
        className="w-full py-2.5 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold"
      >
        {saving ? 'Scheduling...' : 'Schedule Delivery'}
      </button>
    </form>
  );
};

// ===== 17. CHAT THEME STORE =====
export const ChatThemeStoreSection: React.FC<{
  expansionConfig: ExpansionConfig;
  activeThemeId?: string;
  onApplyTheme: (item: ExpansionThemeStoreItem) => Promise<void> | void;
}> = ({ expansionConfig, activeThemeId, onApplyTheme }) => {
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const items = expansionConfig.themeStoreItems.filter((t) => t.enabled);

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500 dark:text-[#8696A0]">
        Apply any curated theme to customize your live chat backdrop &amp; bubble colors:
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {items.map((item) => {
          const isCurrent = activeThemeId === item.id;
          return (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200 dark:border-[#2A3942] overflow-hidden bg-white dark:bg-[#182229]"
            >
              <div style={{ background: item.backgroundCss }} className="h-24 p-3 flex flex-col justify-between">
                <div className="flex justify-end">
                  <span
                    style={{ backgroundColor: item.sentBubbleColor }}
                    className={`px-2.5 py-1 rounded-xl text-[10.5px] font-semibold ${
                      item.isLight ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    Hey there ✨
                  </span>
                </div>
                <div className="flex justify-start">
                  <span
                    style={{ backgroundColor: item.receivedBubbleColor }}
                    className={`px-2.5 py-1 rounded-xl text-[10.5px] font-semibold ${
                      item.isLight ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    Love this theme!
                  </span>
                </div>
              </div>
              <div className="p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                    {item.name}
                  </p>
                  <p className="text-[10.5px] text-slate-500 dark:text-[#8696A0]">{item.category}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setApplyingId(item.id);
                    try {
                      await onApplyTheme(item);
                      playExpansionSfx('hologram');
                    } finally {
                      setApplyingId(null);
                    }
                  }}
                  disabled={applyingId === item.id}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 ${
                    isCurrent
                      ? 'bg-[#25D366] text-[#111B21]'
                      : 'bg-slate-100 dark:bg-[#202C33] text-slate-800 dark:text-[#E9EDEF]'
                  }`}
                >
                  {isCurrent ? <Check className="w-3.5 h-3.5" /> : <Palette className="w-3.5 h-3.5" />}
                  <span>{isCurrent ? 'Applied' : applyingId === item.id ? '...' : 'Apply'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
