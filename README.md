# Thủ tục dễ hiểu

Công cụ cộng đồng tra cứu thủ tục hành chính bằng **cây quyết định**, **danh sách giấy tờ cá nhân (tick trên trình duyệt)** và **tìm kiếm tiếng Việt không dấu**, kèm CMS quản trị đầy đủ (không cần build lại frontend để đổi nội dung).

> Công cụ cộng đồng hỗ trợ tra cứu tham khảo, không thuộc và không đại diện cho cơ quan nhà nước.

## Thành phần

| Thư mục | Mô tả |
|---|---|
| `thutuc-be/` | Node.js 22 + TypeScript + Hono (OpenAPI) + Drizzle ORM + PostgreSQL 16. Gồm REST API công khai, API quản trị, auth session + CSRF, publish/versioning/rollback, worker cron + Telegram bot + backup `pg_dump` + purge Cloudflare. |
| `thutuc-fe/` | Astro 5 (SSR, `@astrojs/node`) + React 19 islands + Tailwind CSS 4 + Be Vietnam Pro. Trang công khai + Admin UI `/quan-tri` (client-rendered, noindex, no-store). |
| `docs/taste/` | Bản vendor Taste Skill 2.6 (`SKILL.md`, `taste-copywriting-SKILL.md`, `writing.md`, `LICENSE`) — guide thiết kế & copywriting dùng cho UI. |
| `PLAN.md` | Kế hoạch tổng thể 12 mục / 8 phase — nguồn chân lý của dự án. |
| `DEPLOY.md` | Hướng dẫn triển khai production: VPS, Docker Compose 5 service, Cloudflare Tunnel + Cache + kiểm tra cache admin, backup/restore, checklist. |

## Giao diện

Phong cách “mực bút bi trên giấy trắng”: nền giấy lạnh `#eef1f5`, chữ mực navy `#101828`, màu nhấn xanh bút bi `#1d4ed8`, highlight vàng `#ffe27a`, dấu đỏ `#9a2a1f`; viền mực + bóng cứng kiểu bản in cho “tờ khai”, font Be Vietnam Pro (OFL). Responsive kiểm thử ở 360 / 390 / 768 / 1440px: tìm kiếm xếp dọc trên mobile, nút lựa chọn ≥ 44px, “Xem tờ khai” cuộn nhanh tới danh sách giấy tờ, menu quản trị cuộn ngang trên điện thoại.

## Tính năng chính

- **Tìm kiếm**: không dấu như có dấu (`đ/Đ → d`, NFD), gợi ý live (debounce, điều hướng phím), fallback tìm kiếm SSR `/tim-kiem?q=`.
- **Cây quyết định**: mỗi lựa chọn thêm giấy tờ vào “Tờ khai của bạn”; quay lại đúng giấy tờ, không trùng; checklist lưu localStorage theo `schema_version` + hash cây (cây đổi → cảnh báo làm lại).
- **Nội dung**: lưu ý thực tế, FAQ, căn cứ pháp lý, nguồn DVC, quan hệ thủ tục, lịch sử cập nhật, trang nội dung Markdown (HTML được làm sạch), cấu hình trang (hero, thông báo, disclaimer, lối tắt, liên hệ).
- **Góp ý**: rate limit 5/10 phút/IP, honeypot, không lưu IP; thông báo Telegram best-effort.
- **Quản trị**: 2 vai trò `ADMIN` / `EDITOR`; tạo/lưu nháp (optimistic lock `expected_updated_at`), bỏ nháp, xuất bản, ẩn/hiện, rollback tạo phiên bản mới, thêm nhanh lưu ý, quản lý snapshot từ nguồn DVC, danh mục, trang, cấu hình, người dùng, lịch sử thao tác (audit).
- **Worker**: cron kiểm tra thủ tục **Chủ nhật 03:00**; quét nguồn DVC (API → Playwright dự phòng → fixture dev), hash SHA-256, dedupe, DeepSeek đề xuất cây quyết định (validate + retry), snapshot `PENDING`; Telegram bot (`/check`, `/import`, `/pending`, `/note`, nút Duyệt/Bỏ qua); backup `pg_dump --format=custom | gzip` **02:00 hằng ngày**, giữ 7 bản, gửi Telegram.
- **CDN**: API `no-store`; HTML `/quan-tri` `no-store, private` + `X-Robots-Tag: noindex`; purge Cloudflare theo URL khi publish/ẩn-hiện/sửa thủ tục, purge toàn bộ khi sửa cấu hình/trang/danh mục.

## Chạy local (máy dev)

Yêu cầu: Node.js ≥ 22, pnpm 12.x, PostgreSQL 16 (Docker hoặc cài sẵn).

```bash
# 1) Cấu hình
cp .env.example .env
# Sửa DATABASE_URL host thành localhost nếu chạy Postgres trên host;
# PUBLIC_SITE_URL=http://localhost:4321, PUBLIC_API_URL=http://localhost:3000, BE_API_INTERNAL_URL=http://localhost:3000, NODE_ENV=development

# 2) Postgres (nếu dùng Docker)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres

# 3) Backend
cd thutuc-be
pnpm install
pnpm db:migrate
pnpm validate:seed
pnpm seed                 # dev: publish cả thủ tục chưa xác minh (có ghi chú dữ liệu mẫu)
pnpm admin:create --email admin@example.com --name "Quản trị viên" --role ADMIN --password "<mật-khẩu-≥12-ký-tự>"
pnpm dev                  # http://localhost:3000 (Swagger: /swagger, OpenAPI: /doc)

# 4) Worker (tuỳ chọn — cron, Telegram, backup)
pnpm worker:dev

# 5) Frontend (terminal khác)
cd thutuc-fe
pnpm install
pnpm dev                  # http://localhost:4321 — quản trị: /quan-tri
```

