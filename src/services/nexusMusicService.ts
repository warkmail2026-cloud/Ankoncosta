import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytesResumable } from 'firebase/storage';
import { db, storage } from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import type { AudiusTrack } from './audiusMusicService';

// =============================================================================
// NEXUS MUSIC PRO — Types
// =============================================================================

export type MusicProviderId = 'nexus' | 'audius' | 'jamendo' | 'itunes' | 'spotify';
export type MusicTrackStatus = 'published' | 'pending_approval' | 'draft' | 'rejected' | 'taken_down';

export interface NexusTrack {
  id: string;
  provider: MusicProviderId;
  providerTrackId?: string;
  title: string;
  artist: string;
  artistId?: string;
  artistAvatarUrl?: string;
  album: string;
  albumId?: string;
  genre: string;
  language: string;
  country?: string;
  description?: string;
  artworkUrl: string;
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
  // Ownership, copyright & publishing metadata (required for uploaded tracks)
  status?: MusicTrackStatus;
  uploadedByUid?: string;
  uploadedByName?: string;
  copyrightOwner?: string;
  licenseInfo?: string;
  ownershipVerified?: boolean;
  rejectionReason?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface NexusArtist {
  id: string;
  provider: MusicProviderId;
  name: string;
  handle: string;
  bio?: string;
  country?: string;
  genre?: string;
  avatarUrl: string;
  coverUrl?: string;
  followerCount: number;
  trackCount: number;
  verified?: boolean;
  ownerUid?: string;
  createdAtMs?: number;
}

export interface NexusAlbum {
  id: string;
  provider: MusicProviderId;
  title: string;
  artist: string;
  artistId?: string;
  artworkUrl: string;
  releaseDate?: string;
  genre?: string;
  language?: string;
  trackCount: number;
  isFeatured?: boolean;
  isPremiumOnly?: boolean;
  status?: MusicTrackStatus;
  createdByUid?: string;
  externalUrl?: string;
  createdAtMs?: number;
}

export interface NexusPlaylist {
  id: string;
  provider: MusicProviderId;
  title: string;
  description: string;
  ownerUid?: string;
  ownerName: string;
  artworkUrl: string;
  trackCount: number;
  isAlbum?: boolean;
  isPublic?: boolean;
  isCollaborative?: boolean;
  isPremiumOnly?: boolean;
  collaboratorUids?: string[];
  tracks?: NexusTrack[];
  trackIds?: string[];
  updatedAtMs?: number;
  createdAtMs?: number;
}

export interface NexusMusicGenre {
  id: string;
  name: string;
  accentColor: string;
  enabled: boolean;
  order: number;
}

export interface NexusMusicLibrary {
  uid: string;
  likedTracks: NexusTrack[];
  likedTrackIds: string[];
  savedAlbums: NexusAlbum[];
  savedAlbumIds: string[];
  followedArtists: NexusArtist[];
  followedArtistIds: string[];
  recentTracks: NexusTrack[];
  history: Array<{ track: NexusTrack; playedAtMs: number }>;
  updatedAtMs: number;
}

export interface NexusMusicActivity {
  uid: string;
  userName: string;
  userAvatar?: string;
  track: NexusTrack;
  isPlaying: boolean;
  updatedAtMs: number;
}

export interface NexusCopyrightReport {
  id: string;
  trackId: string;
  trackTitle: string;
  artistName: string;
  reporterUid: string;
  reporterName: string;
  reason: string;
  evidenceUrl?: string;
  status: 'open' | 'reviewing' | 'removed' | 'dismissed';
  adminNote?: string;
  createdAtMs: number;
  resolvedAtMs?: number;
}

export interface NexusMusicConfig {
  enabled: boolean;
  freeAccessEnabled: boolean;
  premiumAccessEnabled: boolean;
  freeDailySkipLimit: number;
  freeCanPlayPremiumTracks: boolean;
  allowArtistSubmissions: boolean;
  requireAdminApproval: boolean;
  showFriendsListening: boolean;
  premiumBenefitsText: string;
  enabledProviders: {
    nexus: boolean;
    audius: boolean;
    itunes: boolean;
    jamendo: boolean;
    spotify: boolean;
  };
  featuredTrackIds: string[];
  featuredAlbumIds: string[];
  updatedAtMs: number;
}

export interface MusicProviderStatus {
  id: MusicProviderId;
  name: string;
  playback: string;
  configured: boolean;
  requiresKey: boolean;
  envVar?: string;
  note: string;
}

export interface MusicHomeShelves {
  trending: NexusTrack[];
  popular: NexusTrack[];
  newReleases: NexusTrack[];
  topArtists: NexusArtist[];
  popularAlbums: NexusAlbum[];
  recommended: NexusTrack[];
  dailyMix: NexusTrack[];
  discoverWeekly: NexusTrack[];
  indie: NexusTrack[];
  popularPlaylists: NexusPlaylist[];
  globalCharts: NexusTrack[];
  bengali: NexusTrack[];
  hindi: NexusTrack[];
  english: NexusTrack[];
  korean: NexusTrack[];
  international: NexusTrack[];
}

export interface MusicPlayLogEntry {
  id: string;
  uid: string;
  trackId: string;
  title: string;
  artist: string;
  genre: string;
  language: string;
  provider: MusicProviderId;
  playedAtMs: number;
  dayKey: string;
}

export const DEFAULT_NEXUS_MUSIC_CONFIG: NexusMusicConfig = {
  enabled: true,
  freeAccessEnabled: true,
  premiumAccessEnabled: true,
  freeDailySkipLimit: 0, // 0 = unlimited
  freeCanPlayPremiumTracks: false,
  allowArtistSubmissions: true,
  requireAdminApproval: true,
  showFriendsListening: true,
  premiumBenefitsText:
    'Unlock Premium-only collections, ad-free uninterrupted listening, high-priority streaming, and unlimited offline-friendly caching where permitted.',
  enabledProviders: {
    nexus: true,
    audius: true,
    itunes: true,
    jamendo: true,
    spotify: true,
  },
  featuredTrackIds: [],
  featuredAlbumIds: [],
  updatedAtMs: 0,
};

export const DEFAULT_EMPTY_LIBRARY = (uid: string): NexusMusicLibrary => ({
  uid,
  likedTracks: [],
  likedTrackIds: [],
  savedAlbums: [],
  savedAlbumIds: [],
  followedArtists: [],
  followedArtistIds: [],
  recentTracks: [],
  history: [],
  updatedAtMs: 0,
});

// =============================================================================
// CONVERTERS & HELPERS
// =============================================================================

export function audiusTrackToNexusTrack(t: AudiusTrack): NexusTrack {
  const artworkUrl =
    t.artwork?.['480x480'] ||
    t.artwork?.['1000x1000'] ||
    t.artwork?.['150x150'] ||
    t.user?.profile_picture?.['150x150'] ||
    '';
  return {
    id: t.id.startsWith('audius_') ? t.id : `audius_${t.id}`,
    provider: 'audius',
    providerTrackId: t.id.replace(/^audius_/, ''),
    title: t.title || 'Untitled Track',
    artist: t.user?.name || 'Unknown Artist',
    artistId: t.user?.id ? `audius_${t.user.id}` : undefined,
    artistAvatarUrl: t.user?.profile_picture?.['150x150'] || '',
    album: t.genre ? `${t.genre} Single` : 'Single',
    genre: t.genre || 'Electronic',
    language: 'International',
    artworkUrl,
    streamUrl:
      t.stream_url ||
      `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(t.id.replace(/^audius_/, ''))}/stream?app_name=NexusChatAI360`,
    externalUrl: `https://audius.co/track/${encodeURIComponent(t.id.replace(/^audius_/, ''))}`,
    durationSec: t.duration || 0,
    releaseDate: t.release_date || '',
    isFullStream: true,
    playbackLabel: 'Full Stream',
    playCount: t.play_count || 0,
    favoriteCount: t.favorite_count || 0,
  };
}

export function safeMusicUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export function formatMusicDuration(sec: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatCompactCount(n: number): string {
  if (!n || n < 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.floor(n));
}

// =============================================================================
// BACKEND CATALOG APIs
// =============================================================================

export async function fetchMusicHomeCatalog(fresh = false): Promise<{
  ok: boolean;
  providers: MusicProviderStatus[];
  shelves: MusicHomeShelves;
}> {
  const res = await apiFetch(`/api/music/home${fresh ? '?fresh=1' : ''}`, {
    withAuth: false,
    timeoutMs: 15_000,
  });
  return parseApiJson(res, 'Unable to load NEXUS Music catalog.');
}

export async function searchMusicCatalog(
  queryText: string,
  provider = 'all'
): Promise<{
  tracks: NexusTrack[];
  artists: NexusArtist[];
  albums: NexusAlbum[];
  playlists: NexusPlaylist[];
}> {
  const clean = queryText.trim();
  if (!clean) return { tracks: [], artists: [], albums: [], playlists: [] };
  const res = await apiFetch(
    `/api/music/search?q=${encodeURIComponent(clean)}&provider=${encodeURIComponent(provider)}&limit=24`,
    { withAuth: false, timeoutMs: 12_000 }
  );
  const data = await parseApiJson<{
    tracks?: NexusTrack[];
    artists?: NexusArtist[];
    albums?: NexusAlbum[];
    playlists?: NexusPlaylist[];
  }>(res, 'Music search failed.');
  return {
    tracks: data.tracks || [],
    artists: data.artists || [],
    albums: data.albums || [],
    playlists: data.playlists || [],
  };
}

export async function fetchMusicDiscoverCategory(
  category: string,
  options?: { genre?: string; provider?: string; limit?: number }
): Promise<{
  ok: boolean;
  category: string;
  label?: string;
  tracks: NexusTrack[];
  albums: NexusAlbum[];
}> {
  const params = new URLSearchParams({
    category,
    limit: String(options?.limit ?? 24),
  });
  if (options?.genre) params.set('genre', options.genre);
  if (options?.provider) params.set('provider', options.provider);
  const res = await apiFetch(`/api/music/discover?${params.toString()}`, {
    withAuth: false,
    timeoutMs: 12_000,
  });
  const data = await parseApiJson<{
    ok?: boolean;
    category?: string;
    label?: string;
    tracks?: NexusTrack[];
    albums?: NexusAlbum[];
  }>(res, 'Discovery feed unavailable.');
  return {
    ok: Boolean(data.ok),
    category: String(data.category || category),
    label: data.label,
    tracks: data.tracks || [],
    albums: data.albums || [],
  };
}

export async function fetchMusicLyrics(
  title: string,
  artist: string
): Promise<{ found: boolean; source?: string; plainLyrics: string; syncedLyrics: string }> {
  try {
    const res = await apiFetch(
      `/api/music/lyrics?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`,
      { withAuth: false, timeoutMs: 7_000 }
    );
    const data = await res.json();
    return {
      found: Boolean(data?.found),
      source: data?.source,
      plainLyrics: String(data?.plainLyrics || ''),
      syncedLyrics: String(data?.syncedLyrics || ''),
    };
  } catch {
    return { found: false, plainLyrics: '', syncedLyrics: '' };
  }
}

export async function fetchFallbackStreamTrack(
  title: string,
  artist: string
): Promise<NexusTrack | null> {
  try {
    const res = await apiFetch(
      `/api/music/fallback-stream?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`,
      { withAuth: false, timeoutMs: 8_000 }
    );
    const data = (await res.json()) as { ok?: boolean; track?: NexusTrack | null };
    return data?.ok && data.track ? data.track : null;
  } catch {
    return null;
  }
}

export async function fetchMusicProviders(): Promise<MusicProviderStatus[]> {
  try {
    const res = await apiFetch('/api/music/providers', { withAuth: false, timeoutMs: 6_000 });
    const data = (await res.json()) as { providers?: MusicProviderStatus[] };
    return data?.providers || [];
  } catch {
    return [];
  }
}

// =============================================================================
// FIREBASE STORAGE UPLOADS (Audio <= 50MB, Covers <= 15MB)
// =============================================================================

export async function uploadMusicMediaFile(
  file: File,
  kind: 'audio' | 'cover',
  ownerUid: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  const maxBytes = kind === 'audio' ? 50 * 1024 * 1024 : 15 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(kind === 'audio' ? 'Audio file exceeds 50 MB limit.' : 'Cover image exceeds 15 MB limit.');
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
  const folder = kind === 'audio' ? 'music_tracks' : 'music_covers';
  const path = `${folder}/${ownerUid}/${Date.now()}_${safeName}`;
  const ref = storageRef(storage, path);
  const task = uploadBytesResumable(ref, file, { contentType: file.type || undefined });

  return new Promise<string>((resolve, reject) => {
    task.on(
      'state_changed',
      (snap) => {
        if (onProgress && snap.totalBytes > 0) {
          onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => reject(err),
      async () => {
        try {
          resolve(await getDownloadURL(task.snapshot.ref));
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

// =============================================================================
// FIRESTORE — CONFIG, CATALOG, ARTISTS, ALBUMS, GENRES
// =============================================================================

export function subscribeNexusMusicConfig(onData: (cfg: NexusMusicConfig) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'app_config', 'nexus_music'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_NEXUS_MUSIC_CONFIG);
        return;
      }
      const d = snap.data() as Partial<NexusMusicConfig>;
      onData({
        ...DEFAULT_NEXUS_MUSIC_CONFIG,
        ...d,
        enabledProviders: {
          ...DEFAULT_NEXUS_MUSIC_CONFIG.enabledProviders,
          ...(d.enabledProviders || {}),
        },
        featuredTrackIds: Array.isArray(d.featuredTrackIds) ? d.featuredTrackIds : [],
        featuredAlbumIds: Array.isArray(d.featuredAlbumIds) ? d.featuredAlbumIds : [],
      });
    },
    () => onData(DEFAULT_NEXUS_MUSIC_CONFIG)
  );
}

export async function saveNexusMusicConfig(cfg: NexusMusicConfig): Promise<void> {
  await setDoc(
    doc(db, 'app_config', 'nexus_music'),
    { ...cfg, updatedAtMs: Date.now() },
    { merge: true }
  );
}

export function subscribePublishedNexusTracks(
  onData: (tracks: NexusTrack[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'nexus_music_tracks'),
    where('status', '==', 'published'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as NexusTrack), id: d.id }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(items);
    },
    () => onData([])
  );
}

export function subscribeAllNexusTracksAdmin(
  onData: (tracks: NexusTrack[]) => void
): Unsubscribe {
  const q = query(collection(db, 'nexus_music_tracks'), orderBy('createdAtMs', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ ...(d.data() as NexusTrack), id: d.id })));
    },
    () => onData([])
  );
}

