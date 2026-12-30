import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SEED_PROCEDURES } from '../seed/procedures/index.js';
import { summarizeSeed, validateSeedData } from '../seed/validate.js';

const isMain = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url : false;

if (isMain) {
  const issues = validateSeedData();
  const summary = summarizeSeed();
  if (issues.length > 0) {
    console.error(`[validate:seed] THẤT BẠI — ${issues.length} lỗi:`);
    for (const issue of issues) console.error(`- ${issue.path}: ${issue.message}`);
    process.exitCode = 1;
  } else {
    console.log(
      `[validate:seed] HỢP LỆ — ${summary.total} thủ tục (${summary.verified} đã xác minh, ${summary.unverified} chưa xác minh), cây quyết định + quan hệ + cài đặt + trang nội dung đều đạt.`,
    );
    const unverified = SEED_PROCEDURES.filter((p) => !p.verified).map((p) => `${p.slug} (${p.code})`);
    if (unverified.length > 0) {
      console.warn(
        `[validate:seed] Lưu ý: ${unverified.length} thủ tục chưa xác minh DVC sẽ không được publish ở production (is_published=false):`,
      );
      for (const item of unverified) console.warn(`  - ${item}`);
    }
  }
}
