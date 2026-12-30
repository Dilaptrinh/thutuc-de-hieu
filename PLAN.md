# MASTER PLAN: WEB TRA CỨU THỦ TỤC HÀNH CHÍNH BÌNH DÂN HÓA

> Bản đã chốt (đã sửa 4 lỗi kỹ thuật + tinh gọn Admin UI theo góp ý): 10 thủ tục MVP, 13 bảng DB, Admin CMS thay đổi nội dung động không build lại FE, 2 vai trò, workflow rõ ràng, Frontend theo Taste Skill 2.6. (Đã bỏ in/print checklist.)

## 1. Tổng quan & Ràng buộc Kiến trúc (Bắt buộc tuân thủ)

Chuyển hóa văn bản thủ tục hành chính từ Cổng Dịch vụ công Quốc gia (`dichvucong.gov.vn`) thành **Cây quyết định tương tác** + **Checklist hồ sơ cá nhân hóa** + **trang quản trị nội dung động**.

### Nguyên tắc bất di bất dịch

1. **Tách biệt FE/BE:** 2 codebase `thutuc-be`, `thutuc-fe`. FE không cài ORM/DB driver, không nối Database; mọi dữ liệu đi qua REST API của BE.
2. **SSR cho SEO + React Island cho tương tác:** Astro 5 SSR render HTML công khai; React dùng cho Cây quyết định, Checklist, LiveSearch, Feedback và toàn bộ Admin UI (client-rendered, không chứa dữ liệu nhạy cảm trong HTML shell).
3. **Không bình luận công khai, không tài khoản cho người dân, không upload giấy tờ, không nộp hồ sơ hộ, không thanh toán, không lưu PII.** Tài khoản chỉ dành cho nội bộ quản trị.
4. **Không lưu IP người dùng.** Rate limit chỉ giữ IP tạm trong RAM (không DB/log); `user_feedbacks` không có cột IP; feedback Telegram chỉ gồm ID + trích đoạn ≤300 ký tự; form cảnh báo “Không nhập thông tin cá nhân”.
5. **Pháp lý:** chỉ crawl 10 thủ tục whitelist ở mục 5, tối đa 1 lần/tuần, delay 5–10 giây/request, không bypass bảo mật; không dùng quốc huy/quốc kỳ/con dấu giả; không bịa mã thủ tục/điều kiện/phí/thời hạn. Mọi trang thủ tục có link nguồn DVC, ngày đối chiếu, disclaimer: *“Công cụ cộng đồng hỗ trợ tra cứu tham khảo, không thuộc và không đại diện cho cơ quan nhà nước”*.
6. **Không làm in ấn/print checklist.** Checklist chỉ tương tác trên web + lưu `localStorage`.
7. **Nội dung động:** mọi chữ/nội dung nghiệp vụ (hero, banner, disclaimer, footer, danh mục, trang tĩnh, thủ tục, cây, lưu ý, FAQ, quan hệ, nguồn, ngày) nằm ở DB/API; FE chỉ chứa layout/component. Đổi nội dung **không sửa FE, không build/restart lại**.

## 2. Tech Stack đã chốt

| Tầng | Công nghệ | Chi tiết |
| --- | --- | --- |
| **Runtime** | Node.js 22 LTS + TypeScript + `pnpm` | `strict: true`; `tsx` cho CLI/test. |
| **Backend** | **Hono** (`@hono/zod-openapi`) + `argon2` | REST API + OpenAPI `/doc`/`/swagger`; session admin cookie HttpOnly + CSRF + RBAC; `server.ts` không import tĩnh Playwright. |
| **Database** | **PostgreSQL 16** + **Drizzle ORM** | JSONB cho cây/notes/FAQ/relations/payload + bảng quan hệ; `pg_trgm`; `unaccent` bật theo stack nhưng normalize tìm kiếm thống nhất ở JS (mục 6.2). |
| **Worker** | Chung codebase `thutuc-be` (entrypoint riêng) | `node-cron`, Playwright (dynamic import), DeepSeek API (OpenAI SDK), grammY, `pg_dump`, poll `worker_jobs`. |
| **Frontend** | **Astro 5 (SSR)** + **React 19** + **Tailwind CSS** + **Taste Skill 2.6** | Adapter `@astrojs/node`; public SSR + admin client UI `/quan-tri`; tuân thủ `https://github.com/Leonxlnx/taste-skill` (mục 7). |
| **Kiểm thử** | `node:test` + `tsx` + fixture HTML + browser check | Test graph/hash/search/versioning/auth; browser check desktop/mobile (Taste Skill `look.mjs` hoặc Playwright). |
| **Deploy** | **Docker Compose** + **Cloudflare** | Production 5 container: `postgres`, `be-api`, `be-worker`, `fe-web`, `cloudflared`; không mở port 80/443 trên VPS. |

## 3. Cấu trúc thư mục dự án

```text
thutuc-platform/
├── PLAN.md
├── docker-compose.yml              # Dev: postgres; Production: 5 service
├── .env.example
├── .gitignore
├── docs/taste/                     # Vendor sẵn SKILL.md + taste-copywriting SKILL.md (+ license) để agent đọc local, không cần mạng
├── thutuc-be/
│   ├── Dockerfile                  # target api (không Playwright) + target worker
│   ├── package.json
│   ├── drizzle.config.ts
│   ├── src/
│   │   ├── config/env.ts           # env lõi bắt buộc + env tích hợp validate theo dịch vụ
│   │   ├── constants/categories.ts
│   │   ├── utils/search.ts         # normalizeSearch (đ→d, NFD, lowercase) + buildSearchText
│   │   ├── db/
│   │   │   ├── index.ts
│   │   │   ├── schema.ts           # 13 bảng + index/CHECK/FK
│   │   │   ├── migrate.ts          # pg_advisory_lock
│   │   │   └── migrations/
│   │   ├── schemas/
│   │   │   ├── decision-tree.ts    # schema + validateDecisionTreeGraph
│   │   │   ├── content.ts          # settings, FAQ, content page, relations, draft validation
│   │   │   └── api.ts              # public + admin OpenAPI schemas
│   │   ├── services/
│   │   │   ├── scraper.ts          # DVC API ưu tiên / Playwright dự phòng / fixture mode
│   │   │   ├── hash.ts             # canonical 5 trường + SHA-256
│   │   │   ├── deepseek.ts         # JSON mode + Zod/graph retry, lưu model/prompt_version
│   │   │   ├── cloudflare.ts       # purgeByUrls / purgeEverything
│   │   │   ├── auth.ts             # argon2id, session, CSRF, RBAC middleware
│   │   │   ├── publish.ts          # transaction: draft/publish/rollback/note/snapshot + audit
│   │   │   └── telegram.ts         # duyệt, feedback, /check /import /pending /note
│   │   ├── jobs/
│   │   │   ├── check.ts            # pipeline kiểm tra + check_logs
│   │   │   ├── processor.ts        # poll worker_jobs
│   │   │   └── backup.ts           # pg_dump .gz + retention + Telegram backup
│   │   ├── routes/
│   │   │   ├── public.ts / health.ts
│   │   │   └── admin/              # auth, dashboard, categories, procedures, snapshots, feedback, settings, pages, users, audit, jobs
│   │   ├── cli/
│   │   │   ├── import.ts           # cli:import <code> [--fixture]
│   │   │   ├── validate-seed.ts
│   │   │   └── create-admin.ts     # tạo/reset admin, không mật khẩu mặc định
│   │   ├── seed/
│   │   │   ├── index.ts            # idempotent: categories, settings, pages, 10 procedures, versions, relations
│   │   │   └── procedures/*.ts
│   │   ├── server.ts               # migrate rồi listen port 3000
│   │   └── worker.ts               # cron + bot + job poller + backup
│   └── tests/
└── thutuc-fe/
    ├── Dockerfile
    ├── package.json                # KHÔNG có pg/drizzle/ORM
    ├── astro.config.mjs
    └── src/
        ├── styles/global.css       # design tokens, base, admin forms
        ├── lib/
        │   ├── api-client.ts       # server: BE_API_INTERNAL_URL; client: base URL từ props
        │   ├── server-env.ts       # PUBLIC_SITE_URL/PUBLIC_API_URL runtime
        │   └── format.ts
        ├── layouts/
        │   ├── BaseLayout.astro
        │   └── AdminLayout.astro   # noindex, nav quản trị, role-aware
        ├── pages/
        │   ├── index.astro
        │   ├── thu-tuc/[slug].astro
        │   ├── danh-muc/[slug].astro
        │   ├── tim-kiem.astro
        │   ├── cap-nhat.astro
        │   ├── trang/[slug].astro
        │   ├── 404.astro, 503.astro
        │   ├── sitemap.xml.ts, robots.txt.ts
        │   └── quan-tri/           # dang-nhap, index, thu-tuc, thu-tuc/[code], cho-duyet, gop-y, cap-nhat, danh-muc, trang, cau-hinh, nguoi-dung, lich-su
        └── components/
            ├── astro/ProcedureRow.astro
            ├── react/
            │   ├── DecisionTree.tsx, Checklist.tsx, LiveSearch.tsx, FeedbackModal.tsx
            │   └── admin/          # AdminApp (auth guard client), TreeJsonEditor (documents_pool form + JSON), ProcedureEditor, SnapshotReview, SettingsForm, PageEditor, DataTable, ConfirmDialog...
```

## 4. Workflow nội dung động (cốt lõi — không sửa FE/build lại)

