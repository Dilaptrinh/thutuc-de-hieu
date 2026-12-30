import type { DocumentDef } from '../lib/decision-tree';
import { safeHttpUrl } from '../lib/format';

export interface ChecklistDoc {
  id: string;
  def: DocumentDef;
}

interface Props {
  docs: ChecklistDoc[];
  checked: Record<string, boolean>;
  onToggle: (docId: string, value: boolean) => void;
  onClear: () => void;
  notice: string | null;
  hasResult: boolean;
  answeredCount: number;
}

export default function Checklist({ docs, checked, onToggle, onClear, notice, hasResult, answeredCount }: Props) {
  const checkedCount = docs.filter((doc) => checked[doc.id]).length;
  return (
    <aside id="to-khai" aria-labelledby="checklist-title" className="sheet scroll-mt-4 p-5 sm:p-6 lg:sticky lg:top-6">
      <h2 id="checklist-title" className="text-[1.12rem] font-extrabold">
        Tờ khai của bạn
      </h2>

      {notice && (
        <p className="notice notice-info mt-4 text-[0.88rem]" role="status">
          {notice}
        </p>
      )}

      {docs.length === 0 && !hasResult && (
        <p className="mt-3 text-[0.93rem] text-ink-soft">
          {answeredCount === 0
            ? 'Trả lời câu hỏi để xem giấy tờ cần chuẩn bị. Danh sách sẽ cập nhật theo từng lựa chọn.'
            : 'Tiếp tục trả lời để hoàn tất danh sách giấy tờ cần chuẩn bị.'}
        </p>
      )}

      {docs.length === 0 && hasResult && (
        <p className="mt-3 text-[0.93rem] text-ink-soft">Trường hợp này không cần thêm giấy tờ ngoài hướng dẫn ở kết quả bên cạnh.</p>
      )}

      {docs.length > 0 && (
        <>
          <p className="mt-2 text-[0.9rem] font-bold text-accent" aria-live="polite">
            Đã chuẩn bị {checkedCount}/{docs.length} giấy tờ
          </p>
          <div className="mt-3">
            {docs.map(({ id, def }) => {
              const formUrl = safeHttpUrl(def.form_url);
              return (
                <label key={id} className="checklist-item">
                  <input type="checkbox" checked={Boolean(checked[id])} onChange={(event) => onToggle(id, event.target.checked)} />
                  <span className="min-w-0">
                    <span className="doc-name block font-medium">{def.plain_name}</span>
                    <span className="mt-0.5 block text-[0.86rem] text-muted">{def.official_name}</span>
                    {def.tip && <span className="mt-1 block text-[0.83rem] text-ink-soft">{def.tip}</span>}
                    {formUrl && (
                      <a
                        className="link-accent mt-1 inline-block text-[0.83rem]"
                        href={formUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(event) => event.stopPropagation()}
                      >
                        Mở biểu mẫu
                      </a>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-[0.8rem] text-muted">Danh sách được lưu trên trình duyệt này.</p>
        {checkedCount > 0 && (
          <button type="button" className="btn-link shrink-0 text-[0.83rem]" onClick={onClear}>
            Xóa danh sách
          </button>
        )}
      </div>
    </aside>
  );
}
