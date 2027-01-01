import React from 'react';
import {
  Reply,
  Forward,
  Copy,
  Star,
  Pin,
  Trash2,
  Info,
  CheckSquare,
  Flag,
} from 'lucide-react';
import { useSafeBackdropDismiss } from '../hooks/useSafeBackdropDismiss';

export interface WhatsAppMessageContextMenuProps {
  open: boolean;
  messageId: string;
  messageText?: string;
  mediaUrl?: string;
  messageType?: string;
  isOwnMessage: boolean;
  isStarred?: boolean;
  isPinned?: boolean;
  deliveryStatus?: 'sent' | 'delivered' | 'seen';
  sentAtFormatted?: string;
  position: { x: number; y: number };
  onClose: () => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onForward: () => void;
  onCopy: () => void;
  onToggleStar: () => void;
  onTogglePin: () => void;
  onDeleteForMe: () => void;
  onDeleteForEveryone?: () => void;
  onShowInfo: () => void;
  onMultiSelect: () => void;
  onReport: () => void;
}

const EMOJI_REACTION_BAR = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥', '🎉'];

export const WhatsAppMessageContextMenu: React.FC<WhatsAppMessageContextMenuProps> = ({
  open,
  messageText,
  isOwnMessage,
  isStarred,
  isPinned,
  position,
  onClose,
  onReact,
  onReply,
  onForward,
  onCopy,
  onToggleStar,
  onTogglePin,
  onDeleteForMe,
  onDeleteForEveryone,
  onShowInfo,
  onMultiSelect,
  onReport,
}) => {
  const {
    onBackdropPointerDown,
    onBackdropPointerMove,
    onBackdropPointerCancel,
    onBackdropClick,
    onBackdropContextMenu,
  } = useSafeBackdropDismiss(open, onClose, 320);

  if (!open) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const safeX = Math.min(Math.max(16, position.x), Math.max(16, vw - 300));
  const safeY = Math.min(Math.max(16, position.y), Math.max(16, vh - 450));

  return (
    <div
      data-no-ripple="true"
      onPointerDown={onBackdropPointerDown}
      onPointerMove={onBackdropPointerMove}
      onPointerCancel={onBackdropPointerCancel}
      onClick={onBackdropClick}
      onContextMenu={onBackdropContextMenu}
      className="fixed inset-0 z-[1600] flex items-center justify-center bg-black/40 backdrop-blur-[1px] animate-fade-in"
    >
      <div
        role="menu"
        data-no-ripple="true"
        data-no-sink="true"
        className="absolute w-[280px] max-w-[calc(100vw-24px)] bg-[#111B21] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden text-slate-100 text-xs animate-scale-up"
        style={{ left: `${safeX}px`, top: `${safeY}px` }}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Floating Emoji Reaction Bar */}
        <div className="bg-[#1F2C34] px-3 py-2 border-b border-[#2A3942] flex items-center justify-between gap-1 shadow-inner">
          {EMOJI_REACTION_BAR.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onReact(emoji);
                onClose();
              }}
              className="hover:scale-125 transition-transform text-lg p-1 rounded-full hover:bg-white/10"
              title={`React with ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>

        {/* Action Options List */}
        <div className="py-1 divide-y divide-[#2A3942]/40">
          <div className="py-1">
            <button
              type="button"
              onClick={() => {
                onReply();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left"
            >
              <span>Reply</span>
              <Reply className="w-4 h-4 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => {
                onForward();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left"
            >
              <span>Forward</span>
              <Forward className="w-4 h-4 text-slate-400" />
            </button>
            {messageText && (
              <button
                type="button"
                onClick={() => {
                  onCopy();
                  onClose();
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left"
              >
                <span>Copy Text</span>
                <Copy className="w-4 h-4 text-slate-400" />
              </button>
            )}
          </div>

          <div className="py-1">
            <button
              type="button"
              onClick={() => {
                onToggleStar();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left"
            >
              <span>{isStarred ? 'Unstar Message' : 'Star Message'}</span>
              <Star
                className={`w-4 h-4 ${isStarred ? 'text-amber-400 fill-amber-400' : 'text-slate-400'}`}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                onTogglePin();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left"
            >
              <span>{isPinned ? 'Unpin Message' : 'Pin Message'}</span>
              <Pin
                className={`w-4 h-4 ${isPinned ? 'text-emerald-400 fill-emerald-400' : 'text-slate-400'}`}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                onShowInfo();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left"
            >
              <span>Message Info</span>
              <Info className="w-4 h-4 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => {
                onMultiSelect();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left"
            >
              <span>Select Messages</span>
              <CheckSquare className="w-4 h-4 text-slate-400" />
            </button>
          </div>

          <div className="py-1">
            <button
              type="button"
              onClick={() => {
                onDeleteForMe();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left text-amber-300"
            >
              <span>Delete for me</span>
              <Trash2 className="w-4 h-4 text-amber-400" />
            </button>
            {isOwnMessage && onDeleteForEveryone && (
              <button
                type="button"
                onClick={() => {
                  onDeleteForEveryone();
                  onClose();
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left text-rose-400"
              >
                <span>Delete for everyone</span>
                <Trash2 className="w-4 h-4 text-rose-500" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onReport();
                onClose();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#202C33] transition-colors text-left text-slate-400"
            >
              <span>Report Message</span>
              <Flag className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
