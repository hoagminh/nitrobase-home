---
title: "Vì sao chỉ dùng pg_dump sẽ làm hỏng quá trình migrate Supabase: Roles, pg_cron, Storage Owners và Vault"
description: "Trên lý thuyết, việc di chuyển một dự án Supabase giữa Supabase Cloud và một VPS self-hosted nghe có vẻ chỉ là một..."
publishedAt: "2026-11-30"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "postgres"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fl6w6qk4yqr5ten90yez8.png"
featured: false
draft: false
---

Trên lý thuyết, việc di chuyển một dự án Supabase giữa Supabase Cloud và một VPS self-hosted nghe có vẻ chỉ cần một dòng lệnh:

```bash
pg_dump "$SOURCE_DB" | psql "$TARGET_DB"
```

Trên thực tế, một lệnh `pg_dump` thuần túy sẽ thất bại gần như ngay lập tức—và ngay cả những phần *chạy thành công* cũng âm thầm làm rơi mất một nửa những thứ giúp dự án Supabase vận hành.

Các role của nền tảng (`anon`, `service_role`, `supabase_*`) bị xung đột với instance đích. Các schema nội bộ (`_analytics`, `_realtime`, `_supavisor`, `auth`, `storage`) đụng độ với các bản migration của chính môi trường đích. Các job `pg_cron` biến mất hoàn toàn. Việc upload lên S3 ghi đè các cột owner trong `storage.objects`. Và nếu phiên bản chính (major version) của Postgres đích cũ hơn nguồn, bạn chỉ phát hiện ra khi đã restore được nửa chừng hàng gigabyte dữ liệu.

Đây chính là kiến trúc kỹ thuật đằng sau tính năng **đồng bộ Supabase Cloud hai chiều** (import và export) trong Nitrobase.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Cloud Sync không phải là một cụm logical replication không downtime (zero-downtime); nó là một pipeline migration có cấu trúc, được xây dựng để di chuyển một dự án Supabase thực tế giữa Cloud và self-hosted mà không bị mất dữ liệu ngầm hay làm hỏng trạng thái của nền tảng.

## 1. Roles, schema và data không thể dùng chung một danh sách loại trừ

Một cơ sở dữ liệu Supabase kết hợp giữa các bảng ứng dụng của bạn với các schema do nền tảng quản lý thuộc về GoTrue (`auth`), Storage (`storage`), Realtime (`_realtime`), Supavisor (`_supavisor`), Vault (`vault`) và các extension.

Nitrobase tách quá trình sao chép cơ sở dữ liệu thành các giai đoạn riêng biệt (`roles`, `schema`, `data`, cộng thêm `vault` và `pg_cron`), sử dụng **hai bộ lọc schema khác nhau** (`supabase-dump.ts`):

| Giai đoạn dump | Những gì bị loại trừ | Lý do |
|---|---|---|
| **Roles (`pg_dumpall`)** | Các role dành riêng cho nền tảng (`anon`, `authenticated`, `authenticator`, `service_role`, `supabase_*`, `pgsodium_*`, `pgtle_admin`), cùng các thuộc tính chỉ dành cho superuser (`NOSUPERUSER`, `NOREPLICATION`) | Instance Supabase đích đã sở hữu sẵn các role đó; Nitrobase chỉ giữ lại các cấu hình `ALTER ROLE ... SET` an toàn cho non-superuser (`pgaudit.*`, `pgrst.*`, `session_replication_role`, `statement_timeout`, `track_io_timing`) |
| **Schema (`pg_dump --schema-only`)** | Các schema của nền tảng và extension (`auth`, `storage`, `supabase_functions`, `supabase_migrations`, `cron`, `vault`, `pgsodium`, `_realtime`, `_analytics`, `_supavisor`, v.v.) | Instance đích đã chạy sẵn DDL và các bản migration của nền tảng; DDL của người dùng được viết lại để đảm bảo tính idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`) |
| **Data (`pg_dump --data-only`)** | Danh sách loại trừ hẹp hơn—**giữ lại** dữ liệu `auth`, `storage` và queue, đồng thời bỏ qua `auth.schema_migrations`, `storage.migrations`, `supabase_functions.migrations`, `storage.buckets_vectors`, `storage.vector_indexes` (và khi export thì bỏ qua thêm `storage.s3_multipart_uploads*`) | Người dùng, session, refresh token, bucket và các bản ghi object được chuyển sang mà không ghi đè sổ theo dõi migration của đích hoặc các multipart upload bị mồ côi |

Hai chi tiết xử lý nhỏ hơn ở parser cũng giúp tránh những lỗi restore bất ngờ:

- **Các dòng `\restrict` trên Postgres ≥ 17.6:** Các bản `pg_dump` mới hơn phát sinh các meta-command `psql` là `\restrict` / `\unrestrict`; Nitrobase comment chúng lại trong quá trình biến đổi role và schema, đồng thời kiểm tra các bản data dump trước khi nạp.
- **Các câu lệnh chỉ dành cho superuser:** Event trigger, publication `supabase_realtime`, `ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"` và `SET transaction_timeout = 0;` bị lược bỏ khỏi schema dump để một role Cloud pooler không phải superuser (`postgres.<ref>`) có thể nạp sạch sẽ trong quá trình export.

