import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Film,
  Lock,
  MessageSquare,
  MoreVertical,
  Pause,
  Pin,
  Play,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  User,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  ChatAnimationLibraryStyle,
  ChatIndividualAnimationItem,
  ChatListAnimationConfig,
  DEFAULT_CHAT_LIST_ANIMATION_CONFIG,
} from '../types';
import { saveChatListAnimationsConfig } from '../services/brandingAnimationService';

interface ChatListAnimationPanelProps {
  chatListConfig?: ChatListAnimationConfig;
  onSave?: (config: ChatListAnimationConfig) => Promise<void>;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

const STYLE_OPTIONS: Array<{ id: ChatAnimationLibraryStyle; label: string; desc: string }> = [
  { id: 'none', label: 'None (Disabled)', desc: 'No animation applied' },
  { id: 'smooth-reveal', label: 'Smooth Reveal', desc: 'WhatsApp-style gentle vertical glide' },
  { id: 'soft-pop', label: 'Soft Pop', desc: 'Subtle micro-scale bounce' },
  { id: 'smooth-bounce', label: 'Smooth Bounce', desc: 'Natural spring oscillation' },
  { id: 'subtle-glow', label: 'Subtle Glow', desc: 'Gentle emerald accent illumination' },
  { id: 'slide', label: 'Slide', desc: 'Horizontal slide transition' },
  { id: 'scale', label: 'Scale', desc: 'Smooth zoom scaling' },
  { id: 'fade', label: 'Fade', desc: 'Gentle opacity cross-fade' },
];

const SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2];

type AnimationKey = keyof Omit<ChatListAnimationConfig, 'enabled' | 'updatedAtMs'>;

interface AnimationMeta {
  key: AnimationKey;
  title: string;
  category: string;
  description: string;
  recommendedStyle: ChatAnimationLibraryStyle;
  defaultDurationMs: number;
}

const ANIMATION_ITEMS_META: AnimationMeta[] = [
  {
    key: 'itemEntrance',
    title: 'A. Chat List Item Entrance',
    category: 'Entrance & Layout',
    description: 'Smooth stagger and reveal when chat list items render into view.',
    recommendedStyle: 'smooth-reveal',
    defaultDurationMs: 240,
  },
  {
    key: 'newMessageArrival',
    title: 'B. New Message Arrival Animation',
    category: 'Real-Time Updates',
    description: 'WhatsApp-grade highlight, glow, or soft pulse when an incoming message arrives.',
    recommendedStyle: 'subtle-glow',
    defaultDurationMs: 400,
  },
  {
    key: 'unreadBadge',
    title: 'C. Unread Message Badge Animation',
    category: 'Counters & Badges',
    description: 'Dynamic pop, spring bounce, or pulse when unread count increments.',
    recommendedStyle: 'soft-pop',
    defaultDurationMs: 260,
  },
  {
    key: 'onlineStatus',
    title: 'D. Online Status Indicator Animation',
    category: 'Presence & Status',
    description: 'Rhythmic breathing, glow, or pulse for the active online indicator dot.',
    recommendedStyle: 'smooth-bounce',
    defaultDurationMs: 600,
  },
  {
    key: 'chatOpenTransition',
    title: 'E. Chat Opening Transition',
    category: 'Navigation Transitions',
    description: 'Seamless slide or zoom transition when tapping into a conversation thread.',
    recommendedStyle: 'slide',
    defaultDurationMs: 220,
  },
  {
    key: 'swipeAction',
    title: 'F. Swipe Action Animation',
    category: 'Gestures & Interactivity',
    description: 'Smooth spring reveal of Pin, Mute, and Archive action buttons upon swiping.',
    recommendedStyle: 'smooth-reveal',
    defaultDurationMs: 220,
  },
  {
    key: 'profilePicTransition',
    title: 'G. Profile Picture Transition',
    category: 'Avatars & Stories',
    description: 'Micro-scale and halo glow on avatar hover, press, and story ring transitions.',
    recommendedStyle: 'scale',
    defaultDurationMs: 200,
  },
  {
    key: 'typingIndicator',
    title: 'H. Typing Indicator Animation',
    category: 'Chat Activity',
    description: 'Classic WhatsApp 3-dot harmonic wave when a contact is typing.',
    recommendedStyle: 'smooth-bounce',
    defaultDurationMs: 480,
  },
];

