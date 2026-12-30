import { useCallback, useEffect, useState } from 'react';
import { adminErrorText, adminRequest } from '../../lib/admin';

interface Shortcut {
  label: string;
  description?: string;
  href: string;
}

interface SettingsShape {
  site_name: string;
  tagline: string;
  hero: { title: string; description: string };
  announcement: { text: string; active: boolean; href: string };
  disclaimer: string;
  footer: { text: string; note: string };
  home_shortcuts: Shortcut[];
  contact: { email: string; note: string };
}

const DEFAULTS: SettingsShape = {
  site_name: '',
  tagline: '',
  hero: { title: '', description: '' },
  announcement: { text: '', active: false, href: '' },
  disclaimer: '',
  footer: { text: '', note: '' },
  home_shortcuts: [],
  contact: { email: '', note: '' },
};

function mergeSettings(raw: Record<string, unknown>): SettingsShape {
  const hero = (raw.hero ?? {}) as { title?: string; description?: string };
  const announcement = (raw.announcement ?? {}) as { text?: string; active?: boolean; href?: string };
  const footer = (raw.footer ?? {}) as { text?: string; note?: string };
  const contact = (raw.contact ?? {}) as { email?: string; note?: string };
  return {
    site_name: typeof raw.site_name === 'string' ? raw.site_name : DEFAULTS.site_name,
    tagline: typeof raw.tagline === 'string' ? raw.tagline : '',
    hero: { title: hero.title ?? '', description: hero.description ?? '' },
    announcement: { text: announcement.text ?? '', active: Boolean(announcement.active), href: announcement.href ?? '' },
    disclaimer: typeof raw.disclaimer === 'string' ? raw.disclaimer : '',
    footer: { text: footer.text ?? '', note: footer.note ?? '' },
    home_shortcuts: Array.isArray(raw.home_shortcuts)
      ? (raw.home_shortcuts as Shortcut[]).map((shortcut) => ({ label: shortcut.label, description: shortcut.description ?? '', href: shortcut.href }))
      : [],
    contact: { email: contact.email ?? '', note: contact.note ?? '' },
  };
}

function buildPayload(form: SettingsShape): Record<string, unknown> {
  return {
    site_name: form.site_name,
    tagline: form.tagline,
    hero: { title: form.hero.title, description: form.hero.description },
    announcement: { text: form.announcement.text, active: form.announcement.active, ...(form.announcement.href.trim() ? { href: form.announcement.href.trim() } : {}) },
    disclaimer: form.disclaimer,
    footer: { text: form.footer.text, ...(form.footer.note.trim() ? { note: form.footer.note.trim() } : {}) },
    home_shortcuts: form.home_shortcuts
      .filter((shortcut) => shortcut.label.trim() !== '' && shortcut.href.trim() !== '')
      .map((shortcut) => ({ label: shortcut.label.trim(), ...(shortcut.description?.trim() ? { description: shortcut.description.trim() } : {}), href: shortcut.href.trim() })),
    contact: { ...(form.contact.email.trim() ? { email: form.contact.email.trim() } : {}), ...(form.contact.note.trim() ? { note: form.contact.note.trim() } : {}) },
  };
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  onUnauthorized: () => void;
}

