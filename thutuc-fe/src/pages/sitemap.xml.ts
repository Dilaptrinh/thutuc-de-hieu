import type { APIRoute } from 'astro';
import { getApiInternalUrl, getPublicSiteUrl } from '../lib/server-env';
import { getCategories, getProcedures } from '../lib/api';

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

interface SitemapEntry {
  loc: string;
  lastmod?: string | null;
}

export const GET: APIRoute = async () => {
  const siteUrl = getPublicSiteUrl();
  const entries: SitemapEntry[] = [
    { loc: `${siteUrl}/` },
    { loc: `${siteUrl}/tim-kiem` },
    { loc: `${siteUrl}/cap-nhat` },
  ];
  try {
    const categories = await getCategories();
    for (const category of categories) {
      entries.push({ loc: `${siteUrl}/danh-muc/${category.slug}` });
    }
    let offset = 0;
    for (;;) {
      const list = await getProcedures({ limit: 50, offset });
      for (const item of list.items) {
        entries.push({ loc: `${siteUrl}/thu-tuc/${item.slug}`, lastmod: item.updated_at });
      }
      offset += list.items.length;
      if (offset >= list.total || list.items.length === 0) break;
    }
    const pagesResponse = await fetch(`${getApiInternalUrl()}/api/v1/pages`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (pagesResponse.ok) {
      const data = (await pagesResponse.json()) as { items?: Array<{ slug: string; updated_at: string }> };
      for (const page of data.items ?? []) {
        entries.push({ loc: `${siteUrl}/trang/${page.slug}`, lastmod: page.updated_at });
      }
    }
  } catch {
    // API lỗi: vẫn trả sitemap tối thiểu thay vì 500
  }

  const seen = new Set<string>();
  const unique = entries.filter((entry) => {
    if (seen.has(entry.loc)) return false;
    seen.add(entry.loc);
    return true;
  });

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...unique.map((entry) =>
      [
        '  <url>',
        `    <loc>${xmlEscape(entry.loc)}</loc>`,
        ...(entry.lastmod ? [`    <lastmod>${new Date(entry.lastmod).toISOString()}</lastmod>`] : []),
        '  </url>',
      ].join('\n'),
    ),
    '</urlset>',
  ].join('\n');

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    },
  });
};
