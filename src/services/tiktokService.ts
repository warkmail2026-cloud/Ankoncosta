import { TikTokVideo } from '../types';

export interface ParsedTikTokInfo {
  videoUrl: string;
  embedUrl: string;
  tikTokVideoId: string;
  embeddable: boolean;
  creatorName: string;
  creatorHandle: string;
  caption: string;
  hashtags: string[];
  musicTitle: string;
  musicArtist: string;
  posterUrl: string;
  oEmbedResolved: boolean;
}

const ACCENT_GRADIENTS = [
  'from-emerald-950 via-slate-900 to-teal-950',
  'from-slate-950 via-emerald-950 to-zinc-900',
  'from-teal-950 via-zinc-900 to-slate-950',
  'from-zinc-900 via-emerald-900/60 to-black',
];

const AVATAR_COLORS = ['#00A884', '#2563EB', '#7C3AED', '#D97706', '#DB2777', '#059669'];

export function isDirectVideoFileUrl(url: string): boolean {
  return /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url.trim());
}

export function extractTikTokVideoIdFromUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const normalized = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    const parsed = new URL(normalized);

    const userMediaMatch = parsed.pathname.match(/\/@[^/]+\/(?:video|photo)\/(\d+)/i);
    if (userMediaMatch?.[1]) return userMediaMatch[1];

    const embedOrShortMatch = parsed.pathname.match(
      /\/(?:embed\/v2|embed|player\/v1|v|video|photo)\/(\d+)/i
    );
    if (embedOrShortMatch?.[1]) return embedOrShortMatch[1];

    const queryId = parsed.searchParams.get('video_id') || parsed.searchParams.get('item_id');
    if (queryId && /^\d+$/.test(queryId)) return queryId;
  } catch {
    const fallbackMatch = rawUrl.match(/(?:video|photo|player\/v1|embed\/v2)\/(\d{10,25})/i);
    if (fallbackMatch?.[1]) return fallbackMatch[1];
  }
  return '';
}

export function getOfficialTikTokPlayerSrc(
  video: Pick<TikTokVideo, 'tikTokVideoId' | 'embedUrl' | 'videoUrl'>,
  options?: { autoplay?: boolean; muted?: boolean }
): string {
  const rawCandidate = video.embedUrl || video.videoUrl || '';
  if (rawCandidate && isDirectVideoFileUrl(rawCandidate)) {
    return '';
  }

  const videoId =
    (video.tikTokVideoId && /^\d+$/.test(video.tikTokVideoId.trim())
      ? video.tikTokVideoId.trim()
      : '') ||
    extractTikTokVideoIdFromUrl(video.embedUrl) ||
    extractTikTokVideoIdFromUrl(video.videoUrl);

  if (!videoId) return '';

  const params = new URLSearchParams({
    autoplay: options?.autoplay ? '1' : '0',
    controls: '1',
    loop: '1',
    description: '0',
    music_info: '0',
    fullscreen_button: '0',
    progress_bar: '1',
    play_button: '1',
    rel: '0',
    muted: options?.muted ? '1' : '0',
  });

  return `https://www.tiktok.com/player/v1/${videoId}?${params.toString()}`;
}

