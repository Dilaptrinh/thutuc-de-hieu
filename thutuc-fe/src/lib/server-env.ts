function trimSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

export function getPublicSiteUrl(): string {
  return trimSlash(process.env.PUBLIC_SITE_URL?.trim() || 'http://localhost:4321');
}

/** URL nội bộ FE → BE (trong Docker: http://be-api:3000). */
export function getApiInternalUrl(): string {
  return trimSlash(process.env.BE_API_INTERNAL_URL?.trim() || process.env.PUBLIC_API_URL?.trim() || 'http://localhost:3000');
}

/** URL BE mà trình duyệt gọi được (island React dùng cho LiveSearch/Feedback). */
export function getApiPublicUrl(): string {
  return trimSlash(process.env.PUBLIC_API_URL?.trim() || 'http://localhost:3000');
}
