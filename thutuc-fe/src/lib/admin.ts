export type AdminRole = 'ADMIN' | 'EDITOR';

export interface AdminUser {
  id: number;
  email: string;
  display_name: string;
  role: AdminRole;
}

export interface AdminSession {
  user: AdminUser;
  role: AdminRole;
  csrf: string;
}

export interface AdminIssue {
  path: string;
  message: string;
}

export interface AdminResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  code?: string;
  issues?: AdminIssue[];
}

export async function adminRequest<T = unknown>(
  apiBaseUrl: string,
  method: string,
  path: string,
  options: { csrf?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<AdminResult<T>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.csrf) headers['X-CSRF-Token'] = options.csrf;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    return {
      ok: response.ok,
      status: response.status,
      data: data as T,
      error: typeof record.message === 'string' ? record.message : typeof record.error === 'string' ? record.error : undefined,
      code: typeof record.error === 'string' ? record.error : undefined,
      issues: Array.isArray(record.issues) ? (record.issues as AdminIssue[]) : undefined,
    };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Không kết nối được máy chủ API. Kiểm tra kết nối và thử lại.' };
  }
}

export function adminErrorText(result: AdminResult<unknown>): string {
  if (result.status === 0) return result.error || 'Không kết nối được máy chủ API.';
  if (result.status === 401) return result.error && result.error !== 'Cần đăng nhập' ? result.error : 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (result.code === 'forbidden') return 'Bạn không có quyền thực hiện thao tác này.';
  if (result.code === 'forbidden_origin' || result.code === 'invalid_csrf') return 'Yêu cầu bị từ chối (CSRF/Origin). Hãy tải lại trang rồi thử lại.';
  if (result.code === 'conflict' || result.status === 409) {
    return result.error || 'Dữ liệu đã được cập nhật ở nơi khác. Hãy tải lại trước khi tiếp tục.';
  }
  if (result.issues && result.issues.length > 0) {
    const first = result.issues[0]!;
    return `${result.error || 'Dữ liệu không hợp lệ'}: ${first.path} — ${first.message}`;
  }
  return result.error || `Yêu cầu thất bại (HTTP ${result.status}).`;
}

export const RELATION_TYPES: Array<{ value: string; label: string }> = [
  { value: 'RELATED', label: 'Liên quan' },
  { value: 'NEXT_STEP', label: 'Làm tiếp theo' },
  { value: 'PREREQUISITE', label: 'Cần làm trước' },
  { value: 'ALTERNATIVE', label: 'Có thể thay thế' },
];

export const AUDIT_ACTIONS = [
  'LOGIN',
  'LOGOUT',
  'DRAFT_SAVE',
  'DRAFT_DISCARD',
  'PUBLISH',
  'ROLLBACK',
  'VISIBILITY',
  'SNAPSHOT_ACTION',
  'FEEDBACK_REVIEW',
  'CATEGORY_SAVE',
  'PAGE_SAVE',
  'PAGE_DELETE',
  'SETTINGS_SAVE',
  'USER_SAVE',
  'PASSWORD_CHANGE',
  'NOTE_ADD',
  'JOB_ENQUEUE',
] as const;

export function formatAdminDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}
