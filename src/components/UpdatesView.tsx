import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Mic,
  Music,
  Pencil,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Square,
  Timer,
  Type,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ContactRecord,
  FeatureFlagsConfig,
  StatusContact,
  StoryDisplayDurationSec,
  StoryExpirationHours,
  StoryFontStyle,
  StoryPrivacyOption,
  StoryTextAlign,
  UserProfile,
  UserStoryPrefs,
} from '../types';
import { canUseFeature } from '../services/featureService';
import { Avatar } from './Avatar';
import { OverflowMenu } from './OverflowMenu';
import {
  getStoryAlignClass,
  getStoryFontClass,
  StoryViewerModal,
} from './StoryViewerModal';
import { usePreservedScroll } from '../hooks/useScrollRestoration';
import { useBackOverlay } from '../contexts/NavigationContext';

export interface PublishStoryInput {
  type: 'image' | 'video' | 'audio' | 'text';
  text?: string;
  caption?: string;
  bgColor?: string;
  fontStyle?: StoryFontStyle;
  textAlign?: StoryTextAlign;
  stickerEmoji?: string;
  mediaFile?: File | Blob | null;
  mediaFileName?: string;
  mediaMimeType?: string;
  displayDurationSec?: StoryDisplayDurationSec;
  videoDurationSec?: number;
  durationHours: StoryExpirationHours;
  privacy: StoryPrivacyOption;
  allowedViewerIds?: string[];
  excludedViewerIds?: string[];
  onProgress?: (pct: number) => void;
}

export interface StoryAudiencePerson {
  uid: string;
  name: string;
  username: string;
  avatar?: string;
  avatarColor: string;
}

interface UpdatesViewProps {
  statuses: StatusContact[];
  profile: UserProfile;
  contacts?: ContactRecord[];
  friendsList?: StoryAudiencePerson[];
  storyPrefs?: UserStoryPrefs;
  defaultPrivacy?: StoryPrivacyOption;
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  onAddStatus: (item: PublishStoryInput) => Promise<void> | void;
  onDeleteStatusItem?: (itemId: string) => Promise<void> | void;
  onSaveCloseFriends?: (ids: string[]) => Promise<void>;
  onToggleMuteStoryUser?: (targetUid: string, mute: boolean) => Promise<void>;
  onReplyToStatus?: (
    contactId: string,
    contactName: string,
    replyText: string,
    statusPreview: string,
    storyId?: string
  ) => Promise<void> | void;
  onMarkViewed: (contactId: string) => void;
  onMarkViewedItem?: (storyId: string, contactId: string) => void;
  onReactStory?: (storyId: string, emoji: string) => Promise<void> | void;
  onReportTarget?: (target: {
    targetType: 'Story' | 'User';
    targetId: string;
    targetName: string;
  }) => void;
  onOpenPublicProfile?: (uid: string) => void;
  onOpenCamera: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenNewGroup: () => void;
  onOpenStarred: () => void;
  onOpenQrConnect?: () => void;
  onOpenAdmin: () => void;
  onLogout?: () => void;
}

