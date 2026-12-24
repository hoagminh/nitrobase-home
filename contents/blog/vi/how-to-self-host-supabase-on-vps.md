---
title: Cách Self-Host Supabase trên mọi VPS trong 5 phút (Hướng dẫn Production)
description: Hướng dẫn chi tiết cách tự host Supabase trên VPS Ubuntu hoặc Debian (Hetzner, DigitalOcean, Vultr) với Docker tự động, HTTPS Traefik v3, khóa bí mật ES256 và sao lưu xác minh bằng Nitrobase.
publishedAt: 2026-12-19
updatedAt: 2026-12-20
author: nitrobase
category: tutorial
tags:
  - supabase
  - self-hosting
  - vps
  - docker
  - traefik
  - postgresql
coverImage: /uploads/nitrobase-self-host-supabase-vps-2026-12-19.png
featured: false
draft: false
---

**Tóm tắt (TL;DR):** Để tự host Supabase trên VPS Ubuntu hoặc Debian cho môi trường production mà không phải sửa tay file `.env` hay cấu hình SSL Traefik thủ công, hãy cài đặt [Nitrobase](/vi/docs/getting-started/quickstart-vps), kết nối máy chủ qua SSH và triển khai bản phát hành Supabase chính thức (`v1.YY.MM`) chỉ với 1 click. Nitrobase tự động thiết lập Docker CE, HTTPS Traefik v3 (hoặc Cloudflare Tunnel), khóa API ES256/HS256, sao lưu mã hóa lên S3/R2/B2 và kiểm thử khôi phục Restore Drills cô lập.

Tự host Supabase giúp bạn làm chủ 100% dữ liệu, chi phí VPS cố định và toàn quyền kiểm soát PostgreSQL cùng các extension. Clone repo `supabase/supabase` rồi chạy `docker compose up -d` mới chỉ dựng được container; để chạy production ổn định, bạn vẫn cần thay toàn bộ khóa demo mặc định, cấu hình chứng chỉ TLS, cập nhật bản phát hành hàng tháng an toàn và xác minh bản sao lưu thực sự khôi phục được.

Dưới đây là cấu hình VPS khuyến nghị, khác biệt vận hành so với Docker Compose thuần và quy trình thiết lập trên Hetzner, DigitalOcean, Vultr, Linode hoặc bất kỳ máy chủ Linux nào.

## Yêu cầu cấu hình VPS khi Self-Host Supabase

Một cụm Supabase hoàn chỉnh gồm PostgreSQL (kèm `pgvector`), Supavisor connection pooler, Kong API Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions và Supabase Studio. Ở trạng thái chờ (idle), hệ thống tiêu thụ khoảng 1.0–1.5 GB RAM.

| Mức tải | Cấu hình tối thiểu | Cấu hình khuyến nghị | Chi phí VPS ước tính | Phù hợp cho |
| --- | --- | --- | --- | --- |
| **Dev & Staging** | 2 vCPU, 2 GB RAM (+2 GB swap), 40 GB SSD | 2 vCPU, 4 GB RAM, 40 GB NVMe | $4–$12 / tháng | Dự án cá nhân, môi trường staging, thử nghiệm |
| **Production SaaS** | 2 vCPU, 4 GB RAM, 80 GB NVMe | 4 vCPU, 8 GB RAM, 160 GB NVMe | $12–$28 / tháng | Ứng dụng web/mobile production, Auth & Storage thường xuyên |
| **Postgres nặng / pgvector** | 4 vCPU, 8 GB RAM, 160 GB NVMe | 8 vCPU, 16 GB RAM, 320 GB NVMe | $28–$60 / tháng | Tìm kiếm vector, Realtime đồng thời cao, phân tích dữ liệu |

:::tip[Hệ điều hành hỗ trợ]
Sử dụng máy chủ sạch Ubuntu 22.04 / 24.04 LTS hoặc Debian 12 có quyền SSH root hoặc `sudo`. Luôn bật thêm 2 GB swap trên máy chủ 2 GB RAM để tránh tràn bộ nhớ khi kéo Docker image hoặc chạy `pg_dumpall`.
:::

## Tự chạy Docker Compose thủ công so với Nitrobase

Quản lý Supabase qua bảng điều khiển chuyên dụng thay đổi sáu hạng mục vận hành so với quản lý file Docker Compose rời rạc:

| Khía cạnh vận hành | `docker compose` thủ công | Bảng điều khiển Nitrobase |
| --- | --- | --- |
| **Khóa bí mật & API Keys** | Rất dễ sót khóa demo mặc định trong `.env.example` | Tự động sinh khóa mật mã mạnh, lưu trong kho mã hóa AES-256-GCM |
| **Khóa ES256 trên Supabase `v1.26.04+`** | Phải tự tạo JWKS và cấu hình `overlay-api-keys.yml` | Tự động sinh `sb_publishable_...`, `sb_secret_...` và `JWT_KEYS` ES256 |
| **HTTPS & Reverse Proxy** | Tự cấu hình Nginx/Caddy/Traefik và gia hạn chứng chỉ | Tự động hóa Traefik v3 Let's Encrypt hoặc [Cloudflare Tunnel](/vi/docs/server-networking/cloudflare-tunnel) không cần mở port |
| **Sao lưu Database & Storage** | Script `pg_dump` dễ bỏ sót roles, vault và file storage | Kết hợp `pg_dumpall` nhất quán + storage trong file `.tar.zst` đẩy lên S3, Cloudflare R2 hoặc Backblaze B2 |
| **Kiểm chứng bản sao lưu** | Hầu như không kiểm thử cho tới khi xảy ra sự cố | Tự động chạy [Restore Drills](/vi/docs/backup-recovery/restore-drills) trong container cô lập |
| **Chuyển từ Supabase Cloud** | Dump dữ liệu, đối chiếu schema và đồng bộ storage thủ công | Tích hợp sẵn [Supabase Cloud Sync](/vi/docs/guides/supabase-cloud-sync) |

## Bước 1: Cài đặt Nitrobase lên VPS

