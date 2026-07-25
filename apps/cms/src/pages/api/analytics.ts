import type { APIRoute } from 'astro';
import { getAnalyticsReport } from '../../lib/analytics-data';
import { hasCMSAnalyticsAccess } from '../../lib/cms-auth';

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  if (!(await hasCMSAnalyticsAccess(request))) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const requestedDays = Number(url.searchParams.get('days') || 30);
  const days = Number.isFinite(requestedDays)
    ? Math.min(365, Math.max(1, Math.round(requestedDays)))
    : 30;
  const requestedSlug = (url.searchParams.get('slug') || '').trim();
  const postSlug =
    requestedSlug && /^[a-z0-9](?:[a-z0-9-]{0,158}[a-z0-9])?$/.test(requestedSlug)
      ? requestedSlug
      : undefined;

  try {
    const report = await getAnalyticsReport({ days, postSlug });
    return new Response(JSON.stringify(report), {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Unable to build CMS analytics report.', error);
    return new Response(JSON.stringify({ error: 'Analytics are temporarily unavailable.' }), {
      status: 503,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
};
