import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Disc3,
  Flag,
  Headphones,
  Heart,
  History,
  Home,
  Library,
  Loader2,
  Mic2,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Share2,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAudiusPlayer } from '../../contexts/AudiusPlayerContext';
import type { Conversation } from '../../types';
import {
  type MusicHomeShelves,
  type MusicProviderStatus,
  type NexusAlbum,
  type NexusArtist,
  type NexusMusicActivity,
  type NexusMusicConfig,
  type NexusMusicLibrary,
  type NexusPlaylist,
  type NexusTrack,
  DEFAULT_EMPTY_LIBRARY,
  DEFAULT_NEXUS_MUSIC_CONFIG,
  createNexusPlaylist,
  createNexusTrackRecord,
  deleteNexusPlaylist,
  fetchMusicDiscoverCategory,
  fetchMusicHomeCatalog,
  formatCompactCount,
  formatMusicDuration,
  saveNexusArtistProfile,
  searchMusicCatalog,
  submitCopyrightReport,
  subscribeFriendsListeningActivity,
  subscribeMyArtistSubmissions,
  subscribeNexusAlbums,
  subscribeNexusArtists,
  subscribeNexusMusicConfig,
  subscribePublicPlaylists,
  subscribePublishedNexusTracks,
  subscribeUserMusicLibrary,
  subscribeUserPlaylists,
  toggleFollowMusicArtist,
  toggleLikeMusicTrack,
  toggleSaveMusicAlbum,
  updateNexusPlaylist,
  uploadMusicMediaFile,
} from '../../services/nexusMusicService';

export interface NexusMusicProViewProps {
  currentUid: string;
  userName: string;
  userAvatar?: string;
  hasPremiumAccess: boolean;
  conversations: Conversation[];
  onClose: () => void;
  onShareToChat: (text: string, chatId: string) => Promise<void>;
  onOpenSubscription?: () => void;
}

type MusicTab = 'home' | 'search' | 'library' | 'artist';
type LibrarySubTab = 'liked' | 'playlists' | 'albums' | 'artists' | 'recent' | 'history';

const EMPTY_SHELVES: MusicHomeShelves = {
  trending: [],
  popular: [],
  newReleases: [],
  topArtists: [],
  popularAlbums: [],
  recommended: [],
  dailyMix: [],
  discoverWeekly: [],
  indie: [],
  popularPlaylists: [],
  globalCharts: [],
  bengali: [],
  hindi: [],
  english: [],
  korean: [],
  international: [],
};

