import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { adminErrorText, adminRequest, type AdminSession } from '../../lib/admin';
import Dashboard from './Dashboard';
import ProceduresPanel from './ProceduresPanel';
import ProcedureEditor from './ProcedureEditor';
import SnapshotsPanel from './SnapshotsPanel';
import FeedbackPanel from './FeedbackPanel';
import UpdatesPanel from './UpdatesPanel';
import CategoriesPanel from './CategoriesPanel';
import PagesPanel from './PagesPanel';
import SettingsPanel from './SettingsPanel';
import UsersPanel from './UsersPanel';
import AuditPanel from './AuditPanel';

export type AdminPage =
  | 'login'
  | 'dashboard'
  | 'procedures'
  | 'procedure'
  | 'snapshots'
  | 'feedback'
  | 'updates'
  | 'categories'
  | 'pages'
  | 'settings'
  | 'users'
  | 'audit';

interface Props {
  page: AdminPage;
  code?: string;
  apiBaseUrl: string;
}

const NAV: Array<{ key: AdminPage; href: string; label: string; adminOnly?: boolean }> = [
  { key: 'dashboard', href: '/quan-tri', label: 'Tổng quan' },
  { key: 'procedures', href: '/quan-tri/thu-tuc', label: 'Thủ tục' },
  { key: 'snapshots', href: '/quan-tri/cho-duyet', label: 'Chờ duyệt' },
  { key: 'feedback', href: '/quan-tri/gop-y', label: 'Góp ý' },
  { key: 'updates', href: '/quan-tri/cap-nhat', label: 'Cập nhật và job' },
  { key: 'categories', href: '/quan-tri/danh-muc', label: 'Danh mục', adminOnly: true },
  { key: 'pages', href: '/quan-tri/trang', label: 'Trang nội dung', adminOnly: true },
  { key: 'settings', href: '/quan-tri/cau-hinh', label: 'Cấu hình', adminOnly: true },
  { key: 'users', href: '/quan-tri/nguoi-dung', label: 'Người dùng', adminOnly: true },
  { key: 'audit', href: '/quan-tri/lich-su', label: 'Lịch sử', adminOnly: true },
];

const ADMIN_ONLY_PAGES: AdminPage[] = ['categories', 'pages', 'settings', 'users', 'audit'];

