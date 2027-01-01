import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Mic,
  MicOff,
  Palette,
  Play,
  QrCode,
  RotateCcw,
  Send,
  Share2,
  Shuffle,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ChatCustomizationPrefs,
  ChatThemeCategory,
  DEFAULT_CHAT_CUSTOMIZATION,
  ExperienceBubbleStyleId,
  ExperienceCenterConfig,
  ExperienceChatBackgroundId,
  ExperienceCornerStyleId,
  ExperienceSoundItem,
  ExperienceThemeId,
  SoundEventCategory,
  UserExperiencePrefs,
  UserProfile,
  VoiceGenderOption,
  VoiceLangCode,
} from '../types';
import {
  BUILTIN_EXPERIENCE_SOUNDS,
  buildExperienceAssistantPromptContext,
  CHAT_THEME_CATEGORIES,
  CHAT_THEME_GALLERY,
  compressChatWallpaperFile,
  EXPERIENCE_THEME_CATALOG,
  isSafeCustomImageUrl,
  pickRandomChatTheme,
  previewExperienceSoundItem,
  saveUserExperiencePrefs,
  stopExperienceAudioPreview,
} from '../services/experienceCenterService';
import {
  previewVoiceScript,
  speakTextWithVoice,
  stopWelcomeVoicePreview,
} from '../services/welcomeVoiceService';
import { sanitizeAiErrorMessage } from '../services/metaAiService';
import { apiFetch } from '../services/apiClient';
import {
  buildQrLinkForToken,
  buildUserQrToken,
  generateQrDataUrl,
} from '../services/qrConnectService';
import { Avatar } from './Avatar';

type ExperienceTabId = 'voice' | 'assistant' | 'sounds' | 'identity' | 'customization';

interface NexusExperienceCenterModalProps {
  open: boolean;
  uid: string;
  profile: UserProfile;
  createdAtMs?: number;
  experienceConfig: ExperienceCenterConfig;
  customSounds: ExperienceSoundItem[];
  userPrefs: UserExperiencePrefs;
  onUpdateUserPrefs: (next: UserExperiencePrefs) => Promise<void> | void;
  onClose: () => void;
}

interface AssistantTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAtMs: number;
}

const SOUND_CATEGORY_LABELS: Array<{ id: SoundEventCategory; title: string; subtitle: string }> = [
  { id: 'incoming', title: 'Incoming Messages', subtitle: 'Plays when a friend sends a message' },
  { id: 'outgoing', title: 'Outgoing Messages', subtitle: 'Subtle feedback when sending messages' },
  { id: 'group', title: 'Group Notifications', subtitle: 'Group chat alerts and mentions' },
  { id: 'call', title: 'Call Ringtone', subtitle: 'Incoming voice & video call sound' },
  { id: 'announcement', title: 'Admin Announcements', subtitle: 'Official broadcast chimes' },
];

