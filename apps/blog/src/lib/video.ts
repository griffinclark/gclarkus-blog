export type VideoProvider = 'loom' | 'youtube' | 'vimeo' | 'other';

export type ResolvedVideo = {
  embedUrl: string | null;
  sourceUrl: string | null;
  provider: VideoProvider;
};

const posterCache = new Map<string, Promise<string | undefined>>();

export function resolveVideo(source: unknown): ResolvedVideo {
  if (typeof source !== 'string') {
    return { embedUrl: null, sourceUrl: null, provider: 'other' };
  }

  try {
    const url = new URL(source);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return { embedUrl: null, sourceUrl: null, provider: 'other' };
    }

    const hostname = url.hostname.replace(/^www\./, '');
    let videoId = '';

    if (hostname === 'loom.com' || hostname.endsWith('.loom.com')) {
      videoId = url.pathname.match(/^\/(?:share|embed)\/([A-Za-z0-9_-]+)/)?.[1] || '';
      if (/^[A-Za-z0-9_-]{16,}$/.test(videoId)) {
        return {
          embedUrl: `https://www.loom.com/embed/${videoId}`,
          sourceUrl: url.href,
          provider: 'loom',
        };
      }
    }

    if (hostname === 'youtu.be') {
      videoId = url.pathname.split('/').filter(Boolean)[0] || '';
    } else if (hostname === 'youtube.com' || hostname.endsWith('.youtube.com')) {
      videoId =
        url.searchParams.get('v') ||
        url.pathname.match(/^\/(?:embed|shorts)\/([^/?#]+)/)?.[1] ||
        '';
    }

    if (/^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
      return {
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
        sourceUrl: url.href,
        provider: 'youtube',
      };
    }

    if (hostname === 'vimeo.com' || hostname.endsWith('.vimeo.com')) {
      const vimeoId = url.pathname.match(/\/(?:video\/)?(\d+)/)?.[1] || '';
      if (/^\d+$/.test(vimeoId)) {
        return {
          embedUrl: `https://player.vimeo.com/video/${vimeoId}`,
          sourceUrl: url.href,
          provider: 'vimeo',
        };
      }
    }

    return { embedUrl: null, sourceUrl: url.href, provider: 'other' };
  } catch {
    return { embedUrl: null, sourceUrl: null, provider: 'other' };
  }
}

function safeThumbnail(value: unknown) {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

async function fetchOEmbedThumbnail(endpoint: URL) {
  try {
    const response = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) return undefined;
    const metadata = (await response.json()) as { thumbnail_url?: unknown };
    return safeThumbnail(metadata.thumbnail_url);
  } catch {
    return undefined;
  }
}

export function getVideoPoster(source: string) {
  const cached = posterCache.get(source);
  if (cached) return cached;

  const video = resolveVideo(source);
  const poster = (async () => {
    if (!video.embedUrl || !video.sourceUrl) return undefined;

    if (video.provider === 'youtube') {
      const videoId = new URL(video.embedUrl).pathname.split('/').filter(Boolean).at(-1);
      return videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : undefined;
    }

    const endpoint =
      video.provider === 'loom'
        ? new URL('https://www.loom.com/v1/oembed')
        : video.provider === 'vimeo'
          ? new URL('https://vimeo.com/api/oembed.json')
          : undefined;
    if (!endpoint) return undefined;
    endpoint.searchParams.set('url', video.sourceUrl);
    return fetchOEmbedThumbnail(endpoint);
  })();

  posterCache.set(source, poster);
  return poster;
}

export function videoProviderLabel(provider: VideoProvider) {
  if (provider === 'loom') return 'Loom';
  if (provider === 'youtube') return 'YouTube';
  if (provider === 'vimeo') return 'Vimeo';
  return 'video';
}
