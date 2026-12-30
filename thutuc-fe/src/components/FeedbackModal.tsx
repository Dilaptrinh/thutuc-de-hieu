import { useEffect, useRef, useState, type FormEvent } from 'react';
import { feedbackErrorText } from '../lib/format';

interface Props {
  apiBaseUrl: string;
  procedureCode?: string;
  procedureTitle?: string;
}

const TYPES: Array<{ value: 'OUTDATED' | 'LOCAL_TIP' | 'BUG'; label: string; hint: string }> = [
  { value: 'OUTDATED', label: 'Thông tin đã cũ', hint: 'Giấy tờ, phí, thời hạn hoặc cách làm không còn đúng.' },
  { value: 'LOCAL_TIP', label: 'Kinh nghiệm thực tế', hint: 'Điều bạn gặp khi làm thủ tục ở địa phương.' },
  { value: 'BUG', label: 'Lỗi chức năng', hint: 'Trang bị lỗi, hiển thị sai hoặc không bấm được.' },
];

export default function FeedbackModal({ apiBaseUrl, procedureCode, procedureTitle }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<'OUTDATED' | 'LOCAL_TIP' | 'BUG'>('OUTDATED');
  const [province, setProvince] = useState('');
  const [content, setContent] = useState('');
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      if (success) {
        setSuccess(false);
        setContent('');
        setProvince('');
        setWebsite('');
        setError(null);
      }
    }
    if (!open && dialog.open) dialog.close();
  }, [open, success]);

  const closeModal = (): void => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = content.trim();
    if (trimmed.length < 10) {
      setError('Nội dung góp ý cần ít nhất 10 ký tự.');
      return;
    }
    if (trimmed.length > 2000) {
      setError('Nội dung góp ý tối đa 2000 ký tự.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`${apiBaseUrl}/api/v1/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          procedure_code: procedureCode ?? null,
          province: province.trim() === '' ? null : province.trim(),
          content: trimmed,
          website,
        }),
      });
      if (!response.ok) {
        let message: string | undefined;
        let issues: Array<{ path: string; message: string }> | undefined;
        try {
          const data = (await response.json()) as { message?: string; issues?: Array<{ path: string; message: string }> };
          message = data.message;
          issues = data.issues;
        } catch {
          // bỏ qua
        }
        if (issues && issues.length > 0) {
          setError(`${issues[0]!.message}${message ? ` (${message})` : ''}`);
        } else {
          setError(feedbackErrorText(response.status, message));
        }
        return;
      }
      setSuccess(true);
      setContent('');
      setProvince('');
      setWebsite('');
    } catch {
      setError(feedbackErrorText(0));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-secondary btn-small"
        onClick={() => {
          setError(null);
          setSuccess(false);
          setOpen(true);
        }}
      >
        Góp ý nội dung
      </button>

      <dialog
        ref={dialogRef}
        className="admin-dialog"
        aria-labelledby="feedback-title"
        onCancel={(event) => {
          event.preventDefault();
          closeModal();
        }}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === dialogRef.current) closeModal();
        }}
      >
        <div className="p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="feedback-title" className="text-xl font-bold">
                Góp ý nội dung
              </h2>
              <p className="mt-1 text-[0.9rem] text-ink-soft">
                {procedureTitle ? `Về thủ tục: ${procedureTitle}` : 'Về nội dung bạn đang xem.'}
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-small" onClick={closeModal} aria-label="Đóng hộp góp ý">
              Đóng
            </button>
          </div>

          {success ? (
            <div className="mt-6" role="status">
              <p className="notice notice-info">Đã gửi góp ý. Chúng tôi sẽ kiểm tra và cập nhật khi cần.</p>
              <button type="button" className="btn mt-5" onClick={closeModal}>
                Đóng
              </button>
            </div>
          ) : (
            <form className="mt-6 space-y-5" onSubmit={onSubmit} noValidate>
              {error && (
                <p className="notice notice-error" role="alert">
                  {error}
                </p>
              )}

              <fieldset>
                <legend className="field-label">Loại góp ý</legend>
                <div className="grid gap-2">
                  {TYPES.map((item) => (
                    <label key={item.value} className="flex cursor-pointer items-start gap-3 rounded-sm border border-line px-3 py-2.5 hover:border-accent">
                      <input
                        type="radio"
                        name="feedback-type"
                        value={item.value}
                        checked={type === item.value}
                        onChange={() => setType(item.value)}
                        className="mt-1"
                      />
                      <span>
                        <span className="block font-medium">{item.label}</span>
                        <span className="block text-[0.85rem] text-muted">{item.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div>
                <label htmlFor="feedback-province" className="field-label">
                  Tỉnh/thành bạn đang làm thủ tục (không bắt buộc)
                </label>
                <input
                  id="feedback-province"
                  type="text"
                  className="field"
                  value={province}
                  maxLength={64}
                  onChange={(event) => setProvince(event.target.value)}
                  placeholder="Ví dụ: Hà Nội"
                />
              </div>

              <div>
                <label htmlFor="feedback-content" className="field-label">
                  Nội dung (10–2000 ký tự)
                </label>
                <textarea
                  id="feedback-content"
                  className="field min-h-32"
                  value={content}
                  maxLength={2000}
                  required
                  onChange={(event) => setContent(event.target.value)}
                  placeholder="Mô tả điều bạn thấy chưa đúng hoặc kinh nghiệm thực tế khi làm thủ tục."
                />
                <p className="field-hint">{content.trim().length}/2000 ký tự</p>
              </div>

              <div className="hp-field" aria-hidden="true">
                <label htmlFor="feedback-website">Website</label>
                <input id="feedback-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button type="submit" className="btn" disabled={submitting}>
                  {submitting ? 'Đang gửi…' : 'Gửi góp ý'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={submitting}>
                  Hủy
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
