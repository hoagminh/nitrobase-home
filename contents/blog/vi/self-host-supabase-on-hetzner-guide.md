---
title: "Hướng dẫn tự lưu trữ Supabase trên Hetzner Cloud (2026): Chọn CAX vs. CPX, Cloudflare Tunnel & Backup R2"
description: "Hướng dẫn thực chiến tự lưu trữ Supabase trên Hetzner Cloud với Nitrobase — chọn cấu hình CAX ARM64 vs. CPX x86, thiết lập Hetzner Cloud Firewall, định tuyến Cloudflare Tunnel không mở cổng web công khai và sao lưu lên Cloudflare R2 kèm Restore Drills."
publishedAt: "2026-12-26"
author: "nitrobase"
category: "tutorial"
tags:
  - "supabase"
  - "hetzner"
  - "self-hosting"
  - "cloudflare-tunnel"
  - "cloudflare-r2"
  - "vps"
coverImage: "/uploads/blog-self-host-supabase-hetzner-cover.jpg"
featured: true
draft: false
---

**Tóm tắt nhanh (TL;DR):** Để tự lưu trữ Supabase trên Hetzner Cloud với chi phí cố định hàng tháng, hãy tạo máy chủ CAX21 (4 vCPU ARM64, 8 GB RAM) tại EU hoặc CPX31 (4 vCPU AMD x86, 8 GB RAM) tại EU/US/SG chạy Ubuntu 24.04 LTS. Khóa cổng `80` và `443` trong Hetzner Cloud Firewall, triển khai phiên bản Supabase ghim sẵn (`v1.YY.MM`) qua [Nitrobase](/vi/docs/getting-started/quickstart-vps), định tuyến Studio/API bằng Cloudflare Tunnel (chế độ `Tunnel only`), và hẹn lịch sao lưu `.tar.zst` sang Cloudflare R2 kèm Restore Drills tự động.

Hetzner Cloud là lựa chọn phổ biến để tự lưu trữ Supabase nhờ ổ NVMe nhanh, giá RAM thấp và 20 TB băng thông đi kèm tại các node EU. Tuy nhiên phần cứng rẻ mới chỉ là điểm khởi đầu. Để vận hành Supabase an toàn, bạn vẫn cần quy tắc SSH/firewall chặt, secrets sinh mật mã thay cho mặc định, sao lưu khác nhà cung cấp và cách kiểm chứng bản sao lưu thực sự khôi phục được.

## Chọn cấu hình Hetzner phù hợp: CAX (ARM64) vs. CPX (x86_64)

