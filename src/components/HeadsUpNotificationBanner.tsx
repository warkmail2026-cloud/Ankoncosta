import React, { useEffect, useState } from 'react';
import { BellOff, Check, MessageSquareReply, Send, X } from 'lucide-react';
import { HeadsUpNotificationItem } from '../types';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { VerifiedBadge } from './VerifiedBadge';
import { OfficialAdminBadges } from './OfficialAdminBadges';

interface HeadsUpNotificationBannerProps {
  item: HeadsUpNotificationItem | null;
  appName?: string;
  logoUrl?: string;
  showPreview?: boolean;
  onOpenChat: (chatId: string) => void;
  onQuickReply: (chatId: string, text: string) => Promise<void> | void;
  onMarkRead: (chatId: string) => Promise<void> | void;
  onMuteChat: (chatId: string) => Promise<void> | void;
  onDismiss: () => void;
}

export const HeadsUpNotificationBanner: React.FC<HeadsUpNotificationBannerProps> = ({
  item,
  appName = 'NEXUS CHAT PRO',
  logoUrl,
  showPreview = true,
  onOpenChat,
  onQuickReply,
  onMarkRead,
  onMuteChat,
  onDismiss,
}) => {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    setReplyOpen(false);
    setReplyText('');
    setExiting(false);
  }, [item?.id]);

  const triggerDismiss = React.useCallback(() => {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      onDismiss();
    }, 180);
  }, [exiting, onDismiss]);

  // Auto-dismiss after 6.5s unless user opened inline reply
  useEffect(() => {
    if (!item || replyOpen) return;
    const timer = window.setTimeout(() => {
      triggerDismiss();
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [item, replyOpen, triggerDismiss]);

  if (!item) return null;

  const latestPreviews = item.previews.slice(-2);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || sending) return;
    setSending(true);
    try {
      await onQuickReply(item.chatId, replyText.trim());
      setReplyText('');
      setReplyOpen(false);
      triggerDismiss();
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed safe-top-offset left-1/2 -translate-x-1/2 z-[70] w-[min(440px,calc(100%-24px))] ${
        exiting ? 'animate-notif-exit pointer-events-none' : 'animate-notif-slide'
      }`}
    >
      <div className="rounded-2xl bg-[#111B21]/95 backdrop-blur-xl border border-[#2A3942] shadow-2xl shadow-black/60 overflow-hidden">
        {/* App Header Bar with NEXUS CHAT PRO's Own Logo */}
        <div className="px-3.5 pt-2.5 pb-1.5 flex items-center justify-between border-b border-[#202C33]/80">
          <div className="flex items-center gap-2 min-w-0">
            <span key={item.id} className="animate-bell-ring inline-flex shrink-0">
              <BrandLogo size={16} src={logoUrl} alt={appName} />
            </span>
            <span className="text-[11px] font-semibold text-[#25D366] tracking-wide truncate">
              {appName}
            </span>
            <span className="text-[10px] text-[#8696A0]">· {item.timestampLabel}</span>
            {item.unreadCount > 1 && (
              <span
                key={item.unreadCount}
                className="animate-badge-pop px-1.5 py-0.2 rounded-full bg-[#25D366] text-[#0B141A] text-[10px] font-bold tabular-nums"
              >
                {item.unreadCount} new
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={triggerDismiss}
            aria-label="Dismiss notification"
            className="w-6 h-6 rounded-full flex items-center justify-center text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#202C33]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Notification Body */}
        <button
          type="button"
          onClick={() => {
            onOpenChat(item.chatId);
            onDismiss();
          }}
          className="w-full px-3.5 py-2.5 flex items-start gap-3 text-left hover:bg-[#202C33]/40 transition-colors"
        >
          <Avatar
            name={item.senderName}
            src={item.avatar}
            color={item.avatarColor}
            size="md"
            isOnline
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#E9EDEF] truncate flex items-center gap-1">
                <span className="truncate">
                  {item.isGroup ? `${item.senderName} · ${item.chatName}` : item.senderName}
                </span>
                {item.isOfficialAdmin ? (
                  <OfficialAdminBadges size="xs" showPill />
                ) : (
                  item.verified && <VerifiedBadge size="xs" />
                )}
              </p>
            </div>
            {showPreview ? (
              <div className="mt-0.5 space-y-0.5">
                {latestPreviews.map((line, i) => (
                  <p key={`${item.id}_${i}`} className="text-xs text-[#D1D7DB] truncate">
                    {line}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#8696A0] mt-0.5">
                {item.unreadCount > 1
                  ? `${item.unreadCount} new messages received`
                  : 'New message received'}
              </p>
            )}
          </div>
        </button>

        {/* Action Strip */}
        <div className="px-3 pb-2.5 pt-1 flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setReplyOpen((prev) => !prev)}
            className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#25D366] flex items-center gap-1 active:scale-95 transition-transform"
          >
            <MessageSquareReply className="w-3.5 h-3.5" />
            <span>Reply</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void onMarkRead(item.chatId);
              triggerDismiss();
            }}
            className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-medium text-[#E9EDEF] flex items-center gap-1 active:scale-95 transition-transform"
          >
            <Check className="w-3.5 h-3.5 text-[#53BDEB]" />
            <span>Mark as read</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void onMuteChat(item.chatId);
              triggerDismiss();
            }}
            className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-medium text-[#8696A0] hover:text-[#E9EDEF] flex items-center gap-1 active:scale-95 transition-transform"
          >
            <BellOff className="w-3.5 h-3.5" />
            <span>Mute</span>
          </button>
        </div>

        {/* Inline Quick Reply Bar */}
        {replyOpen && (
          <form
            onSubmit={handleSendReply}
            className="px-3 pb-3 pt-1 flex items-center gap-2 border-t border-[#202C33]"
          >
            <input
              type="text"
              autoFocus
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder={`Reply to ${item.senderName}...`}
              className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] placeholder:text-[#8696A0] focus:outline-none focus:ring-1 focus:ring-[#25D366]"
            />
            <button
              type="submit"
              disabled={!replyText.trim() || sending}
              aria-label="Send quick reply"
              className="w-9 h-9 rounded-xl bg-[#25D366] text-[#0B141A] flex items-center justify-center disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
