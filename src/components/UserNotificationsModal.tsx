import React, { useMemo, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import {
  Activity,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Crown,
  Download,
  ExternalLink,
  Gamepad2,
  Landmark,
  Loader2,
  MailOpen,
  Megaphone,
  MessageSquare,
  Music,
  PawPrint,
  PlusCircle,
  Search,
  Server,
  ShieldAlert,
  ShoppingBag,
  Store,
  Trash2,
  Trophy,
  UserCheck,
  Video,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  GlobalInboxNotification,
  NexusNotificationCategory,
  NexusNotificationDestination,
  NotificationPriority,
  SmartNotificationRecord,
  UserNotificationReadsRecord,
} from '../types';
import { useAnimatedPresence } from './GlobalLiveAnimation';

export interface UnifiedNotificationItem {
  id: string;
  category: NexusNotificationCategory;
  eventType: string;
  title: string;
  message: string;
  details?: string;
  priority: NotificationPriority;
  read: boolean;
  createdAtMs: number;
  destination?: NexusNotificationDestination;
  metadata?: Record<string, string | number | boolean>;
  source: 'inbox' | 'broadcast';
}

interface UserNotificationsModalProps {
  open: boolean;
  inboxNotifications: GlobalInboxNotification[];
  smartNotifications: SmartNotificationRecord[];
  reads: UserNotificationReadsRecord;
  highlightNotifId?: string | null;
  hasMoreOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => Promise<void> | void;
  onClose: () => void;
  onMarkAllRead: (items: UnifiedNotificationItem[]) => Promise<void> | void;
  onToggleRead: (item: UnifiedNotificationItem, nextRead: boolean) => Promise<void> | void;
  onDeleteOne: (item: UnifiedNotificationItem) => Promise<void> | void;
  onClearAll: (items: UnifiedNotificationItem[]) => Promise<void> | void;
  onNavigateDestination: (
    destination: NexusNotificationDestination,
    item: UnifiedNotificationItem
  ) => void;
}

const PRIORITY_STYLE: Record<NotificationPriority, string> = {
  low: 'bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300',
  normal: 'bg-[#25D366]/15 text-[#008069] dark:text-[#25D366]',
  high: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  urgent: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
};

type CategoryTabId = 'all' | NexusNotificationCategory;

const CATEGORY_TABS: Array<{
  id: CategoryTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'all', label: 'All', icon: Bell },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'subscriptions', label: 'Subscriptions', icon: Crown },
  { id: 'security', label: 'Security', icon: ShieldAlert },
  { id: 'bank_card', label: 'Bank Card', icon: Landmark },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'admin', label: 'Admin Announcements', icon: Megaphone },
  { id: 'games_rewards', label: 'Games & Rewards', icon: Gamepad2 },
  { id: 'account', label: 'Account', icon: UserCheck },
];

const CATEGORY_META: Record<
  NexusNotificationCategory,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  payments: {
    label: 'Payments',
    badgeClass: 'bg-emerald-500/15 text-[#25D366]',
    icon: CreditCard,
  },
  subscriptions: {
    label: 'Subscriptions',
    badgeClass: 'bg-amber-500/15 text-amber-400',
    icon: Crown,
  },
  security: {
    label: 'Security',
    badgeClass: 'bg-rose-500/15 text-rose-400',
    icon: ShieldAlert,
  },
  bank_card: {
    label: 'Bank Card',
    badgeClass: 'bg-cyan-500/15 text-cyan-400',
    icon: Landmark,
  },
  messages: {
    label: 'Messages',
    badgeClass: 'bg-teal-500/15 text-teal-400',
    icon: MessageSquare,
  },
  admin: {
    label: 'Admin',
    badgeClass: 'bg-indigo-500/15 text-indigo-300',
    icon: Megaphone,
  },
  games_rewards: {
    label: 'Rewards',
    badgeClass: 'bg-purple-500/15 text-purple-300',
    icon: Gamepad2,
  },
  account: {
    label: 'Account',
    badgeClass: 'bg-slate-500/15 text-slate-300',
    icon: UserCheck,
  },
};

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getDestinationButtonLabel(dest?: NexusNotificationDestination): string {
  if (!dest) return '';
  if (dest.label) return dest.label;
  switch (dest.kind) {
    case 'payment_details':
      return 'Open Payments';
    case 'subscription':
      return 'View Subscription';
    case 'bank_card':
      return 'Open Bank Cards';
    case 'bank_wallet':
      return 'Open NEXUS Bank';
    case 'security_settings':
      return 'Open Security Center';
    case 'account_settings':
      return 'Account Settings';
    case 'messages':
      return 'Open Chat';
    case 'discover_requests':
      return 'View Requests';
    case 'games_rewards':
      return 'Open Games & Rewards';
    case 'app_updates':
      return 'View Updates';
    default:
      return '';
  }
}

