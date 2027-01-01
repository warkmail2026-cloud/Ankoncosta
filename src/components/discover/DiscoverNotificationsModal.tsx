import React, { useState } from 'react';
import {
  AtSign,
  Bell,
  CheckCheck,
  Film,
  Heart,
  MessageCircle,
  Reply,
  Settings,
  Share2,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DiscoverNotificationPrefs,
  DiscoverNotificationRecord,
} from '../../types';
import {
  deleteDiscoverNotification,
  filterNotificationsByPrefs,
  markAllDiscoverNotificationsRead,
  markDiscoverNotificationRead,
} from '../../services/discoverSocialExtrasService';

interface DiscoverNotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: DiscoverNotificationRecord[];
  prefs: DiscoverNotificationPrefs;
  onUpdatePrefs: (patch: Partial<DiscoverNotificationPrefs>) => Promise<void>;
  onOpenProfile?: (uid: string) => void;
  onSelectNotification?: (notification: DiscoverNotificationRecord) => void;
}

export const DiscoverNotificationsModal: React.FC<DiscoverNotificationsModalProps> = ({
  isOpen,
  onClose,
  notifications,
  prefs,
  onUpdatePrefs,
  onOpenProfile,
  onSelectNotification,
}) => {
  const [tab, setTab] = useState<'feed' | 'prefs'>('feed');

  if (!isOpen) return null;

  const visibleList = filterNotificationsByPrefs(notifications, prefs);

  const renderIcon = (type: DiscoverNotificationRecord['type']) => {
    if (type === 'like') return <Heart className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />;
    if (type === 'reply') return <Reply className="w-3.5 h-3.5 text-emerald-600 dark:text-[#25D366]" />;
    if (type === 'comment') return <MessageCircle className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />;
    if (type === 'mention') return <AtSign className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00A884]" />;
    if (type === 'share') return <Share2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />;
    if (type === 'video_upload') return <Film className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400" />;
    return <UserPlus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#25D366]" />;
  };

  const describeType = (n: DiscoverNotificationRecord) => {
    if (n.type === 'like') return 'liked your post or reel';
    if (n.type === 'comment') return 'commented on your post or reel';
    if (n.type === 'reply') return 'replied to your comment';
    if (n.type === 'mention') return 'mentioned you';
    if (n.type === 'follow_request') return 'requested to follow you';
    if (n.type === 'follow_accepted') return 'accepted your follow request';
    if (n.type === 'follow') return 'started following you';
    if (n.type === 'share') return 'shared your content';
    return 'shared a new update';
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] flex flex-col max-h-[84vh] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-600 dark:text-[#25D366]" />
            <h3 className="text-sm font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
              Discover Activity
            </h3>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab(tab === 'feed' ? 'prefs' : 'feed')}
              className={`p-1.5 rounded-lg text-xs transition-colors ${
                tab === 'prefs'
                  ? 'bg-emerald-600 dark:bg-[#25D366] text-white dark:text-[#0B141A]'
                  : 'text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
              }`}
              title="Notification Preferences"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-500 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {tab === 'prefs' ? (
          <div className="p-4 space-y-3">
            <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF]">
              Notification Preferences
            </p>
            {(
              [
                { key: 'likes', label: 'Likes on my posts & reels' },
                { key: 'commentsAndReplies', label: 'Comments, mentions & nested replies' },
                { key: 'follows', label: 'New followers & follow requests' },
                { key: 'shares', label: 'Shares & reposts' },
                { key: 'videoActivity', label: 'Reel activity updates' },
              ] as Array<{ key: keyof DiscoverNotificationPrefs; label: string }>
            ).map((row) => (
              <label
                key={row.key}
                className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-[#0B141A] border border-slate-200 dark:border-[#222E35] cursor-pointer"
              >
                <span className="text-xs text-slate-800 dark:text-[#E9EDEF]">{row.label}</span>
                <input
                  type="checkbox"
                  checked={prefs[row.key]}
                  onChange={(e) => void onUpdatePrefs({ [row.key]: e.target.checked })}
                  className="accent-emerald-600 dark:accent-[#25D366]"
                />
              </label>
            ))}
          </div>
        ) : (
          <>
            {visibleList.some((n) => !n.read) && (
              <div className="px-4 py-2 border-b border-slate-200 dark:border-[#222E35] flex justify-end">
                <button
                  type="button"
                  onClick={() => void markAllDiscoverNotificationsRead(visibleList)}
                  className="text-[11px] font-semibold text-emerald-600 dark:text-[#25D366] flex items-center gap-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Mark all read</span>
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {visibleList.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-[#8696A0] text-center py-8">
                  No Discover notifications yet.
                </p>
              ) : (
                visibleList.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => {
                      if (!n.read) void markDiscoverNotificationRead(n.id);
                      if (onSelectNotification) {
                        onSelectNotification(n);
                      } else if (onOpenProfile && n.actorUid) {
                        onOpenProfile(n.actorUid);
                      }
                    }}
                    className={`p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-colors ${
                      n.read
                        ? 'bg-slate-50 dark:bg-[#0B141A] border-slate-200 dark:border-[#222E35] hover:bg-slate-100 dark:hover:bg-[#182229]'
                        : 'bg-emerald-50 dark:bg-[#25D366]/10 border-emerald-200 dark:border-[#25D366]/30'
                    }`}
                  >
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0"
                      style={{ backgroundColor: n.actorAvatarColor || '#00A884' }}
                    >
                      {n.actorName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-slate-900 dark:text-[#E9EDEF] leading-snug">
                        <span className="font-semibold">{n.actorName}</span>{' '}
                        <span className="text-slate-500 dark:text-[#8696A0]">{describeType(n)}</span>
                      </p>
                      {n.previewText && (
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate mt-0.5">
                          &ldquo;{n.previewText}&rdquo;
                        </p>
                      )}
                      <div className="flex items-center gap-2 mt-1">
                        {renderIcon(n.type)}
                        <span className="text-[10px] text-slate-400 dark:text-[#8696A0]">
                          {n.createdAtText}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteDiscoverNotification(n.id);
                      }}
                      className="p-1 text-slate-400 dark:text-[#8696A0] hover:text-rose-500"
                      aria-label="Delete notification"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
