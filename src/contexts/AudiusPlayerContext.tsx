import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { auth } from '../firebase';
import { AudiusTrack, resolveAudiusStreamUrl } from '../services/audiusMusicService';
import {
  type NexusTrack,
  audiusTrackToNexusTrack,
  broadcastMusicActivity,
  fetchFallbackStreamTrack,
  incrementNexusTrackPlay,
  recordMusicTrackPlayInLibrary,
} from '../services/nexusMusicService';

export type RepeatMode = 'off' | 'all' | 'one';

interface PersistedPlayerState {
  currentTrack: NexusTrack | null;
  queue: NexusTrack[];
  currentIndex: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  currentTime: number;
}

interface AudiusPlayerContextType {
  // Backward-compatible Audius fields
  currentTrack: AudiusTrack | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  queue: AudiusTrack[];
  currentIndex: number;
  playTrack: (track: AudiusTrack, queueList?: AudiusTrack[]) => Promise<void>;
  togglePlayPause: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  seekTo: (sec: number) => void;
  setVolume: (vol: number) => void;
  closePlayer: () => void;

  // NEXUS MUSIC PRO full unified engine
  nexusTrack: NexusTrack | null;
  nexusQueue: NexusTrack[];
  shuffle: boolean;
  repeat: RepeatMode;
  playbackError: string;
  playNexusTrack: (track: NexusTrack, queueList?: NexusTrack[]) => Promise<void>;
  addToQueue: (track: NexusTrack) => void;
  removeFromQueue: (trackId: string) => void;
  clearQueue: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setActivityIdentity: (name: string, avatar?: string) => void;
  fullPlayerOpen: boolean;
  setFullPlayerOpen: (open: boolean) => void;
}

const STORAGE_KEY = 'nexus_music_pro_player_v1';

function nexusToAudiusCompat(t: NexusTrack | null): AudiusTrack | null {
  if (!t) return null;
  return {
    id: t.id,
    title: t.title,
    duration: t.durationSec || 0,
    genre: t.genre || 'Music',
    release_date: t.releaseDate,
    artwork: { '480x480': t.artworkUrl, '150x150': t.artworkUrl },
    user: {
      id: t.artistId || t.artist,
      name: t.artist,
      handle: t.artist.toLowerCase().replace(/\s+/g, '_'),
      profile_picture: { '150x150': t.artistAvatarUrl || t.artworkUrl },
    },
    play_count: t.playCount || 0,
    favorite_count: t.favoriteCount || 0,
    repost_count: 0,
    stream_url: t.streamUrl,
  };
}

const AudiusPlayerContext = createContext<AudiusPlayerContextType | null>(null);

