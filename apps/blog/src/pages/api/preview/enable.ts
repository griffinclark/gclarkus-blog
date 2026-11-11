import type { APIRoute } from 'astro';
import { validatePreviewUrl } from '@sanity/preview-url-secret';
import { getSanityClient, usesSanity } from '@lib/sanity';
import { issuePreviewCookie, previewCookie, previewHeaders, previewMaxAge } from '@lib/sanity-preview';

export const GET: APIRoute = async ({ request, cookies, url }) => {
  if (!usesSanity()) return new Response(null, { status: 404, headers: previewHeaders });
  const { isValid, redirectTo } = await validatePreviewUrl(getSanityClient(), request.url);
  if (!isValid) return new Response('Invalid preview session.', { status: 401, headers: previewHeaders });

  const target = new URL(redirectTo || '/preview/about/', url);
  const isPreview = target.origin === url.origin && /^\/preview\/(?:about|posts\/[a-z0-9-]+)\/?$/.test(target.pathname);
  const secure = url.protocol === 'https:';
  const crossSiteFrame = request.headers.get('sec-fetch-dest') === 'iframe' && request.headers.get('sec-fetch-site') === 'cross-site';
  cookies.set(previewCookie, issuePreviewCookie(), {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    partitioned: secure && crossSiteFrame,
    path: '/',
    maxAge: previewMaxAge,
  });

  return new Response(null, {
    status: 307,
    headers: { ...previewHeaders, Location: isPreview ? target.pathname : '/preview/about/' },
  });
};
