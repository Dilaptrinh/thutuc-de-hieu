import type { APIRoute } from 'astro';
import { getPublicSiteUrl } from '../lib/server-env';

export const GET: APIRoute = async () => {
  const siteUrl = getPublicSiteUrl();
  const body = ['User-agent: *', 'Allow: /', 'Disallow: /quan-tri', 'Disallow: /api/', '', `Sitemap: ${siteUrl}/sitemap.xml`, ''].join('\n');
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    },
  });
};
