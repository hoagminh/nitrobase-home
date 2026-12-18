---
title: "TRAEFIK DEFAULT CERT không phải là thông báo lỗi: Chẩn đoán DNS và TLS trên VPS"
description: "Hầu như bất kỳ ai từng self-host ứng dụng phía sau Traefik đều đã từng thấy cùng một màn hình trình duyệt..."
publishedAt: "2026-11-24"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "selfhosted"
  - "networking"
  - "tls"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fx37p6kqx1rz9k7d621au.png"
featured: false
draft: false
---

Hầu như bất kỳ ai từng self-host ứng dụng phía sau Traefik đều đã từng thấy cùng một màn hình trình duyệt:

```text
Your connection is not private
NET::ERR_CERT_AUTHORITY_INVALID
Issuer: TRAEFIK DEFAULT CERT
```

Trình duyệt cho bạn biết chứng chỉ không được tin cậy. Nó không cho bạn biết *vì sao* Let's Encrypt không cấp được chứng chỉ.

Có thể tên miền chưa có bản ghi DNS. Có thể bản ghi `A` đã trỏ đúng về VPS, nhưng một bản ghi `AAAA` bị bỏ quên vẫn đang trỏ về máy chủ cũ. Có thể cổng `443` đang bị tường lửa chặn. Có thể tên miền đang nằm sau Cloudflare Tunnel, nơi bản ghi `A` hoàn toàn không có ý nghĩa gì. Hoặc có thể chứng chỉ đã được cấp—nhưng lại từ staging CA của Let's Encrypt.

Khi bạn chỉ hiển thị một nhãn đỏ chung chung "HTTPS thất bại", mọi sự cố kể trên đều trông giống hệt nhau.

Đó chính là bài toán đằng sau tính năng **chẩn đoán tên miền và TLS** trong Nitrobase.

Nitrobase chỉ mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Hệ thống registry các bộ kiểm tra tên miền của nó không thay thế cho việc giám sát uptime từ bên ngoài một cách toàn diện, và cũng không thể tự sửa bản ghi DNS trong trang quản lý nhà đăng ký tên miền (registrar) của bạn. Nhiệm vụ của nó hẹp hơn: thăm dò trạng thái DNS và TLS thực tế để người dùng self-host có thể thấy ngay *tầng nào* đang gặp sự cố chỉ trong vài giây thay vì phải đoán mò.

## Tách riêng kiểm tra DNS, Tunnel và TLS thành các bước độc lập

Một route tên miền trong Nitrobase đi qua một registry nhỏ gồm các bộ kiểm tra (`dns`, `tunnel`, `cert`), trong đó mỗi bộ kiểm tra khai báo xem nó có áp dụng cho route đó hay không:

| Bộ kiểm tra | Khi nào chạy | Nội dung xác minh |
|---|---|---|
| `dns` | Các route VPS công khai (`!viaTunnel`) | Phân giải cả bản ghi `A` (IPv4) và `AAAA` (IPv6) để đối chiếu với các IP công khai của máy chủ |
| `tunnel` | Các route qua Cloudflare Tunnel (`viaTunnel`) | Báo cáo trạng thái kết nối `cloudflared` thực tế thay vì kỳ vọng có bản ghi `A` trỏ về VPS |
| `cert` | Bất kỳ route nào bật HTTPS | Thực hiện TLS handshake trực tiếp trên cổng `443` và kiểm tra chứng chỉ phía máy chủ |

Việc phân tách qua `appliesTo` giúp tránh một cảnh báo giả rất phổ biến. Một tên miền được định tuyến qua Cloudflare Tunnel sẽ dùng bản ghi CNAME trỏ tới mạng biên của Cloudflare—nó sẽ không bao giờ phân giải ra IP công khai của VPS. Nếu chạy kiểm tra bản ghi `A` tiêu chuẩn trên một hostname dùng tunnel, hệ thống sẽ luôn báo lỗi sai "DNS mismatch", vì vậy Nitrobase thay thế bước kiểm tra `dns` bằng `tunnel` (`connected`, `connecting`, `failing`, `stopped`).