function resolveNotificationSourceIcon(n: {
  title?: string;
  message?: string;
  category?: string;
  eventType?: string;
}) {
  const evt = String(n.eventType || '').toLowerCase();
  const t = `${n.title || ''} ${n.message || ''} ${evt}`.toLowerCase();

  if (t.includes('deposit approved') || evt === 'deposit_approved') {
    return { label: 'Deposit Approved', icon: Check, tone: 'bg-[#25D366]/15 text-[#25D366]', brandLogo: null };
  }
  if (t.includes('deposit rejected') || t.includes('deposit declined') || evt === 'deposit_rejected') {
    return { label: 'Deposit Rejected', icon: XCircle, tone: 'bg-rose-500/15 text-rose-400', brandLogo: null };
  }
  if (t.includes('bkash') || t.includes('বিকাশ')) {
    return { label: 'bKash', icon: CreditCard, tone: 'bg-[#E2136E]/15 text-[#E2136E]', brandLogo: 'bKash' };
  }
  if (t.includes('nagad') || t.includes('নগদ')) {
    return { label: 'Nagad', icon: CreditCard, tone: 'bg-orange-500/15 text-orange-400', brandLogo: 'Nagad' };
  }
  if (t.includes('rocket')) {
    return { label: 'Rocket', icon: CreditCard, tone: 'bg-[#8C3494]/20 text-purple-300', brandLogo: 'Rocket' };
  }
  if (t.includes('upay')) {
    return { label: 'Upay', icon: CreditCard, tone: 'bg-blue-500/15 text-sky-400', brandLogo: 'Upay' };
  }
  if (t.includes('add money') || evt === 'deposit_requested') {
    return { label: 'Add Money', icon: PlusCircle, tone: 'bg-[#25D366]/15 text-[#25D366]', brandLogo: null };
  }
  if (t.includes('pet purchase') || t.includes('pet adopted') || evt === 'pet_purchase') {
    return { label: 'Pet Purchase', icon: PawPrint, tone: 'bg-amber-500/15 text-amber-400', brandLogo: null };
  }
  if (t.includes('pet store') || t.includes('pet') || t.includes('adopt') || t.includes('companion')) {
    return { label: 'Pet Store', icon: Store, tone: 'bg-amber-500/15 text-amber-400', brandLogo: null };
  }
  if (t.includes('quota') || t.includes('exhaustion')) {
    return { label: 'Quota Warning', icon: Server, tone: 'bg-amber-500/15 text-amber-300', brandLogo: null };
  }
  if (t.includes('maintenance') || t.includes('system control')) {
    return { label: 'System Maintenance', icon: Wrench, tone: 'bg-amber-500/15 text-amber-300', brandLogo: null };
  }
  if (t.includes('app update') || t.includes('new version') || evt === 'app_update') {
    return { label: 'App Update', icon: Download, tone: 'bg-[#25D366]/15 text-[#25D366]', brandLogo: null };
  }
  if (t.includes('music') || t.includes('jamendo') || t.includes('playlist')) {
    return { label: 'NEXUS Music', icon: Music, tone: 'bg-pink-500/15 text-pink-400', brandLogo: null };
  }
  if (t.includes('marketplace') || t.includes('order')) {
    return { label: 'Marketplace', icon: ShoppingBag, tone: 'bg-emerald-500/15 text-emerald-300', brandLogo: null };
  }
  if (t.includes('meeting') || t.includes('nexus meet') || t.includes('video call')) {
    return { label: 'NEXUS Meet', icon: Video, tone: 'bg-sky-500/15 text-sky-400', brandLogo: null };
  }
  if (t.includes('calendar') || t.includes('reminder') || t.includes('schedule')) {
    return { label: 'Calendar', icon: Calendar, tone: 'bg-indigo-500/15 text-indigo-300', brandLogo: null };
  }
  if (t.includes('card') || t.includes('bank') || t.includes('deposit') || n.category === 'bank_card') {
    return { label: 'NEXUS Bank Card', icon: Landmark, tone: 'bg-cyan-500/15 text-cyan-400', brandLogo: null };
  }
  if (t.includes('subscription') || t.includes('vip') || t.includes('blue badge') || n.category === 'subscriptions') {
    return { label: 'Subscription / VIP', icon: Crown, tone: 'bg-amber-500/15 text-amber-400', brandLogo: null };
  }
  if (t.includes('game') || t.includes('tournament') || t.includes('streak')) {
    return { label: 'Games', icon: Gamepad2, tone: 'bg-purple-500/15 text-purple-300', brandLogo: null };
  }
  if (t.includes('xp') || t.includes('reward') || t.includes('trophy')) {
    return { label: 'XP Rewards', icon: Trophy, tone: 'bg-teal-500/15 text-teal-400', brandLogo: null };
  }
  if (t.includes('security') || t.includes('shield') || t.includes('passkey') || t.includes('login') || n.category === 'security') {
    return { label: 'Security', icon: ShieldAlert, tone: 'bg-rose-500/15 text-rose-400', brandLogo: null };
  }
  if (n.category === 'admin' || t.includes('announcement')) {
    return { label: 'NEXUS Admin', icon: Megaphone, tone: 'bg-indigo-500/15 text-indigo-300', brandLogo: null };
  }
  if (n.category === 'messages' || t.includes('chat')) {
    return { label: 'NEXUS Chat', icon: MessageSquare, tone: 'bg-[#25D366]/15 text-[#25D366]', brandLogo: null };
  }
  const meta = CATEGORY_META[n.category as NexusNotificationCategory] || CATEGORY_META.account;
  return { label: meta.label, icon: meta.icon || Activity, tone: meta.badgeClass, brandLogo: null };
}

