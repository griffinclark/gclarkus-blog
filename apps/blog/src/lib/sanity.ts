import { createClient, type SanityClient } from '@sanity/client';
import { stegaClean } from '@sanity/client/stega';
import { createImageUrlBuilder, type SanityImageSource } from '@sanity/image-url';
import type { PortableTextBlock, TypedObject } from '@portabletext/types';
import { SITE } from './site';

const projectId = process.env.SANITY_PROJECT_ID;
const dataset = process.env.SANITY_DATASET;
const token = process.env.SANITY_READ_TOKEN;
const studioUrl = 'https://cms.gclark.us/studio';
const testHost = process.env.SANITY_TEST_API_HOST;
let client: SanityClient | undefined;

export function usesSanity() {
  return Boolean(projectId);
}

export function getSanityClient(preview = false, origin = SITE.url as string) {
  if (!projectId || !dataset || !token) throw new Error('The Sanity project, dataset and reader token are required.');
  if (testHost && !/^http:\/\/127\.0\.0\.1:\d+$/.test(testHost)) {
    throw new Error('Sanity test API must listen on IPv4 loopback.');
  }
  client ??= createClient({
    projectId,
    dataset,
    token,
    apiVersion: '2026-10-01',
    useCdn: false,
    ...(testHost ? { apiHost: testHost, useProjectHostname: false } : {}),
    stega: { studioUrl },
  });
  return client.withConfig({
    perspective: preview ? 'drafts' : 'published',
    stega: { studioUrl: origin === SITE.url ? studioUrl : process.env.SANITY_STUDIO_URL || studioUrl },
  });
}

export function safeContentUrl(value: unknown, kind: 'image' | 'link' = 'image') {
  if (typeof value !== 'string') return undefined;
  const clean = stegaClean(value);
  if (clean.startsWith('/') && !clean.startsWith('//') && !clean.includes('\\')) return clean;
  if (kind === 'link' && clean.startsWith('#')) return clean;
  try {
    const url = new URL(clean);
    if (url.protocol === 'https:' || (kind === 'link' && ['http:', 'mailto:'].includes(url.protocol))) return clean;
  } catch {
    return undefined;
  }
  return undefined;
}

export function sanityImageUrl(image: SanityImageSource | null | undefined) {
  if (!image) return undefined;
  return createImageUrlBuilder(getSanityClient()).image(stegaClean(image)).width(1600).fit('max').auto('format').url();
}

export type SanityBody = (PortableTextBlock | TypedObject)[];

type SanityPost = {
  _createdAt: string;
  title: string;
  description?: string;
  publishedOn?: string;
  slug: string;
  tags?: string[];
  videoUrl?: string;
  legacyCover?: string;
  cover?: SanityImageSource;
  body?: SanityBody;
};

type SanityAbout = {
  title: string;
  description?: string;
  portrait?: SanityImageSource;
  portraitAlt?: string;
  body?: SanityBody;
};

const postFields = '{_createdAt,title,description,publishedOn,"slug":slug.current,tags,videoUrl,legacyCover,cover,body}';

function bodyText(body: SanityBody) {
  return body.flatMap(block => {
    if (block._type === 'block') {
      return (block as PortableTextBlock).children.map(span => typeof span.text === 'string' ? span.text : '');
    }
    const item = block as TypedObject & { title?: string; description?: string; alt?: string; caption?: string; code?: string; items?: string[] };
    return [item.title, item.description, item.alt, item.caption, item.code, ...(item.items ?? [])];
  }).filter(Boolean).join(' ');
}

function mapPost(doc: SanityPost, preview: boolean) {
  const blocks = doc.body ?? [];
  const publishedOn = new Date(stegaClean(doc.publishedOn ?? doc._createdAt));
  return {
    id: stegaClean(doc.slug),
    data: {
      title: doc.title,
      description: doc.description ?? '',
      publishedOn,
      tags: doc.tags ?? [],
      draft: preview,
      video: safeContentUrl(doc.videoUrl),
      cover: sanityImageUrl(doc.cover) ?? safeContentUrl(doc.legacyCover),
    },
    body: bodyText(stegaClean(blocks)),
    blocks,
    source: 'sanity' as const,
  };
}

export type SanityBlogPost = ReturnType<typeof mapPost>;

export async function getSanityPosts() {
  const docs = await getSanityClient().fetch<SanityPost[]>(
    '*[_type == "post" && defined(slug.current)]' + postFields,
  );
  return docs.map(doc => mapPost(doc, false));
}

export async function getSanityPostPreview(slug: string, origin: string) {
  const doc = await getSanityClient(true, origin).fetch<SanityPost | null>(
    '*[_type == "post" && slug.current == $slug][0]' + postFields,
    { slug },
    { stega: true },
  );
  return doc ? mapPost(doc, true) : null;
}

export function getSanityAbout(preview = false, origin?: string) {
  return getSanityClient(preview, origin).fetch<SanityAbout | null>(
    '*[_id == "about"][0]{title,description,portrait,portraitAlt,body}',
    {},
    { stega: preview },
  );
}

export function isSanityImageHost(url: URL) {
  return url.origin === 'https://cdn.sanity.io' && Boolean(projectId && dataset) &&
    url.pathname.startsWith('/images/' + projectId + '/' + dataset + '/');
}
