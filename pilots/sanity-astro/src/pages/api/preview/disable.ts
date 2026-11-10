import type { APIRoute } from 'astro';
import { previewCookie } from '../../../lib/preview';

export const GET: APIRoute = ({ cookies, redirect }) => {
  cookies.delete(previewCookie, { path: '/' });
  return redirect('/', 307);
};
