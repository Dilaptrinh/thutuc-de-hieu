import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { adminErrorText, adminRequest, formatAdminDateTime, RELATION_TYPES, type AdminRole } from '../../lib/admin';
import { validateDecisionTreeInput, type DecisionTree, type DocumentDef } from '../../lib/decision-tree';
import ProcedureExplorer from '../ProcedureExplorer';

interface SerializedVersion {
  id: number;
  procedure_code: string;
  version: number;
  status: string;
  source_snapshot_id: number | null;
  title: string;
  summary: string;
  category: string;
  source_url: string;
  keywords: string[];
  decision_tree: DecisionTree | null;
  legal_basis: string[];
  practical_notes: Array<{ text: string }>;
  faqs: Array<{ question: string; answer: string }>;
  relations: Array<{ to_procedure_code: string; relation_type: string; note: string; sort_order: number }>;
  change_summary: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

interface VersionRow {
  id: number;
  version: number;
  status: string;
  change_summary: string;
  source_snapshot_id: number | null;
  published_at: string | null;
  created_at: string;
}

interface ProcedureMeta {
  code: string;
  slug: string;
  title: string;
  summary: string;
  category: string;
  source_url: string;
  keywords: string[];
  legal_basis: string[];
  decision_tree: DecisionTree | null;
  practical_notes: Array<{ text: string }>;
  faqs: Array<{ question: string; answer: string }>;
  relations?: Array<{ to_procedure_code: string; relation_type: string; note: string; sort_order: number }>;
  is_published: boolean;
  is_outdated_warning: boolean;
  published_version_id: number | null;
  current_raw_hash: string;
  last_checked_at: string | null;
  last_verified_at: string | null;
  updated_at: string;
}

interface DetailResponse {
  procedure: ProcedureMeta;
  draft: SerializedVersion | null;
  published_version: { id: number; version: number; status: string; change_summary: string; published_at: string | null } | null;
  versions: VersionRow[];
}

interface CategoryRow {
  slug: string;
  name: string;
  is_active: boolean;
}

interface FormState {
  title: string;
  summary: string;
  category: string;
  sourceUrl: string;
  keywords: string;
  legalBasis: string;
  treeText: string;
  notes: Array<{ text: string }>;
  faqs: Array<{ question: string; answer: string }>;
  relations: Array<{ to_procedure_code: string; relation_type: string; note: string; sort_order: number }>;
}

interface Props {
  apiBaseUrl: string;
  csrf: string;
  role: AdminRole;
  code: string;
  onUnauthorized: () => void;
}

const STATUS_LABELS: Record<string, string> = { DRAFT: 'Bản nháp', PUBLISHED: 'Đang xuất bản', ARCHIVED: 'Đã lưu trữ' };

function parseTreeText(text: string): { tree: DecisionTree | null; error: string | null; issues: Array<{ path: string; message: string }> } {
  const trimmed = text.trim();
  if (trimmed === '' || trimmed === 'null') return { tree: null, error: null, issues: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return { tree: null, error: `JSON không hợp lệ: ${error instanceof Error ? error.message : String(error)}`, issues: [] };
  }
  if (parsed === null) return { tree: null, error: null, issues: [] };
  const result = validateDecisionTreeInput(parsed);
  if (!result.ok) return { tree: null, error: null, issues: result.issues };
  return { tree: result.tree, error: null, issues: [] };
}

function splitKeywords(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function formFromDraft(draft: SerializedVersion | null, procedure: ProcedureMeta): FormState {
  // Khi chưa có bản nháp, khởi tạo từ nội dung đang xuất bản để tránh mất dữ liệu khi soạn bản mới.
  const source = draft ?? {
    title: procedure.title ?? '',
    summary: procedure.summary ?? '',
    category: procedure.category ?? '',
    source_url: procedure.source_url ?? '',
    keywords: procedure.keywords ?? [],
    legal_basis: procedure.legal_basis ?? [],
    decision_tree: procedure.decision_tree ?? null,
    practical_notes: procedure.practical_notes ?? [],
    faqs: procedure.faqs ?? [],
    relations: procedure.relations ?? [],
  };
  return {
    title: source.title ?? '',
    summary: source.summary ?? '',
    category: source.category ?? '',
    sourceUrl: source.source_url ?? '',
    keywords: (source.keywords ?? []).join(', '),
    legalBasis: (source.legal_basis ?? []).join('\n'),
    treeText: source.decision_tree ? JSON.stringify(source.decision_tree, null, 2) : '',
    notes: source.practical_notes?.length ? source.practical_notes.map((note) => ({ text: note.text })) : [],
    faqs: source.faqs?.length ? source.faqs.map((faq) => ({ question: faq.question, answer: faq.answer })) : [],
    relations: source.relations?.length ? source.relations.map((relation) => ({ ...relation })) : [],
  };
}

function sampleTree(title: string): DecisionTree {
  return {
    schema_version: 1,
    documents_pool: {
      giay_to: { plain_name: 'Giấy tờ cần chuẩn bị', official_name: 'Giấy tờ theo quy định tại nguồn DVC' },
    },
    start_node_id: 'truong_hop',
    nodes: {
      truong_hop: {
        kind: 'question',
        prompt: 'Bạn thuộc trường hợp nào?',
        options: [{ label: 'Trường hợp phổ biến', add_docs: ['giay_to'], next_node_id: 'ket_qua' }],
      },
      ket_qua: {
        kind: 'result',
        summary: `Chuẩn bị hồ sơ cho thủ tục ${title || 'này'}.`,
        estimated_fee: 'Theo quy định tại nguồn DVC',
        processing_time: 'Theo quy định tại nguồn DVC',
        steps: [
          { order: 1, title: 'Chuẩn bị hồ sơ', detail: 'Theo danh sách giấy tờ cần chuẩn bị.' },
          { order: 2, title: 'Nộp hồ sơ', detail: 'Nộp theo kênh phù hợp và đối chiếu nguồn DVC.' },
        ],
      },
    },
  };
}

export default function ProcedureEditor({ apiBaseUrl, csrf, role, code, onUnauthorized }: Props) {
  const isAdmin = role === 'ADMIN';
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [allProcedures, setAllProcedures] = useState<Array<{ code: string; title: string; is_published: boolean }>>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Array<{ path: string; message: string }>>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ updatedAt: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const [showPreview, setShowPreview] = useState(false);
  const [publishBox, setPublishBox] = useState(false);
  const [publishSummary, setPublishSummary] = useState('');
  const [discardBox, setDiscardBox] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<number | null>(null);
  const [rollbackSummary, setRollbackSummary] = useState('');
  const [noteText, setNoteText] = useState('');
  const [newDoc, setNewDoc] = useState({ id: '', plain_name: '', official_name: '' });

  const treeState = useMemo(() => (form ? parseTreeText(form.treeText) : { tree: null, error: null, issues: [] }), [form]);

  const load = useCallback(
    async (keepMessage = false) => {
      setLoading(true);
      const result = await adminRequest<DetailResponse>(apiBaseUrl, 'GET', `/api/v1/admin/procedures/${encodeURIComponent(code)}`);
      setLoading(false);
      if (result.status === 401) return onUnauthorized();
      if (!result.ok || !result.data) {
        setError(adminErrorText(result));
        return;
      }
      setDetail(result.data);
      setForm(formFromDraft(result.data.draft, result.data.procedure));
      setExpectedUpdatedAt(result.data.draft ? result.data.draft.updated_at : null);
      setDirty(false);
      setConflict(null);
      if (!keepMessage) setMessage(null);
      setError(null);
      setIssues([]);
    },
    [apiBaseUrl, code, onUnauthorized],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void adminRequest<{ items: CategoryRow[] }>(apiBaseUrl, 'GET', '/api/v1/admin/categories').then((result) => {
      if (result.ok && result.data) setCategories(result.data.items);
    });
    void adminRequest<{ items: Array<{ code: string; title: string; is_published: boolean }> }>(apiBaseUrl, 'GET', '/api/v1/admin/procedures').then((result) => {
      if (result.ok && result.data) setAllProcedures(result.data.items);
    });
  }, [apiBaseUrl]);

  const update = (patch: Partial<FormState>): void => {
    setForm((previous) => (previous ? { ...previous, ...patch } : previous));
    setDirty(true);
    setMessage(null);
  };

  const setTree = (next: DecisionTree): void => {
    update({ treeText: JSON.stringify(next, null, 2) });
  };

  const saveDraft = async (): Promise<boolean> => {
    if (!form || !detail) return false;
    setError(null);
    setIssues([]);
    setConflict(null);
    if (treeState.error || treeState.issues.length > 0) {
      setError('Cây quyết định chưa hợp lệ. Sửa các lỗi được liệt kê trước khi lưu.');
      setIssues(treeState.issues.length > 0 ? treeState.issues : [{ path: 'decision_tree', message: treeState.error || 'JSON không hợp lệ' }]);
      return false;
    }
    setBusy(true);
    const payload = {
      title: form.title.trim(),
      summary: form.summary.trim(),
      category: form.category,
      source_url: form.sourceUrl.trim(),
      keywords: splitKeywords(form.keywords),
      legal_basis: form.legalBasis
        .split('\n')
        .map((item) => item.trim())
        .filter((item) => item !== ''),
      decision_tree: treeState.tree,
      practical_notes: form.notes.map((note) => ({ text: note.text.trim() })).filter((note) => note.text !== ''),
      faqs: form.faqs.map((faq) => ({ question: faq.question.trim(), answer: faq.answer.trim() })).filter((faq) => faq.question !== '' && faq.answer !== ''),
      relations: form.relations
        .filter((relation) => relation.to_procedure_code !== '')
        .map((relation, index) => ({
          to_procedure_code: relation.to_procedure_code,
          relation_type: relation.relation_type,
          note: relation.note.trim(),
          sort_order: Number.isFinite(Number(relation.sort_order)) ? Number(relation.sort_order) : index,
        })),
      expected_updated_at: detail.draft ? expectedUpdatedAt : null,
    };
    const result = await adminRequest<{ draft: SerializedVersion; updated_at: string }>(apiBaseUrl, 'PUT', `/api/v1/admin/procedures/${encodeURIComponent(code)}/draft`, {
      csrf,
      body: payload,
    });
    setBusy(false);
    if (result.status === 401) {
      onUnauthorized();
      return false;
    }
    if (result.status === 409) {
      const record = (result.data ?? {}) as { updated_at?: string | null };
      setConflict({ updatedAt: record.updated_at ?? null });
      setError(adminErrorText(result));
      return false;
    }
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      setIssues(result.issues ?? []);
      return false;
    }
    await load(true);
    setMessage(`Đã lưu bản nháp lúc ${formatAdminDateTime(result.data.updated_at)}.`);
    return true;
  };

