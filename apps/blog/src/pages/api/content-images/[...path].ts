import { createHash } from 'node:crypto';
import { Firestore } from '@google-cloud/firestore';
import type { APIRoute } from 'astro';

export const prerender = false;

const IMAGES_COLLECTION = 'live_blog_images';
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const imagePathPattern =
  /^\/images\/posts\/[a-z0-9](?:[a-z0-9-]{0,158}[a-z0-9])?\/[^/?#]+\.(?:avif|gif|jpe?g|png|webp)$/i;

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

function notFound() {
  return new Response('Not found.', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export const GET: APIRoute = async ({ params, url }) => {
  const path = `/${params.path || ''}`;
  if (!imagePathPattern.test(path)) return notFound();

  try {
    const image = await getFirestore()
      .collection(IMAGES_COLLECTION)
      .doc(imageDocumentId(path))
      .get();
    const metadata = image.data();
    if (
      !image.exists ||
      metadata?.path !== path ||
      typeof metadata.contentType !== 'string' ||
      typeof metadata.commit !== 'string' ||
      !Number.isInteger(metadata.chunks) ||
      metadata.chunks < 1 ||
      metadata.chunks > 32 ||
      !Number.isInteger(metadata.size) ||
      metadata.size < 1 ||
      metadata.size > MAX_IMAGE_BYTES
    ) {
      return notFound();
    }

    const chunks = await image.ref.collection('chunks').orderBy('__name__').get();
    if (chunks.size !== metadata.chunks) return notFound();
    const bytes = Buffer.concat(
      chunks.docs.map((chunk) => {
        const value = chunk.data().bytes;
        return value instanceof Uint8Array ? Buffer.from(value) : Buffer.alloc(0);
      }),
    );
    if (bytes.byteLength !== metadata.size) return notFound();

    const version = url.searchParams.get('v');
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Cache-Control':
          version === metadata.commit
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=0, must-revalidate',
        'Content-Length': String(bytes.byteLength),
        'Content-Type': metadata.contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error(`Unable to serve instantly published image ${path}.`, error);
    return new Response('Image temporarily unavailable.', {
      status: 503,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
};
