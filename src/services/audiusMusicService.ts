import { apiFetch } from './apiClient';

export interface AudiusTrack {
  id: string;
  title: string;
  duration: number;
  genre: string;
  mood?: string;
  release_date?: string;
  artwork?: {
    '480x480'?: string;
    '150x150'?: string;
    '1000x1000'?: string;
  };
  user: {
    id: string;
    name: string;
    handle: string;
    profile_picture?: {
      '150x150'?: string;
    };
    verified?: boolean;
  };
  play_count: number;
  favorite_count: number;
  repost_count: number;
  stream_url?: string;
}

export interface AudiusPlaylist {
  id: string;
  playlist_name: string;
  description?: string;
  is_album: boolean;
  artwork?: {
    '480x480'?: string;
  };
  user: {
    id: string;
    name: string;
    handle: string;
  };
  track_count: number;
  songs: AudiusTrack[];
}

export async function searchAudiusTracks(query: string, type: 'tracks' | 'users' | 'playlists' = 'tracks'): Promise<AudiusTrack[]> {
  const clean = query.trim();
  if (!clean) return [];
  const res = await apiFetch(`/api/audius/search?q=${encodeURIComponent(clean)}&type=${type}`, {
    method: 'GET',
    withAuth: false,
  });
  const data = (await res.json()) as { ok?: boolean; tracks?: AudiusTrack[]; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Audius search failed.');
  return data.tracks || [];
}

export async function fetchAudiusTrending(): Promise<AudiusTrack[]> {
  const res = await apiFetch('/api/audius/trending', { method: 'GET', withAuth: false });
  const data = (await res.json()) as { ok?: boolean; tracks?: AudiusTrack[]; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load Audius trending.');
  return data.tracks || [];
}

export async function fetchAudiusRecommended(genre = 'Electronic'): Promise<AudiusTrack[]> {
  const res = await apiFetch(`/api/audius/recommended?genre=${encodeURIComponent(genre)}`, {
    method: 'GET',
    withAuth: false,
  });
  const data = (await res.json()) as { ok?: boolean; tracks?: AudiusTrack[]; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load recommended tracks.');
  return data.tracks || [];
}

export async function resolveAudiusStreamUrl(trackId: string): Promise<string> {
  const res = await apiFetch(`/api/audius/stream/${encodeURIComponent(trackId)}`, {
    method: 'GET',
    withAuth: false,
  });
  const data = (await res.json()) as { ok?: boolean; streamUrl?: string; error?: string };
  if (!res.ok || !data.ok || !data.streamUrl) {
    return `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=NexusChatAI360`;
  }
  return data.streamUrl;
}
