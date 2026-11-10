import type { APIRoute } from 'astro';
import { validatePreviewUrl } from '@sanity/preview-url-secret';
import { draftClient, issuePreviewCookie, previewCookie, previewMaxAge } from '../../../lib/preview';

export const GET: APIRoute = async ({ request, cookies, url, redirect }) => {
  const client = draftClient();
  if (!client) return new Response('Pilot preview is not configured.', { status: 503 });
  const validation = await validatePreviewUrl(client, request.url);
  if (!validation.isValid) return new Response('Invalid preview secret.', { status: 401 });

  const destination = new URL(validation.redirectTo || '/preview/', url);
  const localPreview = destination.origin === url.origin &&
    /^\/preview(?:\/[a-z0-9-]+)?\/?$/.test(destination.pathname);
  cookies.set(previewCookie, issuePreviewCookie(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: url.protocol === 'https:',
    path: '/',
    maxAge: previewMaxAge,
  });
  return redirect(localPreview ? destination.pathname : '/preview/', 307);
};
