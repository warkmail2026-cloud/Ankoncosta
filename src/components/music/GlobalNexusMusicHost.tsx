import React, { useEffect, useState } from 'react';
import { Send, X } from 'lucide-react';
import { useAudiusPlayer } from '../../contexts/AudiusPlayerContext';
import type { Conversation } from '../../types';
import {
  DEFAULT_EMPTY_LIBRARY,
  type NexusMusicLibrary,
  type NexusTrack,
  subscribeUserMusicLibrary,
  submitCopyrightReport,
  toggleLikeMusicTrack,
} from '../../services/nexusMusicService';
import { MiniMusicPlayer } from '../MiniMusicPlayer';
import { NexusFullScreenPlayer } from './NexusFullScreenPlayer';
import { NexusMusicProView } from './NexusMusicProView';

interface GlobalNexusMusicHostProps {
  currentUid: string;
  userName: string;
  userAvatar?: string;
  hasPremiumAccess: boolean;
  conversations: Conversation[];
  hubOpen: boolean;
  onOpenHub: () => void;
  onCloseHub: () => void;
  onShareToChat: (text: string, chatId: string) => Promise<void>;
  onOpenSubscription?: () => void;
}

/**
 * Isolates real-time music playback/library subscriptions away from App.tsx
 * so 60fps seek updates never trigger re-renders across the entire chat shell.
 */
export const GlobalNexusMusicHost: React.FC<GlobalNexusMusicHostProps> = ({
  currentUid,
  userName,
  userAvatar,
  hasPremiumAccess,
  conversations,
  hubOpen,
  onOpenHub,
  onCloseHub,
  onShareToChat,
  onOpenSubscription,
}) => {
  const { nexusTrack, setFullPlayerOpen } = useAudiusPlayer();
  const [library, setLibrary] = useState<NexusMusicLibrary>(() =>
    DEFAULT_EMPTY_LIBRARY(currentUid)
  );
  const [shareTrack, setShareTrack] = useState<NexusTrack | null>(null);
  const [sharingChatId, setSharingChatId] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [reportTrack, setReportTrack] = useState<NexusTrack | null>(null);
  const [reportReason, setReportReason] = useState('Copyright infringement');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  useEffect(() => {
    if (!currentUid) return;
    return subscribeUserMusicLibrary(currentUid, setLibrary);
  }, [currentUid]);

  const isCurrentLiked = Boolean(
    nexusTrack && library.likedTracks.some((t) => t.id === nexusTrack.id)
  );

  const handleToggleLike = async (track: NexusTrack) => {
    if (!currentUid) return;
    try {
      const updated = await toggleLikeMusicTrack(currentUid, library, track);
      setLibrary(updated);
    } catch {
      // handled silently in player overlay
    }
  };

  const handleQuickShare = async (chatId: string) => {
    if (!shareTrack) return;
    setSharingChatId(chatId);
    try {
      const shareText = [
        `🎵 Shared from NEXUS Music Pro`,
        `${shareTrack.title} — ${shareTrack.artist}`,
        shareTrack.externalUrl ? shareTrack.externalUrl : shareTrack.streamUrl,
      ]
        .filter(Boolean)
        .join('\n');
      await onShareToChat(shareText, chatId);
      setShareFeedback('Shared to chat!');
      setTimeout(() => {
        setShareFeedback(null);
        setShareTrack(null);
      }, 900);
    } finally {
      setSharingChatId(null);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTrack || !currentUid) return;
    setReportBusy(true);
    try {
      await submitCopyrightReport({
        trackId: reportTrack.id,
        trackTitle: reportTrack.title,
        artistName: reportTrack.artist,
        reporterUid: currentUid,
        reporterName: userName,
        reason: reportDetails.trim()
          ? `${reportReason}: ${reportDetails.trim()}`
          : reportReason,
      });
      setReportTrack(null);
      setReportDetails('');
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <>
      <MiniMusicPlayer
        onOpenHub={onOpenHub}
        onShareNexusTrack={(track) => setShareTrack(track)}
        isLiked={isCurrentLiked}
        onToggleLike={(track) => void handleToggleLike(track)}
      />

      <NexusFullScreenPlayer
        isLiked={isCurrentLiked}
        onToggleLike={(track) => void handleToggleLike(track)}
        onShareTrack={(track) => {
          setFullPlayerOpen(false);
          setShareTrack(track);
        }}
        onAddToPlaylist={() => {
          setFullPlayerOpen(false);
          onOpenHub();
        }}
        onReportCopyright={(track) => {
          setFullPlayerOpen(false);
          setReportTrack(track);
        }}
        onOpenHub={() => {
          setFullPlayerOpen(false);
          onOpenHub();
        }}
      />

      {hubOpen && (
        <NexusMusicProView
          currentUid={currentUid}
          userName={userName}
          userAvatar={userAvatar}
          hasPremiumAccess={hasPremiumAccess}
          conversations={conversations}
          onClose={onCloseHub}
          onShareToChat={onShareToChat}
          onOpenSubscription={onOpenSubscription}
        />
      )}

      {/* Share Track to Chat Modal */}
      {shareTrack && (
        <div className="fixed inset-0 z-[1550] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">Share Song in Chat</h3>
                <p className="text-xs text-[#8696A0] truncate">
                  {shareTrack.title} • {shareTrack.artist}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareTrack(null)}
                className="p-1.5 rounded-full hover:bg-[#202C33] text-[#8696A0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {shareFeedback && (
              <div className="px-3 py-2 rounded-xl bg-[#25D366]/15 text-[#25D366] text-xs font-semibold">
                {shareFeedback}
              </div>
            )}
            <div className="space-y-2 overflow-y-auto flex-1 pr-1">
              {conversations.length === 0 ? (
                <p className="text-xs text-[#8696A0] text-center py-6">
                  Start a chat first to share tracks with friends.
                </p>
              ) : (
                conversations.slice(0, 25).map((conv) => (
                  <div
                    key={conv.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[#0B141A] border border-[#202C33]"
                  >
                    <span className="text-xs font-semibold text-white truncate">{conv.name}</span>
                    <button
                      type="button"
                      disabled={sharingChatId === conv.id}
                      onClick={() => void handleQuickShare(conv.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold shrink-0"
                    >
                      <Send className="w-3 h-3" />
                      {sharingChatId === conv.id ? 'Sending…' : 'Send'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Copyright Report Modal */}
      {reportTrack && (
        <div className="fixed inset-0 z-[1550] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md rounded-2xl bg-[#111B21] border border-rose-500/35 p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Report Copyright Issue</h3>
              <button
                type="button"
                onClick={() => setReportTrack(null)}
                className="p-1 text-[#8696A0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#8696A0]">
              Track: <span className="text-white font-semibold">{reportTrack.title}</span> by{' '}
              {reportTrack.artist}
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
            >
              <option value="Copyright infringement">Copyright infringement</option>
              <option value="Unauthorized upload">Unauthorized upload</option>
              <option value="Wrong metadata / artist credit">Wrong metadata / artist credit</option>
              <option value="Abusive or illegal audio">Abusive or illegal audio</option>
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Provide ownership proof or details for admin review..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTrack(null)}
                className="px-3.5 py-2 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="px-3.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold"
              >
                {reportBusy ? 'Submitting…' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
