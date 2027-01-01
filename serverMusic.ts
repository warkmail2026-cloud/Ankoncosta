import type express from 'express';
import { verifyAdminAccess } from './serverAi.ts';

// =============================================================================
// NEXUS MUSIC PRO — Multi-Provider Legitimate Music Catalogue & Lyrics Backend
// Providers:
//  1. Audius Open Discovery Pool (full-song decentralized streaming, no key)
//  2. iTunes Search API (metadata + artwork + legitimate 30s preview clips)
//  3. Jamendo Open API (optional full-stream CC music; requires JAMENDO_CLIENT_ID)
//  4. LRCLIB Public Lyrics API (synchronized & plain lyrics; honest empty fallback)
//  5. Spotify Official OAuth (handled in serverSpotify.ts; requires env credentials)
//
// Zero scraping, zero fake stream URLs, all secrets kept strictly server-side.
// =============================================================================

const AUDIUS_NODES = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];

export type MusicProviderId = 'nexus' | 'audius' | 'jamendo' | 'itunes' | 'spotify';

export interface NormalizedMusicTrack {
  id: string;
  provider: MusicProviderId;
  providerTrackId: string;
  title: string;
  name: string;
  artist: string;
  artistId?: string;
  artistAvatarUrl?: string;
  album: string;
  albumId?: string;
  genre: string;
  language: string;
  country?: string;
  artworkUrl: string;
  coverUrl: string;
  streamUrl: string;
  previewUrl?: string;
  externalUrl?: string;
  durationSec: number;
  releaseDate?: string;
  isFullStream: boolean;
  playbackLabel: 'Full Stream' | '30s Preview' | 'NEXUS Licensed' | 'External Only';
  playCount: number;
  favoriteCount: number;
  isPremiumOnly?: boolean;
  isFeatured?: boolean;
}

export interface NormalizedMusicArtist {
  id: string;
  provider: MusicProviderId;
  name: string;
  handle: string;
  bio?: string;
  avatarUrl: string;
  coverUrl?: string;
  followerCount: number;
  trackCount: number;
  verified?: boolean;
}

export interface NormalizedMusicAlbum {
  id: string;
  provider: MusicProviderId;
  title: string;
  artist: string;
  artworkUrl: string;
  releaseDate?: string;
  genre?: string;
  trackCount: number;
  externalUrl?: string;
}

export interface NormalizedMusicPlaylist {
  id: string;
  provider: MusicProviderId;
  title: string;
  description: string;
  ownerName: string;
  artworkUrl: string;
  trackCount: number;
  isAlbum?: boolean;
}

interface ITunesResult {
  trackId?: number;
  collectionId?: number;
  artistId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  trackViewUrl?: string;
  collectionViewUrl?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  trackTimeMillis?: number;
  trackCount?: number;
  country?: string;
}

interface AudiusRawTrack {
  id?: string;
  title?: string;
  duration?: number;
  genre?: string;
  mood?: string;
  release_date?: string;
  artwork?: { '150x150'?: string; '480x480'?: string; '1000x1000'?: string };
  user?: {
    id?: string;
    name?: string;
    handle?: string;
    profile_picture?: { '150x150'?: string; '1000x1000'?: string };
    verified?: boolean;
  };
  play_count?: number;
  favorite_count?: number;
}

interface AudiusRawUser {
  id?: string;
  name?: string;
  handle?: string;
  bio?: string;
  follower_count?: number;
  track_count?: number;
  verified?: boolean;
  profile_picture?: { '150x150'?: string; '1000x1000'?: string };
  cover_photo?: { '640x'?: string; '2000x'?: string };
}

interface AudiusRawPlaylist {
  id?: string;
  playlist_name?: string;
  description?: string;
  is_album?: boolean;
  artwork?: { '480x480'?: string; '150x150'?: string };
  user?: { name?: string; handle?: string };
  track_count?: number;
}

interface JamendoTrack {
  id?: string;
  name?: string;
  duration?: number;
  artist_name?: string;
  artist_id?: string;
  album_name?: string;
  album_id?: string;
  album_image?: string;
  image?: string;
  audio?: string;
  audiodownload_allowed?: boolean;
  releasedate?: string;
  shareurl?: string;
  musicinfo?: { tags?: { genres?: string[]; instruments?: string[] }; lang?: string };
}

