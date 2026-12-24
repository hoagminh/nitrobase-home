---
title: "So sánh chi phí Supabase Cloud vs. Self-Hosted (2026): Bài toán workload thực tế & Hướng dẫn migrate"
description: "Phân tích chi phí trung thực giữa Supabase Cloud (Pro, Team, Compute add-ons, Egress, PITR) và tự lưu trữ Supabase trên VPS $10–$48/tháng — gồm cả chi phí ẩn và quy trình migrate an toàn bằng Nitrobase Cloud Sync."
publishedAt: "2026-12-22"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "self-hosting"
  - "vps"
  - "cloud-cost"
  - "migration"
  - "postgresql"
coverImage: "/uploads/blog-supabase-cloud-vs-self-hosted-cost-cover.jpg"
featured: true
draft: false
---

**Tóm tắt nhanh (TL;DR):** Với một dự án MVP lưu lượng thấp trên Supabase Cloud Pro ($25/tháng, đã kèm $10 tín dụng compute), dùng bản managed thường hợp lý hơn khi tính cả thời gian kỹ sư vận hành. Bài toán chi phí thay đổi khi bạn cần Dedicated Compute add-ons ($60–$210+/tháng mỗi dự án), nhiều môi trường (prod và staging), băng thông uncached egress cao ($0.09/GB) hoặc gói Team ($599/tháng). Ở ngưỡng đó, một VPS $10–$48/tháng quản trị bằng Nitrobase (cộng ~$2–$10/tháng lưu backup S3 hoặc R2 ngoài máy chủ) có thể gánh nhiều workload production với chi phí phần cứng cố định.

Phần lớn bài so sánh chi phí Supabase self-hosted và cloud rơi vào hai thái cực: các bài đăng tuyên bố *"self-host rẻ hơn 90%"* nhưng bỏ quên backup, SMTP và giờ công bảo trì, hoặc bảng tính cloud lờ đi tốc độ tăng giá của Compute add-on theo từng dự án và phí egress khi vào production.

Dưới đây là phép tính từng hạng mục cho 4 nhóm workload phổ biến, các khoản chi phí phụ trợ bạn vẫn phải trả khi tự lưu trữ, những gì một VPS đơn lẻ không thay thế được, và cách migrate từ Supabase Cloud bằng [Supabase Cloud Sync của Nitrobase](/vi/docs/guides/supabase-cloud-sync).

## Bảng so sánh chi phí thực tế: Supabase Cloud vs. Self-Hosted VPS

