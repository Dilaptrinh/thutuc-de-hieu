import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime, type AdminRole } from '../../lib/admin';

interface ProcedureRow {
  code: string;
  slug: string;
  title: string;
  category: string;
  category_name: string | null;
  is_published: boolean;
  is_outdated_warning: boolean;
  published_version_id: number | null;
  updated_at: string;
  draft: { id: number; version: number; source_snapshot_id: number | null; updated_at: string } | null;
}

interface CategoryRow {
  slug: string;
  name: string;
  is_active: boolean;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  role: AdminRole;
  onUnauthorized: () => void;
}

function statusText(item: ProcedureRow): string {
  if (item.is_published) return 'Đang hiển thị';
  if (item.published_version_id !== null) return 'Đang ẩn';
  return 'Chưa xuất bản';
}

export default function ProceduresPanel({ apiBaseUrl, csrf, onUnauthorized }: Props) {
  const [items, setItems] = useState<ProcedureRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({ code: '', slug: '', title: '', category: '' });
  const [importForm, setImportForm] = useState({ code: '', slug: '', title: '', category: '' });
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim() !== '') params.set('q', q.trim());
    if (status !== '') params.set('status', status);
    const result = await adminRequest<{ items: ProcedureRow[] }>(apiBaseUrl, 'GET', `/api/v1/admin/procedures${params.toString() ? `?${params.toString()}` : ''}`);
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setError(null);
    setItems(result.data.items);
  }, [apiBaseUrl, q, status, onUnauthorized]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    void adminRequest<{ items: CategoryRow[] }>(apiBaseUrl, 'GET', '/api/v1/admin/categories').then((result) => {
      if (result.ok && result.data) {
        setCategories(result.data.items);
        setCreateForm((form) => ({ ...form, category: form.category || result.data!.items.find((c) => c.is_active)?.slug || '' }));
        setImportForm((form) => ({ ...form, category: form.category || result.data!.items.find((c) => c.is_active)?.slug || '' }));
      }
    });
  }, [apiBaseUrl]);

  const onCreate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy('create');
    const result = await adminRequest(apiBaseUrl, 'POST', '/api/v1/admin/procedures', { csrf, body: createForm });
    setBusy(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    window.location.href = `/quan-tri/thu-tuc/${encodeURIComponent(createForm.code.trim())}`;
  };

  const onImport = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy('import');
    const result = await adminRequest<{ job: { id: number }; deduped: boolean }>(apiBaseUrl, 'POST', '/api/v1/admin/procedures/import', { csrf, body: importForm });
    setBusy(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(result.data.deduped ? `Đã có job import #${result.data.job.id} đang chạy cho ${importForm.code}.` : `Đã đưa job import #${result.data.job.id} vào hàng đợi. Theo dõi ở mục “Cập nhật và job”.`);
    setImportForm({ code: '', slug: '', title: '', category: importForm.category });
  };

  const onCheck = async (code: string): Promise<void> => {
    setError(null);
    setMessage(null);
    setBusy(`check:${code}`);
    const result = await adminRequest<{ job: { id: number }; deduped: boolean }>(apiBaseUrl, 'POST', `/api/v1/admin/procedures/${encodeURIComponent(code)}/check`, {
      csrf,
      body: {},
    });
    setBusy(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(result.data.deduped ? `Thủ tục ${code} đã có job kiểm tra #${result.data.job.id} đang chạy.` : `Đã đưa kiểm tra ${code} vào hàng đợi (job #${result.data.job.id}).`);
  };

  const categoryOptions = categories.map((category) => (
    <option key={category.slug} value={category.slug}>
      {category.name}
      {category.is_active ? '' : ' (đang tắt)'}
    </option>
  ));

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Thủ tục</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Tìm theo tên, mã hoặc slug; mở “Soạn thảo” để sửa bản nháp và xuất bản.</p>
        </div>
        <span className="text-[0.85rem] text-muted">{loading ? 'Đang tải…' : `${items.length} thủ tục`}</span>
      </div>

      <form
        className="mt-5 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        <div className="min-w-56 flex-1">
          <label htmlFor="proc-search" className="field-label">
            Tìm kiếm
          </label>
          <input id="proc-search" type="search" className="field" value={q} placeholder="Tên, mã hoặc slug (có dấu/không dấu)" onChange={(event) => setQ(event.target.value)} />
        </div>
        <div>
          <label htmlFor="proc-status" className="field-label">
            Trạng thái
          </label>
          <select id="proc-status" className="field" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Tất cả</option>
            <option value="published">Đang hiển thị</option>
            <option value="hidden">Đang ẩn</option>
            <option value="draft">Có bản nháp</option>
            <option value="warning">Có cảnh báo cũ</option>
          </select>
        </div>
        <button type="submit" className="btn btn-secondary">
          Lọc danh sách
        </button>
      </form>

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

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left text-[0.9rem]">
          <thead>
            <tr className="border-b border-line-strong text-[0.8rem] text-muted">
              <th className="py-2 pr-3 font-semibold">Thủ tục</th>
              <th className="py-2 pr-3 font-semibold">Danh mục</th>
              <th className="py-2 pr-3 font-semibold">Trạng thái</th>
              <th className="py-2 pr-3 font-semibold">Bản nháp</th>
              <th className="py-2 pr-3 font-semibold">Cập nhật</th>
              <th className="py-2 font-semibold">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.code} className="border-b border-line align-top">
                <td className="py-3 pr-3">
                  <a className="font-semibold text-ink no-underline hover:text-accent" href={`/quan-tri/thu-tuc/${encodeURIComponent(item.code)}`}>
                    {item.title}
                  </a>
                  <span className="mt-0.5 block text-[0.8rem] text-muted">
                    {item.code} · /{item.slug}
                  </span>
                </td>
                <td className="py-3 pr-3 text-ink-soft">{item.category_name || item.category}</td>
                <td className="py-3 pr-3">
                  <span className="text-ink-soft">{statusText(item)}</span>
                  {item.is_outdated_warning && <span className="mt-0.5 block text-[0.8rem] font-medium text-warn-ink">Có cảnh báo nguồn cũ</span>}
                </td>
                <td className="py-3 pr-3 text-ink-soft">
                  {item.draft ? (
                    <span>
                      v{item.draft.version} {item.draft.source_snapshot_id ? `(từ snapshot #${item.draft.source_snapshot_id})` : ''}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="py-3 pr-3 text-ink-soft">{formatAdminDateTime(item.updated_at)}</td>
                <td className="py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <a className="link-accent" href={`/quan-tri/thu-tuc/${encodeURIComponent(item.code)}`}>
                      Soạn thảo
                    </a>
                    <button type="button" className="btn-link text-[0.85rem]" disabled={busy === `check:${item.code}`} onClick={() => void onCheck(item.code)}>
                      {busy === `check:${item.code}` ? 'Đang gửi…' : 'Kiểm tra nguồn'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="py-6 text-ink-soft">
                  Không có thủ tục khớp bộ lọc.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="create-proc-title" className="surface p-5 sm:p-6">
          <h2 id="create-proc-title" className="text-[1.1rem] font-bold">
            Tạo thủ tục mới
          </h2>
          <p className="mt-1 text-[0.88rem] text-ink-soft">Hệ thống tạo bản nháp phiên bản 1. Slug nên là chữ thường không dấu, không đổi sau khi tạo; mã thủ tục cần lấy đúng từ DVC.</p>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={onCreate}>
            <div>
              <label htmlFor="new-code" className="field-label">
                Mã thủ tục
              </label>
              <input id="new-code" className="field" required value={createForm.code} placeholder="Ví dụ: 1.004665" onChange={(event) => setCreateForm({ ...createForm, code: event.target.value })} />
            </div>
            <div>
              <label htmlFor="new-slug" className="field-label">
                Slug
              </label>
              <input id="new-slug" className="field" required value={createForm.slug} placeholder="doi-giay-phep-lai-xe" onChange={(event) => setCreateForm({ ...createForm, slug: event.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-title" className="field-label">
                Tên thủ tục
              </label>
              <input id="new-title" className="field" required value={createForm.title} onChange={(event) => setCreateForm({ ...createForm, title: event.target.value })} />
            </div>
            <div>
              <label htmlFor="new-category" className="field-label">
                Danh mục
              </label>
              <select id="new-category" className="field" required value={createForm.category} onChange={(event) => setCreateForm({ ...createForm, category: event.target.value })}>
                <option value="">Chọn danh mục</option>
                {categoryOptions}
              </select>
            </div>
            <div className="flex items-end">
              <button type="submit" className="btn" disabled={busy === 'create'}>
                {busy === 'create' ? 'Đang tạo…' : 'Tạo và soạn thảo'}
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="import-proc-title" className="surface p-5 sm:p-6">
          <h2 id="import-proc-title" className="text-[1.12rem] font-bold">
            Import từ nguồn DVC
          </h2>
          <p className="mt-1 text-[0.88rem] text-ink-soft">Worker sẽ lấy dữ liệu nguồn, đề xuất cây quyết định và tạo snapshot chờ duyệt. Thủ tục chỉ được tạo sau khi dữ liệu hợp lệ.</p>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={onImport}>
            <div>
              <label htmlFor="import-code" className="field-label">
                Mã thủ tục mới
              </label>
              <input id="import-code" className="field" required value={importForm.code} onChange={(event) => setImportForm({ ...importForm, code: event.target.value })} />
            </div>
            <div>
              <label htmlFor="import-slug" className="field-label">
                Slug
              </label>
              <input id="import-slug" className="field" required value={importForm.slug} onChange={(event) => setImportForm({ ...importForm, slug: event.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="import-title" className="field-label">
                Tên thủ tục
              </label>
              <input id="import-title" className="field" required value={importForm.title} onChange={(event) => setImportForm({ ...importForm, title: event.target.value })} />
            </div>
            <div>
              <label htmlFor="import-category" className="field-label">
                Danh mục
              </label>
              <select id="import-category" className="field" required value={importForm.category} onChange={(event) => setImportForm({ ...importForm, category: event.target.value })}>
                <option value="">Chọn danh mục</option>
                {categoryOptions}
              </select>
            </div>
            <div className="flex items-end">
              <button type="submit" className="btn btn-secondary" disabled={busy === 'import'}>
                {busy === 'import' ? 'Đang gửi…' : 'Đưa vào hàng đợi'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
