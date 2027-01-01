import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { isPackagedAppOrigin, resolveApiBaseUrl, resolveApiUrl } from './apiClient';
import {
  DEFAULT_DISCOVER_NOTIFICATION_PREFS,
  DiscoverNotificationPrefs,
  SpotifyAlbumItem,
  SpotifyArtistItem,
  SpotifyTrackAttachment,
  SpotifyTrackItem,
  UserMusicPrefsRecord,
} from '../types';

export interface SpotifyConnectionStatus {
  configured: boolean;
  connected: boolean;
  user: {
    id: string;
    displayName: string;
    imageUrl?: string;
    product?: string;
    externalUrl?: string;
  } | null;
  callbackUrl?: string;
}

const SPOTIFY_TRACK_ID_RE = /^[A-Za-z0-9]{15,30}$/;

/**
 * Returns a valid official Spotify embed URL only when the track has a real Spotify track ID
 * (prevents "Page not available" iframe errors from non-Spotify tracks saved in favorites/recents).
 */
export function getSafeSpotifyEmbedUrl(track: Pick<SpotifyTrackAttachment, 'trackId' | 'embedUrl'>): string | null {
  const id = (track.trackId || '').trim();
  if (SPOTIFY_TRACK_ID_RE.test(id)) {
    return `https://open.spotify.com/embed/track/${encodeURIComponent(id)}?utm_source=generator&theme=0`;
  }
  const raw = (track.embedUrl || '').trim();
  if (raw.startsWith('https://open.spotify.com/embed/track/')) {
    return raw;
  }
  const match = raw.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{15,30})/i);
  if (match?.[1]) {
    return `https://open.spotify.com/embed/track/${encodeURIComponent(match[1])}?utm_source=generator&theme=0`;
  }
  return null;
}

export function trackToAttachment(track: SpotifyTrackItem): SpotifyTrackAttachment {
  const safeEmbed = getSafeSpotifyEmbedUrl({ trackId: track.id, embedUrl: track.embedUrl });
  return {
    trackId: track.id,
    trackName: track.name.slice(0, 120),
    artistName: track.artists.slice(0, 120),
    albumName: track.albumName?.slice(0, 120),
    albumArtUrl: track.albumArtUrl?.slice(0, 500),
    previewUrl: track.previewUrl?.slice(0, 500),
    spotifyUrl: track.spotifyUrl.slice(0, 500),
    embedUrl: safeEmbed || '',
    durationMs: track.durationMs,
  };
}

export function consumeSpotifyRedirectParams(): { status: 'success' | 'error'; error?: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const authParam = url.searchParams.get('spotify_auth');
    if (authParam !== 'success' && authParam !== 'error') return null;
    const errorParam = url.searchParams.get('spotify_error') || undefined;
    url.searchParams.delete('spotify_auth');
    url.searchParams.delete('spotify_error');
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    return { status: authParam, error: errorParam };
  } catch {
    return null;
  }
}

function isTrustedSpotifyOrigin(origin: string): boolean {
  if (!origin || typeof window === 'undefined') return false;
  if (origin === window.location.origin) return true;
  try {
    const apiBase = resolveApiBaseUrl().baseUrl;
    if (apiBase && origin === new URL(apiBase).origin) return true;
  } catch {
    // ignore invalid API base URL
  }
  return false;
}

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  try {
    const idToken = await user.getIdToken();
    return idToken ? { Authorization: `Bearer ${idToken}` } : {};
  } catch {
    return {};
  }
}

