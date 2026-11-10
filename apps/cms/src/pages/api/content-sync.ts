import type { APIRoute } from 'astro';
import { GoogleAuth } from 'google-auth-library';
import { getCMSAccessToken, hasCMSAnalyticsAccess } from '../../lib/cms-auth';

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
const productionRef =
  'https://api.github.com/repos/griffinclark/gclarkus-blog/git/ref/heads/main';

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

    let commit: unknown;
    try {
      commit = JSON.parse(body)?.commit;
    } catch {
      return json(400, { error: 'The instant publishing payload is invalid.' });
    }
    if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit)) {
      return json(400, { error: 'The instant publishing commit is invalid.' });
    }

    const refResponse = await fetch(productionRef, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${getCMSAccessToken(request)}`,
        'User-Agent': 'gclarkus-cms-publishing',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(5_000),
    });
    if (!refResponse.ok) {
      throw new Error(`Unable to verify the GitHub production branch (${refResponse.status}).`);
    }
    const ref = (await refResponse.json()) as { object?: { sha?: string } };
    if (ref.object?.sha !== commit) {
      return json(409, { error: 'Only the current main branch commit can update the live site.' });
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
