import { useCallback, useEffect, useState } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime } from '../../lib/admin';
import { renderMarkdownPreview } from '../../lib/markdown';

interface PageRow {
  slug: string;
  title: string;
  body_md: string;
  meta_title: string;
  meta_description: string;
  show_in_footer: boolean;
  sort_order: number;
  is_published: boolean;
  updated_at: string;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  onUnauthorized: () => void;
}

const EMPTY_PAGE: PageRow = {
  slug: '',
  title: '',
  body_md: '',
  meta_title: '',
  meta_description: '',
  show_in_footer: false,
  sort_order: 0,
  is_published: false,
  updated_at: '',
};

export default function PagesPanel({ apiBaseUrl, csrf, onUnauthorized }: Props) {
  const [items, setItems] = useState<PageRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [form, setForm] = useState<PageRow>(EMPTY_PAGE);
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await adminRequest<{ items: PageRow[] }>(apiBaseUrl, 'GET', '/api/v1/admin/pages');
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setItems(result.data.items);
    setError(null);
  }, [apiBaseUrl, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  const openPage = (slug: string): void => {
    const page = items.find((item) => item.slug === slug);
    if (!page) return;
    setSelected(slug);
    setIsNew(false);
    setForm({ ...page });
    setShowPreview(false);
    setError(null);
    setMessage(null);
  };

  const save = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    const body = {
      title: form.title.trim(),
      body_md: form.body_md,
      meta_title: form.meta_title.trim(),
      meta_description: form.meta_description.trim(),
      show_in_footer: form.show_in_footer,
      sort_order: form.sort_order,
      is_published: form.is_published,
    };
    const result = isNew
      ? await adminRequest(apiBaseUrl, 'POST', '/api/v1/admin/pages', { csrf, body: { ...body, slug: form.slug.trim() } })
      : await adminRequest(apiBaseUrl, 'PATCH', `/api/v1/admin/pages/${encodeURIComponent(form.slug)}`, { csrf, body });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(isNew ? `Đã tạo trang /trang/${form.slug}.` : `Đã lưu trang /trang/${form.slug}. Purge CDN đã được gọi.`);
    await load();
    if (isNew) {
      setSelected(form.slug.trim());
      setIsNew(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!form.slug) return;
    if (!window.confirm(`Ẩn trang “${form.title}”? Trang sẽ không còn công khai nhưng nội dung vẫn được giữ.`)) return;
    setBusy(true);
    setError(null);
    const result = await adminRequest(apiBaseUrl, 'DELETE', `/api/v1/admin/pages/${encodeURIComponent(form.slug)}`, { csrf });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã ẩn trang /trang/${form.slug}.`);
    await load();
    setForm((previous) => ({ ...previous, is_published: false }));
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Trang nội dung</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Nội dung Markdown được làm sạch HTML trước khi hiển thị công khai. Trang đang publish có thể hiện ở chân trang nếu bật.</p>
        </div>
        <button
          type="button"
          className="btn btn-small"
          onClick={() => {
            setSelected(null);
            setIsNew(true);
            setForm(EMPTY_PAGE);
            setShowPreview(false);
            setError(null);
            setMessage(null);
          }}
        >
          Thêm trang mới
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

      <div className="mt-6 grid gap-8 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div>
          {loading ? (
            <p className="text-[0.9rem] text-ink-soft">Đang tải…</p>
          ) : (
            <ul className="border-t border-line">
              {items.map((page) => (
                <li key={page.slug} className="border-b border-line">
                  <button
                    type="button"
                    className={`block w-full px-3 py-2.5 text-left text-[0.88rem] ${selected === page.slug && !isNew ? 'bg-accent-soft' : 'hover:bg-surface'}`}
                    onClick={() => openPage(page.slug)}
                  >
                    <span className="block font-semibold">{page.title}</span>
                    <span className="block text-[0.8rem] text-muted">
                      /{page.slug} · {page.is_published ? 'Đang publish' : 'Chưa publish'}
                      {page.show_in_footer ? ' · ở chân trang' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-w-0">
          {!selected && !isNew ? (
            <p className="text-[0.93rem] text-ink-soft">Chọn một trang để sửa hoặc bấm “Thêm trang mới”.</p>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[1.2rem] font-bold">{isNew ? 'Trang mới' : form.title || form.slug}</h2>
                {!isNew && <span className="text-[0.82rem] text-muted">Cập nhật {formatAdminDateTime(form.updated_at)}</span>}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="page-slug" className="field-label">
                    Slug {isNew ? '(chữ thường không dấu, gạch ngang)' : '(không đổi)'}
                  </label>
                  <input id="page-slug" className="field" value={form.slug} disabled={!isNew} onChange={(event) => setForm({ ...form, slug: event.target.value })} />
                </div>
                <div>
                  <label htmlFor="page-title" className="field-label">
                    Tiêu đề
                  </label>
                  <input id="page-title" className="field" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
                </div>
                <div>
                  <label htmlFor="page-meta-title" className="field-label">
                    Meta title (tối đa 70 ký tự)
                  </label>
                  <input id="page-meta-title" className="field" maxLength={70} value={form.meta_title} onChange={(event) => setForm({ ...form, meta_title: event.target.value })} />
                </div>
                <div>
                  <label htmlFor="page-meta-desc" className="field-label">
                    Meta description (tối đa 160 ký tự)
                  </label>
                  <input id="page-meta-desc" className="field" maxLength={160} value={form.meta_description} onChange={(event) => setForm({ ...form, meta_description: event.target.value })} />
                </div>
                <div>
                  <label htmlFor="page-order" className="field-label">
                    Thứ tự
                  </label>
                  <input id="page-order" type="number" min={0} className="field" value={form.sort_order} onChange={(event) => setForm({ ...form, sort_order: Number(event.target.value) || 0 })} />
                </div>
                <div className="flex flex-wrap items-center gap-5 pt-6 text-[0.9rem]">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={form.is_published} onChange={(event) => setForm({ ...form, is_published: event.target.checked })} />
                    Publish công khai
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={form.show_in_footer} onChange={(event) => setForm({ ...form, show_in_footer: event.target.checked })} />
                    Hiện ở chân trang
                  </label>
                </div>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label htmlFor="page-body" className="field-label mb-0">
                    Nội dung Markdown
                  </label>
                  <button type="button" className="btn btn-secondary btn-small" onClick={() => setShowPreview((value) => !value)}>
                    {showPreview ? 'Ẩn xem trước' : 'Xem trước nội dung'}
                  </button>
                </div>
                <textarea id="page-body" className="field mt-2 min-h-80 font-mono text-[0.85rem]" value={form.body_md} onChange={(event) => setForm({ ...form, body_md: event.target.value })} />
                <p className="field-hint">Hỗ trợ: tiêu đề #, đoạn văn, danh sách, trích dẫn, **đậm**, *nghiêng*, `mã`, link http(s) hoặc đường dẫn nội bộ. HTML thô bị escape.</p>
              </div>
              {showPreview && (
                <div className="surface p-5">
                  <p className="text-[0.82rem] text-muted">Xem trước (đã làm sạch):</p>
                  <div className="prose-content mt-2" dangerouslySetInnerHTML={{ __html: renderMarkdownPreview(form.body_md) }} />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="btn" onClick={() => void save()} disabled={busy || form.title.trim() === '' || (isNew && form.slug.trim() === '')}>
                  {busy ? 'Đang lưu…' : isNew ? 'Tạo trang' : 'Lưu trang'}
                </button>
                {!isNew && form.is_published && (
                  <button type="button" className="btn btn-secondary" onClick={() => void remove()} disabled={busy}>
                    Ẩn trang
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