## 2. Vì sao các job `pg_cron` biến mất—và không thể `COPY` trực tiếp

Nếu bạn dựa vào `pg_cron` để kích hoạt Edge Functions hoặc các truy vấn dọn dẹp, `pg_dump --schema '*'` sẽ bỏ lại `cron.job` vì đây là một bảng cấu hình của extension.

Ngay cả khi bạn dump tường minh bảng `cron.job`, lệnh `COPY` thuần túy vào đích vẫn thất bại do row-level security gắn theo `username`, quyền sở hữu (owner permissions) và xung đột sequence `jobid`.

Thay vào đó, Nitrobase migrate `pg_cron` trong một bước riêng (`supabase-cron.ts`) thông qua chính SQL API của `pg_cron`:

```sql
select cron.alter_job(
  job_id := cron.schedule_in_database(
    'nightly-cleanup',
    '0 3 * * *',
    'select public.cleanup_expired();',
    'postgres',
    null,   -- non-superuser target: pg_cron rejects ANY explicit username, even its own!
    false   -- paused mode: do not fire jobs until cutover
  ),
  active := false
);
```

Ba chi tiết tinh tế giúp bước này hoạt động đáng tin cậy trên môi trường production:

- **`alter_job` bọc ngoài `schedule_in_database`:** `cron.schedule_in_database` (pg_cron ≥ 1.4) upsert theo `(name, owner)`, nhưng giữ nguyên cờ `active` của job đã tồn tại—vì vậy Nitrobase thiết lập tường minh `active` thông qua `cron.alter_job`.
- **Điểm dị biệt về `username` khi không phải superuser:** Trên Postgres được quản lý (managed Postgres), `pg_cron` từ chối *mọi* tham số `username` khác null từ một non-superuser—ngay cả khi bạn truyền vào chính username của nó. Nitrobase kiểm tra `rolsuper` trước, truyền `null` khi đích là non-superuser, khử trùng lặp các tên bị đụng độ giữa các owner được gộp (`${name}-${job.jobid}`), và cho phép bạn import các job ở trạng thái **tạm dừng** (`active := false`) để các lịch trình được migrate không chạy sớm vào các endpoint đang hoạt động.
- **Che giấu secret khỏi các lệnh cron và thông báo lỗi:** Các job `pg_cron` trên Supabase thường nhúng `Authorization: Bearer <jwt>` hoặc các key `sb_secret_...` cho các lệnh gọi `pg_net`. Nitrobase quét các lệnh của job (`cronCommandSecrets`) để đăng ký những token đó với bộ che giấu (redactor) khi chạy và loại bỏ các chuỗi SQL literal trong dấu nháy cũng như bearer token khỏi mọi dòng log `cronErrorDetail`.

## 3. Cái bẫy reset owner của Storage S3 `PutObject`

Supabase Storage lưu trữ file nhị phân trong S3 (hoặc bộ nhớ tương thích S3 cục bộ) và lưu metadata của file (`id`, `owner`, `user_metadata`, `bucket_id`) trong `storage.objects`.

Khi export một ứng dụng self-hosted trở lại Supabase Cloud (`supabase-export.ts`), Nitrobase nạp `storage.objects` cùng bản data dump trước, rồi mới sao chép các file trong bucket qua `rclone` thông qua giao thức S3 của Supabase.

Vấn đề nằm ở chỗ: **mỗi lệnh S3 `PutObject` gửi tới Supabase Storage đều upsert bản ghi `storage.objects` tương ứng—và reset lại `owner` cùng user metadata của nó.** Nếu bạn dừng lại ngay sau khi chạy `rclone`, mọi file đều tồn tại trên đĩa, nhưng các policy RLS kiểm tra `owner = auth.uid()` sẽ âm thầm bị hỏng!

