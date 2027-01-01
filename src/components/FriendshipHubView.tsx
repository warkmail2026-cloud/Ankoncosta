import React, { useEffect, useState } from 'react';
import { Heart, Sparkles, X } from 'lucide-react';
import {
  DigitalGardenState,
  DigitalLetterRecord,
  FeatureFlagsConfig,
  FriendshipQuizItem,
  FriendshipRecord,
  ListenTogetherRoom,
  MessageBottleRecord,
  OurJourneyEntry,
  SharedGoalRecord,
  SpecialCountdownRecord,
  SurpriseGiftRecord,
  TimeCapsuleRecord,
} from '../types';
import { canUseFeature } from '../services/featureService';
import {
  DEFAULT_GARDEN_STATE,
  ensureFriendshipDoc,
  formatDurationSince,
  getPairId,
  subscribeCountdowns,
  subscribeDigitalGarden,
  subscribeDigitalLetters,
  subscribeFriendshipDoc,
  subscribeFriendshipQuizzes,
  subscribeListenTogetherRoom,
  subscribeMessageBottles,
  subscribeOurJourney,
  subscribeSharedGoals,
  subscribeSurpriseGifts,
  subscribeTimeCapsules,
} from '../services/friendshipHubService';
import { Avatar } from './Avatar';
import { TimeCapsulePanel } from './friendship/TimeCapsulePanel';
import { OurJourneyPanel, SpecialCountdownPanel } from './friendship/JourneyAndCountdownPanel';
import { DigitalGardenPanel } from './friendship/DigitalGardenAndPetPanel';
import {
  FriendshipQuizPanel,
  ListenTogetherPanel,
  SharedGoalsPanel,
} from './friendship/ListenAndQuizGoalsPanel';
import {
  DigitalLetterPanel,
  MessageBottlePanel,
  SurpriseGiftPanel,
} from './friendship/LettersGiftsBottlesPanel';

export type FriendshipSpaceTab =
  | 'overview'
  | 'timeCapsule'
  | 'ourJourney'
  | 'digitalGarden'
  | 'listenTogether'
  | 'specialCountdown'
  | 'friendshipQuiz'
  | 'sharedGoals'
  | 'digitalLetter'
  | 'surpriseGift'
  | 'messageInABottle';

interface FriendshipHubViewProps {
  isOpen: boolean;
  onClose: () => void;
  myUid: string;
  myName: string;
  peerUid: string;
  peerName: string;
  peerAvatarUrl?: string;
  peerAvatarColor?: string;
  peerOnline?: boolean;
  initialTab?: FriendshipSpaceTab;
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
}

const SPACE_META: Array<{
  id: Exclude<FriendshipSpaceTab, 'overview'>;
  flagKey: keyof FeatureFlagsConfig['friendship'];
  emoji: string;
  label: string;
  desc: string;
}> = [
  { id: 'timeCapsule', flagKey: 'timeCapsule', emoji: '💌', label: 'Time Capsule', desc: 'Lock notes & photos for future dates' },
  { id: 'ourJourney', flagKey: 'ourJourney', emoji: '❤️', label: 'Our Journey', desc: 'Timeline, duration & milestones' },
  { id: 'digitalGarden', flagKey: 'digitalGarden', emoji: '🌱', label: 'Digital Garden', desc: 'Plant, water & grow together' },
  { id: 'listenTogether', flagKey: 'listenTogether', emoji: '🎵', label: 'Listen Together', desc: 'Synced music listening room' },
  { id: 'specialCountdown', flagKey: 'specialCountdown', emoji: '⏳', label: 'Countdowns', desc: 'Birthdays, trips & anniversaries' },
  { id: 'friendshipQuiz', flagKey: 'friendshipQuiz', emoji: '🧩', label: 'Friendship Quiz', desc: 'Fun Q&A hidden until both answer' },
  { id: 'sharedGoals', flagKey: 'sharedGoals', emoji: '🎯', label: 'Shared Goals', desc: 'Bucket list & shared checklist' },
  { id: 'digitalLetter', flagKey: 'digitalLetter', emoji: '✉️', label: 'Digital Letter', desc: 'Custom envelopes & stationery' },
  { id: 'surpriseGift', flagKey: 'surpriseGift', emoji: '🎁', label: 'Surprise Gift', desc: 'Wrapped gifts & greeting cards' },
  { id: 'messageInABottle', flagKey: 'messageInBottle', emoji: '🍾', label: 'Message Bottle', desc: 'Drift surprise ocean notes' },
];