**Nguyên tắc:** FE chỉ render + gọi API. Mọi nội dung công khai đọc từ DB qua API; Admin publish → purge Cloudflare → SSR lần sau trả HTML mới. **Không build/restart FE** khi đổi nội dung. Admin UI là **client-rendered** tại `/quan-tri` (shell không chứa dữ liệu nhạy cảm); mọi phân quyền kiểm tra ở BE.

### 4.1. Luồng A — Admin sửa nội dung thủ công

1. Admin mở `/quan-tri/dang-nhap`, đăng nhập (email + mật khẩu argon2id). BE tạo session, set cookie **host-only trên API domain** (`HttpOnly; Secure; SameSite=Lax; Path=/`; không đặt Domain cha), trả user + role + CSRF token.
2. Vào `/quan-tri/thu-tuc` → chọn thủ tục → **“Tạo bản nháp”** nếu chưa có draft. Draft nằm ở `procedure_versions.status = DRAFT` (duy nhất 1 draft/thủ tục), tách hoàn toàn khỏi bản public.
3. Sửa trong draft: `title`, `summary`, `category`, `source_url`, `keywords`, `legal_basis`, `decision_tree`, `practical_notes`, `faqs`, `relations` (mọi trường công bố đều nằm trong version). Editor gồm form metadata + form `documents_pool` + **JSON editor cho `decision_tree`** (parse/format/validate realtime, lỗi theo path) + preview; **không có trình kéo-thả DAG**. Lưu draft dùng optimistic lock bằng trường `expected_updated_at` (ISO timestamp) trong JSON body (`null` khi tạo draft đầu tiên); lệch → 409 kèm `updated_at` hiện tại (không dùng header `If-Match` với timestamp trần).
4. **“Xem trước”** trong `/quan-tri` bằng chính component `DecisionTree`/`Checklist` với dữ liệu draft (gồm cả relations draft); không có URL public cho draft; admin `noindex`, `no-store`.
5. ADMIN bấm **“Xuất bản”** (`services/publish.ts`, transaction, khoá procedure + draft):
   * Validate toàn bộ draft: metadata, category tồn tại/active, URL hợp lệ, `DecisionTreeSchema` + graph, FAQ/notes/relations (target code tồn tại, không self).
   * **Nếu draft gắn `source_snapshot_id`:** yêu cầu snapshot `status IN ('PENDING','DRAFTING')` và **`snapshot.base_raw_hash === procedures.current_raw_hash`** (không so `snapshot.raw_hash` với `current_raw_hash`!). Khác → 409 “nguồn đã có bản mới hơn, hãy tạo lại từ snapshot mới”.
   * Archive version PUBLISHED cũ; draft → PUBLISHED (`published_at=now`); tạo version mới nếu cần cho publish trực tiếp; copy **toàn bộ** trường `title, summary, category, source_url, keywords, decision_tree, legal_basis, practical_notes, faqs` sang `procedures`; thay toàn bộ `procedure_relations` của `from_procedure_code = code` bằng `relations` trong version; rebuild `search_text`; cập nhật `published_version_id`, `last_verified_at=now`.
   * **Nếu publish từ snapshot:** cập nhật `procedures.current_raw_hash = snapshot.raw_hash`, `is_outdated_warning = false`; snapshot → `APPROVED`; `reviewed_at=now`. **Nếu publish draft không gắn snapshot:** giữ nguyên `current_raw_hash` và `is_outdated_warning` (warning chỉ được xử lý khi snapshot liên quan được publish/bỏ qua); `last_verified_at` vẫn cập nhật.
   * Ghi `admin_actions`; commit.
6. Sau commit: purge `/`, `/thu-tuc/<slug>`, `/danh-muc/<category>` (và category cũ nếu đổi), `/cap-nhat`, `/sitemap.xml`; lỗi purge chỉ log, không rollback DB.

**Thao tác khác:**
* **Bỏ nháp:** xoá draft; nếu draft gắn snapshot `DRAFTING` → snapshot trở lại `PENDING`; ghi audit.
* **Rollback:** tạo version PUBLISHED mới copy toàn bộ nội dung từ version đích (gồm category, source_url, keywords, relations, faqs, notes, tree), thay `procedure_relations`, rebuild `search_text`, cập nhật `procedures`, archive bản hiện tại, audit, purge (gồm category cũ/mới).
* **Ẩn/hiện thủ tục:** đổi `is_published` (chỉ khi có PUBLISHED version hợp lệ), audit, purge URL liên quan.
* **Sửa nhanh practical note:** tạo version PUBLISHED mới cùng nội dung hiện tại + notes mới (dùng `publish.ts`), audit, purge slug.
* **Danh mục / trang nội dung / cài đặt site:** lưu trực tiếp (ADMIN), validate Zod, audit, `purgeEverything()` vì ảnh hưởng header/footer/home/sitemap; xoá trang = soft (`is_published=false`).
* **Slug thủ tục bất biến sau khi tạo** (tránh 404/SEO; đổi slug = tạo thủ tục mới, ngoài MVP).
* **Relations:** lưu trong draft/version (`relations` JSONB); chỉ ghi vào bảng `procedure_relations` khi publish/rollback; public đọc bảng và chỉ hiển thị target đang published. Preview admin hiển thị relations draft (kể cả target chưa publish, có nhãn).

### 4.2. Luồng B — Crawler phát hiện thay đổi

1. Cron/worker crawl whitelist → hash → nếu khác `current_raw_hash` → DeepSeek → validate graph → tạo snapshot `PENDING` lưu **`base_raw_hash = procedures.current_raw_hash` tại thời điểm crawl** + `raw_hash` (hash mới) → Telegram. `CRITICAL` bật warning + purge ngay `/thu-tuc/<slug>`.
2. Admin xử lý:
   * **Telegram:** `[Duyệt & Xuất bản]` chỉ với snapshot `PENDING`, kiểm tra `base_raw_hash === current_raw_hash`; publish trực tiếp qua `publish.ts` (cập nhật `current_raw_hash = snapshot.raw_hash`, tắt warning, snapshot APPROVED, purge). Nếu snapshot `DRAFTING` → từ chối (đang có draft trong admin). `[Bỏ qua]`: `PENDING → IGNORED`; nếu warning đang bật thì tắt + purge slug.
   * **Admin UI `/quan-tri/cho-duyet`:** xem diff, raw payload, preview proposed tree. “Dùng đề xuất này” → tạo draft từ proposed_tree + metadata hiện tại, snapshot `PENDING → DRAFTING` (nếu đã có draft khác → yêu cầu xác nhận replace, hoặc 409); sửa → preview → publish (snapshot → APPROVED, cập nhật hash + tắt warning); discard draft → snapshot về `PENDING`; ignore chỉ cho snapshot `PENDING` (muốn bỏ qua `DRAFTING` phải discard draft trước).
3. Publish xong → purge → public cập nhật, không build FE.

### 4.3. Kiểm tra nóng & import

* Admin bấm “Kiểm tra nguồn”/“Import thủ tục” → API chỉ enqueue `worker_jobs` (`CHECK_PROCEDURE`/`IMPORT_PROCEDURE`), trả job id; không chạy Playwright trong `be-api`.
* Worker poll `worker_jobs` (5–10 giây/lần, tuần tự, `FOR UPDATE SKIP LOCKED`), xử lý, ghi `procedure_check_logs`, cập nhật job `DONE/FAILED` + result/error; chống trùng job `QUEUED/RUNNING` cùng loại + mã; admin UI xem trạng thái/logs.
* **Thủ tục mới/import:** `IMPORT_PROCEDURE` crawl + DeepSeek + validate trước, chỉ tạo `procedures` khi hợp lệ; nếu lỗi trước khi có procedure thì ghi `worker_jobs.error` và `procedure_check_logs` (trigger `IMPORT`, status `FAILED`) — `procedure_check_logs.procedure_code` **không có FK** nên không vỡ ràng buộc; procedure mới tạo có `decision_tree = NULL`, `current_raw_hash = ''`, `is_published = false`, `published_version_id = NULL`.

### 4.4. Ranh giới “động” vs “cần build FE”

* **Động:** toàn bộ nội dung ở 4.1/4.2; categories; content pages; settings; FAQ; relations; feedback; ẩn/hiện; thứ tự; banner; disclaimer; shortcut home.
* **Cần build FE:** layout/component/design system/logic tương tác mới; thêm loại field mới (cần migration + UI). MVP không upload media (ảnh OG dùng asset tĩnh).

## 5. Phạm vi nội dung & Tính năng đã chốt

### 5.1. Danh mục 10 thủ tục MVP

Category hoạt động: `cu-tru`, `giao-thong`, `ho-tich`, `bao-hiem`, `tu-phap`, `xuat-nhap-canh`; `thue` (`is_active=false`) dự phòng.

