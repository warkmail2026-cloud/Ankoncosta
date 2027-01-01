import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  ExternalLink,
  Heart,
  History,
  Library,
  Loader2,
  Music,
  Play,
  Search,
  Share2,
  Unlink,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Conversation,
  DiscoverModuleConfig,
  SpotifyAlbumItem,
  SpotifyArtistItem,
  SpotifyTrackAttachment,
  SpotifyTrackItem,
  UserMusicPrefsRecord,
} from '../../types';
import {
  consumeSpotifyRedirectParams,
  disconnectSpotifyAccount,
  fetchSpotifyStatus,
  fetchSpotifyUserLibrary,
  getSafeSpotifyEmbedUrl,
  openSpotifyConnectPopup,
  recordRecentMusicTrack,
  searchSpotifyCatalog,
  SpotifyConnectionStatus,
  subscribeToUserMusicPrefs,
  toggleFavoriteMusicTrack,
  trackToAttachment,
} from '../../services/spotifyMusicService';

interface DiscoverMusicTabProps {
  currentUid: string;
  moduleConfig: DiscoverModuleConfig;
  conversations: Conversation[];
  initialSearchQuery?: string;
  onShareTrackToPost?: (track: SpotifyTrackAttachment) => void;
  onShareTrackToChat?: (track: SpotifyTrackAttachment, convId: string) => Promise<void>;
}

