import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X } from 'lucide-react';
import { GroupMemberInfo, Message } from '../types';
import { Avatar } from './Avatar';
import { EMOJI_FONT_STACK } from '../utils/emojiUtils';

export interface WhatsAppReactionDetailsModalProps {
  open: boolean;
  message: Message | null;
  initialEmoji?: string | null;
  currentUid: string;
  members?: GroupMemberInfo[];
  participantNames?: Record<string, string>;
  participantAvatars?: Record<string, string>;
  participantColors?: Record<string, string>;
  onClose: () => void;
  onReact: (messageId: string, emoji: string) => void;
  onOpenMoreEmoji?: (message: Message) => void;
}

const QUICK_REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];

export const WhatsAppReactionDetailsModal: React.FC<WhatsAppReactionDetailsModalProps> = ({
  open,
  message,
  initialEmoji,
  currentUid,
  members,
  participantNames,
  participantAvatars,
  participantColors,
  onClose,
  onReact,
  onOpenMoreEmoji,
}) => {
  const [selectedTab, setSelectedTab] = useState<string>('all');

  useEffect(() => {
    if (open) {
      if (initialEmoji && message?.reactions?.[initialEmoji]?.length) {
        setSelectedTab(initialEmoji);
      } else {
        setSelectedTab('all');
      }
    }
  }, [open, initialEmoji, message?.reactions]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const reactionEntries = useMemo(() => {
    if (!message?.reactions) return [];
    return Object.entries(message.reactions).filter(
      ([, uids]) => Array.isArray(uids) && uids.length > 0
    );
  }, [message?.reactions]);

  const totalReactionsCount = useMemo(() => {
    return reactionEntries.reduce((acc, [, uids]) => acc + uids.length, 0);
  }, [reactionEntries]);

  const reactorList = useMemo(() => {
    if (!message?.reactions) return [];

    const items: Array<{
      uid: string;
      emoji: string;
      isMe: boolean;
      name: string;
      avatarUrl?: string;
      avatarColor?: string;
    }> = [];

    reactionEntries.forEach(([emoji, uids]) => {
      if (selectedTab !== 'all' && selectedTab !== emoji) return;
      uids.forEach((uid) => {
        const isMe = uid === currentUid;
        let name = isMe ? 'You' : 'User';
        let avatarUrl: string | undefined;
        let avatarColor: string | undefined;

        if (members && members.length > 0) {
          const found = members.find((m) => m.uid === uid);
          if (found) {
            if (!isMe) name = found.fullName || found.username || 'Member';
            avatarUrl = found.avatarUrl;
            avatarColor = found.avatarColor;
          }
        }

        if (participantNames && participantNames[uid] && !isMe) {
          name = participantNames[uid];
        }
        if (participantAvatars && participantAvatars[uid] && !avatarUrl) {
          avatarUrl = participantAvatars[uid];
        }
        if (participantColors && participantColors[uid] && !avatarColor) {
          avatarColor = participantColors[uid];
        }

        items.push({
          uid,
          emoji,
          isMe,
          name,
          avatarUrl,
          avatarColor,
        });
      });
    });

    return items.sort((a, b) => {
      if (a.isMe) return -1;
      if (b.isMe) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [
    message?.reactions,
    reactionEntries,
    selectedTab,
    currentUid,
    members,
    participantNames,
    participantAvatars,
    participantColors,
  ]);

  if (!open || !message || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[1700] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs animate-fade-in p-0 sm:p-4 select-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Message reactions"
    >
      <div
        className="w-full sm:max-w-md max-h-[85vh] sm:max-h-[620px] flex flex-col bg-[#111B21] border border-[#2A3942] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden text-[#E9EDEF] animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-[#8696A0]/40" />
        </div>

        <div className="px-4 py-3 border-b border-[#2A3942] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-[#E9EDEF]">Reactions</h3>
            <span className="px-2 py-0.5 rounded-full bg-[#202C33] text-xs font-semibold text-[#8696A0] tabular-nums">
              {totalReactionsCount}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#202C33] transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-3 py-2 border-b border-[#2A3942]/60 flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedTab('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
              selectedTab === 'all'
                ? 'bg-[#25D366] text-[#111B21] shadow-sm'
                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <span>All</span>
            <span className="text-[11px] tabular-nums opacity-90">{totalReactionsCount}</span>
          </button>

          {reactionEntries.map(([emoji, uids]) => {
            const isSelected = selectedTab === emoji;
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => setSelectedTab(emoji)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#25D366] text-[#111B21] shadow-sm'
                    : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                <span style={{ fontFamily: EMOJI_FONT_STACK }} className="text-sm">
                  {emoji}
                </span>
                <span className="text-[11px] tabular-nums opacity-90">{uids.length}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-[#2A3942]/40 min-h-[160px] max-h-[380px]">
          {reactorList.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#8696A0]">
              No reactions found in this category.
            </div>
          ) : (
            reactorList.map((item, idx) => (
              <div
                key={`${item.uid}_${item.emoji}_${idx}`}
                className="px-4 py-3 flex items-center justify-between hover:bg-[#182229] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    name={item.name}
                    src={item.avatarUrl}
                    color={item.avatarColor}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#E9EDEF] truncate flex items-center gap-1.5">
                      <span>{item.name}</span>
                      {item.isMe && (
                        <span className="text-[10px] uppercase font-bold text-[#25D366] bg-[#25D366]/15 px-1.5 py-0.5 rounded">
                          You
                        </span>
                      )}
                    </p>
                    {item.isMe ? (
                      <p className="text-[11px] text-[#25D366]">Tap reaction below or click to remove</p>
                    ) : (
                      <p className="text-[11px] text-[#8696A0]">Reacted to message</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    style={{ fontFamily: EMOJI_FONT_STACK }}
                    className="text-xl inline-block"
                  >
                    {item.emoji}
                  </span>
                  {item.isMe && (
                    <button
                      type="button"
                      onClick={() => onReact(message.id, item.emoji)}
                      className="p-1.5 rounded-full text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                      title="Remove your reaction"
                      aria-label="Remove reaction"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#1F2C34] border-t border-[#2A3942] flex items-center justify-between gap-1">
          <span className="text-xs text-[#8696A0] font-medium hidden xs:inline">
            React:
          </span>
          <div className="flex items-center justify-around flex-1 xs:flex-initial gap-2">
            {QUICK_REACTION_EMOJIS.map((emoji) => {
              const reactedByMe = message.reactions?.[emoji]?.includes(currentUid);
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onReact(message.id, emoji)}
                  style={{ fontFamily: EMOJI_FONT_STACK }}
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-lg transition-transform hover:scale-125 active:scale-95 ${
                    reactedByMe
                      ? 'bg-[#25D366]/25 border border-[#25D366] ring-2 ring-[#25D366]/40'
                      : 'hover:bg-white/10'
                  }`}
                  title={reactedByMe ? `Remove ${emoji}` : `React ${emoji}`}
                  aria-pressed={Boolean(reactedByMe)}
                >
                  {emoji}
                </button>
              );
            })}
            {onOpenMoreEmoji && (
              <button
                type="button"
                onClick={() => onOpenMoreEmoji(message)}
                className="w-9 h-9 rounded-full bg-[#2A3942] hover:bg-[#374852] text-[#E9EDEF] flex items-center justify-center transition-transform hover:scale-110 active:scale-95 shrink-0"
                title="More emojis"
                aria-label="More emojis"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
