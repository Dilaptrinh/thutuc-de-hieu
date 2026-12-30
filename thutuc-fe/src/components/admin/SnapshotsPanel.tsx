import { useCallback, useEffect, useState } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime, type AdminRole } from '../../lib/admin';
import type { DecisionTree } from '../../lib/decision-tree';
import ProcedureExplorer from '../ProcedureExplorer';

interface SnapshotRow {
  id: number;
  procedure_code: string;
  procedure_title: string;
  procedure_slug: string;
  base_raw_hash: string;
  raw_hash: string;
  ai_diff_summary: string;
  severity: string;
  status: string;
  model: string;
  prompt_version: string;
  created_at: string;
  reviewed_at: string | null;
  procedure_is_published: boolean;
  procedure_is_outdated_warning: boolean;
  is_stale: boolean;
}

interface SnapshotDetail extends Omit<SnapshotRow, 'procedure_title' | 'procedure_slug' | 'procedure_is_published' | 'procedure_is_outdated_warning'> {
  raw_payload: Record<string, string>;
  proposed_tree: DecisionTree | null;
  proposed_tree_valid: boolean;
  proposed_tree_issues: Array<{ path: string; message: string }>;
  telegram_message_id: number | null;
  procedure: {
    code: string;
    slug: string;
    title: string;
    summary: string;
    is_published: boolean;
    is_outdated_warning: boolean;
    source_url: string;
  };
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  role: AdminRole;
  onUnauthorized: () => void;
}

const STATUS_TABS = [
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'DRAFTING', label: 'Đang soạn nháp' },
  { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'IGNORED', label: 'Đã bỏ qua' },
  { value: '', label: 'Tất cả' },
];