export function subscribeMyArtistSubmissions(
  uid: string,
  onData: (tracks: NexusTrack[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'nexus_music_tracks'),
    where('uploadedByUid', '==', uid),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ ...(d.data() as NexusTrack), id: d.id }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(rows);
    },
    () => onData([])
  );
}

export async function createNexusTrackRecord(
  input: Omit<NexusTrack, 'id' | 'provider' | 'isFullStream' | 'playbackLabel' | 'playCount' | 'favoriteCount' | 'createdAtMs' | 'updatedAtMs'> & {
    id?: string;
    isAdminUpload?: boolean;
  }
): Promise<string> {
  const id = input.id || `nxm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  const isAdmin = Boolean(input.isAdminUpload);
  const status: MusicTrackStatus = isAdmin ? (input.status || 'published') : 'pending_approval';
  const payload: NexusTrack = {
    id,
    provider: 'nexus',
    title: input.title.trim().slice(0, 120),
    artist: input.artist.trim().slice(0, 100),
    artistId: input.artistId,
    album: (input.album || 'Single').trim().slice(0, 100),
    genre: (input.genre || 'Pop').trim().slice(0, 50),
    language: (input.language || 'English').trim().slice(0, 40),
    country: (input.country || '').trim().slice(0, 50),
    description: (input.description || '').trim().slice(0, 1000),
    artworkUrl: safeMusicUrl(input.artworkUrl),
    streamUrl: safeMusicUrl(input.streamUrl),
    durationSec: Math.max(0, Number(input.durationSec || 0)),
    releaseDate: (input.releaseDate || new Date().toISOString().slice(0, 10)).slice(0, 32),
    isFullStream: true,
    playbackLabel: 'NEXUS Licensed',
    playCount: 0,
    favoriteCount: 0,
    isPremiumOnly: Boolean(input.isPremiumOnly),
    isFeatured: Boolean(input.isFeatured),
    status,
    uploadedByUid: input.uploadedByUid || '',
    uploadedByName: (input.uploadedByName || 'Artist').slice(0, 80),
    copyrightOwner: (input.copyrightOwner || '').trim().slice(0, 120),
    licenseInfo: (input.licenseInfo || '').trim().slice(0, 300),
    ownershipVerified: isAdmin ? Boolean(input.ownershipVerified) : false,
    createdAtMs: now,
    updatedAtMs: now,
  };
  await setDoc(doc(db, 'nexus_music_tracks', id), payload);
  return id;
}

export async function updateNexusTrackRecord(
  trackId: string,
  patch: Partial<NexusTrack>
): Promise<void> {
  await updateDoc(doc(db, 'nexus_music_tracks', trackId), {
    ...patch,
    updatedAtMs: Date.now(),
  });
}

export async function deleteNexusTrackRecord(trackId: string): Promise<void> {
  await deleteDoc(doc(db, 'nexus_music_tracks', trackId));
}

export async function incrementNexusTrackPlay(track: NexusTrack, uid: string): Promise<void> {
  const now = Date.now();
  const dayKey = new Date(now).toISOString().slice(0, 10);
  if (track.provider === 'nexus' && track.id) {
    try {
      await updateDoc(doc(db, 'nexus_music_tracks', track.id), {
        playCount: increment(1),
      });
    } catch {
      // non-fatal
    }
  }
  if (uid) {
    try {
      await addDoc(collection(db, 'nexus_music_plays'), {
        uid,
        trackId: track.id,
        title: track.title.slice(0, 120),
        artist: track.artist.slice(0, 100),
        genre: (track.genre || 'General').slice(0, 50),
        language: (track.language || 'International').slice(0, 40),
        provider: track.provider,
        playedAtMs: now,
        dayKey,
      });
    } catch {
      // non-fatal
    }
  }
}

// =============================================================================
// ARTISTS & ALBUMS
// =============================================================================

export function subscribeNexusArtists(onData: (items: NexusArtist[]) => void): Unsubscribe {
  const q = query(collection(db, 'nexus_music_artists'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ ...(d.data() as NexusArtist), id: d.id })));
    },
    () => onData([])
  );
}

export async function saveNexusArtistProfile(artist: NexusArtist): Promise<void> {
  await setDoc(
    doc(db, 'nexus_music_artists', artist.id),
    {
      ...artist,
      name: artist.name.trim().slice(0, 80),
      handle: artist.handle.trim().slice(0, 50),
      bio: (artist.bio || '').trim().slice(0, 600),
      avatarUrl: safeMusicUrl(artist.avatarUrl),
      coverUrl: safeMusicUrl(artist.coverUrl),
      createdAtMs: artist.createdAtMs || Date.now(),
    },
    { merge: true }
  );
}

export function subscribeNexusAlbums(onData: (items: NexusAlbum[]) => void): Unsubscribe {
  const q = query(collection(db, 'nexus_music_albums'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ ...(d.data() as NexusAlbum), id: d.id })));
    },
    () => onData([])
  );
}

export async function saveNexusAlbum(album: NexusAlbum): Promise<void> {
  await setDoc(
    doc(db, 'nexus_music_albums', album.id),
    { ...album, artworkUrl: safeMusicUrl(album.artworkUrl), createdAtMs: album.createdAtMs || Date.now() },
    { merge: true }
  );
}

export function subscribeNexusGenres(onData: (items: NexusMusicGenre[]) => void): Unsubscribe {
  const q = query(collection(db, 'nexus_music_genres'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as NexusMusicGenre), id: d.id }))
        .sort((a, b) => a.order - b.order);
      onData(items);
    },
    () => onData([])
  );
}

export async function saveNexusGenre(genre: NexusMusicGenre): Promise<void> {
  await setDoc(doc(db, 'nexus_music_genres', genre.id), genre, { merge: true });
}

export async function deleteNexusGenre(genreId: string): Promise<void> {
  await deleteDoc(doc(db, 'nexus_music_genres', genreId));
}

// =============================================================================
// PERSONAL LIBRARY (Liked Songs, Albums, Artists, History)
// =============================================================================

export function subscribeUserMusicLibrary(
  uid: string,
  onData: (lib: NexusMusicLibrary) => void
): Unsubscribe {
  if (!uid) {
    onData(DEFAULT_EMPTY_LIBRARY(''));
    return () => {};
  }
  return onSnapshot(
    doc(db, 'nexus_music_library', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_EMPTY_LIBRARY(uid));
        return;
      }
      const d = snap.data() as Partial<NexusMusicLibrary>;
      onData({
        uid,
        likedTracks: Array.isArray(d.likedTracks) ? d.likedTracks : [],
        likedTrackIds: Array.isArray(d.likedTrackIds) ? d.likedTrackIds : [],
        savedAlbums: Array.isArray(d.savedAlbums) ? d.savedAlbums : [],
        savedAlbumIds: Array.isArray(d.savedAlbumIds) ? d.savedAlbumIds : [],
        followedArtists: Array.isArray(d.followedArtists) ? d.followedArtists : [],
        followedArtistIds: Array.isArray(d.followedArtistIds) ? d.followedArtistIds : [],
        recentTracks: Array.isArray(d.recentTracks) ? d.recentTracks : [],
        history: Array.isArray(d.history) ? d.history : [],
        updatedAtMs: Number(d.updatedAtMs || 0),
      });
    },
    () => onData(DEFAULT_EMPTY_LIBRARY(uid))
  );
}

async function saveLibraryPatch(uid: string, lib: NexusMusicLibrary): Promise<void> {
  if (!uid) return;
  await setDoc(doc(db, 'nexus_music_library', uid), {
    ...lib,
    uid,
    likedTracks: lib.likedTracks.slice(0, 120),
    likedTrackIds: lib.likedTrackIds.slice(0, 120),
    savedAlbums: lib.savedAlbums.slice(0, 60),
    savedAlbumIds: lib.savedAlbumIds.slice(0, 60),
    followedArtists: lib.followedArtists.slice(0, 80),
    followedArtistIds: lib.followedArtistIds.slice(0, 80),
    recentTracks: lib.recentTracks.slice(0, 40),
    history: lib.history.slice(0, 60),
    updatedAtMs: Date.now(),
  });
}

export async function toggleLikeMusicTrack(
  uid: string,
  lib: NexusMusicLibrary,
  track: NexusTrack
): Promise<NexusMusicLibrary> {
  const exists = lib.likedTrackIds.includes(track.id);
  const nextTracks = exists
    ? lib.likedTracks.filter((t) => t.id !== track.id)
    : [track, ...lib.likedTracks.filter((t) => t.id !== track.id)];
  const next: NexusMusicLibrary = {
    ...lib,
    likedTracks: nextTracks,
    likedTrackIds: nextTracks.map((t) => t.id),
    updatedAtMs: Date.now(),
  };
  await saveLibraryPatch(uid, next);
  if (track.provider === 'nexus') {
    try {
      await updateDoc(doc(db, 'nexus_music_tracks', track.id), {
        favoriteCount: increment(exists ? -1 : 1),
      });
    } catch {
      // non-fatal
    }
  }
  return next;
}

export async function toggleSaveMusicAlbum(
  uid: string,
  lib: NexusMusicLibrary,
  album: NexusAlbum
): Promise<NexusMusicLibrary> {
  const exists = lib.savedAlbumIds.includes(album.id);
  const nextAlbums = exists
    ? lib.savedAlbums.filter((a) => a.id !== album.id)
    : [album, ...lib.savedAlbums.filter((a) => a.id !== album.id)];
  const next: NexusMusicLibrary = {
    ...lib,
    savedAlbums: nextAlbums,
    savedAlbumIds: nextAlbums.map((a) => a.id),
    updatedAtMs: Date.now(),
  };
  await saveLibraryPatch(uid, next);
  return next;
}

export async function toggleFollowMusicArtist(
  uid: string,
  lib: NexusMusicLibrary,
  artist: NexusArtist
): Promise<NexusMusicLibrary> {
  const exists = lib.followedArtistIds.includes(artist.id);
  const nextArtists = exists
    ? lib.followedArtists.filter((a) => a.id !== artist.id)
    : [artist, ...lib.followedArtists.filter((a) => a.id !== artist.id)];
  const next: NexusMusicLibrary = {
    ...lib,
    followedArtists: nextArtists,
    followedArtistIds: nextArtists.map((a) => a.id),
    updatedAtMs: Date.now(),
  };
  await saveLibraryPatch(uid, next);
  if (artist.provider === 'nexus') {
    try {
      await updateDoc(doc(db, 'nexus_music_artists', artist.id), {
        followerCount: increment(exists ? -1 : 1),
      });
    } catch {
      // non-fatal
    }
  }
  return next;
}

export async function recordMusicTrackPlayInLibrary(
  uid: string,
  track: NexusTrack
): Promise<void> {
  if (!uid) return;
  try {
    const snap = await getDoc(doc(db, 'nexus_music_library', uid));
    const current = snap.exists()
      ? ({ ...DEFAULT_EMPTY_LIBRARY(uid), ...(snap.data() as Partial<NexusMusicLibrary>) } as NexusMusicLibrary)
      : DEFAULT_EMPTY_LIBRARY(uid);
    const nextRecent = [track, ...current.recentTracks.filter((t) => t.id !== track.id)].slice(0, 30);
    const nextHistory = [{ track, playedAtMs: Date.now() }, ...current.history].slice(0, 60);
    await saveLibraryPatch(uid, { ...current, recentTracks: nextRecent, history: nextHistory });
  } catch {
    // non-fatal
  }
}

// =============================================================================
// PLAYLISTS (Personal, Public, Collaborative)
// =============================================================================

export function subscribeUserPlaylists(
  uid: string,
  onData: (items: NexusPlaylist[]) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'nexus_music_playlists'), where('ownerUid', '==', uid), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ ...(d.data() as NexusPlaylist), id: d.id }))
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
      onData(rows);
    },
    () => onData([])
  );
}

export function subscribePublicPlaylists(onData: (items: NexusPlaylist[]) => void): Unsubscribe {
  const q = query(collection(db, 'nexus_music_playlists'), where('isPublic', '==', true), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ ...(d.data() as NexusPlaylist), id: d.id }))
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
      onData(rows);
    },
    () => onData([])
  );
}

export async function createNexusPlaylist(input: {
  ownerUid: string;
  ownerName: string;
  title: string;
  description?: string;
  isPublic?: boolean;
  isCollaborative?: boolean;
  artworkUrl?: string;
  initialTracks?: NexusTrack[];
}): Promise<string> {
  const id = `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const tracks = (input.initialTracks || []).slice(0, 100);
  const now = Date.now();
  const payload: NexusPlaylist = {
    id,
    provider: 'nexus',
    title: input.title.trim().slice(0, 80),
    description: (input.description || '').trim().slice(0, 300),
    ownerUid: input.ownerUid,
    ownerName: input.ownerName.slice(0, 60),
    artworkUrl: safeMusicUrl(input.artworkUrl || tracks[0]?.artworkUrl || ''),
    trackCount: tracks.length,
    isPublic: input.isPublic !== false,
    isCollaborative: Boolean(input.isCollaborative),
    collaboratorUids: [input.ownerUid],
    tracks,
    trackIds: tracks.map((t) => t.id),
    createdAtMs: now,
    updatedAtMs: now,
  };
  await setDoc(doc(db, 'nexus_music_playlists', id), payload);
  return id;
}