Ghi chú:

- `pnpm dev` của FE cần các biến `PUBLIC_SITE_URL`, `PUBLIC_API_URL`, `BE_API_INTERNAL_URL` (đọc từ `process.env` lúc chạy; có mặc định localhost).
- Bản build FE chạy bằng `HOST=0.0.0.0 pnpm start` (hoặc `set HOST=0.0.0.0` trên cmd) để điện thoại trong LAN mở được.
- Import nguồn DVC offline bằng fixture: `pnpm cli:import DEMO.001 --fixture --slug demo-001 --title "…" --category ho-tich` (fixture mẫu trong `tests/fixtures/dvc/`).
- `GET /swagger` liệt kê toàn bộ endpoint công khai + quản trị.

### Truy cập từ điện thoại qua LAN (cùng mạng Wi-Fi)

1. Chạy BE (`pnpm dev` trong `thutuc-be`, bind `0.0.0.0:3000`) và FE (`pnpm dev` trong `thutuc-fe` hoặc bản build với `HOST=0.0.0.0`, cổng `4321`). Cả hai mặc định đã lắng nghe trên mọi card mạng.
2. Xem IP LAN của máy tính và URL để mở:
   ```bash
   node scripts/lan-urls.mjs
   # Ví dụ: http://192.168.1.17:4321  |  Quản trị: http://192.168.1.17:4321/quan-tri
   ```
3. Mở URL đó trên điện thoại (cùng Wi-Fi). Không cần sửa `.env`: khi trang được mở qua IP LAN, island React tự gọi API tại `http://<IP-LAN>:3000`; ở chế độ dev (`NODE_ENV != production`) BE tự cho phép CORS/Origin từ các IP LAN của máy (`src/config/env.ts` → `getAllowedOrigins`). Ở production, `PUBLIC_API_URL=https://api.yourweb.vn` được giữ nguyên.
4. Nếu điện thoại không vào được: kiểm tra Windows Firewall đã cho `node.exe` nhận kết nối (máy này đã có rule sẵn) — nếu chưa, chạy PowerShell **Administrator**: `scripts/allow-lan-firewall.ps1`; đảm bảo router không bật “AP isolation” và điện thoại đúng mạng Wi-Fi.
5. Đăng nhập quản trị qua LAN dùng được trong dev (cookie host-only theo IP LAN, không `Domain`, không `Secure` khi `NODE_ENV=development`); production luôn dùng HTTPS + domain API riêng.

## Kiểm thử

```bash
# Backend — unit tests (không cần DB)
cd thutuc-be && pnpm typecheck && pnpm test

# Backend — integration tests (cần PostgreSQL; dùng DB test riêng, sẽ truncate dữ liệu)
# Tạo DB thutuc_test trước, rồi:
RUN_DB_TESTS=1 TEST_DATABASE_URL=postgresql://thutuc:<pw>@localhost:5432/thutuc_test \
  node --import tsx --test --test-concurrency=1 tests/integration/admin.test.ts tests/integration/worker.test.ts

# Frontend
cd thutuc-fe && pnpm typecheck && pnpm build
```

Bộ kiểm thử bao phủ: chuẩn hóa tìm kiếm tiếng Việt, schema + đồ thị cây quyết định (cycle, orphan, depth, steps), markdown an toàn, seed validation, DeepSeek retry/validate, hash/raw payload, auth (Argon2id, session, CSRF, rate limit), RBAC, optimistic lock 409, publish/rollback/visibility/note, snapshot duyệt–bỏ qua–stale, đổi mật khẩu thu hồi session, worker (NO_CHANGE/SKIPPED_DUPLICATE/CHANGED/FAILED, CRITICAL warning, import), backup + xoay vòng.

Kiểm thử giao diện (Taste Skill) được thực hiện bằng Chrome thật ở 1440px và 390px: tương phản màu, bàn phím, reduced-motion, modal, checklist localStorage, luồng quản trị; ảnh chụp lưu trong `.taste-skill/look/` (không commit).

## Dữ liệu mẫu & nguồn DVC

10 thủ tục trong seed (`src/seed/procedures/`) được biên soạn từ quy định phổ biến nhưng **chưa đối chiếu trực tiếp trang DVC** (API DVC bị WAF chặn từ mạng phát triển): mã tạm `UNVERIFIED-01..10`, `verified = false`, `last_verified_at = null`, có ghi chú “Dữ liệu mẫu”. Ở production, seed **không publish** các thủ tục này (`is_published = false`) cho tới khi quản trị viên đối chiếu nguồn, cập nhật mã thủ tục thật và xuất bản.

## Bảo mật

- Mật khẩu admin băm Argon2id (`@node-rs/argon2`), tối thiểu 12 ký tự, không có mật khẩu mặc định.
- Session 12 giờ, cookie `HttpOnly; SameSite=Lax; Secure` (production), **host-only trên domain API** (không set `Domain`), CSRF token kiểm tra với mọi request ghi, kiểm tra `Origin`.
- Rate limit login (10 lần/10 phút/IP) và góp ý (5 lần/10 phút/IP) trong RAM; không lưu IP.
- XSS: React escape mặc định; Markdown render theo escape-first + whitelist link; cây quyết định validate strict schema.
- Audit log mọi thao tác quản trị; không lộ `password_hash`; không commit `.env`.

## Giấy phép & ghi công

- Font **Be Vietnam Pro**: SIL Open Font License 1.1 — bản license lưu tại `thutuc-fe/public/fonts/BeVietnamPro-OFL.txt`.
- **Taste Skill 2.6** (Leonxlnx): MIT — bản vendor trong `docs/taste/` kèm `LICENSE` gốc.