export const UserNotificationsModal: React.FC<UserNotificationsModalProps> = ({
  open,
  inboxNotifications,
  smartNotifications,
  reads,
  highlightNotifId,
  hasMoreOlder = false,
  loadingOlder = false,
  onLoadOlder,
  onClose,
  onMarkAllRead,
  onToggleRead,
  onDeleteOne,
  onClearAll,
  onNavigateDestination,
}) => {
  const { shouldRender, isClosing } = useAnimatedPresence(open, 165);
  const [activeCategory, setActiveCategory] = useState<CategoryTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const mergedNotifications = useMemo<UnifiedNotificationItem[]>(() => {
    const readSet = new Set(reads.readIds || []);
    const dismissedSet = new Set(reads.dismissedIds || []);
    const map = new Map<string, UnifiedNotificationItem>();

    for (const n of inboxNotifications) {
      if (!n?.id || dismissedSet.has(n.id)) continue;
      map.set(n.id, {
        id: n.id,
        category: n.category || 'account',
        eventType: n.eventType || 'event',
        title: n.title,
        message: n.message,
        details: n.details,
        priority: n.priority || 'normal',
        read: Boolean(n.read || readSet.has(n.id)),
        createdAtMs: n.createdAtMs || Date.now(),
        destination: n.destination,
        metadata: n.metadata,
        source: 'inbox',
      });
    }

    for (const b of smartNotifications) {
      if (!b?.id || dismissedSet.has(b.id) || map.has(b.id)) continue;
      map.set(b.id, {
        id: b.id,
        category: b.category || 'admin',
        eventType: 'admin_announcement',
        title: b.title,
        message: b.message,
        priority: b.priority || 'normal',
        read: readSet.has(b.id),
        createdAtMs: b.createdAtMs || Date.now(),
        destination: b.destination || { kind: 'admin_announcement', targetId: b.id },
        source: 'broadcast',
      });
    }

    return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [inboxNotifications, smartNotifications, reads.readIds, reads.dismissedIds]);

  const unreadCountsByCategory = useMemo(() => {
    const counts: Record<CategoryTabId, number> = {
      all: 0,
      payments: 0,
      subscriptions: 0,
      security: 0,
      bank_card: 0,
      messages: 0,
      admin: 0,
      games_rewards: 0,
      account: 0,
    };
    for (const n of mergedNotifications) {
      if (!n.read) {
        counts.all += 1;
        counts[n.category] = (counts[n.category] || 0) + 1;
      }
    }
    return counts;
  }, [mergedNotifications]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedNotifications.filter((n) => {
      if (activeCategory !== 'all' && n.category !== activeCategory) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q) ||
        (n.details || '').toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q)
      );
    });
  }, [mergedNotifications, activeCategory, searchQuery]);

  const autoMarkedOpenRef = React.useRef(false);
  const [sessionUnreadSnapshot, setSessionUnreadSnapshot] = useState<Set<string>>(() => new Set());

  React.useEffect(() => {
    if (!open) {
      autoMarkedOpenRef.current = false;
      setSessionUnreadSnapshot(new Set());
      return;
    }
    if (autoMarkedOpenRef.current) return;
    const unreadItems = mergedNotifications.filter((n) => !n.read);
    if (unreadItems.length === 0) return;

    autoMarkedOpenRef.current = true;
    setSessionUnreadSnapshot(new Set(unreadItems.map((n) => n.id)));
    const timer = window.setTimeout(() => {
      void onMarkAllRead(unreadItems);
    }, 650);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, mergedNotifications, onMarkAllRead]);

  if (!shouldRender) return null;

  const totalUnread = unreadCountsByCategory.all;

  return (
    <MotionConfig reducedMotion="user">
      <div
        onClick={onClose}
        className={`fixed inset-0 z-[105] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 ${
          isClosing ? 'nx-backdrop-out' : 'nx-backdrop-in'
        }`}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className={`w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-3xl bg-[#0B141A] text-[#E9EDEF] border border-[#222E35] shadow-2xl overflow-hidden ${
            isClosing ? 'nx-modal-out' : 'nx-modal-in'
          }`}
        >
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3.5 bg-[#111B21] border-b border-[#222E35] shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4 nx-icon-bell" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                  Notifications Center
                </h2>
                <p className="text-xs text-[#8696A0]">
                  {totalUnread > 0
                    ? `${totalUnread} unread alert${totalUnread === 1 ? '' : 's'}`
                    : 'All caught up'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {totalUnread > 0 && (
                <button
                  type="button"
                  onClick={() => void onMarkAllRead(mergedNotifications)}
                  className="px-3 py-1.5 rounded-full bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366] text-xs font-semibold flex items-center gap-1 transition-colors"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Mark all read</span>
                </button>
              )}

              {mergedNotifications.length > 0 && !confirmClearAll && (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="px-3 py-1.5 rounded-full bg-[#202C33] hover:bg-rose-500/20 text-[#8696A0] hover:text-rose-300 text-xs font-semibold flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear all</span>
                </button>
              )}

              {confirmClearAll && (
                <div className="flex items-center gap-1 bg-rose-500/15 border border-rose-500/30 rounded-full px-2 py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearAll(false);
                      void onClearAll(mergedNotifications);
                    }}
                    className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[11px] font-bold"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2 py-0.5 text-[11px] text-[#E9EDEF] hover:underline"
                  >
                    Cancel
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Close notifications"
                className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Search & Category Filter Bar */}
          <div className="px-4 py-2.5 bg-[#111B21]/75 border-b border-[#222E35] space-y-2.5 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search payments, security alerts, cards, announcements..."
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] placeholder:text-[#8696A0] focus:outline-none focus:border-[#25D366]/60"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {CATEGORY_TABS.map((tab) => {
                const Icon = tab.icon;
                const unread = unreadCountsByCategory[tab.id] || 0;
                const active = activeCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveCategory(tab.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors border ${
                      active
                        ? 'bg-[#25D366] text-[#0B141A] border-[#25D366]'
                        : 'bg-[#0B141A] text-[#8696A0] border-[#222E35] hover:text-[#E9EDEF] hover:border-[#2A3942]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                    {unread > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                          active
                            ? 'bg-[#0B141A]/20 text-[#0B141A]'
                            : 'bg-[#25D366]/20 text-[#25D366]'
                        }`}
                      >
                        {unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notification Feed */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
            {filteredList.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Bell className="w-8 h-8 text-[#8696A0] mx-auto" />
                <p className="text-sm font-semibold text-[#E9EDEF]">
                  {searchQuery || activeCategory !== 'all'
                    ? 'No matching notifications'
                    : 'No notifications yet'}
                </p>
                <p className="text-xs text-[#8696A0] max-w-sm mx-auto">
                  Real-time alerts for payments, subscriptions, NEXUS Bank cards, security events,
                  messages, rewards, and announcements will appear here.
                </p>
              </div>
            ) : (
              filteredList.map((n) => {
                const isHighlighted = highlightNotifId === n.id;
                const isExpanded = expandedId === n.id || isHighlighted;
                const srcInfo = resolveNotificationSourceIcon(n);
                const SrcIcon = srcInfo.icon;
                const destLabel = getDestinationButtonLabel(n.destination);
                const hasDestAction = Boolean(
                  destLabel && n.destination?.kind && n.destination.kind !== 'notifications_center'
                );

                const isVisuallyUnread = !n.read || sessionUnreadSnapshot.has(n.id);
                return (
                  <div
                    key={n.id}
                    className={`rounded-2xl border p-3.5 sm:p-4 transition-colors ${
                      isHighlighted
                        ? 'bg-[#25D366]/10 border-[#25D366]'
                        : isVisuallyUnread
                          ? 'bg-[#111B21] border-[#25D366]/45'
                          : 'bg-[#0E171D] border-[#222E35]'
                    }`}
                  >
                    <div
                      onClick={() => {
                        if (!n.read) void onToggleRead(n, true);
                        if (hasDestAction && n.destination) {
                          onNavigateDestination(n.destination, n);
                        } else {
                          setExpandedId((prev) => (prev === n.id ? null : n.id));
                        }
                      }}
                      className="cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${srcInfo.tone}`}
                            title={srcInfo.label}
                          >
                            <SrcIcon className="w-3.5 h-3.5" />
                          </div>
                          {isVisuallyUnread && (
                            <span
                              className="w-2 h-2 rounded-full bg-[#25D366] shrink-0"
                              title="New"
                            />
                          )}
                          <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                            {n.title}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              PRIORITY_STYLE[n.priority]
                            }`}
                          >
                            {n.priority}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs text-[#D1D7DB] whitespace-pre-line leading-relaxed pl-9">
                        {n.message}
                      </p>
                    </div>

                    {/* Footer Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 pl-9">
                      <div className="flex items-center gap-2 text-[11px] text-[#8696A0]">
                        <span className="font-medium text-[#25D366]/90">{srcInfo.label}</span>
                        <span>•</span>
                        <span>{formatRelativeTime(n.createdAtMs)}</span>
                      </div>

                      <div className="flex items-center gap-1">
                        {hasDestAction && n.destination && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!n.read) void onToggleRead(n, true);
                              onNavigateDestination(n.destination!, n);
                            }}
                            className="px-2.5 py-1 rounded-full bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366] text-[11px] font-semibold flex items-center gap-1 transition-colors"
                          >
                            <span>{destLabel}</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedId((prev) => (prev === n.id ? null : n.id))}
                          className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF] transition-colors"
                          title={isExpanded ? 'Hide details' : 'View details'}
                          aria-label={isExpanded ? 'Hide details' : 'View details'}
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => void onToggleRead(n, !n.read)}
                          className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33] hover:text-[#25D366] transition-colors"
                          title={n.read ? 'Mark as unread' : 'Mark as read'}
                          aria-label={n.read ? 'Mark as unread' : 'Mark as read'}
                        >
                          {n.read ? (
                            <MailOpen className="w-3.5 h-3.5" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => void onDeleteOne(n)}
                          className="p-1.5 rounded-full text-[#8696A0] hover:bg-rose-500/15 hover:text-rose-400 transition-colors"
                          title="Delete notification"
                          aria-label="Delete notification"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Expandable Detail Drawer */}
                    {isExpanded && (
                      <div className="mt-2.5 ml-9 p-3 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-1.5 text-[11px] text-[#8696A0]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>Event: {n.eventType}</span>
                          <span>{new Date(n.createdAtMs).toLocaleString()}</span>
                        </div>
                        {n.details && (
                          <p className="text-xs text-[#D1D7DB] whitespace-pre-line pt-1">
                            {n.details}
                          </p>
                        )}
                        {n.metadata && Object.keys(n.metadata).length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {Object.entries(n.metadata).map(([k, v]) => (
                              <span
                                key={k}
                                className="px-2 py-0.5 rounded-md bg-[#111B21] border border-[#222E35] text-[#D1D7DB]"
                              >
                                {k}: {String(v)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {hasMoreOlder && onLoadOlder && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => void onLoadOlder()}
                  className="px-4 py-2 rounded-full bg-[#111B21] hover:bg-[#202C33] border border-[#222E35] text-xs font-semibold text-[#25D366] inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
                >
                  {loadingOlder && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{loadingOlder ? 'Loading...' : 'Load Older Notifications'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </MotionConfig>
  );
};
