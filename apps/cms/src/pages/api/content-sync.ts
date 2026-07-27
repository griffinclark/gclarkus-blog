import type { APIRoute } from 'astro';
import { hasCMSAnalyticsAccess } from '../../lib/cms-auth';
import {
  LiveContentInputError,
  syncLiveContent,
} from '../../lib/live-content';

export const prerender = false;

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
      error: 'The save reached GitHub, but the live site could not be refreshed.',
    });
  }
};
