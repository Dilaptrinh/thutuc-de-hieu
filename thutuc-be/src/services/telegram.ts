import { loadEnvFiles } from '../config/env.js';

export interface TelegramSendResult {
  messageId: number;
}

export function isTelegramConfigured(): boolean {
  loadEnvFiles();
  return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_ADMIN_CHAT_ID?.trim());
}

/** Gửi tin nhắn tới chat admin (best-effort, không ném lỗi). Trả về message_id nếu thành công. */
export async function sendTelegramMessage(
  text: string,
  options: { chatId?: string; replyMarkup?: unknown; parseMode?: 'HTML' } = {},
): Promise<TelegramSendResult | null> {
  loadEnvFiles();
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = options.chatId ?? process.env.TELEGRAM_ADMIN_CHAT_ID?.trim();
  if (!token || !chatId) {
    console.log('[telegram] skip: thiếu TELEGRAM_BOT_TOKEN hoặc chat id');
    return null;
  }
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 4000),
        ...(options.parseMode ? { parse_mode: options.parseMode } : {}),
        ...(options.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await response.json()) as { ok?: boolean; result?: { message_id?: number }; description?: string };
    if (!response.ok || !json.ok) {
      console.error('[telegram] gửi tin thất bại:', json.description ?? response.status);
      return null;
    }
    return { messageId: json.result?.message_id ?? 0 };
  } catch (error) {
    console.error('[telegram] lỗi gửi tin:', error instanceof Error ? error.message : String(error));
    return null;
  }
}

const FEEDBACK_LABELS: Record<string, string> = {
  OUTDATED: 'Thông tin đã cũ',
  LOCAL_TIP: 'Kinh nghiệm thực tế',
  BUG: 'Lỗi chức năng',
};

/** Gửi thông báo góp ý: chỉ ID + trích đoạn ≤300 ký tự, không gửi IP hay dữ liệu khác. */
export async function notifyFeedback(feedback: {
  id: number;
  type: string;
  procedure_code: string | null;
  province: string | null;
  content: string;
}): Promise<void> {
  const excerpt = feedback.content.replace(/\s+/g, ' ').slice(0, 300);
  const lines = [
    `Góp ý mới #${feedback.id} — ${FEEDBACK_LABELS[feedback.type] ?? feedback.type}`,
    feedback.procedure_code ? `Thủ tục: ${feedback.procedure_code}` : null,
    feedback.province ? `Tỉnh/thành: ${feedback.province}` : null,
    `Trích đoạn: ${excerpt}${feedback.content.length > 300 ? '…' : ''}`,
  ].filter((line): line is string => Boolean(line));
  await sendTelegramMessage(lines.join('\n'));
}
