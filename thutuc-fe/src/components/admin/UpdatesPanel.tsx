import { useCallback, useEffect, useState } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime, type AdminRole } from '../../lib/admin';

interface ProcedureOption {
  code: string;
  title: string;
}

interface JobRow {
  id: number;
  type: string;
  payload: { code?: string; trigger?: string };
  status: string;
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

interface CheckLogRow {
  id: number;
  procedure_code: string;
  checked_at: string;
  trigger: string;
  status: string;
  raw_hash: string | null;
  http_status: number | null;
  error_message: string | null;
  duration_ms: number | null;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  role: AdminRole;
  onUnauthorized: () => void;
}

export default function UpdatesPanel({ apiBaseUrl, csrf, onUnauthorized }: Props) {
  const [procedures, setProcedures] = useState<ProcedureOption[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [logs, setLogs] = useState<CheckLogRow[]>([]);
  const [checkCode, setCheckCode] = useState('');
  const [logCode, setLogCode] = useState('');
  const [jobStatus, setJobStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    const query = jobStatus === '' ? '?limit=40' : `?limit=40&status=${jobStatus}`;
    const result = await adminRequest<{ items: JobRow[] }>(apiBaseUrl, 'GET', `/api/v1/admin/jobs${query}`);
    if (result.status === 401) return onUnauthorized();
    if (result.ok && result.data) setJobs(result.data.items);
  }, [apiBaseUrl, jobStatus, onUnauthorized]);

  const loadLogs = useCallback(async () => {
    const params = new URLSearchParams({ limit: '50' });
    if (logCode.trim() !== '') params.set('procedure_code', logCode.trim());
    const result = await adminRequest<{ items: CheckLogRow[] }>(apiBaseUrl, 'GET', `/api/v1/admin/check-logs?${params.toString()}`);
    if (result.status === 401) return onUnauthorized();
    if (result.ok && result.data) setLogs(result.data.items);
  }, [apiBaseUrl, logCode, onUnauthorized]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([loadJobs(), loadLogs()]);
    setLoading(false);
  }, [loadJobs, loadLogs]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void adminRequest<{ items: ProcedureOption[] }>(apiBaseUrl, 'GET', '/api/v1/admin/procedures').then((result) => {
      if (result.ok && result.data) {
        setProcedures(result.data.items);
        setCheckCode((current) => current || result.data!.items[0]?.code || '');
      }
    });
  }, [apiBaseUrl]);

  useEffect(() => {
    const timer = setInterval(() => {
      void loadJobs();
    }, 6000);
    return () => clearInterval(timer);
  }, [loadJobs]);

  const triggerCheck = async (): Promise<void> => {
    if (checkCode.trim() === '') return;
    setError(null);
    setMessage(null);
    const result = await adminRequest<{ job: { id: number }; deduped: boolean }>(apiBaseUrl, 'POST', `/api/v1/admin/procedures/${encodeURIComponent(checkCode.trim())}/check`, { csrf, body: {} });
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(result.data.deduped ? `Thủ tục đã có job #${result.data.job.id} đang chạy.` : `Đã đưa kiểm tra vào hàng đợi (job #${result.data.job.id}). Job tự làm mới mỗi 6 giây.`);
    await loadJobs();
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Cập nhật và job</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Worker kiểm tra nguồn DVC theo lịch Chủ nhật 03:00 hoặc khi bạn yêu cầu. Mỗi mã thủ tục chỉ có một job chờ/đang chạy.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void loadAll()} disabled={loading}>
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

      <section className="surface mt-6 p-5" aria-labelledby="trigger-title">
        <h2 id="trigger-title" className="text-[1.1rem] font-bold">
          Kiểm tra nguồn thủ công
        </h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <label htmlFor="trigger-code" className="field-label">
              Thủ tục
            </label>
            <select id="trigger-code" className="field" value={checkCode} onChange={(event) => setCheckCode(event.target.value)}>
              {procedures.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.title} ({item.code})
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn" onClick={() => void triggerCheck()}>
            Kiểm tra nguồn
          </button>
        </div>
      </section>

      <section className="mt-9" aria-labelledby="jobs-title">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="jobs-title" className="text-[1.15rem] font-bold">
            Hàng đợi job
          </h2>
          <div>
            <label htmlFor="job-status" className="mr-2 text-[0.85rem] text-muted">
              Lọc trạng thái
            </label>
            <select id="job-status" className="field w-auto py-1.5 text-[0.88rem]" value={jobStatus} onChange={(event) => setJobStatus(event.target.value)}>
              <option value="">Tất cả</option>
              <option value="QUEUED">QUEUED</option>
              <option value="RUNNING">RUNNING</option>
              <option value="DONE">DONE</option>
              <option value="FAILED">FAILED</option>
            </select>
          </div>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-[0.87rem]">
            <thead>
              <tr className="border-b border-line-strong text-[0.8rem] text-muted">
                <th className="py-2 pr-3 font-semibold">Job</th>
                <th className="py-2 pr-3 font-semibold">Loại / mã</th>
                <th className="py-2 pr-3 font-semibold">Trạng thái</th>
                <th className="py-2 pr-3 font-semibold">Kết quả / lỗi</th>
                <th className="py-2 font-semibold">Thời gian</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id} className="border-b border-line align-top">
                  <td className="py-2.5 pr-3 font-semibold">#{job.id}</td>
                  <td className="py-2.5 pr-3">
                    {job.type}
                    <span className="block text-muted">{job.payload?.code}</span>
                  </td>
                  <td className="py-2.5 pr-3">{job.status}</td>
                  <td className="py-2.5 pr-3">
                    {job.error && <span className="text-danger-ink">{job.error}</span>}
                    {job.result && (
                      <details>
                        <summary className="cursor-pointer text-ink-soft">
                          {String((job.result as { status?: unknown }).status ?? 'xem kết quả')}
                          {(job.result as { snapshotId?: unknown }).snapshotId ? ` · snapshot #${String((job.result as { snapshotId?: unknown }).snapshotId)}` : ''}
                        </summary>
                        <pre className="mt-1 max-w-md whitespace-pre-wrap break-words font-mono text-[0.78rem] text-muted">{JSON.stringify(job.result, null, 1)}</pre>
                      </details>
                    )}
                  </td>
                  <td className="py-2.5 text-[0.82rem] text-muted">
                    Tạo {formatAdminDateTime(job.created_at)}
                    {job.finished_at ? <span className="block">Xong {formatAdminDateTime(job.finished_at)}</span> : null}
                  </td>
                </tr>
              ))}
              {jobs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-4 text-ink-soft">
                    Chưa có job nào.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-9" aria-labelledby="logs-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="logs-title" className="text-[1.15rem] font-bold">
            Lịch sử kiểm tra nguồn
          </h2>
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void loadLogs();
            }}
          >
            <div>
              <label htmlFor="log-code" className="field-label">
                Lọc theo mã thủ tục
              </label>
              <input id="log-code" className="field py-1.5" value={logCode} placeholder="Bỏ trống để xem tất cả" onChange={(event) => setLogCode(event.target.value)} />
            </div>
            <button type="submit" className="btn btn-secondary btn-small">
              Lọc lịch sử
            </button>
          </form>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-[0.87rem]">
            <thead>
              <tr className="border-b border-line-strong text-[0.8rem] text-muted">
                <th className="py-2 pr-3 font-semibold">Thời điểm</th>
                <th className="py-2 pr-3 font-semibold">Mã thủ tục</th>
                <th className="py-2 pr-3 font-semibold">Nguồn</th>
                <th className="py-2 pr-3 font-semibold">Kết quả</th>
                <th className="py-2 font-semibold">Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} className="border-b border-line align-top">
                  <td className="py-2.5 pr-3 text-muted">{formatAdminDateTime(log.checked_at)}</td>
                  <td className="py-2.5 pr-3 font-medium">{log.procedure_code}</td>
                  <td className="py-2.5 pr-3">{log.trigger}</td>
                  <td className="py-2.5 pr-3">{log.status}</td>
                  <td className="py-2.5 text-[0.83rem] text-ink-soft">
                    {log.http_status ? `HTTP ${log.http_status} · ` : ''}
                    {log.duration_ms !== null ? `${log.duration_ms}ms` : ''}
                    {log.error_message && <span className="block text-danger-ink">{log.error_message}</span>}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-4 text-ink-soft">
                    Chưa có lịch sử kiểm tra.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
