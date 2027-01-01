import React from 'react';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Globe2,
  Image as ImageIcon,
  MessageCircle,
  Mic,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_META_AI_FRIEND_CONFIG,
  MetaAiFriendConfig,
  MetaAiPersonalityId,
  PublicAiSupportStatus,
} from '../types';
import { META_AI_PERSONALITIES } from '../services/metaAiService';
import { AiFriendBadge, MetaAiAvatar } from './MetaAiAvatar';

interface MetaAiProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  config?: MetaAiFriendConfig;
  aiStatus?: PublicAiSupportStatus | null;
  activePersonality: MetaAiPersonalityId;
  onSelectPersonality: (personality: MetaAiPersonalityId) => void;
  messageCount: number;
  onClearHistory: () => void;
}

function formatProviderName(status?: PublicAiSupportStatus | null): string {
  if (!status) return 'Nexus AI Engine';
  if (status.activeProvider === 'gemini') return 'Nexus AI Engine';
  if (status.activeProvider === 'openai') return 'OpenAI';
  return status.activeLabel || 'Configured AI Provider';
}

function getAvailabilityLabel(config: MetaAiFriendConfig, aiStatus?: PublicAiSupportStatus | null): {
  label: string;
  online: boolean;
} {
  if (!config.enabled || config.availability === 'paused' || aiStatus?.enabled === false) {
    return { label: 'Paused by Administrator', online: false };
  }
  if (config.availability === 'admins_only') {
    return { label: 'Online · Admins Access', online: true };
  }
  if (config.availability === 'verified_only') {
    return { label: 'Online · Verified Users', online: true };
  }
  return { label: 'Online · Always Ready', online: true };
}

export const MetaAiProfileModal: React.FC<MetaAiProfileModalProps> = ({
  isOpen,
  onClose,
  config = DEFAULT_META_AI_FRIEND_CONFIG,
  aiStatus,
  activePersonality,
  onSelectPersonality,
  messageCount,
  onClearHistory,
}) => {
  if (!isOpen) return null;

  const displayName = (config.displayName || 'Meta AI').trim();
  const badgeText = (config.badgeText || 'AI').trim();
  const avail = getAvailabilityLabel(config, aiStatus);
  const providerName = formatProviderName(aiStatus);
  const showModelBadge = Boolean(
    aiStatus?.activeModel && !aiStatus.activeModel.toLowerCase().includes('gemini')
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto ios-scroll custom-scrollbar bg-white dark:bg-[#182229] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] shadow-2xl pb-[max(1rem,env(safe-area-inset-bottom,0px))] animate-sheet-up"
      >
        <div className="relative bg-gradient-to-br from-[#0082FB]/15 via-[#00C4FF]/10 to-[#8B5CF6]/15 dark:from-[#0082FB]/25 dark:via-[#111B21] dark:to-[#8B5CF6]/20 px-5 pt-5 pb-6 border-b border-slate-200/70 dark:border-[#2A3942]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI profile"
            className="absolute top-3.5 right-3.5 min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-slate-600 dark:text-[#AEBAC1] hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-col items-center text-center">
            <MetaAiAvatar
              size="lg"
              avatarUrl={config.avatarUrl}
              showOnlineDot={avail.online}
              animate={avail.online}
            />
            <div className="flex items-center justify-center gap-1.5 mt-3">
              <h3 className="text-xl font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                {displayName}
              </h3>
              <AiFriendBadge label={badgeText} size="sm" />
            </div>
            <p className="text-xs font-medium text-[#00A884] dark:text-[#25D366] mt-1">
              {avail.label}
            </p>
            {config.tagline && (
              <p className="text-xs text-slate-600 dark:text-[#AEBAC1] mt-1.5 max-w-xs leading-relaxed">
                {config.tagline}
              </p>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Transparent Engine Disclosure */}
          <div className="rounded-2xl bg-slate-50 dark:bg-[#202C33] border border-slate-200/80 dark:border-[#2A3942] p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
              <Cpu className="w-4 h-4 text-[#0082FB] shrink-0" />
              <span>AI Engine Transparency</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#AEBAC1] leading-relaxed">
              Powered by <strong className="text-slate-900 dark:text-white">{providerName}</strong>
              {showModelBadge ? (
                <>
                  {' '}
                  (<code className="text-[11px] font-mono bg-black/5 dark:bg-white/10 px-1 py-0.5 rounded">{aiStatus?.activeModel}</code>)
                </>
              ) : null}
              .
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] leading-snug">
              Integrated AI companion inside this app; responses are AI-generated and not affiliated with Meta Platforms, Inc.
            </p>
          </div>

          {/* Capabilities */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
              Capabilities
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33] border border-slate-200/60 dark:border-[#2A3942]">
                <Globe2 className="w-4 h-4 text-[#00A884] shrink-0" />
                <span className="text-slate-700 dark:text-[#E9EDEF] truncate">
                  {config.bilingualBnEnEnabled !== false ? 'English & বাংলা' : 'English'}
                </span>
              </div>
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33] border border-slate-200/60 dark:border-[#2A3942]">
                <Mic className="w-4 h-4 text-[#0082FB] shrink-0" />
                <span className="text-slate-700 dark:text-[#E9EDEF] truncate">
                  {config.voiceChatEnabled !== false ? 'Voice & Read-Aloud' : 'Text Only'}
                </span>
              </div>
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33] border border-slate-200/60 dark:border-[#2A3942]">
                <ImageIcon className="w-4 h-4 text-purple-500 shrink-0" />
                <span className="text-slate-700 dark:text-[#E9EDEF] truncate">
                  {config.imageUnderstandingEnabled !== false ? 'Image Vision' : 'Vision Off'}
                </span>
              </div>
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33] border border-slate-200/60 dark:border-[#2A3942]">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="text-slate-700 dark:text-[#E9EDEF] truncate">
                  Private History ({messageCount})
                </span>
              </div>
            </div>
          </div>

          {/* Personality Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                Conversation Personality
              </p>
              <Sparkles className="w-3.5 h-3.5 text-[#0082FB]" />
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {META_AI_PERSONALITIES.map((p) => {
                const selected = p.id === activePersonality;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPersonality(p.id)}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'bg-[#0082FB]/10 border-[#0082FB]/50 text-slate-900 dark:text-white'
                        : 'bg-slate-50 dark:bg-[#202C33] border-slate-200/70 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1] hover:bg-slate-100 dark:hover:bg-[#2A3942]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-base shrink-0">{p.emoji}</span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{p.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                          {p.hint}
                        </p>
                      </div>
                    </div>
                    {selected && <CheckCircle2 className="w-4 h-4 text-[#0082FB] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#0082FB] to-[#00A884] text-white text-sm font-semibold shadow-sm active:scale-[0.98]"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Chat with {displayName}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClearHistory();
                onClose();
              }}
              title="Clear AI conversation history"
              className="min-w-[44px] min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 text-xs font-semibold"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear</span>
            </button>
          </div>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 dark:text-[#8696A0]">
            <Bot className="w-3.5 h-3.5" />
            <span>Your Meta AI conversation is private to your account.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
