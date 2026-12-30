import fs from 'node:fs';
import path from 'node:path';
import { rawPayloadSchema, type RawPayload } from '../schemas/content.js';
import { validateRawPayloadCompleteness } from './hash.js';

export class ScraperError extends Error {
  constructor(
    message: string,
    public readonly httpStatus?: number,
  ) {
    super(message);
    this.name = 'ScraperError';
  }
}

export interface ScrapeResult {
  payload: RawPayload;
  httpStatus: number;
  source: 'fixture' | 'api' | 'playwright';
}

export interface ScrapeOptions {
  fixtureDir?: string;
  allowPlaywright?: boolean;
  timeoutMs?: number;
}

const DEFAULT_USER_AGENT = 'ThutucCommunityBot/1.0 (tra cuu thu tuc hanh chinh; lien he: xem cau hinh PUBLIC_SITE_URL)';

function ensureComplete(payload: RawPayload, httpStatus?: number): RawPayload {
  const issues = validateRawPayloadCompleteness(payload);
  if (issues.length > 0) {
    throw new ScraperError(`Dữ liệu nguồn DVC thiếu trường: ${issues.map((i) => i.path).join(', ')}`, httpStatus);
  }
  return payload;
}

export function parseFixtureFile(filePath: string): RawPayload {
  if (!fs.existsSync(filePath)) {
    throw new ScraperError(`Không tìm thấy file fixture: ${filePath}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ScraperError(`File fixture không phải JSON hợp lệ (${filePath}): ${error instanceof Error ? error.message : String(error)}`);
  }
  const candidate = (json as { raw_payload?: unknown })?.raw_payload ?? json;
  const parsed = rawPayloadSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ScraperError(`File fixture thiếu trường dữ liệu (${filePath}): ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  }
  return ensureComplete(parsed.data);
}

function textFrom(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map((item) => textFrom(item)).filter((item) => item.trim() !== '').join('\n');
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['ten', 'name', 'title', 'noiDung', 'content', 'tenGiayTo', 'moTa', 'description', 'text', 'value']) {
      if (typeof record[key] === 'string') return record[key] as string;
    }
    return Object.values(record)
      .map((item) => textFrom(item))
      .filter((item) => item.trim() !== '')
      .join('\n');
  }
  return '';
}

function pickField(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    if (key in record && record[key] !== null && record[key] !== undefined) {
      const text = textFrom(record[key]).trim();
      if (text !== '') return text;
    }
  }
  return '';
}

/** Chuyển JSON thủ tục của DVC (cấu trúc có thể thay đổi theo thời điểm) sang 5 trường text thô. */
export function mapDvcJsonToRawPayload(json: unknown): RawPayload {
  const root = (json && typeof json === 'object' && 'data' in (json as Record<string, unknown>)
    ? (json as Record<string, unknown>).data
    : json) as unknown;
  const record = (Array.isArray(root) ? root[0] : root) as Record<string, unknown> | undefined;
  if (!record || typeof record !== 'object') {
    throw new ScraperError('Dữ liệu DVC không đúng định dạng (không tìm thấy đối tượng thủ tục)');
  }
  return {
    legal_basis: pickField(record, ['legalBasis', 'canCuPhapLy', 'legal_basis', 'coSoPhapLy', 'legalDocuments']),
    documents_raw: pickField(record, ['documents', 'thanhPhanHoSo', 'documents_raw', 'hoSo', 'components']),
    steps_raw: pickField(record, ['steps', 'trinhTuThucHien', 'steps_raw', 'cachThucThucHien', 'process']),
    fees_raw: pickField(record, ['fees', 'lePhi', 'phiLePhi', 'fees_raw', 'fee', 'costs']),
    processing_time_raw: pickField(record, ['processingTime', 'thoiHanGiaiQuyet', 'processing_time_raw', 'timeLimit', 'duration']),
  };
}

const DVC_API_URL = process.env.DVC_API_URL ?? 'https://dichvucong.gov.vn/api/v1';
const DVC_WEB_URL = process.env.DVC_WEB_URL ?? 'https://dichvucong.gov.vn';

