import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, Sparkles, X } from 'lucide-react';
import {
  Conversation,
  EXPANSION_FEATURE_META,
  ExpansionConfig,
  ExpansionFeatureKey,
  ExpansionTabId,
  ExpansionThemeStoreItem,
  PollData,
} from '../../types';
import { isExpansionFeatureActive } from '../../services/expansionService';
import { Avatar3DStudio } from './Avatar3DStudio';
import {
  LiveMemoryFrameSection,
  MemoryMapSection,
  YearInReviewSection,
} from './MemoryMapAndFrames';
import { AchievementsAndChallengesSection, MiniGamesSection } from './MiniGamesArena';
import {
  DigitalMuseumSection,
  ExpressiveExtrasSection,
  PollCreatorSection,
  SharedNotesSection,
  SharedPlaylistSection,
  TogetherCalendarSection,
} from './CreativeSpaces';
import { StickerMakerStudio } from './StickerMakerStudio';
import {
  AiVoiceAssistantSection,
  ChatThemeStoreSection,
  HologramMessagesSection,
  MessageSchedulerQuickSection,
  PersonalAiSummarySection,
  SmartTranslatorSection,
  VoiceTranscriberSection,
} from './ExpansionAiTools';

interface ExpansionHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: ExpansionTabId;
  uid: string;
  userName: string;
  userAvatar?: string;
  conversations: Conversation[];
  activeChatId?: string | null;
  initialPeerUid?: string;
  initialPeerName?: string;
  expansionConfig: ExpansionConfig;
  activeThemeId?: string;
  onApplyTheme: (item: ExpansionThemeStoreItem) => Promise<void> | void;
  onSendStickerToChat?: (dataUrl: string, label: string) => Promise<void>;
  onSendPollToChat?: (chatId: string, poll: PollData) => Promise<void>;
  onOpenFullGamesHub?: () => void;
}

type CategoryFilter = 'all' | 'social' | 'memories' | 'ai' | 'creative';