const STATUS_BG_COLORS = ['#005C4B', '#1E3A5F', '#6D28D9', '#B45309', '#991B1B', '#0F172A'];
const EXPIRATION_OPTIONS: StoryExpirationHours[] = [24, 48, 72];
const DISPLAY_DURATIONS: StoryDisplayDurationSec[] = [5, 10, 15];
const FONT_STYLES: Array<{ id: StoryFontStyle; label: string }> = [
  { id: 'sans', label: 'Modern' },
  { id: 'display', label: 'Bold' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];
const STICKER_OPTIONS = ['', '✨', '🔥', '❤️', '🎉', '🚀', '😎', '💬', '🙌'];

const PRIVACY_SELECT_OPTIONS: Array<{ value: StoryPrivacyOption; label: string }> = [
  { value: 'Everyone', label: 'Everyone' },
  { value: 'Friends', label: 'Friends' },
  { value: 'Close Friends', label: 'Close Friends' },
  { value: 'Custom audience', label: 'Custom audience (Only share with...)' },
  { value: 'My contacts except...', label: 'Hide story from...' },
];

export const UpdatesView: React.FC<UpdatesViewProps> = ({
  statuses,
  profile,
  contacts = [],
  friendsList = [],
  storyPrefs,
  defaultPrivacy = 'Everyone',
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
  onAddStatus,
  onDeleteStatusItem,
  onSaveCloseFriends,
  onToggleMuteStoryUser,
  onReplyToStatus,
  onMarkViewed,
  onMarkViewedItem,
  onReactStory,
  onReportTarget,
  onOpenPublicProfile,
  onOpenCamera,
  onOpenSettings,
  onOpenProfile,
  onOpenNewGroup,
  onOpenStarred,
  onOpenQrConnect,
  onOpenAdmin,
  onLogout,
}) => {
  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const textStoryGate = canUseFeature(featureFlags, 'status', 'textStories', fCtx);
  const imageStoryGate = canUseFeature(featureFlags, 'status', 'imageStories', fCtx);
  const videoStoryGate = canUseFeature(featureFlags, 'status', 'videoStories', fCtx);
  const audioStoryGate = canUseFeature(featureFlags, 'status', 'audioStories', fCtx);
  const storyReactGate = canUseFeature(featureFlags, 'status', 'storyReactions', fCtx);
  const storyReplyGate = canUseFeature(featureFlags, 'status', 'storyReplies', fCtx);
  const canCreateAnyStory =
    textStoryGate.allowed || imageStoryGate.allowed || videoStoryGate.allowed || audioStoryGate.allowed;

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewerState, setViewerState] = useState<{
    contactId: string;
    itemIndex: number;
    fromMuted: boolean;
  } | null>(null);
  const [mutedExpanded, setMutedExpanded] = useState(false);
  const updatesScrollRef = useRef<HTMLDivElement>(null);
  usePreservedScroll(updatesScrollRef, 'updates:main');

  // Story composer state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeType, setComposeType] = useState<'text' | 'image' | 'video' | 'audio'>('text');
  const activeComposeGate =
    composeType === 'text'
      ? textStoryGate
      : composeType === 'image'
        ? imageStoryGate
        : composeType === 'video'
          ? videoStoryGate
          : audioStoryGate;

  const [composeText, setComposeText] = useState('');
  const [composeCaption, setComposeCaption] = useState('');
  const [composeBg, setComposeBg] = useState(STATUS_BG_COLORS[0]);
  const [composeFontStyle, setComposeFontStyle] = useState<StoryFontStyle>('sans');
  const [composeTextAlign, setComposeTextAlign] = useState<StoryTextAlign>('center');
  const [composeSticker, setComposeSticker] = useState('');
  const [composeFile, setComposeFile] = useState<File | Blob | null>(null);
  const [composeFileName, setComposeFileName] = useState('');
  const [composeMime, setComposeMime] = useState('');
  const [composePreviewUrl, setComposePreviewUrl] = useState<string | null>(null);
  const [displayDurationSec, setDisplayDurationSec] = useState<StoryDisplayDurationSec>(5);
  const [videoDurationSec, setVideoDurationSec] = useState<number | undefined>(undefined);
  const [durationHours, setDurationHours] = useState<StoryExpirationHours>(24);
  const [privacy, setPrivacy] = useState<StoryPrivacyOption>(defaultPrivacy);
  const [selectedContactUids, setSelectedContactUids] = useState<string[]>([]);
  const [closeFriendDraftIds, setCloseFriendDraftIds] = useState<string[]>(
    storyPrefs?.closeFriendIds || []
  );
  const [savingCloseFriends, setSavingCloseFriends] = useState(false);
  const [livePreviewOpen, setLivePreviewOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [composeError, setComposeError] = useState<string | null>(null);

  // Audio recording for audio stories
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);

  const myUid = profile.uid || profile.id;

  useBackOverlay(
    searchOpen,
    () => {
      setSearchOpen(false);
      setSearchQuery('');
    },
    'updates-search'
  );
  useBackOverlay(
    composeOpen && !publishing && !livePreviewOpen,
    () => setComposeOpen(false),
    'updates-compose'
  );
  useBackOverlay(
    composeOpen && livePreviewOpen && !publishing,
    () => setLivePreviewOpen(false),
    'updates-live-preview'
  );
  useBackOverlay(
    Boolean(viewerState),
    () => setViewerState(null),
    'updates-story-viewer'
  );

  // Keep local Close Friends draft synced with saved preferences
  useEffect(() => {
    if (storyPrefs?.closeFriendIds) {
      setCloseFriendDraftIds(storyPrefs.closeFriendIds);
    }
  }, [storyPrefs?.closeFriendIds]);

  // Unified audience directory (Friends + Saved Contacts)
  const audiencePeople = useMemo<StoryAudiencePerson[]>(() => {
    const map = new Map<string, StoryAudiencePerson>();
    friendsList.forEach((p) => {
      if (p.uid && p.uid !== myUid) map.set(p.uid, p);
    });
    contacts.forEach((c) => {
      if (c.contactUid && c.contactUid !== myUid && !map.has(c.contactUid)) {
        map.set(c.contactUid, {
          uid: c.contactUid,
          name: c.fullName,
          username: c.username,
          avatar: c.avatarUrl,
          avatarColor: c.avatarColor,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [friendsList, contacts, myUid]);

  const myStatus = statuses.find((s) => s.isMe);
  const otherStatuses = useMemo(
    () =>
      statuses.filter(
        (s) => !s.isMe && s.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ),
    [statuses, searchQuery]
  );

  const recentUpdates = useMemo(
    () => otherStatuses.filter((s) => !s.muted && !s.viewed),
    [otherStatuses]
  );
  const viewedUpdates = useMemo(
    () => otherStatuses.filter((s) => !s.muted && s.viewed),
    [otherStatuses]
  );
  const mutedUpdates = useMemo(
    () => otherStatuses.filter((s) => Boolean(s.muted)),
    [otherStatuses]
  );

  // Ordered playback queue for auto-advance: My Status (if has items) -> Recent -> Viewed
  const unmutedQueue = useMemo(() => {
    const list: StatusContact[] = [];
    if (myStatus && myStatus.items.length > 0) list.push(myStatus);
    recentUpdates.forEach((c) => {
      if (c.items.length > 0) list.push(c);
    });
    viewedUpdates.forEach((c) => {
      if (c.items.length > 0) list.push(c);
    });
    return list;
  }, [myStatus, recentUpdates, viewedUpdates]);

  const activeViewerQueue = useMemo(() => {
    if (!viewerState) return [];
    if (viewerState.fromMuted) {
      const target = mutedUpdates.find((c) => c.id === viewerState.contactId);
      return target && target.items.length > 0 ? [target] : [];
    }
    return unmutedQueue;
  }, [viewerState, mutedUpdates, unmutedQueue]);

  // Cleanup preview object URL
  useEffect(() => {
    return () => {
      if (composePreviewUrl) URL.revokeObjectURL(composePreviewUrl);
    };
  }, [composePreviewUrl]);

  const stopAudioStream = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setRecordingAudio(false);
  };

  useEffect(() => {
    return () => stopAudioStream();
  }, []);

  const resetComposer = () => {
    stopAudioStream();
    if (composePreviewUrl) URL.revokeObjectURL(composePreviewUrl);
    setComposeType('text');
    setComposeText('');
    setComposeCaption('');
    setComposeBg(STATUS_BG_COLORS[0]);
    setComposeFontStyle('sans');
    setComposeTextAlign('center');
    setComposeSticker('');
    setComposeFile(null);
    setComposeFileName('');
    setComposeMime('');
    setComposePreviewUrl(null);
    setDisplayDurationSec(5);
    setVideoDurationSec(undefined);
    setDurationHours(24);
    setPrivacy(defaultPrivacy);
    setSelectedContactUids([]);
    setLivePreviewOpen(false);
    setPublishing(false);
    setUploadProgress(null);
    setComposeError(null);
  };

  const openViewer = (contact: StatusContact, fromMuted = false) => {
    if (contact.items.length === 0) {
      resetComposer();
      setComposeOpen(true);
      return;
    }
    setViewerState({ contactId: contact.id, itemIndex: 0, fromMuted });
  };

  const handlePickStoryFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (composePreviewUrl) URL.revokeObjectURL(composePreviewUrl);
    const objUrl = URL.createObjectURL(file);
    setComposeFile(file);
    setComposeFileName(file.name);
    setComposeMime(file.type);
    setComposePreviewUrl(objUrl);
    setVideoDurationSec(undefined);
    setComposeError(null);

    if (file.type.startsWith('video/')) {
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          setVideoDurationSec(Math.round(probe.duration));
        }
      };
      probe.src = objUrl;
    }
  };

  const startRecordingAudioStory = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setComposeError('Audio recording is not supported in this browser. Pick an audio file instead.');
      return;
    }
    setComposeError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const chunks = audioChunksRef.current;
        if (chunks.length > 0) {
          const finalMime = recorder.mimeType || 'audio/webm';
          const blob = new Blob(chunks, { type: finalMime });
          if (composePreviewUrl) URL.revokeObjectURL(composePreviewUrl);
          setComposeFile(blob);
          setComposeFileName(`audio_story_${Date.now()}.webm`);
          setComposeMime(finalMime);
          setComposePreviewUrl(URL.createObjectURL(blob));
        }
        stopAudioStream();
      };
      recorder.start(200);
      setRecordingAudio(true);
      setRecordingSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setComposeError('Microphone permission denied. Allow mic access or upload an audio file.');
    }
  };

  const handlePersistCloseFriends = async (nextIds: string[]) => {
    setCloseFriendDraftIds(nextIds);
    if (!onSaveCloseFriends) return;
    setSavingCloseFriends(true);
    try {
      await onSaveCloseFriends(nextIds);
    } finally {
      setSavingCloseFriends(false);
    }
  };

  const handlePublishStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishing) return;
    if (!activeComposeGate.allowed) {
      setComposeError(activeComposeGate.reason || 'This story format is restricted by administrator.');
      return;
    }
    if (composeType === 'text' && !composeText.trim()) {
      setComposeError('Type a story message first.');
      return;
    }
    if (composeType !== 'text' && !composeFile) {
      setComposeError(`Select or record a ${composeType} file first.`);
      return;
    }

    let allowedViewerIds: string[] = [];
    let excludedViewerIds: string[] = [];

    if (privacy === 'Friends' || privacy === 'My contacts') {
      allowedViewerIds = audiencePeople.map((p) => p.uid);
    } else if (privacy === 'Close Friends') {
      if (closeFriendDraftIds.length === 0) {
        setComposeError('Select at least one person in your Close Friends list.');
        return;
      }
      allowedViewerIds = closeFriendDraftIds;
      if (onSaveCloseFriends) {
        void onSaveCloseFriends(closeFriendDraftIds).catch(() => {});
      }
    } else if (privacy === 'Only share with...' || privacy === 'Custom audience') {
      if (selectedContactUids.length === 0) {
        setComposeError('Select at least one person to share with.');
        return;
      }
      allowedViewerIds = selectedContactUids;
    } else if (privacy === 'My contacts except...') {
      excludedViewerIds = selectedContactUids;
    }

    setPublishing(true);
    setComposeError(null);
    try {
      await onAddStatus({
        type: composeType,
        text: composeType === 'text' ? composeText.trim() : undefined,
        caption: composeCaption.trim() || undefined,
        bgColor: composeBg,
        fontStyle: composeType === 'text' ? composeFontStyle : undefined,
        textAlign: composeType === 'text' ? composeTextAlign : undefined,
        stickerEmoji: composeSticker || undefined,
        mediaFile: composeFile,
        mediaFileName: composeFileName || undefined,
        mediaMimeType: composeMime || undefined,
        displayDurationSec,
        videoDurationSec,
        durationHours,
        privacy,
        allowedViewerIds,
        excludedViewerIds,
        onProgress: (pct) => setUploadProgress(pct),
      });
      resetComposer();
      setComposeOpen(false);
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : 'Failed to publish story.');
    } finally {
      setPublishing(false);
      setUploadProgress(null);
    }
  };

  const needsCustomChecklist =
    privacy === 'My contacts except...' ||
    privacy === 'Only share with...' ||
    privacy === 'Custom audience';

  const canSubmitCompose =
    !publishing && (composeType === 'text' ? Boolean(composeText.trim()) : Boolean(composeFile));

  const storyStripContacts = useMemo(
    () => [...recentUpdates, ...viewedUpdates],
    [recentUpdates, viewedUpdates]
  );

  return (
    <div className="relative flex flex-col h-full w-full max-w-full overflow-x-hidden bg-white dark:bg-[#111B21]">
      {/* Header */}
      <header className="relative z-20 safe-header flex items-center justify-between gap-2 px-3.5 sm:px-4 bg-white dark:bg-[#111B21] border-b border-slate-100 dark:border-[#202C33] shrink-0">
        {searchOpen ? (
          <div className="flex items-center gap-2 w-full">
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search updates..."
              className="flex-1 min-w-0 h-10 px-4 rounded-full bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
              aria-label="Close search"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-600 dark:text-[#8696A0]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <>
            <h1 className="text-[20px] font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
              Updates
            </h1>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onOpenCamera}
                aria-label="Upload photo or video status"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <Camera className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search updates"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <Search className="w-5 h-5" />
              </button>
              <OverflowMenu
                onOpenSettings={onOpenSettings}
                onOpenProfile={onOpenProfile}
                onOpenNewGroup={onOpenNewGroup}
                onOpenStarred={onOpenStarred}
                onOpenQrConnect={onOpenQrConnect}
                onOpenAdmin={onOpenAdmin}
                showAdmin={isAdminUser}
                onLogout={onLogout}
              />
            </div>
          </>
        )}
      </header>

      {/* Body */}
      <div ref={updatesScrollRef} className="flex-1 min-h-0 overflow-y-auto scroll-gpu-list custom-scrollbar pb-[max(6.5rem,calc(5.25rem+env(safe-area-inset-bottom,0px)))]">
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E9EDEF]">
            Moments & Status
          </h2>
          {canCreateAnyStory && (
            <button
              type="button"
              onClick={() => {
                resetComposer();
                setComposeOpen(true);
              }}
              className="text-xs font-semibold text-[#00A884] dark:text-[#25D366] hover:underline px-2 py-1"
            >
              + Create Story
            </button>
          )}
        </div>

        {/* Facebook-Inspired Horizontal Story Tray */}
        <div className="px-4 pb-3 flex items-stretch gap-2.5 overflow-x-auto touch-pan-x no-scrollbar">
          {/* Create / My Story Card */}
          <button
            type="button"
            onClick={() => {
              if (myStatus && myStatus.items.length > 0) {
                openViewer(myStatus);
              } else {
                resetComposer();
                setComposeOpen(true);
              }
            }}
            className="relative w-[96px] h-[142px] shrink-0 rounded-2xl overflow-hidden bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] flex flex-col justify-between text-left group hover:border-[#25D366]/60 transition-colors"
          >
            {myStatus && myStatus.items.length > 0 && myStatus.items[myStatus.items.length - 1].type === 'image' && myStatus.items[myStatus.items.length - 1].mediaUrl ? (
              <img
                src={myStatus.items[myStatus.items.length - 1].mediaUrl}
                alt="My story"
                className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform"
              />
            ) : myStatus && myStatus.items.length > 0 ? (
              <div
                className="absolute inset-0 p-2 flex items-center justify-center text-center text-[11px] font-semibold text-white/95"
                style={{
                  backgroundColor:
                    myStatus.items[myStatus.items.length - 1].bgColor || '#005C4B',
                }}
              >
                <span className="line-clamp-3">
                  {myStatus.items[myStatus.items.length - 1].text ||
                    myStatus.items[myStatus.items.length - 1].caption ||
                    'My Story'}
                </span>
              </div>
            ) : (
              <div className="h-[94px] w-full bg-gradient-to-br from-[#005C4B] to-[#111B21] flex items-center justify-center">
                <Avatar
                  name={profile.name}
                  src={profile.avatar}
                  color={profile.avatarColor}
                  size="md"
                />
              </div>
            )}

            <div className="relative z-10 mt-auto w-full bg-white/95 dark:bg-[#111B21]/95 px-2 pt-3 pb-2 text-center border-t border-slate-200 dark:border-[#2A3942]">
              <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-[#25D366] text-[#0B141A] border-2 border-white dark:border-[#111B21] flex items-center justify-center shadow">
                <Plus className="w-4 h-4 stroke-[2.8]" />
              </span>
              <p className="text-[11px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                {myStatus && myStatus.items.length > 0 ? 'My Story' : 'Add Story'}
              </p>
            </div>
          </button>

          {/* Active Peer Story Preview Cards */}
          {storyStripContacts.map((contact) => {
            const latest = contact.items[contact.items.length - 1];
            return (
              <button
                key={`card_${contact.id}`}
                type="button"
                onClick={() => openViewer(contact)}
                className="relative w-[96px] h-[142px] shrink-0 rounded-2xl overflow-hidden border border-slate-200 dark:border-[#2A3942] bg-[#0B141A] text-left group hover:border-[#25D366]/70 transition-all"
              >
                {latest?.type === 'image' && latest.mediaUrl ? (
                  <img
                    src={latest.mediaUrl}
                    alt={contact.name}
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                ) : latest?.type === 'video' && latest.mediaUrl ? (
                  <video
                    src={latest.mediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className="absolute inset-0 flex items-center justify-center p-2 text-center"
                    style={{ backgroundColor: latest?.bgColor || '#005C4B' }}
                  >
                    <p className="text-[11px] font-semibold text-white line-clamp-4 leading-snug">
                      {latest?.stickerEmoji ? `${latest.stickerEmoji} ` : ''}
                      {latest?.text || latest?.caption || 'Audio story'}
                    </p>
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/80" />

                <div className="relative z-10 h-full flex flex-col justify-between p-2">
                  <div
                    className={`w-8 h-8 rounded-full p-0.5 ${
                      contact.viewed ? 'bg-[#8696A0]/60' : 'bg-[#25D366]'
                    }`}
                  >
                    <Avatar
                      name={contact.name}
                      src={contact.avatar}
                      color={contact.avatarColor}
                      size="xs"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-semibold text-white truncate drop-shadow">
                      {contact.name}
                    </p>
                    {(() => {
                      const totalReplies = contact.items.reduce(
                        (sum, it) => sum + (it.repliesCount || 0),
                        0
                      );
                      return (
                        <p className="text-[10px] text-white/85 flex items-center gap-1 tabular-nums drop-shadow">
                          <MessageCircle className="w-2.5 h-2.5 text-[#25D366]" />
                          <span>{totalReplies}</span>
                        </p>
                      );
                    })()}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* My Status Row */}
        <button
          type="button"
          data-no-ripple="true"
          onClick={() => (myStatus ? openViewer(myStatus) : setComposeOpen(true))}
          className="cwf-chat-row-cv nx-row-fast w-full flex items-center gap-3.5 px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 transition-colors text-left"
        >
          <div className="relative">
            <Avatar
              name={profile.name}
              src={profile.avatar}
              color={profile.avatarColor}
              size="md"
              ring={myStatus && myStatus.items.length > 0 ? 'unviewed' : 'none'}
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#25D366] text-[#0B141A] border-2 border-white dark:border-[#111B21] flex items-center justify-center">
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF]">
              My status
            </p>
            <p className="text-[13px] text-slate-500 dark:text-[#8696A0] truncate mt-0.5 flex items-center gap-1.5">
              {myStatus && myStatus.items.length > 0 ? (
                <>
                  <span>
                    {myStatus.items.length} update{myStatus.items.length > 1 ? 's' : ''} ·{' '}
                    {myStatus.lastUpdated}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#00A884] dark:text-[#25D366] font-semibold tabular-nums">
                    <MessageCircle className="w-3 h-3" />
                    {myStatus.items.reduce((s, it) => s + (it.repliesCount || 0), 0)}
                  </span>
                </>
              ) : (
                'Tap to add photo, video, audio, or styled text story'
              )}
            </p>
          </div>
        </button>

        {/* Recent Updates */}
        {recentUpdates.length > 0 && (
          <section className="mt-3">
            <h3 className="px-4 py-1.5 text-[13px] font-medium text-slate-500 dark:text-[#8696A0]">
              Recent updates
            </h3>
            <div>
              {recentUpdates.map((contact) => {
                const repliesSum = contact.items.reduce((s, it) => s + (it.repliesCount || 0), 0);
                return (
                  <button
                    key={contact.id}
                    type="button"
                    data-no-ripple="true"
                    onClick={() => openViewer(contact)}
                    className="cwf-chat-row-cv nx-row-fast w-full flex items-center gap-3.5 px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 transition-colors text-left"
                  >
                    <Avatar
                      name={contact.name}
                      src={contact.avatar}
                      color={contact.avatarColor}
                      size="md"
                      ring="unviewed"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {contact.name}
                      </p>
                      <p className="text-[13px] text-slate-500 dark:text-[#8696A0] mt-0.5 flex items-center gap-2">
                        <span>
                          {contact.items.length} stor{contact.items.length === 1 ? 'y' : 'ies'} ·{' '}
                          {contact.lastUpdated}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] tabular-nums">
                          <MessageCircle className="w-3 h-3" />
                          {repliesSum}
                        </span>
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Viewed Updates */}
        {viewedUpdates.length > 0 && (
          <section className="mt-3">
            <h3 className="px-4 py-1.5 text-[13px] font-medium text-slate-500 dark:text-[#8696A0]">
              Viewed updates
            </h3>
            <div>
              {viewedUpdates.map((contact) => {
                const repliesSum = contact.items.reduce((s, it) => s + (it.repliesCount || 0), 0);
                return (
                  <button
                    key={contact.id}
                    type="button"
                    data-no-ripple="true"
                    onClick={() => openViewer(contact)}
                    className="cwf-chat-row-cv nx-row-fast w-full flex items-center gap-3.5 px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 transition-colors text-left opacity-90"
                  >
                    <Avatar
                      name={contact.name}
                      src={contact.avatar}
                      color={contact.avatarColor}
                      size="md"
                      ring="viewed"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {contact.name}
                      </p>
                      <p className="text-[13px] text-slate-500 dark:text-[#8696A0] mt-0.5 flex items-center gap-2">
                        <span>
                          {contact.items.length} stor{contact.items.length === 1 ? 'y' : 'ies'} ·{' '}
                          {contact.lastUpdated}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-[#8696A0] tabular-nums">
                          <MessageCircle className="w-3 h-3" />
                          {repliesSum}
                        </span>
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Muted Updates Collapsible Section */}
        {mutedUpdates.length > 0 && (
          <section className="mt-3 border-t border-slate-100 dark:border-[#202C33] pt-2">
            <button
              type="button"
              onClick={() => setMutedExpanded((v) => !v)}
              className="w-full px-4 py-2 flex items-center justify-between text-[13px] font-medium text-slate-500 dark:text-[#8696A0] hover:bg-slate-50 dark:hover:bg-[#202C33]/40"
            >
              <span className="flex items-center gap-1.5">
                <VolumeX className="w-3.5 h-3.5" />
                <span>Muted updates ({mutedUpdates.length})</span>
              </span>
              {mutedExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            {mutedExpanded && (
              <div>
                {mutedUpdates.map((contact) => (
                  <div
                    key={contact.id}
                    data-no-ripple="true"
                    className="cwf-chat-row-cv nx-row-fast flex items-center gap-3.5 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 opacity-75"
                  >
                    <button
                      type="button"
                      onClick={() => openViewer(contact, true)}
                      className="flex-1 flex items-center gap-3.5 min-w-0 text-left"
                    >
                      <Avatar
                        name={contact.name}
                        src={contact.avatar}
                        color={contact.avatarColor}
                        size="md"
                        ring="viewed"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-[15px] font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                          {contact.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                          {contact.items.length} stor{contact.items.length === 1 ? 'y' : 'ies'} ·{' '}
                          {contact.lastUpdated}
                        </p>
                      </div>
                    </button>
                    {onToggleMuteStoryUser && (
                      <button
                        type="button"
                        onClick={() => void onToggleMuteStoryUser(contact.id, false)}
                        className="px-2.5 py-1 rounded-full bg-[#202C33] text-xs font-medium text-[#25D366] flex items-center gap-1"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Unmute
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {recentUpdates.length === 0 && viewedUpdates.length === 0 && mutedUpdates.length === 0 && (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-[#8696A0]">
            No active stories from friends yet. Stories you or your friends post will appear here.
          </div>
        )}
      </div>

      {/* Dual Status Upload FABs */}
      <div className="absolute bottom-5 right-5 flex flex-col items-center gap-3 z-20">
        <button
          type="button"
          onClick={() => {
            resetComposer();
            setComposeOpen(true);
          }}
          aria-label="Compose story"
          className="w-11 h-11 rounded-2xl bg-slate-200 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] shadow-md flex items-center justify-center hover:bg-slate-300 dark:hover:bg-[#2A3942] transition-colors"
        >
          <Pencil className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={onOpenCamera}
          aria-label="Upload photo or video status"
          className="w-14 h-14 rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] shadow-lg shadow-black/30 flex items-center justify-center active:scale-95 transition-all"
        >
          <Camera className="w-6 h-6" />
        </button>
      </div>

      {/* NEXUS MOMENTS Multi-Format Story Composer Modal */}
      {composeOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-between p-4 text-white transition-colors overflow-y-auto"
          style={{
            backgroundColor:
              composeType === 'text' || composeType === 'audio' ? composeBg : '#0B141A',
          }}
        >
          <div className="flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                resetComposer();
                setComposeOpen(false);
              }}
              aria-label="Cancel story"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-black/30 hover:bg-black/45"
            >
              <X className="w-6 h-6" />
            </button>

            <div className="flex items-center gap-1 bg-black/35 p-1 rounded-full">
              {(
                [
                  { id: 'text', label: 'Text', icon: Type, gate: textStoryGate },
                  { id: 'image', label: 'Image', icon: ImageIcon, gate: imageStoryGate },
                  { id: 'video', label: 'Video', icon: Video, gate: videoStoryGate },
                  { id: 'audio', label: 'Audio', icon: Music, gate: audioStoryGate },
                ] as const
              )
                .filter((t) => t.gate.visible)
                .map((tab) => {
                  const Icon = tab.icon;
                  const active = composeType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      disabled={!tab.gate.allowed}
                      title={!tab.gate.allowed ? tab.gate.reason || 'Restricted' : tab.label}
                      onClick={() => {
                        stopAudioStream();
                        if (composePreviewUrl) URL.revokeObjectURL(composePreviewUrl);
                        setComposeFile(null);
                        setComposeFileName('');
                        setComposeMime('');
                        setComposePreviewUrl(null);
                        setVideoDurationSec(undefined);
                        setComposeError(null);
                        setComposeType(tab.id);
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                        active ? 'bg-[#25D366] text-[#0B141A]' : 'text-white/80 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
            </div>

            {composeType === 'text' || composeType === 'audio' ? (
              <div className="hidden sm:flex items-center gap-1.5">
                {STATUS_BG_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setComposeBg(c)}
                    aria-label={`Color ${c}`}
                    className={`w-6 h-6 rounded-full border-2 ${
                      composeBg === c ? 'border-white scale-110' : 'border-white/40'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            ) : (
              <div className="w-11" />
            )}
          </div>

          <form
            onSubmit={handlePublishStory}
            className="max-w-lg w-full mx-auto flex-1 flex flex-col justify-center space-y-4 py-4"
          >
            {composeType === 'text' && (
              <>
                <div className="flex sm:hidden justify-center gap-2">
                  {STATUS_BG_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setComposeBg(c)}
                      aria-label={`Color ${c}`}
                      className={`w-7 h-7 rounded-full border-2 ${
                        composeBg === c ? 'border-white scale-110' : 'border-white/40'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>

                {/* Font Style & Text Alignment Bar */}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <div className="flex items-center gap-1 bg-black/30 p-1 rounded-full">
                    {FONT_STYLES.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setComposeFontStyle(f.id)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                          composeFontStyle === f.id
                            ? 'bg-white text-[#0B141A]'
                            : 'text-white/80 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 bg-black/30 p-1 rounded-full">
                    {(
                      [
                        { id: 'left', icon: AlignLeft, label: 'Align left' },
                        { id: 'center', icon: AlignCenter, label: 'Align center' },
                        { id: 'right', icon: AlignRight, label: 'Align right' },
                      ] as const
                    ).map((al) => {
                      const Icon = al.icon;
                      return (
                        <button
                          key={al.id}
                          type="button"
                          aria-label={al.label}
                          onClick={() => setComposeTextAlign(al.id)}
                          className={`w-7 h-7 rounded-full flex items-center justify-center ${
                            composeTextAlign === al.id
                              ? 'bg-[#25D366] text-[#0B141A]'
                              : 'text-white/80 hover:text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {composeSticker && (
                  <div className="text-center text-4xl drop-shadow-md">{composeSticker}</div>
                )}

                <textarea
                  value={composeText}
                  onChange={(e) => setComposeText(e.target.value)}
                  placeholder="Share a moment..."
                  rows={4}
                  autoFocus
                  className={`w-full bg-transparent text-2xl sm:text-3xl placeholder:text-white/50 focus:outline-none resize-none ${getStoryFontClass(
                    composeFontStyle
                  )} ${
                    composeTextAlign === 'left'
                      ? 'text-left'
                      : composeTextAlign === 'right'
                        ? 'text-right'
                        : 'text-center'
                  }`}
                />
              </>
            )}

            {composeType === 'image' && (
              <div className="rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 text-center space-y-4">
                {composePreviewUrl ? (
                  <div className="relative inline-block">
                    <img
                      src={composePreviewUrl}
                      alt="Story preview"
                      className="max-h-60 mx-auto rounded-2xl object-contain"
                    />
                    {composeSticker && (
                      <span className="absolute top-3 right-3 text-3xl drop-shadow">
                        {composeSticker}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="py-6">
                    <ImageIcon className="w-11 h-11 text-[#25D366] mx-auto mb-2" />
                    <p className="text-sm text-[#E9EDEF] font-medium">
                      Choose a photo from your device
                    </p>
                  </div>
                )}
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#202C33] hover:bg-[#2A3942] text-sm font-semibold text-[#E9EDEF] cursor-pointer">
                  <ImageIcon className="w-4 h-4 text-[#25D366]" />
                  <span>{composePreviewUrl ? 'Change Image' : 'Select Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePickStoryFile}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={composeCaption}
                  onChange={(e) => setComposeCaption(e.target.value)}
                  placeholder="Add a caption (optional)..."
                  className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-white placeholder:text-[#8696A0] focus:outline-none"
                />
              </div>
            )}

            {composeType === 'video' && (
              <div className="rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 text-center space-y-4">
                {composePreviewUrl ? (
                  <div className="space-y-1.5">
                    <video
                      src={composePreviewUrl}
                      controls
                      playsInline
                      className="max-h-60 w-full rounded-2xl bg-black"
                    />
                    {videoDurationSec && (
                      <p className="text-[11px] text-[#25D366] font-medium">
                        Video duration synced: {videoDurationSec}s
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="py-6">
                    <Video className="w-11 h-11 text-[#25D366] mx-auto mb-2" />
                    <p className="text-sm text-[#E9EDEF] font-medium">Choose a video story</p>
                  </div>
                )}
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#202C33] hover:bg-[#2A3942] text-sm font-semibold text-[#E9EDEF] cursor-pointer">
                  <Video className="w-4 h-4 text-[#25D366]" />
                  <span>{composePreviewUrl ? 'Change Video' : 'Select Video'}</span>
                  <input
                    type="file"
                    accept="video/*"
                    onChange={handlePickStoryFile}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={composeCaption}
                  onChange={(e) => setComposeCaption(e.target.value)}
                  placeholder="Add a caption (optional)..."
                  className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-white placeholder:text-[#8696A0] focus:outline-none"
                />
              </div>
            )}

            {composeType === 'audio' && (
              <div className="rounded-3xl bg-[#111B21]/90 border border-white/15 p-5 text-center space-y-4">
                {composePreviewUrl ? (
                  <div className="space-y-2 py-2">
                    <p className="text-xs text-[#25D366] font-medium truncate">{composeFileName}</p>
                    <audio src={composePreviewUrl} controls className="w-full" />
                  </div>
                ) : (
                  <div className="py-4">
                    <Music className="w-11 h-11 text-[#25D366] mx-auto mb-2" />
                    <p className="text-sm text-[#E9EDEF] font-medium">
                      Record voice story or upload an audio clip
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-3">
                  {recordingAudio ? (
                    <button
                      type="button"
                      onClick={() => mediaRecorderRef.current?.stop()}
                      className="px-5 py-2.5 rounded-full bg-rose-500 text-white text-sm font-semibold flex items-center gap-2"
                    >
                      <Square className="w-4 h-4 fill-current" />
                      <span>Stop ({recordingSeconds}s)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void startRecordingAudioStory()}
                      className="px-5 py-2.5 rounded-full bg-[#25D366] text-[#0B141A] text-sm font-semibold flex items-center gap-2"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Record Audio</span>
                    </button>
                  )}

                  <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#202C33] hover:bg-[#2A3942] text-sm font-semibold text-[#E9EDEF] cursor-pointer">
                    <Music className="w-4 h-4 text-[#25D366]" />
                    <span>Upload Audio</span>
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={handlePickStoryFile}
                      className="hidden"
                    />
                  </label>
                </div>

                <input
                  type="text"
                  value={composeCaption}
                  onChange={(e) => setComposeCaption(e.target.value)}
                  placeholder="Story note / caption (optional)..."
                  className="w-full h-11 px-4 rounded-xl bg-[#202C33] text-sm text-white placeholder:text-[#8696A0] focus:outline-none"
                />
              </div>
            )}

            {/* Sticker Bar */}
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-white/75 flex items-center gap-1 mr-1">
                <Sparkles className="w-3 h-3 text-[#25D366]" />
                Sticker:
              </span>
              {STICKER_OPTIONS.map((emoji) => (
                <button
                  key={emoji || 'none'}
                  type="button"
                  onClick={() => setComposeSticker(emoji)}
                  className={`px-2 py-1 rounded-full text-xs transition-colors ${
                    composeSticker === emoji
                      ? 'bg-[#25D366] text-[#0B141A] font-semibold'
                      : 'bg-black/30 text-white/85 hover:bg-black/45'
                  }`}
                >
                  {emoji || 'None'}
                </button>
              ))}
            </div>

            {/* Playback Duration, Expiration & Privacy Controls */}
            <div className="rounded-2xl bg-black/40 border border-white/15 p-4 space-y-3">
              {/* Slide Playback Duration (5s / 10s / 15s, or Auto Video Duration) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
                  <Timer className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Slide duration</span>
                </span>
                {composeType === 'video' ? (
                  <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-medium text-[#25D366]">
                    {videoDurationSec ? `Synced to video (${videoDurationSec}s)` : 'Auto (full video)'}
                  </span>
                ) : (
                  <div className="flex items-center gap-1.5">
                    {DISPLAY_DURATIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setDisplayDurationSec(sec)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                          displayDurationSec === sec
                            ? 'bg-[#25D366] text-[#0B141A]'
                            : 'bg-white/10 text-white/80 hover:bg-white/20'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Story Expiration */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Expires after</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {EXPIRATION_OPTIONS.map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => setDurationHours(hrs)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                        durationHours === hrs
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      {hrs}h
                    </button>
                  ))}
                </div>
              </div>

              {/* Privacy Audience */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Who can view</span>
                </span>
                <select
                  value={privacy}
                  onChange={(e) => {
                    setPrivacy(e.target.value as StoryPrivacyOption);
                    setSelectedContactUids([]);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#202C33] text-xs font-medium text-white border border-white/15 focus:outline-none"
                >
                  {PRIVACY_SELECT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Close Friends Manager */}
              {privacy === 'Close Friends' && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-white/80 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#25D366]" />
                      <span>Close Friends ({closeFriendDraftIds.length})</span>
                    </p>
                    {savingCloseFriends && (
                      <span className="text-[10px] text-[#25D366]">Saving...</span>
                    )}
                  </div>
                  {audiencePeople.length === 0 ? (
                    <p className="text-[11px] text-white/60">
                      Add contacts or follow friends in Discover to build your Close Friends list.
                    </p>
                  ) : (
                    <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                      {audiencePeople.map((person) => {
                        const checked = closeFriendDraftIds.includes(person.uid);
                        return (
                          <button
                            key={person.uid}
                            type="button"
                            onClick={() => {
                              const next = checked
                                ? closeFriendDraftIds.filter((id) => id !== person.uid)
                                : [...closeFriendDraftIds, person.uid];
                              void handlePersistCloseFriends(next);
                            }}
                            className={`px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1 transition-colors ${
                              checked
                                ? 'bg-[#25D366] text-[#0B141A]'
                                : 'bg-white/10 text-white/85'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                            <span>{person.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Custom Audience / Hide From Checklist */}
              {needsCustomChecklist && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <p className="text-[11px] text-white/75 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>
                      {privacy === 'Only share with...' || privacy === 'Custom audience'
                        ? 'Select specific people who can view:'
                        : 'Select people to hide this story from:'}
                    </span>
                  </p>
                  {audiencePeople.length === 0 ? (
                    <p className="text-[11px] text-white/60">
                      Save contacts or follow friends first to target individual people.
                    </p>
                  ) : (
                    <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                      {audiencePeople.map((person) => {
                        const checked = selectedContactUids.includes(person.uid);
                        return (
                          <button
                            key={person.uid}
                            type="button"
                            onClick={() =>
                              setSelectedContactUids((prev) =>
                                prev.includes(person.uid)
                                  ? prev.filter((id) => id !== person.uid)
                                  : [...prev, person.uid]
                              )
                            }
                            className={`px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1 transition-colors ${
                              checked
                                ? 'bg-[#25D366] text-[#0B141A]'
                                : 'bg-white/10 text-white/85'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                            <span>{person.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {composeError && (
              <p className="text-xs text-rose-300 bg-rose-500/20 border border-rose-400/30 rounded-xl px-3.5 py-2 text-center">
                {composeError}
              </p>
            )}

            {uploadProgress !== null && (
              <div className="space-y-1">
                <div className="h-1.5 rounded-full bg-white/20 overflow-hidden">
                  <div
                    className="h-full bg-[#25D366] transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <p className="text-[11px] text-center text-white/80">
                  Uploading {uploadProgress}%
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={!canSubmitCompose}
                onClick={() => setLivePreviewOpen(true)}
                className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
              >
                <Eye className="w-4 h-4 text-[#25D366]" />
                <span>Preview</span>
              </button>

              <button
                type="submit"
                disabled={!canSubmitCompose}
                className="px-6 py-3 rounded-full bg-[#25D366] text-[#0B141A] font-semibold text-sm flex items-center gap-2 disabled:opacity-50 hover:bg-[#1ebe5d] transition-colors"
              >
                {publishing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Post Story</span>
                  </>
                )}
              </button>
            </div>
          </form>
          <div className="h-2" />
        </div>
      )}

      {/* Live Story Preview Modal Before Publishing */}
      {composeOpen && livePreviewOpen && (
        <div className="fixed inset-0 z-[75] bg-black flex flex-col justify-between text-white animate-story-open">
          <div className="px-4 pt-4 pb-3 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent z-20">
            <div className="flex items-center gap-2.5">
              <Avatar
                name={profile.name}
                src={profile.avatar}
                color={profile.avatarColor}
                size="sm"
              />
              <div>
                <p className="text-sm font-semibold">{profile.name}</p>
                <p className="text-[11px] text-[#25D366] font-medium">
                  Story Preview ·{' '}
                  {composeType === 'video'
                    ? `${videoDurationSec || 'Auto'}s video`
                    : `${displayDurationSec}s`}{' '}
                  · {privacy}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLivePreviewOpen(false)}
              className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold"
            >
              Back to Edit
            </button>
          </div>

          <div className="relative flex-1 flex items-center justify-center overflow-hidden">
            {composeType === 'image' && composePreviewUrl ? (
              <div className="relative w-full h-full flex items-center justify-center px-2">
                <img
                  src={composePreviewUrl}
                  alt="Preview"
                  className="max-h-full max-w-full object-contain"
                />
                {composeSticker && (
                  <span className="absolute top-8 right-6 text-5xl">{composeSticker}</span>
                )}
              </div>
            ) : composeType === 'video' && composePreviewUrl ? (
              <video
                src={composePreviewUrl}
                controls
                autoPlay
                playsInline
                className="max-h-full max-w-full"
              />
            ) : composeType === 'audio' && composePreviewUrl ? (
              <div
                className="w-[calc(100%-32px)] max-w-sm rounded-3xl p-6 text-center space-y-4 border border-white/15"
                style={{ backgroundColor: composeBg }}
              >
                <Music className="w-12 h-12 text-[#25D366] mx-auto" />
                {composeSticker && <p className="text-3xl">{composeSticker}</p>}
                {composeCaption && <p className="text-sm">{composeCaption}</p>}
                <audio src={composePreviewUrl} controls className="w-full" />
              </div>
            ) : (
              <div
                className={`w-full h-full flex flex-col justify-center px-8 ${getStoryAlignClass(
                  composeTextAlign
                )}`}
                style={{ backgroundColor: composeBg }}
              >
                {composeSticker && <span className="text-5xl mb-4">{composeSticker}</span>}
                <p className={`text-2xl sm:text-3xl max-w-lg ${getStoryFontClass(composeFontStyle)}`}>
                  {composeText}
                </p>
              </div>
            )}
          </div>

          {composeCaption && composeType !== 'audio' && (
            <div className="p-4 text-center bg-gradient-to-t from-black/85 to-transparent text-sm">
              {composeCaption}
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Immersive NEXUS MOMENTS Story Viewer */}
      {viewerState && activeViewerQueue.length > 0 && (
        <StoryViewerModal
          queue={activeViewerQueue}
          initialContactId={viewerState.contactId}
          initialItemIndex={viewerState.itemIndex}
          currentUid={myUid}
          storyReactAllowed={storyReactGate.allowed}
          storyReactVisible={storyReactGate.visible}
          storyReplyAllowed={storyReplyGate.allowed}
          storyReplyVisible={storyReplyGate.visible}
          storyReplyBlockedReason={storyReplyGate.reason}
          onClose={() => setViewerState(null)}
          onMarkViewed={onMarkViewed}
          onMarkViewedItem={onMarkViewedItem}
          onReactStory={onReactStory}
          onReplyToStatus={onReplyToStatus}
          onDeleteStatusItem={onDeleteStatusItem}
          onToggleMuteUser={onToggleMuteStoryUser}
          onReportTarget={onReportTarget}
          onOpenPublicProfile={onOpenPublicProfile}
        />
      )}
    </div>
  );
};
