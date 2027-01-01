import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
  X,
  SlidersHorizontal,
  Calendar,
  User,
  Image as ImageIcon,
  Video,
  Mic,
  FileText,
  MapPin,
  BarChart3,
  Link2,
  Star,
  ArrowUpRight,
  RotateCcw,
  ArrowDownUp,
  CheckCircle2,
  Loader2,
  ShoppingBag,
} from 'lucide-react';
import type { Conversation, GroupMemberInfo } from '../../types';
import { Avatar } from '../Avatar';

export type DatePreset = 'all' | 'today' | 'yesterday' | 'last_7_days' | 'last_30_days' | 'custom';
export type MediaTypeFilter =
  | 'all'
  | 'text'
  | 'image'
  | 'video'
  | 'voice_audio'
  | 'document'
  | 'location'
  | 'poll'
  | 'link';

interface ChatAdvancedFilterDrawerProps {
  open: boolean;
  onClose: () => void;
  conversation: Conversation;
  currentUid: string;
  currentUserName?: string;
  loadingOlder?: boolean;
  onLoadOlderMessages?: () => void;
  onJumpToMessage: (messageId: string) => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMessageFullDate(ms?: number, fallbackStr?: string): string {
  if (!ms || !Number.isFinite(ms)) return fallbackStr || 'Recently';
  const date = new Date(ms);
  const now = new Date();

  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (isToday) return `Today at ${timeStr}`;
  if (isYesterday) return `Yesterday at ${timeStr}`;

  const sameYear = date.getFullYear() === now.getFullYear();
  const dateStr = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });

  return `${dateStr}, ${timeStr}`;
}