function formatTrackDuration(ms: number): string {
  if (!ms || ms <= 0) return '';
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const DiscoverMusicTab: React.FC<DiscoverMusicTabProps> = ({
  currentUid,
  moduleConfig,
  conversations,
  initialSearchQuery = '',
  onShareTrackToPost,
  onShareTrackToChat,
}) => {
  const [status, setStatus] = useState<SpotifyConnectionStatus>({
    configured: true,
    connected: false,
    user: null,
  });
  const [connecting, setConnecting] = useState(false);
  const [subTab, setSubTab] = useState<'search' | 'favorites' | 'recent' | 'library'>('search');
  const [queryText, setQueryText] = useState(initialSearchQuery || '');
  const [searching, setSearching] = useState(false);
  const [tracks, setTracks] = useState<SpotifyTrackItem[]>([]);
  const [artists, setArtists] = useState<SpotifyArtistItem[]>([]);
  const [albums, setAlbums] = useState<SpotifyAlbumItem[]>([]);
  const [librarySaved, setLibrarySaved] = useState<SpotifyTrackItem[]>([]);
  const [libraryRecent, setLibraryRecent] = useState<SpotifyTrackItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [showCallbackInfo, setShowCallbackInfo] = useState(false);
  const [activeEmbedTrack, setActiveEmbedTrack] = useState<SpotifyTrackAttachment | null>(null);
  const [shareChatTrack, setShareChatTrack] = useState<SpotifyTrackAttachment | null>(null);

  const [musicPrefs, setMusicPrefs] = useState<UserMusicPrefsRecord>({
    uid: currentUid,
    favoriteTracks: [],
    recentTracks: [],
    discoverNotificationPrefs: {
      likes: true,
      commentsAndReplies: true,
      follows: true,
      shares: true,
      videoActivity: true,
    },
    updatedAtMs: 0,
  });

  useEffect(() => {
    let active = true;
    const redirectResult = consumeSpotifyRedirectParams();
    if (redirectResult?.status === 'error' && redirectResult.error) {
      setErrorMsg(redirectResult.error);
    }
    void fetchSpotifyStatus()
      .then((next) => {
        if (!active) return;
        setStatus(next);
        if (redirectResult?.status === 'success' && next.connected) {
          setSubTab('library');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUid]);

  useEffect(() => {
    return subscribeToUserMusicPrefs(currentUid, setMusicPrefs);
  }, [currentUid]);

  useEffect(() => {
    if (initialSearchQuery.trim()) {
      setQueryText(initialSearchQuery);
      void runSearch(initialSearchQuery);
    }
  }, [initialSearchQuery]);

  const runSearch = async (text = queryText) => {
    const clean = text.trim();
    if (!clean) return;
    setSearching(true);
    setErrorMsg('');
    try {
      const res = await searchSpotifyCatalog(clean, ['track', 'artist', 'album'], 12);
      setTracks(res.tracks);
      setArtists(res.artists);
      setAlbums(res.albums);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Spotify search unavailable.');
    } finally {
      setSearching(false);
    }
  };

  const loadSpotifyLibrary = async () => {
    setLoadingLibrary(true);
    try {
      const res = await fetchSpotifyUserLibrary();
      setLibrarySaved(res.savedTracks);
      setLibraryRecent(res.recentTracks);
      if (res.error) {
        setErrorMsg(res.error);
      }
      if (!res.connected) {
        setStatus((prev) => ({ ...prev, connected: false, user: null }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Spotify library.');
    } finally {
      setLoadingLibrary(false);
    }
  };

  const handleConnectSpotify = async () => {
    setConnecting(true);
    setErrorMsg('');
    try {
      const connectedUser = await openSpotifyConnectPopup();
      const updated = await fetchSpotifyStatus();
      const nextStatus: SpotifyConnectionStatus = updated.connected
        ? updated
        : {
            ...updated,
            connected: Boolean(connectedUser),
            user: connectedUser ?? updated.user,
          };
      setStatus(nextStatus);
      setSubTab('library');
      if (nextStatus.connected) {
        void loadSpotifyLibrary();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not connect Spotify.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectSpotify = async () => {
    setErrorMsg('');
    try {
      await disconnectSpotifyAccount();
      setStatus((prev) => ({ ...prev, connected: false, user: null }));
      setLibrarySaved([]);
      setLibraryRecent([]);
      if (subTab === 'library') setSubTab('search');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not disconnect Spotify.');
    }
  };

  const handleCopyCallbackUrl = async () => {
    if (!status.callbackUrl) return;
    try {
      await navigator.clipboard.writeText(status.callbackUrl);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 2000);
      return;
    } catch {
      // Fallback for restricted iframe/WebView contexts
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = status.callbackUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 2000);
    } catch {
      setErrorMsg('Unable to copy automatically. Select and copy the Redirect URI manually.');
    }
  };

  useEffect(() => {
    if (subTab === 'library' && status.connected) {
      void loadSpotifyLibrary();
    }
  }, [subTab, status.connected]);

  const handlePlayEmbed = async (track: SpotifyTrackAttachment) => {
    setActiveEmbedTrack(track);
    try {
      const updated = await recordRecentMusicTrack(musicPrefs, track);
      setMusicPrefs(updated);
    } catch {
      // non-fatal
    }
  };

  const renderTrackRow = (track: SpotifyTrackAttachment, durationMs?: number) => {
    const isFav = musicPrefs.favoriteTracks.some((t) => t.trackId === track.trackId);
    const isPlaying = activeEmbedTrack?.trackId === track.trackId;
    return (
      <div
        key={track.trackId}
        className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          {track.albumArtUrl ? (
            <img
              src={track.albumArtUrl}
              alt={track.trackName}
              className="w-11 h-11 rounded-lg object-cover shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center shrink-0">
              <Music className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#E9EDEF] truncate">{track.trackName}</p>
            <p className="text-[11px] text-[#8696A0] truncate">
              {track.artistName}
              {track.albumName ? ` · ${track.albumName}` : ''}
              {durationMs ? ` · ${formatTrackDuration(durationMs)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handlePlayEmbed(track)}
            className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 ${
              isPlaying
                ? 'bg-[#1DB954] text-[#0B141A]'
                : 'bg-[#202C33] text-[#E9EDEF] hover:bg-[#1DB954] hover:text-[#0B141A]'
            }`}
          >
            <Play className="w-3 h-3 fill-current" />
            <span>{isPlaying ? 'Playing' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={() => void toggleFavoriteMusicTrack(musicPrefs, track)}
            className={`p-1.5 rounded-lg ${isFav ? 'text-rose-400' : 'text-[#8696A0] hover:text-[#E9EDEF]'}`}
            title={isFav ? 'Remove from favorites' : 'Save favorite'}
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
          </button>
          {onShareTrackToPost && (
            <button
              type="button"
              onClick={() => onShareTrackToPost(track)}
              className="p-1.5 rounded-lg text-[#8696A0] hover:text-[#25D366]"
              title="Share to Discover Post"
            >
              <Share2 className="w-4 h-4" />
            </button>
          )}
          {onShareTrackToChat && conversations.length > 0 && (
            <button
              type="button"
              onClick={() => setShareChatTrack(track)}
              className="px-2 py-1 rounded-lg bg-[#202C33] text-[10px] font-semibold text-[#E9EDEF]"
            >
              Chat
            </button>
          )}
          <a
            href={track.spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1.5 rounded-lg text-[#8696A0] hover:text-[#1DB954]"
            title="Open in Spotify"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  };

  if (!moduleConfig.spotifyEnabled) {
    return (
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center space-y-2">
        <Music className="w-8 h-8 text-[#8696A0] mx-auto" />
        <p className="text-sm font-semibold text-[#E9EDEF]">Spotify Integration Paused</p>
        <p className="text-xs text-[#8696A0]">
          Spotify discovery has been disabled by your platform administrator.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Spotify Account Connection Header */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center shrink-0">
              <Disc3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
                Spotify Music Discovery
              </h3>
              <p className="text-[11px] text-[#8696A0] truncate">
                {status.connected && status.user
                  ? `Connected as ${status.user.displayName}`
                  : status.configured
                    ? 'Search songs, artists & albums, embed tracks, or link your Spotify account'
                    : 'Server SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET required to activate Spotify search'}
              </p>
            </div>
          </div>

          {status.configured && (
            status.connected ? (
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-full bg-[#1DB954]/15 text-[#1DB954] text-[11px] font-semibold flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5" />
                  Connected
                </span>
                <button
                  type="button"
                  onClick={() => void handleDisconnectSpotify()}
                  className="px-3 py-1.5 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {status.callbackUrl && (
                  <button
                    type="button"
                    onClick={() => setShowCallbackInfo((v) => !v)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#202C33] text-[11px] font-medium text-[#8696A0] hover:text-[#E9EDEF]"
                  >
                    {showCallbackInfo ? 'Hide URI' : 'Redirect URI'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleConnectSpotify()}
                  className="px-4 py-2 rounded-full bg-[#1DB954] hover:bg-[#1aa34a] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music className="w-3.5 h-3.5" />}
                  <span>{connecting ? 'Connecting...' : 'Connect Spotify'}</span>
                </button>
              </div>
            )
          )}
        </div>

        {status.callbackUrl && (!status.connected || Boolean(errorMsg)) && (showCallbackInfo || Boolean(errorMsg)) && (
          <div className="pt-2.5 border-t border-[#222E35] flex items-center justify-between gap-2 text-[11px]">
            <div className="min-w-0 flex-1">
              <span className="text-[#8696A0] mr-1.5">Spotify Redirect URI:</span>
              <code className="text-[#E9EDEF] bg-[#0B141A] px-1.5 py-0.5 rounded border border-[#222E35] break-all">
                {status.callbackUrl}
              </code>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCallbackUrl()}
              className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] font-semibold flex items-center gap-1 shrink-0"
              title="Copy Redirect URI"
            >
              {copiedCallback ? <Check className="w-3 h-3 text-[#25D366]" /> : <Copy className="w-3 h-3" />}
              <span>{copiedCallback ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'search', label: 'Search Catalog', icon: Search },
            { id: 'favorites', label: `Favorites (${musicPrefs.favoriteTracks.length})`, icon: Heart },
            { id: 'recent', label: `Recent (${musicPrefs.recentTracks.length})`, icon: History },
            ...(status.connected
              ? [{ id: 'library' as const, label: 'My Spotify Library', icon: Library }]
              : []),
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                active
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-[#111B21] border border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Embedded Official Spotify Player (with Safe Fallback) */}
      {activeEmbedTrack && (() => {
        const safeEmbedUrl = getSafeSpotifyEmbedUrl(activeEmbedTrack);
        return (
          <div className="rounded-2xl bg-[#111B21] border border-[#1DB954]/40 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#1DB954] truncate">
                Now Playing: {activeEmbedTrack.trackName} — {activeEmbedTrack.artistName}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {activeEmbedTrack.spotifyUrl && (
                  <a
                    href={activeEmbedTrack.spotifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-medium text-[#8696A0] hover:text-[#1DB954] inline-flex items-center gap-1"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setActiveEmbedTrack(null)}
                  className="text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {safeEmbedUrl ? (
              <iframe
                title={`Spotify Player ${activeEmbedTrack.trackName}`}
                src={safeEmbedUrl}
                width="100%"
                height="152"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                loading="lazy"
                className="rounded-xl border-0 bg-[#0B141A]"
              />
            ) : (
              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 space-y-2">
                <p className="text-[11px] text-amber-200">
                  Embedded Spotify player is unavailable for this track.
                </p>
                {activeEmbedTrack.previewUrl ? (
                  <audio controls src={activeEmbedTrack.previewUrl} className="w-full h-9" />
                ) : activeEmbedTrack.spotifyUrl ? (
                  <a
                    href={activeEmbedTrack.spotifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1DB954] text-[#0B141A] text-xs font-bold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Track Link</span>
                  </a>
                ) : (
                  <p className="text-[11px] text-[#8696A0]">No preview audio available.</p>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
          {errorMsg}
        </div>
      )}

      {/* SEARCH CATALOG */}
      {subTab === 'search' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search songs, artists, or albums on Spotify..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#111B21] border border-[#222E35] focus:border-[#1DB954] focus:outline-none text-xs text-[#E9EDEF]"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !queryText.trim()}
              className="h-10 px-4 rounded-xl bg-[#1DB954] text-[#0B141A] text-xs font-bold disabled:opacity-50"
            >
              {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Search'}
            </button>
          </form>

          {tracks.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#8696A0]">Tracks</p>
              {tracks.map((tr) => renderTrackRow(trackToAttachment(tr), tr.durationMs))}
            </div>
          )}

          {artists.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#8696A0]">Artists</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {artists.slice(0, 6).map((ar) => (
                  <a
                    key={ar.id}
                    href={ar.spotifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-3 rounded-xl bg-[#111B21] border border-[#222E35] hover:border-[#1DB954]/50 flex items-center gap-2.5"
                  >
                    {ar.imageUrl ? (
                      <img
                        src={ar.imageUrl}
                        alt={ar.name}
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#202C33] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#E9EDEF] truncate">{ar.name}</p>
                      <p className="text-[10px] text-[#8696A0] truncate">
                        {ar.followersCount.toLocaleString()} followers
                      </p>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {albums.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#8696A0]">Albums</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {albums.slice(0, 6).map((al) => (
                  <a
                    key={al.id}
                    href={al.spotifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-3 rounded-xl bg-[#111B21] border border-[#222E35] hover:border-[#1DB954]/50 flex items-center gap-2.5"
                  >
                    {al.imageUrl ? (
                      <img
                        src={al.imageUrl}
                        alt={al.name}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-[#202C33] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#E9EDEF] truncate">{al.name}</p>
                      <p className="text-[10px] text-[#8696A0] truncate">{al.artists}</p>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {!searching && tracks.length === 0 && artists.length === 0 && albums.length === 0 && (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
              Search any song title, artist, or album on Spotify to listen, save favorites, or share to posts &amp; chats.
            </div>
          )}
        </div>
      )}

      {/* FAVORITES */}
      {subTab === 'favorites' && (
        <div className="space-y-2">
          {musicPrefs.favoriteTracks.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
              No favorite tracks saved yet. Tap the heart icon on any Spotify track to save it here.
            </div>
          ) : (
            musicPrefs.favoriteTracks.map((tr) => renderTrackRow(tr, tr.durationMs))
          )}
        </div>
      )}

      {/* RECENT */}
      {subTab === 'recent' && (
        <div className="space-y-2">
          {musicPrefs.recentTracks.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
              Tracks you play or preview will appear here for quick replay.
            </div>
          ) : (
            musicPrefs.recentTracks.map((tr) => renderTrackRow(tr, tr.durationMs))
          )}
        </div>
      )}

      {/* USER SPOTIFY LIBRARY */}
      {subTab === 'library' && (
        <div className="space-y-4">
          {loadingLibrary ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#1DB954]" />
            </div>
          ) : (
            <>
              {librarySaved.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8696A0]">Liked Songs on Spotify</p>
                  {librarySaved.map((tr) => renderTrackRow(trackToAttachment(tr), tr.durationMs))}
                </div>
              )}
              {libraryRecent.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8696A0]">Recently Played on Spotify</p>
                  {libraryRecent.map((tr) => renderTrackRow(trackToAttachment(tr), tr.durationMs))}
                </div>
              )}
              {librarySaved.length === 0 && libraryRecent.length === 0 && (
                <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                  No tracks returned from your Spotify library yet.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Share Track to Chat Modal */}
      {shareChatTrack && onShareTrackToChat && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-[#E9EDEF]">Share Track to Chat</h3>
              <button type="button" onClick={() => setShareChatTrack(null)} className="text-[#8696A0]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {conversations.slice(0, 12).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={async () => {
                    await onShareTrackToChat(shareChatTrack, c.id);
                    setShareChatTrack(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] hover:bg-[#202C33] text-left text-xs font-semibold text-[#E9EDEF]"
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface SpotifyTrackPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTrack: (track: SpotifyTrackAttachment) => void;
}

export const SpotifyTrackPickerModal: React.FC<SpotifyTrackPickerModalProps> = ({
  isOpen,
  onClose,
  onSelectTrack,
}) => {
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SpotifyTrackItem[]>([]);
  const [err, setErr] = useState('');

  if (!isOpen) return null;

  const doSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    setLoading(true);
    setErr('');
    try {
      const res = await searchSpotifyCatalog(q.trim(), ['track'], 10);
      setResults(res.tracks);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Spotify search unavailable.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[125] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3 max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-display font-bold text-[#E9EDEF]">Attach Spotify Track</h3>
          <button type="button" onClick={onClose} className="text-[#8696A0] hover:text-[#E9EDEF]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={doSearch} className="flex gap-2">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search Spotify track or artist..."
            className="flex-1 h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
          />
          <button
            type="submit"
            disabled={loading || !q.trim()}
            className="px-3.5 h-9 rounded-xl bg-[#1DB954] text-[#0B141A] text-xs font-bold"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Find'}
          </button>
        </form>

        {err && <p className="text-xs text-amber-300">{err}</p>}

        <div className="flex-1 overflow-y-auto space-y-2">
          {results.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                onSelectTrack(trackToAttachment(t));
                onClose();
              }}
              className="w-full p-2.5 rounded-xl bg-[#0B141A] hover:bg-[#202C33] flex items-center gap-2.5 text-left"
            >
              {t.albumArtUrl && (
                <img src={t.albumArtUrl} alt={t.name} className="w-9 h-9 rounded-lg object-cover shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#E9EDEF] truncate">{t.name}</p>
                <p className="text-[10px] text-[#8696A0] truncate">{t.artists}</p>
              </div>
              <span className="text-[11px] font-bold text-[#1DB954]">Select</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
