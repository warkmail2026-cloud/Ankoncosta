import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  ChevronRight,
  CreditCard,
  Flag,
  Headphones,
  Landmark,
  MessageSquarePlus,
  RefreshCw,
  ShieldAlert,
  Stethoscope,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AdminSectionId } from '../types';

export type PendingPriority = 'urgent' | 'high' | 'normal';

export interface AdminNotificationEntry {
  id: string;
  title: string;
  subtitle: string;
  userLabel: string;
  priority: PendingPriority;
  status: string;
  createdAtMs: number;
  targetSection: AdminSectionId;
  categoryId: string;
  source:
    | 'bank_deposit'
    | 'bank_transfer'
    | 'bank_card'
    | 'subscription_payment'
    | 'ai_report'
    | 'ai_appeal'
    | 'report'
    | 'support'
    | 'feedback'
    | 'doctor';
}

export const RedNotificationBadge: React.FC<{ count: number; className?: string }> = ({
  count,
  className = '',
}) => {
  if (!count || count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);
  return (
    <span
      className={`animate-badge-pop inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[10px] font-bold leading-none text-white shadow-sm tabular-nums ${className}`}
    >
      {label}
    </span>
  );
};

interface NexusAdminNotificationCenterProps {
  items: AdminNotificationEntry[];
  totalCount: number;
  loading?: boolean;
  onRefresh: () => void;
  onOpenTarget: (sectionId: AdminSectionId, categoryId: string) => void;
}

const SOUND_KEY = 'nx_admin_notif_sound_v1';
const SEEN_IDS_KEY = 'nx_admin_notif_seen_v1';

function loadSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string').slice(-400));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveSeenIds(ids: Set<string>): void {
  try {
    localStorage.setItem(SEEN_IDS_KEY, JSON.stringify(Array.from(ids).slice(-400)));
  } catch {
    // ignore storage errors
  }
}

function playSoftChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // ignore audio autoplay restrictions
  }
}

function getSourceIcon(source: AdminNotificationEntry['source']): React.ComponentType<{ className?: string }> {
  switch (source) {
    case 'bank_deposit':
    case 'bank_transfer':
    case 'bank_card':
      return Landmark;
    case 'subscription_payment':
      return CreditCard;
    case 'support':
      return Headphones;
    case 'feedback':
      return MessageSquarePlus;
    case 'doctor':
      return Stethoscope;
    case 'ai_report':
    case 'ai_appeal':
      return ShieldAlert;
    default:
      return Flag;
  }
}

function priorityStyle(p: PendingPriority): string {
  if (p === 'urgent') return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  if (p === 'high') return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
}