function highlightMatchText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  const lowerQ = q.toLowerCase();

  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === lowerQ ? (
          <mark
            key={index}
            className="rounded bg-amber-300 px-0.5 font-semibold text-slate-950 dark:bg-amber-400 dark:text-slate-950"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

export const ChatAdvancedFilterDrawer: React.FC<ChatAdvancedFilterDrawerProps> = ({
  open,
  onClose,
  conversation,
  currentUid,
  currentUserName = 'You',
  loadingOlder = false,
  onLoadOlderMessages,
  onJumpToMessage,
}) => {
  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [senderFilter, setSenderFilter] = useState<'all' | 'me' | 'peer' | string>('all');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  // UI state for expanding/collapsing detailed filter section
  const [filtersExpanded, setFiltersExpanded] = useState(true);

  // Reset filters when switching to a different conversation
  useEffect(() => {
    setSearchQuery('');
    setSenderFilter('all');
    setDatePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setMediaTypeFilter('all');
    setStarredOnly(false);
    setSortOrder('newest');
  }, [conversation.id]);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  // Count active filters
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim().length > 0) count++;
    if (senderFilter !== 'all') count++;
    if (datePreset !== 'all') count++;
    if (mediaTypeFilter !== 'all') count++;
    if (starredOnly) count++;
    return count;
  }, [searchQuery, senderFilter, datePreset, mediaTypeFilter, starredOnly]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSenderFilter('all');
    setDatePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setMediaTypeFilter('all');
    setStarredOnly(false);
  };

  // Sender map for group members
  const memberMap = useMemo(() => {
    const map = new Map<string, GroupMemberInfo>();
    if (conversation.members) {
      conversation.members.forEach((m) => {
        map.set(m.uid, m);
      });
    }
    return map;
  }, [conversation.members]);

  // Filter messages
  const filteredMessages = useMemo(() => {
    if (!conversation.messages || conversation.messages.length === 0) return [];

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
    const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;

    const customStartMs = customStartDate
      ? new Date(`${customStartDate}T00:00:00`).getTime()
      : null;
    const customEndMs = customEndDate
      ? new Date(`${customEndDate}T23:59:59.999`).getTime()
      : null;

    const q = searchQuery.trim().toLowerCase();

    return conversation.messages
      .filter((m) => {
        if (m.deletedForAll || (m.type as string) === 'system') return false;

        // 1. Text Search Query
        if (q) {
          const textMatch = (m.text || '').toLowerCase().includes(q);
          const fileMatch = Boolean(m.fileName && m.fileName.toLowerCase().includes(q));
          const captionMatch = Boolean(
            m.mediaCaption && m.mediaCaption.toLowerCase().includes(q)
          );
          const pollMatch = Boolean(
            m.pollData?.question && m.pollData.question.toLowerCase().includes(q)
          );
          const locMatch = Boolean(
            m.locationData?.label && m.locationData.label.toLowerCase().includes(q)
          );
          const videoMatch = Boolean(
            m.sharedVideoTitle && m.sharedVideoTitle.toLowerCase().includes(q)
          );
          const senderNameMatch = Boolean(
            m.senderName && m.senderName.toLowerCase().includes(q)
          );

          const productMatch = Boolean(
            m.marketplaceProduct?.name &&
              m.marketplaceProduct.name.toLowerCase().includes(q)
          );
          const eventMatch = Boolean(
            m.eventData?.title && m.eventData.title.toLowerCase().includes(q)
          );

          if (
            !textMatch &&
            !fileMatch &&
            !captionMatch &&
            !pollMatch &&
            !locMatch &&
            !videoMatch &&
            !senderNameMatch &&
            !productMatch &&
            !eventMatch
          ) {
            return false;
          }
        }

        // 2. Sender Filter
        if (senderFilter === 'me') {
          if (!m.isMe && m.senderId !== currentUid) return false;
        } else if (senderFilter === 'peer') {
          if (m.isMe || m.senderId === currentUid) return false;
        } else if (senderFilter !== 'all') {
          if (m.senderId !== senderFilter) return false;
        }

        // 3. Date Filter
        const msgTime = m.createdAtMs || 0;
        if (datePreset !== 'all') {
          if (!msgTime || !Number.isFinite(msgTime)) return false;
          if (datePreset === 'today') {
            if (msgTime < startOfToday) return false;
          } else if (datePreset === 'yesterday') {
            if (msgTime < startOfYesterday || msgTime >= startOfToday) return false;
          } else if (datePreset === 'last_7_days') {
            if (msgTime < sevenDaysAgo) return false;
          } else if (datePreset === 'last_30_days') {
            if (msgTime < thirtyDaysAgo) return false;
          } else if (datePreset === 'custom') {
            if (customStartMs !== null && msgTime < customStartMs) return false;
            if (customEndMs !== null && msgTime > customEndMs) return false;
          }
        }

        // 4. Media Type Filter
        if (mediaTypeFilter === 'text') {
          if (
            (m.type && m.type !== 'text') ||
            m.mediaUrl ||
            m.fileName ||
            m.pollData ||
            m.locationData
          ) {
            return false;
          }
        } else if (mediaTypeFilter === 'image') {
          const isImg =
            m.type === 'image' ||
            Boolean(m.mediaUrl && /\.(jpg|jpeg|png|gif|webp)(\?.*)?$/i.test(m.mediaUrl));
          if (!isImg) return false;
        } else if (mediaTypeFilter === 'video') {
          const isVid =
            m.type === 'video' ||
            Boolean(m.mediaUrl && /\.(mp4|webm|mov)(\?.*)?$/i.test(m.mediaUrl));
          if (!isVid) return false;
        } else if (mediaTypeFilter === 'voice_audio') {
          if (m.type !== 'voice' && m.type !== 'audio') return false;
        } else if (mediaTypeFilter === 'document') {
          if (m.type !== 'document' && !m.fileName) return false;
        } else if (mediaTypeFilter === 'location') {
          if (m.type !== 'location' && !m.locationData) return false;
        } else if (mediaTypeFilter === 'poll') {
          if (m.type !== 'poll' && !m.pollData) return false;
        } else if (mediaTypeFilter === 'link') {
          const hasLink =
            (m.text && /(?:https?:\/\/|www\.)/i.test(m.text)) ||
            Boolean(m.marketplaceProduct) ||
            m.type === 'tiktok_share' ||
            m.type === 'product_share';
          if (!hasLink) return false;
        }

        // 5. Starred Filter
        if (starredOnly && !m.starred) return false;

        return true;
      })
      .sort((a, b) => {
        const timeA = a.createdAtMs || 0;
        const timeB = b.createdAtMs || 0;
        return sortOrder === 'newest' ? timeB - timeA : timeA - timeB;
      });
  }, [
    conversation.messages,
    searchQuery,
    senderFilter,
    currentUid,
    datePreset,
    customStartDate,
    customEndDate,
    mediaTypeFilter,
    starredOnly,
    sortOrder,
  ]);

  if (!open) return null;

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      <div
        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs transition-opacity sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Advanced Drawer */}
      <aside
        role="dialog"
        aria-modal="false"
        className="absolute inset-y-0 right-0 z-50 flex w-full flex-col border-l border-slate-200 bg-white shadow-2xl transition-all duration-300 sm:w-[420px] md:w-[460px] dark:border-[#202C33] dark:bg-[#111B21]"
        aria-label="Advanced message search and filtering drawer"
      >
        {/* Drawer Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3.5 dark:border-[#202C33] dark:bg-[#182229]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#00A884]/15 text-[#00A884] dark:bg-[#25D366]/20 dark:text-[#25D366]">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-800 dark:text-white">
                  Search &amp; Filter
                </h2>
                {activeFiltersCount > 0 && (
                  <span className="rounded-full bg-[#00A884] px-2 py-0.5 text-[10px] font-bold text-white dark:bg-[#25D366] dark:text-slate-950">
                    {activeFiltersCount} active
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                {conversation.name} &bull; {conversation.messages?.length || 0} messages
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {activeFiltersCount > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-[#202C33]"
                title="Reset all filters"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-200/60 dark:text-[#8696A0] dark:hover:bg-[#202C33] dark:hover:text-white"
              aria-label="Close search drawer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Search Bar Input */}
        <div className="shrink-0 border-b border-slate-200 p-3.5 dark:border-[#202C33]">
          <div className="relative flex items-center">
            <Search className="absolute left-3.5 h-4 w-4 text-slate-400 dark:text-[#8696A0]" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search words, captions, filenames..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-9 text-xs text-slate-900 outline-none transition focus:border-[#00A884] focus:bg-white focus:ring-1 focus:ring-[#00A884] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-[#E9EDEF] dark:focus:border-[#25D366] dark:focus:ring-[#25D366]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Filters Controls Section */}
        <div className="shrink-0 max-h-[46vh] overflow-y-auto border-b border-slate-200 bg-slate-50/40 p-3.5 dark:border-[#202C33] dark:bg-[#182229]/40">
          <div className="flex items-center justify-between pb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
              Filter Criteria
            </span>
            <button
              type="button"
              onClick={() => setFiltersExpanded(!filtersExpanded)}
              className="text-[11px] font-semibold text-[#00A884] hover:underline dark:text-[#25D366]"
            >
              {filtersExpanded ? 'Collapse' : 'Expand Options'}
            </button>
          </div>

          {filtersExpanded && (
            <div className="space-y-3.5 text-xs">
              {/* 1. SENDER FILTER */}
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                  <User className="h-3.5 w-3.5 text-[#00A884] dark:text-[#25D366]" /> Sender
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSenderFilter('all')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      senderFilter === 'all'
                        ? 'bg-[#00A884] text-white dark:bg-[#25D366] dark:text-slate-950'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-[#8696A0] dark:hover:bg-[#202C33]'
                    }`}
                  >
                    Everyone
                  </button>
                  <button
                    type="button"
                    onClick={() => setSenderFilter('me')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      senderFilter === 'me'
                        ? 'bg-[#00A884] text-white dark:bg-[#25D366] dark:text-slate-950'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-[#8696A0] dark:hover:bg-[#202C33]'
                    }`}
                  >
                    You ({currentUserName})
                  </button>

                  {!conversation.isGroup && (
                    <button
                      type="button"
                      onClick={() => setSenderFilter('peer')}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        senderFilter === 'peer'
                          ? 'bg-[#00A884] text-white dark:bg-[#25D366] dark:text-slate-950'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-[#8696A0] dark:hover:bg-[#202C33]'
                      }`}
                    >
                      {conversation.name}
                    </button>
                  )}

                  {/* Group Members Selector */}
                  {conversation.isGroup && conversation.members && conversation.members.length > 0 && (
                    <select
                      aria-label="Filter by group member"
                      value={
                        senderFilter === 'all' || senderFilter === 'me' || senderFilter === 'peer'
                          ? ''
                          : senderFilter
                      }
                      onChange={(e) => setSenderFilter(e.target.value || 'all')}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 outline-none focus:border-[#00A884] dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
                    >
                      <option value="">Specific Member...</option>
                      {conversation.members
                        .filter((m) => m.uid !== currentUid)
                        .map((m) => (
                          <option key={m.uid} value={m.uid}>
                            {m.fullName || m.username || 'Member'}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </div>

              {/* 2. DATE FILTER */}
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                  <Calendar className="h-3.5 w-3.5 text-[#00A884] dark:text-[#25D366]" /> Date Range
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All Time' },
                      { id: 'today', label: 'Today' },
                      { id: 'yesterday', label: 'Yesterday' },
                      { id: 'last_7_days', label: 'Last 7 Days' },
                      { id: 'last_30_days', label: 'This Month' },
                      { id: 'custom', label: 'Custom Range...' },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDatePreset(preset.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        datePreset === preset.id
                          ? 'bg-[#00A884] text-white dark:bg-[#25D366] dark:text-slate-950'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-[#8696A0] dark:hover:bg-[#202C33]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {/* Custom Date Pickers */}
                {datePreset === 'custom' && (
                  <div className="mt-2 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-[#2A3942] dark:bg-[#111B21]">
                    <div>
                      <span className="block text-[10px] text-slate-500 dark:text-[#8696A0]">From Date</span>
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={(e) => setCustomStartDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-500 dark:text-[#8696A0]">To Date</span>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={(e) => setCustomEndDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 3. MEDIA TYPE FILTER */}
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                  <ImageIcon className="h-3.5 w-3.5 text-[#00A884] dark:text-[#25D366]" /> Media &amp; Format
                </label>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {[
                    { id: 'all', label: 'All Formats', icon: SlidersHorizontal },
                    { id: 'text', label: 'Text Only', icon: FileText },
                    { id: 'image', label: 'Photos', icon: ImageIcon },
                    { id: 'video', label: 'Videos', icon: Video },
                    { id: 'voice_audio', label: 'Voice / Audio', icon: Mic },
                    { id: 'document', label: 'Documents', icon: FileText },
                    { id: 'location', label: 'Locations', icon: MapPin },
                    { id: 'poll', label: 'Polls', icon: BarChart3 },
                    { id: 'link', label: 'Links & Shared', icon: Link2 },
                  ].map((m) => {
                    const Icon = m.icon;
                    const isActive = mediaTypeFilter === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMediaTypeFilter(m.id as MediaTypeFilter)}
                        className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                          isActive
                            ? 'bg-[#00A884] text-white shadow-xs dark:bg-[#25D366] dark:text-slate-950'
                            : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-[#8696A0] dark:hover:bg-[#202C33]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. TOGGLES & SORTING */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 dark:border-[#202C33]">
                {/* Starred Switch */}
                <button
                  type="button"
                  onClick={() => setStarredOnly(!starredOnly)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    starredOnly
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-[#8696A0]'
                  }`}
                >
                  <Star
                    className={`h-3.5 w-3.5 ${starredOnly ? 'fill-amber-500 text-amber-500' : ''}`}
                  />
                  <span>Starred only</span>
                </button>

                {/* Sort Order Button */}
                <button
                  type="button"
                  onClick={() => setSortOrder(sortOrder === 'newest' ? 'oldest' : 'newest')}
                  className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 dark:text-[#8696A0] dark:hover:text-white"
                >
                  <ArrowDownUp className="h-3.5 w-3.5" />
                  <span>{sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Results Status Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-white px-4 py-2.5 text-xs dark:border-[#202C33] dark:bg-[#111B21]">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-[#E9EDEF]">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#00A884] dark:text-[#25D366]" />
            <span>
              {filteredMessages.length === 1
                ? '1 message found'
                : `${filteredMessages.length} messages found`}
            </span>
          </div>

          {activeFiltersCount > 0 && (
            <span className="text-[11px] text-slate-400 dark:text-[#8696A0]">
              Filtered by {activeFiltersCount} {activeFiltersCount === 1 ? 'rule' : 'rules'}
            </span>
          )}
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 dark:divide-[#202C33]">
          {filteredMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-[#182229] dark:text-[#8696A0]">
                <Search className="h-7 w-7" />
              </div>
              <p className="mt-3 text-sm font-bold text-slate-700 dark:text-slate-200">
                No matching messages
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-[#8696A0]">
                Try adjusting your search keywords, broadening the date range, or switching media format.
              </p>
              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="mt-4 rounded-xl bg-[#00A884] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#008f6f] dark:bg-[#25D366] dark:text-slate-950"
                >
                  Clear all filters
                </button>
              )}
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const senderMember = memberMap.get(msg.senderId);
              const senderDisplayName = msg.isMe
                ? 'You'
                : senderMember?.fullName || msg.senderName || conversation.name;
              const senderColor = senderMember?.avatarColor || conversation.avatarColor || '#00A884';
              const senderAvatar = senderMember?.avatarUrl || (msg.isMe ? undefined : conversation.avatar);

              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => {
                    onJumpToMessage(msg.id);
                    if (typeof window !== 'undefined' && window.innerWidth < 640) {
                      onClose();
                    }
                  }}
                  className="group relative flex w-full cursor-pointer gap-3 rounded-xl p-3 text-left transition hover:bg-slate-100 dark:hover:bg-[#182229]"
                >
                  {/* Sender Avatar */}
                  <Avatar
                    name={senderDisplayName}
                    src={senderAvatar}
                    color={senderColor}
                    size="sm"
                    className="shrink-0 mt-0.5"
                  />

                  {/* Message Details */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-bold text-slate-800 dark:text-[#E9EDEF]">
                        {senderDisplayName}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400 dark:text-[#8696A0]">
                        {formatMessageFullDate(msg.createdAtMs, msg.timestamp)}
                      </span>
                    </div>

                    {/* Media Type Specific Badges & Previews */}
                    {msg.type === 'image' && msg.mediaUrl && (
                      <div className="mt-1 flex items-center gap-2">
                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-200 dark:bg-[#202C33]">
                          <img
                            src={msg.mediaUrl}
                            alt="Attached image"
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                            <ImageIcon className="h-3 w-3 text-[#00A884] dark:text-[#25D366]" /> Photo
                          </span>
                          {msg.mediaCaption && (
                            <p className="line-clamp-1 italic text-slate-600 dark:text-slate-300">
                              {highlightMatchText(msg.mediaCaption, searchQuery)}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {msg.type === 'video' && (
                      <div className="mt-1 flex items-center gap-2">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-300">
                          <Video className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1 text-[11px]">
                          <p className="font-semibold text-slate-700 dark:text-slate-200">Video Message</p>
                          {msg.duration && (
                            <span className="text-[10px] text-slate-400">{msg.duration}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {(msg.type === 'voice' || msg.type === 'audio') && (
                      <div className="mt-1 flex items-center gap-2">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300">
                          <Mic className="h-4 w-4" />
                        </div>
                        <div className="text-[11px]">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Voice Note
                          </span>
                          <span className="ml-1.5 text-[10px] text-slate-400">
                            {msg.duration || '0:15'}
                          </span>
                        </div>
                      </div>
                    )}

                    {msg.type === 'document' && (
                      <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50 p-2 dark:border-[#2A3942] dark:bg-[#111B21]">
                        <FileText className="h-4 w-4 shrink-0 text-blue-500" />
                        <div className="min-w-0 flex-1 text-[11px]">
                          <p className="truncate font-semibold text-slate-800 dark:text-white">
                            {highlightMatchText(msg.fileName || 'Attached Document', searchQuery)}
                          </p>
                          {msg.fileSize && (
                            <span className="text-[10px] text-slate-400">{formatBytes(msg.fileSize)}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {msg.type === 'location' && (
                      <div className="mt-1 flex items-center gap-2">
                        <MapPin className="h-4 w-4 shrink-0 text-rose-500" />
                        <span className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {highlightMatchText(msg.locationData?.label || 'Shared Location', searchQuery)}
                        </span>
                      </div>
                    )}

                    {msg.type === 'poll' && (
                      <div className="mt-1 flex items-center gap-2">
                        <BarChart3 className="h-4 w-4 shrink-0 text-[#00A884] dark:text-[#25D366]" />
                        <span className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {highlightMatchText(msg.pollData?.question || 'Poll', searchQuery)}
                        </span>
                      </div>
                    )}

                    {msg.type === 'product_share' && msg.marketplaceProduct && (
                      <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50 p-2 dark:border-[#2A3942] dark:bg-[#111B21]">
                        <ShoppingBag className="h-4 w-4 shrink-0 text-[#F85606]" />
                        <div className="min-w-0 flex-1 text-[11px]">
                          <p className="truncate font-semibold text-slate-800 dark:text-white">
                            {highlightMatchText(msg.marketplaceProduct.name, searchQuery)}
                          </p>
                          <span className="text-[10px] text-slate-400">
                            ৳{msg.marketplaceProduct.priceBdt}
                          </span>
                        </div>
                      </div>
                    )}

                    {msg.type === 'event' && msg.eventData && (
                      <div className="mt-1 flex items-center gap-2">
                        <Calendar className="h-4 w-4 shrink-0 text-[#00A884] dark:text-[#25D366]" />
                        <span className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {highlightMatchText(msg.eventData.title, searchQuery)}
                        </span>
                      </div>
                    )}

                    {/* Text Body */}
                    {msg.text && msg.type !== 'poll' && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-[#8696A0]">
                        {highlightMatchText(msg.text, searchQuery)}
                      </p>
                    )}

                    {/* Badges footer */}
                    <div className="flex items-center gap-2 pt-1">
                      {msg.starred && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> Starred
                        </span>
                      )}
                      <span className="hidden items-center gap-1 text-[11px] font-bold text-[#00A884] opacity-0 transition group-hover:opacity-100 sm:inline-flex dark:text-[#25D366]">
                        Jump to message <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}

          {conversation.hasMoreMessages && onLoadOlderMessages && (
            <div className="p-3 text-center">
              <button
                type="button"
                disabled={loadingOlder}
                onClick={onLoadOlderMessages}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-[11px] font-semibold text-[#00A884] transition hover:bg-slate-100 disabled:opacity-50 dark:border-[#2A3942] dark:bg-[#182229] dark:text-[#25D366] dark:hover:bg-[#202C33]"
              >
                {loadingOlder && <Loader2 className="h-3 w-3 animate-spin" />}
                {loadingOlder ? 'Loading older messages...' : 'Load older messages to search further back'}
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
