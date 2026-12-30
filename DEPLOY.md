# Hướng dẫn triển khai (Production)

Kiến trúc: **Cloudflare Tunnel → `fe-web` (Astro SSR, cổng 4321) & `be-api` (Hono, cổng 3000)**; `be-worker` chạy cron + Telegram bot + backup; `postgres:16-alpine` chỉ nằm trong mạng nội bộ Docker. Không map cổng DB/API/FE ra host.

```
Internet → Cloudflare (DNS + CDN/WAF)
                │ tunnel
                ▼
          cloudflared
          ├── yourweb.vn      → http://fe-web:4321
          └── api.yourweb.vn  → http://be-api:3000
be-worker ──► postgres (nội bộ), Telegram, Cloudflare Purge API, DeepSeek
backups (volume Docker) ← be-worker (pg_dump --format=custom | gzip, giữ 7 bản)
```

## 1. Chuẩn bị VPS

- Ubuntu 22.04/24.04, tối thiểu 2 vCPU / 2GB RAM (nên thêm 2GB swap nếu chỉ có 2GB RAM), 20GB đĩa.
- Cài Docker Engine + Docker Compose plugin (official repo của Docker).
- Tạo user không phải root, thêm vào group `docker`; bật SSH key, tắt đăng nhập mật khẩu.
- Firewall: **chỉ mở cổng 22** (không cần mở 80/443 vì dùng Cloudflare Tunnel; nếu không dùng Tunnel thì phải mở 443 và tự cài reverse proxy TLS — khuyến nghị dùng Tunnel).
- Cài `pnpm`/Node không bắt buộc trên VPS — mọi thứ chạy trong Docker.

## 2. Lấy mã nguồn và tạo `.env`

```bash
git clone <repo-url> thutuc && cd thutuc
cp .env.example .env
```

Sửa `.env` (quyền `chmod 600 .env`):

| Biến | Ghi chú |
|---|---|
| `POSTGRES_PASSWORD` | Mật khẩu mạnh (≥ 24 ký tự), **không dùng mật khẩu trong `.env.example`** |
| `DATABASE_URL` | Giữ host `postgres` (service trong compose), user/password/db khớp 3 biến `POSTGRES_*` |
| `DEEPSEEK_API_KEY` | Key DeepSeek để worker phân tích thay đổi nguồn |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID` | Bot do `@BotFather` cấp; chat ID admin nhận cảnh báo |
| `TELEGRAM_ADMIN_USER_ID` | Khuyến nghị: user ID Telegram của admin để chặn chat lạ |
| `TELEGRAM_BACKUP_CHAT_ID` | Chat/group nhận file backup (có thể để trống → gửi về chat admin) |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token của Tunnel (mục 4) |
| `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN` | API token có quyền **Zone → Cache Purge** cho zone của bạn |
| `PUBLIC_SITE_URL` | `https://yourweb.vn` |
| `PUBLIC_API_URL` | `https://api.yourweb.vn` (trình duyệt gọi API từ domain này) |
| `BE_API_INTERNAL_URL` | Giữ `http://be-api:3000` |
| `NODE_ENV` | `production` |

`NODE_ENV=production` bật cookie `Secure` cho phiên admin và **không publish thủ tục chưa xác minh** khi seed (xem mục 6).

## 3. Build và chạy lần đầu

```bash
# Build cả 2 image (api + worker dùng chung Dockerfile thutuc-be; fe-web dùng Dockerfile thutuc-fe)
docker compose build

# Chạy (be-api tự chạy migration có khóa advisory khi khởi động)
docker compose up -d

# Kiểm tra trạng thái + health
docker compose ps
docker compose logs -f be-api
```

- `postgres`: healthy khi `pg_isready` OK.
- `be-api`: healthcheck gọi `GET /health` (200 = API + DB OK).
- `fe-web`: healthcheck gọi `GET /robots.txt`.
- `be-worker`: không có healthcheck HTTP; xem log `docker compose logs -f be-worker`.

### Tạo tài khoản admin đầu tiên (không có mật khẩu mặc định)

