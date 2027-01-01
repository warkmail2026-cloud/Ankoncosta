import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  Disc3,
  FileText,
  Flag,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAudiusPlayer } from '../../contexts/AudiusPlayerContext';
import {
  fetchMusicLyrics,
  formatMusicDuration,
  type NexusTrack,
} from '../../services/nexusMusicService';

interface NexusFullScreenPlayerProps {
  isLiked: boolean;
  onToggleLike: (track: NexusTrack) => void;
  onShareTrack: (track: NexusTrack) => void;
  onAddToPlaylist: (track: NexusTrack) => void;
  onReportCopyright: (track: NexusTrack) => void;
  onOpenHub?: () => void;
}

export const NexusFullScreenPlayer: React.FC<NexusFullScreenPlayerProps> = ({
  isLiked,
  onToggleLike,
  onShareTrack,
  onAddToPlaylist,
  onReportCopyright,
  onOpenHub,
}) => {
  const {
    nexusTrack,
    nexusQueue,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    shuffle,
    repeat,
    playbackError,
    fullPlayerOpen,
    setFullPlayerOpen,
    playNexusTrack,
    togglePlayPause,
    nextTrack,
    previousTrack,
    seekTo,
    setVolume,
    toggleShuffle,
    cycleRepeat,
    removeFromQueue,
    clearQueue,
  } = useAudiusPlayer();

  const [panel, setPanel] = useState<'player' | 'lyrics' | 'queue'>('player');
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsText, setLyricsText] = useState('');
  const [lyricsSource, setLyricsSource] = useState('');
  const [mutedPrevVol, setMutedPrevVol] = useState(0.8);

  useEffect(() => {
    if (!fullPlayerOpen || !nexusTrack || panel !== 'lyrics') return;
    let active = true;
    setLyricsLoading(true);
    setLyricsText('');
    setLyricsSource('');
    void fetchMusicLyrics(nexusTrack.title, nexusTrack.artist)
      .then((res) => {
        if (!active) return;
        if (res.found) {
          setLyricsText(res.plainLyrics || res.syncedLyrics.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim());
          setLyricsSource(res.source || 'LRCLIB');
        } else {
          setLyricsText('');
        }
      })
      .finally(() => {
        if (active) setLyricsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fullPlayerOpen, nexusTrack, panel]);

  if (!fullPlayerOpen || !nexusTrack) return null;

  const totalSec = duration || nexusTrack.durationSec || 0;

  return (
    <div className="fixed inset-0 z-[70] bg-gradient-to-b from-[#132a1f] via-[#0d191e] to-[#0B141A] text-white flex flex-col">
      {/* Top Bar */}
      <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => setFullPlayerOpen(false)}
          className="p-2 rounded-full hover:bg-white/10 transition"
          aria-label="Collapse player"
        >
          <ChevronDown className="w-6 h-6" />
        </button>
        <div className="text-center min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#25D366]">
            NEXUS MUSIC PRO
          </p>
          <p className="text-xs text-[#AEBAC1] truncate">
            {nexusTrack.album || nexusTrack.genre} · {nexusTrack.playbackLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onReportCopyright(nexusTrack)}
          className="p-2 rounded-full text-[#8696A0] hover:text-amber-300 hover:bg-white/10 transition"
          title="Report copyright concern"
          aria-label="Report copyright concern"
        >
          <Flag className="w-4 h-4" />
        </button>
      </div>

      {/* Mode Switch */}
      <div className="flex items-center justify-center gap-2 px-4 pt-3 shrink-0">
        {(
          [
            { id: 'player', label: 'Now Playing', icon: Disc3 },
            { id: 'lyrics', label: 'Lyrics', icon: FileText },
            { id: 'queue', label: `Queue (${nexusQueue.length})`, icon: ListMusic },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = panel === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPanel(tab.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition ${
                active
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-white/5 text-[#AEBAC1] hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col items-center justify-center">
        {panel === 'player' && (
          <div className="w-full max-w-md space-y-5 my-auto">
            {/* Album Artwork */}
            <div className="mx-auto w-64 h-64 sm:w-72 sm:h-72 rounded-3xl overflow-hidden bg-[#111B21] border border-white/10 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] flex items-center justify-center">
              {nexusTrack.artworkUrl ? (
                <img
                  src={nexusTrack.artworkUrl}
                  alt={nexusTrack.title}
                  className={`w-full h-full object-cover transition-transform duration-700 ${
                    isPlaying ? 'scale-[1.03]' : 'scale-100'
                  }`}
                />
              ) : (
                <Disc3 className={`w-24 h-24 text-[#25D366] ${isPlaying ? 'animate-spin' : ''}`} />
              )}
            </div>

            {/* Track Meta & Quick Actions */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xl font-black text-white truncate">{nexusTrack.title}</h2>
                <p className="text-sm text-[#AEBAC1] truncate">{nexusTrack.artist}</p>
                <p className="text-[11px] text-[#8696A0] mt-0.5">
                  {nexusTrack.genre} · {nexusTrack.language} ·{' '}
                  <span className="text-[#25D366] font-semibold">{nexusTrack.playbackLabel}</span>
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleLike(nexusTrack)}
                  className={`p-2 rounded-full hover:bg-white/10 transition ${
                    isLiked ? 'text-[#25D366]' : 'text-[#AEBAC1]'
                  }`}
                  aria-label="Like"
                >
                  <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(nexusTrack)}
                  className="p-2 rounded-full text-[#AEBAC1] hover:text-white hover:bg-white/10 transition"
                  aria-label="Add to playlist"
                >
                  <Plus className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onShareTrack(nexusTrack)}
                  className="p-2 rounded-full text-[#AEBAC1] hover:text-[#25D366] hover:bg-white/10 transition"
                  aria-label="Share in chat"
                >
                  <Share2 className="w-5 h-5" />
                </button>
              </div>
            </div>

            {playbackError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 p-3 text-xs text-rose-200">
                {playbackError}
              </div>
            )}

            {/* Seek Bar */}
            <div className="space-y-1.5">
              <input
                type="range"
                min={0}
                max={Math.max(1, totalSec)}
                step={0.5}
                value={Math.min(currentTime, Math.max(1, totalSec))}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-full accent-[#25D366] h-1.5 bg-white/15 rounded-full cursor-pointer"
                aria-label="Seek position"
              />
              <div className="flex items-center justify-between text-[11px] text-[#8696A0] tabular-nums">
                <span>{formatMusicDuration(currentTime)}</span>
                <span>{formatMusicDuration(totalSec)}</span>
              </div>
            </div>

            {/* Playback Controls */}
            <div className="flex items-center justify-between px-2">
              <button
                type="button"
                onClick={toggleShuffle}
                className={`p-2 rounded-full transition ${
                  shuffle ? 'text-[#25D366]' : 'text-[#8696A0] hover:text-white'
                }`}
                aria-label="Toggle shuffle"
              >
                <Shuffle className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={previousTrack}
                className="p-2.5 rounded-full text-white hover:bg-white/10 transition"
                aria-label="Previous"
              >
                <SkipBack className="w-7 h-7 fill-current" />
              </button>
              <button
                type="button"
                onClick={togglePlayPause}
                className="w-16 h-16 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shadow-[0_12px_30px_rgba(37,211,102,0.45)] hover:scale-105 active:scale-95 transition"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isBuffering ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-8 h-8 fill-current" />
                ) : (
                  <Play className="w-8 h-8 fill-current ml-1" />
                )}
              </button>
              <button
                type="button"
                onClick={nextTrack}
                className="p-2.5 rounded-full text-white hover:bg-white/10 transition"
                aria-label="Next"
              >
                <SkipForward className="w-7 h-7 fill-current" />
              </button>
              <button
                type="button"
                onClick={cycleRepeat}
                className={`p-2 rounded-full transition ${
                  repeat !== 'off' ? 'text-[#25D366]' : 'text-[#8696A0] hover:text-white'
                }`}
                aria-label="Cycle repeat mode"
              >
                {repeat === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
              </button>
            </div>

            {/* Volume */}
            <div className="flex items-center gap-3 px-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (volume > 0) {
                    setMutedPrevVol(volume);
                    setVolume(0);
                  } else {
                    setVolume(mutedPrevVol || 0.8);
                  }
                }}
                className="text-[#8696A0] hover:text-white"
                aria-label="Mute or unmute"
              >
                {volume <= 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="flex-1 accent-[#25D366] h-1 bg-white/15 rounded-full cursor-pointer"
                aria-label="Volume"
              />
              {onOpenHub && (
                <button
                  type="button"
                  onClick={() => {
                    setFullPlayerOpen(false);
                    onOpenHub();
                  }}
                  className="text-[11px] font-bold text-[#25D366] hover:underline shrink-0"
                >
                  Open Hub
                </button>
              )}
            </div>
          </div>
        )}

        {panel === 'lyrics' && (
          <div className="w-full max-w-lg self-stretch mx-auto space-y-3 py-2">
            {lyricsLoading ? (
              <div className="py-16 flex flex-col items-center gap-2 text-xs text-[#AEBAC1]">
                <Loader2 className="w-6 h-6 animate-spin text-[#25D366]" />
                <span>Looking up licensed lyrics...</span>
              </div>
            ) : lyricsText ? (
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#25D366]">
                  Lyrics · Source: {lyricsSource}
                </p>
                <p className="text-sm leading-7 text-[#E9EDEF] whitespace-pre-line font-medium">
                  {lyricsText}
                </p>
              </div>
            ) : (
              <div className="py-16 text-center space-y-2">
                <FileText className="w-8 h-8 mx-auto text-[#8696A0]" />
                <p className="text-sm font-bold text-white">Lyrics not available</p>
                <p className="text-xs text-[#8696A0]">
                  No verified lyrics were found for &ldquo;{nexusTrack.title}&rdquo;.
                </p>
              </div>
            )}
          </div>
        )}

        {panel === 'queue' && (
          <div className="w-full max-w-lg self-stretch mx-auto space-y-3 py-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                Playback Queue ({nexusQueue.length})
              </h3>
              {nexusQueue.length > 1 && (
                <button
                  type="button"
                  onClick={clearQueue}
                  className="text-[11px] font-semibold text-rose-300 hover:underline"
                >
                  Clear Up Next
                </button>
              )}
            </div>
            <div className="space-y-2">
              {nexusQueue.map((item) => {
                const active = item.id === nexusTrack.id;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl p-2.5 border flex items-center gap-3 ${
                      active
                        ? 'bg-[#25D366]/15 border-[#25D366]/50'
                        : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.07]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void playNexusTrack(item, nexusQueue)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#111B21] shrink-0">
                        {item.artworkUrl ? (
                          <img src={item.artworkUrl} alt={item.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#25D366]">
                            <Disc3 className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className={`text-xs font-bold truncate ${active ? 'text-[#25D366]' : 'text-white'}`}>
                          {item.title}
                        </p>
                        <p className="text-[11px] text-[#8696A0] truncate">{item.artist}</p>
                      </div>
                    </button>
                    {!active && (
                      <button
                        type="button"
                        onClick={() => removeFromQueue(item.id)}
                        className="p-1.5 text-[#8696A0] hover:text-rose-400"
                        aria-label="Remove from queue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