SSH vào máy chủ Ubuntu hoặc Debian của bạn, tải script cài đặt chính thức và kiểm tra nội dung trước khi chạy (hoặc xem mã nguồn tại [scripts/install.sh trên GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

Trình cài đặt kiểm tra điều kiện môi trường, cài Docker nếu chưa có, tạo `ENCRYPTION_KEY` ngẫu nhiên và khởi chạy bảng điều khiển Nitrobase. Khi hoàn tất, mở đường dẫn dashboard hiển thị trên terminal và tạo tài khoản quản trị.

Nếu không muốn chạy shell script trực tiếp trên host, bạn có thể triển khai bằng Docker installer image chính thức (`ghcr.io/aydengroup/nitrobase-installer:latest`) hoặc xem hướng dẫn thủ công tại [tài liệu Quickstart on VPS](/vi/docs/getting-started/quickstart-vps).

## Bước 2: Kết nối & Bootstrap máy chủ đích

Bạn có thể triển khai Supabase ngay trên VPS đang chạy Nitrobase hoặc kết nối thêm các VPS từ xa qua SSH:

1. Mở **Servers -> Add Server** trong giao diện Nitrobase.
2. Nhập địa chỉ IP, cổng SSH và khóa SSH (Nitrobase xác thực host key qua SSH2 TOFU fingerprint).
3. Nhấn **Bootstrap Server** để cài đặt Docker CE, cô lập mạng ứng dụng tại `/etc/nitrobase/apps` và thiết lập Traefik v3 kèm HTTPS Let's Encrypt.

:::note[Không muốn mở port 80/443 ra internet?]
Nếu VPS nằm sau tường lửa nghiêm ngặt hoặc bạn muốn ẩn cổng công khai, hãy bật chế độ **Tunnel-Only** dùng [Cloudflare Tunnel](/vi/docs/server-networking/cloudflare-tunnel) ngay khi thêm máy chủ.
:::

## Bước 3: Triển khai trọn bộ Supabase chỉ với 1 click

1. Vào **Apps -> Deploy New App** và chọn **Supabase**.
2. Chọn máy chủ đích và chọn phiên bản phát hành hàng tháng chính thức (ví dụ `v1.26.04` trở lên).
3. Nhập tên miền của bạn (ví dụ `supabase.yourdomain.com`). Trỏ bản ghi DNS `A` về IP của VPS trước để Let's Encrypt cấp chứng chỉ SSL ngay lập tức.
4. Nhấn **Deploy**.

Trong lúc triển khai, Nitrobase sẽ:
- Kéo đúng bộ Docker image đã kiểm thử của phiên bản `supabase/supabase`.
- Sinh mới toàn bộ `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY` và mật khẩu Studio (không dùng khóa demo mặc định).
- Cấu hình khóa bất đối xứng ES256 `JWT_KEYS` / `JWT_JWKS`, `SUPABASE_PUBLISHABLE_KEY` và `SUPABASE_SECRET_KEY` kèm `overlay-api-keys.yml` trên `v1.26.04+`.
- Stream log triển khai theo thời gian thực qua SSE và kiểm tra health check trước khi đánh dấu dịch vụ sẵn sàng.

Các tab quản trị chuyên sâu (trình quản lý Edge Functions, SQL Runner có audit và công cụ Storage Repair) được trình bày trong [tài liệu Self-Hosting Supabase](/vi/docs/guides/supabase-self-hosting).

## Bước 4: Thiết lập Sao lưu mã hóa & Restore Drills tự động

Chỉ chạy `pg_dump` trên một database là không đủ cho Supabase vì nó bỏ sót Postgres roles, `pg_cron`, quyền sở hữu Storage và khóa trong Vault. Xem phân tích chi tiết tại [Tại sao chỉ dùng `pg_dump` làm hỏng Supabase migrations, roles, storage và Vault](/vi/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).

Để thiết lập sao lưu có kiểm chứng trên Nitrobase:

1. Vào **Backups -> Destinations** và kết nối bucket tương thích S3 (Cloudflare R2, Backblaze B2, AWS S3 hoặc MinIO).
2. Mở ứng dụng Supabase -> **Backups**, đặt lịch sao lưu hàng ngày và chính sách lưu giữ. Nitrobase tạo bản `pg_dumpall` nhất quán kèm toàn bộ storage volume vào một gói nén `.tar.zst`.
3. Bật **Automated Restore Drills** để Nitrobase định kỳ khởi tạo container tạm thời cô lập, khôi phục bản sao lưu mới nhất, kiểm tra toàn vẹn dữ liệu và cảnh báo ngay nếu có lỗi mà không chạm tới database production. Xem chi tiết cơ chế tại [Automated Restore Drills trong Nitrobase v0.3.0](/vi/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).

## Bước 5: Di chuyển dự án đang chạy từ Supabase Cloud

Nếu bạn đang dùng Supabase Cloud và bắt đầu gặp giới hạn chi phí compute hoặc băng thông egress, Nitrobase tích hợp sẵn [Supabase Cloud Sync](/vi/docs/guides/supabase-cloud-sync). Công cụ thực hiện import có hướng dẫn một lần (database, storage buckets và Edge Functions) sang bản tự host để bạn kiểm thử đầy đủ trên staging trước khi lên lịch chuyển đổi ngắn cho DNS và API keys.

## Câu hỏi thường gặp (FAQ)

### Tự host Supabase trên VPS cần bao nhiêu RAM?
Một cụm Supabase đầy đủ dùng khoảng 1.0–1.5 GB RAM ở trạng thái chờ. Bạn nên dùng tối thiểu 2 GB RAM + 2 GB swap cho môi trường dev/staging và 4 GB đến 8 GB RAM cho production.

### Self-host Supabase có miễn phí không?
Có. Cả Supabase lẫn Nitrobase đều có thể tự host miễn phí trên hạ tầng của riêng bạn. Bạn chỉ trả phí thuê VPS (thường $5–$20/tháng trên Hetzner, DigitalOcean hoặc Vultr) cùng vài đô la mỗi tháng cho lưu trữ backup S3/R2 ngoài máy chủ.

### Có thể chạy nhiều instance Supabase hoặc ứng dụng khác trên cùng một VPS không?
Có. Nitrobase cô lập từng ứng dụng trong thư mục và Docker network riêng sau Traefik v3, nên bạn có thể chạy Supabase cùng ứng dụng Git/Next.js, Redis, n8n hoặc PocketBase miễn là VPS đủ RAM.

### Nitrobase nâng cấp Supabase như thế nào mà không làm hỏng file `.env`?
Nitrobase cố định theo các bản phát hành hàng tháng chính thức của `supabase/supabase`, giữ lại các khóa bí mật trong vault mã hóa khi nâng cấp và hỗ trợ rollback theo chính sách nếu health check thất bại.

### AI coding agent có thể quản trị VPS chạy Supabase tự host không?
Có. Nitrobase tích hợp sẵn [Model Context Protocol (MCP) server](/vi/docs/api-reference/mcp-server) với phân quyền RBAC chi tiết, cho phép các AI agent như Cursor hay Claude Code xem log, kiểm tra sức khỏe hệ thống và thực thi tác vụ được cấp phép mà không cần quyền SSH root trực tiếp.
