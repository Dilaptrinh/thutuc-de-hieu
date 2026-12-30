import { useCallback, useEffect, useState } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime, type AdminRole } from '../../lib/admin';

interface FeedbackRow {
  id: number;
  procedure_code: string | null;
  type: string;
  province: string | null;
  content: string;
  status: string;
  reviewed_at: string | null;
  created_at: string;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  role: AdminRole;
  onUnauthorized: () => void;
}

export default function FeedbackPanel({ apiBaseUrl, csrf, role, onUnauthorized }: Props) {
  const isAdmin = role === 'ADMIN';
  const [status, setStatus] = useState('NEW');
  const [items, setItems] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const query = status === '' ? '' : `?status=${status}`;
    const result = await adminRequest<{ items: FeedbackRow[] }>(apiBaseUrl, 'GET', `/api/v1/admin/feedback${query}`);
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setError(null);
    setItems(result.data.items);
  }, [apiBaseUrl, status, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  const markReviewed = async (id: number): Promise<void> => {
    setBusyId(id);
    setError(null);
    setMessage(null);
    const result = await adminRequest(apiBaseUrl, 'PATCH', `/api/v1/admin/feedback/${id}`, { csrf, body: { status: 'REVIEWED' } });
    setBusyId(null);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã đánh dấu góp ý #${id} là đã xem.`);
    await load();
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Góp ý người dùng</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Góp ý không lưu địa chỉ IP. Quản trị viên đánh dấu đã xem sau khi kiểm tra.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void load()} disabled={loading}>
          {loading ? 'Đang tải…' : 'Tải lại'}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {[
          { value: 'NEW', label: 'Mới' },
          { value: 'REVIEWED', label: 'Đã xem' },
          { value: '', label: 'Tất cả' },
        ].map((tab) => (
          <button key={tab.value} type="button" className={status === tab.value ? 'btn btn-small' : 'btn btn-secondary btn-small'} onClick={() => setStatus(tab.value)}>
            {tab.label}
          </button>
        ))}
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

      <ul className="mt-6 max-w-4xl">
        {items.length === 0 && !loading && <li className="py-4 text-ink-soft">Không có góp ý nào.</li>}
        {items.map((item) => (
          <li key={item.id} className="border-t border-line py-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <p className="text-[0.88rem] font-semibold">
                #{item.id} · {item.type} · {item.status}
                {item.procedure_code ? ` · thủ tục ${item.procedure_code}` : ''}
                {item.province ? ` · ${item.province}` : ''}
              </p>
              <p className="text-[0.82rem] text-muted">
                {formatAdminDateTime(item.created_at)}
                {item.reviewed_at ? ` · đã xem ${formatAdminDateTime(item.reviewed_at)}` : ''}
              </p>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-[0.95rem] text-ink-soft">{item.content}</p>
            {isAdmin && item.status === 'NEW' && (
              <button type="button" className="btn btn-secondary btn-small mt-3" disabled={busyId === item.id} onClick={() => void markReviewed(item.id)}>
                {busyId === item.id ? 'Đang lưu…' : 'Đánh dấu đã xem'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