export default function SettingsPanel({ apiBaseUrl, csrf, onUnauthorized }: Props) {
  const [form, setForm] = useState<SettingsShape | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Array<{ path: string; message: string }>>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await adminRequest<{ settings: Record<string, unknown> }>(apiBaseUrl, 'GET', '/api/v1/admin/settings');
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setForm(mergeSettings(result.data.settings ?? {}));
    setError(null);
    setIssues([]);
  }, [apiBaseUrl, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (): Promise<void> => {
    if (!form) return;
    setBusy(true);
    setError(null);
    setIssues([]);
    setMessage(null);
    const result = await adminRequest(apiBaseUrl, 'PUT', '/api/v1/admin/settings', { csrf, body: { settings: buildPayload(form) } });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      setIssues(result.issues ?? []);
      return;
    }
    setMessage('Đã lưu cấu hình. Purge toàn bộ CDN đã được gọi.');
    await load();
  };

  if (loading && !form) return <p className="text-ink-soft">Đang tải cấu hình…</p>;
  if (!form) {
    return (
      <p className="notice notice-error" role="alert">
        {error || 'Không tải được cấu hình.'}
      </p>
    );
  }

  return (
    <div className="max-w-4xl">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Cấu hình trang</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Các nội dung này hiển thị công khai ngay khi lưu. Mọi giá trị được kiểm tra theo từng khóa.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void load()} disabled={loading}>
          Tải lại
        </button>
      </div>

      {error && (
        <div className="notice notice-error mt-4" role="alert">
          <p>{error}</p>
          {issues.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[0.85rem]">
              {issues.map((issue, index) => (
                <li key={index}>
                  <span className="font-mono">{issue.path}</span>: {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {message && (
        <p className="notice notice-info mt-4" role="status">
          {message}
        </p>
      )}

      <div className="mt-6 space-y-6">
        <section className="surface p-5" aria-labelledby="set-site">
          <h2 id="set-site" className="text-[1.08rem] font-bold">
            Tên trang và mở đầu
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="set-site-name" className="field-label">
                Tên trang
              </label>
              <input id="set-site-name" className="field" value={form.site_name} onChange={(event) => setForm({ ...form, site_name: event.target.value })} />
            </div>
            <div>
              <label htmlFor="set-tagline" className="field-label">
                Tagline
              </label>
              <input id="set-tagline" className="field" value={form.tagline} onChange={(event) => setForm({ ...form, tagline: event.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="set-hero-title" className="field-label">
                Tiêu đề lớn trang chủ
              </label>
              <input id="set-hero-title" className="field" value={form.hero.title} onChange={(event) => setForm({ ...form, hero: { ...form.hero, title: event.target.value } })} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="set-hero-desc" className="field-label">
                Đoạn mô tả dưới tiêu đề (một đoạn ngắn)
              </label>
              <textarea id="set-hero-desc" className="field min-h-20" value={form.hero.description} onChange={(event) => setForm({ ...form, hero: { ...form.hero, description: event.target.value } })} />
            </div>
          </div>
        </section>

        <section className="surface p-5" aria-labelledby="set-announce">
          <h2 id="set-announce" className="text-[1.08rem] font-bold">
            Thông báo đầu trang
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end">
            <div>
              <label htmlFor="set-announce-text" className="field-label">
                Nội dung thông báo
              </label>
              <input id="set-announce-text" className="field" value={form.announcement.text} onChange={(event) => setForm({ ...form, announcement: { ...form.announcement, text: event.target.value } })} />
            </div>
            <div>
              <label htmlFor="set-announce-href" className="field-label">
                Link nội bộ (không bắt buộc)
              </label>
              <input id="set-announce-href" className="field" value={form.announcement.href} placeholder="/trang/gioi-thieu" onChange={(event) => setForm({ ...form, announcement: { ...form.announcement, href: event.target.value } })} />
            </div>
            <label className="flex items-center gap-2 pb-3 text-[0.9rem]">
              <input type="checkbox" checked={form.announcement.active} onChange={(event) => setForm({ ...form, announcement: { ...form.announcement, active: event.target.checked } })} />
              Đang bật
            </label>
          </div>
        </section>

        <section className="surface p-5" aria-labelledby="set-disclaimer">
          <h2 id="set-disclaimer" className="text-[1.08rem] font-bold">
            Miễn trừ trách nhiệm và chân trang
          </h2>
          <div className="mt-4 grid gap-4">
            <div>
              <label htmlFor="set-disclaimer-text" className="field-label">
                Câu miễn trừ trách nhiệm (hiển thị ở chân trang và trang thủ tục)
              </label>
              <textarea id="set-disclaimer-text" className="field min-h-16" value={form.disclaimer} onChange={(event) => setForm({ ...form, disclaimer: event.target.value })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="set-footer-text" className="field-label">
                  Ghi chú chân trang
                </label>
                <textarea id="set-footer-text" className="field min-h-16" value={form.footer.text} onChange={(event) => setForm({ ...form, footer: { ...form.footer, text: event.target.value } })} />
              </div>
              <div>
                <label htmlFor="set-footer-note" className="field-label">
                  Dòng bổ sung (không bắt buộc)
                </label>
                <input id="set-footer-note" className="field" value={form.footer.note} onChange={(event) => setForm({ ...form, footer: { ...form.footer, note: event.target.value } })} />
              </div>
            </div>
          </div>
        </section>

        <section className="surface p-5" aria-labelledby="set-shortcuts">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="set-shortcuts" className="text-[1.08rem] font-bold">
              Lối tắt trang chủ ({form.home_shortcuts.length}/6)
            </h2>
            {form.home_shortcuts.length < 6 && (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setForm({ ...form, home_shortcuts: [...form.home_shortcuts, { label: '', description: '', href: '/thu-tuc/' }] })}
              >
                Thêm lối tắt
              </button>
            )}
          </div>
          <div className="mt-4 space-y-3">
            {form.home_shortcuts.map((shortcut, index) => (
              <div key={index} className="grid gap-3 rounded-sm border border-line p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_auto] sm:items-end">
                <div>
                  <label htmlFor={`sc-label-${index}`} className="field-label">
                    Nhãn (tối đa 40 ký tự)
                  </label>
                  <input
                    id={`sc-label-${index}`}
                    className="field"
                    maxLength={40}
                    value={shortcut.label}
                    onChange={(event) => setForm({ ...form, home_shortcuts: form.home_shortcuts.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)) })}
                  />
                </div>
                <div>
                  <label htmlFor={`sc-desc-${index}`} className="field-label">
                    Mô tả ngắn
                  </label>
                  <input
                    id={`sc-desc-${index}`}
                    className="field"
                    value={shortcut.description ?? ''}
                    onChange={(event) => setForm({ ...form, home_shortcuts: form.home_shortcuts.map((item, i) => (i === index ? { ...item, description: event.target.value } : item)) })}
                  />
                </div>
                <div>
                  <label htmlFor={`sc-href-${index}`} className="field-label">
                    Đường dẫn nội bộ
                  </label>
                  <input
                    id={`sc-href-${index}`}
                    className="field"
                    value={shortcut.href}
                    onChange={(event) => setForm({ ...form, home_shortcuts: form.home_shortcuts.map((item, i) => (i === index ? { ...item, href: event.target.value } : item)) })}
                  />
                </div>
                <button type="button" className="btn-link mb-3 text-[0.82rem]" onClick={() => setForm({ ...form, home_shortcuts: form.home_shortcuts.filter((_, i) => i !== index) })}>
                  Xóa
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="surface p-5" aria-labelledby="set-contact">
          <h2 id="set-contact" className="text-[1.08rem] font-bold">
            Liên hệ
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="set-contact-email" className="field-label">
                Email liên hệ (không bắt buộc)
              </label>
              <input id="set-contact-email" type="email" className="field" value={form.contact.email} onChange={(event) => setForm({ ...form, contact: { ...form.contact, email: event.target.value } })} />
            </div>
            <div>
              <label htmlFor="set-contact-note" className="field-label">
                Ghi chú liên hệ (không bắt buộc)
              </label>
              <input id="set-contact-note" className="field" value={form.contact.note} onChange={(event) => setForm({ ...form, contact: { ...form.contact, note: event.target.value } })} />
            </div>
          </div>
        </section>

        <div className="flex items-center gap-3">
          <button type="button" className="btn" onClick={() => void save()} disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu cấu hình'}
          </button>
        </div>
      </div>
    </div>
  );
}
