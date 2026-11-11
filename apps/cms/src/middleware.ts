import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async ({ url, redirect }, next) => {
  if (import.meta.env.PUBLIC_SANITY_PROJECT_ID) {
    if (url.pathname === '/keystatic' || url.pathname.startsWith('/keystatic/')) {
      return redirect('/studio/');
    }
    if (url.pathname === '/api/content-sync') {
      return new Response('Publish this post from Sanity Studio.', { status: 410 });
    }
  }
  return next();
});
