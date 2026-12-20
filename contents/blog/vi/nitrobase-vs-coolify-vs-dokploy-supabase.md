---
title: "So sánh Nitrobase vs Coolify vs Dokploy khi tự lưu trữ Supabase (2026)"
description: "So sánh kỹ thuật trung thực giữa Nitrobase, Coolify và Dokploy để tự lưu trữ Supabase trên VPS — từ bảo mật secrets, sao lưu, Restore Drills, Cloud Sync, nâng cấp đến tự động hóa MCP."
publishedAt: "2026-12-20"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "coolify"
  - "dokploy"
  - "self-hosting"
  - "paas"
  - "docker"
coverImage: "/uploads/blog-nitrobase-vs-coolify-vs-dokploy-cover.jpg"
featured: true
draft: false
---

**Tóm tắt nhanh (TL;DR):** **Coolify** và **Dokploy** giúp bạn triển khai các ứng dụng web đa năng, build bằng Nixpacks và kho template Docker phong phú. **Nitrobase** tập trung vào việc vận hành an toàn các backend tự lưu trữ — được thiết kế để quản lý các bản triển khai **Supabase** tự lưu trữ, bao gồm cả workload production (cùng Appwrite, PocketBase, cơ sở dữ liệu độc lập và Git apps) trên mọi VPS Ubuntu/Debian, tích hợp **Supabase Cloud Sync (import/export 1 lần)**, **điều phối sao lưu hiểu Supabase kèm Restore Drills tự động**, **mã hóa secrets AES-256-GCM at rest** và **MCP server 68 công cụ phân quyền RBAC**.

Khi lập trình viên tìm kiếm một **giải pháp thay thế Coolify cho Supabase** hoặc **thay thế Dokploy cho backend tự lưu trữ**, họ thường gặp chung một rào cản: dựng một stack Supabase trong 60 giây rất dễ trên hầu hết các Docker panel, nhưng *vận hành an toàn* một hệ thống BaaS gồm 12 container trên môi trường production suốt nhiều tháng lại là bài toán hoàn toàn khác.

Bài viết này so sánh khách quan giữa **Nitrobase**, **Coolify** và **Dokploy** về kiến trúc, vòng đời Supabase, sao lưu, bảo mật và vận hành thực tế để bạn chọn đúng công cụ cho hệ thống của mình.

## Bảng so sánh chi tiết: Nitrobase vs. Coolify vs. Dokploy

