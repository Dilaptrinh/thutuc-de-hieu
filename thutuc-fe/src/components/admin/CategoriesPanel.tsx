import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { adminErrorText, adminRequest } from '../../lib/admin';

interface CategoryRow {
  slug: string;
  name: string;
  description: string;
  sort_order: number;
  is_active: boolean;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  onUnauthorized: () => void;
}

export default function CategoriesPanel({ apiBaseUrl, csrf, onUnauthorized }: Props) {
  const [items, setItems] = useState<CategoryRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, CategoryRow>>({});
  const [createForm, setCreateForm] = useState({ slug: '', name: '', description: '', sort_order: 0, is_active: true });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await adminRequest<{ items: CategoryRow[] }>(apiBaseUrl, 'GET', '/api/v1/admin/categories');
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setItems(result.data.items);
    setDrafts({});
    setError(null);
  }, [apiBaseUrl, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveCategory = async (slug: string): Promise<void> => {
    const draft = drafts[slug];
    if (!draft) return;
    setBusy(slug);
    setError(null);
    setMessage(null);
    const result = await adminRequest(apiBaseUrl, 'PATCH', `/api/v1/admin/categories/${encodeURIComponent(slug)}`, {
      csrf,
      body: { name: draft.name, description: draft.description, sort_order: draft.sort_order, is_active: draft.is_active },
    });
    setBusy(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã lưu danh mục “${draft.name}”. Purge CDN đã được gọi.`);
    await load();
  };

  const createCategory = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy('create');
    setError(null);
    setMessage(null);
    const result = await adminRequest(apiBaseUrl, 'POST', '/api/v1/admin/categories', { csrf, body: createForm });
    setBusy(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã tạo danh mục “${createForm.name}”.`);
    setCreateForm({ slug: '', name: '', description: '', sort_order: 0, is_active: true });
    await load();
  };

  const buildDraft = (item: CategoryRow): CategoryRow => drafts[item.slug] ?? item;
  const setField = (item: CategoryRow, patch: Partial<CategoryRow>): void => {
    setDrafts((previous) => ({ ...previous, [item.slug]: { ...buildDraft(item), ...patch } }));
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Danh mục</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Tắt danh mục không xóa thủ tục bên trong, nhưng thủ tục thuộc danh mục đang tắt sẽ không xuất bản được cho tới khi bật lại.</p>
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
        {items.map((item) => {
          const draft = buildDraft(item);
          const changed = JSON.stringify(draft) !== JSON.stringify(item);
          return (
            <div key={item.slug} className="surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code className="text-[0.83rem] text-accent-strong">{item.slug}</code>
                <span className="text-[0.82rem] text-muted">{item.is_active ? 'Đang hoạt động' : 'Đang tắt'}</span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_90px_auto_auto] sm:items-end">
                <div>
                  <label htmlFor={`cat-name-${item.slug}`} className="field-label">
                    Tên hiển thị
                  </label>
                  <input id={`cat-name-${item.slug}`} className="field" value={draft.name} onChange={(event) => setField(item, { name: event.target.value })} />
                </div>
                <div>
                  <label htmlFor={`cat-desc-${item.slug}`} className="field-label">
                    Mô tả
                  </label>
                  <input id={`cat-desc-${item.slug}`} className="field" value={draft.description} onChange={(event) => setField(item, { description: event.target.value })} />
                </div>
                <div>
                  <label htmlFor={`cat-order-${item.slug}`} className="field-label">
                    Thứ tự
                  </label>
                  <input id={`cat-order-${item.slug}`} type="number" min={0} className="field" value={draft.sort_order} onChange={(event) => setField(item, { sort_order: Number(event.target.value) || 0 })} />
                </div>
                <label className="flex items-center gap-2 pb-3 text-[0.88rem]">
                  <input type="checkbox" checked={draft.is_active} onChange={(event) => setField(item, { is_active: event.target.checked })} />
                  Hoạt động
                </label>
                <button type="button" className="btn btn-small mb-0.5" disabled={!changed || busy === item.slug} onClick={() => void saveCategory(item.slug)}>
                  {busy === item.slug ? 'Đang lưu…' : 'Lưu danh mục'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <section className="surface mt-8 max-w-3xl p-5" aria-labelledby="new-cat-title">
        <h2 id="new-cat-title" className="text-[1.1rem] font-bold">
          Thêm danh mục
        </h2>
        <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={createCategory}>
          <div>
            <label htmlFor="cat-slug" className="field-label">
              Slug (không đổi sau khi tạo)
            </label>
            <input id="cat-slug" className="field" required value={createForm.slug} placeholder="vi-du-danh-muc" onChange={(event) => setCreateForm({ ...createForm, slug: event.target.value })} />
          </div>
          <div>
            <label htmlFor="cat-new-name" className="field-label">
              Tên hiển thị
            </label>
            <input id="cat-new-name" className="field" required value={createForm.name} onChange={(event) => setCreateForm({ ...createForm, name: event.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cat-new-desc" className="field-label">
              Mô tả
            </label>
            <input id="cat-new-desc" className="field" value={createForm.description} onChange={(event) => setCreateForm({ ...createForm, description: event.target.value })} />
          </div>
          <div>
            <label htmlFor="cat-new-order" className="field-label">
              Thứ tự
            </label>
            <input id="cat-new-order" type="number" min={0} className="field" value={createForm.sort_order} onChange={(event) => setCreateForm({ ...createForm, sort_order: Number(event.target.value) || 0 })} />
          </div>
          <label className="flex items-center gap-2 pt-6 text-[0.9rem]">
            <input type="checkbox" checked={createForm.is_active} onChange={(event) => setCreateForm({ ...createForm, is_active: event.target.checked })} />
            Hoạt động ngay
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className="btn" disabled={busy === 'create'}>
              {busy === 'create' ? 'Đang tạo…' : 'Tạo danh mục'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
