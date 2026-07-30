import type { APIRoute } from 'astro';
import { hasCMSAnalyticsAccess } from '../../lib/cms-auth';
import { getLinkPreview } from '../../lib/link-preview';

export const prerender = false;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'private, max-age=300',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export const GET: APIRoute = async ({ request, url }) => {
  if (!(await hasCMSAnalyticsAccess(request))) {
    return json(401, { error: 'Unauthorized.' });
  }

  const source = (url.searchParams.get('url') || '').trim();
  if (!source || source.length > 2_048) {
    return json(400, { error: 'A valid link is required.' });
  }

  try {
    return json(200, await getLinkPreview(source));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'This link could not be previewed.';
    return json(422, { error: message });
  }
};
