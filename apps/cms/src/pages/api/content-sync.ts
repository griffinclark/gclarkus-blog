import type { APIRoute } from 'astro';
import { GoogleAuth } from 'google-auth-library';
import { hasCMSAnalyticsAccess } from '../../lib/cms-auth';

export const prerender = false;

const liveContentServiceUrl = (
  import.meta.env.LIVE_CONTENT_SERVICE_URL ||
  process.env.LIVE_CONTENT_SERVICE_URL ||
  'https://gclarkus-blog-isqd3s5d7q-uw.a.run.app'
).replace(/\/+$/, '');
const liveContentAudience =
  import.meta.env.LIVE_CONTENT_AUDIENCE ||
  process.env.LIVE_CONTENT_AUDIENCE ||
  'https://gclarkus-blog-isqd3s5d7q-uw.a.run.app';

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export const POST: APIRoute = async ({ request, url }) => {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) {
    return json(403, { error: 'Invalid origin.' });
  }
  if (!(await hasCMSAnalyticsAccess(request))) {
    return json(401, { error: 'Unauthorized.' });
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return json(415, { error: 'Expected JSON.' });
  }

  try {
    const body = await request.text();
    if (!body || body.length > 24 * 1024 * 1024) {
      return json(400, { error: 'The instant publishing payload is invalid.' });
    }

    const identityClient = await new GoogleAuth().getIdTokenClient(liveContentAudience);
    const identityHeaders = await identityClient.getRequestHeaders();
    const authorization = identityHeaders.get('authorization');
    if (!authorization) {
      throw new Error('Unable to create the CMS service identity token.');
    }

    const response = await fetch(`${liveContentServiceUrl}/api/content-sync`, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json',
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    const result = await response.json().catch(() => ({
      error: 'The live site returned an invalid response.',
    }));
    return json(response.status, result);
  } catch (error) {
    console.error('Instant content publishing failed.', error);
    return json(503, {
      error: 'The save reached GitHub, but the live site could not be refreshed.',
    });
  }
};