const REGION_QUERIES: Record<string, { label: string; itunesTerm: string; audiusGenre?: string; lang: string }> = {
  bengali: { label: 'Bengali Music', itunesTerm: 'bangla', lang: 'Bengali' },
  hindi: { label: 'Hindi Music', itunesTerm: 'Bollywood Hindi hits', lang: 'Hindi' },
  english: { label: 'English Music', itunesTerm: 'English pop hits', lang: 'English' },
  korean: { label: 'Korean Music', itunesTerm: 'K-Pop Korean hits', lang: 'Korean' },
  international: { label: 'International Music', itunesTerm: 'Global chart hits', lang: 'International' },
};

const shelfCache = new Map<string, { atMs: number; payload: unknown }>();
const SHELF_CACHE_TTL_MS = 5 * 60 * 1000;

function safeHttpUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'NexusChatPro-Music/1.0' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function audiusQuery<T>(endpoint: string, params: Record<string, string> = {}): Promise<T | null> {
  const qs = new URLSearchParams({ app_name: 'NexusChatAI360', ...params }).toString();
  for (const node of AUDIUS_NODES) {
    const json = await fetchJsonWithTimeout<{ data?: T }>(`${node}/v1${endpoint}?${qs}`, 4200);
    if (json && json.data !== undefined) {
      return json.data;
    }
  }
  return null;
}

function mapAudiusTrack(t: AudiusRawTrack): NormalizedMusicTrack | null {
  const id = String(t.id || '').trim();
  if (!id) return null;
  const art = safeHttpUrl(t.artwork?.['480x480'] || t.artwork?.['1000x1000'] || t.artwork?.['150x150']);
  const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=NexusChatAI360`;
  const title = String(t.title || 'Untitled Track').trim();
  return {
    id: `audius_${id}`,
    provider: 'audius',
    providerTrackId: id,
    title,
    name: title,
    artist: String(t.user?.name || 'Unknown Artist').trim(),
    artistId: t.user?.id ? `audius_${t.user.id}` : undefined,
    artistAvatarUrl: safeHttpUrl(t.user?.profile_picture?.['150x150']),
    album: String(t.genre ? `${t.genre} Single` : 'Single'),
    genre: String(t.genre || 'Electronic'),
    language: 'International',
    artworkUrl: art,
    coverUrl: art,
    streamUrl,
    externalUrl: `https://audius.co/track/${encodeURIComponent(id)}`,
    durationSec: Math.max(0, Number(t.duration || 0)),
    releaseDate: String(t.release_date || ''),
    isFullStream: true,
    playbackLabel: 'Full Stream',
    playCount: Number(t.play_count || 0),
    favoriteCount: Number(t.favorite_count || 0),
  };
}

function mapITunesTrack(item: ITunesResult, langHint = 'International'): NormalizedMusicTrack | null {
  const rawId = item.trackId;
  if (!rawId) return null;
  const preview = safeHttpUrl(item.previewUrl);
  const art = safeHttpUrl(String(item.artworkUrl100 || '').replace('100x100bb', '600x600bb'));
  const title = String(item.trackName || 'Untitled Track').trim();
  return {
    id: `itunes_${rawId}`,
    provider: 'itunes',
    providerTrackId: String(rawId),
    title,
    name: title,
    artist: String(item.artistName || 'Unknown Artist').trim(),
    artistId: item.artistId ? `itunes_${item.artistId}` : undefined,
    album: String(item.collectionName || 'Single').trim(),
    albumId: item.collectionId ? `itunes_${item.collectionId}` : undefined,
    genre: String(item.primaryGenreName || 'Pop'),
    language: langHint,
    country: String(item.country || ''),
    artworkUrl: art,
    coverUrl: art,
    streamUrl: preview,
    previewUrl: preview,
    externalUrl: safeHttpUrl(item.trackViewUrl),
    durationSec: Math.round((Number(item.trackTimeMillis) || 30000) / 1000),
    releaseDate: String(item.releaseDate || ''),
    isFullStream: false,
    playbackLabel: preview ? '30s Preview' : 'External Only',
    playCount: 0,
    favoriteCount: 0,
  };
}

function safeHttpsOrHttpUrl(raw: unknown): string {
  const s = safeHttpUrl(raw);
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' && (u.hostname.endsWith('jamendo.com') || u.hostname.endsWith('jamcdn.net'))) {
      u.protocol = 'https:';
    }
    return u.toString();
  } catch {
    return s;
  }
}