| # | Slug | Tên hiển thị | Category | Nhánh quyết định cốt lõi (xác nhận theo nguồn DVC khi seed) |
| --- | --- | --- | --- | --- |
| 1 | `cap-doi-the-can-cuoc` | Cấp đổi thẻ Căn cước (làm lại CCCD) | cu-tru | Lý do: hết thời hạn / thay đổi thông tin nhân thân / hư hỏng / khác; kênh thực hiện; có thẻ cũ không |
| 2 | `cap-lai-the-can-cuoc` | Cấp lại thẻ Căn cước (mất thẻ) | cu-tru | Mất thẻ; kênh thực hiện; giấy tờ tùy thân thay thế |
| 3 | `cap-the-can-cuoc-lan-dau` | Cấp thẻ Căn cước lần đầu | cu-tru | Độ tuổi (từ đủ 14 / dưới 14); đã có giấy tờ tùy thân?; kênh thực hiện; nếu DVC tách dưới 14 tuổi thành mã riêng thì tách seed |
| 4 | `xac-nhan-thong-tin-cu-tru` | Xác nhận thông tin về cư trú | cu-tru | Nhu cầu xác nhận (phân loại theo nguồn); kênh online/trực tiếp; giấy tờ tùy thân |
| 5 | `doi-giay-phep-lai-xe` | Đổi giấy phép lái xe | giao-thong | Lý do (hết hạn / thay đổi thông tin / hư hỏng); loại GPLX; kênh thực hiện; giấy khám sức khỏe nếu nguồn yêu cầu |
| 6 | `cap-ho-chieu-pho-thong-online` | Cấp hộ chiếu phổ thông (online) | xuat-nhap-canh | Độ tuổi (từ 14 / dưới 14); cấp lần đầu / cấp lại / cấp đổi; có hộ chiếu cũ?; kênh thực hiện |
| 7 | `dang-ky-ket-hon` | Đăng ký kết hôn (trong nước) | ho-tich | Thẩm quyền theo nơi cư trú; tình trạng hôn nhân; kênh đăng ký nếu có; có yếu tố nước ngoài → không hỗ trợ MVP, chỉ dẫn nguồn DVC |
| 8 | `dang-ky-khai-sinh` | Đăng ký khai sinh (trong nước) | ho-tich | Cha mẹ đã kết hôn?; thẩm quyền; trong thời hạn đăng ký?; kênh thực hiện nếu có |
| 9 | `huong-tro-cap-that-nghiep` | Hưởng trợ cấp thất nghiệp | bao-hiem | Đã chấm dứt HĐLĐ?; thời gian đóng BHTN; còn trong thời hạn nộp hồ sơ?; kênh nộp |
| 10 | `cap-phieu-ly-lich-tu-phap-so-1` | Cấp Phiếu Lý lịch tư pháp số 1 | tu-phap | Đối tượng; kênh online/trực tiếp; có ủy quyền?; nơi nhận kết quả nếu có |

**Quy tắc nội dung:** `source_url` thật trên DVC, `legal_basis` cụ thể, `last_verified_at` trung thực; `code` lấy đúng từ DVC (không bịa); cây chỉ dùng dữ kiện có trong nguồn/văn bản dẫn chiếu; chưa chắc → kết quả “Cần kiểm tra tại nguồn DVC” kèm link. Seed dev ghi nhãn dữ liệu mẫu; production chỉ publish nội dung đã được duyệt/kiểm duyệt. Relations seed tối thiểu: `cap-doi-the-can-cuoc` ↔ `cap-lai-the-can-cuoc` (RELATED); `cap-the-can-cuoc-lan-dau` → `cap-doi-the-can-cuoc` (RELATED); `dang-ky-ket-hon` → `dang-ky-khai-sinh` (NEXT_STEP, note “thường làm tiếp theo, không phải điều kiện bắt buộc”); `doi-giay-phep-lai-xe` → `cap-doi-the-can-cuoc` (RELATED, note “cần giấy tờ tùy thân”).

### 5.2. Tính năng công khai (MVP)

* **Home:** giới thiệu ngắn + LiveSearch; shortcut tình huống (settings); nhóm thủ tục (API categories); mới cập nhật; disclaimer (settings).
* **Tìm kiếm:** không dấu/fuzzy, gợi ý debounce ~250ms, điều hướng bàn phím; `/tim-kiem?q=` fallback no-JS.
* **Danh mục `/danh-muc/<slug>` & cập nhật `/cap-nhat`:** SSR; danh sách dạng hàng `ProcedureRow`.
* **Chi tiết `/thu-tuc/<slug>`:** cây quyết định từng bước (tiến độ, quay lại, replay `answers[]`); kết quả: hồ sơ cần chuẩn bị, phí, thời gian, bước, nơi/cổng online; checklist lưu localStorage `code + schema_version + tree hash` (không in); practical notes; FAQ; thủ tục liên quan; lịch sử cập nhật; banner `is_outdated_warning`; nguồn + ngày + disclaimer.
* **Feedback modal:** OUTDATED/LOCAL_TIP/BUG, tỉnh/thành tùy chọn, nội dung 10..2000 ký tự, honeypot, cảnh báo không PII, trạng thái rõ ràng.
* **Trang nội dung `/trang/<slug>`:** Markdown sanitize (không HTML thô), do Admin quản trị.
* **SEO:** SSR meta, canonical, OpenGraph, JSON-LD `HowTo`; sitemap (thủ tục + danh mục + trang nội dung); robots disallow `/quan-tri`.

### 5.3. Admin CMS (tinh gọn, chuẩn, bắt buộc)

* **Phân quyền 2 vai trò:** `ADMIN` (toàn quyền: publish/rollback/visibility, snapshots approve/ignore, settings/pages/categories, users, note, feedback review, check/import) và `EDITOR` (tạo/sửa/bỏ draft, tạo draft từ snapshot, xem dashboard/feedback/check logs; **không** publish/rollback/visibility, **không** sửa trực tiếp settings/pages/categories/notes, không quản lý users, không approve/ignore snapshot). Không có `REVIEWER`.
* **Auth:** đăng nhập email/mật khẩu argon2id; session server-side (`admin_sessions`); cookie **host-only trên API domain** `thutuc_admin_session` (`HttpOnly; Secure ở prod; SameSite=Lax; Path=/`); CSRF token + kiểm tra `Origin`; rate limit login; đổi mật khẩu; logout thu hồi session; khoá user thu hồi session; tạo admin đầu tiên bằng `pnpm admin:create` (không mật khẩu mặc định, không đăng ký công khai). Admin UI là **client-rendered**; BE kiểm tra quyền ở mọi endpoint (không chỉ ẩn nút); `/admin/auth/me` trả `{user, role, csrf}`.
* **Admin UI `/quan-tri`:** đăng nhập; dashboard (snapshot chờ, feedback mới, lỗi check 7 ngày, job); thu-tuc list + editor (form metadata + form `documents_pool` + **JSON editor `decision_tree`** validate realtime + preview; tabs Lưu ý & FAQ / Quan hệ / Lịch sử; nút Lưu nháp, Bỏ nháp, Xem trước, Xuất bản/Ẩn-hiện/Rollback theo role); `/cho-duyet` (diff/raw/preview, Dùng đề xuất, Duyệt, Bỏ qua, mở nguồn); `/gop-y`; `/cap-nhat` (check logs, trigger check/import, job status); `/danh-muc`; `/trang`; `/cau-hinh`; `/nguoi-dung` + `/lich-su` (ADMIN); `Tai khoan` đổi mật khẩu. **Không làm trình kéo-thả/node graph editor; không upload media.**
* **Bảo mật:** `/quan-tri/*` shell `noindex`, `Cache-Control: private, no-store`; Cloudflare Bypass `/quan-tri*`; API admin `no-store`; không trả `password_hash`/token; audit login + thao tác; khuyến nghị Cloudflare Access cho `/quan-tri*` như lớp phụ (không thay auth app).

### 5.4. Không làm MVP / Roadmap

* **Không làm:** tài khoản người dân, lưu hồ sơ, upload giấy tờ, nộp hồ sơ hộ, thanh toán, bình luận công khai, chatbot tư vấn tự do, app/Zalo Mini App, đa ngôn ngữ, media library, đổi slug/redirect, email/SMTP, 2FA, visual DAG editor.
* **Sau MVP:** chia sẻ checklist URL, “đã xem gần đây” (localStorage), bộ tình huống nhiều thủ tục, lọc lưu ý theo tỉnh, so sánh 2 version công khai, xuất dữ liệu ẩn danh, PWA/offline, 2FA, visual TreeEditor kéo-thả, media upload.

## 6. Thiết kế Dữ liệu & Hợp đồng API

### 6.1. Database Schema (13 bảng — PostgreSQL 16 + Drizzle ORM)

Migration bật `CREATE EXTENSION IF NOT EXISTS unaccent;` và `pg_trgm`. Thứ tự tạo: `categories`, `admin_users`, `procedures`, `procedure_versions` (FK tạm hoãn), `procedure_snapshots`, `procedure_relations`, `procedure_check_logs`, `user_feedbacks`, `admin_sessions`, `admin_actions`, `site_settings`, `content_pages`, `worker_jobs`; ALTER thêm FK vòng sau.