export default function AdminApp({ page, code, apiBaseUrl }: Props) {
  const [status, setStatus] = useState<'loading' | 'unauthenticated' | 'authenticated'>('loading');
  const [session, setSession] = useState<AdminSession | null>(null);
  const [showPasswordForm, setShowPasswordForm] = useState(false);

  const loadSession = useCallback(async () => {
    const result = await adminRequest<AdminSession>(apiBaseUrl, 'GET', '/api/v1/admin/auth/me');
    if (result.ok && result.data) {
      setSession(result.data);
      setStatus('authenticated');
    } else {
      setSession(null);
      setStatus('unauthenticated');
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (status === 'unauthenticated' && page !== 'login') {
      window.location.replace('/quan-tri/dang-nhap');
    }
    if (status === 'authenticated' && page === 'login') {
      window.location.replace('/quan-tri');
    }
  }, [status, page]);

  const handleLogout = async (): Promise<void> => {
    if (session) await adminRequest(apiBaseUrl, 'POST', '/api/v1/admin/auth/logout', { csrf: session.csrf, body: {} });
    window.location.replace('/quan-tri/dang-nhap');
  };

  const handleUnauthorized = useCallback(() => {
    window.location.replace('/quan-tri/dang-nhap');
  }, []);

  if (page === 'login') {
    if (status === 'authenticated') return <p className="p-8 text-ink-soft">Đang chuyển vào trang quản trị…</p>;
    return <LoginForm apiBaseUrl={apiBaseUrl} />;
  }

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-ink-soft">Đang kiểm tra phiên đăng nhập…</p>
      </div>
    );
  }

  if (!session) return null;

  const isAdmin = session.role === 'ADMIN';
  const pageBlocked = ADMIN_ONLY_PAGES.includes(page) && !isAdmin;

  return (
    <div className="min-h-screen">
      <header className="border-b-2 border-ink bg-surface">
        <div className="wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5">
          <a href="/quan-tri" className="text-[1.05rem] font-extrabold tracking-tight text-ink no-underline">
            Quản trị <span className="font-normal text-muted">· Thủ tục dễ hiểu</span>
          </a>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.85rem]">
            <span className="text-ink-soft">
              {session.user.display_name} ({session.user.email}) · {isAdmin ? 'Quản trị viên' : 'Biên tập viên'}
            </span>
            <button type="button" className="btn-link" onClick={() => setShowPasswordForm((value) => !value)}>
              Đổi mật khẩu
            </button>
            <a className="link-accent" href="/" target="_blank" rel="noopener noreferrer">
              Xem trang
            </a>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => void handleLogout()}>
              Đăng xuất
            </button>
          </div>
        </div>
        <nav aria-label="Điều hướng quản trị" className="border-t border-line bg-surface">
          <ul className="wrap flex gap-5 overflow-x-auto whitespace-nowrap py-2.5 text-[0.88rem] font-semibold [scrollbar-width:thin]">
            {NAV.filter((item) => !item.adminOnly || isAdmin).map((item) => {
              const active = page === item.key || (page === 'procedure' && item.key === 'procedures');
              return (
                <li key={item.key} className="shrink-0">
                  <a
                    href={item.href}
                    className={
                      active
                        ? 'text-accent underline decoration-2 underline-offset-[6px]'
                        : 'text-ink-soft no-underline hover:text-accent'
                    }
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      {showPasswordForm && <PasswordForm apiBaseUrl={apiBaseUrl} csrf={session.csrf} onClose={() => setShowPasswordForm(false)} />}

      <main className="wrap py-7">
        {pageBlocked ? (
          <p className="notice notice-error" role="alert">
            Tài khoản biên tập viên không có quyền xem trang này.
          </p>
        ) : page === 'dashboard' ? (
          <Dashboard apiBaseUrl={apiBaseUrl} csrf={session.csrf} isAdmin={isAdmin} onUnauthorized={handleUnauthorized} />
        ) : page === 'procedures' ? (
          <ProceduresPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} role={session.role} onUnauthorized={handleUnauthorized} />
        ) : page === 'procedure' ? (
          <ProcedureEditor apiBaseUrl={apiBaseUrl} csrf={session.csrf} role={session.role} code={code ?? ''} onUnauthorized={handleUnauthorized} />
        ) : page === 'snapshots' ? (
          <SnapshotsPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} role={session.role} onUnauthorized={handleUnauthorized} />
        ) : page === 'feedback' ? (
          <FeedbackPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} role={session.role} onUnauthorized={handleUnauthorized} />
        ) : page === 'updates' ? (
          <UpdatesPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} role={session.role} onUnauthorized={handleUnauthorized} />
        ) : page === 'categories' ? (
          <CategoriesPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} onUnauthorized={handleUnauthorized} />
        ) : page === 'pages' ? (
          <PagesPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} onUnauthorized={handleUnauthorized} />
        ) : page === 'settings' ? (
          <SettingsPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} onUnauthorized={handleUnauthorized} />
        ) : page === 'users' ? (
          <UsersPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} onUnauthorized={handleUnauthorized} />
        ) : page === 'audit' ? (
          <AuditPanel apiBaseUrl={apiBaseUrl} csrf={session.csrf} onUnauthorized={handleUnauthorized} />
        ) : null}
      </main>
    </div>
  );
}