Nitrobase chụp lại (snapshot) `owner` và user metadata *trước* khi sao chép S3 rồi khôi phục chúng sau đó—giúp mọi bản ghi `storage.objects` khớp với file nhị phân đã upload mà vẫn giữ nguyên vẹn quyền sở hữu ban đầu.

## 4. Các kiểm tra chặn trước (preflight blockers) trước khi di chuyển dù chỉ một byte

Các đợt migration thất bại thường gây lãng phí thời gian nhất khi chúng gãy ở phút thứ 40. Trước khi một job đồng bộ bắt đầu, Nitrobase chạy các bước kiểm tra preflight thuần túy (`supabase-preflight.ts`), được chia thành **hard blockers** (từ chối khởi chạy) và **explicit warnings** (hiển thị trước khi xác nhận):

```text
Preflight facts (source + target)
   │
   ├── Hard Blockers (refuse to start)
   │     ├── Postgres major downgrade (sourceMajor > targetMajor)
   │     ├── Target free disk < (dbBytes + storageBytes) * diskFactor
   │     ├── Export target not empty (user tables/functions, auth.users,
   │     │   storage.buckets/objects, vault.secrets, or Edge Functions exist)
   │     └── Export DB user lacks CREATE / rolcreaterole, or staging schema prefix taken
   │
   └── Explicit Warnings (surface before confirm)
         ├── Vault secrets: import copies pgsodium root key if available;
         │   export NEVER overwrites Cloud's pgsodium root key
         ├── Hardcoded *.supabase.co references in cron jobs, triggers, or functions
         ├── Non-base Postgres extensions & custom role passwords
         └── Edge Functions deployed without JWT verification (verify_jwt: false)
```

Hãy chú ý sự bất đối xứng minh bạch đối với **Vault (`pgsodium`)**: khi import từ Cloud vào một instance self-hosted mới, Nitrobase sẽ cảnh báo liệu root key mã hóa của dự án có thể sao chép được hay không để các Vault secret vẫn đọc được. Khi export *lên* Supabase Cloud, Nitrobase chủ động không bao giờ sao chép Vault secrets—việc ghi đè `pgsodium` root key của một dự án hosted (`PUT /pgsodium`) vẫn đang mang tính thử nghiệm và có thể khiến dữ liệu được mã hóa bằng key cũ trở nên không thể đọc được.

## Những gì pipeline migration này vẫn chưa thể tự động hóa

Do các API key (`anon`, `service_role`) và auth JWT secret khác nhau giữa các dự án, các phiên người dùng đang hoạt động (active user sessions) sẽ không giữ nguyên vẹn sau khi chuyển đổi (`CLOUD_WARN_SESSIONS`), và mọi URL `*.supabase.co` bị hardcode bên trong trigger, webhook hoặc frontend client vẫn cần được cập nhật sau khi di chuyển.

## Checklist của tôi trước khi migrate một dự án Supabase

- Kiểm tra phiên bản chính (major version) của Postgres đích phải `>=` phiên bản chính của nguồn và ổ đĩa đích còn đủ dung lượng dự phòng (vùng đệm `diskFactor` cho các bản dump + storage)
- Tách riêng các bản dump `roles`, `schema` và `data` với các danh sách loại trừ schema khác nhau—giữ lại dữ liệu `auth` và `storage` trong khi loại trừ `*.schema_migrations` / `storage.migrations`
- Migrate các job `pg_cron` qua `cron.schedule_in_database` + `cron.alter_job` (ở chế độ `paused` trước) và lọc sạch bearer token khỏi log migration
- Snapshot và khôi phục metadata `owner`/user của `storage.objects` nếu upload file thông qua S3 API của Supabase Storage
- Rà soát `vault.secrets`, các role tùy chỉnh, các extension không mặc định, secret của Edge Function (`verify_jwt`) và các URL `*.supabase.co` bị hardcode trước khi thực hiện cutover

Di chuyển dữ liệu Postgres chỉ là phần dễ. Bảo toàn được role, lịch trình cron, quyền sở hữu storage và các ranh giới mã hóa mới là yếu tố giúp ứng dụng tiếp tục chạy ổn định sau khi trỏ lại DNS.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
