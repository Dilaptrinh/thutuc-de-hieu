import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async (context, next) => {
  const isAdmin = context.url.pathname.startsWith('/quan-tri');
  const response = await next();
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-Frame-Options', 'DENY');
  if (isAdmin) {
    // Admin render phía client, không index, không để CDN cache HTML admin.
    response.headers.set('Cache-Control', 'no-store, private');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    response.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  }
  if (response.status >= 400) {
    // Không cache trang lỗi (404/503) trên CDN.
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
});