```bash
docker compose run --rm be-api node dist/cli/create-admin.js \
  --email admin@yourweb.vn --name "Quản trị viên" --role ADMIN --password "<mật-khẩu-mạnh-≥12-ký-tự>"
```

Chạy lại cùng email = đặt lại mật khẩu + thu hồi mọi phiên cũ.

### Seed dữ liệu ban đầu

```bash
docker compose run --rm be-api node dist/seed/index.js
```

Ở production, lệnh seed **chỉ publish thủ tục có `verified = true`**. Bộ seed hiện tại gồm 10 thủ tục được biên soạn từ quy định phổ biến nhưng **chưa đối chiếu trực tiếp nguồn DVC** (mã đang là mã tạm `UNVERIFIED-xx`, nguồn DVC bị WAF chặn API từ môi trường phát triển) → chúng được tạo ở trạng thái `is_published = false` và báo rõ trong log. Quy trình đúng: quản trị viên đối chiếu nguồn DVC, cập nhật mã thủ tục thật + nội dung, đặt `verified = true` rồi publish qua CMS hoặc chạy lại seed.

Nếu muốn demo nhanh trên môi trường staging nội bộ (không phải production công khai):
`docker compose run --rm -e NODE_ENV=development be-api node dist/seed/index.js --publish-unverified` (bản thân thủ tục vẫn mang ghi chú “Dữ liệu mẫu”).

## 4. Cloudflare Tunnel + DNS + Cache

1. Trong **Cloudflare Zero Trust → Networks → Tunnels**: tạo tunnel (ví dụ `thutuc-vps`), copy token vào `CLOUDFLARE_TUNNEL_TOKEN`, `docker compose up -d cloudflared`.
2. Trong tunnel → **Public Hostname**:
   - `yourweb.vn` → `http://fe-web:4321` (và `www.yourweb.vn` nếu cần, trỏ cùng service hoặc redirect).
   - `api.yourweb.vn` → `http://be-api:3000`.
   DNS CNAME được Cloudflare tạo tự động (proxied).
3. **Cache Rules** (Caching → Cache Rules):
   - Rule “Cache HTML công khai”: `Hostname equals yourweb.vn` AND `URI Path does not start with /quan-tri` → **Cache eligibility: Eligible for cache (Cache Everything)**, Edge TTL: override 10 phút, Browser TTL: respect origin. Nhờ vậy HTML được cache ở edge; mỗi lần publish/ẩn-hiện/sửa cấu hình/trang, `be-api` gọi Purge API cho đúng URL (hoặc purge toàn bộ với cấu hình/trang).
   - **KHÔNG cache** `api.yourweb.vn`: API đã trả `Cache-Control: no-store`.
   - `fe-web` trả `Cache-Control: no-store, private` + `Cloudflare-CDN-Cache-Control: no-store` cho `/quan-tri*`, nên HTML admin không bao giờ bị cache; các response lỗi (>=400) cũng `no-store`.
4. **Kiểm tra cache admin trong cửa sổ ẩn danh**:
   - Mở `https://yourweb.vn/quan-tri`, DevTools → Network: response HTML phải có `cf-cache-status: DYNAMIC` (hoặc `BYPASS`/`MISS`, **không được `HIT`**) và `cache-control: no-store, private`.
   - Kiểm tra nhanh bằng curl:
     ```bash
     curl -sI https://yourweb.vn/quan-tri | grep -iE 'cf-cache-status|cache-control|x-robots-tag'
     # mong đợi: cf-cache-status: DYNAMIC | cache-control: no-store, private | x-robots-tag: noindex, nofollow
     ```
   - Kiểm tra cookie admin host-only (không có `Domain=`):
     ```bash
     curl -si -X POST https://api.yourweb.vn/api/v1/admin/auth/login \
       -H 'Origin: https://yourweb.vn' -H 'Content-Type: application/json' \
       -d '{"email":"admin@yourweb.vn","password":"<mat-khau>"}' | grep -i '^set-cookie'
     # mong đợi: HttpOnly; Secure; SameSite=Lax; Path=/ — KHÔNG có Domain=...yourweb.vn
     ```