async function fetchViaApi(code: string, timeoutMs: number): Promise<ScrapeResult> {
  const url = `${DVC_API_URL.replace(/\/+$/, '')}/thu-tuc-hanh-chinh/${encodeURIComponent(code)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/json',
        'User-Agent': DEFAULT_USER_AGENT,
      },
    });
  } catch (error) {
    throw new ScraperError(`Không gọi được API DVC: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    throw new ScraperError(`API DVC trả về HTTP ${response.status}`, response.status);
  }
  const text = await response.text();
  if (text.trim().startsWith('<')) {
    throw new ScraperError('API DVC trả về HTML thay vì JSON (có thể bị chặn)', response.status);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ScraperError('API DVC trả về JSON không hợp lệ', response.status);
  }
  const payload = ensureComplete(mapDvcJsonToRawPayload(json), response.status);
  return { payload, httpStatus: response.status, source: 'api' };
}

async function fetchViaPlaywright(code: string, timeoutMs: number): Promise<ScrapeResult> {
  let chromium: typeof import('playwright').chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (error) {
    throw new ScraperError(`Không nạp được Playwright: ${error instanceof Error ? error.message : String(error)}`);
  }
  const url = `${DVC_WEB_URL.replace(/\/+$/, '')}/thu-tuc-hanh-chinh/${encodeURIComponent(code)}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ userAgent: DEFAULT_USER_AGENT });
    const page = await context.newPage();
    await page.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (['image', 'font', 'media', 'stylesheet'].includes(type)) return route.abort();
      return route.continue();
    });
    const response = await page.goto(url, { timeout: timeoutMs, waitUntil: 'domcontentloaded' });
    if (!response || !response.ok()) {
      throw new ScraperError(`Trang DVC trả về HTTP ${response?.status() ?? 'không xác định'}`, response?.status());
    }
    await page.waitForTimeout(2000);
    const sections = await page.evaluate(() => {
      const doc = (globalThis as unknown as { document: { body?: { innerText?: string } } }).document;
      const bodyText = doc.body?.innerText ?? '';
      const grab = (labels: string[]): string => {
        for (const label of labels) {
          const regex = new RegExp(label + '[^\\n]*\\n([\\s\\S]{0,4000}?)(?=\\n(?:Căn cứ pháp lý|Thành phần hồ sơ|Trình tự thực hiện|Phí, lệ phí|Thời hạn giải quyết|Cơ quan thực hiện|Kết quả thực hiện)\\b|$)', 'i');
          const match = regex.exec(bodyText);
          if (match && match[1] && match[1].trim() !== '') return match[1].trim();
        }
        return '';
      };
      return {
        legal_basis: grab(['Căn cứ pháp lý']),
        documents_raw: grab(['Thành phần hồ sơ']),
        steps_raw: grab(['Trình tự thực hiện']),
        fees_raw: grab(['Phí, lệ phí', 'Lệ phí']),
        processing_time_raw: grab(['Thời hạn giải quyết']),
      };
    });
    const payload = ensureComplete(sections, response.status());
    return { payload, httpStatus: response.status(), source: 'playwright' };
  } finally {
    await browser.close();
  }
}

export async function fetchRawPayload(code: string, options: ScrapeOptions = {}): Promise<ScrapeResult> {
  const fixtureDir = options.fixtureDir ?? process.env.SCRAPER_FIXTURE_DIR;
  const timeoutMs = options.timeoutMs ?? 30_000;

  if (fixtureDir && fixtureDir.trim() !== '') {
    const payload = parseFixtureFile(path.resolve(fixtureDir, `${code}.json`));
    return { payload, httpStatus: 200, source: 'fixture' };
  }

  try {
    return await fetchViaApi(code, timeoutMs);
  } catch (apiError) {
    if (options.allowPlaywright === false) throw apiError;
    try {
      return await fetchViaPlaywright(code, timeoutMs);
    } catch (playwrightError) {
      const apiMessage = apiError instanceof Error ? apiError.message : String(apiError);
      const pwMessage = playwrightError instanceof Error ? playwrightError.message : String(playwrightError);
      throw new ScraperError(`Không lấy được dữ liệu DVC. API: ${apiMessage}. Playwright: ${pwMessage}`);
    }
  }
}

/** Tạo RawPayload mẫu dùng cho fixture/test offline (không dùng cho dữ liệu production). */
export function loadFixtureTree(treeFile: string): unknown {
  if (!fs.existsSync(treeFile)) {
    throw new ScraperError(`Không tìm thấy file tree fixture: ${treeFile}`);
  }
  return JSON.parse(fs.readFileSync(treeFile, 'utf8'));
}