1. **`categories`**: `slug` PK varchar(64), `name`, `description`, `sort_order` int default 0, `is_active` bool default true, `created_at`/`updated_at`. Seed 6 active + `thue` inactive.
2. **`admin_users`**: `id` bigserial PK, `email` varchar(255) unique (lowercase), `password_hash` text, `display_name`, `role` enum **`ADMIN | EDITOR`**, `is_active` bool default true, `last_login_at`, `created_at`, `updated_at`.
3. **`admin_sessions`**: `id` bigserial PK, `user_id` FK → `admin_users.id` ON DELETE CASCADE, `token_hash` varchar(64) unique (SHA-256 token cookie), `csrf_token` varchar(64), `expires_at`, `revoked_at` nullable, `created_at`, `last_seen_at`. Không lưu IP/UA.
4. **`procedures`**: `code` varchar(32) PK (mã DVC thật); `slug` varchar(255) unique not null (ASCII, bất biến); `category` varchar(64) FK → `categories.slug`; `title` text not null, `summary` text not null default `''`; `keywords` jsonb default `[]` (mảng chuỗi); `search_text` text not null (built in JS từ `title + keywords`, mục 6.2); `source_url`; `legal_basis` jsonb default `[]`; `decision_tree` jsonb **nullable** (chỉ bắt buộc khi publish); `practical_notes` jsonb default `[]`; `faqs` jsonb default `[]`; `current_raw_hash` varchar(64) not null **default `''`** (thủ tục mới tạo trước publish); `is_outdated_warning` bool default false; `is_published` bool default false; `published_version_id` bigint nullable FK → `procedure_versions.id`; `created_at`, `published_at`, `last_checked_at`, `last_verified_at`, `updated_at`. CHECK: `is_published = false OR (decision_tree IS NOT NULL AND published_version_id IS NOT NULL)`. Index: GIN `search_text gin_trgm_ops`; `(is_published, category)`; `(is_published, updated_at DESC)`.
5. **`procedure_versions`**: `id` bigserial PK; `procedure_code` FK; `version` int not null; `status` enum `DRAFT | PUBLISHED | ARCHIVED`; `source_snapshot_id` bigint nullable FK → `procedure_snapshots.id`; nội dung đầy đủ: **`title`, `summary`, `category`, `source_url`, `keywords`, `decision_tree` (nullable cho DRAFT, bắt buộc non-null khi PUBLISHED/ARCHIVED), `legal_basis`, `practical_notes`, `faqs`, `relations`** (jsonb default `[]`, mỗi phần tử `{to_procedure_code, relation_type, note, sort_order}`); `change_summary`; `created_by_admin_id` nullable FK; `published_at` nullable; `created_at`, `updated_at`. CHECK `(status = 'DRAFT' OR decision_tree IS NOT NULL)`; UNIQUE `(procedure_code, version)`; unique partial `(procedure_code) WHERE status='DRAFT'`; index `(procedure_code, status)`, `(status, published_at DESC)`.
6. **`procedure_relations`** (bản đã publish, public đọc): `id` bigserial PK; `from_procedure_code`, `to_procedure_code` FK; `relation_type` enum `RELATED | NEXT_STEP | PREREQUISITE | ALTERNATIVE`; `note`, `sort_order`; UNIQUE `(from, to, relation_type)`; CHECK `from <> to`. Ghi lại toàn bộ từ `version.relations` trong transaction publish/rollback.
7. **`procedure_snapshots`**: `id` bigserial PK; `procedure_code` FK; `base_raw_hash` varchar(64) not null (**`procedures.current_raw_hash` tại thời điểm crawl**); `raw_hash` varchar(64) not null (hash mới phát hiện); `raw_payload` jsonb (5 trường text); `proposed_tree` jsonb nullable; `ai_diff_summary`; `severity` enum `MINOR | CRITICAL`; `status` enum `PENDING | DRAFTING | APPROVED | IGNORED` default `PENDING`; `model`, `prompt_version`; `telegram_message_id` nullable; `created_at`, `reviewed_at`. Unique partial dedupe `(procedure_code, raw_hash) WHERE status IN ('PENDING','DRAFTING')`; index `(procedure_code, created_at DESC)`, `(status)`.
8. **`procedure_check_logs`**: `id` bigserial PK; `procedure_code` varchar(32) not null — **cố ý không có FK** để log được lần import/check thất bại khi thủ tục chưa tồn tại và giữ lịch sử; `checked_at`; `trigger` enum `CRON | MANUAL | IMPORT`; `status` enum `NO_CHANGE | CHANGED | FAILED | SKIPPED_DUPLICATE`; `raw_hash` nullable; `http_status` nullable; `error_message`; `duration_ms`. Index `(procedure_code, checked_at DESC)`.
9. **`user_feedbacks`**: `id` bigserial PK; `procedure_code` FK nullable; `type` enum `OUTDATED | LOCAL_TIP | BUG`; `province` varchar(64) nullable; `content` text CHECK 10..2000; `status` enum `NEW | REVIEWED` default `NEW`; `reviewed_at`, `reviewed_by_admin_id` nullable FK; `created_at`. Không có IP. Index `(status, created_at DESC)`.
10. **`admin_actions`**: `id` bigserial PK; `actor_admin_id` nullable FK; `source` enum `WEB | TELEGRAM | SYSTEM`; `action` enum `LOGIN | LOGOUT | DRAFT_SAVE | DRAFT_DISCARD | PUBLISH | ROLLBACK | VISIBILITY | SNAPSHOT_ACTION | FEEDBACK_REVIEW | CATEGORY_SAVE | PAGE_SAVE | PAGE_DELETE | SETTINGS_SAVE | USER_SAVE | PASSWORD_CHANGE | NOTE_ADD | JOB_ENQUEUE`; `entity_type`, `entity_id`; `payload` jsonb; `created_at`; index `(created_at DESC)`.
11. **`site_settings`**: `key` varchar(64) PK; `value` jsonb (Zod theo key); `updated_by_admin_id`; `updated_at`. Keys MVP: `site_name`, `tagline`, `hero`, `announcement`, `disclaimer`, `footer`, `home_shortcuts`, `contact`.
12. **`content_pages`**: `slug` varchar(64) PK; `title`; `body_md`; `meta_title`, `meta_description`; `show_in_footer` bool; `sort_order`; `is_published` bool; `updated_by_admin_id`; `created_at`, `updated_at`.
13. **`worker_jobs`**: `id` bigserial PK; `type` enum `CHECK_PROCEDURE | IMPORT_PROCEDURE`; `payload` jsonb (`{code, trigger?, requested_by_admin_id?}`); `status` enum `QUEUED | RUNNING | DONE | FAILED` default `QUEUED`; `result` jsonb nullable; `error` text nullable; `requested_by_admin_id` nullable FK; `created_at`, `started_at`, `finished_at`. Index `(status, created_at)`; chống trùng job `QUEUED/RUNNING` cùng `type + payload->>'code'`.

**Migration:** `src/db/migrate.ts` dùng `pg_advisory_lock`; `be-api` chạy migration trước khi listen; `be-worker` không chạy migration; dev `pnpm db:migrate`.

### 6.2. Chuẩn hóa tìm kiếm tiếng Việt & DecisionTreeSchema

* **`normalizeSearch(input)` (JS, dùng chung cho write + query):** lowercase → thay `đ`/`Đ` → `d` thủ công → `normalize('NFD')` + remove combining marks → gom khoảng trắng. **Không chỉ dựa vào NFD** vì NFD không đổi `đ`; không trộn logic normalize JS với `unaccent()` SQL. `buildSearchText(title, keywords) = normalizeSearch(title + ' ' + keywords.join(' '))`; query dùng đúng `normalizeSearch(q)`; Postgres chỉ dùng GIN trigram + ILIKE trên `search_text` đã normalize (escape `%`/`_`). Test bắt buộc: `"doi bang lai"` khớp `"Đổi giấy phép lái xe"`.
* **DecisionTreeSchema** (flat graph): `{ schema_version: 1, documents_pool: Record<doc_id,{plain_name,official_name,tip?,form_url?}>, start_node_id, nodes: Record<node_id, question|result> }`; question options `{label, add_docs: doc_id[], next_node_id}`; result `{summary, estimated_fee, processing_time, online_portal_url?, steps:[{order,title,detail}]}`.
* `validateDecisionTreeGraph` chạy khi seed, DeepSeek output, lưu draft, preview, publish, test: `add_docs`/`start_node_id`/`next_node_id` phải tồn tại; mọi node reachable; question ≥1 option; result không có option; `steps[].order` tăng dần; không cycle; độ sâu ≤50; DAG được phép; URL http(s) hợp lệ; `schema_version` invalidates localStorage.
* `faqs` mảng `{question, answer}` (tối đa ~10, text thuần); `practical_notes` mảng `{text}`; `relations` theo schema riêng validate target tồn tại, không self.

### 6.3. REST API công khai (`/api/v1/*`, `Cache-Control: no-store`)

* `GET /health` — liveness + DB check timeout ngắn; 200 `{status:"ok",db:"ok"}` hoặc 503.
* `GET /doc`, `GET /swagger` — OpenAPI 3.0.
* `GET /api/v1/settings` — chỉ public whitelist keys.
* `GET /api/v1/pages?footer=true` — danh sách trang published (sắp theo `sort_order`); trả `{items:[{slug,title,meta_title,meta_description,show_in_footer,sort_order,updated_at}]}`; `footer=true` lọc `show_in_footer`; dùng cho link footer động của `BaseLayout` và `sitemap.xml.ts`.
* `GET /api/v1/pages/:slug` — trang published (title, HTML sanitized, meta, `updated_at`); 404 nếu chưa publish.
* `GET /api/v1/categories` — `{items:[{slug,name,description,procedure_count}]}` (active, đếm published).
* `GET /api/v1/procedures?category=&limit=&offset=` — chỉ published; `{items,total,limit,offset}`; limit 1..50 default 20; item rút gọn.
* `GET /api/v1/procedures/:slug` — đầy đủ gồm `keywords`, `faqs`, `practical_notes`, `decision_tree`, `is_outdated_warning`, `published_version`, `last_checked_at`, `last_verified_at`, `recent_updates` (≤5), `related`; 404 nếu chưa publish.
* `GET /api/v1/updates?limit=` — limit 1..20; version PUBLISHED gần đây + procedure; chỉ published.
* `GET /api/v1/search?q=` — q 1..100; `normalizeSearch(q)`; escape `%`/`_`; xếp hạng `word_similarity`/`similarity` + ILIKE; chỉ published; ≤15; SQL parameterized.
* `POST /api/v1/feedback` — body `{procedure_code?, type, province?, content}`; validate; rate limit theo `CF-Connecting-IP` (dev fallback socket; không tin `X-Forwarded-For` tùy tiện), 5 req/10 phút/IP, lưu RAM, **không lưu IP**; insert DB trước → 201 `{id}` → Telegram best-effort (ID + trích đoạn ≤300 ký tự); 429 khi vượt.
* CORS: echo đúng `PUBLIC_SITE_URL` + `http://localhost:4321` (dev); methods `GET, POST, PUT, PATCH, DELETE, OPTIONS`; headers `Content-Type, X-CSRF-Token`; `Access-Control-Allow-Credentials: true` (cho admin client; public không gửi cookie). **FE và API phải cùng registrable domain** (vd `yourweb.vn` + `api.yourweb.vn`) để cookie `SameSite=Lax` hoạt động với fetch có credentials.

