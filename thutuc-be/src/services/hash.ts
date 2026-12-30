import { createHash } from 'node:crypto';
import type { RawPayload } from '../schemas/content.js';
import type { ValidationIssue } from '../schemas/common.js';

export const RAW_FIELDS = ['legal_basis', 'documents_raw', 'steps_raw', 'fees_raw', 'processing_time_raw'] as const;

export function normalizeRawField(value: string): string {
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function canonicalizeRawPayload(raw: RawPayload): string {
  const ordered = RAW_FIELDS.map((field) => [field, normalizeRawField(raw[field])] as const);
  return JSON.stringify(ordered);
}

export function computeRawHash(raw: RawPayload): string {
  return createHash('sha256').update(canonicalizeRawPayload(raw), 'utf8').digest('hex');
}

export function validateRawPayloadCompleteness(raw: RawPayload): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const field of RAW_FIELDS) {
    if (normalizeRawField(raw[field]).length === 0) {
      issues.push({ path: field, message: `Thiếu trường bắt buộc "${field}" từ nguồn DVC` });
    }
  }
  return issues;
}

export function isRawPayloadComplete(raw: RawPayload): boolean {
  return validateRawPayloadCompleteness(raw).length === 0;
}
