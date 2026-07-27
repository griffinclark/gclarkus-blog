import Markdoc, { type Config, type Node } from '@markdoc/markdoc';
import { createHash } from 'node:crypto';
import { FieldValue, Firestore } from '@google-cloud/firestore';
import matter from 'gray-matter';
import { normalizeChecklistDefinition } from './checklist-markup.ts';

// GitHub remains the durable source; these collections are the immediate reader overlay.
const POSTS_COLLECTION = 'live_blog_posts';
const IMAGES_COLLECTION = 'live_blog_images';
const IMAGE_CHUNK_BYTES = 700 * 1024;
const MAX_POST_BYTES = 500 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_SYNC_BYTES = 16 * 1024 * 1024;

const postPathPattern =
  /^apps\/blog\/src\/content\/posts\/([a-z0-9](?:[a-z0-9-]{0,158}[a-z0-9])?)\.(?:md|mdoc)$/;
const imagePathPattern =
  /^apps\/blog\/public(\/images\/posts\/[a-z0-9](?:[a-z0-9-]{0,158}[a-z0-9])?\/[^/?#\\]+\.(?:avif|gif|jpe?g|png|webp))$/i;

const imageContentTypes = new Map([
  ['.avif', 'image/avif'],
  ['.gif', 'image/gif'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
]);

type SyncAddition = {
  path: string;
  contents: string;
};

export type LiveContentSyncPayload = {
  commit: string;
  additions: SyncAddition[];
  deletions?: string[];
  deletedPostPath?: string;
};

type ParsedPost = {
  title: string;
  description: string;
  publishedOn: string;
  tags: string[];
  draft: boolean;
  cover?: string;
  body: string;
  html: string;
};

export class LiveContentInputError extends Error {}

let firestore: Firestore | undefined;

function getFirestore() {
  firestore ??= new Firestore({
    projectId:
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      'gclarkus-blog',
  });
  return firestore;
}

function imageDocumentId(path: string) {
  return createHash('sha256').update(path).digest('hex');
}

function imageContentType(path: string) {
  const extension = path.slice(path.lastIndexOf('.')).toLowerCase();
  return imageContentTypes.get(extension);
}

function liveImageUrl(path: string, commit: string) {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `/api/content-images${encodedPath}?v=${encodeURIComponent(commit)}`;
}

function resolveVideo(source: unknown) {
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

function renderVideo(node: Node, config: Config) {
  const attributes = node.transformAttributes(config);
  const title =
    typeof attributes.title === 'string' && attributes.title
      ? attributes.title
      : 'Embedded video';
  const caption = typeof attributes.caption === 'string' ? attributes.caption : '';
  const video = resolveVideo(attributes.url);
  const content = video.embedUrl
    ? new Markdoc.Tag('div', { class: 'video-embed__frame' }, [
        new Markdoc.Tag('iframe', {
          allow:
            'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
          allowfullscreen: true,
          loading: 'lazy',
          referrerpolicy: 'strict-origin-when-cross-origin',
          src: video.embedUrl,
          title,
        }),
      ])
    : new Markdoc.Tag('div', { class: 'video-embed__fallback' }, [
        new Markdoc.Tag('strong', {}, [title]),
        video.sourceUrl
          ? new Markdoc.Tag(
              'a',
              { href: video.sourceUrl, rel: 'noreferrer', target: '_blank' },
              ['Watch the video ↗'],
            )
          : new Markdoc.Tag('span', {}, ['This video link is not valid.']),
      ]);

  return new Markdoc.Tag(
    'figure',
    {
      class: 'video-embed',
      'data-analytics-video': '',
      'data-video-provider': video.provider,
      'data-video-title': title,
    },
    [
      content,
      ...(caption ? [new Markdoc.Tag('figcaption', {}, [caption])] : []),
    ],
  );
}

function renderChecklist(node: Node, config: Config) {
  const checklist = normalizeChecklistDefinition(node.transformAttributes(config));

  if (!checklist) {
    return new Markdoc.Tag(
      'p',
      { class: 'checklist-live-error' },
      ['This checklist is missing its title, description, or checkbox items.'],
    );
  }

  return new Markdoc.Tag(
    'div',
    {
      class: 'checklist-live-placeholder',
      'data-checklist-placeholder': '',
      'data-checklist-title': checklist.title,
      'data-checklist-description': checklist.description,
      'data-checklist-items': JSON.stringify(checklist.items),
    },
    [
      new Markdoc.Tag('p', { class: 'eyebrow' }, ['Interactive checklist']),
      new Markdoc.Tag('h2', {}, [checklist.title]),
      new Markdoc.Tag('p', {}, [checklist.description]),
      new Markdoc.Tag(
        'ol',
        {},
        checklist.items.map((item) => new Markdoc.Tag('li', {}, [item])),
      ),
    ],
  );
}

const markdocConfig: Config = {
  tags: {
    checklist: {
      attributes: {
        title: { type: String, required: true },
        description: { type: String, required: true },
        items: { type: Array, required: true },
      },
      transform: renderChecklist,
    },
    video: {
      attributes: {
        url: { type: String, required: true },
        title: { type: String },
        caption: { type: String },
      },
      transform: renderVideo,
    },
  },
};

function normalizePublishedOn(value: unknown) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  throw new LiveContentInputError('The post has an invalid publication date.');
}

export function renderLivePostBody(body: string) {
  const ast = Markdoc.parse(body);
  const transformed = Markdoc.transform(ast, markdocConfig);
  return Markdoc.renderers.html(transformed);
}

function parsePost(source: Buffer): ParsedPost {
  if (source.byteLength > MAX_POST_BYTES) {
    throw new LiveContentInputError('The post is too large for instant publishing.');
  }

  const parsed = matter(source.toString('utf8'));
  const title = typeof parsed.data.title === 'string' ? parsed.data.title.trim() : '';
  const description =
    typeof parsed.data.description === 'string' ? parsed.data.description.trim() : '';
  const tags = Array.isArray(parsed.data.tags)
    ? parsed.data.tags.filter((tag: unknown): tag is string => typeof tag === 'string')
    : [];
  const cover =
    typeof parsed.data.cover === 'string' && parsed.data.cover.startsWith('/images/posts/')
      ? parsed.data.cover
      : undefined;

  if (!title || !description) {
    throw new LiveContentInputError('The post needs a title and summary.');
  }

  return {
    title,
    description,
    publishedOn: normalizePublishedOn(parsed.data.publishedOn),
    tags,
    draft: parsed.data.draft !== false,
    cover,
    body: parsed.content,
    html: renderLivePostBody(parsed.content),
  };
}

function decodeAddition(addition: SyncAddition) {
  if (
    !addition ||
    typeof addition.path !== 'string' ||
    typeof addition.contents !== 'string' ||
    addition.contents.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 16
  ) {
    throw new LiveContentInputError('The instant publishing payload is invalid.');
  }

  return Buffer.from(addition.contents, 'base64');
}

async function storeImage(path: string, bytes: Buffer, commit: string) {
  const contentType = imageContentType(path);
  if (!contentType || bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new LiveContentInputError(`The image ${path} cannot be instantly published.`);
  }

  const database = getFirestore();
  const image = database.collection(IMAGES_COLLECTION).doc(imageDocumentId(path));
  const existingChunks = await image.collection('chunks').get();
  const chunks = Math.ceil(bytes.byteLength / IMAGE_CHUNK_BYTES);
  const batch = database.batch();

  for (const existing of existingChunks.docs) batch.delete(existing.ref);
  for (let index = 0; index < chunks; index += 1) {
    const start = index * IMAGE_CHUNK_BYTES;
    batch.set(image.collection('chunks').doc(String(index).padStart(4, '0')), {
      bytes: bytes.subarray(start, start + IMAGE_CHUNK_BYTES),
    });
  }
  batch.set(image, {
    path,
    commit,
    contentType,
    size: bytes.byteLength,
    chunks,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
}

async function deleteImage(path: string) {
  const database = getFirestore();
  const image = database.collection(IMAGES_COLLECTION).doc(imageDocumentId(path));
  const existingChunks = await image.collection('chunks').get();
  const batch = database.batch();
  for (const existing of existingChunks.docs) batch.delete(existing.ref);
  batch.delete(image);
  await batch.commit();
}

async function resolveStoredImages(paths: string[]) {
  const database = getFirestore();
  const uniquePaths = [...new Set(paths)];
  const snapshots = await Promise.all(
    uniquePaths.map((path) =>
      database.collection(IMAGES_COLLECTION).doc(imageDocumentId(path)).get(),
    ),
  );
  const stored = new Map<string, string>();

  snapshots.forEach((snapshot, index) => {
    const data = snapshot.data();
    if (
      snapshot.exists &&
      data?.path === uniquePaths[index] &&
      typeof data.commit === 'string'
    ) {
      stored.set(uniquePaths[index], liveImageUrl(uniquePaths[index], data.commit));
    }
  });
  return stored;
}

function postImagePaths(post: ParsedPost) {
  const paths = [...post.html.matchAll(/\bsrc="(\/images\/posts\/[^"]+)"/g)].map(
    (match) => match[1],
  );
  if (post.cover) paths.push(post.cover);
  return paths;
}

function rewriteStoredImages(html: string, images: Map<string, string>) {
  return html.replace(
    /(\bsrc=")(\/images\/posts\/[^"]+)(")/g,
    (match, before: string, path: string, after: string) =>
      images.has(path) ? `${before}${images.get(path)}${after}` : match,
  );
}

function validatePayload(payload: unknown): LiveContentSyncPayload {
  if (!payload || typeof payload !== 'object') {
    throw new LiveContentInputError('The instant publishing payload is invalid.');
  }
  const candidate = payload as Partial<LiveContentSyncPayload>;
  if (
    typeof candidate.commit !== 'string' ||
    !/^[a-f0-9]{40}$/i.test(candidate.commit) ||
    !Array.isArray(candidate.additions) ||
    (candidate.deletions !== undefined && !Array.isArray(candidate.deletions)) ||
    (candidate.deletedPostPath !== undefined &&
      typeof candidate.deletedPostPath !== 'string')
  ) {
    throw new LiveContentInputError('The instant publishing payload is invalid.');
  }
  return candidate as LiveContentSyncPayload;
}

export async function syncLiveContent(input: unknown) {
  const payload = validatePayload(input);
  let totalBytes = 0;
  let postAddition: { slug: string; bytes: Buffer } | undefined;
  const images: Array<{ path: string; bytes: Buffer }> = [];

  for (const addition of payload.additions) {
    const bytes = decodeAddition(addition);
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_SYNC_BYTES) {
      throw new LiveContentInputError('The instant publishing payload is too large.');
    }

    const postMatch = postPathPattern.exec(addition.path);
    if (postMatch) {
      postAddition = { slug: postMatch[1], bytes };
      continue;
    }

    const imageMatch = imagePathPattern.exec(addition.path);
    if (imageMatch) images.push({ path: imageMatch[1], bytes });
  }

  for (const image of images) {
    await storeImage(image.path, image.bytes, payload.commit);
  }

  for (const deletion of payload.deletions || []) {
    if (typeof deletion !== 'string') continue;
    const imageMatch = imagePathPattern.exec(deletion);
    if (imageMatch) await deleteImage(imageMatch[1]);
  }

  if (payload.deletedPostPath) {
    const deletedPost = postPathPattern.exec(payload.deletedPostPath);
    if (!deletedPost) {
      throw new LiveContentInputError('The deleted post path is invalid.');
    }
    await getFirestore().collection(POSTS_COLLECTION).doc(deletedPost[1]).set({
      id: deletedPost[1],
      deleted: true,
      commit: payload.commit,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { slug: deletedPost[1], deleted: true };
  }

  if (!postAddition) {
    throw new LiveContentInputError('The post content was not included in the save.');
  }

  const post = parsePost(postAddition.bytes);
  const storedImages = await resolveStoredImages(postImagePaths(post));
  const cover = post.cover
    ? storedImages.get(post.cover) || post.cover
    : undefined;

  await getFirestore().collection(POSTS_COLLECTION).doc(postAddition.slug).set({
    id: postAddition.slug,
    title: post.title,
    description: post.description,
    publishedOn: post.publishedOn,
    tags: post.tags,
    draft: post.draft,
    cover: cover || null,
    body: post.body,
    html: rewriteStoredImages(post.html, storedImages),
    deleted: false,
    commit: payload.commit,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return { slug: postAddition.slug, deleted: false };
}