export const AudiusPlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [nexusTrack, setNexusTrack] = useState<NexusTrack | null>(null);
  const [nexusQueue, setNexusQueue] = useState<NexusTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [playbackError, setPlaybackError] = useState('');
  const [fullPlayerOpen, setFullPlayerOpen] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<NexusTrack[]>([]);
  const indexRef = useRef(0);
  const shuffleRef = useRef(false);
  const repeatRef = useRef<RepeatMode>('off');
  const trackRef = useRef<NexusTrack | null>(null);
  const fallbackTriedRef = useRef<Set<string>>(new Set());
  const identityRef = useRef<{ name: string; avatar?: string }>({ name: 'NEXUS Listener' });
  const lastPersistRef = useRef(0);

  queueRef.current = nexusQueue;
  indexRef.current = currentIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;
  trackRef.current = nexusTrack;

  const setActivityIdentity = useCallback((name: string, avatar?: string) => {
    identityRef.current = { name: name || 'NEXUS Listener', avatar };
  }, []);

  const persistState = useCallback((overrideTime?: number) => {
    try {
      const payload: PersistedPlayerState = {
        currentTrack: trackRef.current,
        queue: queueRef.current.slice(0, 60),
        currentIndex: indexRef.current,
        volume: audioRef.current?.volume ?? volume,
        shuffle: shuffleRef.current,
        repeat: repeatRef.current,
        currentTime: overrideTime ?? audioRef.current?.currentTime ?? 0,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [volume]);

  const updateMediaSession = useCallback((track: NexusTrack | null) => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !track) return;
    try {
      const artwork = track.artworkUrl
        ? [
            { src: track.artworkUrl, sizes: '192x192', type: 'image/jpeg' },
            { src: track.artworkUrl, sizes: '512x512', type: 'image/jpeg' },
          ]
        : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'NEXUS MUSIC PRO',
        artwork,
      });
    } catch {
      // MediaMetadata unsupported in older webviews
    }
  }, []);

  const playNexusTrack = useCallback(
    async (track: NexusTrack, queueList?: NexusTrack[]) => {
      const audio = audioRef.current;
      if (!audio) return;
      setPlaybackError('');
      setIsBuffering(true);
      setNexusTrack(track);
      trackRef.current = track;

      if (queueList && queueList.length > 0) {
        setNexusQueue(queueList);
        queueRef.current = queueList;
        const idx = queueList.findIndex((t) => t.id === track.id);
        const safeIdx = idx >= 0 ? idx : 0;
        setCurrentIndex(safeIdx);
        indexRef.current = safeIdx;
      } else {
        const existingIdx = queueRef.current.findIndex((t) => t.id === track.id);
        if (existingIdx >= 0) {
          setCurrentIndex(existingIdx);
          indexRef.current = existingIdx;
        } else {
          const updated = [track, ...queueRef.current].slice(0, 80);
          setNexusQueue(updated);
          queueRef.current = updated;
          setCurrentIndex(0);
          indexRef.current = 0;
        }
      }

      updateMediaSession(track);

      try {
        let streamUrl = track.streamUrl || track.previewUrl || '';
        if (!streamUrl && track.provider === 'audius') {
          streamUrl = await resolveAudiusStreamUrl(track.providerTrackId || track.id.replace(/^audius_/, ''));
        }
        if (!streamUrl) {
          const fb = await fetchFallbackStreamTrack(track.title, track.artist);
          if (fb && fb.streamUrl) {
            streamUrl = fb.streamUrl;
          } else {
            throw new Error('No playable licensed stream is available for this track right now.');
          }
        }

        audio.src = streamUrl;
        audio.load();
        await audio.play();
        setIsPlaying(true);
        setIsBuffering(false);
        persistState(0);

        const uid = auth.currentUser?.uid || '';
        if (uid) {
          void incrementNexusTrackPlay(track, uid);
          void recordMusicTrackPlayInLibrary(uid, track);
          void broadcastMusicActivity({
            uid,
            userName: identityRef.current.name,
            userAvatar: identityRef.current.avatar,
            track,
            isPlaying: true,
          });
        }
      } catch (err) {
        // Automatic provider fallback once per track
        if (!fallbackTriedRef.current.has(track.id)) {
          fallbackTriedRef.current.add(track.id);
          const fb = await fetchFallbackStreamTrack(track.title, track.artist);
          if (fb && fb.streamUrl && fb.streamUrl !== track.streamUrl) {
            try {
              audio.src = fb.streamUrl;
              audio.load();
              await audio.play();
              setIsPlaying(true);
              setIsBuffering(false);
              setPlaybackError('');
              return;
            } catch {
              // fall through to error state
            }
          }
        }
        setIsPlaying(false);
        setIsBuffering(false);
        setPlaybackError(
          err instanceof Error ? err.message : 'Unable to play this track. Try another song.'
        );
      }
    },
    [persistState, updateMediaSession]
  );

  const nextTrack = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    if (shuffleRef.current && q.length > 1) {
      let pick = Math.floor(Math.random() * q.length);
      if (pick === indexRef.current) pick = (pick + 1) % q.length;
      setCurrentIndex(pick);
      indexRef.current = pick;
      void playNexusTrack(q[pick], q);
      return;
    }
    const nextIdx = (indexRef.current + 1) % q.length;
    setCurrentIndex(nextIdx);
    indexRef.current = nextIdx;
    void playNexusTrack(q[nextIdx], q);
  }, [playNexusTrack]);

  const previousTrack = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 4) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const q = queueRef.current;
    if (q.length === 0) return;
    const prevIdx = (indexRef.current - 1 + q.length) % q.length;
    setCurrentIndex(prevIdx);
    indexRef.current = prevIdx;
    void playNexusTrack(q[prevIdx], q);
  }, [playNexusTrack]);

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !trackRef.current) return;
    if (!audio.paused) {
      audio.pause();
      setIsPlaying(false);
      persistState();
      const uid = auth.currentUser?.uid || '';
      if (uid && trackRef.current) {
        void broadcastMusicActivity({
          uid,
          userName: identityRef.current.name,
          userAvatar: identityRef.current.avatar,
          track: trackRef.current,
          isPlaying: false,
        });
      }
    } else {
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setPlaybackError('');
          const uid = auth.currentUser?.uid || '';
          if (uid && trackRef.current) {
            void broadcastMusicActivity({
              uid,
              userName: identityRef.current.name,
              userAvatar: identityRef.current.avatar,
              track: trackRef.current,
              isPlaying: true,
            });
          }
        })
        .catch(() => {
          if (trackRef.current) {
            void playNexusTrack(trackRef.current, queueRef.current);
          }
        });
    }
  }, [persistState, playNexusTrack]);

  const seekTo = useCallback((sec: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(sec)) return;
    const clamped = Math.max(0, Math.min(audio.duration || sec, sec));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const setVolume = useCallback((vol: number) => {
    const v = Math.max(0, Math.min(1, vol));
    setVolumeState(v);
    if (audioRef.current) {
      audioRef.current.volume = v;
    }
    persistState();
  }, [persistState]);

  const closePlayer = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setIsPlaying(false);
    setIsBuffering(false);
    setNexusTrack(null);
    trackRef.current = null;
    setFullPlayerOpen(false);
    setPlaybackError('');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const addToQueue = useCallback((track: NexusTrack) => {
    setNexusQueue((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      const next = [...prev, track].slice(0, 80);
      queueRef.current = next;
      return next;
    });
  }, []);

  const removeFromQueue = useCallback((trackId: string) => {
    setNexusQueue((prev) => {
      const next = prev.filter((t) => t.id !== trackId);
      queueRef.current = next;
      return next;
    });
  }, []);

  const clearQueue = useCallback(() => {
    const active = trackRef.current ? [trackRef.current] : [];
    setNexusQueue(active);
    queueRef.current = active;
    setCurrentIndex(0);
    indexRef.current = 0;
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      shuffleRef.current = !prev;
      return !prev;
    });
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeat((prev) => {
      const next: RepeatMode = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      repeatRef.current = next;
      return next;
    });
  }, []);

  // Initialize persistent HTMLAudioElement + restore saved state + MediaSession controls
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = volume;
    audioRef.current = audio;

    // Restore persisted playback state without auto-playing (mobile autoplay policy)
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as PersistedPlayerState;
        if (typeof saved.volume === 'number') {
          const v = Math.max(0, Math.min(1, saved.volume));
          setVolumeState(v);
          audio.volume = v;
        }
        if (saved.shuffle) setShuffle(true);
        if (saved.repeat) setRepeat(saved.repeat);
        if (saved.currentTrack) {
          setNexusTrack(saved.currentTrack);
          trackRef.current = saved.currentTrack;
          setNexusQueue(Array.isArray(saved.queue) ? saved.queue : [saved.currentTrack]);
          setCurrentIndex(saved.currentIndex || 0);
          setCurrentTime(saved.currentTime || 0);
          setDuration(saved.currentTrack.durationSec || 0);
          if (saved.currentTrack.streamUrl) {
            audio.src = saved.currentTrack.streamUrl;
          }
          updateMediaSession(saved.currentTrack);
        }
      }
    } catch {
      // ignore corrupted storage
    }

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      const now = Date.now();
      if (now - lastPersistRef.current > 4000) {
        lastPersistRef.current = now;
        persistState(audio.currentTime);
      }
      if ('mediaSession' in navigator && 'setPositionState' in navigator.mediaSession && audio.duration > 0) {
        try {
          navigator.mediaSession.setPositionState({
            duration: audio.duration,
            playbackRate: audio.playbackRate || 1,
            position: Math.min(audio.duration, audio.currentTime),
          });
        } catch {
          // ignore
        }
      }
    };
    const onDurationChange = () => setDuration(audio.duration || 0);
    const onWaiting = () => setIsBuffering(true);
    const onPlaying = () => {
      setIsBuffering(false);
      setIsPlaying(true);
    };
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      if (repeatRef.current === 'one' && trackRef.current) {
        audio.currentTime = 0;
        void audio.play().catch(() => {});
        return;
      }
      const q = queueRef.current;
      if (q.length > 1 || repeatRef.current === 'all' || shuffleRef.current) {
        nextTrack();
      } else {
        setIsPlaying(false);
      }
    };
    const onError = () => {
      setIsBuffering(false);
      setIsPlaying(false);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    // Wire Android Lock Screen & Notification MediaSession controls
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
        navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
        navigator.mediaSession.setActionHandler('previoustrack', () => previousTrack());
        navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack());
        navigator.mediaSession.setActionHandler('seekto', (details) => {
          if (typeof details.seekTime === 'number') seekTo(details.seekTime);
        });
      } catch {
        // unsupported action handlers
      }
    }

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playTrack = useCallback(
    async (track: AudiusTrack, queueList?: AudiusTrack[]) => {
      const nTrack = audiusTrackToNexusTrack(track);
      const nQueue = queueList?.map(audiusTrackToNexusTrack);
      await playNexusTrack(nTrack, nQueue);
    },
    [playNexusTrack]
  );

  return (
    <AudiusPlayerContext.Provider
      value={{
        currentTrack: nexusToAudiusCompat(nexusTrack),
        isPlaying,
        isBuffering,
        currentTime,
        duration,
        volume,
        queue: nexusQueue.map((t) => nexusToAudiusCompat(t)!),
        currentIndex,
        playTrack,
        togglePlayPause,
        nextTrack,
        previousTrack,
        seekTo,
        setVolume,
        closePlayer,
        nexusTrack,
        nexusQueue,
        shuffle,
        repeat,
        playbackError,
        playNexusTrack,
        addToQueue,
        removeFromQueue,
        clearQueue,
        toggleShuffle,
        cycleRepeat,
        setActivityIdentity,
        fullPlayerOpen,
        setFullPlayerOpen,
      }}
    >
      {children}
    </AudiusPlayerContext.Provider>
  );
};

const dummyAudiusContext: AudiusPlayerContextType = {
  currentTrack: null,
  isPlaying: false,
  isBuffering: false,
  currentTime: 0,
  duration: 0,
  volume: 0.85,
  queue: [],
  currentIndex: 0,
  playTrack: async () => {},
  togglePlayPause: () => {},
  nextTrack: () => {},
  previousTrack: () => {},
  seekTo: () => {},
  setVolume: () => {},
  closePlayer: () => {},
  nexusTrack: null,
  nexusQueue: [],
  shuffle: false,
  repeat: 'off',
  playbackError: '',
  playNexusTrack: async () => {},
  addToQueue: () => {},
  removeFromQueue: () => {},
  clearQueue: () => {},
  toggleShuffle: () => {},
  cycleRepeat: () => {},
  setActivityIdentity: () => {},
  fullPlayerOpen: false,
  setFullPlayerOpen: () => {},
};

export const useAudiusPlayer = () => {
  const ctx = useContext(AudiusPlayerContext);
  return ctx || dummyAudiusContext;
};