### 6.4. Admin API (`/api/v1/admin/*`, session + CSRF + RBAC, no-store)

* **Auth:** `POST /auth/login` (email/password; rate limit; set cookie host-only API; trả user + role + csrf; audit), `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`.
* **Dashboard:** `GET /dashboard`.
* **Categories (ADMIN):** `GET/POST /categories`, `PATCH /categories/:slug` (tên/mô tả/order/is_active; không đổi slug).
* **Procedures:**
  * `GET /procedures?q=&status=` (ADMIN/EDITOR); `POST /procedures` (tạo procedure + draft v1; ADMIN/EDITOR).
  * `GET /procedures/:code` (procedure + draft + published + versions); `GET /procedures/:code/preview` (dữ liệu draft).
  * `PUT /procedures/:code/draft` (body gồm draft đầy đủ các trường ở 6.1 + `expected_updated_at`; lệch → 409 kèm `updated_at` hiện tại; ADMIN/EDITOR); `DELETE /procedures/:code/draft` (ADMIN/EDITOR; snapshot DRAFTING → PENDING).
  * `POST /procedures/:code/publish` (`{change_summary}`; **ADMIN**; rule snapshot/base_raw_hash theo 4.1; version + relations + search_text + purge + audit); `POST /procedures/:code/rollback` (`{version_id, change_summary}`; ADMIN); `PATCH /procedures/:code/visibility` (`{is_published}`; ADMIN).
  * `GET /procedures/:code/versions`, `GET /procedures/:code/versions/:version`.
  * `POST /procedures/:code/check` (enqueue CHECK_PROCEDURE; trả job hoặc job đang chạy; ADMIN/EDITOR); `POST /procedures/import` (`{code}`; enqueue IMPORT_PROCEDURE; ADMIN/EDITOR); `GET /jobs`, `GET /jobs/:id`, `GET /check-logs` (ADMIN/EDITOR).
* **Snapshots:** `GET /snapshots?status=`, `GET /snapshots/:id` (ADMIN/EDITOR); `POST /snapshots/:id/to-draft` (ADMIN/EDITOR; PENDING→DRAFTING; nếu đã có draft → 409 trừ khi `{replace:true}`); `POST /snapshots/:id/approve` (ADMIN; chỉ PENDING; kiểm tra base_raw_hash; publish trực tiếp); `POST /snapshots/:id/ignore` (ADMIN; chỉ PENDING; nếu warning đang bật thì tắt + purge).
* **Feedback (ADMIN):** `GET /feedback?status=`, `PATCH /feedback/:id` (`{status:'REVIEWED'}`; ghi reviewer + audit).
* **Settings/Pages (ADMIN):** `GET/PUT /settings` (validate Zod; purgeEverything); `GET/POST /pages`, `GET/PATCH/DELETE /pages/:slug` (DELETE = soft unpublish; purgeEverything).
* **Users/Audit (ADMIN):** `GET/POST /users`, `PATCH /users/:id` (role ADMIN/EDITOR, is_active, reset password); `GET /audit?limit=&action=&actor=`.

**Auth/security:** token random 32 bytes, DB lưu SHA-256; session TTL 12h; logout/đổi mật khẩu/khoá user thu hồi session; CSRF token trong session, client gửi `X-CSRF-Token` cho POST/PUT/PATCH/DELETE, BE kiểm tra thêm `Origin`; cookie host-only trên API (không set Domain `.yourweb.vn`); `/quan-tri/*` là shell client-rendered, **không SSR dữ liệu admin**, không cần middleware auth; client gọi `/admin/auth/me` để guard + redirect; mọi quyền kiểm tra ở BE; lỗi login chung “Email hoặc mật khẩu không đúng”; không trả `password_hash`/token.

### 6.5. Cache & purge (Cloudflare)

* API `no-store`; Cloudflare Cache Rules: hostname API **Bypass**, `/quan-tri*` **Bypass**, HTML công khai `/thu-tuc/*` Eligible + `Cache-Control: public, s-maxage=3600, stale-while-revalidate=60`; `/`, `/danh-muc/*`, `/trang/*`, `/cap-nhat`, `/tim-kiem` public cache hợp lý.
* **Cookie/cache:** cookie admin host-only trên API nên trang public `yourweb.vn` không nhận cookie admin; public SSR không đọc session, không set cookie, không `Vary: Cookie`. Không cấu hình Cloudflare “Bypass cache on cookie” cho `/thu-tuc/*`. Khi test `cf-cache-status: HIT` vẫn nên mở **cửa sổ ẩn danh** để loại trừ cache trình duyệt/cookie khác (ghi vào `DEPLOY.md`).
* Purge: publish/rollback/visibility/publish note → `purgeByUrls(['/', '/thu-tuc/<slug>', '/danh-muc/<category>', '/cap-nhat', '/sitemap.xml', ...category cũ nếu đổi])`; bật/tắt warning → `/thu-tuc/<slug>`; settings/pages/categories → `purgeEverything()`; feedback không purge.
* `cloudflare.ts`: batch ≤30 URL; token quyền Cache Purge; 429/lỗi log + retry nhẹ; dev thiếu token → log “purge skipped”; lỗi purge không rollback DB.

## 7. Frontend theo Taste Skill 2.6 (bắt buộc)

Nguồn: `https://github.com/Leonxlnx/taste-skill` → `skills/taste-skill/SKILL.md` + `skills/taste-copywriting/SKILL.md`. **Vendor sẵn bản local trong repo** tại `docs/taste/SKILL.md` và `docs/taste/taste-copywriting-SKILL.md` (+ license/OFL note; tải ở Phase 1) để agent không phụ thuộc mạng; **Agent Phase 6 và Phase 8 phải đọc 2 file local này trước khi làm UI** (không chỉ đọc link GitHub).

### 7.1. Quy trình & tiêu chuẩn

* **Direction:** mở đầu nói rõ web làm gì + hành động tiếp theo trong 3 giây; một chủ thể/typography chiếm ưu thế; không hero marketing sáo rỗng.
* **Build:** mỗi mục trả lời câu hỏi bằng dữ liệu thật; điều khiển cạnh kết quả; mobile-first; không bịa số liệu/tính năng/thời hạn.
* **Finish:** chữ tiếng Việt thật, font đủ dấu; contrast, bàn phím, reduced motion; browser check (`look.mjs` hoặc Playwright) 1440px + 390px (thêm 360/768 nếu được); xem ảnh chụp full + thu nhỏ, sửa view yếu nhất; báo cáo kết quả.
* **Copywriting:** tiếng Việt phổ thông, động từ quen thuộc; nút 2–4 từ (“Chọn trường hợp”, “Gửi góp ý”, “Xem nguồn DVC”, “Đăng nhập”); lỗi nêu sai gì + cách sửa; không hứa hẹn/không bịa; luôn kèm nguồn DVC + ngày đối chiếu.
* **Cấm AI slop:** gradient tím/neon, glassmorphism, blob mờ, emoji icon, eyebrow uppercase mono, 3 card giống hệt nhau, thống kê giả, badge “tin cậy”, glow, viền trang trí vô nghĩa, ảnh stock công sở, quốc huy/quốc kỳ, con dấu giả.
* **Admin UI:** cùng tokens/typography; responsive; form lỗi inline; nút nguy hiểm có xác nhận; không dashboard nhiều card màu mè.

### 7.2. Art direction công khai: “Tờ khai & mực” (Form & Ink)

* **Tokens:** `--ink: #17211F`; `--muted: #5C6662`; `--canvas: #F4F3EE`; `--paper: #FBF8F0` (chỉ sheet/tờ khai/checklist); `--surface: #FFFFFF`; `--line: #D8D4C8`; `--action: #0B5B4B` (chữ trắng AA); `--action-soft: #E4F0EB`; `--warning: #9F2D20` (cảnh báo cũ/lỗi); `--focus: #0B5B4B`.
* **Typography:** một họ **Be Vietnam Pro** (`@fontsource`, OFL, đủ dấu), weight 400/500/600/700; H1 `clamp(2.25rem, 4.5vw, 4rem)` tracking -0.02em; body 16–18px line-height 1.6; số tiền/ngày `tabular-nums`.
* **Layout:** max-width ~1200px; trang thủ tục desktop 2 cột: cây (≈7/12) + “Tờ khai của bạn” sticky (≈5/12) dạng sheet giấy, ô tick vuông; mobile: cây trước, checklist tóm tắt + mở danh sách. Home: tiêu đề lớn + LiveSearch là chủ thể; danh sách thủ tục/tình huống dạng hàng/cột biểu mẫu, không card trio.
* **Component:** 1 hành động chính/màn; lựa chọn cây nút/label lớn (≥44px), trạng thái chọn rõ không chỉ bằng màu; checkbox native/lớn; banner cảnh báo `--warning` + icon một màu + chữ; disclaimer rõ; icon SVG một màu, không emoji; không print/không nút in.
* **Motion:** 150–200ms; chỉ animate phần đổi; `prefers-reduced-motion` hiện ngay; không scroll-jacking/glow.
* **States:** loading ngắn; empty search “Chưa tìm thấy thủ tục phù hợp” + gợi ý; lỗi API “Không tải được dữ liệu. Thử lại hoặc mở lại sau ít phút.” + nút thử lại; 404 link home; 503 thân thiện.
* **Accessibility:** WCAG AA; focus visible 2px+offset; bàn phím đầy đủ cho cây/checklist/search/modal (focus trap, Esc, trả focus); `aria-live` cho kết quả; label mọi input; touch ≥44px; không chỉ dựa vào màu.

