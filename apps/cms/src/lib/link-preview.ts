import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type LinkPreview = {
  url: string;
  title: string;
  description: string;
  image?: string;
  favicon?: string;
  siteName: string;
};

const MAX_HTML_BYTES = 768 * 1024;
const MAX_REDIRECTS = 4;
const CACHE_TTL_MS = 15 * 60 * 1000;
const previewCache = new Map<string, { expiresAt: number; preview: LinkPreview }>();

function isPrivateAddress(address: string) {
  if (isIP(address) === 4) {
    const octets = address.split('.').map(Number);
    return (
      octets[0] === 0 ||
      octets[0] === 10 ||
      octets[0] === 127 ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      octets[0] >= 224
    );
  }

  const normalized = address.toLowerCase();
  return (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    /^fe[89ab]/.test(normalized) ||
    normalized.startsWith('::ffff:127.') ||
    normalized.startsWith('::ffff:10.') ||
    normalized.startsWith('::ffff:192.168.')
  );
}

async function assertPublicUrl(url: URL) {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Only public web links can be previewed.');
  }
  if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) {
    throw new Error('Local links cannot be previewed.');
  }

  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error('Private network links cannot be previewed.');
  }
}

function decodeHtml(value: string) {
  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function attributes(tag: string) {
  const result = new Map<string, string>();
  for (const match of tag.matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    result.set(match[1].toLowerCase(), decodeHtml(match[2] ?? match[3] ?? match[4] ?? ''));
  }
  return result;
}

function absoluteAsset(value: string | undefined, pageUrl: URL) {
  if (!value || value.startsWith('data:')) return undefined;
  try {
    const asset = new URL(value, pageUrl);
    return asset.protocol === 'https:' ? asset.href : undefined;
  } catch {
    return undefined;
  }
}

function parsePreview(html: string, pageUrl: URL): LinkPreview {
  const metadata = new Map<string, string>();
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(tag[0]);
    const key = (attrs.get('property') || attrs.get('name') || '').toLowerCase();
    const content = attrs.get('content');
    if (key && content && !metadata.has(key)) metadata.set(key, content);
  }

  let favicon: string | undefined;
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(tag[0]);
    if ((attrs.get('rel') || '').toLowerCase().split(/\s+/).includes('icon')) {
      favicon = absoluteAsset(attrs.get('href'), pageUrl);
      if (favicon) break;
    }
  }

  const documentTitle = decodeHtml(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const title = decodeHtml(metadata.get('og:title') || metadata.get('twitter:title') || documentTitle);
  const description = decodeHtml(
    metadata.get('og:description') ||
      metadata.get('twitter:description') ||
      metadata.get('description') ||
      '',
  ).slice(0, 240);
  const siteName = decodeHtml(metadata.get('og:site_name') || pageUrl.hostname.replace(/^www\./, ''));

  return {
    url: pageUrl.href,
    title: title.slice(0, 180) || pageUrl.hostname,
    description,
    image: absoluteAsset(metadata.get('og:image') || metadata.get('twitter:image'), pageUrl),
    favicon: favicon || absoluteAsset('/favicon.ico', pageUrl),
    siteName: siteName.slice(0, 80),
  };
}

async function readHtml(response: Response) {
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_HTML_BYTES) throw new Error('This page is too large to preview.');
  if (!response.body) return '';

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_HTML_BYTES) {
      await reader.cancel();
      throw new Error('This page is too large to preview.');
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function getLinkPreview(source: string) {
  const cached = previewCache.get(source);
  if (cached && cached.expiresAt > Date.now()) return cached.preview;

  let current = new URL(source);
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    await assertPublicUrl(current);
    const response = await fetch(current, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'Griffin-Link-Preview/1.0 (+https://gclark.us)',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(6_000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || redirect === MAX_REDIRECTS) throw new Error('This link redirects too many times.');
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new Error(`The destination returned ${response.status}.`);
    if (!response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
      throw new Error('This destination is not a web page.');
    }

    const preview = parsePreview(await readHtml(response), current);
    previewCache.set(source, { expiresAt: Date.now() + CACHE_TTL_MS, preview });
    return preview;
  }

  throw new Error('This link could not be previewed.');
}