  const publish = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setIssues([]);
    const result = await adminRequest<{ version: { version: number }; purge: { skipped: boolean; urls?: string[] } }>(
      apiBaseUrl,
      'POST',
      `/api/v1/admin/procedures/${encodeURIComponent(code)}/publish`,
      { csrf, body: { change_summary: publishSummary.trim() || undefined } },
    );
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      setIssues(result.issues ?? []);
      return;
    }
    setPublishBox(false);
    setPublishSummary('');
    await load(true);
    setMessage(`Đã xuất bản phiên bản ${result.data.version.version}.${result.data.purge?.skipped ? ' Purge CDN bỏ qua (chưa cấu hình token).' : ' Đã purge CDN.'}`);
  };

  const discard = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await adminRequest(apiBaseUrl, 'DELETE', `/api/v1/admin/procedures/${encodeURIComponent(code)}/draft`, { csrf });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setDiscardBox(false);
    await load(true);
    setMessage('Đã bỏ bản nháp.');
  };

  const toggleVisibility = async (): Promise<void> => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    const next = !detail.procedure.is_published;
    const result = await adminRequest(apiBaseUrl, 'PATCH', `/api/v1/admin/procedures/${encodeURIComponent(code)}/visibility`, { csrf, body: { is_published: next } });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    await load(true);
    setMessage(next ? 'Đã hiện thủ tục trên trang công khai.' : 'Đã ẩn thủ tục khỏi trang công khai.');
  };

  const rollback = async (): Promise<void> => {
    if (rollbackTarget === null) return;
    setBusy(true);
    setError(null);
    const result = await adminRequest<{ version: { version: number } }>(apiBaseUrl, 'POST', `/api/v1/admin/procedures/${encodeURIComponent(code)}/rollback`, {
      csrf,
      body: { version_id: rollbackTarget, change_summary: rollbackSummary.trim() || undefined },
    });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      setIssues(result.issues ?? []);
      return;
    }
    setRollbackTarget(null);
    setRollbackSummary('');
    await load(true);
    setMessage(`Đã khôi phục thành phiên bản xuất bản mới (v${result.data.version.version}).`);
  };

  const addNote = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (noteText.trim() === '') return;
    setBusy(true);
    setError(null);
    const result = await adminRequest(apiBaseUrl, 'POST', `/api/v1/admin/procedures/${encodeURIComponent(code)}/note`, { csrf, body: { text: noteText.trim() } });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok) {
      setError(adminErrorText(result));
      return;
    }
    setNoteText('');
    await load(true);
    setMessage('Đã thêm lưu ý thực tế vào phiên bản xuất bản mới.');
  };

  const checkSource = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await adminRequest<{ job: { id: number }; deduped: boolean }>(apiBaseUrl, 'POST', `/api/v1/admin/procedures/${encodeURIComponent(code)}/check`, { csrf, body: {} });
    setBusy(false);
    if (result.status === 401) return onUnauthorized();
    if (!result.ok || !result.data) {
      setError(adminErrorText(result));
      return;
    }
    setMessage(result.data.deduped ? `Đã có job kiểm tra #${result.data.job.id} đang chạy.` : `Đã đưa kiểm tra nguồn vào hàng đợi (job #${result.data.job.id}).`);
  };

  if (loading && !detail) return <p className="text-ink-soft">Đang tải thủ tục…</p>;
  if (!detail || !form) {
    return (
      <div>
        <p className="notice notice-error" role="alert">
          {error || 'Không tìm thấy thủ tục.'}
        </p>
        <a className="btn btn-secondary mt-4" href="/quan-tri/thu-tuc">
          Về danh sách
        </a>
      </div>
    );
  }

  const tree = treeState.tree;
  const docs = tree ? Object.entries(tree.documents_pool) : [];
  const proc = detail.procedure;
  const relationOptions = allProcedures.filter((item) => item.code !== code);

  const updateDocField = (docId: string, patch: Partial<DocumentDef>): void => {
    if (!tree) return;
    setTree({ ...tree, documents_pool: { ...tree.documents_pool, [docId]: { ...tree.documents_pool[docId]!, ...patch } } });
  };

  const removeDoc = (docId: string): void => {
    if (!tree) return;
    const referenced = Object.values(tree.nodes).some((node) => node.kind === 'question' && node.options.some((option) => option.add_docs.includes(docId)));
    if (referenced) {
      setError(`Giấy tờ "${docId}" đang được dùng trong câu hỏi. Xóa khỏi lựa chọn trước khi xóa giấy tờ.`);
      return;
    }
    const nextPool = { ...tree.documents_pool };
    delete nextPool[docId];
    setError(null);
    setTree({ ...tree, documents_pool: nextPool });
  };

  const addDoc = (): void => {
    if (!tree) return;
    const id = newDoc.id.trim();
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      setError('Mã giấy tờ chỉ gồm chữ, số, gạch ngang, gạch dưới (không dấu).');
      return;
    }
    if (tree.documents_pool[id]) {
      setError(`Mã giấy tờ "${id}" đã tồn tại.`);
      return;
    }
    if (newDoc.plain_name.trim() === '' || newDoc.official_name.trim() === '') {
      setError('Cần nhập tên thường gọi và tên chính thức của giấy tờ.');
      return;
    }
    setError(null);
    setTree({
      ...tree,
      documents_pool: { ...tree.documents_pool, [id]: { plain_name: newDoc.plain_name.trim(), official_name: newDoc.official_name.trim() } },
    });
    setNewDoc({ id: '', plain_name: '', official_name: '' });
  };

  const statusLabel = proc.is_published ? 'Đang hiển thị' : proc.published_version_id !== null ? 'Đang ẩn' : 'Chưa xuất bản';

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <a className="text-[0.86rem] text-muted no-underline hover:text-accent" href="/quan-tri/thu-tuc">
            ← Danh sách thủ tục
          </a>
          <h1 className="mt-1 text-[1.7rem] font-bold">{form.title || proc.title}</h1>
          <p className="mt-1 text-[0.88rem] text-muted">
            Mã {proc.code} · /{proc.slug} · {statusLabel}
            {proc.is_outdated_warning ? ' · Có cảnh báo nguồn cũ' : ''} · Cập nhật {formatAdminDateTime(proc.updated_at)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-secondary btn-small" onClick={() => void checkSource()} disabled={busy}>
            Kiểm tra nguồn
          </button>
          <button type="button" className="btn btn-secondary btn-small" onClick={() => setShowPreview((value) => !value)} disabled={!tree}>
            {showPreview ? 'Ẩn xem trước' : 'Xem trước'}
          </button>
        </div>
      </div>

      {error && (
        <div className="notice notice-error mt-4" role="alert">
          <p>{error}</p>
          {issues.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[0.86rem]">
              {issues.slice(0, 12).map((issue, index) => (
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
      {conflict && (
        <div className="notice notice-warn mt-4" role="alert">
          <p>
            Bản nháp đã thay đổi ở nơi khác{conflict.updatedAt ? ` (cập nhật lúc ${formatAdminDateTime(conflict.updatedAt)})` : ''}. Thay đổi của bạn chưa được lưu.
          </p>
          <button type="button" className="btn btn-secondary btn-small mt-2" onClick={() => void load(true)}>
            Tải lại bản nháp
          </button>
        </div>
      )}

      {showPreview && tree && (
        <section className="mt-6" aria-labelledby="preview-title">
          <h2 id="preview-title" className="text-[1.15rem] font-bold">
            Xem trước cây quyết định và tờ khai
          </h2>
          <p className="mt-1 text-[0.87rem] text-ink-soft">Đây là bản xem trước từ nội dung đang soạn, không phải bản công khai.</p>
          <div className="mt-4">
            <ProcedureExplorer code={`${code}:xem-truoc`} tree={tree} />
          </div>
        </section>
      )}

      <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 space-y-10">
          <section aria-labelledby="metadata-title">
            <h2 id="metadata-title" className="text-[1.2rem] font-bold">
              Thông tin hiển thị
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="edit-title" className="field-label">
                  Tên thủ tục
                </label>
                <input id="edit-title" className="field" value={form.title} onChange={(event) => update({ title: event.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="edit-summary" className="field-label">
                  Tóm tắt (bắt buộc khi xuất bản)
                </label>
                <textarea id="edit-summary" className="field min-h-20" value={form.summary} onChange={(event) => update({ summary: event.target.value })} />
              </div>
              <div>
                <label htmlFor="edit-category" className="field-label">
                  Danh mục
                </label>
                <select id="edit-category" className="field" value={form.category} onChange={(event) => update({ category: event.target.value })}>
                  {!categories.some((category) => category.slug === form.category) && <option value={form.category}>{form.category}</option>}
                  {categories.map((category) => (
                    <option key={category.slug} value={category.slug}>
                      {category.name}
                      {category.is_active ? '' : ' (đang tắt)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-source" className="field-label">
                  Đường dẫn nguồn DVC (bắt buộc khi xuất bản)
                </label>
                <input id="edit-source" className="field" value={form.sourceUrl} placeholder="https://dichvucong.gov.vn/..." onChange={(event) => update({ sourceUrl: event.target.value })} />
              </div>
              <div>
                <label htmlFor="edit-keywords" className="field-label">
                  Từ khóa tìm kiếm (cách nhau bởi dấu phẩy)
                </label>
                <textarea id="edit-keywords" className="field min-h-20" value={form.keywords} onChange={(event) => update({ keywords: event.target.value })} />
              </div>
              <div>
                <label htmlFor="edit-legal" className="field-label">
                  Căn cứ pháp lý (mỗi dòng một căn cứ)
                </label>
                <textarea id="edit-legal" className="field min-h-20" value={form.legalBasis} onChange={(event) => update({ legalBasis: event.target.value })} />
              </div>
            </div>
          </section>

          <section aria-labelledby="tree-editor-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="tree-editor-title" className="text-[1.2rem] font-bold">
                Cây quyết định (JSON)
              </h2>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => {
                  if (form.treeText.trim() !== '' && !window.confirm('Thay cây quyết định hiện tại bằng cây mẫu?')) return;
                  setTree(sampleTree(form.title));
                }}
              >
                Tạo cây mẫu
              </button>
            </div>
            <p className="mt-1 text-[0.88rem] text-ink-soft">
              Kiểm tra schema và đồ thị ngay khi gõ: nút đích phải tồn tại, giấy tờ phải có trong documents_pool, không có vòng lặp, mọi nút đi tới được từ nút bắt đầu.
            </p>
            <textarea
              id="tree-json"
              aria-label="JSON cây quyết định"
              className="field mt-3 min-h-[380px] font-mono text-[0.82rem] leading-relaxed"
              spellCheck={false}
              value={form.treeText}
              placeholder='{"schema_version":1,"documents_pool":{},"start_node_id":"...","nodes":{...}}'
              onChange={(event) => update({ treeText: event.target.value })}
            />
            {treeState.error && (
              <p className="notice notice-error mt-2 text-[0.88rem]" role="alert">
                {treeState.error}
              </p>
            )}
            {treeState.issues.length > 0 && (
              <div className="notice notice-error mt-2 text-[0.86rem]" role="alert">
                <p className="font-semibold">Cây quyết định có {treeState.issues.length} lỗi:</p>
                <ul className="mt-1 list-disc pl-5">
                  {treeState.issues.slice(0, 15).map((issue, index) => (
                    <li key={index}>
                      <span className="font-mono">{issue.path}</span>: {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {tree && treeState.issues.length === 0 && !treeState.error && (
              <p className="notice notice-info mt-2 text-[0.86rem]" role="status">
                Cây hợp lệ: {Object.keys(tree.nodes).length} nút, {Object.keys(tree.documents_pool).length} giấy tờ.
              </p>
            )}

            <div className="mt-6">
              <h3 className="text-[1.02rem] font-semibold">Giấy tờ trong documents_pool</h3>
              {!tree ? (
                <p className="mt-2 text-[0.9rem] text-ink-soft">Sửa JSON thành cây hợp lệ (hoặc bấm “Tạo cây mẫu”) để chỉnh giấy tờ bằng form.</p>
              ) : (
                <>
                  <div className="mt-3 space-y-4">
                    {docs.length === 0 && <p className="text-[0.9rem] text-ink-soft">Chưa có giấy tờ nào trong documents_pool.</p>}
                    {docs.map(([docId, def]) => (
                      <div key={docId} className="surface p-4">
                        <div className="flex items-center justify-between gap-3">
                          <code className="text-[0.82rem] text-accent-strong">{docId}</code>
                          <button type="button" className="btn-link text-[0.82rem]" onClick={() => removeDoc(docId)}>
                            Xóa giấy tờ
                          </button>
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <div>
                            <label htmlFor={`doc-plain-${docId}`} className="field-label">
                              Tên thường gọi
                            </label>
                            <input id={`doc-plain-${docId}`} className="field" value={def.plain_name} onChange={(event) => updateDocField(docId, { plain_name: event.target.value })} />
                          </div>
                          <div>
                            <label htmlFor={`doc-official-${docId}`} className="field-label">
                              Tên chính thức
                            </label>
                            <input id={`doc-official-${docId}`} className="field" value={def.official_name} onChange={(event) => updateDocField(docId, { official_name: event.target.value })} />
                          </div>
                          <div>
                            <label htmlFor={`doc-tip-${docId}`} className="field-label">
                              Ghi chú (không bắt buộc)
                            </label>
                            <input
                              id={`doc-tip-${docId}`}
                              className="field"
                              value={def.tip ?? ''}
                              onChange={(event) => updateDocField(docId, event.target.value === '' ? { tip: undefined } : { tip: event.target.value })}
                            />
                          </div>
                          <div>
                            <label htmlFor={`doc-url-${docId}`} className="field-label">
                              Link biểu mẫu (không bắt buộc)
                            </label>
                            <input
                              id={`doc-url-${docId}`}
                              className="field"
                              value={def.form_url ?? ''}
                              placeholder="https://..."
                              onChange={(event) => updateDocField(docId, event.target.value === '' ? { form_url: undefined } : { form_url: event.target.value })}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="surface mt-4 p-4">
                    <p className="text-[0.9rem] font-semibold">Thêm giấy tờ</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <div>
                        <label htmlFor="new-doc-id" className="field-label">
                          Mã (không dấu)
                        </label>
                        <input id="new-doc-id" className="field" value={newDoc.id} placeholder="to_khai" onChange={(event) => setNewDoc({ ...newDoc, id: event.target.value })} />
                      </div>
                      <div>
                        <label htmlFor="new-doc-plain" className="field-label">
                          Tên thường gọi
                        </label>
                        <input id="new-doc-plain" className="field" value={newDoc.plain_name} onChange={(event) => setNewDoc({ ...newDoc, plain_name: event.target.value })} />
                      </div>
                      <div>
                        <label htmlFor="new-doc-official" className="field-label">
                          Tên chính thức
                        </label>
                        <input id="new-doc-official" className="field" value={newDoc.official_name} onChange={(event) => setNewDoc({ ...newDoc, official_name: event.target.value })} />
                      </div>
                    </div>
                    <button type="button" className="btn btn-secondary btn-small mt-3" onClick={addDoc}>
                      Thêm giấy tờ
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>

          <section aria-labelledby="notes-faq-title">
            <h2 id="notes-faq-title" className="text-[1.2rem] font-bold">
              Lưu ý thực tế và câu hỏi thường gặp
            </h2>
            <div className="mt-4">
              <h3 className="text-[1rem] font-semibold">Lưu ý thực tế ({form.notes.length}/50)</h3>
              <div className="mt-2 space-y-3">
                {form.notes.map((note, index) => (
                  <div key={index} className="flex items-start gap-2">
                    <textarea
                      aria-label={`Lưu ý ${index + 1}`}
                      className="field min-h-16"
                      value={note.text}
                      onChange={(event) => {
                        const notes = form.notes.map((item, i) => (i === index ? { text: event.target.value } : item));
                        update({ notes });
                      }}
                    />
                    <button type="button" className="btn-link mt-3 shrink-0 text-[0.82rem]" onClick={() => update({ notes: form.notes.filter((_, i) => i !== index) })}>
                      Xóa
                    </button>
                  </div>
                ))}
              </div>
              {form.notes.length < 50 && (
                <button type="button" className="btn btn-secondary btn-small mt-2" onClick={() => update({ notes: [...form.notes, { text: '' }] })}>
                  Thêm dòng lưu ý
                </button>
              )}
            </div>

            <div className="mt-7">
              <h3 className="text-[1rem] font-semibold">Câu hỏi thường gặp ({form.faqs.length}/10)</h3>
              <div className="mt-2 space-y-4">
                {form.faqs.map((faq, index) => (
                  <div key={index} className="surface p-4">
                    <div className="grid gap-3">
                      <div>
                        <label htmlFor={`faq-q-${index}`} className="field-label">
                          Câu hỏi {index + 1}
                        </label>
                        <input
                          id={`faq-q-${index}`}
                          className="field"
                          value={faq.question}
                          onChange={(event) => update({ faqs: form.faqs.map((item, i) => (i === index ? { ...item, question: event.target.value } : item)) })}
                        />
                      </div>
                      <div>
                        <label htmlFor={`faq-a-${index}`} className="field-label">
                          Trả lời
                        </label>
                        <textarea
                          id={`faq-a-${index}`}
                          className="field min-h-16"
                          value={faq.answer}
                          onChange={(event) => update({ faqs: form.faqs.map((item, i) => (i === index ? { ...item, answer: event.target.value } : item)) })}
                        />
                      </div>
                      <div>
                        <button type="button" className="btn-link text-[0.82rem]" onClick={() => update({ faqs: form.faqs.filter((_, i) => i !== index) })}>
                          Xóa câu hỏi
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {form.faqs.length < 10 && (
                <button type="button" className="btn btn-secondary btn-small mt-2" onClick={() => update({ faqs: [...form.faqs, { question: '', answer: '' }] })}>
                  Thêm câu hỏi
                </button>
              )}
            </div>
          </section>

          <section aria-labelledby="relations-title">
            <h2 id="relations-title" className="text-[1.2rem] font-bold">
              Thủ tục liên quan ({form.relations.length}/20)
            </h2>
            <p className="mt-1 text-[0.88rem] text-ink-soft">Chỉ hiển thị trên trang công khai khi thủ tục đích cũng đang được xuất bản.</p>
            <div className="mt-3 space-y-3">
              {form.relations.map((relation, index) => (
                <div key={index} className="grid gap-3 rounded-sm border border-line p-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.4fr)_80px_auto] sm:items-end">
                  <div>
                    <label htmlFor={`rel-to-${index}`} className="field-label">
                      Thủ tục đích
                    </label>
                    <select
                      id={`rel-to-${index}`}
                      className="field"
                      value={relation.to_procedure_code}
                      onChange={(event) => update({ relations: form.relations.map((item, i) => (i === index ? { ...item, to_procedure_code: event.target.value } : item)) })}
                    >
                      <option value="">Chọn thủ tục</option>
                      {!relationOptions.some((item) => item.code === relation.to_procedure_code) && relation.to_procedure_code !== '' && (
                        <option value={relation.to_procedure_code}>{relation.to_procedure_code} (không tồn tại)</option>
                      )}
                      {relationOptions.map((item) => (
                        <option key={item.code} value={item.code}>
                          {item.title} ({item.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`rel-type-${index}`} className="field-label">
                      Loại quan hệ
                    </label>
                    <select
                      id={`rel-type-${index}`}
                      className="field"
                      value={relation.relation_type}
                      onChange={(event) => update({ relations: form.relations.map((item, i) => (i === index ? { ...item, relation_type: event.target.value } : item)) })}
                    >
                      {RELATION_TYPES.map((type) => (
                        <option key={type.value} value={type.value}>
                          {type.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`rel-note-${index}`} className="field-label">
                      Ghi chú
                    </label>
                    <input
                      id={`rel-note-${index}`}
                      className="field"
                      value={relation.note}
                      onChange={(event) => update({ relations: form.relations.map((item, i) => (i === index ? { ...item, note: event.target.value } : item)) })}
                    />
                  </div>
                  <div>
                    <label htmlFor={`rel-order-${index}`} className="field-label">
                      Thứ tự
                    </label>
                    <input
                      id={`rel-order-${index}`}
                      type="number"
                      min={0}
                      className="field"
                      value={relation.sort_order}
                      onChange={(event) => update({ relations: form.relations.map((item, i) => (i === index ? { ...item, sort_order: Number(event.target.value) || 0 } : item)) })}
                    />
                  </div>
                  <button type="button" className="btn-link mb-3 text-[0.82rem]" onClick={() => update({ relations: form.relations.filter((_, i) => i !== index) })}>
                    Xóa
                  </button>
                </div>
              ))}
            </div>
            {form.relations.length < 20 && (
              <button
                type="button"
                className="btn btn-secondary btn-small mt-3"
                onClick={() => update({ relations: [...form.relations, { to_procedure_code: '', relation_type: 'RELATED', note: '', sort_order: form.relations.length }] })}
              >
                Thêm quan hệ
              </button>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-6">
          <section className="surface p-5" aria-labelledby="actions-title">
            <h2 id="actions-title" className="text-[1.1rem] font-bold">
              Lưu và xuất bản
            </h2>
            <div className="mt-3 space-y-2 text-[0.86rem] text-ink-soft">
              <p>
                {detail.draft
                  ? `Bản nháp v${detail.draft.version} · cập nhật ${formatAdminDateTime(detail.draft.updated_at)}${detail.draft.source_snapshot_id ? ` · từ snapshot #${detail.draft.source_snapshot_id}` : ''}`
                  : 'Chưa có bản nháp.'}
              </p>
              {dirty && <p className="font-medium text-warn-ink">Có thay đổi chưa lưu.</p>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn btn-small" onClick={() => void saveDraft()} disabled={busy}>
                {busy ? 'Đang lưu…' : 'Lưu nháp'}
              </button>
              {detail.draft && (
                <button type="button" className="btn btn-secondary btn-small" onClick={() => setDiscardBox(true)} disabled={busy}>
                  Bỏ nháp
                </button>
              )}
            </div>

            {discardBox && (
              <div className="notice notice-warn mt-4 text-[0.88rem]">
                <p>Bỏ bản nháp v{detail.draft?.version}? Nội dung chưa xuất bản sẽ mất; snapshot gắn với nháp (nếu có) trở về trạng thái chờ duyệt.</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="btn btn-danger btn-small" onClick={() => void discard()} disabled={busy}>
                    Xác nhận bỏ nháp
                  </button>
                  <button type="button" className="btn btn-secondary btn-small" onClick={() => setDiscardBox(false)} disabled={busy}>
                    Giữ lại
                  </button>
                </div>
              </div>
            )}

            {isAdmin ? (
              <>
                {!publishBox ? (
                  <button
                    type="button"
                    className="btn mt-3 w-full"
                    disabled={busy || !detail.draft}
                    onClick={() => {
                      if (dirty) {
                        setError('Có thay đổi chưa lưu. Hãy lưu nháp trước khi xuất bản.');
                        return;
                      }
                      setError(null);
                      setPublishBox(true);
                    }}
                  >
                    Xuất bản bản nháp
                  </button>
                ) : (
                  <div className="mt-3 space-y-3">
                    <div>
                      <label htmlFor="publish-summary" className="field-label">
                        Tóm tắt thay đổi (hiển thị ở “Cập nhật gần đây”)
                      </label>
                      <input id="publish-summary" className="field" value={publishSummary} maxLength={500} placeholder="Ví dụ: Cập nhật mẫu tờ khai mới" onChange={(event) => setPublishSummary(event.target.value)} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn btn-small" onClick={() => void publish()} disabled={busy}>
                        {busy ? 'Đang xuất bản…' : 'Xác nhận xuất bản'}
                      </button>
                      <button type="button" className="btn btn-secondary btn-small" onClick={() => setPublishBox(false)} disabled={busy}>
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
                {proc.published_version_id !== null && (
                  <button type="button" className="btn btn-secondary btn-small mt-2 w-full" onClick={() => void toggleVisibility()} disabled={busy}>
                    {proc.is_published ? 'Ẩn thủ tục' : 'Hiện thủ tục'}
                  </button>
                )}
                <form className="mt-5 border-t border-line pt-4" onSubmit={addNote}>
                  <label htmlFor="quick-note" className="field-label">
                    Thêm nhanh lưu ý thực tế
                  </label>
                  <textarea id="quick-note" className="field min-h-16" value={noteText} maxLength={500} placeholder="Lưu ý ngắn, tạo phiên bản xuất bản mới" onChange={(event) => setNoteText(event.target.value)} />
                  <button type="submit" className="btn btn-secondary btn-small mt-2" disabled={busy || noteText.trim() === '' || proc.published_version_id === null}>
                    Thêm lưu ý mới
                  </button>
                </form>
              </>
            ) : (
              <p className="notice notice-info mt-4 text-[0.86rem]">Tài khoản biên tập viên chỉ được soạn và lưu nháp; quản trị viên mới được xuất bản, khôi phục hoặc ẩn/hiện.</p>
            )}
          </section>

          <section className="surface p-5" aria-labelledby="versions-title">
            <h2 id="versions-title" className="text-[1.1rem] font-bold">
              Phiên bản
            </h2>
            {detail.published_version ? (
              <p className="mt-2 text-[0.86rem] text-ink-soft">
                Đang xuất bản: v{detail.published_version.version}
                {detail.published_version.published_at ? ` · ${formatAdminDateTime(detail.published_version.published_at)}` : ''}
              </p>
            ) : (
              <p className="mt-2 text-[0.86rem] text-ink-soft">Chưa có phiên bản xuất bản.</p>
            )}
            <ul className="mt-3 max-h-96 overflow-auto">
              {detail.versions.map((version) => (
                <li key={version.id} className="border-t border-line py-2.5 text-[0.85rem]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      v{version.version} · {STATUS_LABELS[version.status] || version.status}
                    </span>
                    {isAdmin && version.status !== 'DRAFT' && version.id !== proc.published_version_id && (
                      <button
                        type="button"
                        className="btn-link text-[0.82rem]"
                        onClick={() => {
                          setRollbackTarget(version.id);
                          setRollbackSummary('');
                        }}
                      >
                        Khôi phục
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-muted">{formatAdminDateTime(version.published_at || version.created_at)}</p>
                  {version.change_summary && <p className="mt-0.5 text-ink-soft">{version.change_summary}</p>}
                  {rollbackTarget === version.id && (
                    <div className="mt-2 rounded-sm border border-line bg-paper p-3">
                      <label htmlFor={`rollback-summary-${version.id}`} className="field-label">
                        Tóm tắt thay đổi khi khôi phục
                      </label>
                      <input
                        id={`rollback-summary-${version.id}`}
                        className="field"
                        value={rollbackSummary}
                        placeholder={`Khôi phục về phiên bản ${version.version}`}
                        onChange={(event) => setRollbackSummary(event.target.value)}
                      />
                      <p className="mt-1 text-[0.8rem] text-muted">Khôi phục tạo phiên bản xuất bản mới, không xóa lịch sử.</p>
                      <div className="mt-2 flex gap-2">
                        <button type="button" className="btn btn-small" onClick={() => void rollback()} disabled={busy}>
                          Xác nhận khôi phục
                        </button>
                        <button type="button" className="btn btn-secondary btn-small" onClick={() => setRollbackTarget(null)} disabled={busy}>
                          Hủy
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
