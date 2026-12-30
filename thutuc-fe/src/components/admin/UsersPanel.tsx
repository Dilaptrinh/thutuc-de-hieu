import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime, type AdminRole } from '../../lib/admin';

interface UserRow {
  id: number;
  email: string;
  display_name: string;
  role: AdminRole;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

interface RowEdit {
  display_name: string;
  role: AdminRole;
  is_active: boolean;
  newPassword: string;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  onUnauthorized: () => void;
}

export default function UsersPanel({ apiBaseUrl, csrf, onUnauthorized }: Props) {
  const [items, setItems] = useState<UserRow[]>([]);
  const [edits, setEdits] = useState<Record<number, RowEdit>>({});
  const [createForm, setCreateForm] = useState({ email: '', display_name: '', role: 'EDITOR' as AdminRole, password: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await adminRequest<{ items: UserRow[] }>(apiBaseUrl, 'GET', '/api/v1/admin/users');
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setItems(result.data.items);
    setEdits({});
    setError(null);
  }, [apiBaseUrl, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  const editOf = (user: UserRow): RowEdit => edits[user.id] ?? { display_name: user.display_name, role: user.role, is_active: user.is_active, newPassword: '' };
  const setEdit = (user: UserRow, patch: Partial<RowEdit>): void => {
    setEdits((previous) => ({ ...previous, [user.id]: { ...editOf(user), ...patch } }));
  };

  const saveUser = async (user: UserRow): Promise<void> => {
    const edit = editOf(user);
    if (edit.newPassword !== '' && edit.newPassword.length < 12) {
      setError('Mật khẩu đặt lại phải có tối thiểu 12 ký tự.');
      return;
    }
    setBusy(`user:${user.id}`);
    setError(null);
    setMessage(null);
    const body: Record<string, unknown> = { display_name: edit.display_name, role: edit.role, is_active: edit.is_active };
    if (edit.newPassword !== '') body.password = edit.newPassword;
    const result = await adminRequest(apiBaseUrl, 'PATCH', `/api/v1/admin/users/${user.id}`, { csrf, body });
    setBusy(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã cập nhật tài khoản ${user.email}.${edit.newPassword !== '' ? ' Mật khẩu đã đặt lại và các phiên cũ bị thu hồi.' : ''}`);
    await load();
  };

  const createUser = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (createForm.password.length < 12) {
      setError('Mật khẩu phải có tối thiểu 12 ký tự.');
      return;
    }
    setBusy('create');
    setError(null);
    setMessage(null);
    const result = await adminRequest(apiBaseUrl, 'POST', '/api/v1/admin/users', { csrf, body: createForm });
    setBusy(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã tạo tài khoản ${createForm.email}.`);
    setCreateForm({ email: '', display_name: '', role: 'EDITOR', password: '' });
    await load();
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Người dùng quản trị</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Hai vai trò: Quản trị viên (xuất bản, khôi phục, cấu hình, người dùng) và Biên tập viên (soạn nháp, tạo draft từ snapshot). Không có mật khẩu mặc định.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void load()} disabled={loading}>
          {loading ? 'Đang tải…' : 'Tải lại'}
        </button>
      </div>

      {error && (
        <p className="notice notice-error mt-4" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="notice notice-info mt-4" role="status">
          {message}
        </p>
      )}

      <div className="mt-6 space-y-4">
        {items.map((user) => {
          const edit = editOf(user);
          const changed = edit.display_name !== user.display_name || edit.role !== user.role || edit.is_active !== user.is_active || edit.newPassword !== '';
          return (
            <div key={user.id} className="surface p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold">
                  {user.email} <span className="font-normal text-muted">#{user.id}</span>
                </p>
                <p className="text-[0.8rem] text-muted">
                  {user.is_active ? 'Đang hoạt động' : 'Đã khoá'} · Đăng nhập gần nhất: {formatAdminDateTime(user.last_login_at)}
                </p>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_160px_auto_minmax(0,1.2fr)_auto] sm:items-end">
                <div>
                  <label htmlFor={`user-name-${user.id}`} className="field-label">
                    Tên hiển thị
                  </label>
                  <input id={`user-name-${user.id}`} className="field" value={edit.display_name} onChange={(event) => setEdit(user, { display_name: event.target.value })} />
                </div>
                <div>
                  <label htmlFor={`user-role-${user.id}`} className="field-label">
                    Vai trò
                  </label>
                  <select id={`user-role-${user.id}`} className="field" value={edit.role} onChange={(event) => setEdit(user, { role: event.target.value as AdminRole })}>
                    <option value="ADMIN">Quản trị viên</option>
                    <option value="EDITOR">Biên tập viên</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pb-3 text-[0.88rem]">
                  <input type="checkbox" checked={edit.is_active} onChange={(event) => setEdit(user, { is_active: event.target.checked })} />
                  Hoạt động
                </label>
                <div>
                  <label htmlFor={`user-pw-${user.id}`} className="field-label">
                    Đặt lại mật khẩu (để trống nếu không đổi)
                  </label>
                  <input
                    id={`user-pw-${user.id}`}
                    type="password"
                    className="field"
                    autoComplete="new-password"
                    placeholder="Tối thiểu 12 ký tự"
                    value={edit.newPassword}
                    onChange={(event) => setEdit(user, { newPassword: event.target.value })}
                  />
                </div>
                <button type="button" className="btn btn-small mb-0.5" disabled={!changed || busy === `user:${user.id}`} onClick={() => void saveUser(user)}>
                  {busy === `user:${user.id}` ? 'Đang lưu…' : 'Lưu thay đổi'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <section className="surface mt-8 max-w-3xl p-5" aria-labelledby="new-user-title">
        <h2 id="new-user-title" className="text-[1.1rem] font-bold">
          Thêm tài khoản
        </h2>
        <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={createUser}>
          <div>
            <label htmlFor="new-user-email" className="field-label">
              Email
            </label>
            <input id="new-user-email" type="email" className="field" required value={createForm.email} autoComplete="off" onChange={(event) => setCreateForm({ ...createForm, email: event.target.value })} />
          </div>
          <div>
            <label htmlFor="new-user-name" className="field-label">
              Tên hiển thị
            </label>
            <input id="new-user-name" className="field" required value={createForm.display_name} onChange={(event) => setCreateForm({ ...createForm, display_name: event.target.value })} />
          </div>
          <div>
            <label htmlFor="new-user-role" className="field-label">
              Vai trò
            </label>
            <select id="new-user-role" className="field" value={createForm.role} onChange={(event) => setCreateForm({ ...createForm, role: event.target.value as AdminRole })}>
              <option value="EDITOR">Biên tập viên</option>
              <option value="ADMIN">Quản trị viên</option>
            </select>
          </div>
          <div>
            <label htmlFor="new-user-password" className="field-label">
              Mật khẩu ban đầu (tối thiểu 12 ký tự)
            </label>
            <input
              id="new-user-password"
              type="password"
              className="field"
              required
              minLength={12}
              autoComplete="new-password"
              value={createForm.password}
              onChange={(event) => setCreateForm({ ...createForm, password: event.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="btn" disabled={busy === 'create'}>
              {busy === 'create' ? 'Đang tạo…' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
