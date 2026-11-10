import type { PortableTextBlock } from '@portabletext/types';
import type { SanityImageSource } from '@sanity/image-url';
import { createImageUrlBuilder } from '@sanity/image-url';
import { stegaClean } from '@sanity/client/stega';
import { sanityClient } from 'sanity:client';
import { draftClient } from './preview';

export interface PilotPost {
  _id: string;
  title: string;
  slug: string;
  description: string;
  publishedOn: string;
  tags?: string[];
  videoUrl?: string;
  cover?: SanityImageSource;
  body?: PortableTextBlock[];
}

type PostSummary = Pick<PilotPost, '_id' | 'title' | 'slug'>;
const publishedClient = sanityClient.withConfig({ perspective: 'published' });
const imageBuilder = createImageUrlBuilder(sanityClient);

function fetchClient(preview: boolean) {
  const client = preview ? draftClient() : publishedClient;
  if (!client) throw new Error('Pilot preview is not configured.');
  return client;
}

export function listPosts(preview: boolean) {
  return fetchClient(preview).fetch<PostSummary[]>(
    '*[_type == "post" && defined(slug.current)] | order(_updatedAt desc){_id,title,"slug":slug.current}',
    {},
    { stega: preview },
  );
}

export function getPost(slug: string, preview: boolean) {
  return fetchClient(preview).fetch<PilotPost | null>(
    '*[_type == "post" && slug.current == $slug][0]{_id,title,"slug":slug.current,description,"publishedOn":coalesce(publishedOn,_createdAt),tags,videoUrl,cover,body}',
    { slug },
    { stega: preview },
  );
}

export function postPath(slug: string, preview: boolean) {
  return (preview ? '/preview/' : '/posts/') + encodeURIComponent(stegaClean(slug)) + '/';
}

export function imageUrl(image: SanityImageSource) {
  return imageBuilder.image(stegaClean(image)).width(1400).fit('max').auto('format').url();
}