export const FriendshipHubView: React.FC<FriendshipHubViewProps> = ({
  isOpen,
  onClose,
  myUid,
  myName,
  peerUid,
  peerName,
  peerAvatarUrl,
  peerAvatarColor = '#25D366',
  peerOnline = false,
  initialTab = 'overview',
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
}) => {
  const pairId = getPairId(myUid, peerUid);
  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };

  const visibleSpaces = SPACE_META.filter((sp) =>
    canUseFeature(featureFlags, 'friendship', sp.flagKey, fCtx).visible
  );
  const gardenExtensionsEnabled = canUseFeature(
    featureFlags,
    'friendship',
    'gardenExtensions',
    fCtx
  ).allowed;

  const [activeTab, setActiveTab] = useState<FriendshipSpaceTab>(initialTab);
  const [friendship, setFriendship] = useState<FriendshipRecord | null>(null);
  const [capsules, setCapsules] = useState<TimeCapsuleRecord[]>([]);
  const [journey, setJourney] = useState<OurJourneyEntry[]>([]);
  const [garden, setGarden] = useState<DigitalGardenState>(() => DEFAULT_GARDEN_STATE(pairId));
  const [listenRoom, setListenRoom] = useState<ListenTogetherRoom | null>(null);
  const [countdowns, setCountdowns] = useState<SpecialCountdownRecord[]>([]);
  const [quizzes, setQuizzes] = useState<FriendshipQuizItem[]>([]);
  const [goals, setGoals] = useState<SharedGoalRecord[]>([]);
  const [letters, setLetters] = useState<DigitalLetterRecord[]>([]);
  const [gifts, setGifts] = useState<SurpriseGiftRecord[]>([]);
  const [bottles, setBottles] = useState<MessageBottleRecord[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen || !myUid || !peerUid) return;
    void ensureFriendshipDoc({ myUid, myName, peerUid, peerName }).catch(() => {});

    const unsubs = [
      subscribeFriendshipDoc(pairId, setFriendship),
      subscribeTimeCapsules(pairId, setCapsules),
      subscribeOurJourney(pairId, setJourney),
      subscribeDigitalGarden(pairId, setGarden),
      subscribeListenTogetherRoom(pairId, setListenRoom),
      subscribeCountdowns(pairId, setCountdowns),
      subscribeFriendshipQuizzes(pairId, setQuizzes),
      subscribeSharedGoals(pairId, setGoals),
      subscribeDigitalLetters(pairId, setLetters),
      subscribeSurpriseGifts(pairId, setGifts),
      subscribeMessageBottles(pairId, setBottles),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isOpen, myUid, myName, peerUid, peerName, pairId]);

  if (!isOpen) return null;

  const duration = formatDurationSince(friendship?.friendshipStartMs || Date.now());
  const readyCapsules = capsules.filter((c) => !c.openedAtMs && Date.now() >= c.openAtMs).length;
  const activeSpaceGate =
    activeTab !== 'overview'
      ? canUseFeature(
          featureFlags,
          'friendship',
          SPACE_META.find((s) => s.id === activeTab)?.flagKey || 'ourJourney',
          fCtx
        )
      : { allowed: true, reason: undefined };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-[92dvh] sm:h-[86dvh] bg-[#F6F8FA] dark:bg-[#0B141A] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] shadow-2xl flex flex-col overflow-hidden animate-sheet-up"
      >
        {/* Header */}
        <div className="bg-white dark:bg-[#202C33] border-b border-slate-200 dark:border-[#2A3942] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar
              name={peerName}
              src={peerAvatarUrl}
              color={peerAvatarColor}
              isOnline={peerOnline}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white truncate">
                  Friendship Space · {peerName}
                </h3>
                <Heart className="w-4 h-4 text-rose-500 fill-current shrink-0" />
              </div>
              <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                {duration.totalDays} days together · {visibleSpaces.length} interactive spaces
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Friendship Space"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-slate-500 dark:text-[#AEBAC1] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Space Tab Switcher */}
        <div className="bg-white/95 dark:bg-[#182229] border-b border-slate-200 dark:border-[#2A3942] px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'overview'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#AEBAC1]'
            }`}
          >
            ✨ Overview
          </button>
          {visibleSpaces.map((sp) => (
            <button
              key={sp.id}
              type="button"
              onClick={() => setActiveTab(sp.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                activeTab === sp.id
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#AEBAC1]'
              }`}
            >
              <span>{sp.emoji}</span>
              <span>{sp.label}</span>
              {sp.id === 'timeCapsule' && readyCapsules > 0 && (
                <span className="w-2 h-2 rounded-full bg-rose-500" />
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto ios-scroll custom-scrollbar p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]">
          {!activeSpaceGate.allowed ? (
            <div className="rounded-3xl bg-white dark:bg-[#182229] border border-amber-400/40 p-6 text-center space-y-2">
              <Sparkles className="w-7 h-7 text-amber-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Space Temporarily Unavailable
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                {activeSpaceGate.reason || 'This Friendship Space has been restricted by an administrator.'}
              </p>
            </div>
          ) : activeTab === 'overview' ? (
            <div className="space-y-4">
              <div className="rounded-3xl bg-gradient-to-br from-[#00A884]/20 via-[#0082FB]/10 to-rose-500/15 border border-[#25D366]/30 p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#00A884] dark:text-[#25D366]">
                  Friendship Profile · You &amp; {peerName}
                </p>
                <h4 className="text-xl font-display font-bold text-slate-900 dark:text-white mt-1">
                  {duration.label}
                </h4>
                <div className="grid grid-cols-3 gap-2 mt-4 text-center">
                  <div className="rounded-2xl bg-white/80 dark:bg-[#182229]/85 p-2.5">
                    <p className="text-lg font-bold text-slate-900 dark:text-white">{capsules.length}</p>
                    <p className="text-[11px] text-slate-500">Capsules</p>
                  </div>
                  <div className="rounded-2xl bg-white/80 dark:bg-[#182229]/85 p-2.5">
                    <p className="text-lg font-bold text-slate-900 dark:text-white">{journey.length}</p>
                    <p className="text-[11px] text-slate-500">Milestones</p>
                  </div>
                  <div className="rounded-2xl bg-white/80 dark:bg-[#182229]/85 p-2.5">
                    <p className="text-lg font-bold text-slate-900 dark:text-white">Lv.{garden.level}</p>
                    <p className="text-[11px] text-slate-500">Garden</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {visibleSpaces.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setActiveTab(sp.id)}
                    className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 text-left hover:border-[#25D366]/60 transition-all space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-2xl">{sp.emoji}</span>
                      {sp.id === 'timeCapsule' && readyCapsules > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                          {readyCapsules} Ready
                        </span>
                      )}
                    </div>
                    <h5 className="text-sm font-bold text-slate-900 dark:text-white">{sp.label}</h5>
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0] line-clamp-2">{sp.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : activeTab === 'timeCapsule' ? (
            <TimeCapsulePanel
              pairId={pairId}
              myUid={myUid}
              myName={myName}
              peerUid={peerUid}
              peerName={peerName}
              capsules={capsules}
            />
          ) : activeTab === 'ourJourney' ? (
            <OurJourneyPanel
              pairId={pairId}
              myUid={myUid}
              myName={myName}
              peerName={peerName}
              friendship={friendship}
              entries={journey}
            />
          ) : activeTab === 'digitalGarden' ? (
            <DigitalGardenPanel
              pairId={pairId}
              myUid={myUid}
              garden={garden}
              extensionsEnabled={gardenExtensionsEnabled}
            />
          ) : activeTab === 'listenTogether' ? (
            <ListenTogetherPanel pairId={pairId} myUid={myUid} myName={myName} room={listenRoom} />
          ) : activeTab === 'specialCountdown' ? (
            <SpecialCountdownPanel pairId={pairId} myUid={myUid} countdowns={countdowns} />
          ) : activeTab === 'friendshipQuiz' ? (
            <FriendshipQuizPanel
              pairId={pairId}
              myUid={myUid}
              myName={myName}
              peerName={peerName}
              quizzes={quizzes}
            />
          ) : activeTab === 'sharedGoals' ? (
            <SharedGoalsPanel pairId={pairId} myUid={myUid} goals={goals} />
          ) : activeTab === 'digitalLetter' ? (
            <DigitalLetterPanel
              pairId={pairId}
              myUid={myUid}
              myName={myName}
              peerName={peerName}
              letters={letters}
            />
          ) : activeTab === 'surpriseGift' ? (
            <SurpriseGiftPanel
              pairId={pairId}
              myUid={myUid}
              myName={myName}
              peerName={peerName}
              gifts={gifts}
            />
          ) : (
            <MessageBottlePanel
              pairId={pairId}
              myUid={myUid}
              myName={myName}
              bottles={bottles}
            />
          )}
        </div>
      </div>
    </div>
  );
};
