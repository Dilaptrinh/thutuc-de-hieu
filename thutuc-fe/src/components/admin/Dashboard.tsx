import { useCallback, useEffect, useState } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime } from '../../lib/admin';

interface DashboardData {
  counts: Record<string, number>;
  recent_snapshots: Array<{
    id: number;
    procedure_code: string;
    procedure_title: string;
    procedure_slug: string;
    severity: string;
    status: string;
    ai_diff_summary: string;
    created_at: string;
  }>;
  recent_feedbacks: Array<{
    id: number;
    type: string;
    status: string;
    procedure_code: string | null;
    content: string;
    created_at: string;
  }>;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  isAdmin: boolean;
  onUnauthorized: () => void;
}

const COUNT_LABELS: Array<{ key: string; label: string; hint?: string }> = [
  { key: 'pending_snapshots', label: 'Snapshot chờ duyệt', hint: 'Thay đổi nguồn DVC cần xem xét.' },
  { key: 'drafting_snapshots', label: 'Snapshot đang soạn nháp' },
  { key: 'new_feedbacks', label: 'Góp ý mới chưa xem' },
  { key: 'failed_checks_7d', label: 'Lần kiểm tra lỗi (7 ngày)' },
  { key: 'queued_jobs', label: 'Job đang chờ' },
  { key: 'running_jobs', label: 'Job đang chạy' },
  { key: 'failed_jobs_7d', label: 'Job lỗi (7 ngày)' },
  { key: 'draft_versions', label: 'Thủ tục đang có bản nháp' },
  { key: 'warning_procedures', label: 'Thủ tục đang cảnh báo cũ' },
  { key: 'published_procedures', label: 'Thủ tục đang hiển thị', hint: 'trên tổng số thủ tục' },
];

export default function Dashboard({ apiBaseUrl, onUnauthorized }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await adminRequest<DashboardData>(apiBaseUrl, 'GET', '/api/v1/admin/dashboard');
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setError(null);
    setData(result.data);
  }, [apiBaseUrl, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Tổng quan</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Số liệu lấy trực tiếp từ cơ sở dữ liệu tại thời điểm tải trang.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void load()} disabled={loading}>
          {loading ? 'Đang tải…' : 'Tải lại'}
        </button>
      </div>

      {error && (
        <p className="notice notice-error mt-5" role="alert">
          {error}
        </p>
      )}

      {data && (
        <>
          <dl className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            {COUNT_LABELS.map((item) => {
              const value = data.counts[item.key] ?? 0;
              const display = item.key === 'published_procedures' ? `${value}/${data.counts.total_procedures ?? 0}` : String(value);
              return (
                <div key={item.key} className="border-t border-line pt-3">
                  <dt className="text-[0.88rem] text-muted">{item.label}</dt>
                  <dd className="mt-1 text-[1.75rem] font-bold leading-none">{display}</dd>
                  {item.hint && <dd className="mt-1 text-[0.82rem] text-muted">{item.hint}</dd>}
                </div>
              );
            })}
          </dl>

          <div className="mt-10 grid gap-10 lg:grid-cols-2">
            <section aria-labelledby="dash-snapshots">
              <h2 id="dash-snapshots" className="text-[1.15rem] font-bold">
                Snapshot gần đây
              </h2>
              {data.recent_snapshots.length === 0 ? (
                <p className="mt-3 text-[0.92rem] text-ink-soft">Chưa có snapshot nào.</p>
              ) : (
                <ul className="mt-3">
                  {data.recent_snapshots.map((item) => (
                    <li key={item.id} className="border-t border-line py-3">
                      <a className="font-semibold text-ink no-underline hover:text-accent" href="/quan-tri/cho-duyet">
                        #{item.id} · {item.procedure_title}
                      </a>
                      <p className="mt-0.5 text-[0.82rem] text-muted">
                        {item.procedure_code} · {item.status} · {item.severity} · {formatAdminDateTime(item.created_at)}
                      </p>
                      <p className="mt-1 text-[0.88rem] text-ink-soft">{item.ai_diff_summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="dash-feedback">
              <h2 id="dash-feedback" className="text-[1.15rem] font-bold">
                Góp ý gần đây
              </h2>
              {data.recent_feedbacks.length === 0 ? (
                <p className="mt-3 text-[0.92rem] text-ink-soft">Chưa có góp ý nào.</p>
              ) : (
                <ul className="mt-3">
                  {data.recent_feedbacks.map((item) => (
                    <li key={item.id} className="border-t border-line py-3">
                      <p className="text-[0.88rem] font-semibold">
                        #{item.id} · {item.type} · {item.status}
                        {item.procedure_code ? ` · ${item.procedure_code}` : ''}
                      </p>
                      <p className="mt-0.5 text-[0.86rem] text-ink-soft line-clamp-2">{item.content}</p>
                      <p className="mt-0.5 text-[0.8rem] text-muted">{formatAdminDateTime(item.created_at)}</p>
                    </li>
                  ))}
                </ul>
              )}
              <a className="link-accent mt-3 inline-block text-[0.88rem]" href="/quan-tri/gop-y">
                Xem tất cả góp ý
              </a>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
