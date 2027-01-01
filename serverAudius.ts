import crypto from 'node:crypto';
import type { Application, Request, Response } from 'express';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

// Official Audius Discovery Node endpoints (free public read-only pool, no API key required for public tracks)
const AUDIUS_DEFAULT_NODES = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
  'https://audius-dp.genesiss.network',
  'https://audius-metadata.cultur3stake.com',
];

interface AudiusTrack {
  id: string;
  title: string;
  duration: number; // seconds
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

interface AudiusArtist {
  id: string;
  name: string;
  handle: string;
  bio?: string;
  follower_count: number;
  track_count: number;
  profile_picture?: {
    '150x150'?: string;
    '1000x1000'?: string;
  };
  cover_photo?: {
    '640x'?: string;
    '2000x'?: string;
  };
  verified?: boolean;
}

interface AudiusPlaylist {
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

let activeDiscoveryNodeIndex = 0;

async function audiusFetch<T>(endpoint: string, params: Record<string, string> = {}): Promise<T> {
  const query = new URLSearchParams({
    app_name: 'NexusChatAI360',
    ...params,
  }).toString();

  for (let attempt = 0; attempt < AUDIUS_DEFAULT_NODES.length; attempt++) {
    const node = AUDIUS_DEFAULT_NODES[(activeDiscoveryNodeIndex + attempt) % AUDIUS_DEFAULT_NODES.length];
    const url = `${node}/v1${endpoint}?${query}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as { data?: T };
        if (json && json.data !== undefined) {
          return json.data;
        }
      }
    } catch {
      // Try next node
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Audius discovery nodes are currently unreachable.');
}

async function getStreamUrlForTrack(trackId: string): Promise<string> {
  for (let attempt = 0; attempt < AUDIUS_DEFAULT_NODES.length; attempt++) {
    const node = AUDIUS_DEFAULT_NODES[(activeDiscoveryNodeIndex + attempt) % AUDIUS_DEFAULT_NODES.length];
    const streamEndpoint = `${node}/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=NexusChatAI360`;
    try {
      const headRes = await fetch(streamEndpoint, { method: 'HEAD', redirect: 'follow' });
      if (headRes.ok || headRes.status === 302 || headRes.status === 200) {
        return headRes.url || streamEndpoint;
      }
    } catch {
      // fallback
    }
    return streamEndpoint;
  }
  return `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=NexusChatAI360`;
}

export function registerAudiusMusicRoutes(app: Application): void {
  // 1. Search tracks, artists, albums
  app.get('/api/audius/search', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || '').trim();
      const type = String(req.query.type || 'tracks').trim(); // tracks, users, playlists
      if (!q) {
        res.status(400).json({ ok: false, error: 'Missing search query.' });
        return;
      }

      if (type === 'users') {
        const users = await audiusFetch<AudiusArtist[]>('/users/search', { query: q, limit: '20' });
        res.json({ ok: true, users: users || [] });
        return;
      }

      if (type === 'playlists') {
        const playlists = await audiusFetch<AudiusPlaylist[]>('/playlists/search', { query: q, limit: '20' });
        res.json({ ok: true, playlists: playlists || [] });
        return;
      }

      // Default: tracks
      const tracks = await audiusFetch<AudiusTrack[]>('/tracks/search', { query: q, limit: '25' });
      const enriched = await Promise.all(
        (tracks || []).map(async (t) => ({
          ...t,
          stream_url: await getStreamUrlForTrack(t.id),
        }))
      );
      res.json({ ok: true, tracks: enriched });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Audius search unavailable.',
      });
    }
  });

  // 2. Trending tracks
  app.get('/api/audius/trending', async (_req: Request, res: Response) => {
    try {
      const tracks = await audiusFetch<AudiusTrack[]>('/tracks/trending', { limit: '25' });
      const enriched = await Promise.all(
        (tracks || []).map(async (t) => ({
          ...t,
          stream_url: await getStreamUrlForTrack(t.id),
        }))
      );
      res.json({ ok: true, tracks: enriched });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Audius trending unavailable.',
      });
    }
  });

  // 3. Recommended / Underground trending or top genre tracks
  app.get('/api/audius/recommended', async (_req: Request, res: Response) => {
    try {
      const genre = String(_req.query.genre || 'Electronic').trim();
      const tracks = await audiusFetch<AudiusTrack[]>('/tracks/trending', { genre, limit: '20' });
      const enriched = await Promise.all(
        (tracks || []).map(async (t) => ({
          ...t,
          stream_url: await getStreamUrlForTrack(t.id),
        }))
      );
      res.json({ ok: true, tracks: enriched });
    } catch (err) {
      // Fallback to general trending
      try {
        const tracks = await audiusFetch<AudiusTrack[]>('/tracks/trending', { limit: '20' });
        const enriched = await Promise.all(
          (tracks || []).map(async (t) => ({
            ...t,
            stream_url: await getStreamUrlForTrack(t.id),
          }))
        );
        res.json({ ok: true, tracks: enriched });
      } catch (innerErr) {
        res.status(502).json({
          ok: false,
          error: innerErr instanceof Error ? innerErr.message : 'Audius recommended unavailable.',
        });
      }
    }
  });

  // 4. Resolve track stream URL dynamically
  app.get('/api/audius/stream/:trackId', async (req: Request, res: Response) => {
    try {
      const trackId = String(req.params.trackId || '').trim();
      if (!trackId) {
        res.status(400).json({ ok: false, error: 'Missing track ID.' });
        return;
      }
      const streamUrl = await getStreamUrlForTrack(trackId);
      res.json({ ok: true, streamUrl });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to resolve stream URL.',
      });
    }
  });
}
