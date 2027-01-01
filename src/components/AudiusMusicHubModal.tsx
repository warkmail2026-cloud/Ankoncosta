import React, { useEffect, useState } from 'react';
import {
  Disc3,
  Heart,
  Loader2,
  Music,
  Pause,
  Play,
   Plus,
  Search,
  Share2,
  Sparkles,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import { AudiusTrack, fetchAudiusRecommended, fetchAudiusTrending, searchAudiusTracks } from '../services/audiusMusicService';
import { useAudiusPlayer } from '../contexts/AudiusPlayerContext';
import { Conversation } from '../types';

interface AudiusMusicHubModalProps {
  onClose: () => void;
  conversations: Conversation[];
  onShareTrackToChat?: (track: AudiusTrack, chatId: string) => Promise<void>;
}

function formatDuration(sec: number): string {
  if (!sec || isNaN(sec)) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const AudiusMusicHubModal: React.FC<AudiusMusicHubModalProps> = ({
  onClose,
  conversations,
  onShareTrackToChat,
}) => {
  const { currentTrack, isPlaying, playTrack, togglePlayPause, volume, setVolume } = useAudiusPlayer();

  const [tab, setTab] = useState<'trending' | 'recommended' | 'search' | 'favorites'>('trending');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<AudiusTrack[]>([]);
  const [trending, setTrending] = useState<AudiusTrack[]>([]);
  const [recommended, setRecommended] = useState<AudiusTrack[]>([]);
  const [favorites, setFavorites] = useState<AudiusTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [shareTrack, setShareTrack] = useState<AudiusTrack | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([fetchAudiusTrending(), fetchAudiusRecommended('Electronic')])
      .then(([trend, rec]) => {
        if (!active) return;
        setTrending(trend);
        setRecommended(rec);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load Audius music.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    try {
      const favs = JSON.parse(localStorage.getItem('nexus_audius_favorites') || '[]') as AudiusTrack[];
      setFavorites(favs);
    } catch {
      setFavorites([]);
    }

    return () => {
      active = false;
    };
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError('');
    try {
      const tracks = await searchAudiusTracks(query.trim());
      setSearchResults(tracks);
      setTab('search');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audius search failed.');
    } finally {
      setSearching(false);
    }
  };

  const isFav = (trackId: string) => favorites.some((f) => f.id === trackId);

  const toggleFav = (track: AudiusTrack) => {
    try {
      const favs = JSON.parse(localStorage.getItem('nexus_audius_favorites') || '[]') as AudiusTrack[];
      let next: AudiusTrack[];
      if (isFav(track.id)) {
        next = favs.filter((f) => f.id !== track.id);
      } else {
        next = [track, ...favs];
      }
      localStorage.setItem('nexus_audius_favorites', JSON.stringify(next));
      setFavorites(next);
    } catch {
      // ignore
    }
  };

  const activeList =
    tab === 'trending'
      ? trending
      : tab === 'recommended'
        ? recommended
        : tab === 'search'
          ? searchResults
          : favorites;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6">
      <div className="flex flex-col w-full max-w-4xl h-[90vh] sm:h-[82vh] rounded-3xl bg-[#111B21] border border-[#2A3942] shadow-2xl overflow-hidden text-[#E9EDEF]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#222E35] bg-[#0B141A]">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300">
              <Music className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">NEXUS Audius Free Music</h2>
              <p className="text-[11px] text-[#8696A0]">Official Audius decentralized open music catalog</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#8696A0] hover:text-white hover:bg-white/5 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Sub-tabs */}
        <div className="p-4 border-b border-[#222E35] bg-[#111B21] space-y-3">
          <form onSubmit={(e) => void handleSearch(e)} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-[#8696A0]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search songs, artists, genres on Audius..."
                className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] placeholder:text-[#8696A0] focus:outline-none focus:border-cyan-500/50"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="h-10 px-5 rounded-xl bg-[#00A884] text-[#0B141A] text-xs font-bold hover:bg-[#008f72] disabled:opacity-50 transition"
            >
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {[
              { id: 'trending', label: 'Trending', icon: TrendingUp },
              { id: 'recommended', label: 'Recommended', icon: Sparkles },
              { id: 'search', label: `Search Results (${searchResults.length})`, icon: Search },
              { id: 'favorites', label: `Favorites (${favorites.length})`, icon: Heart },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as typeof tab)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition ${
                    active
                      ? 'bg-[#00A884] text-[#0B141A] font-bold'
                      : 'bg-[#202C33] text-[#8696A0] hover:text-white hover:bg-[#2A3942]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        {/* Track List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-[#8696A0] space-y-2">
              <Loader2 className="h-8 w-8 animate-spin text-[#00A884]" />
              <p className="text-xs">Loading tracks from Audius network...</p>
            </div>
          ) : activeList.length === 0 ? (
            <div className="text-center py-20 text-[#8696A0] text-xs">
              {tab === 'search'
                ? 'No search results found. Try searching for an artist or song.'
                : tab === 'favorites'
                  ? 'No favorite tracks saved yet. Click the heart icon on any song to save it.'
                  : 'No tracks available.'}
            </div>
          ) : (
            activeList.map((track) => {
              const active = currentTrack?.id === track.id;
              const artwork =
                track.artwork?.['150x150'] ||
                track.artwork?.['480x480'] ||
                track.user?.profile_picture?.['150x150'] ||
                '';
              const fav = isFav(track.id);

              return (
                <div
                  key={track.id}
                  className={`flex items-center gap-3 p-3 rounded-2xl border transition ${
                    active
                      ? 'border-[#00A884]/60 bg-[#00A884]/10'
                      : 'border-[#222E35] bg-[#0B141A] hover:bg-[#202C33]/50'
                  }`}
                >
                  <div
                    onClick={() => void playTrack(track, activeList)}
                    className="relative h-12 w-12 shrink-0 rounded-xl bg-[#202C33] overflow-hidden cursor-pointer group"
                  >
                    {artwork ? (
                      <img src={artwork} alt={track.title} className="h-full w-full object-cover" />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center text-cyan-400">
                        <Disc3 className="h-6 w-6" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                      {active && isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 cursor-pointer" onClick={() => void playTrack(track, activeList)}>
                    <div className="text-xs font-bold truncate text-[#E9EDEF]">{track.title}</div>
                    <div className="text-[11px] text-[#8696A0] truncate">
                      {track.user?.name} · {track.genre || 'Music'}
                    </div>
                  </div>

                  <div className="text-[11px] text-[#8696A0] tabular-nums shrink-0">
                    {formatDuration(track.duration)}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleFav(track)}
                      className={`p-2 rounded-xl transition ${fav ? 'text-rose-500' : 'text-[#8696A0] hover:text-white'}`}
                      title="Favorite"
                    >
                      <Heart className={`h-4 w-4 ${fav ? 'fill-current' : ''}`} />
                    </button>
                    {onShareTrackToChat && (
                      <button
                        type="button"
                        onClick={() => setShareTrack(track)}
                        className="p-2 rounded-xl text-[#8696A0] hover:text-cyan-400 transition"
                        title="Share in chat"
                      >
                        <Share2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Share Track to Chat Modal */}
        {shareTrack && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-bold text-white">Share Track in Chat</h3>
                <button type="button" onClick={() => setShareTrack(null)} className="text-[#8696A0] hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="rounded-xl bg-[#0B141A] p-3 text-xs text-slate-300">
                <div className="font-bold text-white">{shareTrack.title}</div>
                <div className="text-[11px] text-[#8696A0]">{shareTrack.user?.name}</div>
              </div>
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                <div className="text-[11px] font-semibold text-[#8696A0] uppercase">Select Conversation</div>
                {conversations.length === 0 ? (
                  <p className="text-xs text-[#8696A0]">No active conversations found.</p>
                ) : (
                  conversations.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        if (onShareTrackToChat && shareTrack) {
                          void onShareTrackToChat(shareTrack, c.id).then(() => {
                            setShareTrack(null);
                            setNotice('Track shared successfully in chat!');
                          });
                        }
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs text-white font-medium truncate"
                    >
                      {c.name || (c.isGroup ? 'Group Chat' : 'Chat')}
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
