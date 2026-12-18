---
title: "Cách một PaaS self-hosted tạo cấu hình Traefik đa ứng dụng an toàn, không còn hỗn loạn Docker label"
description: "Hầu hết các hệ thống Docker trên một server đơn lẻ đều cấu hình Traefik bằng container label bên trong docker-compose.yml...."
publishedAt: "2026-12-12"
author: "nitrobase"
category: "engineering"
tags:
  - "traefik"
  - "docker"
  - "devops"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F3wsnyap1eth18ye2c7qm.png"
featured: false
draft: false
---

Hầu hết các hệ thống Docker trên một server đơn lẻ đều cấu hình Traefik bằng container label bên trong `docker-compose.yml`. Cách này chạy ổn với hai hoặc ba ứng dụng cá nhân.

Nhưng một khi bạn xây dựng một PaaS self-hosted chạy nhiều ứng dụng, container label lại trở thành gánh nặng:

- Một file Compose do người dùng cung cấp có thể khai báo các label trùng tên—hoặc chiếm quyền điều khiển—tên router hay middleware của một ứng dụng khác.
- Việc thêm domain, bật/tắt HTTPS, hoặc chuyển một hostname ra sau Cloudflare Tunnel buộc bạn phải tạo lại các container ứng dụng đang chạy chỉ để sửa một label.
- Những tình huống biên tinh vi—như redirect `/` mà không làm hỏng các API `POST /`, hoặc chặn mặc định (fail closed) khi thiếu thông tin xác thực Basic Auth—rất khó diễn đạt sạch sẽ bằng các chuỗi label phẳng.

Trong **Nitrobase**, việc định tuyến (routing) của Traefik không bao giờ dựa vào container label của người dùng. Thay vào đó, mỗi ứng dụng đều có một file **file-provider YAML** được tạo riêng (`app-<appKey>.yml`), xây dựng bởi một pipeline TypeScript thuần, đã được viết unit test đầy đủ qua `src/server/services/templates/route-auth.ts` và `src/server/services/templates/traefik-dynamic.ts`.

Dưới đây là cách pipeline này biến đổi một template manifest và danh sách domain của ứng dụng thành cấu hình định tuyến Traefik cô lập hoàn toàn.

## Pipeline định tuyến 4 giai đoạn

```text
App domains + template.toml manifest
        |
        v
1. withPathRoutes() + withRootRedirects()   (expand sub-path routes & GET / redirects)
        |
        v
2. withRouteAuth()                          (fail-closed bcrypt Basic Auth per service)
        |
        v
3. servedThroughTunnel()                    (move tunnel hosts off public :80 -> `tunnel`)
        |
        v
4. generateTraefikDynamic()                 (validate & emit isolated `app-<key>.yml`)
```

Mỗi giai đoạn là một phép biến đổi thuần trên `RouteInput[]`, giúp việc kiểm thử mọi trường hợp biên trở nên dễ dàng mà không cần khởi chạy Traefik.

## Giai đoạn 1: Mở rộng path route và redirect gốc chỉ dành cho `GET` (`route-auth.ts`)

Nhiều stack self-hosted phục vụ nhiều service nội bộ phía sau cùng một domain—ví dụ: ứng dụng chính ở `/` và trang quản trị hoặc API ở `/api` hay `/studio`.

`withPathRoutes()` đọc `[[domains]].paths` từ template manifest và mở rộng từng route chính thành các entry `RouteInput` bổ sung dùng chung cấu hình `host` và `https`, trỏ tới `service` và `port` của từng sub-path thông qua `Host(\`...\`) && PathPrefix(\`...\`)`.

Trước khi mở rộng các sub-path, `withRootRedirects()` gắn các khai báo `root_redirect` của template (ví dụ: chuyển hướng `/` sang `/console`). Bên trong `generateTraefikDynamic()`, router chuyển hướng đó mang một ràng buộc then chốt:

```yaml
rule: "Host(`storage.example.com`) && Path(`/`) && Method(`GET`)"
```

Tại sao lại dùng `Method('GET')` cùng `permanent: false`? Bởi vì các API chạy trên cùng domain—chẳng hạn như S3 STS—gửi request `POST /` trực tiếp tới đường dẫn gốc. Nếu redirect mọi HTTP method trên `/`, các API client sẽ hỏng; giới hạn redirect chỉ cho `GET` giúp điều hướng trình duyệt sang trang console mà vẫn giữ nguyên vẹn các lời gọi API `POST /`.

## Giai đoạn 2: Basic Auth fail-closed và `removeHeader: true`

Các template có thể đánh dấu những service cụ thể được bảo vệ bằng HTTP Basic Auth (`domain.basic_auth`), tham chiếu tới các biến môi trường của ứng dụng để lấy username và password.

`withRouteAuth()` áp dụng ba quy tắc nghiêm ngặt:

1. **Fail closed (`ROUTE_AUTH_MISSING`):** Nếu một service yêu cầu Basic Auth trong manifest mà bị thiếu biến username hoặc password, pipeline sẽ ném lỗi ngay lập tức thay vì để lộ service không có lớp bảo vệ.
2. **Bcrypt chi phí thấp (`bcryptHasher`):** Traefik xác minh mã băm bcrypt trên từng HTTP request đi vào, vì vậy cost factor được chủ động giữ ở mức thấp để tránh biến Basic Auth thành nút thắt cổ chai CPU.
3. **Loại bỏ thông tin xác thực khi chuyển tiếp upstream (`removeHeader: true`):** Trong `generateTraefikDynamic()`, mọi middleware `basicAuth` đều kiểm tra tính hợp lệ của `HTPASSWD_LINE` (định dạng bcrypt `$2a$`/`$2b$`/`$2y$`) và đặt `removeHeader: true` để header Basic Auth của proxy không bao giờ bị rò rỉ xuống container upstream (nơi nó có thể xung đột với header `Authorization` riêng của ứng dụng).

## Giai đoạn 3: Tách các host dùng Cloudflare Tunnel khỏi cổng công khai `:80` (`servedThroughTunnel`)

Một sai lầm phổ biến khi cấu hình reverse proxy với Cloudflare Tunnel là trỏ `cloudflared` vào entrypoint công khai `web` (`:80`) của Traefik và phục vụ hostname ngay tại đó.

Cách làm đó tạo ra hai lỗi cùng lúc:

- Bất kỳ ai phát hiện ra địa chỉ IP thật của VPS đều có thể gửi `Host: app.example.com` thẳng tới `:80` và **vượt qua hoàn toàn Cloudflare Access cùng WAF**.
- Nếu entrypoint `web` vẫn gắn redirect HTTPS, request HTTP thuần từ tunnel của Cloudflare đi vào `:80` sẽ bị đẩy vào vòng lặp redirect vô hạn.

`servedThroughTunnel()` đánh dấu mọi tunnel host với `{ https: false, tunnel: true }`. Trong `generateTraefikDynamic()`, các route dùng tunnel chỉ bind duy nhất vào **entrypoint nội bộ `tunnel` không công khai** của Traefik—không bao giờ gắn vào `web`, không có ACME `certResolver` và cũng không có middleware redirect HTTPS.

## Giai đoạn 4: File YAML cô lập cho từng ứng dụng (`app-<appKey>.yml`)

Cuối cùng, `generateTraefikDynamic()` chuyển danh sách route đã kiểm tra hợp lệ thành một file độc lập cho mỗi ứng dụng (`traefikAppFileName(traefikAppKey(appId))` -> `app-<12-char-id>.yml`):

- **Không xung đột giữa các ứng dụng:** Mọi tên router, service và middleware đều được gắn tiền tố `app-<appKey>-` (`app-a1b2c3d4e5f6-0`, `app-a1b2c3d4e5f6-0-auth`, `app-a1b2c3d4e5f6-https-redirect`).
- **Kiểm tra hợp lệ trước khi ghi file:** Tên miền (`assertHostname`), tra cứu container (`ROUTE_SERVICE_UNKNOWN`), cổng (`1..65535`), tiền tố đường dẫn (`/^\/[A-Za-z0-9._~\-/]*$/`), và các định danh `host + pathPrefix` trùng lặp (`ROUTE_DUPLICATE`) đều được kiểm tra kỹ trước khi ghi bất kỳ byte YAML nào.
- **Upstream theo tên container:** Mỗi service trỏ trực tiếp tới `http://<container>:<port>` trên mạng proxy dùng chung, nhờ vậy việc đổi domain, bật Basic Auth hay chuyển sang Cloudflare Tunnel chỉ cần ghi lại file `app-<appKey>.yml`—Traefik sẽ tự động nạp lại (hot-reload) mà không cần khởi động lại bất kỳ container nào.

## Checklist của tôi cho định tuyến Traefik đa ứng dụng bằng file-provider

- [ ] Tạo một file YAML động cô lập cho mỗi ứng dụng (`app-<key>.yml`) với các ID router/service/middleware được phân tách namespace thay vì tin tưởng container label của người dùng
- [ ] Giới hạn các lệnh redirect gốc ở `Path('/') && Method('GET')` để các API endpoint `POST /` (như S3 STS) vẫn hoạt động bình thường
- [ ] Chặn mặc định (fail closed) khi một service cần bảo vệ bị thiếu thông tin xác thực Basic Auth, và đặt `removeHeader: true` trên các middleware `basicAuth`
- [ ] Chỉ định tuyến các hostname Cloudflare Tunnel qua một entrypoint nội bộ không công khai—không bao giờ dùng cổng công khai `:80`—để tránh bị vượt qua WAF và vòng lặp redirect
- [ ] Mô hình hóa quá trình sinh route bằng các hàm thuần (`RouteInput[] -> YAML`) để mọi ràng buộc bảo mật đều được bao phủ bởi unit test chạy nhanh

Việc đưa cấu hình định tuyến Traefik ra khỏi Docker label sang một pipeline file-provider thuần túy cho từng ứng dụng biến quá trình cấu hình reverse proxy từ việc ghép chuỗi mong manh thành mã hạ tầng tất định và có thể kiểm thử được.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
