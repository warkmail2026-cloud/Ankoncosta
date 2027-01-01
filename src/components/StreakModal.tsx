import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarDays,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Globe,
  MessageCircle,
  RotateCcw,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  ChatStreakRecord,
  Conversation,
  StreakConfig,
  StreakLeaderboardEntry,
  UserStreakPrefs,
} from '../types';
import {
  fetchStreakLeaderboard,
  getDhakaCountdownText,
  getDhakaDateKeyClient,
  saveUserStreakPrefs,
} from '../services/streakService';

interface StreakModalProps {
  isOpen: boolean;
  onClose: () => void;
  uid: string;
  myName: string;
  myAvatar: string;
  config: StreakConfig;
  streaks: ChatStreakRecord[];
  conversations: Conversation[];
  initialChatId?: string;
  prefs: UserStreakPrefs;
  onUpdatePrefs: (next: UserStreakPrefs) => void;
  onOpenChat: (chatId: string) => void;
}

function getPreviousDateKeyClient(dateKey: string, daysBack: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) - daysBack * 86400000);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export const StreakModal: React.FC<StreakModalProps> = ({
  isOpen,
  onClose,
  uid,
  myName,
  config,
  streaks,
  conversations,
  initialChatId,
  prefs,
  onUpdatePrefs,
  onOpenChat,
}) => {
  const [mainTab, setMainTab] = useState<'details' | 'leaderboard'>('details');
  const [leaderboardScope, setLeaderboardScope] = useState<'friends' | 'global'>('friends');
  const [selectedChatId, setSelectedChatId] = useState<string>('');
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [friendsBoard, setFriendsBoard] = useState<StreakLeaderboardEntry[]>([]);
  const [globalBoard, setGlobalBoard] = useState<StreakLeaderboardEntry[]>([]);
  const [myGlobalRank, setMyGlobalRank] = useState<number | null>(null);
  const [replayMilestone, setReplayMilestone] = useState<number | null>(null);

  const todayKey = getDhakaDateKeyClient(undefined, config.gracePeriodMinutes);
  const countdownText = getDhakaCountdownText();

  // Select default streak/chat when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setMainTab('details');
    if (initialChatId && streaks.some((s) => s.chatId === initialChatId)) {
      setSelectedChatId(initialChatId);
    } else if (streaks.length > 0) {
      setSelectedChatId(streaks[0].chatId);
    } else {
      const firstPrivate = conversations.find((c) => !c.isGroup && c.peerUid);
      setSelectedChatId(firstPrivate?.id || '');
    }
  }, [conversations, initialChatId, isOpen, streaks]);

  // Load Friends & Global leaderboard when tab opens
  useEffect(() => {
    if (!isOpen || mainTab !== 'leaderboard' || !config.leaderboardEnabled) return;
    let active = true;
    setLeaderboardLoading(true);
    const friendUids = Array.from(
      new Set(
        conversations
          .filter((c) => !c.isGroup && c.peerUid)
          .map((c) => c.peerUid!)
      )
    );
    void fetchStreakLeaderboard(friendUids)
      .then((res) => {
        if (!active) return;
        setFriendsBoard(res.friends);
        setGlobalBoard(res.global);
        setMyGlobalRank(res.myRank);
      })
      .finally(() => {
        if (active) setLeaderboardLoading(false);
      });
    return () => {
      active = false;
    };
  }, [config.leaderboardEnabled, conversations, isOpen, mainTab]);

  const activeRecord = useMemo(() => {
    return streaks.find((s) => s.chatId === selectedChatId) || streaks[0] || null;
  }, [selectedChatId, streaks]);

  // Resolve friend display info from streak record + live conversations fallback
  const partnerInfo = useMemo(() => {
    if (!activeRecord) {
      const conv = conversations.find((c) => c.id === selectedChatId && !c.isGroup);
      return {
        uid: conv?.peerUid || '',
        name: conv?.name || 'Select a Friend',
        avatarUrl: conv?.avatar || '',
        avatarColor: conv?.avatarColor || '#FF7A18',
      };
    }
    const otherUid = activeRecord.userAId === uid ? activeRecord.userBId : activeRecord.userAId;
    const conv = conversations.find((c) => c.id === activeRecord.chatId || c.peerUid === otherUid);
    return {
      uid: otherUid,
      name: conv?.name || activeRecord.participantNames?.[otherUid] || 'Friend',
      avatarUrl: conv?.avatar || activeRecord.participantAvatars?.[otherUid] || '',
      avatarColor: conv?.avatarColor || '#FF7A18',
    };
  }, [activeRecord, conversations, selectedChatId, uid]);

  const reqPerDay = Math.max(1, config.minMessagesPerUserPerDay || 1);
  const myTodayCount = activeRecord ? Number(activeRecord.todayCounts?.[uid] || 0) : 0;
  const friendTodayCount = activeRecord && partnerInfo.uid ? Number(activeRecord.todayCounts?.[partnerInfo.uid] || 0) : 0;
  const myDoneToday = myTodayCount >= reqPerDay;
  const friendDoneToday = friendTodayCount >= reqPerDay;
  const currentStreak = activeRecord?.currentStreak || 0;
  const longestStreak = activeRecord?.longestStreak || 0;

  // 14-day Dhaka calendar strip
  const calendarDays = useMemo(() => {
    const out: Array<{
      dateKey: string;
      dayNum: string;
      weekday: string;
      completed: boolean;
      partial: boolean;
      isToday: boolean;
    }> = [];
    for (let i = 13; i >= 0; i -= 1) {
      const dk = getPreviousDateKeyClient(todayKey, i);
      const entry = activeRecord?.recentDays?.[dk];
      const dt = new Date(`${dk}T12:00:00Z`);
      const hasPartial = Boolean(entry && !entry.completed && ((entry.countA || 0) > 0 || (entry.countB || 0) > 0));
      out.push({
        dateKey: dk,
        dayNum: dk.slice(-2),
        weekday: dt.toLocaleDateString('en-US', { weekday: 'narrow', timeZone: 'UTC' }),
        completed: Boolean(entry?.completed),
        partial: hasPartial,
        isToday: i === 0,
      });
    }
    return out;
  }, [activeRecord?.recentDays, todayKey]);

  const achievements = useMemo(() => {
    const totalDays = streaks.reduce((acc, s) => acc + Number(s.totalMutualDays || 0), 0);
    const maxEver = streaks.reduce((acc, s) => Math.max(acc, s.longestStreak || 0), 0);
    const activeFriendsCount = streaks.filter((s) => s.currentStreak > 0).length;
    return [
      { id: 'first', title: 'First Spark', desc: 'Complete 1st mutual streak day', unlocked: maxEver >= 1 },
      { id: 'm7', title: '7-Day Spark', desc: 'Reach a 7-day mutual streak', unlocked: maxEver >= 7 },
      { id: 'm30', title: '30-Day Blaze', desc: 'Reach a 30-day mutual streak', unlocked: maxEver >= 30 },
      { id: 'm50', title: '50-Day Supernova', desc: 'Reach a 50-day mutual streak', unlocked: maxEver >= 50 },
      { id: 'm100', title: 'Century Flame', desc: 'Reach 100 consecutive days', unlocked: maxEver >= 100 },
      { id: 'm365', title: 'Eternal Legend', desc: 'Hold a full 365-day year streak', unlocked: maxEver >= 365 },
      { id: 'multi', title: 'Social Fire', desc: 'Keep 3+ active friend streaks', unlocked: activeFriendsCount >= 3 || totalDays >= 30 },
    ];
  }, [streaks]);

  const handleResetFloatingPosition = () => {
    const nextPrefs: UserStreakPrefs = {
      ...prefs,
      floatingPosX: 0.88,
      floatingPosY: 0.72,
      hiddenFloating: false,
      updatedAtMs: Date.now(),
    };
    onUpdatePrefs(nextPrefs);
    void saveUserStreakPrefs(uid, nextPrefs).then(onUpdatePrefs);
  };

  if (!isOpen) return null;

  const visibleBoard = leaderboardScope === 'friends' ? friendsBoard : globalBoard;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chat Streaks"
      className="fixed inset-0 z-[1430] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0B141A] border border-[#22303A] text-slate-100 shadow-2xl overflow-hidden">
        {/* Top Bar */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-[#1E2B34] flex items-center justify-between gap-4 bg-[#111B21]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-orange-600 to-amber-400 flex items-center justify-center shadow-md shadow-orange-500/25 shrink-0">
              <Flame className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base text-white truncate">Chat Streaks</h2>
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <span>Asia/Dhaka</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{countdownText}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close streaks"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-[#2A3942] flex items-center justify-center text-slate-300 hover:text-white hover:bg-[#1E2B34]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Segmented Control */}
        <div className="shrink-0 px-5 pt-3 pb-2 bg-[#0B141A]">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#111B21] border border-[#1E2B34]">
            <button
              type="button"
              onClick={() => setMainTab('details')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                mainTab === 'details'
                  ? 'bg-[#202C33] text-amber-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Flame className="w-4 h-4" />
              <span>Streak Details</span>
            </button>
            <button
              type="button"
              onClick={() => setMainTab('leaderboard')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                mainTab === 'leaderboard'
                  ? 'bg-[#202C33] text-amber-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Trophy className="w-4 h-4" />
              <span>Leaderboard</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto ios-scroll px-5 pb-6 space-y-5">
          {mainTab === 'details' ? (
            <>
              {/* Friend Selector when multiple streaks exist */}
              {streaks.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1 pb-1">
                  {streaks.map((st) => {
                    const otherId = st.userAId === uid ? st.userBId : st.userAId;
                    const convMatch = conversations.find((c) => c.id === st.chatId || c.peerUid === otherId);
                    const labelName = convMatch?.name || st.participantNames?.[otherId] || 'Friend';
                    const isSelected = activeRecord?.chatId === st.chatId;
                    return (
                      <button
                        key={st.chatId}
                        type="button"
                        onClick={() => setSelectedChatId(st.chatId)}
                        className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium flex items-center gap-2 shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-orange-500/15 border-orange-400/60 text-amber-200'
                            : 'bg-[#111B21] border-[#1E2B34] text-slate-300 hover:border-[#2E414E]'
                        }`}
                      >
                        <span className="truncate max-w-[120px]">{labelName}</span>
                        <span className="font-mono tabular-nums font-bold text-orange-400">
                          {st.currentStreak}d
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Hero Mutual Streak Summary */}
              <div className="relative rounded-2xl border border-[#24323C] bg-gradient-to-br from-[#171B20] via-[#121A20] to-[#1D130E] p-5 overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="relative shrink-0">
                      {partnerInfo.avatarUrl ? (
                        <img
                          src={partnerInfo.avatarUrl}
                          alt={partnerInfo.name}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-2xl object-cover border border-orange-400/50"
                        />
                      ) : (
                        <div
                          style={{ backgroundColor: partnerInfo.avatarColor }}
                          className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl border border-white/15"
                        >
                          {partnerInfo.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-xl bg-gradient-to-tr from-orange-600 to-amber-400 flex items-center justify-center shadow-lg">
                        <Flame className="w-4 h-4 text-white" />
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="text-xs text-slate-400">Mutual Streak With</div>
                      <h3 className="font-display font-bold text-lg text-white truncate">
                        {partnerInfo.name}
                      </h3>
                      <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5 tabular-nums">
                        <span>Longest: {longestStreak} days</span>
                        <span aria-hidden="true">·</span>
                        <span>Mutual Days: {activeRecord?.totalMutualDays || 0}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 sm:text-right">
                    <div>
                      <div className="text-4xl font-display font-bold tabular-nums text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-orange-400 to-rose-400">
                        {currentStreak}
                      </div>
                      <div className="text-xs text-slate-400">
                        {currentStreak === 1 ? 'Consecutive Day' : 'Consecutive Days'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Today's Mutual Requirement Status */}
                <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0B141A]/75 border border-[#22303A]">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        You ({myName || 'Me'})
                      </div>
                      <div className="text-xs text-slate-400 tabular-nums">
                        {myTodayCount} / {reqPerDay} msg today
                      </div>
                    </div>
                    {myDoneToday ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <Clock className="w-5 h-5 text-amber-400 shrink-0" />
                    )}
                  </div>

                  <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0B141A]/75 border border-[#22303A]">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {partnerInfo.name}
                      </div>
                      <div className="text-xs text-slate-400 tabular-nums">
                        {friendTodayCount} / {reqPerDay} msg today
                      </div>
                    </div>
                    {friendDoneToday ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <Clock className="w-5 h-5 text-amber-400 shrink-0" />
                    )}
                  </div>
                </div>

                {partnerInfo.uid && (
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <div className="text-xs text-slate-300">
                      {myDoneToday && friendDoneToday
                        ? 'Today is locked in! See you tomorrow in Asia/Dhaka time.'
                        : !myDoneToday
                          ? `Send ${reqPerDay - myTodayCount} more message today to keep your side active.`
                          : `Waiting for ${partnerInfo.name} to message back today.`}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetChat = activeRecord?.chatId || selectedChatId;
                        onClose();
                        if (targetChat) onOpenChat(targetChat);
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 shrink-0 hover:brightness-110 transition-all"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Chat Now</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Empty guidance if user has no active streaks yet */}
              {!activeRecord && (
                <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-4 text-xs text-slate-300 leading-relaxed">
                  Exchange at least {reqPerDay} message each in a 1-on-1 chat within the same Asia/Dhaka day to ignite your first mutual streak!
                </div>
              )}

              {/* Daily Messaging Activity (14 Days) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <CalendarDays className="w-4 h-4 text-amber-400" />
                    <span>Daily Messaging Activity</span>
                  </div>
                  <span className="text-xs text-slate-400">Last 14 Days · BST</span>
                </div>
                <div className="grid grid-cols-7 gap-2">
                  {calendarDays.map((day) => (
                    <div
                      key={day.dateKey}
                      className={`py-2 px-1 rounded-xl border text-center transition-colors ${
                        day.completed
                          ? 'bg-orange-500/15 border-orange-400/50 text-amber-200'
                          : day.partial
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                            : day.isToday
                              ? 'bg-[#17232B] border-slate-500/50 text-slate-200'
                              : 'bg-[#111B21] border-[#1E2B34] text-slate-500'
                      }`}
                    >
                      <div className="text-[10px] font-medium opacity-80">{day.weekday}</div>
                      <div className="text-xs font-mono tabular-nums font-bold mt-0.5">
                        {day.dayNum}
                      </div>
                      <div className="mt-1 flex justify-center">
                        {day.completed ? (
                          <Flame className="w-3.5 h-3.5 text-orange-400" />
                        ) : day.partial ? (
                          <Clock className="w-3 h-3 text-amber-400" />
                        ) : (
                          <span className="text-[10px]">–</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Streak Milestones (7, 30, 50, 100, 365 Days) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>Streak Milestones</span>
                  </div>
                  <span className="text-xs text-slate-400 tabular-nums">
                    {config.milestones.filter((m) => m.enabled && longestStreak >= m.days).length} / {config.milestones.filter((m) => m.enabled).length} Unlocked
                  </span>
                </div>

                <div className="space-y-2">
                  {config.milestones
                    .filter((m) => m.enabled)
                    .map((milestone) => {
                      const unlocked = longestStreak >= milestone.days || Boolean(activeRecord?.milestonesReached?.includes(milestone.days));
                      const pct = Math.min(100, Math.round((Math.max(currentStreak, longestStreak) / milestone.days) * 100));
                      return (
                        <div
                          key={milestone.days}
                          className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                            unlocked
                              ? 'bg-orange-500/10 border-orange-400/45'
                              : 'bg-[#111B21] border-[#1E2B34]'
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <div className="text-sm font-semibold text-white truncate">
                                {milestone.days} Days — {milestone.title}
                              </div>
                              <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                                {pct}%
                              </span>
                            </div>
                            <div className="text-xs text-slate-400 mt-0.5 truncate">
                              Reward: {milestone.rewardText}
                            </div>
                            <div className="mt-2 h-1.5 w-full rounded-full bg-[#1C2A33] overflow-hidden">
                              <div
                                style={{ width: `${pct}%` }}
                                className={`h-full rounded-full transition-all duration-300 ${
                                  unlocked ? 'bg-gradient-to-r from-orange-500 to-amber-300' : 'bg-slate-500'
                                }`}
                              />
                            </div>
                          </div>

                          {unlocked && (
                            <button
                              type="button"
                              onClick={() => setReplayMilestone(milestone.days)}
                              className="min-h-[36px] px-3 rounded-xl bg-amber-500/20 border border-amber-400/40 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 shrink-0"
                            >
                              Celebrate
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Achievements */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Award className="w-4 h-4 text-amber-400" />
                  <span>Streak Achievements</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {achievements.map((ach) => (
                    <div
                      key={ach.id}
                      className={`rounded-2xl border p-3 ${
                        ach.unlocked
                          ? 'bg-[#17222B] border-amber-400/40 text-white'
                          : 'bg-[#111B21]/60 border-[#1E2B34] text-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <Award className={`w-4 h-4 ${ach.unlocked ? 'text-amber-400' : 'text-slate-600'}`} />
                        <span className="text-[11px] font-medium">
                          {ach.unlocked ? 'Earned' : 'Locked'}
                        </span>
                      </div>
                      <div className="text-xs font-semibold mt-2 truncate">{ach.title}</div>
                      <div className="text-[11px] opacity-80 mt-0.5 leading-snug">{ach.desc}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            /* LEADERBOARD TAB */
            <div className="space-y-4">
              {!config.leaderboardEnabled ? (
                <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-6 text-center text-sm text-slate-400">
                  Streak Leaderboard is currently disabled by the Administrator.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-[#111B21] border border-[#1E2B34]">
                      <button
                        type="button"
                        onClick={() => setLeaderboardScope('friends')}
                        className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                          leaderboardScope === 'friends'
                            ? 'bg-[#202C33] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>Friends</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeaderboardScope('global')}
                        className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                          leaderboardScope === 'global'
                            ? 'bg-[#202C33] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Global</span>
                      </button>
                    </div>

                    {myGlobalRank && (
                      <div className="text-xs text-amber-300 font-medium tabular-nums">
                        Your Global Rank: #{myGlobalRank}
                      </div>
                    )}
                  </div>

                  {leaderboardLoading ? (
                    <div className="space-y-2.5">
                      {[1, 2, 3, 4].map((idx) => (
                        <div
                          key={idx}
                          className="h-16 rounded-2xl bg-[#111B21] border border-[#1E2B34] animate-pulse"
                        />
                      ))}
                    </div>
                  ) : visibleBoard.length === 0 ? (
                    <div className="rounded-2xl border border-[#22303A] bg-[#111B21] p-6 text-center space-y-2">
                      <Trophy className="w-8 h-8 text-amber-400/70 mx-auto" />
                      <div className="text-sm font-semibold text-white">No Ranked Streaks Yet</div>
                      <p className="text-xs text-slate-400">
                        Start a mutual daily chat streak with your friends to claim Rank #1!
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {visibleBoard.map((entry, idx) => {
                        const rank = entry.rank || idx + 1;
                        const isMe = entry.uid === uid;
                        return (
                          <div
                            key={entry.uid}
                            className={`rounded-2xl border px-3.5 py-3 flex items-center justify-between gap-3 ${
                              isMe
                                ? 'bg-orange-500/10 border-orange-400/50'
                                : 'bg-[#111B21] border-[#1E2B34]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono text-xs font-bold tabular-nums shrink-0 ${
                                  rank === 1
                                    ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                                    : rank === 2
                                      ? 'bg-slate-300/15 text-slate-200 border border-slate-400/30'
                                      : rank === 3
                                        ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                                        : 'bg-[#17232B] text-slate-400'
                                }`}
                              >
                                {rank === 1 ? <Crown className="w-4 h-4" /> : `#${rank}`}
                              </div>

                              {entry.avatarUrl ? (
                                <img
                                  src={entry.avatarUrl}
                                  alt={entry.displayName}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-xl object-cover shrink-0 border border-white/10"
                                />
                              ) : (
                                <div
                                  style={{ backgroundColor: entry.avatarColor || '#FF7A18' }}
                                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0"
                                >
                                  {entry.displayName.charAt(0).toUpperCase()}
                                </div>
                              )}

                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-white truncate">
                                  {entry.displayName} {isMe ? '(You)' : ''}
                                </div>
                                <div className="text-xs text-slate-400 flex items-center gap-1.5 truncate tabular-nums">
                                  <span>Best: {entry.longestStreak}d</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{entry.achievements.length} badges</span>
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="flex items-center justify-end gap-1 font-display font-bold text-base tabular-nums text-orange-300">
                                <Flame className="w-4 h-4 text-orange-400" />
                                <span>{entry.activeMaxStreak}</span>
                              </div>
                              <div className="text-[11px] text-slate-400 tabular-nums">
                                {entry.totalStreakDays} total days
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Milestone Celebration Replay Overlay */}
      {replayMilestone !== null && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[1480] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setReplayMilestone(null)}
        >
          <div className="nx-streak-milestone-pop w-full max-w-xs rounded-3xl border border-amber-400/50 bg-[#111B21] p-6 text-center shadow-2xl">
            <div className="mx-auto w-16 h-16 rounded-full bg-gradient-to-tr from-orange-600 to-amber-400 flex items-center justify-center mb-3 nx-streak-flame-flicker">
              <Flame className="w-8 h-8 text-white" />
            </div>
            <div className="text-2xl font-display font-bold text-white tabular-nums">
              {replayMilestone} Days
            </div>
            <p className="text-xs text-amber-200 mt-1">
              {config.milestones.find((m) => m.days === replayMilestone)?.rewardText || 'Streak Milestone'}
            </p>
            <button
              type="button"
              onClick={() => setReplayMilestone(null)}
              className="mt-4 w-full h-10 rounded-xl bg-amber-500 text-slate-950 font-semibold text-xs"
            >
              Awesome!
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