function mapJamendoTrack(t: JamendoTrack): NormalizedMusicTrack | null {
  const id = String(t.id || '').trim();
  const streamUrl = safeHttpsOrHttpUrl(t.audio);
  if (!id || !streamUrl || !streamUrl.startsWith('https://')) return null;
  const rawArt = safeHttpsOrHttpUrl(t.album_image || t.image);
  const art = rawArt.startsWith('https://') ? rawArt : '';
  const title = String(t.name || 'Untitled').trim();
  return {
    id: `jamendo_${id}`,
    provider: 'jamendo',
    providerTrackId: id,
    title,
    name: title,
    artist: String(t.artist_name || 'Unknown Artist').trim(),
    artistId: t.artist_id ? `jamendo_${t.artist_id}` : undefined,
    album: String(t.album_name || 'Jamendo Release').trim(),
    albumId: t.album_id ? `jamendo_${t.album_id}` : undefined,
    genre: String(t.musicinfo?.tags?.genres?.[0] || 'Indie'),
    language: String(t.musicinfo?.lang || 'International'),
    artworkUrl: art,
    coverUrl: art,
    streamUrl,
    externalUrl: safeHttpsOrHttpUrl(t.shareurl),
    durationSec: Math.max(0, Number(t.duration || 0)),
    releaseDate: String(t.releasedate || ''),
    isFullStream: true,
    playbackLabel: 'Full Stream',
    playCount: 0,
    favoriteCount: 0,
  };
}

function dedupeMusicTracks(tracks: NormalizedMusicTrack[]): NormalizedMusicTrack[] {
  const seen = new Set<string>();
  const out: NormalizedMusicTrack[] = [];
  for (const t of tracks) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

function interleaveMusicTracks(
  primary: NormalizedMusicTrack[],
  secondary: NormalizedMusicTrack[],
  maxTotal = 16
): NormalizedMusicTrack[] {
  const out: NormalizedMusicTrack[] = [];
  const maxLen = Math.max(primary.length, secondary.length);
  for (let i = 0; i < maxLen && out.length < maxTotal; i++) {
    if (i < primary.length) out.push(primary[i]);
    if (out.length < maxTotal && i < secondary.length) out.push(secondary[i]);
  }
  return dedupeMusicTracks(out).slice(0, maxTotal);
}

interface JamendoFetchOptions {
  query?: string;
  order?: string;
  featured?: boolean;
  tags?: string;
  limit?: number;
}

async function fetchJamendoCuratedTracks(options: JamendoFetchOptions): Promise<NormalizedMusicTrack[]> {
  const clientId = String(process.env.JAMENDO_CLIENT_ID || '').trim();
  if (!clientId) return [];
  const safeLimit = Math.max(1, Math.min(30, Number(options.limit) || 15));
  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    limit: String(safeLimit),
    include: 'musicinfo',
    audioformat: 'mp32',
  });
  if (options.query?.trim()) {
    params.set('search', options.query.trim());
  }
  if (options.order?.trim()) {
    params.set('order', options.order.trim());
  }
  if (options.featured) {
    params.set('featured', 'true');
  }
  if (options.tags?.trim()) {
    params.set('tags', options.tags.trim());
  }

  const url = `https://api.jamendo.com/v3.0/tracks/?${params.toString()}`;
  const json = await fetchJsonWithTimeout<{ results?: JamendoTrack[] }>(url, 5500);
  const results = Array.isArray(json?.results) ? json!.results : [];
  return results
    .map(mapJamendoTrack)
    .filter((x): x is NormalizedMusicTrack => x !== null);
}

async function searchJamendoTracks(query: string, limit = 15): Promise<NormalizedMusicTrack[]> {
  return fetchJamendoCuratedTracks({ query, limit });
}