export async function updateNexusPlaylist(
  playlistId: string,
  patch: Partial<NexusPlaylist>
): Promise<void> {
  await updateDoc(doc(db, 'nexus_music_playlists', playlistId), {
    ...patch,
    updatedAtMs: Date.now(),
  });
}

export async function deleteNexusPlaylist(playlistId: string): Promise<void> {
  await deleteDoc(doc(db, 'nexus_music_playlists', playlistId));
}

// =============================================================================
// SOCIAL ACTIVITY (Friends' Currently Playing)
// =============================================================================

export async function broadcastMusicActivity(input: {
  uid: string;
  userName: string;
  userAvatar?: string;
  track: NexusTrack;
  isPlaying: boolean;
}): Promise<void> {
  if (!input.uid) return;
  try {
    await setDoc(doc(db, 'nexus_music_activity', input.uid), {
      uid: input.uid,
      userName: (input.userName || 'Friend').slice(0, 60),
      userAvatar: safeMusicUrl(input.userAvatar),
      track: input.track,
      isPlaying: Boolean(input.isPlaying),
      updatedAtMs: Date.now(),
    });
  } catch {
    // non-fatal
  }
}

export function subscribeFriendsListeningActivity(
  onData: (items: NexusMusicActivity[]) => void
): Unsubscribe {
  const q = query(collection(db, 'nexus_music_activity'), orderBy('updatedAtMs', 'desc'), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      const cutoff = Date.now() - 2 * 60 * 60 * 1000; // active in last 2 hours
      const rows = snap.docs
        .map((d) => d.data() as NexusMusicActivity)
        .filter((a) => a && a.track && a.updatedAtMs > cutoff);
      onData(rows);
    },
    () => onData([])
  );
}