export const NexusAdminNotificationCenter: React.FC<NexusAdminNotificationCenterProps> = ({
  items,
  totalCount,
  loading = false,
  onRefresh,
  onOpenTarget,
}) => {
  const [open, setOpen] = useState(false);
  const [priorityFilter, setPriorityFilter] = useState<'all' | PendingPriority>('all');
  const [seenIds, setSeenIds] = useState<Set<string>>(() => loadSeenIds());
  const [sessionNewIds, setSessionNewIds] = useState<Set<string>>(() => new Set());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_KEY) !== '0';
    } catch {
      return true;
    }
  });

  const unseenItems = useMemo(
    () => items.filter((i) => !seenIds.has(i.id)),
    [items, seenIds]
  );
  const unseenCount = unseenItems.length;

  const prevCountRef = useRef<number>(unseenCount);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (soundEnabled && unseenCount > prevCountRef.current) {
      playSoftChime();
    }
    prevCountRef.current = unseenCount;
  }, [soundEnabled, unseenCount]);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  const markIdsSeen = (ids: string[]) => {
    if (ids.length === 0) return;
    setSeenIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of ids) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      if (!changed) return prev;
      saveSeenIds(next);
      return next;
    });
  };

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && items.length > 0) {
        // Remember which items were unseen for this viewing session, then mark all seen so count drops immediately
        setSessionNewIds(new Set(unseenItems.map((i) => i.id)));
        markIdsSeen(items.map((i) => i.id));
      }
      return next;
    });
  };

  const urgentCount = useMemo(() => items.filter((i) => i.priority === 'urgent').length, [items]);
  const highCount = useMemo(() => items.filter((i) => i.priority === 'high').length, [items]);

  const filtered = useMemo(() => {
    if (priorityFilter === 'all') return items;
    return items.filter((i) => i.priority === priorityFilter);
  }, [items, priorityFilter]);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={handleToggleOpen}
        aria-label={`Unseen Admin Alerts: ${unseenCount} (${totalCount} pending)`}
        className={`relative flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
          unseenCount > 0
            ? 'border-rose-500/40 bg-rose-500/10 text-[#E9EDEF] hover:bg-rose-500/20'
            : 'border-[#22303A] bg-[#19252C] text-[#AEBAC1] hover:text-[#E9EDEF]'
        }`}
      >
        <Bell className="h-4 w-4" />
        {unseenCount > 0 && (
          <RedNotificationBadge
            count={unseenCount}
            className="absolute -right-1.5 -top-1.5 ring-2 ring-[#111B21]"
          />
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-[1320] flex max-h-[76vh] flex-col rounded-2xl border border-[#2A3942] bg-[#111B21] shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-[390px]">
          <div className="flex items-center justify-between border-b border-[#2A3942] px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Admin Notifications</h3>
              <p className="text-[11px] text-[#8696A0]">
                {totalCount === 0
                  ? 'All clear — nothing awaiting approval'
                  : `${unseenCount} unseen · ${totalCount} pending (${urgentCount} urgent · ${highCount} high)`}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    markIdsSeen(items.map((i) => i.id));
                    setSessionNewIds(new Set());
                  }}
                  title="Mark all seen"
                  className="rounded-lg p-1.5 text-[#25D366] hover:bg-[#202C33]"
                >
                  <CheckCheck className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={toggleSound}
                title={soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
                className="rounded-lg p-1.5 text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF]"
              >
                {soundEnabled ? <Volume2 className="h-4 w-4 text-[#25D366]" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                title="Refresh pending requests"
                className="rounded-lg p-1.5 text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF]"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="rounded-lg p-1.5 text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex gap-1.5 border-b border-[#2A3942] px-3 py-2 text-[11px]">
            {(['all', 'urgent', 'high', 'normal'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriorityFilter(p)}
                className={`rounded-lg px-2.5 py-1 font-semibold capitalize transition-colors ${
                  priorityFilter === p
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#0B141A] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {filtered.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-[#8696A0]">
                <AlertTriangle className="mx-auto mb-2 h-6 w-6 opacity-40" />
                No pending requests in this view.
              </div>
            ) : (
              filtered.map((item) => {
                const Icon = getSourceIcon(item.source);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      markIdsSeen([item.id]);
                      setSessionNewIds((prev) => {
                        const next = new Set(prev);
                        next.delete(item.id);
                        return next;
                      });
                      setOpen(false);
                      onOpenTarget(item.targetSection, item.categoryId);
                    }}
                    className={`flex w-full items-start gap-3 rounded-xl border p-2.5 text-left transition-colors hover:bg-[#202C33] ${
                      sessionNewIds.has(item.id)
                        ? 'border-[#25D366]/50 bg-[#25D366]/10'
                        : item.priority === 'urgent'
                          ? 'border-rose-500/35 bg-rose-500/5'
                          : 'border-[#22303A] bg-[#0B141A]'
                    }`}
                  >
                    <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#202C33] text-[#25D366]">
                      <Icon className="h-4 w-4" />
                      {sessionNewIds.has(item.id) && (
                        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#25D366] ring-2 ring-[#111B21]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-[#E9EDEF]">
                          {item.title}
                        </span>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${priorityStyle(
                            item.priority
                          )}`}
                        >
                          {item.priority}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#AEBAC1]">
                        {item.subtitle}
                      </p>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-[#667781]">
                        <span className="truncate">{item.userLabel}</span>
                        <span>{new Date(item.createdAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-[#667781]" />
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-[#2A3942] px-4 py-2 text-[10px] text-[#8696A0]">
            Badge count decreases as soon as notifications are seen. Pending items stay listed here until resolved.
          </div>
        </div>
      )}
    </div>
  );
};
