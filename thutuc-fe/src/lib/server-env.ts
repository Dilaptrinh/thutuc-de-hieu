function trimSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Lấy hostname từ header Host của request (bỏ cổng, xử lý IPv6 [::1]). */
export function getRequestHostname(request: Request): string {
  const raw = request.headers.get('host') || request.headers.get('x-forwarded-host') || '';
  const first = raw.split(',')[0]?.trim() ?? '';
  if (first === '') return '';
  if (first.startsWith('[')) {
    const end = first.indexOf(']');
    return end > 0 ? first.slice(1, end) : first;
  }
  return first.split(':')[0] ?? first;
}

export function getPublicSiteUrl(): string {
  return trimSlash(process.env.PUBLIC_SITE_URL?.trim() || 'http://localhost:4321');
}

/** URL nội bộ FE → BE (trong Docker: http://be-api:3000). */
export function getApiInternalUrl(): string {
  return trimSlash(process.env.BE_API_INTERNAL_URL?.trim() || process.env.PUBLIC_API_URL?.trim() || 'http://localhost:3000');
}

/**
 * URL BE mà trình duyệt gọi được (island React dùng cho LiveSearch/Feedback/Admin).
 * Khi FE đang cấu hình trỏ localhost nhưng trang được mở qua IP LAN (điện thoại truy cập
 * http://192.168.x.x:4321), tự đổi hostname sang IP LAN đó để trình duyệt gọi được API
 * trên cùng máy tính (ví dụ http://192.168.x.x:3000). Production dùng PUBLIC_API_URL thật
 * (https://api.yourweb.vn) nên không bị đổi.
 */
export function getApiPublicUrl(requestHostname?: string | null): string {
  const configured = process.env.PUBLIC_API_URL?.trim();
  const fallback = process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000';
  const raw = configured && configured !== 'auto' ? configured : fallback;
  if (!raw) return '';
  try {
    const url = new URL(raw);
    const requestHost = requestHostname?.trim().toLowerCase();
    if (requestHost && LOOPBACK_HOSTNAMES.has(url.hostname.toLowerCase()) && !LOOPBACK_HOSTNAMES.has(requestHost)) {
      url.hostname = requestHost.replace(/^\[|\]$/g, '');
    }
    return trimSlash(url.origin);
  } catch {
    return trimSlash(raw);
  }
}