// =============================================================================
// COPYRIGHT TAKEDOWN REPORTS
// =============================================================================

export async function submitCopyrightReport(input: {
  trackId: string;
  trackTitle: string;
  artistName: string;
  reporterUid: string;
  reporterName: string;
  reason: string;
  evidenceUrl?: string;
}): Promise<void> {
  const id = `cpr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'nexus_music_reports', id), {
    id,
    trackId: input.trackId,
    trackTitle: input.trackTitle.slice(0, 120),
    artistName: input.artistName.slice(0, 100),
    reporterUid: input.reporterUid,
    reporterName: input.reporterName.slice(0, 60),
    reason: input.reason.trim().slice(0, 1000),
    evidenceUrl: safeMusicUrl(input.evidenceUrl),
    status: 'open',
    createdAtMs: Date.now(),
  });
}

export function subscribeCopyrightReportsAdmin(
  onData: (items: NexusCopyrightReport[]) => void
): Unsubscribe {
  const q = query(collection(db, 'nexus_music_reports'), orderBy('createdAtMs', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ ...(d.data() as NexusCopyrightReport), id: d.id })));
    },
    () => onData([])
  );
}

export async function resolveCopyrightReportAdmin(
  reportId: string,
  status: NexusCopyrightReport['status'],
  adminNote: string,
  takedownTrackId?: string
): Promise<void> {
  await updateDoc(doc(db, 'nexus_music_reports', reportId), {
    status,
    adminNote: adminNote.slice(0, 400),
    resolvedAtMs: Date.now(),
  });
  if (status === 'removed' && takedownTrackId) {
    await updateDoc(doc(db, 'nexus_music_tracks', takedownTrackId), {
      status: 'taken_down',
      ownershipVerified: false,
      updatedAtMs: Date.now(),
    });
  }
}

// =============================================================================
// ADMIN ANALYTICS (Real aggregated listening data)
// =============================================================================

export async function fetchMusicAdminPlayLogs(): Promise<MusicPlayLogEntry[]> {
  try {
    const q = query(collection(db, 'nexus_music_plays'), orderBy('playedAtMs', 'desc'), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as MusicPlayLogEntry), id: d.id }));
  } catch {
    return [];
  }
}