export const NexusExperienceCenterModal: React.FC<NexusExperienceCenterModalProps> = ({
  open,
  uid,
  profile,
  createdAtMs,
  experienceConfig,
  customSounds,
  userPrefs,
  onUpdateUserPrefs,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<ExperienceTabId>('voice');
  const [saving, setSaving] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // Voice Assistant state
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantTurns, setAssistantTurns] = useState<AssistantTurn[]>([
    {
      id: 'welcome_turn',
      role: 'assistant',
      text: 'Hello! I am NEXUS Voice AI. Ask me anything about NEXUS CHAT PRO features in English or Bengali.',
      createdAtMs: Date.now(),
    },
  ]);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);

  // Digital Identity QR state
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedId, setCopiedId] = useState(false);

  const mergedSounds = useMemo(() => {
    const enabledCustom = customSounds.filter((s) => s.enabled !== false);
    return [...enabledCustom, ...BUILTIN_EXPERIENCE_SOUNDS];
  }, [customSounds]);

  useEffect(() => {
    if (!open || !uid) return;
    const token = buildUserQrToken(uid);
    const link = buildQrLinkForToken(token);
    void generateQrDataUrl(link, 260)
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [open, uid]);

  useEffect(() => {
    if (!open) {
      stopWelcomeVoicePreview();
      stopExperienceAudioPreview();
      recognitionRef.current?.stop?.();
      setIsListening(false);
    }
  }, [open]);

  if (!open) return null;

  const persistPrefs = async (patch: Partial<UserExperiencePrefs>) => {
    setSaving(true);
    try {
      const next: UserExperiencePrefs = {
        ...userPrefs,
        ...patch,
        uid,
        updatedAtMs: Date.now(),
      };
      await saveUserExperiencePrefs(uid, next);
      await onUpdateUserPrefs(next);
      setStatusNote('Saved');
      window.setTimeout(() => setStatusNote(null), 1600);
    } finally {
      setSaving(false);
    }
  };

  const updateCustomization = (patch: Partial<ChatCustomizationPrefs>) => {
    void persistPrefs({
      chatCustomization: {
        ...userPrefs.chatCustomization,
        ...patch,
      },
    });
  };

  const sendAssistantPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || assistantLoading) return;
    setAssistantError(null);
    const userTurn: AssistantTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
      createdAtMs: Date.now(),
    };
    setAssistantTurns((prev) => [...prev, userTurn]);
    setAssistantInput('');
    setAssistantLoading(true);

    try {
      const sysContext = buildExperienceAssistantPromptContext(userPrefs.voiceLang);
      const historyPayload = assistantTurns.slice(-6).map((t) => ({
        role: t.role,
        text: t.text,
      }));
      const res = await apiFetch('/api/ai/chat', {
        method: 'POST',
        withAuth: true,
        timeoutMs: 32_000,
        body: JSON.stringify({
          message: `${sysContext}\n\nUser Question: ${clean}`,
          history: historyPayload,
          userName: profile.name,
        }),
      });
      const rawText = await res.text().catch(() => '');
      let data: { reply?: string; error?: unknown } = {};
      try {
        if (rawText) data = JSON.parse(rawText) as { reply?: string; error?: unknown };
      } catch {
        // handled below
      }
      if (!res.ok || !data.reply) {
        throw new Error(sanitizeAiErrorMessage(data.error ?? rawText, res.status));
      }
      const botTurn: AssistantTurn = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: data.reply,
        createdAtMs: Date.now(),
      };
      setAssistantTurns((prev) => [...prev, botTurn]);
      if (userPrefs.aiVoiceAutoSpeak) {
        void speakTextWithVoice({
          text: data.reply,
          lang: userPrefs.voiceLang,
          gender: userPrefs.voiceGender,
          volume: 0.9,
        });
      }
    } catch (err) {
      setAssistantError(
        sanitizeAiErrorMessage(err instanceof Error ? err.message : 'Unable to reach AI Voice Assistant.', 503)
      );
    } finally {
      setAssistantLoading(false);
    }
  };

  const toggleVoiceMic = () => {
    if (isListening) {
      recognitionRef.current?.stop?.();
      setIsListening(false);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setAssistantError('Voice input is not supported in this browser. Type your question below.');
      return;
    }

    try {
      const rec = new SpeechRec() as {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      rec.lang = userPrefs.voiceLang === 'bn-BD' ? 'bn-BD' : 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          void sendAssistantPrompt(transcript);
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        setAssistantError('Could not capture voice audio. Check microphone permissions.');
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      setIsListening(true);
      setAssistantError(null);
      rec.start();
    } catch {
      setIsListening(false);
      setAssistantError('Could not start speech recognition.');
    }
  };

  const accountCreatedLabel = createdAtMs
    ? new Date(createdAtMs).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'Verified Member';

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleShareIdentity = async () => {
    const shareText = `Connect with ${profile.name} (${profile.username}) on NEXUS CHAT PRO!\n${buildQrLinkForToken(
      buildUserQrToken(uid)
    )}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${profile.name} — NEXUS Identity`, text: shareText });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setStatusNote('Profile link copied');
      window.setTimeout(() => setStatusNote(null), 1800);
    } catch {
      // ignore
    }
  };

  const tabs: Array<{ id: ExperienceTabId; label: string; icon: React.ReactNode }> = [
    { id: 'voice', label: 'Voices', icon: <Volume2 className="w-3.5 h-3.5" /> },
    { id: 'assistant', label: 'Voice AI', icon: <Mic className="w-3.5 h-3.5" /> },
    { id: 'sounds', label: 'Sound Studio', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'identity', label: 'Identity Card', icon: <QrCode className="w-3.5 h-3.5" /> },
    { id: 'customization', label: 'Chat Studio', icon: <Palette className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-[1300] bg-black/75 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-5"
      onClick={onClose}
    >
      <div
        className="animate-nexus-panel w-full max-w-2xl max-h-[90dvh] rounded-3xl bg-[#0B141A] border border-emerald-500/25 shadow-2xl flex flex-col overflow-hidden text-[#E9EDEF]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 bg-[#111B21]/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#25D366] to-emerald-600 flex items-center justify-center text-[#0B141A] shadow-lg shadow-emerald-500/20 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight truncate">NEXUS EXPERIENCE CENTER</h2>
              <p className="text-xs text-[#8696A0] truncate">
                AI Voice, Sound Studio, Digital Identity & Chat Personalization
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {(saving || statusNote) && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-[#25D366]">
                {saving ? 'Saving...' : statusNote}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full hover:bg-white/10 text-[#8696A0] hover:text-white transition-colors"
              aria-label="Close Experience Center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#0F1920] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                activeTab === t.id
                  ? 'bg-[#25D366] text-[#0B141A] shadow-sm'
                  : 'bg-[#202C33] text-[#AEBAC1] hover:bg-[#2A3942]'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {activeTab === 'voice' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#111B21] border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">AI Welcome Voice</p>
                    <p className="text-xs text-[#8696A0]">
                      Greets you by name once when launching NEXUS CHAT PRO
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={userPrefs.welcomeVoiceEnabled}
                    onChange={(e) => void persistPrefs({ welcomeVoiceEnabled: e.target.checked })}
                    className="w-5 h-5 accent-[#25D366] cursor-pointer"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/5">
                  <div>
                    <p className="text-sm font-semibold">Goodbye Voice</p>
                    <p className="text-xs text-[#8696A0]">
                      Speaks a farewell greeting when closing or signing out
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={userPrefs.goodbyeVoiceEnabled}
                    onChange={(e) => void persistPrefs({ goodbyeVoiceEnabled: e.target.checked })}
                    className="w-5 h-5 accent-[#25D366] cursor-pointer"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-[#111B21] border border-white/10 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8696A0] block mb-1.5">
                    Voice Language
                  </label>
                  <select
                    value={userPrefs.voiceLang}
                    onChange={(e) =>
                      void persistPrefs({ voiceLang: e.target.value as VoiceLangCode })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#202C33] border border-white/10 text-xs font-medium text-[#E9EDEF]"
                  >
                    <option value="en-US">English (US / Global)</option>
                    <option value="bn-BD">Bengali / বাংলা (BD)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8696A0] block mb-1.5">
                    Voice Style
                  </label>
                  <select
                    value={userPrefs.voiceGender}
                    onChange={(e) =>
                      void persistPrefs({ voiceGender: e.target.value as VoiceGenderOption })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#202C33] border border-white/10 text-xs font-medium text-[#E9EDEF]"
                  >
                    <option value="female">Female Voice</option>
                    <option value="male">Male Voice</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void previewVoiceScript({
                      mode: experienceConfig.welcomeVoiceMode,
                      text:
                        userPrefs.voiceLang === 'bn-BD'
                          ? `স্বাগতম ${profile.name}! নেক্সাস চ্যাট প্রো-তে আপনাকে পেয়ে আমরা আনন্দিত।`
                          : experienceConfig.welcomeVoiceText,
                      url: experienceConfig.welcomeVoiceUrl,
                      lang: userPrefs.voiceLang,
                      gender: userPrefs.voiceGender,
                      volume: experienceConfig.welcomeVoiceVolume,
                      displayName: profile.name,
                    })
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:brightness-105"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Preview Welcome Voice
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void previewVoiceScript({
                      mode: experienceConfig.goodbyeVoiceMode,
                      text:
                        userPrefs.voiceLang === 'bn-BD'
                          ? `বিদায় ${profile.name}! আবার দেখা হবে নেক্সাস চ্যাট প্রো-তে।`
                          : experienceConfig.goodbyeVoiceText,
                      url: experienceConfig.goodbyeVoiceUrl,
                      lang: userPrefs.voiceLang,
                      gender: userPrefs.voiceGender,
                      volume: experienceConfig.goodbyeVoiceVolume,
                      displayName: profile.name,
                    })
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#202C33] text-[#E9EDEF] border border-white/10 text-xs font-semibold hover:bg-[#2A3942]"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Preview Goodbye Voice
                </button>
                <button
                  type="button"
                  onClick={stopWelcomeVoicePreview}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-semibold"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop
                </button>
              </div>
            </div>
          )}

          {activeTab === 'assistant' && (
            <div className="space-y-3 flex flex-col h-[52vh]">
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#111B21] border border-white/10">
                <span className="text-xs text-[#AEBAC1]">
                  Language: <strong className="text-[#25D366]">{userPrefs.voiceLang === 'bn-BD' ? 'Bengali' : 'English'}</strong>
                </span>
                <label className="inline-flex items-center gap-2 text-xs text-[#AEBAC1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={userPrefs.aiVoiceAutoSpeak}
                    onChange={(e) => void persistPrefs({ aiVoiceAutoSpeak: e.target.checked })}
                    className="accent-[#25D366]"
                  />
                  Auto-speak replies
                </label>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5 p-3 rounded-2xl bg-[#111B21] border border-white/10">
                {assistantTurns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-xs leading-relaxed ${
                        turn.role === 'user'
                          ? 'bg-[#005C4B] text-white'
                          : 'bg-[#202C33] text-[#E9EDEF]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{turn.text}</p>
                      {turn.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() =>
                            void speakTextWithVoice({
                              text: turn.text,
                              lang: userPrefs.voiceLang,
                              gender: userPrefs.voiceGender,
                            })
                          }
                          className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-[#25D366] hover:underline"
                        >
                          <Volume2 className="w-3 h-3" /> Listen
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {assistantLoading && (
                  <div className="inline-flex items-center gap-2 text-xs text-[#8696A0]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
                    Thinking...
                  </div>
                )}
                {assistantError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
                    {assistantError}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleVoiceMic}
                  className={`p-2.5 rounded-full border transition-all shrink-0 ${
                    isListening
                      ? 'bg-rose-500 text-white border-rose-400 animate-pulse'
                      : 'bg-[#202C33] text-[#25D366] border-white/10 hover:bg-[#2A3942]'
                  }`}
                  title={isListening ? 'Stop Listening' : 'Speak to Voice AI'}
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  type="text"
                  value={assistantInput}
                  onChange={(e) => setAssistantInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void sendAssistantPrompt(assistantInput);
                    }
                  }}
                  placeholder="Ask Voice AI in English or Bengali..."
                  className="flex-1 px-3.5 py-2.5 rounded-full bg-[#202C33] border border-white/10 text-xs text-white placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
                />
                <button
                  type="button"
                  onClick={() => void sendAssistantPrompt(assistantInput)}
                  disabled={!assistantInput.trim() || assistantLoading}
                  className="p-2.5 rounded-full bg-[#25D366] text-[#0B141A] disabled:opacity-40 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {activeTab === 'sounds' && (
            <div className="space-y-3">
              {SOUND_CATEGORY_LABELS.map((cat) => {
                const options = mergedSounds.filter((s) => s.category === cat.id);
                const selectedId =
                  userPrefs.selectedSounds[cat.id] ||
                  experienceConfig.defaultSoundIds[cat.id] ||
                  options[0]?.id ||
                  '';
                const selectedObj = options.find((o) => o.id === selectedId);
                return (
                  <div
                    key={cat.id}
                    className="rounded-2xl bg-[#111B21] border border-white/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{cat.title}</p>
                      <p className="text-[11px] text-[#8696A0]">{cat.subtitle}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={selectedId}
                        onChange={(e) =>
                          void persistPrefs({
                            selectedSounds: {
                              ...userPrefs.selectedSounds,
                              [cat.id]: e.target.value,
                            },
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-[#202C33] border border-white/10 text-xs text-[#E9EDEF]"
                      >
                        <option value="silent">Silent</option>
                        {options.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedObj}
                        onClick={() => selectedObj && void previewExperienceSoundItem(selectedObj)}
                        className="p-2 rounded-xl bg-[#25D366]/15 text-[#25D366] hover:bg-[#25D366]/25 disabled:opacity-40"
                        title="Preview Sound"
                      >
                        {selectedObj ? (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <VolumeX className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'identity' && (
            <div className="rounded-3xl bg-gradient-to-br from-[#0F241D] via-[#0B141A] to-[#111B21] border border-emerald-500/30 p-5 text-center space-y-4 shadow-xl">
              <div className="flex flex-col items-center gap-2">
                <Avatar
                  name={profile.name}
                  src={profile.avatar}
                  color={profile.avatarColor}
                  size="xl"
                />
                <div>
                  <h3 className="text-lg font-bold">{profile.name}</h3>
                  <p className="text-xs text-[#25D366] font-medium">{profile.username}</p>
                  <p className="text-[11px] text-[#8696A0] mt-0.5">Joined {accountCreatedLabel}</p>
                </div>
              </div>

              {qrDataUrl && (
                <div className="inline-block p-3 rounded-2xl bg-white shadow-lg">
                  <img src={qrDataUrl} alt="Digital Identity QR" className="w-40 h-40" />
                </div>
              )}

              <div className="px-3 py-2 rounded-xl bg-[#202C33]/80 border border-white/10 flex items-center justify-between gap-2 text-left">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-[#8696A0]">Unique User ID</p>
                  <p className="text-xs font-mono text-[#E9EDEF] truncate">{uid}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyUid()}
                  className="p-2 rounded-lg bg-[#25D366]/15 text-[#25D366] shrink-0"
                >
                  {copiedId ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleShareIdentity()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share Profile
                </button>
                {qrDataUrl && (
                  <a
                    href={qrDataUrl}
                    download={`nexus-id-${profile.name.replace(/\s+/g, '-').toLowerCase()}.png`}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#202C33] text-[#E9EDEF] border border-white/10 text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Save QR Card
                  </a>
                )}
              </div>
            </div>
          )}

          {activeTab === 'customization' && (
            <div className="cwf-slot-target-themeselect space-y-4">
              <div className="rounded-2xl bg-[#111B21] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#8696A0]">
                    7-Category Chat Themes
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const pick = pickRandomChatTheme(userPrefs.chatCustomization.presetThemeId);
                        updateCustomization({
                          presetThemeId: pick.id,
                          category: pick.category,
                          customBgColor: '',
                          customWallpaperUrl: '',
                          sentBubbleColor: pick.sentBubbleColor,
                          receivedBubbleColor: pick.receivedBubbleColor,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d]"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>Random Theme</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateCustomization({ ...DEFAULT_CHAT_CUSTOMIZATION })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#202C33] border border-white/10 text-xs text-[#E9EDEF]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 w-full">
                  {CHAT_THEME_GALLERY.map((preset) => {
                    const active =
                      userPrefs.chatCustomization.presetThemeId === preset.id &&
                      !userPrefs.chatCustomization.customWallpaperUrl;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          updateCustomization({
                            presetThemeId: preset.id,
                            category: preset.category as ChatThemeCategory,
                            customBgColor: '',
                            customWallpaperUrl: '',
                            sentBubbleColor: preset.sentBubbleColor,
                            receivedBubbleColor: preset.receivedBubbleColor,
                          })
                        }
                        className={`w-full min-w-0 rounded-xl overflow-hidden border text-left transition-all ${
                          active ? 'border-[#25D366]' : 'border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div
                          style={{ background: preset.backgroundCss || preset.backgroundColor }}
                          className="h-14 p-1.5 flex flex-col justify-end gap-0.5"
                        >
                          <div
                            style={{ backgroundColor: preset.receivedBubbleColor }}
                            className="self-start px-1.5 py-0.5 rounded text-[9px] text-white"
                          >
                            Hey!
                          </div>
                          <div
                            style={{ backgroundColor: preset.sentBubbleColor }}
                            className="self-end px-1.5 py-0.5 rounded text-[9px] text-white"
                          >
                            Live
                          </div>
                        </div>
                        <div className="px-2 py-1.5 bg-[#202C33] min-w-0">
                          <p className="text-[11px] font-semibold truncate">{preset.name}</p>
                          <p className="text-[9.5px] text-[#8696A0] truncate">{preset.category}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {EXPERIENCE_THEME_CATALOG.map((theme) => {
                    const active = userPrefs.chatCustomization.themeId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => updateCustomization({ themeId: theme.id as ExperienceThemeId })}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          active
                            ? 'border-[#25D366] bg-[#25D366]/10'
                            : 'border-white/10 bg-[#202C33]/60 hover:bg-[#202C33]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{theme.label}</span>
                          <span
                            className="w-4 h-4 rounded-full border border-white/20"
                            style={{ backgroundColor: theme.accent }}
                          />
                        </div>
                        <p className="text-[11px] text-[#8696A0] mt-0.5">{theme.subtitle}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl bg-[#111B21] border border-white/10 p-3 sm:p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E9EDEF]">
                    Custom Wallpaper & Bubble Colors
                  </span>
                  <label className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#202C33] border border-white/10 text-xs font-medium cursor-pointer hover:bg-[#2A3942]">
                    <Upload className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                    <span>Upload Background</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await compressChatWallpaperFile(file);
                          if (isSafeCustomImageUrl(dataUrl)) {
                            updateCustomization({ customWallpaperUrl: dataUrl });
                          }
                        } catch {
                          // keep current customization
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="flex items-center justify-between sm:flex-col sm:items-stretch gap-2 p-2.5 rounded-xl bg-[#182229] border border-white/10 text-xs text-[#E9EDEF] cursor-pointer min-w-0">
                    <span className="truncate font-medium">Background Color</span>
                    <input
                      type="color"
                      value={userPrefs.chatCustomization.customBgColor || '#0B141A'}
                      onChange={(e) =>
                        updateCustomization({
                          customBgColor: e.target.value,
                          customWallpaperUrl: '',
                        })
                      }
                      className="w-12 sm:w-full h-9 rounded-lg bg-transparent border border-white/10 cursor-pointer shrink-0"
                    />
                  </label>
                  <label className="flex items-center justify-between sm:flex-col sm:items-stretch gap-2 p-2.5 rounded-xl bg-[#182229] border border-white/10 text-xs text-[#E9EDEF] cursor-pointer min-w-0">
                    <span className="truncate font-medium">Sent Bubble</span>
                    <input
                      type="color"
                      value={userPrefs.chatCustomization.sentBubbleColor || '#005C4B'}
                      onChange={(e) => updateCustomization({ sentBubbleColor: e.target.value })}
                      className="w-12 sm:w-full h-9 rounded-lg bg-transparent border border-white/10 cursor-pointer shrink-0"
                    />
                  </label>
                  <label className="flex items-center justify-between sm:flex-col sm:items-stretch gap-2 p-2.5 rounded-xl bg-[#182229] border border-white/10 text-xs text-[#E9EDEF] cursor-pointer min-w-0">
                    <span className="truncate font-medium">Received Bubble</span>
                    <input
                      type="color"
                      value={userPrefs.chatCustomization.receivedBubbleColor || '#202C33'}
                      onChange={(e) => updateCustomization({ receivedBubbleColor: e.target.value })}
                      className="w-12 sm:w-full h-9 rounded-lg bg-transparent border border-white/10 cursor-pointer shrink-0"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="min-w-0">
                    <label className="text-[11px] text-[#8696A0] block mb-1">Background Pattern</label>
                    <select
                      value={userPrefs.chatCustomization.backgroundStyle}
                      onChange={(e) =>
                        updateCustomization({
                          backgroundStyle: e.target.value as ExperienceChatBackgroundId,
                        })
                      }
                      className="w-full min-w-0 h-10 px-3 rounded-xl bg-[#202C33] border border-white/10 text-xs"
                    >
                      <option value="default">Default Wallpaper</option>
                      <option value="emerald_glass">Emerald Glass</option>
                      <option value="cyan_aurora">Cyan Aurora</option>
                      <option value="midnight_grid">Midnight Grid</option>
                      <option value="obsidian_pure">Obsidian Pure</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="text-[11px] text-[#8696A0] block mb-1">Bubble Style</label>
                    <select
                      value={userPrefs.chatCustomization.bubbleStyle}
                      onChange={(e) =>
                        updateCustomization({
                          bubbleStyle: e.target.value as ExperienceBubbleStyleId,
                        })
                      }
                      className="w-full min-w-0 h-10 px-3 rounded-xl bg-[#202C33] border border-white/10 text-xs"
                    >
                      <option value="classic">Classic WhatsApp</option>
                      <option value="glass">Translucent Glass</option>
                      <option value="pill">Smooth Pill</option>
                      <option value="minimal">Minimal Flat</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="text-[11px] text-[#8696A0] block mb-1">Corner Radius</label>
                    <select
                      value={userPrefs.chatCustomization.cornerStyle}
                      onChange={(e) =>
                        updateCustomization({
                          cornerStyle: e.target.value as ExperienceCornerStyleId,
                        })
                      }
                      className="w-full min-w-0 h-10 px-3 rounded-xl bg-[#202C33] border border-white/10 text-xs"
                    >
                      <option value="rounded">Rounded</option>
                      <option value="soft">Extra Soft</option>
                      <option value="sharp">Crisp Compact</option>
                    </select>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-[#8696A0]">
                Available categories: {CHAT_THEME_CATEGORIES.join(' · ')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