export async function fetchSpotifyStatus(): Promise<SpotifyConnectionStatus> {
  const headers = await getOptionalAuthHeaders();
  const res = await fetch(resolveApiUrl('/api/spotify/status'), {
    headers,
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    return { configured: false, connected: false, user: null };
  }
  return (await res.json()) as SpotifyConnectionStatus;
}

export async function openSpotifyConnectPopup(): Promise<SpotifyConnectionStatus['user']> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required before linking Spotify.');
  const idToken = await user.getIdToken();
  const isStandalonePwa =
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone
    );
  const isAndroidWebView =
    typeof navigator !== 'undefined' && /\bwv\b|Android.*Version\/[\d.]+.*Chrome/i.test(navigator.userAgent);
  const canUseRedirectFallback = isPackagedAppOrigin() || isStandalonePwa || isAndroidWebView;
  const returnToUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';

  const authUrlEndpoint = canUseRedirectFallback && returnToUrl
    ? `/api/spotify/auth/url?returnTo=${encodeURIComponent(returnToUrl)}`
    : '/api/spotify/auth/url';

  const resp = await fetch(resolveApiUrl(authUrlEndpoint), {
    headers: { Authorization: `Bearer ${idToken}` },
    credentials: 'include',
    cache: 'no-store',
  });
  const payload = (await resp.json().catch(() => ({}))) as {
    url?: string;
    redirectUri?: string;
    error?: string;
  };
  if (!resp.ok || !payload.url) {
    throw new Error(payload.error || 'Spotify OAuth is not available right now.');
  }

  // Standalone PWA / Capacitor APK WebView: direct navigation works far more reliably than blocked popups
  if (isPackagedAppOrigin() || isStandalonePwa) {
    window.location.assign(payload.url);
    return null;
  }

  const popup = window.open(
    payload.url,
    'spotify_oauth_popup',
    'width=540,height=700,scrollbars=yes,resizable=yes'
  );
  if (!popup) {
    if (canUseRedirectFallback) {
      window.location.assign(payload.url);
      return null;
    }
    throw new Error('Popup blocked. Please allow popups for this site to connect Spotify.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let closeDetected = false;
    let statusPollInFlight = false;
    let closeRetryTimer: number | null = null;
    let channel: BroadcastChannel | null = null;

    const cleanup = () => {
      window.clearTimeout(timeout);
      window.clearInterval(pollClosed);
      window.clearInterval(pollStatus);
      if (closeRetryTimer !== null) {
        window.clearTimeout(closeRetryTimer);
        closeRetryTimer = null;
      }
      window.removeEventListener('message', onMsg);
      try {
        channel?.close();
      } catch {
        // non-fatal
      }
    };

    const finishSuccess = (connectedUser: SpotifyConnectionStatus['user']) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        if (!popup.closed) popup.close();
      } catch {
        // COOP may prevent closing; non-fatal
      }
      resolve(connectedUser || null);
    };

    const finishError = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const handleAuthPayload = (data: unknown) => {
      if (!data || typeof data !== 'object') return;
      const msg = data as { type?: string; user?: SpotifyConnectionStatus['user']; error?: unknown };
      if (msg.type === 'SPOTIFY_AUTH_SUCCESS') {
        finishSuccess(msg.user || null);
      } else if (msg.type === 'SPOTIFY_AUTH_ERROR') {
        finishError(String(msg.error || 'Spotify authorization declined.'));
      }
    };

    const timeout = window.setTimeout(() => {
      finishError('Spotify login timed out.');
    }, 180_000);

    const onMsg = (event: MessageEvent) => {
      if (!isTrustedSpotifyOrigin(event.origin || '')) {
        return;
      }
      if (event.source && event.source !== popup) {
        return;
      }
      handleAuthPayload(event.data);
    };

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('cwf_spotify_auth');
        channel.onmessage = (event) => {
          handleAuthPayload(event.data);
        };
      }
    } catch {
      // BroadcastChannel may be blocked in restricted contexts
    }

    const pollStatus = window.setInterval(() => {
      if (settled || statusPollInFlight) return;
      statusPollInFlight = true;
      void fetchSpotifyStatus()
        .then((st) => {
          if (st.connected && !settled) {
            finishSuccess(st.user);
          }
        })
        .catch(() => {
          // ignore transient polling failures
        })
        .finally(() => {
          statusPollInFlight = false;
        });
    }, 1500);

    // Retry status several times after popup closes in case token exchange is still finishing
    // or COOP severed window.opener before postMessage could fire.
    const verifyStatusAfterClose = (attempt: number) => {
      const delays = [300, 700, 1100, 1400];
      if (settled) return;
      void fetchSpotifyStatus()
        .then((st) => {
          if (settled) return;
          if (st.connected) {
            finishSuccess(st.user);
            return;
          }
          if (attempt < delays.length) {
            closeRetryTimer = window.setTimeout(() => verifyStatusAfterClose(attempt + 1), delays[attempt]);
          } else {
            finishError('Spotify popup closed before completing sign-in.');
          }
        })
        .catch(() => {
          if (attempt < delays.length) {
            closeRetryTimer = window.setTimeout(() => verifyStatusAfterClose(attempt + 1), delays[attempt]);
          } else {
            finishError('Spotify authorization cancelled.');
          }
        });
    };

    const pollClosed = window.setInterval(() => {
      if (settled || closeDetected) return;
      if (popup.closed) {
        closeDetected = true;
        window.clearInterval(pollClosed);
        closeRetryTimer = window.setTimeout(() => verifyStatusAfterClose(0), 250);
      }
    }, 500);

    window.addEventListener('message', onMsg);
  });
}

