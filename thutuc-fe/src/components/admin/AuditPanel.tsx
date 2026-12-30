import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AUDIT_ACTIONS, adminErrorText, adminRequest, formatAdminDateTime } from '../../lib/admin';

interface AuditRow {
  id: number;
  actor: { id: number; email: string; display_name: string; role: string } | null;
  source: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  onUnauthorized: () => void;
}

export default function AuditPanel({ apiBaseUrl, onUnauthorized }: Props) {
  const [items, setItems] = useState<AuditRow[]>([]);
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ limit: '100' });
    if (action !== '') params.set('action', action);
    if (actor.trim() !== '') params.set('actor', actor.trim());
    const result = await adminRequest<{ items: AuditRow[] }>(apiBaseUrl, 'GET', `/api/v1/admin/audit?${params.toString()}`);
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setError(null);
    setItems(result.data.items);
  }, [apiBaseUrl, action, actor, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  const onFilter = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void load();
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Lịch sử thao tác</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Ghi nhận thao tác từ web, Telegram và hệ thống. Tối đa 100 dòng gần nhất theo bộ lọc.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void load()} disabled={loading}>
          {loading ? 'Đang tải…' : 'Tải lại'}
        </button>
      </div>

      <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={onFilter}>
        <div>
          <label htmlFor="audit-action" className="field-label">
            Hành động
          </label>
          <select id="audit-action" className="field w-auto" value={action} onChange={(event) => setAction(event.target.value)}>
            <option value="">Tất cả</option>
            {AUDIT_ACTIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="audit-actor" className="field-label">
            Người thực hiện (email, tên hoặc ID)
          </label>
          <input id="audit-actor" className="field w-64" value={actor} placeholder="Ví dụ: admin@..." onChange={(event) => setActor(event.target.value)} />
        </div>
        <button type="submit" className="btn btn-secondary">
          Lọc lịch sử
        </button>
      </form>

      {error && (
        <p className="notice notice-error mt-4" role="alert">
          {error}
        </p>
      )}

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse text-left text-[0.86rem]">
          <thead>
            <tr className="border-b border-line-strong text-[0.8rem] text-muted">
              <th className="py-2 pr-3 font-semibold">Thời điểm</th>
              <th className="py-2 pr-3 font-semibold">Người thực hiện</th>
              <th className="py-2 pr-3 font-semibold">Hành động</th>
              <th className="py-2 pr-3 font-semibold">Đối tượng</th>
              <th className="py-2 font-semibold">Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-b border-line align-top">
                <td className="py-2.5 pr-3 text-muted">{formatAdminDateTime(item.created_at)}</td>
                <td className="py-2.5 pr-3">
                  {item.actor ? (
                    <>
                      <span className="block font-medium">{item.actor.email}</span>
                      <span className="text-[0.8rem] text-muted">{item.actor.role}</span>
                    </>
                  ) : (
                    <span className="text-muted">Hệ thống / Telegram</span>
                  )}
                </td>
                <td className="py-2.5 pr-3">
                  <span className="font-medium">{item.action}</span>
                  <span className="block text-[0.78rem] text-muted">{item.source}</span>
                </td>
                <td className="py-2.5 pr-3 text-ink-soft">
                  {item.entity_type || '—'}
                  {item.entity_id ? ` · ${item.entity_id}` : ''}
                </td>
                <td className="max-w-md py-2.5 text-[0.8rem] text-ink-soft">
                  {Object.keys(item.payload).length > 0 ? <code className="break-words font-mono">{JSON.stringify(item.payload)}</code> : '—'}
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && (
              <tr>
                <td colSpan={5} className="py-4 text-ink-soft">
                  Chưa có thao tác nào khớp bộ lọc.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
