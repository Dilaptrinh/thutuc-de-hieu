import { getSiteEnv, tryGetCloudflareEnv } from '../config/env.js';

export interface PurgeResult {
  skipped: boolean;
  ok: boolean;
  urls?: string[];
  error?: string;
}

const MAX_BATCH = 30;

function siteBaseUrl(): string {
  try {
    return getSiteEnv().PUBLIC_SITE_URL.replace(/\/+$/, '');
  } catch {
    return (process.env.PUBLIC_SITE_URL ?? '').replace(/\/+$/, '');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cloudflarePost(zoneId: string, token: string, body: unknown): Promise<{ ok: boolean; status: number; error?: string }> {
  const url = `https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`;
  const attempt = async (): Promise<{ ok: boolean; status: number; error?: string }> => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return { ok: true, status: response.status };
    let detail = '';
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      detail = '';
    }
    return { ok: false, status: response.status, error: `HTTP ${response.status}${detail ? `: ${detail}` : ''}` };
  };
  try {
    const first = await attempt();
    if (first.ok || (first.status !== 429 && first.status < 500)) return first;
    await sleep(500);
    return await attempt();
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Purge theo danh sách đường dẫn công khai (vd '/' , '/thu-tuc/slug').
 * Lỗi purge chỉ log, không ném lỗi để không rollback nghiệp vụ.
 */
export async function purgeByUrls(paths: readonly string[]): Promise<PurgeResult> {
  const base = siteBaseUrl();
  const urls = [...new Set(paths.map((path) => (path.startsWith('http://') || path.startsWith('https://') ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`)))];
  if (!base && urls.some((url) => url.startsWith('/'))) {
    console.log('[cloudflare] purge skipped (thiếu PUBLIC_SITE_URL):', urls.join(', '));
    return { skipped: true, ok: true, urls };
  }
  const env = tryGetCloudflareEnv();
  if (!env) {
    console.log('[cloudflare] purge skipped (thiếu token):', urls.join(', '));
    return { skipped: true, ok: true, urls };
  }
  let allOk = true;
  let lastError: string | undefined;
  for (let index = 0; index < urls.length; index += MAX_BATCH) {
    const batch = urls.slice(index, index + MAX_BATCH);
    const result = await cloudflarePost(env.CLOUDFLARE_ZONE_ID, env.CLOUDFLARE_API_TOKEN, { files: batch });
    if (!result.ok) {
      allOk = false;
      lastError = result.error;
      console.error('[cloudflare] purge lỗi:', result.error, 'urls:', batch.join(', '));
    }
  }
  if (allOk) console.log('[cloudflare] purge ok:', urls.join(', '));
  return { skipped: false, ok: allOk, urls, error: lastError };
}

export async function purgeEverything(): Promise<PurgeResult> {
  const env = tryGetCloudflareEnv();
  if (!env) {
    console.log('[cloudflare] purgeEverything skipped (thiếu token)');
    return { skipped: true, ok: true };
  }
  const result = await cloudflarePost(env.CLOUDFLARE_ZONE_ID, env.CLOUDFLARE_API_TOKEN, { purge_everything: true });
  if (!result.ok) {
    console.error('[cloudflare] purgeEverything lỗi:', result.error);
  } else {
    console.log('[cloudflare] purgeEverything ok');
  }
  return { skipped: false, ok: result.ok, error: result.error };
}
