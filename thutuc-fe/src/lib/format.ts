const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Asia/Ho_Chi_Minh',
});

export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return dateFormatter.format(date);
}

export function formatDateOr(value: string | null | undefined, fallback: string): string {
  return formatDate(value) || fallback;
}

export const RELATION_LABELS: Record<string, string> = {
  RELATED: 'Liên quan',
  NEXT_STEP: 'Làm tiếp theo',
  PREREQUISITE: 'Cần làm trước',
  ALTERNATIVE: 'Có thể thay thế',
};

export const FEEDBACK_TYPE_LABELS: Record<string, string> = {
  OUTDATED: 'Thông tin đã cũ',
  LOCAL_TIP: 'Kinh nghiệm thực tế',
  BUG: 'Lỗi chức năng',
};

export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function procedureCountLabel(count: number): string {
  return `${count} thủ tục`;
}

export function feedbackErrorText(status: number, fallback?: string): string {
  if (status === 429) return 'Bạn gửi góp ý quá nhanh. Vui lòng thử lại sau ít phút.';
  if (status === 400) return fallback || 'Nội dung góp ý chưa hợp lệ. Kiểm tra lại các trường.';
  if (status === 0) return 'Không gửi được góp ý. Kiểm tra kết nối mạng và thử lại.';
  return fallback || 'Không gửi được góp ý. Vui lòng thử lại sau.';
}
