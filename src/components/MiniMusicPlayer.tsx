import React from 'react';
import {
  Disc3,
  Heart,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Share2,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useAudiusPlayer } from '../contexts/AudiusPlayerContext';
import { AudiusTrack } from '../services/audiusMusicService';
import { formatMusicDuration, type NexusTrack } from '../services/nexusMusicService';

interface MiniMusicPlayerProps {
  onOpenHub?: () => void;
  onShareTrack?: (track: AudiusTrack) => void;
  onShareNexusTrack?: (track: NexusTrack) => void;
  isLiked?: boolean;
  onToggleLike?: (track: NexusTrack) => void;
}

export const MiniMusicPlayer: React.FC<MiniMusicPlayerProps> = ({
  onOpenHub,
  onShareTrack,
  onShareNexusTrack,
  isLiked = false,
  onToggleLike,
}) => {
  const {
    currentTrack,
    nexusTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    playbackError,
    togglePlayPause,
    nextTrack,
    previousTrack,
    seekTo,
    closePlayer,
    setFullPlayerOpen,
  } = useAudiusPlayer();

  if (!nexusTrack && !currentTrack) return null;

  const title = nexusTrack?.title || currentTrack?.title || 'Track';
  const artist = nexusTrack?.artist || currentTrack?.user?.name || 'Artist';
  const artworkUrl =
    nexusTrack?.artworkUrl ||
    currentTrack?.artwork?.['480x480'] ||
    currentTrack?.artwork?.['150x150'] ||
    '';
  const totalSec = duration || nexusTrack?.durationSec || currentTrack?.duration || 0;
  const pct = totalSec > 0 ? Math.min(100, (currentTime / totalSec) * 100) : 0;
  const sourceLabel = nexusTrack?.playbackLabel || 'Full Stream';

  return (
    <div className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] sm:bottom-4 left-2.5 right-2.5 sm:left-auto sm:right-4 sm:w-[400px] z-40 rounded-2xl bg-[#111B21]/95 backdrop-blur-xl border border-[#2A3942] shadow-[0_18px_48px_-12px_rgba(0,0,0,0.85)] text-[#E9EDEF] overflow-hidden">
      {/* Interactive top progress bar */}
      <div
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width > 0 && totalSec > 0) {
            seekTo(((e.clientX - rect.left) / rect.width) * totalSec);
          }
        }}
        className="h-1 w-full bg-[#202C33] cursor-pointer"
      >
        <div
          className="h-full bg-[#25D366] transition-[width] duration-150"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="p-2.5 sm:p-3 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => (nexusTrack ? setFullPlayerOpen(true) : onOpenHub?.())}
          className="relative h-11 w-11 shrink-0 rounded-xl bg-[#202C33] overflow-hidden group"
          aria-label="Expand music player"
        >
          {artworkUrl ? (
            <img src={artworkUrl} alt={title} className="h-full w-full object-cover" />
          ) : (
            <div className="h-full w-full flex items-center justify-center text-[#25D366]">
              <Disc3 className={`h-5 w-5 ${isPlaying ? 'animate-spin' : ''}`} />
            </div>
          )}
          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
            <Maximize2 className="h-4 w-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => (nexusTrack ? setFullPlayerOpen(true) : onOpenHub?.())}
          className="min-w-0 flex-1 text-left"
        >
          <p className="text-xs font-bold text-white truncate">{title}</p>
          <p className="text-[11px] text-[#8696A0] truncate">
            {artist} · <span className="text-[#25D366]">{sourceLabel}</span>
          </p>
          <p className="text-[10px] text-[#8696A0] tabular-nums">
            {playbackError ? (
              <span className="text-rose-400 truncate">{playbackError}</span>
            ) : (
              `${formatMusicDuration(currentTime)} / ${formatMusicDuration(totalSec)}`
            )}
          </p>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          {nexusTrack && onToggleLike && (
            <button
              type="button"
              onClick={() => onToggleLike(nexusTrack)}
              className={`p-1.5 rounded-xl transition ${
                isLiked ? 'text-[#25D366]' : 'text-[#8696A0] hover:text-white'
              }`}
              aria-label={isLiked ? 'Remove from Liked Songs' : 'Like song'}
            >
              <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={previousTrack}
            className="p-1.5 text-[#8696A0] hover:text-white transition"
            aria-label="Previous track"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={togglePlayPause}
            className="h-9 w-9 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBuffering ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={nextTrack}
            className="p-1.5 text-[#8696A0] hover:text-white transition"
            aria-label="Next track"
          >
            <SkipForward className="h-4 w-4" />
          </button>
          {(onShareNexusTrack || onShareTrack) && (
            <button
              type="button"
              onClick={() => {
                if (nexusTrack && onShareNexusTrack) onShareNexusTrack(nexusTrack);
                else if (currentTrack && onShareTrack) onShareTrack(currentTrack);
              }}
              className="hidden sm:inline-flex p-1.5 text-[#8696A0] hover:text-[#25D366] transition"
              aria-label="Share track in chat"
            >
              <Share2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={closePlayer}
            className="p-1.5 text-[#8696A0] hover:text-rose-400 transition"
            aria-label="Close music player"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