## Cái bẫy bản ghi `AAAA` cũ (`dns_partial`)

Một trong những lỗi Let's Encrypt khó chịu nhất xảy ra khi bạn chuyển một tên miền từ host cũ sang VPS mới.

Bạn cập nhật bản ghi `A` sang địa chỉ IPv4 mới. Bạn chạy `ping app.example.com` từ laptop và thấy trả về IP mới. Mọi thứ trông có vẻ ổn—nhưng quá trình cấp chứng chỉ ACME vẫn liên tục thất bại.

Thủ phạm thường là một bản ghi `AAAA` (IPv6) cũ còn sót lại ở nhà đăng ký tên miền. Let's Encrypt ưu tiên dùng IPv6 khi tồn tại bản ghi `AAAA`, nên thử thách HTTP-01 bị gửi tới máy chủ cũ trong khi lệnh `ping` IPv4 của bạn lại đi tới máy chủ mới.

Nitrobase phân giải song song IPv4 và IPv6 (`dns.resolve4` và `dns.resolve6`) và đối chiếu *tất cả* địa chỉ trả về với danh sách IP công khai đã biết của VPS:

```text
Resolved DNS records vs. VPS public IPs:
  - 0 records returned            -> error:   dns_no_record
  - All records match server IPs  -> ok:      dns_ok
  - Some match, some don't        -> warning: dns_partial  (classic stale AAAA / old IP!)
  - None match server IPs         -> error:   dns_mismatch (shows resolved vs. expected)
```

Việc hiển thị trạng thái `dns_partial` kèm cả danh sách đã phân giải lẫn tập con khớp với máy chủ biến một bí ẩn tốn nửa tiếng đồng hồ thành một thao tác sửa lỗi trong mười giây.

## Vì sao công cụ thăm dò TLS cố tình dùng `rejectUnauthorized: false`

Nếu bạn kiểm tra HTTPS bằng `fetch("https://app.example.com")` thông thường hoặc `tls.connect()` ở chế độ nghiêm ngặt, Node sẽ ném ra một lỗi handshake mù mờ ngay khi gặp chứng chỉ tự ký hoặc hết hạn. Bạn biết được TLS bị lỗi, nhưng lại mất luôn thông tin về chính chứng chỉ đó.

`certChecker` của Nitrobase mở một socket `tls.connect()` thô trên cổng `443` với SNI (`servername`) đặt theo hostname và `rejectUnauthorized: false`—chỉ dùng để kiểm tra chứng chỉ ở chế độ chỉ đọc, tuyệt đối không dùng để gửi request ứng dụng hay thông tin xác thực:

```text
tls.connect({ host, port: 443, servername, rejectUnauthorized: false })
        |
        v
Read socket.getPeerCertificate() + socket.authorized
        |
        +--> validTo < now                           -> error:   cert_expired
        +--> !authorized && /TRAEFIK DEFAULT CERT/   -> error:   cert_default
        +--> !authorized (other issuer/error)        -> error:   cert_untrusted
        +--> /STAGING|Fake LE/i.test(issuer)         -> warning: cert_staging
        +--> expires within warningDays              -> warning: cert_expiring
        +--> authorized & healthy                    -> ok:      cert_ok
```

Chỉ riêng việc phân biệt giữa `cert_default` và `cert_untrusted` đã giúp tiết kiệm rất nhiều thời gian:

- **`cert_default` (`TRAEFIK DEFAULT CERT`):** Traefik đã có thể truy cập được trên cổng `443`, nghĩa là tường lửa và định tuyến của bạn đang hoạt động—chỉ là ACME vẫn chưa cấp xong (hoặc không thể xác thực) chứng chỉ Let's Encrypt mà thôi.
- **`cert_untrusted`:** Một dịch vụ khác đã phản hồi trên cổng `443` (proxy cấu hình sai, chứng chỉ tự ký từ origin, hoặc trỏ nhầm host).
- **`cert_unreachable`:** Kết nối TCP/TLS bị timeout hoặc bị từ chối hoàn toàn—hãy kiểm tra lại quy tắc tường lửa cho cổng `443` hoặc xem Traefik có đang chạy hay không.
- **`cert_staging`:** HTTPS có vẻ hoạt động trong một số công cụ, nhưng chứng chỉ lại được cấp từ staging CA của Let's Encrypt (`Fake LE`) và trình duyệt sẽ từ chối nó.
- **`cert_expiring`:** Chứng chỉ hiện tại vẫn hợp lệ, nhưng sắp hết hạn—giúp bạn có cảnh báo sớm nếu cơ chế gia hạn tự động đã ngừng hoạt động.

## Kiểm thử HTTPS thực tế trước khi mua tên miền

Đôi khi bạn chỉ muốn triển khai một ứng dụng lên VPS mới tinh và xác minh HTTPS đầu-cuối mà chưa cần đụng tới nhà đăng ký tên miền.

Nitrobase hỗ trợ các nhà cung cấp DNS wildcard không cần cấu hình (`sslip.io` cho IPv4/IPv6 và `nip.io` cho IPv4), tự động biến một địa chỉ IP máy chủ như `203.0.113.10` thành một hostname có thể phân giải (`my-app.203-0-113-10.sslip.io`). Kết hợp với một email ACME thật (`ACME_EMAIL`, dự phòng bằng email tài khoản admin thay vì các tên miền giữ chỗ như `example.com` vốn bị Let's Encrypt từ chối), bạn có thể kiểm thử chứng chỉ TLS thực tế ngay lập tức trên một máy chủ mới.

## Những gì kiểm tra tên miền vẫn chưa thể nhìn thấy

Quá trình lan truyền DNS diễn ra trên phạm vi toàn cầu và được lưu cache bởi các recursive resolver. Một lượt kiểm tra chạy từ control plane của Nitrobase chỉ thấy những gì resolver *của chính nó* nhìn thấy—ISP nội bộ của bạn hoặc các máy chủ xác thực đa điểm của Let's Encrypt có thể vẫn giữ bản ghi cache thêm vài phút.

Tương tự, `certChecker` chỉ xác minh chứng chỉ được trả về trên cổng `443`, chứ không kiểm tra xem container ứng dụng phía sau Traefik có đang trả về HTTP `200` hay không (việc đó thuộc về phần kiểm tra sức khỏe ứng dụng).

## Checklist của tôi khi không cấp được HTTPS trên VPS

- [ ] Cả bản ghi `A` *và* `AAAA` có đều trỏ duy nhất về VPS này không (không còn bản ghi IPv6 cũ sót lại)?
- [ ] Tên miền có đang được định tuyến qua Cloudflare Tunnel thay vì mở cổng công khai trực tiếp không?
- [ ] Cổng `443` (và `80` cho thử thách HTTP-01) đã được mở trên cả tường lửa của host lẫn tường lửa cloud chưa?
- [ ] Traefik đang trả về `TRAEFIK DEFAULT CERT` (ACME đang chờ/lỗi) hay là một dịch vụ khác đang phản hồi?
- [ ] Tài khoản ACME đã được cấu hình bằng địa chỉ email thật, không phải email giữ chỗ chưa?
- [ ] Chứng chỉ được cấp có đến từ Let's Encrypt bản production thay vì môi trường staging `Fake LE` không?
- [ ] Bạn có kịp phát hiện *trước* khi hết hạn nếu việc gia hạn bị lỗi sau 60 ngày nữa không?

Công cụ chẩn đoán tốt không biến TLS thành phép màu. Chúng chỉ thay thế thông báo "kết nối không riêng tư" bằng nguyên nhân chính xác để bạn biết mình cần mở màn hình nào tiếp theo.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