export const ExpansionHubModal: React.FC<ExpansionHubModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'hub',
  uid,
  userName,
  userAvatar,
  conversations,
  activeChatId,
  initialPeerUid,
  initialPeerName,
  expansionConfig,
  activeThemeId,
  onApplyTheme,
  onSendStickerToChat,
  onSendPollToChat,
  onOpenFullGamesHub,
}) => {
  const [activeTab, setActiveTab] = useState<ExpansionTabId>(initialTab);
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const directFriends = useMemo(
    () =>
      conversations.filter(
        (c) => !c.isGroup && Boolean(c.peerUid) && c.peerUid !== uid && c.id !== 'meta_ai_friend' && c.id !== 'nexus_support_ai'
      ),
    [conversations, uid]
  );

  const [selectedPeerUid, setSelectedPeerUid] = useState(
    initialPeerUid || directFriends[0]?.peerUid || ''
  );

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      if (initialPeerUid) setSelectedPeerUid(initialPeerUid);
      else if (!selectedPeerUid && directFriends[0]?.peerUid) {
        setSelectedPeerUid(directFriends[0].peerUid);
      }
    }
  }, [isOpen, initialTab, initialPeerUid, directFriends, selectedPeerUid]);

  const selectedPeerName =
    directFriends.find((f) => f.peerUid === selectedPeerUid)?.name || initialPeerName || 'Friend';

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeChatId) || null,
    [conversations, activeChatId]
  );

  const visibleFeatures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return EXPANSION_FEATURE_META.filter((f) => {
      if (!isExpansionFeatureActive(expansionConfig, f.key)) return false;
      if (category !== 'all' && f.category !== category) return false;
      if (q && !f.title.toLowerCase().includes(q) && !f.shortDesc.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [expansionConfig, category, searchQuery]);

  if (!isOpen) return null;

  const activeFeatureMeta =
    activeTab !== 'hub'
      ? EXPANSION_FEATURE_META.find((f) => f.key === activeTab) || null
      : null;

  const renderFeatureContent = (key: ExpansionFeatureKey) => {
    switch (key) {
      case 'avatarStudio':
        return <Avatar3DStudio uid={uid} userName={userName} />;
      case 'memoryMap':
        return <MemoryMapSection uid={uid} userName={userName} />;
      case 'hologramMessages':
        return <HologramMessagesSection />;
      case 'togetherCalendar':
        return (
          <TogetherCalendarSection
            uid={uid}
            userName={userName}
            peerUid={selectedPeerUid}
            peerName={selectedPeerName}
          />
        );
      case 'liveMemoryFrame':
        return <LiveMemoryFrameSection uid={uid} userName={userName} />;
      case 'emotionReactions':
      case 'birthdaySurprise':
      case 'moodTracker':
      case 'interactiveProfile':
      case 'customSoundEffects':
        return (
          <ExpressiveExtrasSection
            feature={key}
            uid={uid}
            userName={userName}
            peerUid={selectedPeerUid}
            peerName={selectedPeerName}
          />
        );
      case 'aiVoiceAssistant':
        return <AiVoiceAssistantSection />;
      case 'miniGames':
        return (
          <div className="space-y-3">
            {onOpenFullGamesHub && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-[#071D15] to-[#111B21] border border-emerald-500/40 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-emerald-300">
                    Nexus Games Hub — 22 Full Playable Games
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Carrom, 8 Ball Pool, Uno, Ludo, Chess, Checkers, Air Hockey, Bowling &amp; Live Multiplayer!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFullGamesHub();
                  }}
                  className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-black shrink-0"
                >
                  Open Hub
                </button>
              </div>
            )}
            <MiniGamesSection
              uid={uid}
              userName={userName}
              peerUid={selectedPeerUid}
              peerName={selectedPeerName}
              expansionConfig={expansionConfig}
            />
          </div>
        );
      case 'achievementCenter':
        return (
          <AchievementsAndChallengesSection
            uid={uid}
            mode="achievements"
            expansionConfig={expansionConfig}
          />
        );
      case 'friendshipChallenges':
        return (
          <AchievementsAndChallengesSection
            uid={uid}
            mode="challenges"
            expansionConfig={expansionConfig}
          />
        );
      case 'yearInReview':
        return <YearInReviewSection uid={uid} userName={userName} friendsCount={directFriends.length} />;
      case 'sharedNotes':
        return (
          <SharedNotesSection
            uid={uid}
            userName={userName}
            peerUid={selectedPeerUid}
            peerName={selectedPeerName}
          />
        );
      case 'pollCreator':
        return <PollCreatorSection activeChatId={activeChatId} onSendPollToChat={onSendPollToChat} />;
      case 'digitalMuseum':
        return <DigitalMuseumSection uid={uid} userName={userName} />;
      case 'sharedPlaylist':
        return (
          <SharedPlaylistSection
            uid={uid}
            userName={userName}
            peerUid={selectedPeerUid}
            peerName={selectedPeerName}
          />
        );
      case 'messageScheduler':
        return (
          <MessageSchedulerQuickSection
            uid={uid}
            userName={userName}
            userAvatar={userAvatar}
            conversations={conversations}
            activeChatId={activeChatId}
          />
        );
      case 'customStickerMaker':
        return (
          <StickerMakerStudio
            uid={uid}
            userName={userName}
            activeChatId={activeChatId}
            onSendStickerToChat={onSendStickerToChat}
          />
        );
      case 'chatThemeStore':
        return (
          <ChatThemeStoreSection
            expansionConfig={expansionConfig}
            activeThemeId={activeThemeId}
            onApplyTheme={onApplyTheme}
          />
        );
      case 'personalAiSummary':
        return <PersonalAiSummarySection activeConversation={activeConv} />;
      case 'smartTranslator':
        return <SmartTranslatorSection expansionConfig={expansionConfig} />;
      case 'voiceTranscriber':
        return <VoiceTranscriberSection />;
      default:
        return null;
    }
  };

  return (
    <div className="fixed inset-0 z-[1300] bg-black/65 flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-full sm:h-[90vh] sm:max-w-3xl bg-white dark:bg-[#111B21] sm:rounded-3xl border border-slate-200 dark:border-[#222E35] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] bg-slate-50 dark:bg-[#182229] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeTab !== 'hub' && (
              <button
                type="button"
                onClick={() => setActiveTab('hub')}
                className="p-2 rounded-full hover:bg-slate-200 dark:hover:bg-[#2A3942] text-slate-700 dark:text-[#E9EDEF]"
                aria-label="Back to Expansion Studio"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-8 h-8 rounded-xl bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                {activeFeatureMeta ? `${activeFeatureMeta.emoji} ${activeFeatureMeta.title}` : 'Expansion Studio (25 Features)'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                {activeFeatureMeta ? activeFeatureMeta.shortDesc : 'Avatars, Maps, Games, AI Tools, Stickers & Themes'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {directFriends.length > 0 && (
              <select
                value={selectedPeerUid}
                onChange={(e) => setSelectedPeerUid(e.target.value)}
                aria-label="Select friend for shared features"
                className="hidden sm:block max-w-[140px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]"
              >
                {directFriends.map((f) => (
                  <option key={f.peerUid} value={f.peerUid}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full hover:bg-slate-200 dark:hover:bg-[#2A3942] text-slate-600 dark:text-[#8696A0]"
              aria-label="Close Expansion Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto ios-scroll custom-scrollbar touch-pan-y overscroll-contain p-4 space-y-4">
          {!expansionConfig.masterEnabled ? (
            <div className="rounded-2xl border border-amber-400/40 bg-amber-50 dark:bg-amber-950/20 p-6 text-center text-xs text-slate-700 dark:text-[#E9EDEF]">
              Expansion Studio is currently paused by the Super Admin.
            </div>
          ) : activeTab === 'hub' ? (
            <>
              {/* Search & Category Filters */}
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search 25 features (e.g. Avatar, Sticker, Map, Games)..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x no-scrollbar pb-0.5">
                  {(
                    [
                      { id: 'all', label: 'All (25)' },
                      { id: 'social', label: 'Social & Games' },
                      { id: 'memories', label: 'Memories & Calendar' },
                      { id: 'ai', label: 'AI & Voice' },
                      { id: 'creative', label: 'Creative & Themes' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
                        category === cat.id
                          ? 'bg-[#25D366] text-[#111B21]'
                          : 'bg-slate-100 dark:bg-[#182229] text-slate-700 dark:text-[#D1D7DB]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 25-Feature Launchpad Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {visibleFeatures.map((feat) => (
                  <button
                    key={feat.key}
                    type="button"
                    onClick={() => setActiveTab(feat.key)}
                    className="rounded-2xl bg-slate-50 dark:bg-[#182229] hover:bg-[#25D366]/10 border border-slate-200 dark:border-[#2A3942] hover:border-[#25D366]/50 p-3.5 text-left flex items-start gap-3 transition-colors group"
                  >
                    <span className="text-2xl shrink-0">{feat.emoji}</span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate group-hover:text-[#008069] dark:group-hover:text-[#25D366]">
                        {feat.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0] line-clamp-2 mt-0.5">
                        {feat.shortDesc}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            renderFeatureContent(activeTab as ExpansionFeatureKey)
          )}
        </div>
      </div>
    </div>
  );
};
