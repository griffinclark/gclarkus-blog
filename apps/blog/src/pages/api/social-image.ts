import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { isSanityImageHost } from '@lib/sanity';
import { SITE } from '@lib/site';

export const prerender = false;

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const socialImageCache = new Map<string, Promise<Buffer>>();

function isTrustedImage(source: URL, requestUrl: URL) {
  if (source.protocol !== 'https:' && source.protocol !== 'http:') return false;
  if (source.origin === requestUrl.origin || source.origin === SITE.url) {
    return (
      source.pathname.startsWith('/images/posts/') ||
      source.pathname.startsWith('/api/content-images/')
    );
  }

  const hostname = source.hostname.toLowerCase();
  return (
    isSanityImageHost(source) ||
    hostname === 'cdn.loom.com' ||
    hostname === 'i.ytimg.com' ||
    hostname === 'vumbnail.com' ||
    hostname === 'i.vimeocdn.com' ||
    hostname.endsWith('.vimeocdn.com')
  );
}

async function buildSocialImage(source: URL) {
  const response = await fetch(source, {
    headers: {
      Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif',
      'User-Agent': 'Griffin-Social-Image/1.0 (+https://gclark.us)',
    },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
    throw new Error('The source image is unavailable.');
  }

  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_IMAGE_BYTES) throw new Error('The source image is too large.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('The source image is too large.');
  }

  return sharp(bytes, { animated: false })
    .rotate()
    .resize(1200, 630, { fit: 'cover', position: 'attention' })
    .flatten({ background: '#101211' })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}

export const GET: APIRoute = async ({ url }) => {
  const sourceValue = url.searchParams.get('src');
  if (!sourceValue || sourceValue.length > 2_048) {
    return new Response(null, { status: 302, headers: { Location: '/social-card.jpg' } });
  }

  try {
    const source = new URL(sourceValue, url.origin);
    if (!isTrustedImage(source, url)) throw new Error('This image host is not allowed.');
    let image = socialImageCache.get(source.href);
    if (!image) {
      image = buildSocialImage(source);
      socialImageCache.set(source.href, image);
    }

    return new Response(new Uint8Array(await image), {
      headers: {
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Unable to render social preview image.', error);
    return new Response(null, {
      status: 302,
      headers: {
        'Cache-Control': 'public, max-age=300',
        Location: '/social-card.jpg',
      },
    });
  }
};