export default function SnapshotsPanel({ apiBaseUrl, csrf, role, onUnauthorized }: Props) {
  const isAdmin = role === 'ADMIN';
  const [status, setStatus] = useState('PENDING');
  const [items, setItems] = useState<SnapshotRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<SnapshotDetail | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [changeSummary, setChangeSummary] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadList = useCallback(async () => {
    setLoading(true);
    const result = await adminRequest<{ items: SnapshotRow[] }>(apiBaseUrl, 'GET', `/api/v1/admin/snapshots?status=${status}&limit=60`);
    setLoading(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setItems(result.data.items);
    setSelectedId((current) => {
      if (current !== null && result.data!.items.some((item) => item.id === current)) return current;
      return result.data!.items[0]?.id ?? null;
    });
  }, [apiBaseUrl, status, onUnauthorized]);

  const loadDetail = useCallback(
    async (id: number) => {
      const result = await adminRequest<SnapshotDetail>(apiBaseUrl, 'GET', `/api/v1/admin/snapshots/${id}`);
      if (result.status === 401) return onUnauthorized();
      if (!result.ok || !result.data) {
        setError(adminErrorText(result));
        return;
      }
      setDetail(result.data);
      setShowPreview(false);
    },
    [apiBaseUrl, onUnauthorized],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId !== null) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  const toDraft = async (replace = false): Promise<void> => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    const result = await adminRequest<{ draft: { version: number } }>(apiBaseUrl, 'POST', `/api/v1/admin/snapshots/${detail.id}/to-draft`, { csrf, body: { replace } });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (result.status === 409 && result.code === 'draft_exists' && !replace) {
      const record = (result.data ?? {}) as { draft_version?: number };
      if (window.confirm(`Thủ tục đang có bản nháp v${record.draft_version ?? ''}. Thay bản nháp đó bằng đề xuất này?`)) {
        await toDraft(true);
      }
      return;
    }
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    window.location.href = `/quan-tri/thu-tuc/${encodeURIComponent(detail.procedure_code)}`;
  };

  const approve = async (): Promise<void> => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await adminRequest<{ version: { version: number } }>(apiBaseUrl, 'POST', `/api/v1/admin/snapshots/${detail.id}/approve`, {
      csrf,
      body: { change_summary: changeSummary.trim() || undefined },
    });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã duyệt và xuất bản phiên bản ${result.data.version.version} từ snapshot #${detail.id}.`);
    setChangeSummary('');
    await loadList();
    await loadDetail(detail.id);
  };

  const ignore = async (): Promise<void> => {
    if (!detail) return;
    if (!window.confirm(`Bỏ qua snapshot #${detail.id}? Cảnh báo nguồn cũ (nếu có) sẽ được tắt.`)) return;
    setBusy(true);
    setError(null);
    const result = await adminRequest(apiBaseUrl, 'POST', `/api/v1/admin/snapshots/${detail.id}/ignore`, { csrf, body: {} });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(`Đã bỏ qua snapshot #${detail.id}.`);
    await loadList();
    await loadDetail(detail.id);
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-bold">Chờ duyệt</h1>
          <p className="mt-1 text-[0.93rem] text-ink-soft">Đề xuất thay đổi từ nguồn DVC. Duyệt trực tiếp chỉ áp dụng cho snapshot đang chờ và chưa lỗi thời.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void loadList()} disabled={loading}>
          {loading ? 'Đang tải…' : 'Tải lại'}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Lọc theo trạng thái">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={status === tab.value}
            className={status === tab.value ? 'btn btn-small' : 'btn btn-secondary btn-small'}
            onClick={() => {
              setStatus(tab.value);
              setSelectedId(null);
              setDetail(null);
              setMessage(null);
              setError(null);
            }}
          >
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

      <div className="mt-6 grid gap-8 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div>
          {items.length === 0 && !loading ? (
            <p className="text-[0.93rem] text-ink-soft">Không có snapshot nào ở trạng thái này.</p>
          ) : (
            <ul className="border-t border-line">
              {items.map((item) => (
                <li key={item.id} className="border-b border-line">
                  <button
                    type="button"
                    className={`block w-full px-3 py-3 text-left text-[0.88rem] ${selectedId === item.id ? 'bg-accent-soft' : 'hover:bg-surface'}`}
                    onClick={() => {
                      setSelectedId(item.id);
                      setError(null);
                      setMessage(null);
                    }}
                  >
                    <span className="block font-semibold">
                      #{item.id} · {item.procedure_title}
                    </span>
                    <span className="mt-0.5 block text-[0.8rem] text-muted">
                      {item.procedure_code} · {item.severity} · {item.status}
                      {item.is_stale ? ' · Lỗi thời' : ''}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-ink-soft">{item.ai_diff_summary}</span>
                    <span className="mt-0.5 block text-[0.78rem] text-muted">{formatAdminDateTime(item.created_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-w-0">
          {!detail ? (
            <p className="text-[0.93rem] text-ink-soft">Chọn một snapshot để xem chi tiết.</p>
          ) : (
            <div className="space-y-6">
              <section className="surface p-5 sm:p-6" aria-labelledby="snap-title">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="snap-title" className="text-[1.25rem] font-bold">
                      #{detail.id} · {detail.procedure.title}
                    </h2>
                    <p className="mt-1 text-[0.85rem] text-muted">
                      {detail.procedure_code} · {detail.status} · Mức {detail.severity} · {formatAdminDateTime(detail.created_at)}
                      {detail.model ? ` · model ${detail.model} (${detail.prompt_version})` : ''}
                    </p>
                  </div>
                  {detail.procedure.source_url && (
                    <a className="btn btn-secondary btn-small" href={detail.procedure.source_url} target="_blank" rel="noopener noreferrer">
                      Mở nguồn DVC
                    </a>
                  )}
                </div>

                {detail.is_stale && (
                  <p className="notice notice-warn mt-4" role="status">
                    Snapshot được tạo từ nền tảng cũ (base_raw_hash không còn khớp bản hiện tại). Hãy kiểm tra lại nguồn thay vì duyệt trực tiếp.
                  </p>
                )}
                {detail.procedure.is_outdated_warning && (
                  <p className="notice notice-warn mt-3 text-[0.88rem]">Thủ tục đang bật cảnh báo nguồn cũ.</p>
                )}

                <h3 className="mt-5 text-[0.95rem] font-semibold">Tóm tắt thay đổi từ AI</h3>
                <p className="mt-1 text-[0.95rem] text-ink-soft">{detail.ai_diff_summary}</p>

                {!detail.proposed_tree_valid && (
                  <div className="notice notice-error mt-4 text-[0.86rem]">
                    <p className="font-semibold">Cây đề xuất không hợp lệ:</p>
                    <ul className="mt-1 list-disc pl-5">
                      {detail.proposed_tree_issues.slice(0, 10).map((issue, index) => (
                        <li key={index}>
                          <span className="font-mono">{issue.path}</span>: {issue.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {detail.status === 'PENDING' && (
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => void toDraft()} disabled={busy || !detail.proposed_tree_valid}>
                      Dùng đề xuất (soạn nháp)
                    </button>
                    {isAdmin && (
                      <button type="button" className="btn btn-small" onClick={() => void approve()} disabled={busy || !detail.proposed_tree_valid || detail.is_stale}>
                        Duyệt và xuất bản
                      </button>
                    )}
                    {isAdmin && (
                      <button type="button" className="btn btn-secondary btn-small" onClick={() => void ignore()} disabled={busy}>
                        Bỏ qua thay đổi
                      </button>
                    )}
                  </div>
                )}
                {detail.status === 'PENDING' && isAdmin && (
                  <div className="mt-3 max-w-xl">
                    <label htmlFor="snap-change-summary" className="field-label">
                      Tóm tắt thay đổi khi duyệt (không bắt buộc)
                    </label>
                    <input id="snap-change-summary" className="field" value={changeSummary} maxLength={500} placeholder="Cập nhật từ nguồn DVC" onChange={(event) => setChangeSummary(event.target.value)} />
                  </div>
                )}
                {!isAdmin && detail.status === 'PENDING' && (
                  <p className="mt-2 text-[0.85rem] text-muted">Biên tập viên có thể tạo bản nháp từ đề xuất; quản trị viên duyệt hoặc bỏ qua.</p>
                )}
                {detail.status === 'DRAFTING' && (
                  <p className="notice notice-info mt-4 text-[0.88rem]">
                    Snapshot đang có bản nháp.{' '}
                    <a className="link-accent" href={`/quan-tri/thu-tuc/${encodeURIComponent(detail.procedure_code)}`}>
                      Mở bản nháp
                    </a>
                  </p>
                )}
              </section>

              {detail.proposed_tree_valid && detail.proposed_tree && (
                <section aria-labelledby="snap-preview-title">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 id="snap-preview-title" className="text-[1.15rem] font-bold">
                      Cây đề xuất
                    </h2>
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => setShowPreview((value) => !value)}>
                      {showPreview ? 'Ẩn cây đề xuất' : 'Xem cây đề xuất'}
                    </button>
                  </div>
                  {showPreview && (
                    <div className="mt-4">
                      <ProcedureExplorer code={`snapshot:${detail.id}`} tree={detail.proposed_tree} />
                    </div>
                  )}
                </section>
              )}

              <section aria-labelledby="snap-raw-title">
                <h2 id="snap-raw-title" className="text-[1.15rem] font-bold">
                  Dữ liệu nguồn thô
                </h2>
                <div className="mt-3 space-y-2">
                  {Object.entries(detail.raw_payload).map(([key, value]) => (
                    <details key={key} className="surface p-4 text-[0.9rem]">
                      <summary className="cursor-pointer font-semibold">{key}</summary>
                      <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[0.82rem] text-ink-soft">{value}</pre>
                    </details>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
