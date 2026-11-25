import { getCollection, type CollectionEntry } from 'astro:content';
import { Firestore } from '@google-cloud/firestore';
import { normalizePostTitle } from '../../../../shared/post-title';
import { normalizeSavedPostHtml } from './post-headings';
import { getVideoPoster } from './video';
import { getSanityPosts, usesSanity, type SanityBlogPost } from './sanity';

export type StaticPost = CollectionEntry<'posts'>;

type PostData = {
  title: string;
  description: string;
  publishedOn: Date;
  tags: string[];
  draft: boolean;
  video?: string;
  cover?: string;
};

export type LivePost = {
  id: string;
  data: PostData;
  body: string;
  liveHtml: string;
  source: 'live';
};

export type Post = StaticPost | LivePost | SanityBlogPost;

const postRedirects = new Map([
  ['what-s-a-product-team', 'the-planck-product-team'],
]);

export function getPostRedirect(id: string) {
  return postRedirects.get(id);
}

const LIVE_POSTS_COLLECTION = 'live_blog_posts';
const LIVE_POST_CACHE_MS = 750;

let firestore: Firestore | undefined;
let livePostCache: LivePost[] = [];
let livePostCacheExpiresAt = 0;
let livePostRequest: Promise<LivePost[]> | undefined;
let lastLivePostErrorAt = 0;

function getFirestore() {
  firestore ??= new Firestore({
    projectId:
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      'gclarkus-blog',
  });
  return firestore;
}

function parseLivePost(id: string, value: Record<string, unknown>): LivePost | null {
  if (value.deleted === true) {
    return {
      id,
      data: {
        title: '',
        description: '',
        publishedOn: new Date(0),
        tags: [],
        draft: true,
      },
      body: '',
      liveHtml: '',
      source: 'live',
    };
  }

  const publishedOn =
    typeof value.publishedOn === 'string'
      ? new Date(`${value.publishedOn}T00:00:00.000Z`)
      : new Date(Number.NaN);
  if (
    typeof value.title !== 'string' ||
    typeof value.description !== 'string' ||
    typeof value.body !== 'string' ||
    typeof value.html !== 'string' ||
    !Number.isFinite(publishedOn.getTime())
  ) {
    return null;
  }

  const title = normalizePostTitle(value.title);
  if (!title) return null;

  return {
    id,
    data: {
      title,
      description: value.description,
      publishedOn,
      tags: Array.isArray(value.tags)
        ? value.tags.filter((tag): tag is string => typeof tag === 'string')
        : [],
      draft: value.draft !== false,
      video: typeof value.video === 'string' ? value.video : undefined,
      cover: typeof value.cover === 'string' ? value.cover : undefined,
    },
    body: value.body,
    liveHtml: normalizeSavedPostHtml(value.html, title),
    source: 'live',
  };
}

async function fetchLivePosts() {
  try {
    const snapshot = await getFirestore().collection(LIVE_POSTS_COLLECTION).get();
    const posts = snapshot.docs
      .map((document) => parseLivePost(document.id, document.data()))
      .filter((post): post is LivePost => Boolean(post));
    livePostCache = posts;
    livePostCacheExpiresAt = Date.now() + LIVE_POST_CACHE_MS;
    return posts;
  } catch (error) {
    if (Date.now() - lastLivePostErrorAt > 60_000) {
      console.error('Unable to read instantly published posts; using repository content.', error);
      lastLivePostErrorAt = Date.now();
    }
    return livePostCache;
  } finally {
    livePostRequest = undefined;
  }
}

async function getLivePosts() {
  if (livePostCacheExpiresAt > Date.now()) return livePostCache;
  livePostRequest ??= fetchLivePosts();
  return livePostRequest;
}

export function isPostPublished(post: Post, now = new Date()) {
  return !post.data.draft && post.data.publishedOn.getTime() <= now.getTime();
}

export async function getPublishedPosts() {
  if (usesSanity()) {
    const posts = await getSanityPosts();
    return posts.filter(post => !getPostRedirect(post.id) && isPostPublished(post))
      .sort((a, b) => b.data.publishedOn.getTime() - a.data.publishedOn.getTime());
  }

  const [repositoryPosts, livePosts] = await Promise.all([
    getCollection('posts'),
    getLivePosts(),
  ]);
  const posts = new Map<string, Post>(
    repositoryPosts.map((post) => [post.id, post]),
  );
  for (const post of livePosts) posts.set(post.id, post);

  return [...posts.values()]
    .filter((post) => !getPostRedirect(post.id) && isPostPublished(post))
    .sort((a, b) => b.data.publishedOn.getTime() - a.data.publishedOn.getTime());
}

export async function getPublishedPost(id: string) {
  const posts = await getPublishedPosts();
  return posts.find((post) => post.id === id);
}

export function isLivePost(post: Post): post is LivePost {
  return 'source' in post && post.source === 'live';
}

export function isSanityPost(post: Post): post is SanityBlogPost {
  return 'source' in post && post.source === 'sanity';
}

export function getPostHref(post: Post) {
  return `/posts/${post.id}/`;
}

export async function getPostCover(post: Post) {
  if (post.data.video) {
    if (post.data.cover?.startsWith('https://')) return post.data.cover;
    const videoPoster = await getVideoPoster(post.data.video);
    if (videoPoster) return videoPoster;
  }
  return post.data.cover;
}

export function getReadingTime(body: string | undefined) {
  const words = body?.trim().split(/\s+/).length ?? 0;
  return Math.max(1, Math.ceil(words / 220));
}

export function getAllTags(posts: Post[]) {
  const counts = new Map<string, number>();

  for (const post of posts) {
    for (const tag of post.data.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([name, count]) => ({ name, count, slug: slugifyTag(name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function slugifyTag(tag: string) {
  return tag
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