### 7.3. Pages & islands

* **Home `/`:** hero + LiveSearch; shortcuts (settings); categories; mới cập nhật; giải thích + disclaimer.
* **`/danh-muc/<slug>`:** SSR; ProcedureRow; link home; search.
* **`/thu-tuc/<slug>`:** SSR nội dung + `DecisionTree` `client:load`; Checklist (localStorage, không in); `LiveSearch` `client:idle`; `FeedbackModal` `client:load`; FAQ; related; recent_updates; banner warning; nguồn + ngày + disclaimer.
* **`/tim-kiem?q=`:** SSR + LiveSearch; hoạt động không JS.
* **`/cap-nhat`:** SSR updates.
* **`/trang/<slug>`:** SSR Markdown sanitized.
* **Hydration:** localStorage chỉ đọc trong `useEffect`; key `thutuc:checklist:<code>:<schema_version>:<short_hash>`; tree đổi → bỏ dữ liệu cũ + thông báo “Danh sách giấy tờ đã thay đổi, vui lòng kiểm tra lại”.
* **Admin `/quan-tri/*`:** Astro shell + React `AdminApp` client-rendered; không SSR dữ liệu admin; client gọi `PUBLIC_API_URL` với `credentials:'include'` + CSRF; 401 → redirect `/quan-tri/dang-nhap`; 403 → thông báo không đủ quyền; nút ẩn theo role nhưng BE vẫn enforce; `AdminLayout` noindex; Cloudflare bypass; không vào sitemap; robots disallow `/quan-tri`.

## 8. Luồng Worker, DeepSeek & Telegram

1. **Crawl an toàn:** cron `03:00` Chủ Nhật (Asia/Ho_Chi_Minh hoặc 20:00 UTC thứ Bảy); whitelist 10 mã; tuần tự; delay 5–10 giây; User-Agent nhận diện; không bypass bảo mật; Playwright dynamic import, chặn image/font/media/stylesheet, đóng browser mỗi thủ tục; `SCRAPER_FIXTURE_DIR` cho dev/CI.
2. **Check failure ≠ thay đổi:** fetch lỗi/timeout/HTML rỗng/bất thường/thiếu 5 trường → `check_logs` `FAILED`, không hash, không AI, không đổi dữ liệu; báo Telegram admin (giới hạn tần suất); giữ `last_checked_at`.
3. **Hash & dedupe:** strip HTML + chuẩn hóa 5 trường (`legal_basis`, `documents_raw`, `steps_raw`, `fees_raw`, `processing_time_raw`) → SHA-256.
   * `hash === current_raw_hash`: log `NO_CHANGE`, cập nhật `last_checked_at`, dừng (AI = 0).
   * Đã có snapshot cùng `(procedure_code, raw_hash)` ở `PENDING`/`DRAFTING`/`IGNORED`: log `SKIPPED_DUPLICATE`, cập nhật `last_checked_at`, dừng.
   * `current_raw_hash` chỉ đổi khi publish từ snapshot.
4. **DeepSeek:** `openai` `baseURL: "https://api.deepseek.com"`, `response_format: { type: "json_object" }`, `temperature: 0`, model chốt `deepseek-chat`, timeout/`max_tokens`/giới hạn input; gửi text sạch; parse → schema + graph validation; sai gửi lỗi Zod cho AI sửa tối đa 2 lần; vẫn sai → `FAILED`, báo admin, không tạo snapshot. `severity` là gợi ý; Admin duyệt cuối.
5. **Snapshot & cảnh báo:** lưu snapshot `PENDING` gồm **`base_raw_hash = procedures.current_raw_hash`**, `raw_hash` mới, `raw_payload`, `proposed_tree`, `ai_diff_summary`, `severity`, `model`, `prompt_version`; log `CHANGED`. `CRITICAL`: bật warning + **purge ngay** `/thu-tuc/<slug>` + Telegram; `MINOR`: không warning, vẫn Telegram. Lưu `telegram_message_id`.
6. **Telegram (`grammY`, long-polling, 1 worker):** chỉ update từ `TELEGRAM_ADMIN_CHAT_ID` (khuyến nghị chat riêng); callback kiểm tra chat + `TELEGRAM_ADMIN_USER_ID` nếu đặt; luôn `answerCallbackQuery`.
   * `[Duyệt & Xuất bản]`: chỉ snapshot `PENDING` (nếu `DRAFTING` → từ chối “đang có bản nháp trong admin”); transaction + `FOR UPDATE`; **kiểm tra `snapshot.base_raw_hash === procedures.current_raw_hash`** (khác → từ chối “đã có thay đổi mới hơn, hãy /check lại”); gọi `publish.ts`: tạo version PUBLISHED mới, cập nhật `procedures.current_raw_hash = snapshot.raw_hash`, `is_outdated_warning = false`, snapshot `APPROVED`, audit source TELEGRAM, purge.
   * `[Bỏ qua]`: chỉ `PENDING` → `IGNORED`; nếu warning đang bật thì tắt + purge slug; audit.
   * `/note <code> <nội dung>`: append `practical_notes` (trim, ≤500 ký tự/note), tạo version PUBLISHED mới cùng nội dung hiện tại + notes mới, `change_summary` “Cập nhật lưu ý thực tế”, purge slug, audit `NOTE_ADD`.
   * `/check <code>`: trả “Đang kiểm tra…” + chạy nền/gửi kết quả; `/import <code>`: tương tự cho thủ tục mới; `/pending`: liệt kê snapshot `PENDING` kèm nút.
7. **Job processor:** poll `worker_jobs` mỗi 5–10 giây; `UPDATE ... SET status='RUNNING' WHERE id = (SELECT id FROM worker_jobs WHERE status='QUEUED' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`; tuần tự; cập nhật `DONE/FAILED`, `result`, `error`, timestamps; ghi check logs; chống trùng; graceful shutdown.
8. **Backup PostgreSQL:** cron `02:00` ICT; `pg_dump` → gzip → `/backups/thutuc-YYYYMMDD-HHmm.dump.gz`, giữ 7 bản; gửi `TELEGRAM_BACKUP_CHAT_ID` nếu ≤45MB, lớn hơn chỉ báo; không log mật khẩu; test restore trong `DEPLOY.md`.
9. **Vận hành:** 1 replica worker; bắt lỗi từng thủ tục; check_logs giữ ≥90 ngày; không lưu raw content trong check_logs.

## 9. Lộ trình thực thi theo Phase (dừng sau mỗi Phase chờ xác nhận)

### Phase 1: Hạ tầng lõi, Database 13 bảng & Khung Backend

* **Việc cần làm:** `docker-compose.yml` dev (Postgres 16 healthcheck, volume), `.env.example`, `.gitignore`; **tải sẵn Taste Skill vào `docs/taste/`** (`SKILL.md`, `taste-copywriting-SKILL.md` + license/OFL note); khởi tạo `thutuc-be` (Node 22, TS strict, Hono, Drizzle, Zod, argon2, tsx); `config/env.ts`; `constants/categories.ts`; `utils/search.ts` (**normalizeSearch có `đ→d`**, test sẵn); `db/schema.ts` đủ **13 bảng + index/CHECK/FK + cột mới** (`base_raw_hash`, `keywords`, `category`/`source_url`/`relations` trong versions, roles `ADMIN|EDITOR`, `procedures.decision_tree` nullable + CHECK publish, `current_raw_hash default ''`, `procedure_check_logs` không FK); `schemas/decision-tree.ts`, `schemas/content.ts`; `db/migrate.ts`; route `/health`; `server.ts`; `cli/create-admin.ts` skeleton; test graph cơ bản.
* **DoD:** `docker compose up -d postgres` healthy; `pnpm db:migrate` thành công, chạy lại không lỗi; `GET /health` 200 `db:"ok"`, dừng Postgres → 503; `pnpm test` pass test graph cơ bản; chưa cần key bên thứ ba.

### Phase 2: Data Pipeline, DeepSeek & Seed nội dung động

