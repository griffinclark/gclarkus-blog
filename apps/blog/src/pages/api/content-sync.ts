import { OAuth2Client } from 'google-auth-library';
import type { APIRoute } from 'astro';
import { usesSanity } from '@lib/sanity';
import {
  LiveContentInputError,
  syncLiveContent,
} from '../../lib/live-content';

export const prerender = false;

const expectedServiceAccount =
  import.meta.env.LIVE_CONTENT_CMS_SERVICE_ACCOUNT ||
  process.env.LIVE_CONTENT_CMS_SERVICE_ACCOUNT ||
  'gclarkus-cms-runtime@gclarkus-blog.iam.gserviceaccount.com';
const liveContentAudience =
  import.meta.env.LIVE_CONTENT_AUDIENCE ||
  process.env.LIVE_CONTENT_AUDIENCE ||
  'https://gclarkus-blog-isqd3s5d7q-uw.a.run.app';
const tokenVerifier = new OAuth2Client();

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function isAuthorized(request: Request) {
  const authorization = request.headers.get('authorization') || '';
  if (!authorization.startsWith('Bearer ')) return false;

  try {
    const ticket = await tokenVerifier.verifyIdToken({
      idToken: authorization.slice('Bearer '.length),
      audience: liveContentAudience,
    });
    const identity = ticket.getPayload();
    return (
      identity?.email_verified === true &&
      identity.email?.toLowerCase() === expectedServiceAccount.toLowerCase()
    );
  } catch {
    return false;
  }
}

export const POST: APIRoute = async ({ request }) => {
  if (usesSanity()) return json(410, { error: 'Publish this post from Sanity Studio.' });
  if (!(await isAuthorized(request))) {
    return json(401, { error: 'Unauthorized.' });
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return json(415, { error: 'Expected JSON.' });
  }

  try {
    const result = await syncLiveContent(await request.json());
    return json(200, { ok: true, ...result });
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof LiveContentInputError) {
      return json(400, {
        error:
          error instanceof Error
            ? error.message
            : 'The instant publishing payload is invalid.',
      });
    }

    console.error('Instant content publishing failed.', error);
    return json(503, {
      error: 'The live site could not store the latest post.',
    });
  }
};