export const NexusMusicProView: React.FC<NexusMusicProViewProps> = ({
  currentUid,
  userName,
  userAvatar,
  hasPremiumAccess,
  conversations,
  onClose,
  onShareToChat,
  onOpenSubscription,
}) => {
  const {
    nexusTrack,
    isPlaying,
    playNexusTrack,
    togglePlayPause,
    addToQueue,
    setActivityIdentity,
    setFullPlayerOpen,
  } = useAudiusPlayer();

  const [tab, setTab] = useState<MusicTab>('home');
  const [libraryTab, setLibraryTab] = useState<LibrarySubTab>('liked');
  const [config, setConfig] = useState<NexusMusicConfig>(DEFAULT_NEXUS_MUSIC_CONFIG);
  const [providers, setProviders] = useState<MusicProviderStatus[]>([]);
  const [shelves, setShelves] = useState<MusicHomeShelves>(EMPTY_SHELVES);
  const [nexusTracks, setNexusTracks] = useState<NexusTrack[]>([]);
  const [nexusArtists, setNexusArtists] = useState<NexusArtist[]>([]);
  const [nexusAlbums, setNexusAlbums] = useState<NexusAlbum[]>([]);
  const [publicPlaylists, setPublicPlaylists] = useState<NexusPlaylist[]>([]);
  const [myPlaylists, setMyPlaylists] = useState<NexusPlaylist[]>([]);
  const [mySubmissions, setMySubmissions] = useState<NexusTrack[]>([]);
  const [friendsActivity, setFriendsActivity] = useState<NexusMusicActivity[]>([]);
  const [library, setLibrary] = useState<NexusMusicLibrary>(DEFAULT_EMPTY_LIBRARY(currentUid));

  const [loadingHome, setLoadingHome] = useState(true);
  const [homeError, setHomeError] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // Search & discovery state
  const [queryText, setQueryText] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');
  const [searching, setSearching] = useState(false);
  const [discoverHeading, setDiscoverHeading] = useState('');
  const [searchTracks, setSearchTracks] = useState<NexusTrack[]>([]);
  const [searchArtists, setSearchArtists] = useState<NexusArtist[]>([]);
  const [searchAlbums, setSearchAlbums] = useState<NexusAlbum[]>([]);
  const [searchPlaylists, setSearchPlaylists] = useState<NexusPlaylist[]>([]);
  const [failedArtUrls, setFailedArtUrls] = useState<Record<string, true>>({});

  // Detail views & modals
  const [activeArtist, setActiveArtist] = useState<NexusArtist | null>(null);
  const [activePlaylist, setActivePlaylist] = useState<NexusPlaylist | null>(null);
  const [sharePayload, setSharePayload] = useState<{ label: string; text: string } | null>(null);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<NexusTrack | null>(null);
  const [reportTrack, setReportTrack] = useState<NexusTrack | null>(null);
  const [reportReason, setReportReason] = useState('');

  // Create playlist modal state
  const [newPlTitle, setNewPlTitle] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [newPlPublic, setNewPlPublic] = useState(true);
  const [newPlCollab, setNewPlCollab] = useState(false);

  // Artist studio form
  const [artistNameInput, setArtistNameInput] = useState(userName || '');
  const [artistBio, setArtistBio] = useState('');
  const [artistGenre, setArtistGenre] = useState('Pop');
  const [artistCountry, setArtistCountry] = useState('Bangladesh');
  const [subTitle, setSubTitle] = useState('');
  const [subAlbum, setSubAlbum] = useState('');
  const [subGenre, setSubGenre] = useState('Pop');
  const [subLang, setSubLang] = useState('Bengali');
  const [subCopyright, setSubCopyright] = useState('');
  const [subLicense, setSubLicense] = useState('Original Creator Rights — Licensed for NEXUS MUSIC');
  const [subAudioUrl, setSubAudioUrl] = useState('');
  const [subCoverUrl, setSubCoverUrl] = useState('');
  const [subAudioFile, setSubAudioFile] = useState<File | null>(null);
  const [subCoverFile, setSubCoverFile] = useState<File | null>(null);
  const [subBusy, setSubBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  useEffect(() => {
    setActivityIdentity(userName, userAvatar);
  }, [userName, userAvatar, setActivityIdentity]);

  const loadHome = useCallback(async (fresh = false) => {
    setLoadingHome(true);
    setHomeError('');
    try {
      const data = await fetchMusicHomeCatalog(fresh);
      if (data.ok && data.shelves) {
        setShelves(data.shelves);
        setProviders(data.providers || []);
      }
    } catch (err) {
      setHomeError(err instanceof Error ? err.message : 'Unable to load music catalog.');
    } finally {
      setLoadingHome(false);
    }
  }, []);

  useEffect(() => {
    void loadHome(false);
    const unsubs = [
      subscribeNexusMusicConfig(setConfig),
      subscribePublishedNexusTracks(setNexusTracks),
      subscribeNexusArtists(setNexusArtists),
      subscribeNexusAlbums(setNexusAlbums),
      subscribePublicPlaylists(setPublicPlaylists),
      subscribeFriendsListeningActivity(setFriendsActivity),
      subscribeUserMusicLibrary(currentUid, setLibrary),
      subscribeUserPlaylists(currentUid, setMyPlaylists),
      subscribeMyArtistSubmissions(currentUid, setMySubmissions),
    ];
    return () => unsubs.forEach((u) => u());
  }, [currentUid, loadHome]);

  const handlePlay = useCallback(
    async (track: NexusTrack, queueList?: NexusTrack[]) => {
      if (track.isPremiumOnly && !hasPremiumAccess && !config.freeCanPlayPremiumTracks) {
        setNotice({
          ok: false,
          msg: `"${track.title}" is a Premium-only track. Upgrade your NEXUS plan to unlock full access.`,
        });
        return;
      }
      if (nexusTrack?.id === track.id) {
        togglePlayPause();
        return;
      }
      await playNexusTrack(track, queueList);
    },
    [config.freeCanPlayPremiumTracks, hasPremiumAccess, nexusTrack?.id, playNexusTrack, togglePlayPause]
  );

  const handleToggleLike = useCallback(
    async (track: NexusTrack) => {
      if (!currentUid) return;
      const updated = await toggleLikeMusicTrack(currentUid, library, track);
      setLibrary(updated);
    },
    [currentUid, library]
  );

  const filterTracksByProvider = useCallback(
    (list: NexusTrack[] | undefined): NexusTrack[] => {
      if (!Array.isArray(list) || list.length === 0) return [];
      return list.filter((t) => config.enabledProviders?.[t.provider] !== false);
    },
    [config.enabledProviders]
  );

  const markArtworkFailed = useCallback((url: string) => {
    if (!url) return;
    setFailedArtUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const handleSearch = async (e?: React.FormEvent, overrideTerm?: string) => {
    e?.preventDefault();
    const term = (overrideTerm ?? queryText).trim();
    if (!term) return;
    setSearching(true);
    setDiscoverHeading('');
    try {
      const res = await searchMusicCatalog(term, providerFilter);
      // Merge local published NEXUS tracks matching the query
      const qLower = term.toLowerCase();
      const localMatches = nexusTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(qLower) ||
          t.artist.toLowerCase().includes(qLower) ||
          t.genre.toLowerCase().includes(qLower) ||
          t.language.toLowerCase().includes(qLower)
      );
      setSearchTracks(filterTracksByProvider([...localMatches, ...res.tracks]));
      setSearchArtists(res.artists);
      setSearchAlbums(res.albums);
      setSearchPlaylists(res.playlists);
      setTab('search');
    } finally {
      setSearching(false);
    }
  };

  const handleDiscoverCategory = useCallback(
    async (category: string, label: string, genre?: string) => {
      setSearching(true);
      setDiscoverHeading(label);
      setTab('search');
      try {
        const res = await fetchMusicDiscoverCategory(category, { genre, limit: 30 });
        setSearchTracks(filterTracksByProvider(res.tracks));
        setSearchArtists([]);
        setSearchAlbums(res.albums || []);
        setSearchPlaylists([]);
      } finally {
        setSearching(false);
      }
    },
    [filterTracksByProvider]
  );

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlTitle.trim() || !currentUid) return;
    await createNexusPlaylist({
      ownerUid: currentUid,
      ownerName: userName,
      title: newPlTitle,
      description: newPlDesc,
      isPublic: newPlPublic,
      isCollaborative: newPlCollab,
    });
    setNewPlTitle('');
    setNewPlDesc('');
    setNotice({ ok: true, msg: 'Playlist created and saved to Firebase.' });
  };

  const handleAddTrackToPlaylist = async (pl: NexusPlaylist, track: NexusTrack) => {
    const existing = Array.isArray(pl.tracks) ? pl.tracks : [];
    if (existing.some((t) => t.id === track.id)) {
      setNotice({ ok: true, msg: `Already in "${pl.title}".` });
      setPlaylistPickerTrack(null);
      return;
    }
    const nextTracks = [track, ...existing].slice(0, 100);
    await updateNexusPlaylist(pl.id, {
      tracks: nextTracks,
      trackIds: nextTracks.map((t) => t.id),
      trackCount: nextTracks.length,
      artworkUrl: pl.artworkUrl || track.artworkUrl,
    });
    setPlaylistPickerTrack(null);
    setNotice({ ok: true, msg: `Added "${track.title}" to "${pl.title}".` });
  };

  const handleSaveArtistProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid || !artistNameInput.trim()) return;
    await saveNexusArtistProfile({
      id: `nxart_${currentUid}`,
      provider: 'nexus',
      name: artistNameInput.trim(),
      handle: artistNameInput.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      bio: artistBio,
      genre: artistGenre,
      country: artistCountry,
      avatarUrl: userAvatar || '',
      followerCount: 0,
      trackCount: mySubmissions.length,
      ownerUid: currentUid,
      verified: false,
    });
    setNotice({ ok: true, msg: 'Artist profile saved!' });
  };

  const handleSubmitArtistSong = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid || !subTitle.trim() || !subCopyright.trim()) return;
    setSubBusy(true);
    setUploadProgress(0);
    try {
      let audioUrl = subAudioUrl.trim();
      let coverUrl = subCoverUrl.trim();
      if (subAudioFile) {
        audioUrl = await uploadMusicMediaFile(subAudioFile, 'audio', currentUid, setUploadProgress);
      }
      if (subCoverFile) {
        coverUrl = await uploadMusicMediaFile(subCoverFile, 'cover', currentUid);
      }
      if (!audioUrl) {
        setNotice({ ok: false, msg: 'Upload an audio file or provide an authorized HTTPS audio URL.' });
        return;
      }
      await createNexusTrackRecord({
        title: subTitle,
        artist: artistNameInput.trim() || userName,
        artistId: `nxart_${currentUid}`,
        album: subAlbum || 'Single',
        genre: subGenre,
        language: subLang,
        country: artistCountry,
        artworkUrl: coverUrl,
        streamUrl: audioUrl,
        durationSec: 0,
        copyrightOwner: subCopyright,
        licenseInfo: subLicense,
        uploadedByUid: currentUid,
        uploadedByName: userName,
        isAdminUpload: false,
      });
      setSubTitle('');
      setSubAlbum('');
      setSubCopyright('');
      setSubAudioUrl('');
      setSubCoverUrl('');
      setSubAudioFile(null);
      setSubCoverFile(null);
      setNotice({
        ok: true,
        msg: 'Track submitted! It is pending Admin copyright verification before public release.',
      });
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setSubBusy(false);
      setUploadProgress(0);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTrack || !reportReason.trim() || !currentUid) return;
    await submitCopyrightReport({
      trackId: reportTrack.id,
      trackTitle: reportTrack.title,
      artistName: reportTrack.artist,
      reporterUid: currentUid,
      reporterName: userName,
      reason: reportReason,
    });
    setReportTrack(null);
    setReportReason('');
    setNotice({ ok: true, msg: 'Copyright report sent to Admin moderation team.' });
  };

  const allArtistsMerged = useMemo(() => {
    const map = new Map<string, NexusArtist>();
    for (const a of [...nexusArtists, ...shelves.topArtists]) {
      if (!map.has(a.id)) map.set(a.id, a);
    }
    return Array.from(map.values());
  }, [nexusArtists, shelves.topArtists]);

  const allAlbumsMerged = useMemo(
    () => [...nexusAlbums, ...shelves.popularAlbums],
    [nexusAlbums, shelves.popularAlbums]
  );

  const allPlaylistsMerged = useMemo(
    () => [...myPlaylists, ...publicPlaylists, ...shelves.popularPlaylists],
    [myPlaylists, publicPlaylists, shelves.popularPlaylists]
  );

  const renderTrackCard = (track: NexusTrack, list: NexusTrack[]) => {
    const active = nexusTrack?.id === track.id;
    const liked = library.likedTrackIds.includes(track.id);
    const locked = Boolean(track.isPremiumOnly && !hasPremiumAccess && !config.freeCanPlayPremiumTracks);
    const showArtwork = Boolean(track.artworkUrl && !failedArtUrls[track.artworkUrl]);

    return (
      <div
        key={track.id}
        className="w-44 shrink-0 rounded-2xl bg-[#111B21] hover:bg-[#182229] border border-[#2A3942] hover:border-[#25D366]/45 p-3 flex flex-col gap-2 transition-all group"
      >
        <button
          type="button"
          onClick={() => void handlePlay(track, list)}
          className="relative w-full aspect-square rounded-xl overflow-hidden bg-gradient-to-br from-[#18252C] to-[#0B141A] flex items-center justify-center"
        >
          {showArtwork ? (
            <img
              src={track.artworkUrl}
              alt={track.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => markArtworkFailed(track.artworkUrl)}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <Disc3 className="w-10 h-10 text-[#25D366]/70" />
          )}
          <div
            className={`absolute bottom-2 right-2 w-11 h-11 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shadow-lg transition-all ${
              active && isPlaying ? 'opacity-100 scale-100' : 'opacity-95 sm:opacity-0 sm:group-hover:opacity-100 sm:translate-y-1 sm:group-hover:translate-y-0'
            }`}
          >
            {active && isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </div>
          {locked && (
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-amber-500/95 text-[#0B141A] text-[10px] font-black inline-flex items-center gap-0.5">
              <Crown className="w-3 h-3" /> Pro
            </span>
          )}
        </button>

        <div className="min-w-0 space-y-0.5">
          <p className={`text-xs font-bold truncate ${active ? 'text-[#25D366]' : 'text-white'}`}>
            {track.title}
          </p>
          <p className="text-[11px] text-[#8696A0] truncate">{track.artist}</p>
          <p className="text-[10px] text-[#8696A0] truncate tabular-nums">
            <span className="text-[#25D366] font-semibold">{track.playbackLabel}</span>
            {track.durationSec > 0 ? ` · ${formatMusicDuration(track.durationSec)}` : ''}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 pt-0.5">
          <button
            type="button"
            onClick={() => void handleToggleLike(track)}
            className={`min-h-[36px] rounded-lg flex items-center justify-center transition-colors hover:bg-[#202C33] ${
              liked ? 'text-[#25D366]' : 'text-[#8696A0] hover:text-white'
            }`}
            aria-label="Like"
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setPlaylistPickerTrack(track)}
            className="min-h-[36px] rounded-lg flex items-center justify-center text-[#8696A0] hover:text-white hover:bg-[#202C33] transition-colors"
            aria-label="Add to playlist"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              setSharePayload({
                label: track.title,
                text: `🎵 Listen on NEXUS MUSIC PRO: ${track.title} by ${track.artist}${
                  track.externalUrl ? ` (${track.externalUrl})` : ''
                }`,
              })
            }
            className="min-h-[36px] rounded-lg flex items-center justify-center text-[#8696A0] hover:text-[#25D366] hover:bg-[#202C33] transition-colors"
            aria-label="Share song"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  const renderTrackShelf = (
    title: string,
    tracks: NexusTrack[],
    accentTag?: string,
    onSeeAll?: () => void
  ) => {
    if (!tracks || tracks.length === 0) return null;
    return (
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
            <span>{title}</span>
            {accentTag && (
              <span className="text-[11px] font-semibold text-[#25D366]">{accentTag}</span>
            )}
          </h3>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-[11px] text-[#8696A0] tabular-nums">{tracks.length} tracks</span>
            {onSeeAll && (
              <button
                type="button"
                onClick={onSeeAll}
                className="min-h-[36px] px-2 text-xs font-bold text-[#25D366] hover:underline"
              >
                See All
              </button>
            )}
          </div>
        </div>
        <div className="flex gap-3 overflow-x-auto pb-2 ios-scroll custom-scrollbar">
          {tracks.map((t) => renderTrackCard(t, tracks))}
        </div>
      </section>
    );
  };

  const renderTrackRow = (track: NexusTrack, list: NexusTrack[]) => {
    const active = nexusTrack?.id === track.id;
    const liked = library.likedTrackIds.includes(track.id);
    const showArtwork = Boolean(track.artworkUrl && !failedArtUrls[track.artworkUrl]);
    return (
      <div
        key={track.id}
        className={`rounded-xl border p-2.5 flex items-center gap-3 transition-colors ${
          active ? 'bg-[#182229] border-[#25D366]/50' : 'bg-[#111B21] border-[#2A3942] hover:bg-[#182229]'
        }`}
      >
        <button
          type="button"
          onClick={() => void handlePlay(track, list)}
          className="relative w-12 h-12 rounded-xl overflow-hidden bg-gradient-to-br from-[#18252C] to-[#0B141A] shrink-0 flex items-center justify-center"
        >
          {showArtwork ? (
            <img
              src={track.artworkUrl}
              alt={track.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => markArtworkFailed(track.artworkUrl)}
              className="w-full h-full object-cover"
            />
          ) : (
            <Disc3 className="w-5 h-5 text-[#25D366]" />
          )}
          <div className="absolute inset-0 bg-black/35 flex items-center justify-center text-white">
            {active && isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </div>
        </button>
        <button
          type="button"
          onClick={() => void handlePlay(track, list)}
          className="min-w-0 flex-1 text-left py-1"
        >
          <p className={`text-xs font-bold truncate ${active ? 'text-[#25D366]' : 'text-white'}`}>
            {track.title}
          </p>
          <p className="text-[11px] text-[#8696A0] truncate tabular-nums">
            {track.artist} · {track.genre} · <span className="text-[#25D366]">{track.playbackLabel}</span>
          </p>
        </button>
        <span className="hidden sm:inline text-[11px] text-[#8696A0] tabular-nums shrink-0">
          {formatMusicDuration(track.durationSec)}
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => addToQueue(track)}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#8696A0] hover:text-white hover:bg-[#202C33]"
            title="Add to queue"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleLike(track)}
            className={`w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#202C33] ${
              liked ? 'text-[#25D366]' : 'text-[#8696A0] hover:text-white'
            }`}
            aria-label="Like"
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() =>
              setSharePayload({
                label: track.title,
                text: `🎵 Listen on NEXUS MUSIC PRO: ${track.title} by ${track.artist}`,
              })
            }
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#8696A0] hover:text-[#25D366] hover:bg-[#202C33]"
            aria-label="Share song"
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setReportTrack(track)}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#8696A0] hover:text-amber-300 hover:bg-[#202C33]"
            title="Report copyright"
          >
            <Flag className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="nx-fullscreen-shell z-50 bg-[#0B141A] text-[#E9EDEF]">
      {/* Top Header */}
      <header className="nx-edge-header py-3 sm:px-5 bg-[#111B21]/95 backdrop-blur border-b border-[#2A3942] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#25D366] text-[#0B141A] flex items-center justify-center shrink-0">
            <Headphones className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-black text-white truncate">
              NEXUS <span className="text-[#25D366]">MUSIC</span> PRO
            </h1>
            <p className="text-[10px] text-[#8696A0] truncate">
              Licensed streaming · {hasPremiumAccess ? 'Premium Active' : 'Free Access'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!hasPremiumAccess && onOpenSubscription && (
            <button
              type="button"
              onClick={onOpenSubscription}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-bold inline-flex items-center gap-1"
            >
              <Crown className="w-3.5 h-3.5" /> Go Pro
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadHome(true)}
            className="p-2 rounded-xl hover:bg-[#202C33] text-[#AEBAC1]"
            aria-label="Refresh music catalog"
          >
            <RefreshCw className={`w-4 h-4 ${loadingHome ? 'animate-spin text-[#25D366]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[#202C33] text-[#AEBAC1] hover:text-white"
            aria-label="Close music hub"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Notice Banner */}
      {notice && (
        <div
          className={`mx-4 mt-2.5 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 shrink-0 ${
            notice.ok
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              : 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
          }`}
        >
          <span>{notice.msg}</span>
          <button type="button" onClick={() => setNotice(null)} className="shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Single Vertical Scroll Body */}
      <main className="flex-1 min-h-0 overflow-y-auto ios-scroll custom-scrollbar px-4 pt-4 pb-28 space-y-6">
        {/* ================= HOME TAB (ALL 16 REQUESTED SHELVES) ================= */}
        {tab === 'home' && (
          <>
            {/* Friends Currently Listening Bar */}
            {config.showFriendsListening && friendsActivity.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#25D366] flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" /> Friends Listening Now
                </h2>
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {friendsActivity.map((act) => (
                    <button
                      key={act.uid}
                      type="button"
                      onClick={() => void handlePlay(act.track, [act.track])}
                      className="shrink-0 rounded-2xl bg-[#111B21] border border-[#2A3942] hover:border-[#25D366]/45 px-3 py-2 flex items-center gap-2.5 text-left"
                    >
                      <div className="w-8 h-8 rounded-full bg-[#202C33] overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-[#25D366]">
                        {act.userAvatar ? (
                          <img src={act.userAvatar} alt={act.userName} className="w-full h-full object-cover" />
                        ) : (
                          act.userName.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 max-w-[160px]">
                        <p className="text-[11px] font-bold text-white truncate">{act.userName}</p>
                        <p className="text-[10px] text-[#25D366] truncate">
                          {act.isPlaying ? '♪ ' : ''}{act.track.title}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Quick Mood / Language Filters */}
            <div className="flex flex-wrap gap-2">
              {config.enabledProviders?.jamendo !== false && (
                <button
                  type="button"
                  onClick={() => void handleDiscoverCategory('indie', 'Indie & Creative Commons')}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366] hover:text-[#0B141A] border border-[#25D366]/45 text-xs font-bold text-[#25D366] transition-colors"
                >
                  Indie
                </button>
              )}
              {['Bengali', 'Hindi', 'English', 'Korean', 'Lo-Fi', 'Hip-Hop', 'Electronic', 'Chill'].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    setQueryText(tag);
                    void handleSearch(undefined, tag);
                  }}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#111B21] hover:bg-[#25D366] hover:text-[#0B141A] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] transition-colors"
                >
                  {tag}
                </button>
              ))}
            </div>

            {homeError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
                {homeError}
              </div>
            )}

            {loadingHome && shelves.trending.length === 0 ? (
              <div className="py-16 flex flex-col items-center gap-3 text-xs text-[#AEBAC1]">
                <Loader2 className="w-7 h-7 animate-spin text-[#25D366]" />
                <span>Syncing multi-provider music catalogue...</span>
              </div>
            ) : (
              <div className="space-y-6">
                {nexusTracks.length > 0 &&
                  renderTrackShelf('NEXUS Licensed Releases', nexusTracks, 'Official')}
                {renderTrackShelf('Recently Played', library.recentTracks)}
                {renderTrackShelf('Trending Songs', filterTracksByProvider(shelves.trending), 'Full Stream')}
                {renderTrackShelf('Popular Songs', filterTracksByProvider(shelves.popular))}
                {renderTrackShelf('New Releases', filterTracksByProvider(shelves.newReleases))}

                {/* Top Artists */}
                {allArtistsMerged.length > 0 && (
                  <section className="space-y-2.5">
                    <h3 className="text-sm sm:text-base font-extrabold text-white">Top Artists</h3>
                    <div className="flex gap-3 overflow-x-auto pb-2 ios-scroll">
                      {allArtistsMerged.slice(0, 14).map((artist) => (
                        <button
                          key={artist.id}
                          type="button"
                          onClick={() => setActiveArtist(artist)}
                          className="w-28 shrink-0 rounded-2xl bg-[#111B21] hover:bg-[#182229] border border-[#2A3942] p-3 text-center space-y-2 transition"
                        >
                          <div className="w-16 h-16 mx-auto rounded-full overflow-hidden bg-[#202C33] flex items-center justify-center">
                            {artist.avatarUrl && !failedArtUrls[artist.avatarUrl] ? (
                              <img
                                src={artist.avatarUrl}
                                alt={artist.name}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={() => markArtworkFailed(artist.avatarUrl)}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Mic2 className="w-6 h-6 text-[#25D366]" />
                            )}
                          </div>
                          <p className="text-[11px] font-bold text-white truncate">{artist.name}</p>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Popular Albums */}
                {allAlbumsMerged.length > 0 && (
                  <section className="space-y-2.5">
                    <h3 className="text-sm sm:text-base font-extrabold text-white">Popular Albums</h3>
                    <div className="flex gap-3 overflow-x-auto pb-2 ios-scroll">
                      {allAlbumsMerged.slice(0, 14).map((album) => {
                        const saved = library.savedAlbumIds.includes(album.id);
                        return (
                          <div
                            key={album.id}
                            className="w-40 shrink-0 rounded-2xl bg-[#111B21] border border-[#2A3942] p-2.5 space-y-2"
                          >
                            <div className="w-full aspect-square rounded-xl overflow-hidden bg-[#0B141A] flex items-center justify-center">
                              {album.artworkUrl && !failedArtUrls[album.artworkUrl] ? (
                                <img
                                  src={album.artworkUrl}
                                  alt={album.title}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  onError={() => markArtworkFailed(album.artworkUrl)}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Disc3 className="w-10 h-10 text-[#25D366]" />
                              )}
                            </div>
                            <p className="text-xs font-bold text-white truncate">{album.title}</p>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] text-[#8696A0] truncate">{album.artist}</span>
                              <button
                                type="button"
                                onClick={() => void toggleSaveMusicAlbum(currentUid, library, album).then(setLibrary)}
                                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                                  saved ? 'text-[#25D366]' : 'text-[#8696A0] hover:text-white'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {renderTrackShelf('Recommended Music', filterTracksByProvider(shelves.recommended))}
                {renderTrackShelf('Daily Mix', filterTracksByProvider(shelves.dailyMix))}
                {renderTrackShelf('Discover Weekly', filterTracksByProvider(shelves.discoverWeekly))}
                {config.enabledProviders?.jamendo !== false &&
                  renderTrackShelf(
                    'Indie & Creative Commons',
                    filterTracksByProvider(shelves.indie),
                    'Full Stream',
                    () => void handleDiscoverCategory('indie', 'Indie & Creative Commons')
                  )}

                {/* Popular Playlists */}
                {allPlaylistsMerged.length > 0 && (
                  <section className="space-y-2.5">
                    <h3 className="text-sm sm:text-base font-extrabold text-white">Popular Playlists</h3>
                    <div className="flex gap-3 overflow-x-auto pb-2 ios-scroll">
                      {allPlaylistsMerged.slice(0, 14).map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => setActivePlaylist(pl)}
                          className="w-40 shrink-0 text-left rounded-2xl bg-[#111B21] hover:bg-[#182229] border border-[#2A3942] p-2.5 space-y-2 transition"
                        >
                          <div className="w-full aspect-square rounded-xl overflow-hidden bg-[#0B141A] flex items-center justify-center">
                            {pl.artworkUrl && !failedArtUrls[pl.artworkUrl] ? (
                              <img
                                src={pl.artworkUrl}
                                alt={pl.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={() => markArtworkFailed(pl.artworkUrl)}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Library className="w-9 h-9 text-[#25D366]" />
                            )}
                          </div>
                          <p className="text-xs font-bold text-white truncate">{pl.title}</p>
                          <p className="text-[10px] text-[#8696A0] truncate tabular-nums">
                            {pl.ownerName} · {pl.trackCount} songs
                          </p>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {renderTrackShelf('Global Music Charts', filterTracksByProvider(shelves.globalCharts))}
                {renderTrackShelf('Bengali Music', filterTracksByProvider(shelves.bengali), '30s Preview')}
                {renderTrackShelf('Hindi Music', filterTracksByProvider(shelves.hindi), '30s Preview')}
                {renderTrackShelf('English Music', filterTracksByProvider(shelves.english), '30s Preview')}
                {renderTrackShelf('Korean Music', filterTracksByProvider(shelves.korean), '30s Preview')}
                {renderTrackShelf('International Music', filterTracksByProvider(shelves.international), '30s Preview')}

                {/* Provider Transparency Footer */}
                {providers.length > 0 && (
                  <section className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                      Active Streaming Providers
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {providers.map((p) => (
                        <div key={p.id} className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-2.5 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-white truncate">{p.name}</span>
                            <span className={`font-bold shrink-0 ${p.configured ? 'text-[#25D366]' : 'text-amber-300'}`}>
                              {p.configured ? p.playback : 'API Key Needed'}
                            </span>
                          </div>
                          <p className="text-[10px] text-[#8696A0] mt-1">{p.note}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </>
        )}

        {/* ================= SEARCH TAB ================= */}
        {tab === 'search' && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleSearch(e)} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  placeholder="Search songs, artists, albums, genres, languages..."
                  className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-white focus:outline-none focus:border-[#25D366]"
                />
              </div>
              <select
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value)}
                className="h-11 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-white"
              >
                <option value="all">All Providers</option>
                {config.enabledProviders?.audius !== false && (
                  <option value="audius">Audius (Full Stream)</option>
                )}
                {config.enabledProviders?.itunes !== false && (
                  <option value="itunes">iTunes (30s Preview)</option>
                )}
                {config.enabledProviders?.jamendo !== false && (
                  <option value="jamendo">Jamendo (CC Indie Full)</option>
                )}
              </select>
              <button
                type="submit"
                disabled={searching || !queryText.trim()}
                className="h-11 px-5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold"
              >
                {searching ? 'Searching...' : 'Search'}
              </button>
            </form>

            {searching && (
              <div className="py-10 flex flex-col items-center gap-2 text-xs text-[#AEBAC1]">
                <Loader2 className="w-6 h-6 animate-spin text-[#25D366]" />
                <span>Loading tracks...</span>
              </div>
            )}

            {!searching && searchTracks.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366] tabular-nums">
                  {discoverHeading ? `${discoverHeading} (${searchTracks.length})` : `Songs (${searchTracks.length})`}
                </h3>
                {searchTracks.map((t) => renderTrackRow(t, searchTracks))}
              </div>
            )}

            {searchArtists.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                  Artists ({searchArtists.length})
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {searchArtists.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setActiveArtist(a)}
                      className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3 text-center space-y-2"
                    >
                      <div className="w-14 h-14 mx-auto rounded-full overflow-hidden bg-[#202C33]">
                        {a.avatarUrl && <img src={a.avatarUrl} alt={a.name} className="w-full h-full object-cover" />}
                      </div>
                      <p className="text-xs font-bold text-white truncate">{a.name}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {searchAlbums.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                  Albums ({searchAlbums.length})
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {searchAlbums.map((al) => (
                    <div key={al.id} className="rounded-xl bg-[#111B21] border border-[#2A3942] p-2.5 space-y-1.5">
                      <div className="aspect-square rounded-lg overflow-hidden bg-[#0B141A]">
                        {al.artworkUrl && <img src={al.artworkUrl} alt={al.title} className="w-full h-full object-cover" />}
                      </div>
                      <p className="text-xs font-bold text-white truncate">{al.title}</p>
                      <p className="text-[10px] text-[#8696A0] truncate">{al.artist}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {searchPlaylists.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                  Playlists ({searchPlaylists.length})
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {searchPlaylists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setActivePlaylist(pl)}
                      className="text-left rounded-xl bg-[#111B21] border border-[#2A3942] p-3 space-y-1"
                    >
                      <p className="text-xs font-bold text-white truncate">{pl.title}</p>
                      <p className="text-[10px] text-[#8696A0] truncate">
                        {pl.ownerName} · {pl.trackCount} tracks
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!searching && searchTracks.length === 0 && (
              <div className="py-14 text-center text-xs text-[#8696A0]">
                Search across Audius, iTunes, Jamendo, and NEXUS Licensed uploads.
              </div>
            )}
          </div>
        )}

        {/* ================= LIBRARY TAB ================= */}
        {tab === 'library' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'liked', label: `Liked (${library.likedTracks.length})` },
                  { id: 'playlists', label: `Playlists (${myPlaylists.length})` },
                  { id: 'albums', label: `Albums (${library.savedAlbums.length})` },
                  { id: 'artists', label: `Artists (${library.followedArtists.length})` },
                  { id: 'recent', label: 'Recently Played' },
                  { id: 'history', label: 'History' },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setLibraryTab(sub.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                    libraryTab === sub.id
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-[#111B21] border border-[#2A3942] text-[#AEBAC1]'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>

            {libraryTab === 'liked' && (
              <div className="space-y-2">
                {library.likedTracks.length === 0 ? (
                  <p className="text-xs text-[#8696A0] py-8 text-center">No liked songs yet.</p>
                ) : (
                  library.likedTracks.map((t) => renderTrackRow(t, library.likedTracks))
                )}
              </div>
            )}

            {libraryTab === 'playlists' && (
              <div className="space-y-4">
                <form
                  onSubmit={handleCreatePlaylist}
                  className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-2.5"
                >
                  <h3 className="text-xs font-bold text-white">Create Playlist</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Playlist title"
                      value={newPlTitle}
                      onChange={(e) => setNewPlTitle(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="Description (optional)"
                      value={newPlDesc}
                      onChange={(e) => setNewPlDesc(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex gap-4">
                      <label className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={newPlPublic} onChange={(e) => setNewPlPublic(e.target.checked)} className="accent-[#25D366]" />
                        <span>Public</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={newPlCollab} onChange={(e) => setNewPlCollab(e.target.checked)} className="accent-[#25D366]" />
                        <span className="inline-flex items-center gap-1"><Users className="w-3 h-3" /> Collaborative</span>
                      </label>
                    </div>
                    <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] font-bold">
                      + Create
                    </button>
                  </div>
                </form>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {myPlaylists.map((pl) => (
                    <div key={pl.id} className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-3.5 flex items-center justify-between gap-3">
                      <button type="button" onClick={() => setActivePlaylist(pl)} className="min-w-0 flex-1 text-left">
                        <p className="text-sm font-bold text-white truncate">{pl.title}</p>
                        <p className="text-[11px] text-[#8696A0]">
                          {pl.trackCount} songs · {pl.isCollaborative ? 'Collaborative' : pl.isPublic ? 'Public' : 'Private'}
                        </p>
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setSharePayload({
                              label: pl.title,
                              text: `🎶 NEXUS Playlist: "${pl.title}" (${pl.trackCount} tracks) by ${pl.ownerName}`,
                            })
                          }
                          className="p-2 rounded-lg hover:bg-[#202C33] text-[#25D366]"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteNexusPlaylist(pl.id)}
                          className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {libraryTab === 'albums' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {library.savedAlbums.length === 0 ? (
                  <p className="col-span-full text-xs text-[#8696A0] py-8 text-center">No saved albums yet.</p>
                ) : (
                  library.savedAlbums.map((al) => (
                    <div key={al.id} className="rounded-xl bg-[#111B21] border border-[#2A3942] p-2.5 space-y-1.5">
                      <div className="aspect-square rounded-lg overflow-hidden bg-[#0B141A]">
                        {al.artworkUrl && <img src={al.artworkUrl} alt={al.title} className="w-full h-full object-cover" />}
                      </div>
                      <p className="text-xs font-bold text-white truncate">{al.title}</p>
                      <p className="text-[10px] text-[#8696A0] truncate">{al.artist}</p>
                    </div>
                  ))
                )}
              </div>
            )}

            {libraryTab === 'artists' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {library.followedArtists.length === 0 ? (
                  <p className="col-span-full text-xs text-[#8696A0] py-8 text-center">Not following any artists yet.</p>
                ) : (
                  library.followedArtists.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setActiveArtist(a)}
                      className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3 text-center space-y-2"
                    >
                      <div className="w-14 h-14 mx-auto rounded-full overflow-hidden bg-[#202C33]">
                        {a.avatarUrl && <img src={a.avatarUrl} alt={a.name} className="w-full h-full object-cover" />}
                      </div>
                      <p className="text-xs font-bold text-white truncate">{a.name}</p>
                    </button>
                  ))
                )}
              </div>
            )}

            {libraryTab === 'recent' && (
              <div className="space-y-2">
                {library.recentTracks.length === 0 ? (
                  <p className="text-xs text-[#8696A0] py-8 text-center">Play songs to populate Recently Played.</p>
                ) : (
                  library.recentTracks.map((t) => renderTrackRow(t, library.recentTracks))
                )}
              </div>
            )}

            {libraryTab === 'history' && (
              <div className="space-y-2">
                {library.history.length === 0 ? (
                  <p className="text-xs text-[#8696A0] py-8 text-center">No listening history recorded yet.</p>
                ) : (
                  library.history.map((h, i) => (
                    <div key={`${h.track.id}_${i}`} className="rounded-xl bg-[#111B21] border border-[#2A3942] p-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <History className="w-4 h-4 text-[#25D366] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{h.track.title}</p>
                          <p className="text-[10px] text-[#8696A0] truncate">{h.track.artist}</p>
                        </div>
                      </div>
                      <span className="text-[10px] text-[#8696A0] shrink-0">
                        {new Date(h.playedAtMs).toLocaleString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= ARTIST STUDIO TAB ================= */}
        {tab === 'artist' && (
          <div className="space-y-5 max-w-2xl mx-auto">
            <form onSubmit={handleSaveArtistProfile} className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Mic2 className="w-4 h-4 text-[#25D366]" /> Artist Profile
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input type="text" required value={artistNameInput} onChange={(e) => setArtistNameInput(e.target.value)} placeholder="Artist name" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                <input type="text" value={artistGenre} onChange={(e) => setArtistGenre(e.target.value)} placeholder="Primary genre" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                <input type="text" value={artistCountry} onChange={(e) => setArtistCountry(e.target.value)} placeholder="Country" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
              </div>
              <textarea rows={2} value={artistBio} onChange={(e) => setArtistBio(e.target.value)} placeholder="Short artist bio..." className="w-full p-2.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white resize-none" />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#25D366] text-xs font-bold">
                Save Artist Profile
              </button>
            </form>

            {config.allowArtistSubmissions ? (
              <form onSubmit={handleSubmitArtistSong} className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
                <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Upload className="w-4 h-4 text-[#25D366]" /> Submit Song for Approval
                </h2>
                <p className="text-[11px] text-[#8696A0]">
                  Only upload music you own or are licensed to distribute. Admin verifies copyright before public release.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="text" required value={subTitle} onChange={(e) => setSubTitle(e.target.value)} placeholder="Song title" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                  <input type="text" value={subAlbum} onChange={(e) => setSubAlbum(e.target.value)} placeholder="Album name" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                  <input type="text" value={subGenre} onChange={(e) => setSubGenre(e.target.value)} placeholder="Genre" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                  <input type="text" value={subLang} onChange={(e) => setSubLang(e.target.value)} placeholder="Language" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                  <input type="text" required value={subCopyright} onChange={(e) => setSubCopyright(e.target.value)} placeholder="Copyright owner (required)" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                  <input type="text" required value={subLicense} onChange={(e) => setSubLicense(e.target.value)} placeholder="License info (required)" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <label className="rounded-lg bg-[#0B141A] border border-dashed border-[#2A3942] p-2.5 cursor-pointer block">
                    <span className="text-[#8696A0] block mb-1">Audio File (MP3/M4A/WAV ≤ 50MB)</span>
                    <input type="file" accept="audio/*" onChange={(e) => setSubAudioFile(e.target.files?.[0] || null)} className="text-[10px] w-full" />
                  </label>
                  <label className="rounded-lg bg-[#0B141A] border border-dashed border-[#2A3942] p-2.5 cursor-pointer block">
                    <span className="text-[#8696A0] block mb-1">Album Cover (Image ≤ 15MB)</span>
                    <input type="file" accept="image/*" onChange={(e) => setSubCoverFile(e.target.files?.[0] || null)} className="text-[10px] w-full" />
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="url" value={subAudioUrl} onChange={(e) => setSubAudioUrl(e.target.value)} placeholder="Or authorized HTTPS audio URL" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                  <input type="url" value={subCoverUrl} onChange={(e) => setSubCoverUrl(e.target.value)} placeholder="Or cover image HTTPS URL" className="h-9 px-3 rounded-lg bg-[#0B141A] border border-[#2A3942] text-xs text-white" />
                </div>
                {subBusy && uploadProgress > 0 && (
                  <div className="h-1.5 rounded-full bg-[#202C33] overflow-hidden">
                    <div className="h-full bg-[#25D366]" style={{ width: `${uploadProgress}%` }} />
                  </div>
                )}
                <button type="submit" disabled={subBusy} className="px-5 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50">
                  {subBusy ? 'Uploading...' : 'Submit for Admin Review'}
                </button>
              </form>
            ) : (
              <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 text-xs text-[#8696A0]">
                Artist submissions are currently paused by the Admin.
              </div>
            )}

            {/* My Submissions & Listening Analytics */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                My Submissions ({mySubmissions.length})
              </h3>
              {mySubmissions.length === 0 ? (
                <p className="text-xs text-[#8696A0]">No uploaded songs yet.</p>
              ) : (
                mySubmissions.map((t) => (
                  <div key={t.id} className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{t.title}</p>
                      <p className="text-[10px] text-[#8696A0]">
                        Plays: {formatCompactCount(t.playCount)} · Likes: {formatCompactCount(t.favoriteCount)}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                      t.status === 'published'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : t.status === 'rejected' || t.status === 'taken_down'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-amber-500/15 text-amber-300'
                    }`}>
                      {(t.status || 'pending_approval').replace('_', ' ')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav className="nx-edge-footer bg-[#111B21] border-t border-[#2A3942] pt-1.5 grid grid-cols-4 gap-1">
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'search', label: 'Search', icon: Search },
            { id: 'library', label: 'Library', icon: Library },
            { id: 'artist', label: 'Artists', icon: Mic2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[10px] font-bold transition ${
                active ? 'text-[#25D366]' : 'text-[#8696A0] hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* ================= ACTIVE ARTIST MODAL ================= */}
      {activeArtist && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-16 h-16 rounded-full overflow-hidden bg-[#202C33] shrink-0">
                  {activeArtist.avatarUrl && (
                    <img src={activeArtist.avatarUrl} alt={activeArtist.name} className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-white flex items-center gap-1.5 truncate">
                    {activeArtist.name}
                    {activeArtist.verified && <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" />}
                  </h3>
                  <p className="text-xs text-[#8696A0]">
                    {formatCompactCount(activeArtist.followerCount)} followers
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setActiveArtist(null)} className="p-1.5 text-[#8696A0] hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            {activeArtist.bio && <p className="text-xs text-[#AEBAC1] leading-relaxed">{activeArtist.bio}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void toggleFollowMusicArtist(currentUid, library, activeArtist).then(setLibrary)}
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold ${
                  library.followedArtistIds.includes(activeArtist.id)
                    ? 'bg-[#202C33] text-[#25D366] border border-[#25D366]/40'
                    : 'bg-[#25D366] text-[#0B141A]'
                }`}
              >
                {library.followedArtistIds.includes(activeArtist.id) ? 'Following' : 'Follow Artist'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const name = activeArtist.name;
                  setActiveArtist(null);
                  setQueryText(name);
                  void handleSearch(undefined, name);
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#202C33] text-white text-xs font-bold"
              >
                View Songs
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ACTIVE PLAYLIST MODAL ================= */}
      {activePlaylist && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[82vh] flex flex-col rounded-3xl bg-[#111B21] border border-[#2A3942] overflow-hidden">
            <div className="p-4 border-b border-[#2A3942] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-black text-white truncate">{activePlaylist.title}</h3>
                <p className="text-[11px] text-[#8696A0]">
                  {activePlaylist.ownerName} · {activePlaylist.tracks?.length || activePlaylist.trackCount} tracks
                </p>
              </div>
              <button type="button" onClick={() => setActivePlaylist(null)} className="p-1.5 text-[#8696A0] hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {(activePlaylist.tracks || []).length === 0 ? (
                <p className="text-xs text-[#8696A0] text-center py-8">
                  No tracks added yet. Use the + icon on any song to add it here.
                </p>
              ) : (
                (activePlaylist.tracks || []).map((t) => renderTrackRow(t, activePlaylist.tracks || []))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= ADD TO PLAYLIST PICKER ================= */}
      {playlistPickerTrack && (
        <div className="fixed inset-0 z-[65] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white truncate">Add &ldquo;{playlistPickerTrack.title}&rdquo;</h3>
              <button type="button" onClick={() => setPlaylistPickerTrack(null)}><X className="w-4 h-4" /></button>
            </div>
            {myPlaylists.length === 0 ? (
              <p className="text-xs text-[#8696A0]">Create a playlist inside Library first.</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {myPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => void handleAddTrackToPlaylist(pl, playlistPickerTrack)}
                    className="w-full text-left px-3 py-2 rounded-xl bg-[#0B141A] hover:bg-[#202C33] text-xs font-bold text-white"
                  >
                    {pl.title}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= SHARE TO CHAT MODAL ================= */}
      {sharePayload && (
        <div className="fixed inset-0 z-[65] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white truncate">Share &ldquo;{sharePayload.label}&rdquo;</h3>
              <button type="button" onClick={() => setSharePayload(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {conversations.length === 0 ? (
                <p className="text-xs text-[#8696A0]">No chats found.</p>
              ) : (
                conversations.slice(0, 25).map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={async () => {
                      await onShareToChat(sharePayload.text, conv.id);
                      setNotice({ ok: true, msg: `Shared to ${conv.name}!` });
                      setSharePayload(null);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B141A] hover:bg-[#202C33] flex items-center justify-between text-xs text-white"
                  >
                    <span className="truncate font-semibold">{conv.name}</span>
                    <Send className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= COPYRIGHT REPORT MODAL ================= */}
      {reportTrack && (
        <form onSubmit={handleReportSubmit} className="fixed inset-0 z-[65] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Copyright Takedown Report</h3>
              <button type="button" onClick={() => setReportTrack(null)}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-[11px] text-[#8696A0]">
              Reporting: <strong className="text-white">{reportTrack.title}</strong> by {reportTrack.artist}
            </p>
            <textarea
              rows={3}
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain ownership or copyright concern..."
              className="w-full p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white resize-none"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-500 text-[#0B141A] text-xs font-bold">
              Submit Report to Admin
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