export async function disconnectSpotifyAccount(): Promise<void> {
  const authHeaders = await getOptionalAuthHeaders();
  const res = await fetch(resolveApiUrl('/api/spotify/disconnect'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      ...authHeaders,
    },
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to disconnect Spotify account.');
  }
}

export async function searchSpotifyCatalog(
  queryText: string,
  types: Array<'track' | 'artist' | 'album'> = ['track', 'artist', 'album'],
  limit = 15
): Promise<{
  configured: boolean;
  source?: string;
  tracks: SpotifyTrackItem[];
  artists: SpotifyArtistItem[];
  albums: SpotifyAlbumItem[];
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to search Spotify.');
  }
  const cleanQuery = queryText.trim();
  if (!cleanQuery) {
    return { configured: true, tracks: [], artists: [], albums: [] };
  }

  const params = new URLSearchParams({
    q: cleanQuery,
    type: types.join(','),
    limit: String(Math.min(20, Math.max(1, limit))),
  });
  const headers = await getOptionalAuthHeaders();
  const res = await fetch(resolveApiUrl(`/api/spotify/search?${params.toString()}`), {
    headers,
    credentials: 'include',
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as {
    configured?: boolean;
    source?: string;
    tracks?: SpotifyTrackItem[];
    artists?: SpotifyArtistItem[];
    albums?: SpotifyAlbumItem[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(
      data.error ||
        (res.status === 503
          ? 'Spotify API is not configured on the server yet. Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.'
          : res.status === 429
            ? 'Spotify rate limit reached. Please wait a moment and try again.'
            : `Spotify search failed (${res.status}).`)
    );
  }

  const tracks = (Array.isArray(data.tracks) ? data.tracks : []).map((t) => ({
    ...t,
    embedUrl:
      getSafeSpotifyEmbedUrl({ trackId: t.id, embedUrl: t.embedUrl }) ||
      `https://open.spotify.com/embed/track/${encodeURIComponent(t.id)}?utm_source=generator&theme=0`,
  }));

  return {
    configured: data.configured !== false,
    source: data.source,
    tracks,
    artists: Array.isArray(data.artists) ? data.artists : [],
    albums: Array.isArray(data.albums) ? data.albums : [],
  };
}

export async function fetchSpotifyUserLibrary(): Promise<{
  connected: boolean;
  savedTracks: SpotifyTrackItem[];
  recentTracks: SpotifyTrackItem[];
  error?: string;
}> {
  const user = auth.currentUser;
  if (!user) return { connected: false, savedTracks: [], recentTracks: [] };
  const idToken = await user.getIdToken();
  const res = await fetch(resolveApiUrl('/api/spotify/library'), {
    headers: { Authorization: `Bearer ${idToken}` },
    credentials: 'include',
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as {
    connected?: boolean;
    savedTracks?: SpotifyTrackItem[];
    recentTracks?: SpotifyTrackItem[];
    error?: string;
  };
  if (!res.ok) {
    return {
      connected: res.status === 401 ? false : Boolean(data.connected ?? true),
      savedTracks: [],
      recentTracks: [],
      error: data.error || `Unable to load Spotify library (${res.status}).`,
    };
  }
  return {
    connected: Boolean(data.connected),
    savedTracks: Array.isArray(data.savedTracks) ? data.savedTracks : [],
    recentTracks: Array.isArray(data.recentTracks) ? data.recentTracks : [],
    ...(data.error ? { error: data.error } : {}),
  };
}

// ===== USER FAVORITE & RECENT TRACKS + DISCOVER NOTIFICATION PREFS IN FIRESTORE =====
export function subscribeToUserMusicPrefs(
  uid: string,
  callback: (prefs: UserMusicPrefsRecord) => void
): () => void {
  if (!uid) {
    callback({
      uid: '',
      favoriteTracks: [],
      recentTracks: [],
      discoverNotificationPrefs: { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS },
      updatedAtMs: 0,
    });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'user_music_prefs', uid),
    (snap) => {
      if (!snap.exists()) {
        callback({
          uid,
          favoriteTracks: [],
          recentTracks: [],
          discoverNotificationPrefs: { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS },
          updatedAtMs: 0,
        });
        return;
      }
      const d = snap.data();
      const np = d.discoverNotificationPrefs as Record<string, unknown> | undefined;
      callback({
        uid,
        favoriteTracks: Array.isArray(d.favoriteTracks) ? (d.favoriteTracks as SpotifyTrackAttachment[]) : [],
        recentTracks: Array.isArray(d.recentTracks) ? (d.recentTracks as SpotifyTrackAttachment[]) : [],
        discoverNotificationPrefs: {
          likes: typeof np?.likes === 'boolean' ? np.likes : true,
          commentsAndReplies:
            typeof np?.commentsAndReplies === 'boolean' ? np.commentsAndReplies : true,
          follows: typeof np?.follows === 'boolean' ? np.follows : true,
          shares: typeof np?.shares === 'boolean' ? np.shares : true,
          videoActivity: typeof np?.videoActivity === 'boolean' ? np.videoActivity : true,
        },
        updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : Date.now(),
      });
    },
    () =>
      callback({
        uid,
        favoriteTracks: [],
        recentTracks: [],
        discoverNotificationPrefs: { ...DEFAULT_DISCOVER_NOTIFICATION_PREFS },
        updatedAtMs: 0,
      })
  );
}

export async function saveUserMusicPrefs(prefs: UserMusicPrefsRecord): Promise<void> {
  if (!prefs.uid) return;
  const path = `user_music_prefs/${prefs.uid}`;
  try {
    await setDoc(doc(db, 'user_music_prefs', prefs.uid), {
      uid: prefs.uid,
      favoriteTracks: prefs.favoriteTracks.slice(0, 30),
      recentTracks: prefs.recentTracks.slice(0, 20),
      discoverNotificationPrefs: prefs.discoverNotificationPrefs || DEFAULT_DISCOVER_NOTIFICATION_PREFS,
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleFavoriteMusicTrack(
  current: UserMusicPrefsRecord,
  track: SpotifyTrackAttachment
): Promise<UserMusicPrefsRecord> {
  const exists = current.favoriteTracks.some((t) => t.trackId === track.trackId);
  const nextFavorites = exists
    ? current.favoriteTracks.filter((t) => t.trackId !== track.trackId)
    : [track, ...current.favoriteTracks].slice(0, 30);
  const next: UserMusicPrefsRecord = {
    ...current,
    favoriteTracks: nextFavorites,
    updatedAtMs: Date.now(),
  };
  await saveUserMusicPrefs(next);
  return next;
}

export async function recordRecentMusicTrack(
  current: UserMusicPrefsRecord,
  track: SpotifyTrackAttachment
): Promise<UserMusicPrefsRecord> {
  const nextRecents = [
    track,
    ...current.recentTracks.filter((t) => t.trackId !== track.trackId),
  ].slice(0, 20);
  const next: UserMusicPrefsRecord = {
    ...current,
    recentTracks: nextRecents,
    updatedAtMs: Date.now(),
  };
  await saveUserMusicPrefs(next);
  return next;
}

export async function updateDiscoverNotificationPrefs(
  current: UserMusicPrefsRecord,
  patch: Partial<DiscoverNotificationPrefs>
): Promise<UserMusicPrefsRecord> {
  const next: UserMusicPrefsRecord = {
    ...current,
    discoverNotificationPrefs: {
      ...DEFAULT_DISCOVER_NOTIFICATION_PREFS,
      ...current.discoverNotificationPrefs,
      ...patch,
    },
    updatedAtMs: Date.now(),
  };
  await saveUserMusicPrefs(next);
  return next;
}