* **Việc cần làm:** `scraper.ts` (DVC API ưu tiên, Playwright dynamic import, fixture mode), `hash.ts`, `deepseek.ts`; CLI `pnpm run cli:import <code> [--fixture]` (crawl → fail check → hash/dedupe → DeepSeek → validate → lưu nháp + snapshot `PENDING` có `base_raw_hash`, không Telegram). Với thủ tục **mới tạo**: `procedures.decision_tree = NULL`, `current_raw_hash = ''`, `is_published = false`, `published_version_id = NULL`; snapshot đầu tiên có `base_raw_hash = ''`; chỉ ghi tree/hash/version khi publish. Seed idempotent: categories, site_settings, content_pages, **10 thủ tục MVP** (version v1 PUBLISHED + `published_version_id`, keywords, practical_notes, faqs, relations, search_text normalize), `pnpm run validate:seed`, tests hash/graph/search-normalize (`"doi bang lai"` khớp `"Đổi giấy phép lái xe"`).
* **Nội dung seed:** bám bảng 5.1; `source_url` thật, `legal_basis`, `last_verified_at` trung thực; `code` đúng DVC; không bịa; thủ tục chưa xác minh để `is_published=false` + ghi rõ báo cáo (chặn release MVP nhưng không chặn DoD kỹ thuật).
* **DoD:** `pnpm test` pass (hash normalization; graph bắt thiếu `next_node_id`, thiếu `add_docs`, node mồ côi, cycle; `normalizeSearch` với `đ/Đ`); `pnpm validate:seed` pass cấu trúc 10 thủ tục + settings/pages/categories/relations; `cli:import --fixture` chạy offline; `search_text` và version v1 khớp `published_version_id`.

### Phase 3: Public REST API & Tìm kiếm Tiếng Việt

* **Việc cần làm:** routes public 6.3 (`/settings`, `/pages?footer=true`, `/pages/:slug`, `/categories`, `/procedures`, `/procedures/:slug` kèm `faqs`, `recent_updates`, `related`, `/updates`, `/search`, `/feedback`); CORS; rate limit `CF-Connecting-IP`; Telegram best-effort; `Cache-Control: no-store`; OpenAPI.
* **DoD:** `/swagger` đủ endpoint; `search?q=doi+bang+lai` trả “Đổi Giấy phép lái xe”; test `q=dang+ky+ket+hon`, có dấu, sai nhẹ, ký tự `%`; feedback lưu DB 201 `{id}`, 429 đúng, không cột IP; detail chưa publish 404; list có `total`; detail có `faqs`/`related`/`recent_updates`/`published_version`; `GET /pages` trả đúng trang published + lọc `footer=true`; settings/pages public đúng seed.

### Phase 4: Auth & Admin API (CMS backend)

* **Việc cần làm:** `services/auth.ts` (argon2id, session, CSRF, RBAC `ADMIN|EDITOR`, rate limit login); `routes/admin/*` đầy đủ 6.4; `services/publish.ts` (draft save/optimistic lock, publish transaction + versioning đầy đủ trường `category/source_url/keywords/relations`, snapshot/base_raw_hash, current_raw_hash + warning, search_text, rollback, visibility, note, audit); CLI tạo admin; tests auth/versioning/RBAC.
* **DoD:** `pnpm admin:create` tạo ADMIN (không mật khẩu mặc định); login → cookie host-only API `HttpOnly; Secure(prod); SameSite=Lax` + CSRF; thiếu/sai CSRF → 403; EDITOR không publish/rollback/visibility/settings/pages/categories/users/approve/ignore; ADMIN làm được; draft (gồm category/source_url/keywords/relations) sửa → public API vẫn bản cũ; publish draft không snapshot → version tăng, version cũ ARCHIVED, `procedures` đầy đủ trường + `procedure_relations` thay đúng, `search_text` cập nhật, `current_raw_hash`/warning giữ nguyên, audit ghi, purge log dry-run; discard draft trả snapshot DRAFTING → PENDING; rollback tạo version mới đầy đủ + relations + category; xung đột draft 409; login sai bị rate limit; password_hash không lộ.

### Phase 5: Worker Cronjob, Telegram Bot, Jobs & Backup

* **Việc cần làm:** `worker.ts` + `jobs/check.ts` (cron, delay, dedupe, check_logs, snapshot có `base_raw_hash`, warning); `jobs/processor.ts` (poll `worker_jobs`); `services/telegram.ts` (duyệt, `/check`, `/import`, `/pending`, `/note`; từ chối snapshot `DRAFTING`; kiểm tra `base_raw_hash`); `services/cloudflare.ts` (`purgeByUrls`, `purgeEverything`); `jobs/backup.ts`.
* **DoD:** Telegram `/check` phản hồi; snapshot `PENDING` với `base_raw_hash = current_raw_hash`, `raw_hash` khác: duyệt → **thành công**, `current_raw_hash` đổi = `snapshot.raw_hash`, `is_outdated_warning=false`, version mới, snapshot APPROVED, audit, log purge; snapshot cũ (`base_raw_hash != current_raw_hash`) bị từ chối; bấm lặp vô tác dụng; callback sai bị bỏ qua; `MINOR` không warning; `CRITICAL` bật warning + purge; `[Bỏ qua]` tắt warning + purge; `/note` tạo version mới + purge; job admin API được worker xử lý, chống trùng, check_logs đủ 4 trạng thái; backup `.gz` tạo được và `pg_restore --list` đọc được.

### Phase 6: Public Frontend Astro SSR + React Islands + Taste Skill

* **Việc cần làm:** khởi tạo `thutuc-fe` (Astro 5 SSR node standalone, React 19, Tailwind); **đọc bản local `docs/taste/SKILL.md` + `docs/taste/taste-copywriting-SKILL.md`** làm đúng Direction → Build → Finish (7.1); tokens/global CSS theo 7.2 (không print); `server-env.ts` + SSR truyền `apiBaseUrl` xuống island; BaseLayout đọc settings (disclaimer/announcement/footer/hero) và footer pages từ `/api/v1/pages?footer=true`; pages home, danh mục, chi tiết, tìm kiếm fallback, cập nhật, trang nội dung, 404, 503, sitemap (dùng `/api/v1/pages` + procedures + categories), robots (disallow `/quan-tri`); islands DecisionTree, Checklist (localStorage, không in), LiveSearch, FeedbackModal; SEO/OG/JSON-LD; banner warning; nguồn + disclaimer; fallback 503 khi BE lỗi; public SSR không đọc session admin, không set cookie.
* **DoD:** `Ctrl+U` thấy title/meta/OG/JSON-LD/nội dung; cây chạy không reload, quay lại đúng giấy tờ, không trùng; F5 giữ checklist; không nút/in ấn; tìm kiếm từ trình duyệt qua `api.yourweb.vn` OK; 404/503 đúng; `thutuc-fe/package.json` không có `pg`/`drizzle`/ORM; footer link lấy từ `/api/v1/pages?footer=true`; sitemap đủ thủ tục + danh mục + trang nội dung; đổi settings/pages/procedure qua DB/API (chưa cần admin UI) → public SSR đổi nội dung không build/restart FE; Taste/UI: không anti-pattern 7.1, copy chuẩn taste-copywriting, font đúng dấu, browser check 1440px + 390px (+360/768 nếu được), bàn phím cây/checklist/search/modal, contrast AA, reduced motion; 10 thủ tục MVP (hoặc ghi rõ chưa publish); nguồn + ngày + disclaimer.

### Phase 7: Đóng gói Production & Deploy Beta công khai (ưu tiên ra mắt sớm)

* **Mục tiêu:** đưa bản public lên VPS chạy thật ngay sau Phase 6 để Google Search Console lập chỉ mục SEO sớm; giai đoạn beta vận hành bằng seed/CLI/Telegram + Admin API (chưa có Admin UI).
* **Việc cần làm:** multi-stage Dockerfile `thutuc-be`: target `api` (không Playwright) + target `worker` (Playwright + Chromium + `postgresql-client` + tzdata); `thutuc-fe` production; đảm bảo Playwright dynamic import; `docker-compose.yml` production 5 container với `mem_limit`, `restart: unless-stopped`, healthcheck (Postgres `pg_isready`, API `/health`, FE HTTP, `cloudflared` metrics port), `depends_on: condition: service_healthy`; `be-api` migrate trước listen; `DEPLOY.md`: Tunnel ingress (`yourweb.vn` → `fe-web:4321`, `api.yourweb.vn` → `be-api:3000`; FE/API cùng registrable domain), Cache Rules (`/thu-tuc/*` Eligible + `Cache-Control` public, **không** bật bypass-on-cookie; `/quan-tri*` Bypass; hostname API Bypass), quyền token Purge Cache, Cloudflare Access (khuyến nghị) cho `/quan-tri*`, Postgres nhỏ (`shared_buffers`, `max_connections`), backup/restore, đo RAM, tạo admin bằng CLI; ghi chú test HIT bằng cửa sổ ẩn danh; cookie admin host-only API (không cần `ADMIN_COOKIE_DOMAIN`); robots/sitemap đã disallow `/quan-tri`.
* **DoD:** `docker compose up -d --build` cả 5 container `healthy`; `docker stats` lúc idle tổng RAM <600MB (ghi rõ đo khi không crawl); tải `/thu-tuc/<slug>` lần 2 trong cửa sổ ẩn danh thấy `cf-cache-status: HIT`; sitemap/robots truy cập đúng; Telegram `/check` + duyệt snapshot hoạt động trên production; API không cache; backup `.gz` tạo được và restore đã test; production không chạy seed chưa được duyệt; ghi rõ giới hạn beta: đổi settings/pages/categories tạm thời qua API/DB/seed vì Admin UI chưa có (Phase 8 bổ sung).

### Phase 8: Admin UI `/quan-tri` (CMS Frontend tinh gọn) + Redeploy

