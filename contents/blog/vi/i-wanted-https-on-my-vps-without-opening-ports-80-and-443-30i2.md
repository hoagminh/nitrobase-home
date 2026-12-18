---
title: "Tôi muốn dùng HTTPS trên VPS mà không cần mở cổng 80 và 443"
description: "Triển khai một ứng dụng trên VPS riêng thường kết thúc với cùng một danh sách kiểm tra: trỏ tên miền về..."
publishedAt: "2026-11-11"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "cloudflare"
  - "docker"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7pilbedcqdcaxjmxgy28.png"
featured: false
draft: false
---

Triển khai một ứng dụng trên VPS riêng thường kết thúc với cùng một danh sách kiểm tra:

- trỏ tên miền về máy chủ;
- mở cổng `80` và `443`;
- cấu hình reverse proxy;
- cấp chứng chỉ HTTPS;
- kiểm tra để đảm bảo tường lửa không chặn các request.

Không bước nào trong số đó là bất thường. Nhưng đôi khi tôi không muốn máy chủ tiếp nhận bất kỳ lưu lượng web công khai nào cả.

Có thể VPS nằm sau NAT. Có thể hệ thống mạng không cho phép mở cổng inbound. Có thể tôi muốn các request phải đi qua Cloudflare Access trước khi chạm tới một bảng điều khiển nội bộ. Hoặc đơn giản là tôi không muốn IP công khai của máy chủ trở thành một lối đi thứ hai lách qua lớp bảo vệ phía trước nó.

Đây chính là bài toán đứng sau tính năng **hỗ trợ Cloudflare Tunnel** trong Nitrobase.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Tính năng này không nhằm che giấu cách hệ thống mạng vận hành. Mục đích của nó là giúp một phương án triển khai thay thế trở nên nhất quán và dễ lặp lại: kết nối hướng ra ngoài từ VPS, định tuyến lưu lượng qua một entrypoint proxy riêng tư, và giữ các cổng `80` và `443` ở trạng thái đóng khi máy chủ không cần đến chúng.

## Bức tranh trước và sau

Với tuyến công khai truyền thống, trình duyệt kết nối trực tiếp tới VPS:

```text
🌍 Browser
    │
    │ HTTPS :443
    ▼
┌──────────────────── VPS ────────────────────┐
│  Public port 443                            │
│       │                                     │
│       ▼                                     │
│    Traefik ───────────────► Application     │
└─────────────────────────────────────────────┘
```

Với tuyến chỉ dùng tunnel, chiều của kết nối đầu tiên sẽ thay đổi:

```text
🌍 Browser
    │
    ▼
☁️ Cloudflare edge
    │
    │ Existing outbound tunnel
    ▼
┌──────────────────── VPS ────────────────────┐
│  cloudflared                                │
│       │ private Docker network              │
│       ▼                                     │
│  Traefik :8081 ──────────► Application      │
│                                             │
│  Public :80 / :443  ✕ closed                │
└─────────────────────────────────────────────┘
```

VPS không chờ đợi kết nối inbound mới trên một cổng web công khai. Connector `cloudflared` chạy trên máy chủ sẽ chủ động thiết lập kết nối outbound tới Cloudflare, và các request được chuyển ngược về thông qua kết nối đó.

Đó là ý tưởng cốt lõi. Những chi tiết xoay quanh chặng kết nối riêng tư (private hop) mới là thứ giúp giải pháp này thực sự hữu ích trong thực tế.

## Tại sao không trỏ thẳng tunnel vào từng container?

Một ứng dụng có thể bao gồm nhiều service khác nhau. Supabase, Appwrite và rất nhiều dự án Docker Compose không chỉ gói gọn trong một container và một cổng duy nhất.

Nitrobase đã sử dụng Traefik để quyết định tên miền nào tương ứng với service nào. Việc tái tạo lại logic định tuyến đó bên trong từng hostname của tunnel sẽ khiến tôi phải bảo trì hai bộ cấu hình định tuyến tách biệt.

Thay vào đó, Nitrobase cung cấp cho Traefik một entrypoint riêng tư cho tunnel. Cloudflare chuyển tiếp một hostname tới:

```text
http://nitrobase-traefik:8081
```

Sau đó, Traefik áp dụng route gắn với tên miền được yêu cầu và chuyển tiếp request tới đúng service của ứng dụng.