*Phạm vi so sánh: Dựa trên các tính năng tích hợp sẵn được công bố trong tài liệu chính thức tính đến tháng 12/2026 ([Tài liệu Nitrobase](/vi/docs), [Coolify Docs](https://coolify.io/docs), [Dokploy Docs](https://docs.dokploy.com)), không tính plugin cộng đồng hay script tùy biến. Tính năng thực tế có thể thay đổi theo phiên bản và cấu hình triển khai.*

| Hạng mục | [Nitrobase](/vi/docs) | [Coolify](https://coolify.io/docs) | [Dokploy](https://docs.dokploy.com) |
| --- | --- | --- | --- |
| **Định hướng cốt lõi** | **PaaS chuyên sâu BaaS** (Supabase, Appwrite, PocketBase, DB, Git apps) | **PaaS đa năng** (kho ứng dụng web & template 1-click rất lớn) | **PaaS đa năng gọn nhẹ** (triển khai Docker & Compose nhanh) |
| **Triển khai Supabase** | Ghim phiên bản chính thức (`v1.YY.MM`), khóa ES256/HS256 chuẩn bảo mật, nâng cấp backup-first & chính sách rollback rõ ràng | Template Docker Compose 1-click | Template Docker Compose 1-click |
| **Supabase Cloud Sync** | **Tích hợp sẵn import/export 1 lần** (DB, Storage qua `rclone`, Edge Functions & `pg_cron`; không phải replication liên tục) | Không có sẵn (dùng `pg_dump` / script thủ công) | Không có sẵn (dùng `pg_dump` / script thủ công) |
| **Sao lưu cho Supabase** | **Điều phối sao lưu gốc theo ngữ cảnh Supabase** (DB, roles, volumes & env mã hóa đồng bộ) lên S3/R2/B2 | Sao lưu Postgres / volume theo lịch lên S3 (cần tự điều phối riêng nếu muốn đồng bộ toàn stack) | Sao lưu Postgres / volume theo lịch lên S3 (cần tự điều phối riêng nếu muốn đồng bộ toàn stack) |
| **Restore Drills tự động** | **Tích hợp sẵn** (khôi phục trong container Docker cô lập & kiểm chứng bảng/volume, không ảnh hưởng production) | Tự kiểm thử khôi phục thủ công | Tự kiểm thử khôi phục thủ công |
| **Quản lý Secrets & Mã hóa** | **Mã hóa AES-256-GCM at rest** (tách `ENCRYPTION_KEY` khỏi Postgres, xoay khóa re-encrypt nguyên tử + `ENCRYPTION_KEY_PREVIOUS` cho backup cũ) | Lưu mã hóa trong DB + quản lý `.env` | Lưu biến môi trường mã hóa trong DB |
| **Reverse Proxy & SSL** | Traefik v3 tự động HTTPS + hỗ trợ gốc **Cloudflare Tunnel** | Traefik / Caddy tự động HTTPS + Cloudflare Tunnel | Traefik tự động HTTPS |
| **Giám sát máy chủ** | **SSH không cần agent** (chỉ số `/proc`, container stats, WebSocket terminal) | Chỉ số server tích hợp + SSH | Giám sát server & container tích hợp |
| **Tích hợp AI Agent / MCP** | **MCP server tích hợp sẵn** (68 công cụ phân quyền RBAC, rate limit & audit log) + OpenAPI 3.1 | REST API (MCP wrapper từ cộng đồng) | REST API |
| **Đa máy chủ & Cluster** | Quản lý nhiều VPS qua SSH (Ubuntu/Debian; mỗi app chạy single-node, chưa hỗ trợ Swarm/K8s) | Đa máy chủ + Docker Swarm | Đa máy chủ + Docker Swarm |
| **Công nghệ nền tảng** | TypeScript (Bun + TanStack Start + PostgreSQL 16) | PHP (Laravel) + PostgreSQL + Redis | TypeScript (Next.js) + PostgreSQL + Redis |

## Vì sao tự lưu trữ Supabase dễ gặp sự cố trên PaaS đa năng?

Các Docker Compose panel đa năng coi Supabase giống như mọi ứng dụng đa container thông thường — chỉ gồm file YAML và một khối `.env`. Nhưng trên production, Supabase vận hành giống một nền tảng cơ sở dữ liệu phân tán hơn là một web app stateless.

![Sơ đồ so sánh quy trình PaaS Docker Compose đa năng và vòng đời BaaS-Aware của Nitrobase](/uploads/blog-nitrobase-vs-coolify-vs-dokploy-architecture.jpg)

Dưới đây là 5 khoảng trống vận hành thực tế mà một control panel chuyên BaaS giải quyết triệt để.

### 1. Chỉ dùng `pg_dump` là không đủ để đảm bảo khôi phục Supabase hoàn chỉnh

Dù `pg_dump` có thể sao lưu schema, dữ liệu ứng dụng, bảng metadata của Storage và các bản ghi Vault đã mã hóa nằm trong PostgreSQL, một mình nó **không đủ** để khôi phục trọn vẹn hệ thống Supabase đang chạy. Một bản restore hoạt động thực sự còn phụ thuộc vào các database roles/quyền ở cấp cluster, tệp đối tượng Storage nằm trên Docker volume, các khóa mã hóa/cấu hình secrets bên ngoài database để giải mã Vault, cũng như khôi phục nhất quán lịch `pg_cron` và quyền sở hữu schema.

Các đội ngũ dùng Coolify hoặc Dokploy hoàn toàn *có thể* đạt được backup đầy đủ bằng cách tách riêng dump PostgreSQL, snapshot volume, lưu cấu hình/secrets và tự viết script điều phối khôi phục. Điểm khác biệt thực sự của Nitrobase là **cơ chế điều phối sao lưu gốc hiểu rõ Supabase (native Supabase-aware backup orchestration)** kết hợp kiểm chứng khôi phục tự động — gom database dump, cluster roles, volumes và secrets mã hóa thành một quy trình thống nhất, chi tiết kỹ thuật trong bài [Vì sao chỉ dùng `pg_dump` sẽ làm hỏng bản sao lưu Supabase](/vi/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).

### 2. Sao lưu chưa kiểm thử vs. Restore Drills tự động

Cả Coolify và Dokploy đều cho phép hẹn lịch sao lưu lên S3 — đây là bước khởi đầu tốt. Tuy nhiên, tải file lên S3 thành công chỉ chứng minh có file được ghi lên storage, chứ không chứng minh bản lưu không bị hỏng hoặc có thể nạp sạch vào PostgreSQL.

Nitrobase tích hợp sẵn [Automated Restore Drills](/vi/docs/backup-recovery/restore-drills): theo lịch hoặc theo yêu cầu, hệ thống tải file `.tar.zst` từ S3, Cloudflare R2 hoặc Backblaze B2, kiểm tra SHA-256 theo `manifest.json`, và khởi chạy một bản sao tạm cô lập **chỉ gồm tầng database** (các container web, worker và cron không bao giờ khởi chạy nên không gửi nhầm email hay webhook). Hệ thống đối chiếu chính xác số dòng của từng bảng PostgreSQL cùng số tệp/tổng dung lượng byte của mọi volume/thư mục đã sao lưu, ghi báo cáo kiểm toán rồi tự dọn dẹp — không bao giờ tạm dừng hay chạm vào production.

Nói rõ phạm vi: Restore Drills kiểm chứng **khả năng khôi phục và tính toàn vẹn dữ liệu**, chứ chưa khởi chạy toàn bộ tầng HTTP ứng dụng (chưa chạy smoke test end-to-end qua Kong, GoTrue Auth, PostgREST, Storage API hay Edge Functions). Xem thêm kiến trúc trong bài [Bản sao lưu chưa kiểm thử chỉ là lời ước](/vi/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).

### 3. Nâng cấp Backup-First & Chính sách Rollback có tính đến Database Migration

Cập nhật Supabase thủ công — hoặc render lại template Compose thiếu kiểm soát — rất dễ vô tình tạo lại key khiến ứng dụng mobile mất kết nối, hoặc tệ hơn: nếu phiên bản mới đã chạy một database migration không thể đảo ngược rồi mới lỗi, việc chỉ redeploy lại container phiên bản cũ lên schema mới sẽ khiến hệ thống hỏng nặng hơn.

Nitrobase tránh bẫy này bằng **quy trình backup-first** và chính sách rollback tường minh theo từng template (`[updates].rollback`), thay vì mặc định mọi lỗi đều xử lý bằng cách chạy lại image cũ:

- **Backup nhất quán trước khi nâng cấp:** Mặc định bật (bắt buộc với auto-update theo lịch). Với Supabase, Nitrobase tạm dừng các dịch vụ ghi (writer services) trước trong khi vẫn giữ PostgreSQL chạy, thực hiện `pg_dumpall` nhất quán, đóng gói volumes/files cùng `env.enc` thành một archive `.tar.zst` có `manifest.json` (lưu commit SHA và SHA-256 của từng thành phần), rồi khởi động lại đúng các dịch vụ đang chạy trước đó. Lưu ý đây là snapshot backup đồng bộ trạng thái, không phải point-in-time recovery (PITR) bằng WAL streaming liên tục.
- **Bảo toàn secrets & kiểm tra độ ổn định:** Ghim phiên bản Supabase chính thức, đóng băng và kế thừa toàn bộ secrets mật mã (`JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `POSTGRES_PASSWORD`), đồng thời kiểm tra HTTP readiness probe xuyên suốt cửa sổ ổn định.
- **Chính sách rollback rõ ràng (`redeploy`, `restore`, hoặc `manual`):** Chỉ redeploy lại commit cũ (`redeploy`) khi dữ liệu tương thích ngược; dùng `restore` để khôi phục bản snapshot trước nâng cấp khi có migration dữ liệu/schema không tương thích ngược (nếu chưa có backup sẽ tự động chuyển về `manual` để không bao giờ khởi chạy binary cũ trên database đã migrate); hoặc dừng ở chế độ `manual` để kỹ sư can thiệp an toàn.

Xem phân tích kiến trúc chi tiết tại [Vì sao tự động cập nhật ứng dụng không bao giờ chỉ là "Pull Tag Mới Nhất"](/vi/blog/why-app-auto-updates-are-never-just-pull-the-latest-tag-inside-nitrobases-update-rollback-gok) và tài liệu [Automated Updates & Rollback](/vi/docs/apps-templates/auto-updates).

:::note[Lưu ý về mã hóa Secrets & mô hình mối đe dọa (Threat Model)]
Bản thân thuật toán AES-256-GCM không tự động làm cho quản lý secrets an toàn — yếu tố quyết định nằm ở cách tách khóa và xoay khóa. Trong Nitrobase, khóa chính `ENCRYPTION_KEY` nằm trong `.env` trên máy chủ control plane, tách biệt khỏi PostgreSQL để bảo vệ các secrets cần khôi phục (SSH private keys, **TOTP seeds**, thông tin xác thực backup, token Cloud Sync và biến môi trường app) nếu database bị dump riêng lẻ. Những giá trị không cần giải mã lại — mật khẩu người dùng, API token xác thực request đến (chỉ hiển thị một lần) và **mã khôi phục 2FA dùng một lần (2FA recovery codes)** — được băm một chiều (hash) thay vì mã hóa. Khi xoay khóa bằng `scripts/rotate-encryption-key.ts`, toàn bộ secrets trong DB được re-encrypt nguyên tử và hỗ trợ `ENCRYPTION_KEY_PREVIOUS` để vẫn giải mã/khôi phục các bản backup cũ (`env.enc`). Cũng như mọi panel tự lưu trữ khác, nếu kẻ tấn công chiếm được quyền root trên chính VPS control plane, mã hóa at-rest không thể ngăn chặn — hardening máy chủ vẫn là bắt buộc. Đọc thêm tại [Mã hóa Secrets khi lưu trữ không đồng nghĩa với việc giữ chúng an toàn](/vi/blog/encrypting-secrets-at-rest-is-not-the-same-as-keeping-them-secret-307k) và tài liệu [Rotating `ENCRYPTION_KEY`](/vi/docs/maintenance/rotating-keys).
:::

### 4. Di chuyển 1 lần có kiểm soát từ Supabase Cloud (không phải replication liên tục)

Nếu bạn đang chạy trên Supabase Cloud (Pro hoặc Team) và muốn chuyển sang VPS Hetzner/DigitalOcean chỉ $12–$28/tháng, các PaaS đa năng sẽ để bạn tự viết toàn bộ script di chuyển.

Nitrobase tích hợp sẵn [Supabase Cloud Sync](/vi/docs/guides/supabase-cloud-sync) ngay trong bảng điều khiển. Cần nói rõ cơ chế: **Cloud Sync là công cụ migrate import/export một lần theo yêu cầu, không phải cơ chế replication hai chiều liên tục**. Khi import, Nitrobase chạy pre-flight check (kiểm tra số bảng/bucket, tương thích phiên bản Postgres và dung lượng đĩa trống tối thiểu `2.5x`), kết nối qua TLS `verify-full`, sao chép database, tệp Storage (bằng `rclone` song song), Edge Functions và tạo lại `pg_cron` ở trạng thái `paused` mặc định để tránh gọi nhầm endpoint cũ. Vì hoạt động theo cơ chế snapshot thay vì CDC replication liên tục, khi cutover production bạn vẫn nên đặt một khoảng maintenance window ngắn để tạm dừng ghi (write freeze) trong lúc copy cuối cùng và đổi endpoint.

### 5. Vận hành cùng AI Agent qua MCP Server có phân quyền RBAC

Các đội ngũ hiện đại ngày càng dùng AI coding agents (Cursor, Claude Code, Antigravity) để kiểm tra log, chạy backup, theo dõi tài nguyên server hoặc kích hoạt deploy. Thay vì trao quyền root SSH cho AI, Nitrobase tích hợp sẵn [MCP Server](/vi/docs/api-reference/mcp-server) với **68 công cụ phân quyền theo RBAC**, giới hạn tốc độ và ghi audit log đầy đủ. Xem chi tiết thiết kế bảo mật tại [Từ một route 403 đến 65 công cụ MCP có phân quyền](/vi/blog/from-one-403-route-to-65-scoped-mcp-tools-inside-nitrobases-built-in-mcp-server-1g5c) (bài viết gốc mô tả bản triển khai ban đầu với 65 công cụ; phiên bản hiện tại đã mở rộng lên 68 công cụ).

## Khi nào nên chọn công cụ nào?

Không có công cụ nào thắng tuyệt đối trong mọi kịch bản. Dưới đây là tiêu chí chọn lựa rõ ràng:

- **Chọn Coolify nếu:** Bạn cần kho template cộng đồng lớn nhất (n8n, Plausible, Ghost, WordPress, MinIO...), workflow deploy Git qua Nixpacks cho nhiều framework frontend/backend, hoặc chạy cụm đa node Docker Swarm.
- **Chọn Dokploy nếu:** Bạn thích một bảng điều khiển TypeScript/Next.js gọn nhẹ tập trung vào Docker Compose, Git deployments và Swarm mà không cần tính năng chuyên sâu cho BaaS.
- **Chọn Nitrobase nếu:** **Supabase, Appwrite, PocketBase hoặc PostgreSQL production** là trái tim của hệ thống, và bạn cần triển khai BaaS 1-click chuẩn bảo mật, Supabase Cloud Sync, Restore Drills tự kiểm chứng, xoay khóa AES-256-GCM, giám sát SSH không agent và tự động hóa MCP có RBAC trong cùng một nền tảng.

## Những gì Nitrobase KHÔNG thay thế

Để bảng so sánh thật sự khách quan, đây là các ranh giới rõ ràng nơi Nitrobase **không** phải giải pháp thay thế phù hợp:

- **Kho ứng dụng self-hosted hơn 200 template:** Nitrobase tập trung vào các stack BaaS (Supabase, Appwrite, PocketBase), cơ sở dữ liệu độc lập và Git/Compose apps — không đặt mục tiêu xây kho hàng trăm app SaaS cộng đồng rộng như Coolify.
- **Điều phối cụm đa node Docker Swarm hay Kubernetes:** Nitrobase quản lý nhiều VPS qua SSH nhưng mỗi ứng dụng chạy trên một node đơn lẻ, không thay thế Swarm/K8s cho kiến trúc phân tán đa node.
- **Mọi quy trình buildpack / Nixpacks đa ngôn ngữ:** Nếu nhu cầu chính của bạn là deploy hàng chục microservice frontend/backend theo buildpack thay vì vận hành BaaS/database, Coolify hoặc Dokploy có thể phù hợp hơn.
- **Bảo mật hệ điều hành và kế hoạch DR độc lập:** Control panel không thay thế việc cập nhật vá lỗi OS, hardening SSH/firewall, giám sát bên ngoài hay diễn tập khôi phục thảm họa định kỳ trên một máy chủ hoàn toàn tách biệt.

:::tip[Có thể chuyển đổi từng phần không?]
Hoàn toàn được. Nhiều đội ngũ giữ nguyên frontend trên Cloudflare Pages hoặc Vercel, và chuyển các workload Supabase Cloud hoặc managed Postgres cần nhiều tài nguyên sang VPS quản lý bằng Nitrobase — có thể giảm đáng kể chi phí hạ tầng tùy theo workload, dung lượng lưu trữ, băng thông và chi phí vận hành của đội ngũ.
:::

## Đánh giá thực tế Nitrobase trên VPS thử nghiệm

Nếu bạn muốn tự kiểm chứng Nitrobase trên một VPS Ubuntu 22.04/24.04 hoặc Debian 12 sạch, hãy tải về và kiểm tra nội dung script trước (hoặc xem mã nguồn theo từng phiên bản tại [scripts/install.sh trên GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)) trước khi thực thi:

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

Nếu không muốn chạy shell script trực tiếp trên host, bạn có thể dùng **Docker installer image** chính thức (`ghcr.io/aydengroup/nitrobase-installer:latest`) hoặc xem chi tiết từng bước cài đặt và các bước preflight trong [Tài liệu VPS Quickstart](/vi/docs/getting-started/quickstart-vps). Sau khi cài xong, tiếp tục với bài [Cách tự lưu trữ Supabase trên mọi VPS trong 5 phút](/vi/blog/how-to-self-host-supabase-on-vps) hoặc [Hướng dẫn tự lưu trữ Supabase](/vi/docs/guides/supabase-self-hosting).

## Câu hỏi thường gặp (FAQ)

### Nitrobase có thay thế trực tiếp Coolify khi chạy Supabase không?
Nitrobase có thể đóng vai trò là giải pháp thay thế cho Coolify khi workload chính của bạn là Supabase, Appwrite, PocketBase, cơ sở dữ liệu độc lập hoặc Git apps — bổ sung các luồng chuyên BaaS như Supabase Cloud Sync (import/export 1 lần), Restore Drills tự động và xoay khóa AES-256-GCM. Tuy nhiên, nếu bạn phụ thuộc vào kho hơn 200 template SaaS đa năng của Coolify thì Coolify vẫn rộng hơn về danh mục app phổ thông.

### Có thể cài chung Nitrobase với Coolify hoặc Dokploy trên cùng một VPS không?
Việc chạy đồng thời hai control panel độc lập trên cùng một VPS thường không được khuyến nghị, đặc biệt khi cả hai cùng quản lý chung tài nguyên Docker, cổng reverse proxy (`80`/`443`) hoặc cấu hình định tuyến. Về mặt kỹ thuật vẫn có thể tách riêng reverse proxy, cổng, mạng và phạm vi quản lý, nhưng dành một VPS Ubuntu/Debian sạch cho từng control plane sẽ tránh các xung đột định tuyến và vòng đời container khó gỡ lỗi.

### Nitrobase tiêu tốn bao nhiêu RAM so với Coolify và Dokploy?
Nitrobase được xây dựng trên Bun và PostgreSQL với cơ chế giám sát SSH không cần cài agent lên server đích. Trên một VPS chạy đồng thời cả Nitrobase lẫn toàn bộ stack Supabase, cấu hình khuyến nghị cho production là **4 GB RAM**, còn 2 GB RAM + 2 GB swap phù hợp cho staging và thử nghiệm.

### Nitrobase có hỗ trợ Cloudflare Tunnel mà không cần mở cổng 80/443 không?
Có. Nitrobase hỗ trợ gốc cả Traefik v3 tự cấp SSL Let's Encrypt lẫn Cloudflare Tunnel, giúp bạn public Supabase Studio, API và Git apps an toàn mà không phải mở cổng HTTP/HTTPS trên tường lửa VPS.

### Tự lưu trữ Nitrobase có miễn phí không?
Có. Nitrobase theo mô hình fair-source và hoàn toàn miễn phí để tự lưu trữ trên hạ tầng VPS của bạn, không tính phí theo số máy chủ hay số ứng dụng triển khai.