function LoginForm({ apiBaseUrl }: { apiBaseUrl: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const result = await adminRequest(apiBaseUrl, 'POST', '/api/v1/admin/auth/login', { body: { email, password } });
    setSubmitting(false);
    if (!result.ok) {
      setError(result.status === 429 ? 'Bạn thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ít phút.' : adminErrorText(result));
      return;
    }
    window.location.replace('/quan-tri');
  };

  return (
    <main className="flex min-h-screen items-start justify-center px-5 py-16">
      <div className="w-full max-w-md">
        <p className="text-[0.9rem] font-semibold text-accent">Thủ tục dễ hiểu</p>
        <h1 className="mt-1 text-[1.9rem] font-bold">Đăng nhập quản trị</h1>
        <p className="mt-2 text-[0.95rem] text-ink-soft">Dành cho tài khoản quản trị viên và biên tập viên được cấp.</p>
        <form className="surface mt-6 space-y-5 border-t-[4px] border-t-accent p-6" onSubmit={onSubmit}>
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          <div>
            <label htmlFor="login-email" className="field-label">
              Email
            </label>
            <input id="login-email" type="email" className="field" value={email} required autoComplete="username" onChange={(event) => setEmail(event.target.value)} />
          </div>
          <div>
            <label htmlFor="login-password" className="field-label">
              Mật khẩu
            </label>
            <input
              id="login-password"
              type="password"
              className="field"
              value={password}
              required
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <button type="submit" className="btn w-full" disabled={submitting}>
            {submitting ? 'Đang đăng nhập…' : 'Đăng nhập'}
          </button>
        </form>
        <p className="mt-4 text-[0.85rem] text-muted">Trang quản trị không được lập chỉ mục và không lưu cache CDN.</p>
      </div>
    </main>
  );
}

function PasswordForm({ apiBaseUrl, csrf, onClose }: { apiBaseUrl: string; csrf: string; onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (newPassword.length < 12) {
      setError('Mật khẩu mới phải có tối thiểu 12 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }
    setSubmitting(true);
    const result = await adminRequest(apiBaseUrl, 'POST', '/api/v1/admin/auth/change-password', {
      csrf,
      body: { current_password: currentPassword, new_password: newPassword },
    });
    setSubmitting(false);
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage('Đã đổi mật khẩu. Bạn sẽ được chuyển về trang đăng nhập.');
    setTimeout(() => window.location.replace('/quan-tri/dang-nhap'), 1200);
  };

  return (
    <section className="border-b border-line bg-accent-soft" aria-labelledby="password-title">
      <div className="wrap py-5">
        <div className="flex items-start justify-between gap-4">
          <h2 id="password-title" className="text-[1.05rem] font-bold">
            Đổi mật khẩu
          </h2>
          <button type="button" className="btn btn-secondary btn-small" onClick={onClose}>
            Đóng
          </button>
        </div>
        <form className="mt-4 grid max-w-2xl gap-4 sm:grid-cols-3" onSubmit={onSubmit}>
          {error && (
            <p className="notice notice-error sm:col-span-3" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="notice notice-info sm:col-span-3" role="status">
              {message}
            </p>
          )}
          <div>
            <label htmlFor="pw-current" className="field-label">
              Mật khẩu hiện tại
            </label>
            <input id="pw-current" type="password" className="field" value={currentPassword} required autoComplete="current-password" onChange={(event) => setCurrentPassword(event.target.value)} />
          </div>
          <div>
            <label htmlFor="pw-new" className="field-label">
              Mật khẩu mới (tối thiểu 12 ký tự)
            </label>
            <input id="pw-new" type="password" className="field" value={newPassword} required minLength={12} autoComplete="new-password" onChange={(event) => setNewPassword(event.target.value)} />
          </div>
          <div>
            <label htmlFor="pw-confirm" className="field-label">
              Nhập lại mật khẩu mới
            </label>
            <input id="pw-confirm" type="password" className="field" value={confirmPassword} required minLength={12} autoComplete="new-password" onChange={(event) => setConfirmPassword(event.target.value)} />
          </div>
          <div className="sm:col-span-3">
            <button type="submit" className="btn" disabled={submitting}>
              {submitting ? 'Đang lưu…' : 'Đổi mật khẩu'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