Luồng đi lúc này trở thành:

```text
hostname → Cloudflare Tunnel → private Traefik route → application
```

Nhờ vậy, cả đường công khai lẫn đường tunnel đều có thể dùng chung một mô hình định tuyến ở cấp ứng dụng mà không cần phơi bày entrypoint của tunnel ra máy chủ host.

## Chi tiết cô lập mà tôi quan tâm nhất

Container `cloudflared` không cần tham gia vào mạng Docker của mọi ứng dụng.

Nó chỉ tham gia vào một mạng riêng tư chuyên biệt dùng chung với Traefik. Từ đó, Traefik sẽ thực hiện chặng cuối tới ứng dụng.

| Thành phần | Phạm vi có thể kết nối |
|---|---|
| Cloudflare edge | Tunnel connector đã đăng ký |
| `cloudflared` | Entrypoint tunnel riêng tư của Traefik |
| Traefik | Các ứng dụng đã được cấu hình route |
| Container ứng dụng | Chỉ các mạng được gán cho ứng dụng đó |

Sự tách biệt này giữ cho connector chỉ tập trung vào một nhiệm vụ duy nhất. Nó vận chuyển request tới proxy, chứ không trở thành một container có quyền truy cập trực tiếp vào mọi service backend.

## Chế độ Tunnel-only đóng lại cánh cửa thứ hai

Cloudflare Access có thể bảo vệ một hostname, nhưng lớp bảo vệ đó chỉ áp dụng cho lưu lượng đi qua Cloudflare.

Nếu cùng ứng dụng đó vẫn có thể truy cập được qua IP công khai của VPS, người dùng bên ngoài có thể vượt qua lớp bảo vệ đó bằng cách kết nối trực tiếp tới máy chủ gốc (origin). Mức độ rủi ro cụ thể phụ thuộc vào tên miền, quy tắc proxy và tường lửa, nhưng kiến trúc lúc này tồn tại hai cánh cửa:

```text
Door A: Cloudflare → Access policy → Tunnel → Application
Door B: Public VPS IP → Traefik → Application
```

Nitrobase cung cấp tùy chọn **Tunnel only** cho các máy chủ chỉ nên sử dụng Cửa A. Ở chế độ này, Traefik vẫn giữ entrypoint tunnel riêng tư nhưng không publish cổng `80` và `443` lên host.

```text
Door A: ✅ available
Door B: 🔒 not published
```

Điều đó mang lại giá trị thực chất hơn nhiều so với việc gắn thêm một tunnel nhưng vẫn để nguyên đường truy cập công khai ban đầu.

## Những gì Nitrobase cấu hình — và những gì nó chủ đích bỏ qua

Tôi chọn luồng sử dụng connector token thay vì yêu cầu cấp cho Nitrobase quyền truy cập rộng vào tài khoản Cloudflare.

Quá trình thiết lập được chia đều giữa hai hệ thống:

### Trong Cloudflare

1. Tạo một remotely managed tunnel.
2. Sao chép connector token của tunnel đó.
3. Thêm một public hostname cho tên miền của ứng dụng.
4. Đặt service của nó thành `http://nitrobase-traefik:8081`.

### Trong Nitrobase

1. Mở **Server → Settings → Cloudflare Tunnel**.
2. Dán connector token vào.
3. Bật tunnel.
4. Tùy chọn bật **Tunnel only**.
5. Đánh dấu tên miền ứng dụng là **Via Cloudflare Tunnel**.

Nitrobase không gọi API của Cloudflare để tạo tunnel, bản ghi DNS hay Access policy. Nó chỉ lưu connector token dưới dạng mã hóa, khởi chạy container `cloudflared` và cấu hình tuyến định tuyến riêng tư trên VPS.

Tôi thích ranh giới này vì quyền hạn được thu hẹp tối đa: token chỉ dùng để kết nối một tunnel duy nhất. Nó không phải là một API key có quyền kiểm soát phần còn lại của tài khoản.

## Một bước kiểm tra trạng thái nhỏ nhưng quan trọng

Một container `cloudflared` đang chạy không đồng nghĩa với việc tunnel đã kết nối thành công.