*Số liệu lấy theo bảng giá niêm yết công khai tính đến tháng 12/2026 ([Bảng giá Supabase](https://supabase.com/pricing), [Hetzner Cloud](https://www.hetzner.com/cloud), [DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets)). Gói Supabase Pro ($25/tháng) và Team ($599/tháng) gồm một khoản tín dụng compute $10/tháng cho cả tổ chức, 8 GB ổ đĩa DB mỗi dự án (vượt mức $0.125/GB), 100 GB file storage (vượt mức $0.0213/GB) và 250 GB uncached egress (vượt mức $0.09/GB). Giá Hetzner EU chưa gồm VAT và quy đổi theo biên độ EUR–USD thông thường; node Hetzner tại Mỹ có giá cao hơn và hạn mức băng thông đi kèm thấp hơn.*

| Nhóm Workload | Phép tính Supabase Cloud / tháng | Phép tính Self-Hosted VPS + Nitrobase / tháng | Kết luận |
| --- | --- | --- | --- |
| **1. MVP đơn lẻ / Dự án cá nhân**<br>1 app, 2 GB RAM, 10 GB DB, 20 GB Storage, 100 GB egress | **~$30.25/tháng**<br>Pro ($25) + Small compute ($15) − $10 credit + 2 GB disk ($0.25) | **~$12–$26/tháng**<br>Hetzner EU CPX21 4 GB (~$10–$11) hoặc DO 4 GB ($24) + backup R2/B2 (~$1–$2) | **Nên ở lại Cloud** trừ khi bạn chạy từ 2 dự án trở lên hoặc cần toàn quyền VPS |
| **2. SaaS Production đang tăng trưởng**<br>1 prod (4 GB Dedicated) + 1 staging (Micro), 40 GB DB, 80 GB Storage, 400 GB uncached egress | **~$102.50/tháng** *(~$202.50/tháng nếu bật PITR 7 ngày)*<br>Pro ($25) + Medium ($60) + Micro ($10) − $10 credit + 32 GB disk ($4) + 150 GB egress ($13.50) | **~$21–$73/tháng**<br>Hetzner EU CPX31 8 GB (~$19–$22) hoặc DO 8 GB ($48) + backup R2/B2 (~$2–$5) + SMTP ($0–$20) | **Self-hosting bắt đầu có lợi**, đặc biệt khi egress hoặc số môi trường staging tăng |
| **3. Agency / Studio đa dự án**<br>3 app prod (2× 4 GB + 1× 8 GB), tổng 100 GB DB, 250 GB Storage, 1 TB uncached egress | **~$325/tháng** *(chưa gồm PITR)*<br>Pro ($25) + 2× Medium ($120) + Large ($110) − $10 credit + 76 GB disk ($9.50) + 150 GB storage ($3.20) + 750 GB egress ($67.50) | **~$60–$75/tháng**<br>2× Hetzner EU CPX31 hoặc 1× VPS 16 GB (~$35–$45) + backup R2/B2 (~$5–$10) + SMTP ($20) | **Self-hosting lợi thế rõ rệt.** Phần cứng cố định gánh nhiều stack và hàng TB băng thông |
| **4. Doanh nghiệp cần chuẩn tuân thủ / SOC2**<br>SOC2 Type II, SAML SSO, 8 GB Dedicated CPU, PITR 7 ngày | **~$799+/tháng**<br>Team ($599) + Large ($110) − $10 credit + PITR 7 ngày ($100) | **Phí VPS + chi phí audit & SRE**<br>Phần cứng chỉ ~$25–$65/tháng, nhưng audit SOC2, SSO và trực sự cố 24/7 đắt hơn nhiều | **Nên dùng Supabase Team** trừ khi tổ chức đã có sẵn hạ tầng đạt chuẩn SOC2/ISO |

### Ba yếu tố khiến hóa đơn Supabase Cloud tăng nhanh

Khi ứng dụng vượt qua giai đoạn lưu lượng ban đầu, ba hạng mục sau thường làm hóa đơn tăng nhanh hơn dự kiến:

1. **Dedicated Compute tính theo từng dự án:** Khoản tín dụng $10 chỉ đủ cho 1 instance Micro (1 GB RAM, CPU dùng chung). Khi nâng database production lên CPU riêng, giá bắt đầu từ Medium ($60/tháng) hoặc Large ($110/tháng) cho mỗi dự án, và thêm môi trường staging nghĩa là trả thêm một instance compute nữa.
2. **Uncached Egress ($0.09/GB):** Lưu lượng database, truy vấn API, Auth, Edge Functions và tải file Storage không qua cache đều tính chung vào hạn mức 250 GB. Phục vụ 1 TB lưu lượng uncached sẽ phát sinh thêm $67.50/tháng phí vượt mức, trong khi hầu hết VPS $10–$48/tháng đã đi kèm sẵn 4 TB đến 20 TB băng thông mỗi tháng.
3. **Point-in-Time Recovery (PITR) & Gói Team:** Bật PITR lưu giữ 7 ngày tốn thêm ~$100/tháng ($0.137/giờ), còn nâng lên gói Team để lấy SSO/SOC2 đẩy phí nền từ $25 lên $599/tháng. Compute và PITR add-on không bị giới hạn bởi tính năng Spend Cap mặc định của gói Pro.

## Các chi phí ẩn khi tự lưu trữ Supabase

So sánh hóa đơn cloud $100 với hóa đơn VPS $12 sẽ bỏ sót các dịch vụ phụ trợ bạn vẫn bắt buộc phải trả. Khi tự lưu trữ Supabase, hãy dự trù thêm 4 khoản sau:

| Hạng mục ẩn | Chi phí thực tế / tháng | Vì sao bắt buộc phải tính? |
| --- | --- | --- |
| **Lưu trữ Backup ngoài VPS (S3 / R2 / B2)** | **$1–$10/tháng** | Backup để chung trên VPS sẽ mất sạch khi VPS hỏng. Cloudflare R2 ($0.015/GB, miễn phí egress) hoặc Backblaze B2 ($0.006/GB) giúp lưu bản `.tar.zst` mã hóa an toàn bên ngoài. |
| **Email giao dịch (SMTP)** | **$0–$20/tháng** | GoTrue Auth tự lưu trữ cần nhà cung cấp SMTP uy tín (Resend, Postmark, AWS SES) cho email đăng ký, magic link và đặt lại mật khẩu. Không nên gửi mail Auth trực tiếp từ IP của VPS. |
| **Tài nguyên Control Plane & Giám sát** | **$0 bản quyền** (Nitrobase miễn phí tự lưu trữ) + dư địa RAM | Chạy cả Nitrobase và stack Supabase trên cùng một máy chủ nên có 4 GB RAM cho production (2 GB RAM + 2 GB swap phù hợp cho staging). |
| **Thời gian kỹ sư vận hành** | **1–3 giờ/tháng** (khi có tự động hóa) | Vá lỗi bảo mật hệ điều hành, kiểm tra firewall, xem báo cáo Restore Drill và lên kế hoạch nâng cấp Postgres vẫn thuộc trách nhiệm đội ngũ của bạn. |

:::note[Vì sao công cụ vận hành quyết định tổng chi phí sở hữu (TCO)]
Tự lưu trữ bằng Docker Compose thuần thường thua ở tổng chi phí sở hữu vì kỹ sư phải tốn cuối tuần sửa script `pg_dump` lỗi, xoay khóa `.env` hỏng hoặc chứng chỉ TLS hết hạn. Các PaaS đa năng như Coolify và Dokploy giúp bạn triển khai ứng dụng web. Nitrobase tập trung vào việc vận hành an toàn các backend tự lưu trữ: bản phát hành Supabase cố định (`v1.YY.MM`), điều phối sao lưu nhất quán, [Restore Drills tự động](/vi/docs/backup-recovery/restore-drills) và quản lý secrets mã hóa AES-256-GCM giúp giữ thời gian bảo trì mỗi tháng ở mức thấp. Xem bảng so sánh đầy đủ tại [So sánh Nitrobase vs. Coolify vs. Dokploy khi tự lưu trữ Supabase](/vi/blog/nitrobase-vs-coolify-vs-dokploy-supabase).
:::

## Những gì Self-Hosting (và Nitrobase) không thay thế

Trước khi rời Supabase Cloud, hãy tính rõ những cam kết managed mà bạn chấp nhận đánh đổi:

- **Point-in-Time Recovery (PITR) liên tục dựa trên WAL:** Nitrobase tạo bản sao lưu snapshot nhất quán (`pg_dumpall` + Storage volumes + `env.enc` đóng gói `.tar.zst`), không lưu trữ WAL liên tục theo từng giây. Chỉ số RPO (Recovery Point Objective) bằng chu kỳ lịch sao lưu bạn cấu hình.
- **High Availability đa vùng (Multi-AZ) tự động:** Nitrobase quản lý được nhiều VPS qua SSH, nhưng mỗi stack Supabase chạy trên một node đơn lẻ, không tự động failover đa khu vực.
- **Chứng chỉ tuân thủ có sẵn:** Khi tự lưu trữ, phạm vi đánh giá SOC2, ISO 27001 hay HIPAA thuộc về tổ chức của bạn và nhà cung cấp VPS.
- **Bảo mật hệ điều hành hoàn toàn rảnh tay:** Bạn vẫn cần cấu hình cập nhật bảo mật Linux tự động, quản lý SSH key, tường lửa UFW/Cloudflare Tunnel và diễn tập khôi phục thảm họa lên phần cứng mới.

## Quy trình migrate từ Supabase Cloud về VPS bằng Nitrobase Cloud Sync

Khi bài toán chi phí nghiêng về self-hosting, bước rủi ro nhất là chuyển dữ liệu production mà không làm hỏng schema, mất tệp Storage hay kích hoạt trùng lặp lịch `pg_cron`.

Nitrobase tích hợp sẵn [Supabase Cloud Sync](/vi/docs/guides/supabase-cloud-sync). Cloud Sync là công cụ import/export có hướng dẫn thực hiện một lần (one-off), không phải đồng bộ CDC hai chiều liên tục. Để chuyển đổi production với thời gian gián đoạn tối thiểu, hãy chạy thử nghiệm (dry-run) trước để kiểm chứng ứng dụng, sau đó lên lịch một khung cửa sổ đóng băng ghi dữ liệu ngắn (thường 5–15 phút tùy dung lượng DB) cho lần import cuối và đổi endpoint ứng dụng.

![Sơ đồ kiến trúc quy trình migrate Supabase Cloud Sync của Nitrobase từ Supabase Cloud về VPS tự lưu trữ](/uploads/blog-supabase-cloud-sync-migration-flow.jpg)

### Bước 1: Chuẩn bị VPS và cài đặt Nitrobase an toàn

Khởi tạo một VPS Ubuntu 22.04/24.04 hoặc Debian 12 sạch. Khuyến nghị tối thiểu 4 GB RAM cho production Supabase + Nitrobase, và giữ dung lượng ổ đĩa trống đạt ít nhất 2.5× tổng dung lượng DB và Storage trên Supabase Cloud.

Tải về và kiểm tra nội dung script cài đặt trước khi chạy (hoặc xem mã nguồn tại [scripts/install.sh trên GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

Nếu không muốn chạy trực tiếp shell script trên host, bạn có thể triển khai qua Docker installer image chính thức (`ghcr.io/aydengroup/nitrobase-installer:latest`) theo hướng dẫn trong [Tài liệu Quickstart VPS](/vi/docs/getting-started/quickstart-vps).

### Bước 2: Cấu hình chứng chỉ Root CA của Supabase (TLS `verify-full`)

Nitrobase từ chối kết nối cơ sở dữ liệu chưa xác thực trong quá trình Cloud Sync và kết nối tới session pooler của Supabase bằng `sslmode=verify-full`. Đặt bộ chứng chỉ root CA chính thức của Supabase (`prod-ca-2021.crt` và `prod-ca-2025.crt` từ [`supabase/cli`](https://github.com/supabase/cli)) vào `certs/supabase-root-ca.pem`, trỏ biến `CLOUD_SYNC_SUPABASE_CA_FILE` tới tệp CA bundle, hoặc dán trực tiếp PEM vào biểu mẫu kết nối.

### Bước 3: Kết nối dự án Supabase Cloud

Trong bảng điều khiển Nitrobase, vào **Settings → Cloud connections → Add connection**, chọn **Supabase** và nhập:

- **Project reference:** Mã định danh 20 ký tự từ `https://<reference>.supabase.co`.
- **Personal access token:** Tạo tại Supabase Account → Access tokens (đọc metadata dự án, cấu hình pooler và Edge Functions qua Management API).
- **Database password:** Lấy tại Project Settings → Database.
- **Storage S3 access key ID & secret (tùy chọn):** Lấy tại Project Settings → Storage → S3 access keys. Cần thiết để sao chép tệp Storage bằng `rclone` song song.
- **Pooler host (tùy chọn):** Tự động phát hiện khi để trống.

Nhấn **Test connection** để xác minh quyền truy cập Management API, PostgreSQL session pooler (TLS `verify-full`) và Storage S3 trước khi sao chép dữ liệu.

### Bước 4: Chạy kiểm tra Pre-flight & Import có hướng dẫn

Vào **Apps → New App → Import from Supabase cloud** (yêu cầu quyền `app.sync`). Trước khi sao chép dữ liệu, Nitrobase tự động chạy loạt kiểm tra pre-flight:

- Đếm số bảng, số dòng, Storage buckets và Edge Functions nguồn.
- Kiểm tra tính tương thích phiên bản chính (major version) của PostgreSQL.
- Xác nhận VPS đích có `>= 2.5×` dung lượng ổ đĩa trống so với tổng dung lượng nguồn.

Khi pre-flight đạt yêu cầu, Nitrobase triển khai một bản phát hành Supabase chính thức cố định (`v1.YY.MM`) kèm bộ khóa mã hóa mới (gồm khóa bất đối xứng ES256 trên `v1.26.04+`) và thực hiện sao chép:

1. **Cơ sở dữ liệu:** Dump và restore bằng image PostgreSQL client khớp phiên bản chính (đã bao gồm bản vá bảo mật CVE-2025-8714 `\restrict`), xử lý schema, roles và extensions mà không dính các lỗi đã phân tích trong bài [Vì sao chỉ dùng `pg_dump` sẽ làm hỏng bản sao lưu Supabase](/vi/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).
2. **Tệp Storage:** Chuyển toàn bộ tệp trong các bucket qua nhiều worker `rclone` song song.
3. **Edge Functions:** Nhập các gói Edge Functions vào stack tự lưu trữ.
4. **An toàn cho `pg_cron`:** Tự động tạo lại các tác vụ `pg_cron` ở trạng thái `paused` theo mặc định (`CLOUD_SYNC_CRON_JOBS=paused`) để webhook cũ hoặc job thanh toán không vô tình chạy lặp trong lúc chuyển đổi.

### Bước 5: Thực hiện Cutover và thiết lập sao lưu

Áp dụng danh sách kiểm tra sau để giữ thời gian gián đoạn gói gọn trong một khung bảo trì ngắn:

1. **Chạy thử nghiệm (Dry-run) trước:** Hoàn tất Bước 3–4 trên một tên miền staging, trỏ bản frontend staging vào `SUPABASE_URL` và bộ khóa mới, kiểm tra kỹ Auth, RLS policies, đường dẫn Storage và Edge Functions.
2. **Chuyển đổi với cửa sổ đóng băng ghi ngắn:** Đưa ứng dụng production sang chế độ bảo trì hoặc chỉ đọc, chạy lần import Cloud Sync cuối cùng, sau đó cập nhật biến môi trường (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` / `ANON_KEY`, `SUPABASE_SECRET_KEY` / `SERVICE_ROLE_KEY`) cùng cấu hình SMTP ngoài.
3. **Bật lại `pg_cron` & kiểm chứng:** Kiểm tra các tác vụ `pg_cron` vừa nhập trong SQL Runner của Nitrobase, cập nhật các URL cố định nếu có rồi bỏ tạm dừng.
4. **Kích hoạt backup ngoài VPS & Restore Drills:** Cấu hình ngay lịch sao lưu lên S3/R2/B2 và bật [Restore Drills tự động](/vi/docs/backup-recovery/restore-drills) để Nitrobase định kỳ khôi phục tệp `.tar.zst` vào container database cô lập và đối chiếu từng số dòng bảng lẫn dung lượng Storage. Xem cơ chế chi tiết tại [Một bản sao lưu chưa kiểm thử chỉ là một điều ước](/vi/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).
5. **Giữ dự án Cloud làm lưới an toàn rollback:** Giữ nguyên dự án Supabase Cloud trong 48–72 giờ trước khi tạm dừng hoặc xóa. Nitrobase Cloud Sync cũng hỗ trợ **Export** ngược lên một dự án Supabase Cloud trống nếu sau này bạn muốn quay lại.

Để cấu hình Traefik v3 HTTPS, Cloudflare Tunnel và các thiết lập bảo mật Supabase sau khi import, xem thêm [Cách tự lưu trữ Supabase trên mọi VPS trong 5 phút](/vi/blog/how-to-self-host-supabase-on-vps) và [Tài liệu Tự lưu trữ Supabase](/vi/docs/guides/supabase-self-hosting).

## Câu hỏi thường gặp (FAQ)

### Mức hóa đơn hàng tháng bao nhiêu thì nên tự lưu trữ Supabase?
Với đa số đội ngũ, ngưỡng chuyển đổi nằm quanh mức $75–$100+/tháng trên Supabase Cloud, thường xảy ra khi bạn nâng lên Dedicated Compute add-on (Medium $60/tháng hoặc Large $110/tháng), chạy tách biệt môi trường staging và production, hoặc vượt hạn mức 250 GB uncached egress. Dưới mức ~$30–$50/tháng cho một dự án đơn lẻ, Supabase Cloud Pro thường kinh tế hơn khi tính cả thời gian kỹ sư.

### Supabase Cloud Sync của Nitrobase có phải đồng bộ liên tục không downtime không?
Không. Cloud Sync là công cụ import/export có hướng dẫn thực hiện một lần, không phải CDC replication liên tục. Với hệ thống production, hãy chạy thử nghiệm trên staging trước, sau đó sắp xếp một khung bảo trì đóng băng ghi dữ liệu ngắn để import bản snapshot cuối và chuyển DNS/khóa client.

### Cần cấu hình VPS bao nhiêu để tự lưu trữ Supabase?
Một stack Supabase đầy đủ thường tiêu thụ khoảng 1–1.5 GB RAM ở trạng thái nghỉ. Cho staging hoặc thử nghiệm, tối thiểu cần 2 GB RAM + 2 GB swap. Với môi trường production chạy đồng thời Nitrobase và Supabase trên cùng một máy chủ, cấu hình khuyến nghị là 4 GB RAM (2–4 vCPU, ổ cứng NVMe 80 GB+).

### Tôi có thể chuyển ngược lại Supabase Cloud sau này nếu hệ thống lớn hơn không?
Có. Tính năng Cloud Sync của Nitrobase hỗ trợ cả **Import** (Supabase Cloud → self-hosted) lẫn **Export** (self-hosted → một dự án Supabase Cloud trống), kèm tùy chọn tạm dừng các dịch vụ ghi trong lúc export để đảm bảo bản snapshot nhất quán.

### Tự lưu trữ Supabase có đi kèm sao lưu tự động và Point-in-Time Recovery (PITR) không?
Tự lưu trữ không có sẵn tính năng PITR theo WAL do Supabase Cloud quản lý. Với Nitrobase, bạn có lịch sao lưu tự động theo ngữ cảnh Supabase (`pg_dumpall`, roles, Storage volumes và secrets mã hóa) đẩy lên S3, Cloudflare R2 hoặc Backblaze B2, kèm Restore Drills tự động giúp liên tục xác minh bản sao lưu có thể khôi phục không lỗi.
