import type { APIRoute } from 'astro';
import { previewCookie, previewHeaders } from '@lib/sanity-preview';

export const GET: APIRoute = ({ url }) => {
  const expiry = previewCookie + '=; Path=/; HttpOnly; Max-Age=0';
  const secureExpiry = expiry + '; Secure; SameSite=None';
  const headers = new Headers({ ...previewHeaders, Location: '/' });
  headers.append('Set-Cookie', url.protocol === 'https:' ? secureExpiry : expiry + '; SameSite=Lax');
  if (url.protocol === 'https:') headers.append('Set-Cookie', secureExpiry + '; Partitioned');
  return new Response(null, { status: 307, headers });
};