async function searchITunesCatalog(term: string, limit = 18, langHint = 'International') {
  const [tracksJson, albumsJson] = await Promise.all([
    fetchJsonWithTimeout<{ results?: ITunesResult[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=${limit}`,
      5500
    ),
    fetchJsonWithTimeout<{ results?: ITunesResult[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&limit=10`,
      5500
    ),
  ]);

  const tracks = (Array.isArray(tracksJson?.results) ? tracksJson!.results : [])
    .map((item) => mapITunesTrack(item, langHint))
    .filter((x): x is NormalizedMusicTrack => x !== null);

  const albums: NormalizedMusicAlbum[] = (Array.isArray(albumsJson?.results) ? albumsJson!.results : [])
    .filter((a) => a.collectionId && a.collectionName)
    .map((a) => ({
      id: `itunes_album_${a.collectionId}`,
      provider: 'itunes',
      title: String(a.collectionName || 'Album'),
      artist: String(a.artistName || 'Artist'),
      artworkUrl: safeHttpUrl(String(a.artworkUrl100 || '').replace('100x100bb', '600x600bb')),
      releaseDate: String(a.releaseDate || ''),
      genre: String(a.primaryGenreName || 'Pop'),
      trackCount: Number(a.trackCount || 0),
      externalUrl: safeHttpUrl(a.collectionViewUrl),
    }));

  return { tracks, albums };
}

export function getMusicProvidersStatus() {
  const hasSpotify = Boolean(
    String(process.env.SPOTIFY_CLIENT_ID || '').trim() &&
      String(process.env.SPOTIFY_CLIENT_SECRET || '').trim()
  );
  const hasJamendo = Boolean(String(process.env.JAMENDO_CLIENT_ID || '').trim());
  return [
    {
      id: 'nexus' as const,
      name: 'NEXUS Licensed Library',
      playback: 'Full Stream',
      configured: true,
      requiresKey: false,
      note: 'Admin-approved & artist-verified uploads stored securely in Firebase Storage.',
    },
    {
      id: 'audius' as const,
      name: 'Audius Open Catalog',
      playback: 'Full Stream',
      configured: true,
      requiresKey: false,
      note: 'Free decentralized music catalog with automatic multi-node fallback.',
    },
    {
      id: 'itunes' as const,
      name: 'iTunes Search API',
      playback: '30s Preview',
      configured: true,
      requiresKey: false,
      note: 'Legitimate metadata, high-res artwork, and 30-second song previews.',
    },
    {
      id: 'jamendo' as const,
      name: 'Jamendo Open API',
      playback: 'Full Stream',
      configured: hasJamendo,
      requiresKey: true,
      envVar: 'JAMENDO_CLIENT_ID',
      note: hasJamendo
        ? 'Connected for full Creative Commons indie streaming, mixes, and fallback playback.'
        : 'Add JAMENDO_CLIENT_ID in AI Studio Secrets for full-length Creative Commons indie tracks.',
    },
    {
      id: 'spotify' as const,
      name: 'Spotify Official API',
      playback: 'External / Embed Only',
      configured: hasSpotify,
      requiresKey: true,
      envVar: 'SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET',
      note: hasSpotify
        ? 'OAuth connected for metadata & official Spotify embeds.'
        : 'Optional: Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in server environment secrets.',
    },
  ];
}

export function registerMusicRoutes(app: express.Application): void {
  // 1. Provider capability status (no secrets leaked)
  app.get('/api/music/providers', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ ok: true, providers: getMusicProvidersStatus() });
  });

  // 2. Unified multi-provider catalog search (songs, artists, albums, playlists)
  app.get('/api/music/search', async (req, res) => {
    const q = String(req.query.q || req.query.query || '').trim();
    const limit = Math.max(5, Math.min(30, Number(req.query.limit) || 20));
    const providerFilter = String(req.query.provider || 'all').trim().toLowerCase();

    if (!q) {
      res.json({ ok: true, provider: 'multi', tracks: [], artists: [], albums: [], playlists: [] });
      return;
    }

    try {
      const [audiusTracksRaw, audiusUsersRaw, audiusPlaylistsRaw, itunesData, jamendoTracks] =
        await Promise.all([
          providerFilter === 'all' || providerFilter === 'audius'
            ? audiusQuery<AudiusRawTrack[]>('/tracks/search', { query: q, limit: String(limit) })
            : Promise.resolve(null),
          providerFilter === 'all' || providerFilter === 'audius'
            ? audiusQuery<AudiusRawUser[]>('/users/search', { query: q, limit: '10' })
            : Promise.resolve(null),
          providerFilter === 'all' || providerFilter === 'audius'
            ? audiusQuery<AudiusRawPlaylist[]>('/playlists/search', { query: q, limit: '10' })
            : Promise.resolve(null),
          providerFilter === 'all' || providerFilter === 'itunes'
            ? searchITunesCatalog(q, limit)
            : Promise.resolve({ tracks: [], albums: [] }),
          providerFilter === 'all' || providerFilter === 'jamendo'
            ? searchJamendoTracks(q, Math.min(20, limit))
            : Promise.resolve([]),
        ]);

      const audiusTracks = (audiusTracksRaw || [])
        .map(mapAudiusTrack)
        .filter((x): x is NormalizedMusicTrack => x !== null);

      const artists: NormalizedMusicArtist[] = (audiusUsersRaw || [])
        .filter((u) => u.id && u.name)
        .map((u) => ({
          id: `audius_${u.id}`,
          provider: 'audius',
          name: String(u.name || 'Artist'),
          handle: String(u.handle || ''),
          bio: String(u.bio || ''),
          avatarUrl: safeHttpUrl(u.profile_picture?.['150x150'] || u.profile_picture?.['1000x1000']),
          coverUrl: safeHttpUrl(u.cover_photo?.['640x'] || u.cover_photo?.['2000x']),
          followerCount: Number(u.follower_count || 0),
          trackCount: Number(u.track_count || 0),
          verified: Boolean(u.verified),
        }));

      const playlists: NormalizedMusicPlaylist[] = (audiusPlaylistsRaw || [])
        .filter((p) => p.id && p.playlist_name)
        .map((p) => ({
          id: `audius_pl_${p.id}`,
          provider: 'audius',
          title: String(p.playlist_name || 'Playlist'),
          description: String(p.description || ''),
          ownerName: String(p.user?.name || 'Creator'),
          artworkUrl: safeHttpUrl(p.artwork?.['480x480'] || p.artwork?.['150x150']),
          trackCount: Number(p.track_count || 0),
          isAlbum: Boolean(p.is_album),
        }));

      // Prioritize full-stream playable tracks first (interleaving Audius + Jamendo), then 30s previews
      const fullStreamTracks =
        providerFilter === 'jamendo'
          ? jamendoTracks
          : interleaveMusicTracks(audiusTracks, jamendoTracks, 40);
      const tracks = dedupeMusicTracks([...fullStreamTracks, ...itunesData.tracks]);

      res.json({
        ok: true,
        provider: 'multi',
        query: q,
        tracks,
        artists,
        albums: itunesData.albums,
        playlists,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Music catalogue search error.',
        tracks: [],
        artists: [],
        albums: [],
        playlists: [],
      });
    }
  });

  // 3. Complete Home Catalog Shelves (cached 5m for fast mobile/low-RAM loading)
  app.get('/api/music/home', async (req, res) => {
    const forceFresh = req.query.fresh === '1';
    const cacheKey = 'home_v2';
    const cached = shelfCache.get(cacheKey);
    if (!forceFresh && cached && Date.now() - cached.atMs < SHELF_CACHE_TTL_MS) {
      res.json(cached.payload);
      return;
    }

    try {
      const [
        trendingRaw,
        popularRaw,
        electronicRaw,
        hipHopRaw,
        topPlaylistsRaw,
        bengaliData,
        hindiData,
        englishData,
        koreanData,
        intlData,
        jamendoPopular,
        jamendoFeatured,
      ] = await Promise.all([
        audiusQuery<AudiusRawTrack[]>('/tracks/trending', { time: 'week', limit: '16' }),
        audiusQuery<AudiusRawTrack[]>('/tracks/trending', { time: 'month', limit: '16' }),
        audiusQuery<AudiusRawTrack[]>('/tracks/trending', { genre: 'Electronic', limit: '12' }),
        audiusQuery<AudiusRawTrack[]>('/tracks/trending', { genre: 'Hip-Hop/Rap', limit: '12' }),
        audiusQuery<AudiusRawPlaylist[]>('/playlists/trending', { limit: '12' }),
        searchITunesCatalog(REGION_QUERIES.bengali.itunesTerm, 12, 'Bengali'),
        searchITunesCatalog(REGION_QUERIES.hindi.itunesTerm, 12, 'Hindi'),
        searchITunesCatalog(REGION_QUERIES.english.itunesTerm, 12, 'English'),
        searchITunesCatalog(REGION_QUERIES.korean.itunesTerm, 12, 'Korean'),
        searchITunesCatalog(REGION_QUERIES.international.itunesTerm, 12, 'International'),
        fetchJamendoCuratedTracks({ order: 'popularity_week_desc', limit: 14 }),
        fetchJamendoCuratedTracks({ featured: true, limit: 12 }),
      ]);

      const trending = (trendingRaw || [])
        .map(mapAudiusTrack)
        .filter((x): x is NormalizedMusicTrack => x !== null);
      const popularAudius = (popularRaw || [])
        .map(mapAudiusTrack)
        .filter((x): x is NormalizedMusicTrack => x !== null);
      const electronic = (electronicRaw || [])
        .map(mapAudiusTrack)
        .filter((x): x is NormalizedMusicTrack => x !== null);
      const hipHop = (hipHopRaw || [])
        .map(mapAudiusTrack)
        .filter((x): x is NormalizedMusicTrack => x !== null);

      // Deduplicate top artists from real trending tracks
      const artistMap = new Map<string, NormalizedMusicArtist>();
      for (const raw of [...(trendingRaw || []), ...(popularRaw || [])]) {
        const uid = String(raw.user?.id || '');
        if (!uid || artistMap.has(uid)) continue;
        artistMap.set(uid, {
          id: `audius_${uid}`,
          provider: 'audius',
          name: String(raw.user?.name || 'Artist'),
          handle: String(raw.user?.handle || ''),
          avatarUrl: safeHttpUrl(raw.user?.profile_picture?.['150x150'] || raw.artwork?.['150x150']),
          followerCount: Number(raw.favorite_count || 0),
          trackCount: 0,
          verified: Boolean(raw.user?.verified),
        });
        if (artistMap.size >= 14) break;
      }

      const playlists: NormalizedMusicPlaylist[] = (topPlaylistsRaw || [])
        .filter((p) => p.id && p.playlist_name)
        .map((p) => ({
          id: `audius_pl_${p.id}`,
          provider: 'audius',
          title: String(p.playlist_name || 'Playlist'),
          description: String(p.description || ''),
          ownerName: String(p.user?.name || 'NEXUS Curator'),
          artworkUrl: safeHttpUrl(p.artwork?.['480x480'] || p.artwork?.['150x150']),
          trackCount: Number(p.track_count || 0),
          isAlbum: Boolean(p.is_album),
        }));

      const indie = dedupeMusicTracks([...jamendoPopular, ...jamendoFeatured]).slice(0, 20);
      const popular = interleaveMusicTracks(popularAudius, jamendoPopular.slice(0, 6), 16);
      const recommended = interleaveMusicTracks(
        popularAudius.slice(0, 10),
        dedupeMusicTracks([...jamendoFeatured, ...jamendoPopular]),
        16
      );
      const dailyMix = dedupeMusicTracks([
        ...interleaveMusicTracks(electronic.slice(0, 7), jamendoFeatured.slice(0, 6), 12),
        ...hipHop.slice(0, 4),
      ]);
      const discoverWeekly = dedupeMusicTracks([
        ...interleaveMusicTracks(hipHop.slice(0, 6), jamendoPopular.slice(4, 11), 10),
        ...popularAudius.slice(4, 10),
      ]);
      const newReleases = dedupeMusicTracks([
        ...bengaliData.tracks.slice(0, 4),
        ...englishData.tracks.slice(0, 4),
        ...jamendoFeatured.slice(0, 4),
        ...trending.slice(0, 6),
      ]);
      const albums = [...intlData.albums.slice(0, 6), ...englishData.albums.slice(0, 4), ...hindiData.albums.slice(0, 4)];
      const globalCharts = [...trending.slice(0, 10), ...intlData.tracks.slice(0, 6)];

      const payload = {
        ok: true,
        generatedAtMs: Date.now(),
        providers: getMusicProvidersStatus(),
        shelves: {
          trending,
          popular,
          newReleases,
          topArtists: Array.from(artistMap.values()),
          popularAlbums: albums,
          recommended,
          dailyMix,
          discoverWeekly,
          indie,
          popularPlaylists: playlists,
          globalCharts,
          bengali: bengaliData.tracks,
          hindi: hindiData.tracks,
          english: englishData.tracks,
          korean: koreanData.tracks,
          international: intlData.tracks,
        },
      };

      shelfCache.set(cacheKey, { atMs: Date.now(), payload });
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load music catalog.',
      });
    }
  });

  // 4. Region / Language / Genre / Indie shelf pagination
  app.get('/api/music/discover', async (req, res) => {
    const category = String(req.query.category || 'trending').trim().toLowerCase();
    const provider = String(req.query.provider || '').trim().toLowerCase();
    const genre = String(req.query.genre || '').trim();
    const limit = Math.max(5, Math.min(30, Number(req.query.limit) || 20));
    try {
      if (category === 'indie' || provider === 'jamendo') {
        const [weeklyPopular, featured] = await Promise.all([
          fetchJamendoCuratedTracks({
            order: 'popularity_week_desc',
            tags: genre || undefined,
            limit,
          }),
          fetchJamendoCuratedTracks({
            featured: true,
            tags: genre || undefined,
            limit: Math.min(15, limit),
          }),
        ]);
        const tracks = dedupeMusicTracks([...weeklyPopular, ...featured]).slice(0, limit);
        res.json({
          ok: true,
          category: 'indie',
          label: genre ? `Indie · ${genre}` : 'Indie & Creative Commons',
          tracks,
          albums: [],
        });
        return;
      }

      if (category in REGION_QUERIES) {
        const reg = REGION_QUERIES[category];
        const data = await searchITunesCatalog(reg.itunesTerm, limit, reg.lang);
        res.json({ ok: true, category, label: reg.label, tracks: data.tracks, albums: data.albums });
        return;
      }

      const [tracksRaw, jamendoGenreTracks] = await Promise.all([
        audiusQuery<AudiusRawTrack[]>('/tracks/trending', {
          genre,
          limit: String(limit),
        }),
        genre
          ? fetchJamendoCuratedTracks({ tags: genre.toLowerCase(), order: 'popularity_week_desc', limit: 10 })
          : Promise.resolve([]),
      ]);
      const audiusTracks = (tracksRaw || [])
        .map(mapAudiusTrack)
        .filter((x): x is NormalizedMusicTrack => x !== null);
      const tracks = interleaveMusicTracks(audiusTracks, jamendoGenreTracks, limit);
      res.json({ ok: true, category, tracks, albums: [] });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Discovery feed unavailable.',
      });
    }
  });

  // 5. Real Lyrics Lookup via LRCLIB public API (never invents fake lyrics)
  app.get('/api/music/lyrics', async (req, res) => {
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    if (!title) {
      res.status(400).json({ ok: false, error: 'Missing track title.' });
      return;
    }
    try {
      const url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}${
        artist ? `&artist_name=${encodeURIComponent(artist)}` : ''
      }`;
      const data = await fetchJsonWithTimeout<{
        plainLyrics?: string;
        syncedLyrics?: string;
        trackName?: string;
        artistName?: string;
      }>(url, 5000);

      if (data && (data.plainLyrics || data.syncedLyrics)) {
        res.json({
          ok: true,
          found: true,
          source: 'LRCLIB',
          plainLyrics: data.plainLyrics || '',
          syncedLyrics: data.syncedLyrics || '',
        });
        return;
      }
      res.json({ ok: true, found: false, plainLyrics: '', syncedLyrics: '' });
    } catch {
      res.json({ ok: true, found: false, plainLyrics: '', syncedLyrics: '' });
    }
  });

  // 6. Track fallback resolver (tries Audius -> Jamendo -> iTunes preview)
  app.get('/api/music/fallback-stream', async (req, res) => {
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    if (!title) {
      res.status(400).json({ ok: false, error: 'Missing title.' });
      return;
    }
    const q = artist ? `${title} ${artist}` : title;
    const [audiusRaw, jamendoTracks, itunesData] = await Promise.all([
      audiusQuery<AudiusRawTrack[]>('/tracks/search', { query: q, limit: '5' }),
      searchJamendoTracks(q, 5),
      searchITunesCatalog(q, 5),
    ]);
    const audiusCandidate = (audiusRaw || [])
      .map(mapAudiusTrack)
      .find((t): t is NormalizedMusicTrack => Boolean(t && t.streamUrl));
    if (audiusCandidate) {
      res.json({ ok: true, track: audiusCandidate });
      return;
    }
    if (jamendoTracks.length > 0) {
      res.json({ ok: true, track: jamendoTracks[0] });
      return;
    }
    const previewCandidate = itunesData.tracks.find((t) => Boolean(t.previewUrl));
    if (previewCandidate) {
      res.json({ ok: true, track: previewCandidate });
      return;
    }
    res.json({ ok: false, track: null, error: 'No licensed fallback stream found for this track.' });
  });

  // 7. Admin-only provider diagnostic summary
  app.get('/api/music/admin/provider-health', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await verifyAdminAccess(req);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 401).json({ ok: false, error: msg });
      return;
    }
    res.json({ ok: true, checkedAtMs: Date.now(), providers: getMusicProvidersStatus() });
  });
}