5. Khuyến nghị khác trên Cloudflare: bật Bot Fight Mode; **tắt Rocket Loader** (có thể phá island React/Astro); bật Always Use HTTPS; HSTS tùy chọn.
6. Purge API token: My Profile → API Tokens → template “Edit zone DNS”? Không — tạo custom token quyền **Zone → Cache Purge → Purge** cho zone của bạn; điền `CLOUDFLARE_ZONE_ID` + `CLOUDFLARE_API_TOKEN`.

## 5. Kiểm tra sau triển khai

```bash
curl -s https://api.yourweb.vn/health
# {"status":"ok","db":"ok"}

curl -s https://api.yourweb.vn/api/v1/settings | head -c 200
curl -sI https://yourweb.vn/ | head -n 5
curl -s https://yourweb.vn/sitemap.xml | head -n 5
# Swagger: https://api.yourweb.vn/swagger  (OpenAPI JSON: /doc)

docker compose logs -f be-worker   # thấy log khởi động bot + lịch cron
```

- Đăng nhập `https://yourweb.vn/quan-tri`, sửa thử một cấu hình (ví dụ thông báo đầu trang) → xem log `be-api` có `[cloudflare] purgeEverything ok`.
- Gửi thử góp ý trên trang thủ tục → hiện trong `/quan-tri/gop-y`; gửi quá 5 lần/10 phút từ cùng IP → HTTP 429.
- Dừng `be-api` (`docker compose stop be-api`) → trang công khai trả 503 với thông báo thân thiện; bật lại → 200.
- Kiểm tra thủ tục mới: `/quan-tri/thu-tuc` → “Kiểm tra nguồn” → job trong `/quan-tri/cap-nhat` → snapshot trong `/quan-tri/cho-duyet`.

## 6. Seed, nguồn DVC và giới hạn đã biết

- Khi phát triển, API DVC (`https://dichvucong.gov.vn/api/v1/...`) bị WAF chặn từ mạng của máy dev; scraper có 3 chế độ: fixture (`SCRAPER_FIXTURE_DIR`), API DVC, Playwright dự phòng (chỉ worker image có Chromium). Bot không vượt CAPTCHA/WAF.
- 10 thủ tục seed hiện là **dữ liệu mẫu chưa xác minh**: mã `UNVERIFIED-01..10`, `last_verified_at = null`, có ghi chú “Dữ liệu mẫu”. Ở production chúng **không được publish** cho tới khi admin đối chiếu và xuất bản.
- Quan hệ, cây quyết định, cờ cảnh báo cũ, quota ký tự… đều được kiểm tra ở backend; UI admin chỉ là lớp hiển thị.
- DeepSeek/Telegram/Cloudflare có thể để trống: hệ thống vẫn chạy (bỏ qua dịch vụ tương ứng, ghi log rõ ràng); riêng production nên cấu hình đủ để purge CDN và nhận cảnh báo.

## 7. Backup và khôi phục

- Worker chạy `pg_dump --format=custom | gzip` lúc **02:00 hằng ngày (Asia/Ho_Chi_Minh)** vào `/backups` (volume `backups`), giữ **7 bản** gần nhất (`BACKUP_RETAIN`), gửi file qua Telegram nếu ≤ 45MB (lớn hơn chỉ gửi thông báo).
- Kiểm tra file backup:
  ```bash
  docker compose exec be-worker ls -lh /backups
  ```
- Kiểm tra backup đọc được (không restore):
  ```bash
  docker compose exec be-worker sh -c 'f=$(ls /backups/*.dump.gz | sort | tail -n1); gunzip -c "$f" > /tmp/check.dump && pg_restore --list /tmp/check.dump | head -n 20'
  ```
- Khôi phục (cẩn thận, ghi đè dữ liệu hiện tại):
  ```bash
  docker compose stop be-api be-worker
  docker compose exec -T postgres sh -c 'gunzip -c /dev/stdin | pg_restore --clean --if-exists --no-owner --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"' \
    < <(docker compose exec -T be-worker sh -c 'ls /backups/*.dump.gz | sort | tail -n1 | xargs cat')
  # cách chắc chắn hơn: copy file ra host rồi gunzip và pipe vào pg_restore:
  # docker compose cp be-worker:/backups/<file>.dump.gz ./restore.dump.gz
  # gunzip -c ./restore.dump.gz | docker compose exec -T postgres pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"
  docker compose start be-api be-worker
  ```
