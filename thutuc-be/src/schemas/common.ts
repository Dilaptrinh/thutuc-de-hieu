import { z } from 'zod';

export interface ValidationIssue {
  path: string;
  message: string;
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export const httpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isHttpUrl, 'URL phải là địa chỉ http:// hoặc https:// hợp lệ');

export const isoTimestampSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Thời điểm phải là chuỗi ISO 8601 hợp lệ');

export function formatPath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return '(root)';
  let out = '';
  for (const segment of path) {
    if (typeof segment === 'number') {
      out += `[${segment}]`;
    } else if (typeof segment === 'string') {
      if (out === '') out = segment;
      else if (/^[A-Za-z_$][\w$-]*$/.test(segment)) out += `.${segment}`;
      else out += `[${JSON.stringify(segment)}]`;
    } else {
      out += `[${String(segment)}]`;
    }
  }
  return out;
}

export function formatZodIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: formatPath(issue.path),
    message: issue.message,
  }));
}

export function formatUnknownIssues(error: unknown): ValidationIssue[] {
  if (error instanceof z.ZodError) return formatZodIssues(error);
  return [{ path: '(root)', message: error instanceof Error ? error.message : 'Dữ liệu không hợp lệ' }];
}