* **Việc cần làm:** đọc bản local `docs/taste/SKILL.md` + `docs/taste/taste-copywriting-SKILL.md`; Astro shell + React `AdminApp` client-rendered (không SSR dữ liệu admin); login/dashboard; `/quan-tri/thu-tuc` + `/quan-tri/thu-tuc/[code]`: form metadata (title, summary, category, source_url, keywords, legal_basis, practical_notes, faqs, relations) + form `documents_pool` + **JSON editor `decision_tree` có format/validate realtime + lỗi theo path** + preview dùng chung component public (không làm visual kéo-thả DAG); nút Lưu nháp, Bỏ nháp, Xem trước, Xuất bản/Ẩn-hiện/Rollback theo role; `/cho-duyet` (diff/raw/preview, Dùng đề xuất, Duyệt, Bỏ qua, mở nguồn); `/gop-y`; `/cap-nhat` (check logs, trigger check/import, job status); `/danh-muc`; `/trang` (Markdown editor + preview sanitize); `/cau-hinh`; `/nguoi-dung` + `/lich-su` (ADMIN); đổi mật khẩu; client `credentials:'include'` + CSRF; 401 redirect login; 403 thông báo; admin `noindex`, no-store; responsive; Taste Skill áp dụng cho copy/UI; build image FE mới, redeploy (không cần schema migration) và kiểm tra lại Cloudflare cache/domain.
* **DoD (end-to-end không build lại):**
  * Redeploy: 5 container `healthy`; admin UI load qua domain thật; đăng nhập qua domain thật (cookie host-only trên API, CORS credentials đúng); public page không nhận cookie admin; `cf-cache-status: HIT` cho `/thu-tuc/<slug>` lần 2 trong cửa sổ ẩn danh; `/quan-tri*` `BYPASS/DYNAMIC` + `noindex`.
  * Sửa settings → public đổi ngay request SSR kế tiếp, không rebuild/restart FE, purgeEverything log; sửa content page → `/trang/<slug>` đổi; sửa category → home/danh mục đổi.
  * Draft đầy đủ metadata/cây/relations: public vẫn bản cũ; preview admin đúng; publish → public đổi, version tăng, `recent_updates`/lịch sử đổi, relations đổi, purge URL log đúng; rollback → nội dung cũ thành version mới (gồm category/source_url/keywords/relations); category đổi → purge cả category cũ.
  * JSON editor bắt lỗi parse/schema/graph (thiếu `next_node_id`, thiếu `add_docs`, node mồ côi, cycle), không cho lưu/publish; sửa xong lưu được; draft xung đột `expected_updated_at` 409 hiển thị rõ.
  * Snapshot: “Dùng đề xuất” → DRAFTING + mở draft; publish draft → kiểm tra base_raw_hash, cập nhật `current_raw_hash`, tắt warning, snapshot APPROVED; bỏ nháp → PENDING; Telegram approve bị từ chối khi DRAFTING; “Bỏ qua” → IGNORED + tắt warning/purge.
  * Feedback mark reviewed; check/import enqueue job, UI thấy trạng thái, worker xử lý, logs hiển thị.
  * RBAC/security: chưa login → client redirect; EDITOR không thấy/nhận 403 ở publish/rollback/settings/pages/categories/users/approve/ignore; sai CSRF 403; logout thu hồi session; `/quan-tri*` no-store/noindex; không lộ hash/token; public page không nhận cookie admin.
  * Taste/UI: form lỗi inline, bàn phím, responsive 1440/390, không anti-pattern; báo cáo kiểm tra.

## 10. Biến môi trường (`.env`)

```env
# PostgreSQL (bắt buộc từ Phase 1)
POSTGRES_USER=thutuc
POSTGRES_PASSWORD=thay_bang_mat_khau_manh
POSTGRES_DB=thutuc_db
DATABASE_URL=postgresql://thutuc:thay_bang_mat_khau_manh@postgres:5432/thutuc_db

# Runtime
NODE_ENV=production
PORT=3000
TZ=Asia/Ho_Chi_Minh

# DeepSeek API
DEEPSEEK_API_KEY=sk-...

# Telegram Bot (tạo qua @BotFather)
TELEGRAM_BOT_TOKEN=123456:ABC...
TELEGRAM_ADMIN_CHAT_ID=123456789
# Tùy chọn nhưng khuyến nghị: ID user Admin để kiểm tra callback chặt hơn
TELEGRAM_ADMIN_USER_ID=123456789
TELEGRAM_BACKUP_CHAT_ID=-100...

# Cloudflare (Tunnel + Purge Cache API)
CLOUDFLARE_TUNNEL_TOKEN=eyJ...
CLOUDFLARE_ZONE_ID=...
CLOUDFLARE_API_TOKEN=...

# Domain & Routing
PUBLIC_SITE_URL=https://yourweb.vn
PUBLIC_API_URL=https://api.yourweb.vn
BE_API_INTERNAL_URL=http://be-api:3000
```

* Env lõi (DB) bắt buộc từ Phase 1; env tích hợp validate khi chức năng được gọi; production bắt buộc đủ.
* Không commit `.env`; không lưu mật khẩu admin trong `.env`/seed; `PUBLIC_SITE_URL` dùng CORS/canonical/OG; `PUBLIC_API_URL` truyền xuống island qua props; `BE_API_INTERNAL_URL` chỉ server-side. Cookie admin host-only trên API (không dùng cookie domain cha).

## 11. Quyết định đã khóa (tóm tắt cho Coding Agent)

1. **13 bảng DB:** `categories`, `admin_users` (role `ADMIN|EDITOR`), `admin_sessions`, `procedures`, `procedure_versions` (DRAFT/PUBLISHED/ARCHIVED; đủ trường `category`, `source_url`, `keywords`, `relations`, `faqs`), `procedure_relations` (bản publish), `procedure_snapshots` (PENDING/DRAFTING/APPROVED/IGNORED; có `base_raw_hash`), `procedure_check_logs`, `user_feedbacks`, `admin_actions`, `site_settings`, `content_pages`, `worker_jobs`.
2. **Snapshot/publish đúng logic:** snapshot lưu `base_raw_hash` = `current_raw_hash` lúc crawl và `raw_hash` mới; duyệt/publish kiểm tra `base_raw_hash === current_raw_hash` (không so `raw_hash` với `current_raw_hash`); publish từ snapshot cập nhật `current_raw_hash = snapshot.raw_hash` + `is_outdated_warning=false`; publish draft không snapshot giữ nguyên hash/warning; `[Bỏ qua]` snapshot đang warning thì tắt warning + purge.
3. **Draft tách biệt hoàn toàn:** mọi trường công bố (gồm category, source_url, keywords, relations, faqs) nằm trong `procedure_versions`; publish/rollback copy đầy đủ sang `procedures` + thay `procedure_relations` + rebuild `search_text`; preview dùng draft.
4. **Tìm kiếm:** normalize JS dùng chung cho `search_text` và query: lowercase → `đ/Đ → d` → NFD bỏ dấu → gom khoảng trắng; test `"doi bang lai"`; không trộn normalize JS/SQL `unaccent`.
5. **Nội dung khóa:** 10 thủ tục MVP (bảng 5.1), 6 category active + `thue` inactive; không bịa mã/điều kiện; nguồn DVC + ngày xác minh bắt buộc; slug bất biến; không upload media/không print.
6. **Admin CMS tinh gọn:** 2 vai trò `ADMIN|EDITOR`; Admin UI client-rendered `/quan-tri` (không SSR dữ liệu admin); editor dùng form metadata + form `documents_pool` + JSON editor cây validate realtime + preview, **không visual kéo-thả DAG**; mọi quyền kiểm tra ở BE; cookie host-only trên API, CSRF + Origin, rate limit login, audit.
7. **Workflow động:** sửa tay qua Admin UI hoặc nhận snapshot từ crawler → chung `publish.ts`; snapshot `DRAFTING` khoá duyệt Telegram; draft tách khỏi public; optimistic lock 409; rollback append-only; purge sau commit. FE không chứa nội dung nghiệp vụ.
8. **Cache:** API `no-store`; Cloudflare bypass hostname API + `/quan-tri*`; HTML công khai cache ở FE; purge URL cho publish/rollback/visibility/warning; `purgeEverything` cho settings/pages/categories; cookie admin không gửi lên trang public; test HIT trong cửa sổ ẩn danh; public SSR không set cookie/không đọc session.
9. **FE Taste Skill:** bắt buộc đọc `SKILL.md` + `taste-copywriting`; art direction “Tờ khai & mực”; không AI slop; không quốc huy/con dấu giả; không bịa số liệu; env runtime qua SSR props; localStorage trong `useEffect`; browser check desktop/mobile + bàn phím.
10. **Vận hành:** migration chỉ `be-api`/script; API image không Playwright; worker image có Playwright + `postgresql-client`; 1 replica worker; job nặng qua `worker_jobs`; rate limit/feedback không lưu IP; DoD kiểm chứng bằng lệnh/test/báo cáo cụ thể.
11. **Chi tiết khép kín hợp đồng:** `GET /api/v1/pages?footer=true` cho footer động + sitemap; `procedures.decision_tree` nullable + CHECK `is_published = false OR (decision_tree IS NOT NULL AND published_version_id IS NOT NULL)` + `current_raw_hash default ''` cho thủ tục mới tạo; `procedure_check_logs.procedure_code` **không FK** để log được import/check thất bại; optimistic lock draft bằng `expected_updated_at` trong JSON body (không dùng `If-Match` timestamp trần); Taste Skill vendor sẵn tại `docs/taste/`.
12. **Rollout:** Phase 7 deploy production beta công khai ngay sau Phase 6 (SEO sớm; vận hành bằng seed/CLI/Telegram/Admin API); Phase 8 làm Admin UI tinh gọn rồi redeploy, không cần schema migration.
