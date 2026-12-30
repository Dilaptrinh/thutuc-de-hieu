import { getApiInternalUrl } from './server-env';
import type {
  ApiIssue,
  CategoryItem,
  FooterPage,
  PageDetail,
  ProcedureDetail,
  ProcedureListItem,
  ProceduresListResponse,
  SearchItem,
  SiteSettings,
  UpdateItem,
} from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly issues?: ApiIssue[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ApiResult<T> {
  status: number;
  json: T | null;
}

async function apiFetch<T>(path: string): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${getApiInternalUrl()}${path}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    throw new ApiError(`Không kết nối được máy chủ dữ liệu: ${error instanceof Error ? error.message : String(error)}`, 0);
  }
  let json: T | null = null;
  try {
    json = (await response.json()) as T;
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

async function apiGet<T>(path: string): Promise<T> {
  const { status, json } = await apiFetch<T>(path);
  if (status < 200 || status >= 300 || json === null) {
    const message =
      json && typeof json === 'object' && 'message' in json && typeof (json as { message?: unknown }).message === 'string'
        ? (json as { message: string }).message
        : `API trả về HTTP ${status}`;
    throw new ApiError(message, status);
  }
  return json;
}

const enc = encodeURIComponent;

export async function fetchSettingsSafe(): Promise<SiteSettings> {
  try {
    return await apiGet<SiteSettings>('/api/v1/settings');
  } catch {
    return {};
  }
}

export async function fetchFooterPagesSafe(): Promise<FooterPage[]> {
  try {
    const data = await apiGet<{ items: FooterPage[] }>('/api/v1/pages?footer=true');
    return data.items;
  } catch {
    return [];
  }
}

export function getSettings(): Promise<SiteSettings> {
  return apiGet<SiteSettings>('/api/v1/settings');
}

export async function getCategories(): Promise<CategoryItem[]> {
  const data = await apiGet<{ items: CategoryItem[] }>('/api/v1/categories');
  return data.items;
}

export function getProcedures(params: { category?: string; limit?: number; offset?: number } = {}): Promise<ProceduresListResponse> {
  const search = new URLSearchParams();
  if (params.category) search.set('category', params.category);
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  const qs = search.toString();
  return apiGet<ProceduresListResponse>(`/api/v1/procedures${qs ? `?${qs}` : ''}`);
}

export function getProcedure(slug: string): Promise<ProcedureDetail> {
  return apiGet<ProcedureDetail>(`/api/v1/procedures/${enc(slug)}`);
}

export function getPage(slug: string): Promise<PageDetail> {
  return apiGet<PageDetail>(`/api/v1/pages/${enc(slug)}`);
}

export async function getUpdates(limit = 10): Promise<UpdateItem[]> {
  const data = await apiGet<{ items: UpdateItem[] }>(`/api/v1/updates?limit=${limit}`);
  return data.items;
}

export async function searchProcedures(q: string): Promise<SearchItem[]> {
  const data = await apiGet<{ q: string; items: SearchItem[] }>(`/api/v1/search?q=${enc(q)}`);
  return data.items;
}

export async function getUpdatesSafe(limit = 6): Promise<UpdateItem[]> {
  try {
    return await getUpdates(limit);
  } catch {
    return [];
  }
}

export type { ProcedureListItem };