export const ChatListAnimationPanel: React.FC<ChatListAnimationPanelProps> = ({
  chatListConfig,
  onSave,
  onAuditLog,
}) => {
  const initialConfig = useMemo<ChatListAnimationConfig>(() => {
    return chatListConfig || DEFAULT_CHAT_LIST_ANIMATION_CONFIG;
  }, [chatListConfig]);

  const [draftConfig, setDraftConfig] = useState<ChatListAnimationConfig>(initialConfig);
  const [savedConfig, setSavedConfig] = useState<ChatListAnimationConfig>(initialConfig);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saveStatusMsg, setSaveStatusMsg] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({
    itemEntrance: true,
    newMessageArrival: true,
    unreadBadge: false,
    onlineStatus: false,
    chatOpenTransition: false,
    swipeAction: false,
    profilePicTransition: false,
    typingIndicator: false,
  });

  // Track playback states for individual previews
  const [previewPlaying, setPreviewPlaying] = useState<Record<AnimationKey, boolean>>({
    itemEntrance: true,
    chatOpenTransition: true,
    chatCloseTransition: true,
    newMessageArrival: true,
    unreadBadge: true,
    onlineStatus: true,
    profilePicTransition: true,
    itemPress: true,
    swipeAction: true,
    messagePreviewUpdate: true,
    typingIndicator: true,
    scrollSheen: true,
  });

  const [previewIteration, setPreviewIteration] = useState<Record<AnimationKey, number>>({
    itemEntrance: 0,
    chatOpenTransition: 0,
    chatCloseTransition: 0,
    newMessageArrival: 0,
    unreadBadge: 0,
    onlineStatus: 0,
    profilePicTransition: 0,
    itemPress: 0,
    swipeAction: 0,
    messagePreviewUpdate: 0,
    typingIndicator: 0,
    scrollSheen: 0,
  });

  useEffect(() => {
    if (chatListConfig) {
      setDraftConfig(chatListConfig);
      setSavedConfig(chatListConfig);
    }
  }, [chatListConfig]);

  const toggleSection = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleUpdateItem = (
    key: AnimationKey,
    patch: Partial<ChatIndividualAnimationItem>
  ) => {
    setDraftConfig((prev) => {
      const currentItem = prev[key] || DEFAULT_CHAT_LIST_ANIMATION_CONFIG[key];
      return {
        ...prev,
        [key]: {
          ...currentItem,
          ...patch,
        },
      };
    });
    // Trigger preview animation replay on change
    setPreviewIteration((prev) => ({ ...prev, [key]: prev[key] + 1 }));
    setPreviewPlaying((prev) => ({ ...prev, [key]: true }));
  };

  const handleResetItem = (key: AnimationKey) => {
    const def = DEFAULT_CHAT_LIST_ANIMATION_CONFIG[key];
    handleUpdateItem(key, def);
  };

  const handlePlayReplay = (key: AnimationKey) => {
    setPreviewPlaying((prev) => ({ ...prev, [key]: true }));
    setPreviewIteration((prev) => ({ ...prev, [key]: prev[key] + 1 }));
  };

  const handlePause = (key: AnimationKey) => {
    setPreviewPlaying((prev) => ({ ...prev, [key]: false }));
  };

  const handleSaveItem = async (key: AnimationKey) => {
    setSavingKey(key);
    setSaveStatusMsg(null);
    try {
      const next: ChatListAnimationConfig = {
        ...draftConfig,
        updatedAtMs: Date.now(),
      };
      if (onSave) {
        await onSave(next);
      } else {
        await saveChatListAnimationsConfig(next);
      }
      setSavedConfig(next);
      setSaveStatusMsg(`Saved "${draftConfig[key]?.name || key}" to Firebase successfully.`);
      if (onAuditLog) {
        await onAuditLog(
          'update_chat_animation',
          `app_config/branding_animations.${key}`,
          `Updated ${key} to style=${draftConfig[key]?.style}, speed=${draftConfig[key]?.speed}x, dur=${draftConfig[key]?.durationMs}ms`
        );
      }
    } catch (err) {
      setSaveStatusMsg(err instanceof Error ? err.message : 'Failed to save to Firebase.');
    } finally {
      setSavingKey(null);
      window.setTimeout(() => setSaveStatusMsg(null), 4000);
    }
  };

  const handleSaveAll = async () => {
    setSavingKey('all');
    setSaveStatusMsg(null);
    try {
      const next: ChatListAnimationConfig = {
        ...draftConfig,
        updatedAtMs: Date.now(),
      };
      if (onSave) {
        await onSave(next);
      } else {
        await saveChatListAnimationsConfig(next);
      }
      setSavedConfig(next);
      setSaveStatusMsg('All Chat List animations saved to Firebase and applied live.');
      if (onAuditLog) {
        await onAuditLog(
          'update_all_chat_animations',
          'app_config/branding_animations.chatListAnimations',
          'Updated full WhatsApp-style chat list animation suite'
        );
      }
    } catch (err) {
      setSaveStatusMsg(err instanceof Error ? err.message : 'Failed to save to Firebase.');
    } finally {
      setSavingKey(null);
      window.setTimeout(() => setSaveStatusMsg(null), 4000);
    }
  };

  const handleResetAllToDefault = () => {
    setDraftConfig({ ...DEFAULT_CHAT_LIST_ANIMATION_CONFIG });
    setPreviewIteration((prev) => {
      const next = { ...prev };
      (Object.keys(next) as AnimationKey[]).forEach((k) => (next[k] += 1));
      return next;
    });
  };

  // Render individual live previews
  const renderIndividualPreview = (meta: AnimationMeta) => {
    const item = draftConfig[meta.key] || DEFAULT_CHAT_LIST_ANIMATION_CONFIG[meta.key];
    const isPlaying = previewPlaying[meta.key];
    const iter = previewIteration[meta.key];
    const isAnimOn = draftConfig.enabled && item.enabled && item.style !== 'none';
    const effectiveDur = Math.round(item.durationMs / Math.max(0.25, item.speed));

    return (
      <div className="relative rounded-2xl bg-[#091115] border border-[#222E35] p-3.5 sm:p-4 overflow-hidden select-none">
        {/* Subtle Preview Header */}
        <div className="flex items-center justify-between mb-3 text-[11px] text-[#8696A0]">
          <span className="font-semibold uppercase tracking-wider text-[#25D366] flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5" />
            <span>Isolated Live Preview</span>
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] bg-[#111B21] px-2 py-0.5 rounded border border-[#202C33]">
              {isAnimOn ? `${item.style} · ${effectiveDur}ms` : 'Disabled'}
            </span>
            <span
              className={`w-2 h-2 rounded-full ${
                isPlaying && isAnimOn ? 'bg-[#25D366] animate-pulse' : 'bg-slate-500'
              }`}
              title={isPlaying ? 'Animation playing' : 'Paused'}
            />
          </div>
        </div>

        {/* Live Canvas / Simulator */}
        <div className="min-h-[135px] flex items-center justify-center p-2 rounded-xl bg-[#111B21] border border-[#182229]">
          {meta.key === 'itemEntrance' && (
            <div
              key={`preview-entrance-${iter}-${item.style}-${isPlaying}`}
              className="w-full max-w-sm space-y-2"
              style={{
                ['--cwf-chat-item-entrance-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              {[
                { name: 'Sarah Connor', msg: 'The meeting starts at 3pm!', time: '12:42 PM', unread: 2 },
                { name: 'Nexus Support Team', msg: 'Your account is fully verified.', time: '11:15 AM', unread: 0 },
              ].map((row, idx) => (
                <div
                  key={idx}
                  className={`flex items-center gap-3 p-2.5 rounded-xl bg-[#0B141A] border border-[#202C33] ${
                    isAnimOn && isPlaying ? 'cwf-chat-item-anim' : ''
                  }`}
                  style={{
                    ['--row-idx' as string]: idx,
                    animationPlayState: isPlaying ? 'running' : 'paused',
                  }}
                >
                  <div className="w-10 h-10 rounded-full bg-[#00A884] flex items-center justify-center text-white font-bold text-xs shrink-0">
                    {row.name.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold text-[#E9EDEF] truncate">{row.name}</span>
                      <span className="text-[10px] text-[#8696A0]">{row.time}</span>
                    </div>
                    <p className="text-[11px] text-[#8696A0] truncate">{row.msg}</p>
                  </div>
                  {row.unread > 0 && (
                    <span className="w-5 h-5 rounded-full bg-[#25D366] text-[#0B141A] text-[10px] font-bold flex items-center justify-center shrink-0">
                      {row.unread}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {meta.key === 'newMessageArrival' && (
            <div
              key={`preview-newmsg-${iter}-${item.style}-${isPlaying}`}
              className="w-full max-w-sm"
              style={{
                ['--cwf-chat-new-msg-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              <div
                className={`flex items-center gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#202C33] ${
                  isAnimOn && isPlaying ? 'cwf-chat-new-msg-flash' : ''
                }`}
                style={{
                  animationPlayState: isPlaying ? 'running' : 'paused',
                }}
              >
                <div className="relative w-10 h-10 rounded-full bg-[#25D366]/20 border border-[#25D366]/40 flex items-center justify-center text-[#25D366] font-bold text-xs shrink-0">
                  <span>JD</span>
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#25D366] border border-[#0B141A]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-semibold text-[#E9EDEF]">John Doe</span>
                    <span className="text-[10px] font-semibold text-[#25D366]">Just now</span>
                  </div>
                  <p className="text-[11px] font-medium text-[#25D366] truncate">
                    Hey! Have you seen the new update? 🚀
                  </p>
                </div>
                <span className="px-1.5 py-0.5 rounded-full bg-[#25D366] text-[#0B141A] text-[10px] font-bold">
                  NEW
                </span>
              </div>
            </div>
          )}

          {meta.key === 'unreadBadge' && (
            <div
              key={`preview-badge-${iter}-${item.style}-${isPlaying}`}
              className="flex items-center gap-6"
              style={{
                ['--cwf-chat-badge-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              <div className="flex flex-col items-center gap-1.5">
                <span className="text-[10px] text-[#8696A0]">Standard Counter</span>
                <span
                  className={`min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center justify-center shadow-lg shadow-[#25D366]/20 ${
                    isAnimOn && isPlaying ? 'cwf-chat-badge-anim' : ''
                  }`}
                  style={{
                    animationPlayState: isPlaying ? 'running' : 'paused',
                  }}
                >
                  3
                </span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <span className="text-[10px] text-[#8696A0]">High Volume</span>
                <span
                  className={`min-w-[24px] h-[22px] px-2 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center justify-center shadow-lg shadow-[#25D366]/20 ${
                    isAnimOn && isPlaying ? 'cwf-chat-badge-anim' : ''
                  }`}
                  style={{
                    animationPlayState: isPlaying ? 'running' : 'paused',
                  }}
                >
                  99+
                </span>
              </div>
            </div>
          )}

          {meta.key === 'onlineStatus' && (
            <div
              key={`preview-online-${iter}-${item.style}-${isPlaying}`}
              className="flex items-center gap-8"
              style={{
                ['--cwf-chat-online-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              <div className="relative">
                <div className="w-12 h-12 rounded-full bg-[#202C33] border border-[#2A3942] flex items-center justify-center text-[#E9EDEF] font-bold text-sm">
                  AL
                </div>
                <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-[#25D366] border-2 border-[#111B21] flex items-center justify-center">
                  {isAnimOn && isPlaying && (
                    <span
                      className="cwf-chat-online-anim absolute inset-[-3px] rounded-full bg-[#25D366]/70 pointer-events-none"
                      style={{
                        animationPlayState: isPlaying ? 'running' : 'paused',
                      }}
                    />
                  )}
                </span>
              </div>

              <div className="text-left">
                <p className="text-xs font-semibold text-[#E9EDEF]">Alice Luna</p>
                <p className="text-[11px] font-medium text-[#25D366] flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#25D366] inline-block" />
                  <span>Online now</span>
                </p>
              </div>
            </div>
          )}

          {meta.key === 'chatOpenTransition' && (
            <div
              key={`preview-open-${iter}-${item.style}-${isPlaying}`}
              className="w-full max-w-[280px] h-[120px] rounded-2xl bg-[#0B141A] border border-[#222E35] p-3 overflow-hidden flex flex-col justify-between"
              style={{
                ['--cwf-chat-open-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              <div
                className={`flex items-center justify-between pb-2 border-b border-[#202C33] ${
                  isAnimOn && isPlaying ? 'animate-fade-in' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center font-bold text-[10px]">
                    N
                  </div>
                  <span className="text-xs font-semibold text-[#E9EDEF]">Nexus Chat</span>
                </div>
                <span className="text-[10px] text-[#25D366]">Connecting...</span>
              </div>
              <div
                className={`space-y-1.5 ${
                  isAnimOn && isPlaying
                    ? item.style === 'slide'
                      ? 'animate-slide-left'
                      : 'animate-fade-in'
                    : ''
                }`}
              >
                <div className="w-3/4 p-1.5 rounded-xl bg-[#202C33] text-[10px] text-[#E9EDEF]">
                  Hello from Nexus Chat Pro!
                </div>
                <div className="w-2/3 ml-auto p-1.5 rounded-xl bg-[#005C4B] text-[10px] text-[#E9EDEF] text-right">
                  Smooth transition working! ✨
                </div>
              </div>
            </div>
          )}

          {meta.key === 'swipeAction' && (
            <div
              key={`preview-swipe-${iter}-${item.style}-${isPlaying}`}
              className="w-full max-w-sm overflow-hidden rounded-xl border border-[#202C33] bg-[#0B141A]"
              style={{
                ['--cwf-chat-swipe-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              <div
                className={`flex items-center justify-between p-3 transition-transform duration-300 ${
                  isAnimOn && isPlaying ? '-translate-x-20' : 'translate-x-0'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#182229] flex items-center justify-center text-xs font-bold text-[#E9EDEF]">
                    MK
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#E9EDEF]">Michael Knight</p>
                    <p className="text-[10px] text-[#8696A0]">Swipe to reveal action buttons</p>
                  </div>
                </div>

                {/* Revealed Action Icons */}
                <div className="flex items-center gap-1.5 shrink-0 pl-2">
                  <span className="p-2 rounded-lg bg-[#202C33] text-[#25D366]" title="Pin">
                    <Pin className="w-3.5 h-3.5" />
                  </span>
                  <span className="p-2 rounded-lg bg-[#202C33] text-amber-400" title="Mute">
                    <VolumeX className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </div>
          )}

          {meta.key === 'profilePicTransition' && (
            <div
              key={`preview-avatar-${iter}-${item.style}-${isPlaying}`}
              className="flex items-center gap-6"
              style={{
                ['--cwf-chat-avatar-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              <div
                className={`relative p-1 rounded-full border-2 border-[#25D366] cursor-pointer ${
                  isAnimOn && isPlaying ? 'cwf-chat-avatar-anim scale-105' : ''
                }`}
              >
                <div className="w-12 h-12 rounded-full bg-[#202C33] flex items-center justify-center text-[#25D366] font-bold text-sm">
                  <User className="w-6 h-6" />
                </div>
              </div>
              <div className="text-left text-xs">
                <p className="font-semibold text-[#E9EDEF]">Avatar Micro-Transition</p>
                <p className="text-[11px] text-[#8696A0]">Touch / Hover preview state</p>
              </div>
            </div>
          )}

          {meta.key === 'typingIndicator' && (
            <div
              key={`preview-typing-${iter}-${item.style}-${isPlaying}`}
              className="flex items-center gap-3 p-3 rounded-2xl bg-[#0B141A] border border-[#202C33]"
              style={{
                ['--cwf-chat-typing-dur' as string]: `${effectiveDur}ms`,
              }}
            >
              <span className="text-xs font-semibold text-[#25D366]">Maria is typing</span>
              <div className="flex items-center gap-1">
                <span
                  className={`w-2 h-2 rounded-full bg-[#25D366] ${
                    isAnimOn && isPlaying ? 'cwf-chat-typing-dot' : ''
                  }`}
                  style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                />
                <span
                  className={`w-2 h-2 rounded-full bg-[#25D366] ${
                    isAnimOn && isPlaying ? 'cwf-chat-typing-dot' : ''
                  }`}
                  style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                />
                <span
                  className={`w-2 h-2 rounded-full bg-[#25D366] ${
                    isAnimOn && isPlaying ? 'cwf-chat-typing-dot' : ''
                  }`}
                  style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Preview Action Bar (Play, Replay, Pause) */}
        <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-[#182229]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handlePlayReplay(meta.key)}
              title="Play / Replay Animation"
              className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#25D366] text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Replay</span>
            </button>
            <button
              type="button"
              onClick={() => (isPlaying ? handlePause(meta.key) : handlePlayReplay(meta.key))}
              title={isPlaying ? 'Pause Animation' : 'Resume'}
              className="px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Pause className="w-3 h-3" />
              <span>{isPlaying ? 'Pause' : 'Resume'}</span>
            </button>
          </div>

          <span className="text-[11px] text-[#8696A0]">
            Speed: <span className="text-[#E9EDEF] font-mono">{item.speed}x</span>
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Global Switch */}
      <div className="rounded-3xl bg-gradient-to-br from-[#111B21] via-[#0F1E19] to-[#0A1412] border border-[#25D366]/30 p-5 sm:p-6 shadow-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center text-[#25D366] shrink-0">
              <Film className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-display font-extrabold text-[#E9EDEF]">
                  WhatsApp-Style Chat List Animation Manager
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[#25D366]/20 border border-[#25D366]/40 text-[#25D366] text-[10px] font-bold uppercase tracking-wider">
                  Real Time · Isolated
                </span>
              </div>
              <p className="text-xs text-[#8696A0] mt-1 leading-relaxed max-w-xl">
                Configure every individual micro-interaction, entrance glide, badge pop, and online breathe indicator with its own independent preview and live Firebase synchronization.
              </p>
            </div>
          </div>

          {/* Master Toggle & Master Save */}
          <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
            <button
              type="button"
              onClick={handleResetAllToDefault}
              className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#8696A0] hover:text-[#E9EDEF] flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset All</span>
            </button>
            <button
              type="button"
              disabled={savingKey === 'all'}
              onClick={handleSaveAll}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-[#25D366]/20 transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{savingKey === 'all' ? 'Saving to Firebase...' : 'Save All Animations'}</span>
            </button>
          </div>
        </div>

        {/* Master Global State Bar */}
        <div className="mt-4 pt-4 border-t border-[#222E35] flex items-center justify-between gap-3 flex-wrap text-xs">
          <div className="flex items-center gap-3">
            <span className="text-[#8696A0]">Global Animation State:</span>
            <button
              type="button"
              onClick={() =>
                setDraftConfig((prev) => ({ ...prev, enabled: !prev.enabled }))
              }
              className={`px-3 py-1 rounded-full font-bold transition-colors ${
                draftConfig.enabled
                  ? 'bg-[#25D366]/20 border border-[#25D366]/50 text-[#25D366]'
                  : 'bg-rose-500/20 border border-rose-500/50 text-rose-300'
              }`}
            >
              {draftConfig.enabled ? 'Enabled (All Active)' : 'Disabled Globally'}
            </button>
          </div>

          {saveStatusMsg && (
            <div className="px-3 py-1 rounded-full bg-[#25D366]/15 border border-[#25D366]/35 text-[#25D366] font-semibold text-xs flex items-center gap-1.5 animate-fade-in">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{saveStatusMsg}</span>
            </div>
          )}
        </div>
      </div>

      {/* Accordion / Individual Animation Sections */}
      <div className="space-y-4">
        {ANIMATION_ITEMS_META.map((meta) => {
          const item = draftConfig[meta.key] || DEFAULT_CHAT_LIST_ANIMATION_CONFIG[meta.key];
          const isExpanded = expandedKeys[meta.key] !== false;
          const isSavingThis = savingKey === meta.key;
          const isSavedInFirebase =
            JSON.stringify(item) === JSON.stringify(savedConfig[meta.key]);

          return (
            <div
              key={meta.key}
              className="rounded-3xl bg-[#111B21] border border-[#222E35] overflow-hidden transition-all shadow-lg"
            >
              {/* Section Header */}
              <div
                onClick={() => toggleSection(meta.key)}
                className="p-4 sm:p-5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#182229]/60 transition-colors select-none"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      item.enabled && draftConfig.enabled
                        ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30'
                        : 'bg-[#202C33] text-[#8696A0]'
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-[#E9EDEF]">{meta.title}</h3>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#202C33] text-[#8696A0]">
                        {meta.category}
                      </span>
                    </div>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">{meta.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {/* Status Badge */}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      isSavedInFirebase
                        ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {isSavedInFirebase ? 'Saved in Firebase' : 'Unsaved Draft'}
                  </span>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      item.enabled && draftConfig.enabled
                        ? 'bg-[#00A884]/20 text-[#25D366]'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {item.enabled && draftConfig.enabled ? 'Active' : 'Disabled'}
                  </span>

                  {isExpanded ? (
                    <ChevronUp className="w-4 h-4 text-[#8696A0]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#8696A0]" />
                  )}
                </div>
              </div>

              {/* Expandable Body */}
              {isExpanded && (
                <div className="p-4 sm:p-5 pt-0 border-t border-[#182229] space-y-4">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3">
                    {/* Left: Configuration Controls */}
                    <div className="space-y-4">
                      {/* Enable / Disable switch */}
                      <div className="flex items-center justify-between p-3 rounded-2xl bg-[#0B141A] border border-[#222E35]">
                        <div>
                          <p className="text-xs font-bold text-[#E9EDEF]">Enable This Animation</p>
                          <p className="text-[11px] text-[#8696A0]">
                            When off, zero keyframes or GPU cycles run for this item.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUpdateItem(meta.key, { enabled: !item.enabled })}
                          className={`w-12 h-6 rounded-full p-1 transition-colors relative ${
                            item.enabled ? 'bg-[#25D366]' : 'bg-[#202C33]'
                          }`}
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-[#0B141A] transition-transform ${
                              item.enabled ? 'translate-x-6' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Animation Style Selector */}
                      <div>
                        <label className="block text-xs font-semibold text-[#8696A0] mb-1.5">
                          Animation Style
                        </label>
                        <select
                          value={item.style}
                          onChange={(e) =>
                            handleUpdateItem(meta.key, {
                              style: e.target.value as ChatAnimationLibraryStyle,
                            })
                          }
                          className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                        >
                          {STYLE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label} — {opt.desc}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Speed Presets & Slider */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-semibold text-[#8696A0]">Speed Multiplier</span>
                          <span className="font-mono text-[#25D366] font-bold">{item.speed}x</span>
                        </div>
                        <div className="flex items-center gap-1.5 mb-2">
                          {SPEED_PRESETS.map((sp) => (
                            <button
                              key={sp}
                              type="button"
                              onClick={() => handleUpdateItem(meta.key, { speed: sp })}
                              className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition-colors ${
                                item.speed === sp
                                  ? 'bg-[#25D366]/20 border-[#25D366] text-[#25D366]'
                                  : 'bg-[#0B141A] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                              }`}
                            >
                              {sp}x
                            </button>
                          ))}
                        </div>
                        <input
                          type="range"
                          min={0.25}
                          max={2.5}
                          step={0.05}
                          value={item.speed}
                          onChange={(e) =>
                            handleUpdateItem(meta.key, { speed: Number(e.target.value) })
                          }
                          className="w-full accent-[#25D366] h-1.5 bg-[#202C33] rounded-lg"
                        />
                      </div>

                      {/* Duration (ms) */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-semibold text-[#8696A0]">Duration</span>
                          <span className="font-mono text-[#25D366] font-bold">
                            {item.durationMs}ms
                          </span>
                        </div>
                        <input
                          type="range"
                          min={80}
                          max={1200}
                          step={20}
                          value={item.durationMs}
                          onChange={(e) =>
                            handleUpdateItem(meta.key, { durationMs: Number(e.target.value) })
                          }
                          className="w-full accent-[#25D366] h-1.5 bg-[#202C33] rounded-lg"
                        />
                      </div>

                      {/* Intensity (%) */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-semibold text-[#8696A0]">Intensity / Scale</span>
                          <span className="font-mono text-[#25D366] font-bold">
                            {item.intensity}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          step={5}
                          value={item.intensity}
                          onChange={(e) =>
                            handleUpdateItem(meta.key, { intensity: Number(e.target.value) })
                          }
                          className="w-full accent-[#25D366] h-1.5 bg-[#202C33] rounded-lg"
                        />
                      </div>

                      {/* Action buttons (Reset & Save Changes) */}
                      <div className="flex items-center gap-2 pt-2 border-t border-[#182229]">
                        <button
                          type="button"
                          onClick={() => handleResetItem(meta.key)}
                          className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#8696A0] hover:text-[#E9EDEF] flex items-center gap-1.5 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSavingThis}
                          onClick={() => handleSaveItem(meta.key)}
                          className="flex-1 py-2 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                          <Save className="w-4 h-4" />
                          <span>
                            {isSavingThis ? 'Saving to Firebase...' : 'Save Changes'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Right: Dedicated Isolated Live Preview Component */}
                    <div>
                      {renderIndividualPreview(meta)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
