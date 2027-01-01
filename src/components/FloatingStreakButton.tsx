import React, { useEffect, useRef, useState } from 'react';
import { Award, Flame, HeartCrack, Sparkles, X } from 'lucide-react';
import type { ChatStreakRecord, StreakConfig, UserStreakPrefs } from '../types';
import {
  acknowledgeBrokenStreak,
  getDhakaDateKeyClient,
  isBrokenStreakDismissedLocally,
  markBrokenStreakDismissedLocally,
  STREAK_EVENT_BROKEN,
  STREAK_EVENT_MILESTONE,
} from '../services/streakService';

interface FloatingStreakButtonProps {
  uid: string;
  config: StreakConfig;
  streaks: ChatStreakRecord[];
  prefs: UserStreakPrefs;
  activeChatId: string | null;
  onUpdatePrefs: (next: UserStreakPrefs) => void;
  onOpenDetails: (preferredChatId?: string) => void;
}

/**
 * Event-driven streak milestone celebration & broken-streak reset dialogs.
 * The global floating 🔥 overlay button has been permanently removed so it can
 * never overlap headers, logos, profile areas, or controls; the compact 🔥 badge
 * now lives strictly inside normal document flow in Profile / Contact Info.
 */
export const FloatingStreakButton: React.FC<FloatingStreakButtonProps> = ({
  uid,
  config,
  streaks,
  onOpenDetails,
}) => {
  const [milestoneBanner, setMilestoneBanner] = useState<{
    days: number;
    title: string;
    rewardText: string;
    partnerName: string;
    chatId: string;
  } | null>(null);

  const [brokenBanner, setBrokenBanner] = useState<{
    chatId: string;
    partnerName: string;
    previousDays: number;
    dateKey: string;
  } | null>(null);
  const dismissedKeysRef = useRef<Set<string>>(new Set());

  const todayKey = getDhakaDateKeyClient(undefined, config.gracePeriodMinutes);

  useEffect(() => {
    const onMilestone = (ev: Event) => {
      const detail = (ev as CustomEvent<{ streak?: ChatStreakRecord; milestoneDays?: number }>).detail;
      if (!detail?.streak || !detail.milestoneDays) return;
      const mCfg = config.milestones.find((m) => m.days === detail.milestoneDays);
      const otherUid = detail.streak.userAId === uid ? detail.streak.userBId : detail.streak.userAId;
      setMilestoneBanner({
        days: detail.milestoneDays,
        title: mCfg?.title || `${detail.milestoneDays}-Day Milestone`,
        rewardText: mCfg?.rewardText || 'Streak Badge Unlocked',
        partnerName: detail.streak.participantNames?.[otherUid] || 'Friend',
        chatId: detail.streak.chatId,
      });
    };

    const onBroken = (ev: Event) => {
      const detail = (ev as CustomEvent<{ streak?: ChatStreakRecord }>).detail;
      if (!detail?.streak || !detail.streak.brokenFromStreak) return;
      const dateKey = detail.streak.brokenAtDateKey || todayKey;
      const memKey = `${detail.streak.chatId}::${dateKey}`;
      if (
        dismissedKeysRef.current.has(memKey) ||
        isBrokenStreakDismissedLocally(uid, detail.streak.chatId, dateKey) ||
        detail.streak.brokenAckBy?.[uid] === dateKey
      ) {
        return;
      }
      const otherUid = detail.streak.userAId === uid ? detail.streak.userBId : detail.streak.userAId;
      setBrokenBanner({
        chatId: detail.streak.chatId,
        partnerName: detail.streak.participantNames?.[otherUid] || 'Friend',
        previousDays: detail.streak.brokenFromStreak,
        dateKey,
      });
    };

    window.addEventListener(STREAK_EVENT_MILESTONE, onMilestone);
    window.addEventListener(STREAK_EVENT_BROKEN, onBroken);
    return () => {
      window.removeEventListener(STREAK_EVENT_MILESTONE, onMilestone);
      window.removeEventListener(STREAK_EVENT_BROKEN, onBroken);
    };
  }, [config.milestones, todayKey, uid]);

  useEffect(() => {
    if (brokenBanner || streaks.length === 0) return;
    const unack = streaks.find((s) => {
      if (s.status !== 'broken' || !(s.brokenFromStreak > 0)) return false;
      const dateKey = s.brokenAtDateKey || todayKey;
      const memKey = `${s.chatId}::${dateKey}`;
      if (dismissedKeysRef.current.has(memKey)) return false;
      if (isBrokenStreakDismissedLocally(uid, s.chatId, dateKey)) return false;
      if (s.brokenAckBy?.[uid] === dateKey) return false;
      return true;
    });
    if (unack) {
      const otherUid = unack.userAId === uid ? unack.userBId : unack.userAId;
      setBrokenBanner({
        chatId: unack.chatId,
        partnerName: unack.participantNames?.[otherUid] || 'Friend',
        previousDays: unack.brokenFromStreak,
        dateKey: unack.brokenAtDateKey || todayKey,
      });
    }
  }, [brokenBanner, streaks, todayKey, uid]);

  const dismissBroken = async () => {
    if (!brokenBanner) return;
    const target = brokenBanner;
    const memKey = `${target.chatId}::${target.dateKey}`;
    dismissedKeysRef.current.add(memKey);
    markBrokenStreakDismissedLocally(uid, target.chatId, target.dateKey);
    setBrokenBanner(null);
    await acknowledgeBrokenStreak(target.chatId, target.dateKey, uid);
  };

  if (!config.enabled) {
    return null;
  }

  return (
    <>
      {milestoneBanner && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[1460] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        >
          <div className="nx-streak-milestone-pop relative w-full max-w-sm rounded-3xl border border-amber-400/50 bg-[#111B21] p-6 text-center shadow-2xl overflow-hidden">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,138,0,0.28),transparent_65%)]" />
            <button
              type="button"
              onClick={() => setMilestoneBanner(null)}
              aria-label="Close celebration"
              className="absolute top-4 right-4 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="relative mx-auto w-20 h-20 rounded-full bg-gradient-to-tr from-orange-600 via-amber-500 to-yellow-300 flex items-center justify-center shadow-lg shadow-orange-500/40 mb-4 nx-streak-flame-flicker">
              <Flame className="w-10 h-10 text-white" />
            </div>

            <div className="relative inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 mb-1">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Streak Milestone Unlocked</span>
            </div>

            <h3 className="relative text-2xl font-display font-bold text-white tabular-nums">
              {milestoneBanner.days} Days With {milestoneBanner.partnerName}
            </h3>
            <p className="relative text-sm text-slate-300 mt-1.5">{milestoneBanner.title}</p>

            <div className="relative mt-4 py-2.5 px-4 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center gap-2 text-xs font-semibold text-amber-200">
              <Award className="w-4 h-4 text-amber-300 shrink-0" />
              <span>{milestoneBanner.rewardText}</span>
            </div>

            <div className="relative mt-5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const cid = milestoneBanner.chatId;
                  setMilestoneBanner(null);
                  onOpenDetails(cid);
                }}
                className="flex-1 h-11 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-semibold text-sm hover:brightness-110 transition-all"
              >
                View Streak Details
              </button>
            </div>
          </div>
        </div>
      )}

      {brokenBanner && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[1440] w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-rose-500/40 bg-[#14191F]/95 p-4 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0 nx-streak-broken-ember">
              <HeartCrack className="w-5 h-5 text-rose-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold text-white">
                  {brokenBanner.previousDays}-day streak ended
                </div>
                <button
                  type="button"
                  onClick={() => void dismissBroken()}
                  aria-label="Close streak alert"
                  className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                Your {brokenBanner.previousDays}-day streak with {brokenBanner.partnerName} reset after a missed Asia/Dhaka day. Send a message today to ignite a fresh streak!
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const cid = brokenBanner.chatId;
                    void dismissBroken();
                    onOpenDetails(cid);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-orange-500/20 border border-orange-400/40 text-xs font-semibold text-orange-200 hover:bg-orange-500/30"
                >
                  Open Streak
                </button>
                <button
                  type="button"
                  onClick={() => void dismissBroken()}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