Một token bị thu hồi hoặc sai lệch có thể khiến tiến trình vẫn sống trong khi liên tục đăng ký thất bại với Cloudflare edge. Điều này tương tự vấn đề giám sát mà tôi từng viết trước đây: **đang chạy (running) không có nghĩa là khỏe mạnh (healthy)**.

Nitrobase kiểm tra readiness endpoint của connector và hiển thị các trạng thái như:

- đang kết nối (connecting);
- đã kết nối (connected);
- đang gặp lỗi (failing);
- đã dừng (stopped);
- chưa cấu hình (not configured).

Điều này giúp phân biệt giữa “container đang tồn tại” và “Cloudflare edge thực sự có thể gửi lưu lượng qua đó”.

## Cổng công khai hay tunnel?

Không có lựa chọn nào tốt hơn tuyệt đối trong mọi trường hợp.

| Câu hỏi | Cổng Traefik công khai | Cloudflare Tunnel |
|---|---:|---:|
| Yêu cầu mở inbound `80/443` | Có | Không |
| Hoạt động không cần Cloudflare | Có | Không |
| Có thể ẩn các cổng web gốc | Không | Có, với chế độ tunnel-only |
| Thêm phụ thuộc vào mạng bên ngoài | Không | Có |
| Phù hợp với Cloudflare Access | Có thể, nhưng cần chú ý tránh bypass origin | Rất phù hợp tự nhiên |
| Phương án đơn giản nhất cho website công khai | Thường là vậy | Không phải lúc nào cũng vậy |

Đối với một trang web công khai đề cao quyền kiểm soát trực tiếp và ít phụ thuộc bên ngoài, HTTPS thông thường qua Traefik vẫn có thể là lựa chọn đơn giản hơn.

Đối với một bảng điều khiển nội bộ, một homelab nằm sau NAT, hoặc một máy chủ không muốn mở cổng inbound công khai, hướng đi qua tunnel có thể giải quyết gọn gàng một bài toán rất cụ thể.

## Danh sách kiểm tra trước khi chuyển đổi

Trước khi chuyển một ứng dụng sang chế độ tunnel-only, tôi kiểm tra các mục sau:

- Tunnel báo trạng thái **Connected**.
- Public hostname đã trỏ về `http://nitrobase-traefik:8081`.
- Tên miền đã được đánh dấu **Via Cloudflare Tunnel** trong Nitrobase.
- Ứng dụng phản hồi đúng thông qua public hostname.
- Mọi chính sách Cloudflare Access đều hoạt động đúng như mong đợi.
- Tôi vẫn có một cách khác để truy cập vào VPS, thường là SSH.
- Chỉ sau khi đảm bảo hết các mục trên, tôi mới tắt các cổng web công khai.

Thứ tự này rất quan trọng. Đóng tuyến truy cập ban đầu trước khi xác minh tunnel sẽ biến một cải tiến về mạng thành một sự cố gián đoạn dịch vụ hoàn toàn có thể tránh được.

## Tính năng này đang cố gắng giải quyết điều gì

Tính năng này không nhằm tuyên bố rằng tunnel bảo mật hơn mọi reverse proxy công khai. Bảo mật phụ thuộc vào toàn bộ cấu hình hệ thống, chứ không phải sự hiện diện của riêng một thành phần nào.

Bài toán thực tế cụ thể hơn nhiều:

> Làm thế nào để tôi xuất bản một ứng dụng từ VPS của riêng mình khi lưu lượng web inbound trực tiếp không khả dụng hoặc không mong muốn, mà không phải bảo trì thêm một bộ route thứ hai cho từng container?

Nitrobase sử dụng Cloudflare Tunnel làm lớp truyền tải (transport), một entrypoint Traefik riêng tư làm ranh giới định tuyến, và chế độ tunnel-only để loại bỏ đường web công khai khi không còn cần thiết.

Đây vẫn là một tính năng Beta. Các loại tường lửa, hệ thống mạng VPS, chính sách Cloudflare và hành vi ứng dụng khác nhau sẽ làm bộc lộ những trường hợp biên (edge case) cần được kiểm thử thêm.

Nhưng kết quả cuối cùng mà tôi hướng tới rất đơn giản: ứng dụng vẫn nằm trên hạ tầng do tôi kiểm soát, trong khi đường dẫn đi vào nó khớp với đúng ranh giới mạng mà tôi thực sự mong muốn.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