*Lưu ý về giá: Các khoảng giá dưới đây chỉ mang tính tham khảo (chưa gồm VAT). Luôn đối chiếu giá hiện hành, tình trạng khu vực và hạn mức băng thông trực tiếp trên [Hetzner Cloud](https://www.hetzner.com/cloud) trước khi khởi tạo, vì các node tại US và Singapore thường có giá cao hơn và ít băng thông đi kèm hơn so với EU.*

Theo mức ước lượng tham khảo với cấu hình mặc định, một stack Supabase đầy đủ thường dùng khoảng 1.0–1.5 GB RAM khi nhàn rỗi, nhưng thực tế sẽ thay đổi theo phiên bản, các dịch vụ bật kèm và cấu hình bộ nhớ PostgreSQL (xem [Hướng dẫn tự lưu trữ Supabase](/vi/docs/guides/supabase-self-hosting)). Các bản Nitrobase hiện tại và Docker image chính thức của Supabase đều hỗ trợ `amd64` và `arm64`, nhưng bạn vẫn nên kiểm tra tương thích `linux/arm64` cho mọi container hoặc extension tùy biến chạy cùng máy:

| Gói Hetzner | Kiến trúc & Khu vực | Cấu hình | Giá tham khảo riêng khu vực EU (US/SG cao hơn) | Phù hợp điển hình |
| --- | --- | --- | --- | --- |
| **CAX11** | Ampere ARM64 (EU) | 2 vCPU, 4 GB RAM, 40 GB NVMe | ~$4–$5 / tháng (EU) | Staging, môi trường dev, dự án cá nhân nhẹ |
| **CPX21** | AMD x86_64 (EU / US / SG) | 3 vCPU, 4 GB RAM, 80 GB NVMe | ~$8–$11 / tháng (EU) | 1 ứng dụng production nhỏ hoặc staging tại US/SG |
| **CAX21** | Ampere ARM64 (EU) | 4 vCPU, 8 GB RAM, 80 GB NVMe | ~$7–$9 / tháng (EU) | Cân bằng tốt giữa RAM và chi phí cho Supabase EU + Restore Drills |
| **CPX31** | AMD x86_64 (EU / US / SG) | 4 vCPU, 8 GB RAM, 160 GB NVMe | ~$16–$22 / tháng (EU) | Supabase production tại US/SG hoặc cần chạy thêm container chỉ có x86 |
| **CAX31 / CPX41** | ARM64 (EU) / x86 (Tất cả) | 8 vCPU, 16 GB RAM, 160–240 GB NVMe | ~$14–$35 / tháng (EU) | `pgvector` nặng, chạy nhiều dự án, Realtime đồng thời cao |

:::tip[Kiểm tra tương thích ARM64 (`CAX`)]
Hãy kiểm tra mọi container image và Postgres extension trong stack của bạn đều có bản build `linux/arm64` trước khi chọn `CAX`. Chọn `CPX` (x86_64) nếu bạn cần khu vực US/Singapore hoặc dùng image chỉ hỗ trợ `linux/amd64`.
:::

## Kiến trúc tham chiếu: 0 cổng web mở công khai + Backup R2 không tốn phí egress

Thay vì mở trực tiếp cổng `80` và `443` trên IP công khai của VPS — nơi bot quét tự động liên tục dò lỗ hổng — bạn có thể kết hợp Hetzner Cloud Firewall với [Cloudflare Tunnel tích hợp trong Nitrobase](/vi/docs/server-networking/cloudflare-tunnel) và [đích sao lưu Cloudflare R2](/vi/docs/backup-recovery/destinations):

![Kiến trúc VPS Hetzner Cloud khóa cổng 80/443, mạng riêng nitrobase-tunnel, Supabase stack và sao lưu Cloudflare R2](/uploads/blog-hetzner-tunnel-r2-architecture.jpg)

## Bước 1: Tạo server Hetzner & Hetzner Cloud Firewall

1. Trong **Hetzner Cloud Console**, tạo server chạy Ubuntu 24.04 LTS (hoặc Debian 12), gắn SSH public key (tắt đăng nhập SSH bằng mật khẩu) và bật IPv4 (server chỉ có IPv6 sẽ cần cấu hình NAT64 thêm để kéo image từ Docker Hub/GHCR).
2. Tạo và gắn Hetzner Cloud Firewall:
   - **Cloudflare Tunnel Only (khuyên dùng):** Chỉ mở TCP `22` (SSH) giới hạn theo đúng IP quản trị hoặc dải CIDR của bastion/VPN có đường kết nối thực tế tới VPS (nếu sau đó chuyển SSH sang Tailscale, lưu lượng đi qua giao diện Tailscale chứ không qua cổng công khai `22`, lúc đó có thể đóng luôn cổng `22` công khai). Để đóng hoàn toàn TCP `80` và `443`.
   - **Traefik v3 Let's Encrypt HTTPS trực tiếp:** Mở TCP `22` (giới hạn IP/CIDR quản trị), TCP `80` và TCP `443`.
   - Giữ mở toàn bộ chiều ra (outbound) để Docker, `cloudflared` và `rclone` kết nối tới registry, Cloudflare Edge và R2.
3. Với máy 4 GB RAM, nên tạo thêm 2 GB swap để hấp thụ các đợt kéo image và đỉnh RAM khi chạy `pg_dumpall`:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Bước 2: Kiểm tra mã nguồn & cài đặt Nitrobase

Trước khi chạy bất kỳ script nào bằng `sudo`, hãy tải về, xem kỹ script sẽ cài đặt và thay đổi những gì (Docker CE, `/opt/nitrobase`, `.env`, compose stack), và đối chiếu với bản phát hành gắn thẻ trên [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) hoặc [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
# Chỉ chạy sau khi đã kiểm tra kỹ nội dung script
sudo bash install.sh
```

Nếu không muốn chạy shell script trực tiếp trên host, bạn có thể dùng **Docker installer image** chính thức (`ghcr.io/aydengroup/nitrobase-installer:latest`) theo hướng dẫn tại [VPS Quickstart Guide](/vi/docs/getting-started/quickstart-vps). Cả hai cách đều tạo cùng cấu trúc `/opt/nitrobase` với file `.env` quyền `0600` và sinh `ENCRYPTION_KEY` lưu trên máy chủ; hãy lưu một bản sao khóa này vào trình quản lý mật khẩu để dùng khi khôi phục thảm họa.

## Bước 3: Triển khai bản Supabase ghim phiên bản cố định

1. Mở giao diện Nitrobase, kiểm tra server Localhost (hoặc server Hetzner kết nối qua SSH) đã sẵn sàng và vào **Apps → New App → Supabase**.
2. Chọn một bản phát hành hàng tháng chính thức của `supabase/supabase` (`v1.YY.MM`).
3. Nitrobase tự động ghi đè toàn bộ giá trị demo mặc định bằng secrets sinh mật mã (`POSTGRES_PASSWORD`, `JWT_SECRET`, khóa HS256, và từ `v1.26.04+` sinh thêm khóa bất đối xứng ES256 `JWT_KEYS` / `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY`).

Xem chi tiết danh sách dịch vụ, SQL Runner, tab Edge Functions và công cụ Storage Repair trong [Hướng dẫn tự lưu trữ Supabase](/vi/docs/guides/supabase-self-hosting) và [Cách tự lưu trữ Supabase trên mọi VPS trong 5 phút](/vi/blog/how-to-self-host-supabase-on-vps).

## Bước 4: Đưa Supabase ra ngoài qua Cloudflare Tunnel (không mở cổng web công khai)

Nitrobase cô lập lưu lượng tunnel trên một mạng Docker riêng (`nitrobase-tunnel`, mặc định `172.31.254.0/29`) chỉ dùng chung giữa `nitrobase-traefik` (`172.31.254.2:8081`) và `nitrobase-cloudflared`:

1. Trong **Cloudflare Zero Trust → Networks → Tunnels**, tạo một remotely managed tunnel (`cloudflared`) và sao chép connector token.
2. Trong Nitrobase, vào **Server → Settings → Cloudflare Tunnel**:
   - Dán connector token (được lưu tại `/etc/nitrobase/tunnel/cloudflared.env` quyền `0600` và mã hóa at rest trong PostgreSQL).
   - Bật tunnel và bật **Tunnel only** để Traefik không bind cổng công khai `80`/`443`.
3. Trong Cloudflare Zero Trust, tạo các Public Hostname (ví dụ `api.yourdomain.com` và `studio.yourdomain.com`) trỏ tới:

```text
http://nitrobase-traefik:8081
```

4. Trong tab **Domains** của ứng dụng Supabase trên Nitrobase, thêm các tên miền trên và đánh dấu **Via Cloudflare Tunnel**.

Vì tên miền đi qua tunnel chỉ gắn vào entrypoint riêng `:8081`, không ai có thể vượt qua Cloudflare WAF hay Cloudflare Access bằng cách gửi request thẳng tới IP công khai của VPS Hetzner. Xem chi tiết thiết kế mạng tại [Tôi muốn HTTPS trên VPS mà không mở cổng 80 và 443](/vi/blog/i-wanted-https-on-my-vps-without-opening-ports-80-and-443-30i2).

:::tip[Bảo vệ Supabase Studio bằng Cloudflare Access]
Khi `studio.yourdomain.com` đã đi qua Cloudflare Tunnel, hãy đặt thêm chính sách **Cloudflare Access** (OTP email, GitHub hoặc Google) phía trước Studio để bảng quản trị database không bao giờ lộ trực tiếp ra internet công cộng.
:::

## Bước 5: Cấu hình sao lưu sang Cloudflare R2 & Restore Drills tự động

Snapshot của Hetzner nằm trong cùng tài khoản nhà cung cấp. Kết hợp Hetzner với Cloudflare R2 giúp bạn có bản sao lưu khác nhà cung cấp mà không tốn phí egress từ R2 — tuy nhiên lưu ý rằng Restore Drills vẫn tải archive về VPS và tiêu tốn băng thông nhận, thời gian cùng dung lượng đĩa tạm (mặc định bước preflight yêu cầu tối thiểu `4×` kích thước archive cộng `1024 MiB` dung lượng trống, xem [Automated Restore Drills](/vi/docs/backup-recovery/restore-drills)):

1. Trong Cloudflare Dashboard, tạo một **R2 bucket** (ví dụ `nitrobase-backups`) và tạo R2 API token giới hạn quyền (chỉ Object Read & Write cho đúng bucket đó).
2. Trong Nitrobase, vào **Data → Destinations → Add destination**, chọn **Cloudflare R2**, nhập Account ID 32 ký tự, tên bucket cùng Access Key/Secret và bấm **Test** (Nitrobase chạy kiểm tra **Write → Read → Delete** thông qua container `rclone/rclone:1.71.1`).
3. Tại tab **Backups** của ứng dụng Supabase:
   - Chọn đích R2, đặt lịch cron hàng ngày (ví dụ `0 3 * * *`) và số lượng lưu giữ (ví dụ giữ `14` bản gần nhất).
   - Bật **Scheduled Restore Drills** (chạy tối đa 1 lần mỗi `BACKUP_DRILL_MIN_INTERVAL_MINUTES`, mặc định 24 giờ).

Ở mỗi lần sao lưu, Nitrobase tạm dừng các dịch vụ ghi (writer services) trước trong khi giữ PostgreSQL chạy, thực hiện `pg_dumpall` nhất quán, đóng gói volumes cùng `env.enc` mã hóa thành archive `.tar.zst` kèm `manifest.json` (SHA-256 từng thành phần) rồi tải lên R2. Ở mỗi [Automated Restore Drill](/vi/docs/backup-recovery/restore-drills), Nitrobase tải archive từ R2, kiểm tra SHA-256, khởi chạy một bản sao tạm cô lập **chỉ gồm tầng database**, so khớp chính xác số dòng từng bảng PostgreSQL cùng số tệp/byte mọi volume, ghi báo cáo kiểm toán rồi xóa bản sao tạm — không chạm vào production. *(Lưu ý: Restore Drills kiểm chứng khả năng khôi phục và toàn vẹn dữ liệu, chưa khởi chạy Kong, Auth, PostgREST hay Edge Functions để chạy HTTP smoke test end-to-end.)*

## Các đánh đổi & Khi nào KHÔNG nên dùng 1 VPS Hetzner đơn lẻ

Một VPS Hetzner đơn lẻ quản lý bằng Nitrobase có những giới hạn rõ ràng:

- **Điểm lỗi đơn (Single-node failure domain):** Nếu máy chủ Hetzner gặp bảo trì phần cứng hoặc sự cố trung tâm dữ liệu, hệ thống Supabase sẽ gián đoạn cho đến khi node hoạt động lại hoặc bạn khôi phục từ R2 sang VPS mới.
- **Snapshot backup vs. PITR liên tục:** Backup `.tar.zst` đồng bộ trạng thái mang lại điểm khôi phục theo ngày/giờ nhất quán, không phải Point-in-Time Recovery từng giây bằng WAL streaming.
- **Độ trễ & băng thông theo khu vực:** Mức giá tốt nhất và 20 TB băng thông của Hetzner nằm ở EU (Đức/Phần Lan). Nếu phần lớn người dùng ở Bắc Mỹ hoặc châu Á – Thái Bình Dương, hãy đo độ trễ tới Ashburn, Hillsboro hoặc Singapore trước và tính đến hạn mức 1–2 TB băng thông tại các vùng này.
- **Bảo trì OS & tuân thủ:** Bạn vẫn chịu trách nhiệm cập nhật bảo mật hệ điều hành, hardening SSH, giám sát uptime bên ngoài và các chứng nhận như SOC2/HIPAA. Xem bảng tính chi phí chi tiết tại [So sánh chi phí Supabase Cloud vs. Self-Hosted (2026)](/vi/blog/supabase-cloud-vs-self-hosted-cost-guide) và [So sánh Nitrobase vs Coolify vs Dokploy](/vi/blog/nitrobase-vs-coolify-vs-dokploy-supabase).

## Câu hỏi thường gặp (FAQ)

### Nên chọn Hetzner CAX (ARM64) hay CPX (x86_64) cho Supabase?
Tại khu vực EU, CAX21 (4 vCPU ARM64, 8 GB RAM) thường là lựa chọn cân bằng tốt giữa RAM và chi phí, miễn là mọi image và extension trong stack của bạn đều hỗ trợ `arm64`. Chọn CPX31 (x86_64) nếu cần server tại US/Singapore hoặc chạy thêm container chỉ có bản build `linux/amd64`.

### Cần bao nhiêu RAM và dung lượng đĩa trên Hetzner để chạy Supabase kèm Restore Drills?
Stack Supabase ít tải có thể chạy trên 4 GB RAM (`CAX11` hoặc `CPX21` kèm 2 GB swap), nhưng 8 GB RAM (`CAX21` hoặc `CPX31`) là mức an toàn hơn cho production tùy theo lưu lượng truy vấn và `shared_buffers` của Postgres. Ngoài RAM, hãy tính đủ ổ NVMe cho kích thước backup vì Restore Drills mặc định yêu cầu ít nhất `4×` dung lượng archive cộng `1024 MiB` trống.

### Vì sao nên dùng Cloudflare R2 thay vì Hetzner Storage Box cho backup?
Cả hai đều hoạt động với Nitrobase (`rclone`), nhưng Cloudflare R2 tách bản sao lưu sang một nhà cung cấp cloud thứ hai và không thu phí egress khi tải về. Lưu ý Restore Drills vẫn tiêu tốn băng thông VPS, thời gian và dung lượng đĩa tạm khi tải các archive dung lượng lớn.

### Có thể dùng Traefik Let's Encrypt HTTPS trực tiếp thay vì Cloudflare Tunnel trên Hetzner không?
Có. Cloudflare Tunnel hoàn toàn là tùy chọn. Nếu bạn muốn kết nối trực tiếp không qua proxy Cloudflare (ví dụ để tránh giới hạn dung lượng upload trên gói Cloudflare Free đối với tệp Storage lớn), chỉ cần mở cổng `80` và `443` trên Hetzner Cloud Firewall để Traefik v3 của Nitrobase tự động cấp chứng chỉ Let's Encrypt.

### Điều gì xảy ra nếu VPS Hetzner bị hỏng hoàn toàn?
Miễn là bản sao lưu ứng dụng đã được đẩy sang Cloudflare R2 (và bạn đã lưu `ENCRYPTION_KEY` trong trình quản lý mật khẩu), bạn chỉ cần tạo một VPS Hetzner mới, cài Nitrobase, kết nối lại R2 và khôi phục toàn bộ stack Supabase từ archive `.tar.zst` đã kiểm chứng gần nhất.