- **Khôi phục nội dung** không cần backup DB: dùng mục “Phiên bản” trong trang soạn thảo thủ tục → “Khôi phục” tạo phiên bản xuất bản mới từ phiên bản cũ.

## 8. Cập nhật phiên bản

```bash
cd thutuc && git pull
docker compose up -d --build
docker compose ps
```

- `be-api` tự chạy migration khi khởi động (advisory lock, idempotent).
- Thay đổi schema luôn đi kèm migration mới; không sửa migration cũ đã chạy.

## 9. Vận hành & xử lý sự cố

| Hiện tượng | Kiểm tra / xử lý |
|---|---|
| `/health` 503 | `docker compose ps` — postgres healthy chưa? `docker compose logs postgres be-api` |
| Admin không đăng nhập được | Kiểm tra `PUBLIC_SITE_URL` đúng origin (`https://yourweb.vn`), cookie `Secure` cần HTTPS, giờ hệ thống; sai quá 10 lần/10 phút bị 429 |
| Publish không purge CDN | `CLOUDFLARE_ZONE_ID`/`CLOUDFLARE_API_TOKEN` thiếu hoặc quyền sai; log `[cloudflare] purge lỗi` |
| Worker không kiểm tra nguồn | `docker compose logs be-worker`; kiểm tra `DEEPSEEK_API_KEY`; nguồn bị WAF chặn → xem `procedure_check_logs` trong `/quan-tri/cap-nhat` |
| Telegram không nhận cảnh báo | Đúng `TELEGRAM_ADMIN_CHAT_ID`, `TELEGRAM_ADMIN_USER_ID`; bot đã được /start trong chat đó |
| Backup thất bại | `docker compose exec be-worker pg_dump --version`; log `[worker] Backup lỗi` |
| Bot trả lời “không có quyền” | `TELEGRAM_ADMIN_USER_ID` phải là user ID Telegram của người bấm nút |

- Tail log: `docker compose logs -f --tail=200 be-api be-worker fe-web`.
- Xoay vòng log Docker: cấu hình `/etc/docker/daemon.json` (`log-driver: json-file`, `max-size: 10m`, `max-file: 3`) rồi `systemctl restart docker`.
- Không commit `.env`, backup hay thư mục `.taste-skill/`.

## 10. Checklist trước khi mở công khai

- [ ] `GET https://api.yourweb.vn/health` → 200 `{"status":"ok","db":"ok"}`.
- [ ] HTTPS hoạt động, HTTP tự chuyển HTTPS, HSTS (nếu bật).
- [ ] `https://yourweb.vn/` render đúng font Be Vietnam Pro, không lỗi console.
- [ ] Đăng nhập admin qua HTTPS; cookie `HttpOnly; Secure; SameSite=Lax`, **không có Domain**; `/quan-tri` trả `cf-cache-status` khác `HIT` trong cửa sổ ẩn danh.
- [ ] Sửa cấu hình/trang/thủ tục trong CMS → trang công khai đổi ngay, log purge CDN ok.
- [ ] Nút góp ý hoạt động; gửi quá tốc độ → 429; nội dung hiện trong `/quan-tri/gop-y`.
- [ ] Quét 1440px và 390px các trang chính; bàn phím Tab tới bỏ qua điều hướng; đối tượng tương tác ≥ 44px trên mobile.
- [ ] Backup 02:00 đã chạy, file `.dump.gz` mới trong `/backups`, `pg_restore --list` đọc được; đã thử khôi phục trên bản nháp/staging.
- [ ] Đã đặt lịch kiểm tra nguồn Chủ nhật 03:00; log worker ghi nhận job cron.
- [ ] Không còn thủ tục “Dữ liệu mẫu/UNVERIFIED” nào được publish công khai (hoặc đã được đối chiếu DVC và thay bằng mã thật).
- [ ] `.env` quyền 600, không nằm trong git; mật khẩu admin mạnh, không dùng mật khẩu mẫu.