export function extractTikTokFromUrl(rawUrl: string): {
  cleanUrl: string;
  tikTokVideoId: string;
  creatorHandle: string;
  isTikTokDomain: boolean;
  isDirectVideo: boolean;
} {
  let normalized = rawUrl.trim();
  if (normalized && !/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Please enter a valid TikTok URL (e.g. https://www.tiktok.com/@user/video/123...).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL must start with http:// or https://');
  }

  const host = parsed.hostname.toLowerCase();
  const isTikTokDomain = host === 'tiktok.com' || host.endsWith('.tiktok.com');
  const isDirectVideo = isDirectVideoFileUrl(normalized);

  if (!isTikTokDomain && !isDirectVideo) {
    throw new Error('Please paste a valid TikTok link (tiktok.com, vt.tiktok.com, vm.tiktok.com) or direct video URL.');
  }

  const tikTokVideoId = extractTikTokVideoIdFromUrl(parsed.toString());
  let creatorHandle = '';

  const handleMatch = parsed.pathname.match(/\/@([^/]+)/);
  if (handleMatch?.[1]) {
    creatorHandle = `@${handleMatch[1]}`;
  }

  return {
    cleanUrl: parsed.toString(),
    tikTokVideoId,
    creatorHandle,
    isTikTokDomain,
    isDirectVideo,
  };
}

export async function fetchTikTokMetadata(rawUrl: string): Promise<ParsedTikTokInfo> {
  const {
    cleanUrl,
    tikTokVideoId: urlVideoId,
    creatorHandle: urlHandle,
    isTikTokDomain,
    isDirectVideo,
  } = extractTikTokFromUrl(rawUrl);

  let resolvedVideoUrl = cleanUrl;
  let tikTokVideoId = urlVideoId;
  let creatorHandle = urlHandle || '@tiktok.creator';
  let creatorName = creatorHandle.replace(/^@/, '') || 'TikTok Creator';
  let caption = 'Watch this TikTok video on NEXUS CHAT PRO';
  let hashtags: string[] = ['#tiktok', '#reels'];
  let posterUrl = '';
  let oEmbedResolved = false;

  if (isTikTokDomain) {
    // 1. Resolve via backend endpoint first (follows vt.tiktok.com / vm.tiktok.com redirects + CORS-free oEmbed)
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 7000);
      const apiRes = await fetch(
        `/api/tiktok-resolve?url=${encodeURIComponent(cleanUrl)}`,
        { signal: controller.signal }
      );
      window.clearTimeout(timer);

      if (apiRes.ok) {
        const data = (await apiRes.json()) as {
          videoUrl?: string;
          tikTokVideoId?: string;
          creatorName?: string;
          creatorHandle?: string;
          caption?: string;
          hashtags?: string[];
          posterUrl?: string;
          oEmbedResolved?: boolean;
        };

        if (data.videoUrl) resolvedVideoUrl = data.videoUrl;
        if (data.tikTokVideoId && /^\d+$/.test(data.tikTokVideoId)) {
          tikTokVideoId = data.tikTokVideoId;
        }
        if (data.creatorHandle) creatorHandle = data.creatorHandle;
        if (data.creatorName) creatorName = data.creatorName;
        if (data.caption) caption = data.caption;
        if (Array.isArray(data.hashtags) && data.hashtags.length > 0) {
          hashtags = data.hashtags;
        }
        if (data.posterUrl) posterUrl = data.posterUrl;
        oEmbedResolved = Boolean(data.oEmbedResolved);
      }
    } catch {
      // Fallback to client-side oEmbed below
    }

    // 2. Client-side oEmbed fallback if backend didn't already resolve metadata
    if (!oEmbedResolved) {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 4500);
        const res = await fetch(
          `https://www.tiktok.com/oembed?url=${encodeURIComponent(resolvedVideoUrl)}`,
          { signal: controller.signal }
        );
        window.clearTimeout(timer);

        if (res.ok) {
          const data = (await res.json()) as {
            title?: string;
            author_name?: string;
            author_unique_id?: string;
            author_url?: string;
            thumbnail_url?: string;
            html?: string;
          };

          oEmbedResolved = true;

          if (data.author_unique_id) {
            creatorHandle = data.author_unique_id.startsWith('@')
              ? data.author_unique_id
              : `@${data.author_unique_id}`;
          } else if (data.author_url) {
            const m = data.author_url.match(/\/@([^/?]+)/);
            if (m) creatorHandle = `@${m[1]}`;
          }

          if (data.author_name) {
            creatorName = data.author_name.trim().slice(0, 80);
          } else {
            creatorName = creatorHandle.replace(/^@/, '') || 'TikTok Creator';
          }

          if (data.title) {
            const rawTitle = data.title.trim();
            const foundTags = rawTitle.match(/#[a-zA-Z0-9_]+/g) || [];
            if (foundTags.length > 0) {
              hashtags = Array.from(new Set(foundTags)).slice(0, 12);
            }
            const textWithoutTags = rawTitle.replace(/#[a-zA-Z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
            caption = (textWithoutTags || rawTitle).slice(0, 480);
          }

          if (data.thumbnail_url && data.thumbnail_url.length <= 980) {
            posterUrl = data.thumbnail_url;
          }

          if (!tikTokVideoId && data.html) {
            const htmlIdMatch =
              data.html.match(/data-video-id="(\d+)"/i) || data.html.match(/\/video\/(\d+)/i);
            if (htmlIdMatch) {
              tikTokVideoId = htmlIdMatch[1];
            }
          }
        }
      } catch {
        // Fallback gracefully if TikTok oEmbed is blocked by CORS or network timeout
      }
    }
  }

  let embedUrl = '';
  let embeddable = false;

  if (tikTokVideoId) {
    embedUrl = `https://www.tiktok.com/player/v1/${tikTokVideoId}`;
    embeddable = true;
  } else if (isDirectVideo) {
    embedUrl = resolvedVideoUrl;
    embeddable = true;
    caption = 'Direct video stream';
    creatorName = 'Featured Video';
    creatorHandle = '@featured';
  }

  return {
    videoUrl: resolvedVideoUrl,
    embedUrl,
    tikTokVideoId,
    embeddable,
    creatorName: creatorName.slice(0, 80) || 'TikTok Creator',
    creatorHandle: creatorHandle.slice(0, 60) || '@tiktok.creator',
    caption: caption.slice(0, 480),
    hashtags,
    musicTitle: `Original sound - ${creatorName}`.slice(0, 110),
    musicArtist: creatorHandle.slice(0, 110),
    posterUrl,
    oEmbedResolved,
  };
}

export function buildTikTokVideoFromMetadata(
  info: ParsedTikTokInfo,
  status: TikTokVideo['status'] = 'published'
): TikTokVideo {
  const id = `tt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const colorIdx = Math.floor(Math.random() * AVATAR_COLORS.length);
  const gradIdx = Math.floor(Math.random() * ACCENT_GRADIENTS.length);

  return {
    id,
    videoUrl: info.videoUrl,
    embedUrl: info.embedUrl,
    tikTokVideoId: info.tikTokVideoId,
    embeddable: info.embeddable,
    creatorName: info.creatorName,
    creatorHandle: info.creatorHandle,
    creatorAvatarColor: AVATAR_COLORS[colorIdx],
    verified: true,
    isFollowing: false,
    caption: info.caption,
    hashtags: info.hashtags,
    musicTitle: info.musicTitle,
    musicArtist: info.musicArtist,
    posterUrl: info.posterUrl || undefined,
    accentGradient: ACCENT_GRADIENTS[gradIdx],
    durationSec: 30,
    likes: 0,
    isLiked: false,
    isSaved: false,
    shares: 0,
    views: 'Live',
    status,
    comments: [],
  };
}
