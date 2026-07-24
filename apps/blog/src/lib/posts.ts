import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'posts'>;

export function isPostPublished(post: Post, now = new Date()) {
  return !post.data.draft && post.data.publishedOn.getTime() <= now.getTime();
}

export async function getPublishedPosts() {
  const posts = await getCollection('posts');

  return posts
    .filter((post) => isPostPublished(post))
    .sort((a, b) => b.data.publishedOn.getTime() - a.data.publishedOn.getTime());
}

export function getPostHref(post: Post) {
  return `/posts/${post.id}/`;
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
