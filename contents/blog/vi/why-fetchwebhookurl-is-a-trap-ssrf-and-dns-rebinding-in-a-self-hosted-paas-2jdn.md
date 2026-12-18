---
title: "Vì sao fetch(webhookUrl) là một cái bẫy: SSRF và DNS Rebinding trong PaaS self-hosted"
description: "Sớm hay muộn, một control plane self-hosted cũng phải gửi các outbound request tới những URL do người dùng của nó cung cấp..."
publishedAt: "2026-11-21"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "webdev"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0tgxmjyxjejqu194r50u.png"
featured: false
draft: false
---

Sớm hay muộn, một control plane self-hosted cũng phải gửi các outbound request tới những URL do người dùng cung cấp.

Một nhóm cấu hình webhook Discord hoặc webhook tùy chỉnh để nhận cảnh báo. Có người nhập một endpoint tương thích S3 để sao lưu hằng đêm. Người dùng khác lại dán URL của một kho lưu trữ Git hoặc kết nối tới một đích đồng bộ đám mây.

Cách triển khai ngây thơ chỉ gói gọn trong một dòng:

```ts
await fetch(userProvidedUrl, { method: "POST", body });
```

Vấn đề nằm ở nơi request đó được thực thi.

Nó chạy bên trong bảng quản trị—trên một máy chủ thường có quyền truy cập vào `127.0.0.1`, các mạng Docker nội bộ, các giao diện VPN riêng tư, cơ sở dữ liệu cục bộ, hoặc endpoint metadata của nhà cung cấp cloud tại `169.254.169.254`.

Nếu người dùng cung cấp một URL và panel gọi `fetch()` một cách mù quáng, họ có thể biến control plane thành một proxy đi thẳng vào mạng riêng của máy chủ.

Đây chính là bài toán đứng sau **cơ chế bảo vệ SSRF chiều đi và pinned HTTP** trong Nitrobase.

Nitrobase chỉ mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Các lớp bảo vệ này không loại bỏ toàn bộ rủi ro khi chạy các workload của bên thứ ba trên một VPS. Nhiệm vụ hẹp hơn của chúng là ngăn các URL chiều đi do người dùng cung cấp âm thầm chạm tới các địa chỉ nội bộ, trừ khi quyền truy cập mạng riêng được bật một cách tường minh.

## Vì sao kiểm tra chuỗi và `startsWith("127.")` thất bại ngay lập tức

Phản xạ đầu tiên khi bảo vệ URL thường là viết nhanh một đoạn kiểm tra chuỗi:

```ts
// Fragile: misses mapped, encoded, and alternate IP representations
if (host === "localhost" || host.startsWith("127.") || host.startsWith("192.168.")) {
  throw new Error("blocked");
}
```

Việc so khớp văn bản bỏ sót cách hệ điều hành và tầng mạng thực sự phân tích địa chỉ IP.

Hãy xem có bao nhiêu cách một địa chỉ vẫn có thể trỏ tới loopback hoặc link-local metadata:

- `localhost.` có dấu chấm ở cuối, hoặc `sub.localhost`;
- IPv6 ánh xạ IPv4 như `[::ffff:127.0.0.1]` hoặc `[::ffff:169.254.169.254]`;
- Địa chỉ dịch SIIT như `[::ffff:0:127.0.0.1]`;
- Ký hiệu IPv6 tương thích IPv4 (`[::127.0.0.1]`);
- Các dạng mã hóa NAT64 (`64:ff9b::/96`) và 6to4 (`2002::/16`) có nhúng bit IPv4 bên trong;
- Dải địa chỉ CGNAT (`100.64.0.0/10`), `0.0.0.0/8` ("this network"), và IPv6 unique-local (`fc00::/7`) hoặc link-local (`fe80::/10`).

Thay vì so khớp các mẫu văn bản, Nitrobase phân tích chuỗi IPv4 thành bốn byte và mở rộng chuỗi IPv6—bao gồm dạng rút gọn `::`, phần đuôi IPv4 nhúng, và `%zone` ID—thành tám hextet 16-bit. Mọi địa chỉ IPv4 được nhúng bên trong các định dạng chuyển tiếp cũng được trích xuất và đối chiếu với các dải CIDR IPv4 bị chặn.

```text
User hostname string
        |
        v
Normalize brackets, trailing dot, zone ID
        |
        +--> Parse IPv4 bytes -----> check private/CGNAT/metadata CIDRs
        |
        +--> Parse IPv6 hextets ---> unwrap mapped/NAT64/6to4 IPv4 ---> check CIDRs
```

Việc phân tích địa chỉ thay vì dùng regex trên chuỗi giúp đóng lại cả một lớp kỹ thuật vượt rào đơn giản ngay cả trước khi bất kỳ truy vấn DNS nào được gửi đi.

## Chỉ kiểm tra URL tại thời điểm lưu là chưa đủ

Ngay cả khi mọi dải IP tường minh đã được bao phủ, một hostname vẫn tạo ra khoảng trống về mặt thời gian:

```text
Time 0 (Save webhook):    evil.example.com  ──DNS──►  93.184.216.34 (public: allowed)

Time 1 (Send alert):      evil.example.com  ──DNS──►  127.0.0.1     (private: danger!)
```

Đây gọi là **DNS rebinding**.

Kẻ tấn công kiểm soát authoritative nameserver của tên miền với giá trị TTL ngắn. Khi Nitrobase xác thực webhook hoặc endpoint S3 lúc lưu cấu hình, DNS trả về một IP công khai bình thường. Sau đó, khi tác vụ sao lưu hoặc thông báo được kích hoạt, DNS lại trả về `127.0.0.1` hoặc `169.254.169.254`.

Một cái bẫy tương tự xảy ra với các bản ghi DNS xoay vòng: một tên miền duy nhất được cấu hình hai bản ghi A—một bản ghi công khai, một bản ghi nội bộ. Nếu bước xác thực chỉ kiểm tra `addresses[0]`, giai đoạn kết nối có thể lại chọn `addresses[1]`.

Nitrobase xử lý vấn đề này theo hai giai đoạn:

| Giai đoạn | Mục đích | Những gì được kiểm tra |
|---|---|---|
| Thời điểm lưu | Phản hồi nhanh trên UI | Từ chối các IP riêng tư dạng literal, các host không phân giải được, và mọi phản hồi DNS có chứa IP riêng tư |
| Thời điểm gửi / kết nối | Ngăn chặn TOCTOU & rebinding | Phân giải lại từ đầu, từ chối nếu *bất kỳ* địa chỉ nào là riêng tư, và ghim kết nối vào một IP đã kiểm tra |

Một endpoint trả về lẫn lộn các bản ghi DNS công khai và riêng tư sẽ bị từ chối hoàn toàn khi chế độ mạng riêng đang tắt.

## Ghim socket—và vì sao các runtime khiến việc này trở nên phức tạp

Việc phân giải hostname một lần trong mã ứng dụng không tự động ngăn HTTP client phân giải lại lần thứ hai khi mở socket TCP.

```text
Naive check-then-fetch:
  1. dns.lookup(host)  -> 93.184.216.34 (ok!)
  2. fetch(url)        -> OS calls dns.lookup(host) AGAIN -> 127.0.0.1 (rebound!)
```

Outbound HTTP client của Nitrobase tránh dùng `fetch()` cho các host chịu ảnh hưởng từ người dùng, mà thay vào đó sử dụng `node:http` / `node:https` với ba thiết lập nghiêm ngặt:

1. **Callback `lookup` tùy chỉnh (`pinnedLookup`):** Buộc socket chỉ kết nối duy nhất tới một địa chỉ IP đã được xác minh trước thay vì truy vấn lại DNS.
2. **Không dùng connection pooling (`agent: false`):** Đảm bảo kiểm tra socket mới cho mỗi request để các kết nối cũ trong pool không thể tồn tại dai dẳng qua các lần thay đổi cấu hình.
3. **Xác minh đầu bên kia của socket khi `connect`:** Kiểm tra `socket.remoteAddress` ngay khi kết nối TCP được thiết lập.

Bước kiểm tra thứ ba tồn tại vì một thực tế tinh vi giữa các runtime: các JavaScript runtime thay thế (chẳng hạn lớp tương thích Node của Bun) không phải lúc nào cũng tuân thủ tùy chọn `lookup` tùy chỉnh giống như cách Node làm—một số runtime vẫn tự thực hiện phân giải DNS ở bên trong.

Việc xác minh `socket.remoteAddress` thực tế đã kết nối sẽ bắt được tình huống rebind ngay cả khi tầng socket bên dưới bỏ qua `pinnedLookup`, lập tức hủy socket trước khi dữ liệu HTTP kịp trao đổi:

```text
resolvePinned(host) -> 93.184.216.34 (verified public)
        |
        v
http.request(..., { lookup: pinnedLookup, agent: false })
        |
        v
on socket connect -> check socket.remoteAddress
        |
        +-- matches public IP  --> send request
        +-- private / empty    --> request.destroy("blocked")
```

## Redirect và HTTP thuần cũng nằm trong cùng một ranh giới

Việc chặn DNS rebinding ở chặng đầu tiên sẽ chẳng giúp ích được nhiều nếu máy chủ từ xa có thể trả về một phản hồi chuyển hướng:

```http
HTTP/1.1 302 Found
Location: http://169.254.169.254/latest/meta-data/iam/security-credentials/
```

Các HTTP client tiêu chuẩn như `fetch()` mặc định tự động đi theo redirect (`redirect: "follow"`). Mỗi chặng chuyển hướng sẽ âm thầm thoát khỏi quy trình xác thực SSRF của bạn, trừ khi mọi đích chuyển hướng đều được xác thực lại qua cùng một pipeline.

Nitrobase coi các redirect trên những outbound request được bảo vệ là lỗi tường minh thay vì các chặng cần đi theo:

- **Không tự động redirect:** Việc sử dụng `http.request` / `https.request` đồng nghĩa với việc các phản hồi `3xx` được trả về trực tiếp và phân loại là lỗi từ chối redirect không thể thử lại.
- **Mặc định dùng HTTPS:** Các URL `http://` thuần bị chặn trừ khi người dùng đã bật tường minh tùy chọn **mạng riêng** cho một endpoint self-hosted nội bộ.
- **Giới hạn dung lượng đọc phản hồi:** Ngay cả một máy chủ từ xa hợp lệ cũng có thể làm cạn kiệt bộ nhớ của panel bằng cách stream hàng gigabyte dữ liệu trả về. Nitrobase giới hạn dung lượng đọc phản hồi (`maxResponseBytes`)—cắt bớt nội dung phản hồi chẩn đoán ở mức 64 KiB đối với webhook hoặc ngắt gọn các lượt tải xuống đồng bộ đám mây vượt quá giới hạn.

## Nơi Nitrobase áp dụng ranh giới này

Cơ chế chống SSRF chỉ phát huy tác dụng nếu mọi bề mặt outbound do người dùng cung cấp đều áp dụng nó một cách nhất quán, chứ không chỉ riêng webhook:

- **Webhook thông báo & kênh chat:** Discord, Slack, Telegram, webhook có chữ ký tùy chỉnh, và các host SMTP.
- **Đích sao lưu & đồng bộ đám mây:** Các endpoint tương thích S3 tùy chỉnh, Cloudflare R2, Backblaze B2, và Appwrite hoặc các nhà cung cấp đồng bộ bên ngoài.
- **Clone kho lưu trữ Git:** Ngay cả URL Git cũng phải phân giải host trước thông qua `resolveGitHost()`, từ chối các hostname trộn lẫn bản ghi công khai và riêng tư, đồng thời chặn hành vi chèn thông tin xác thực không chuẩn trong URL kho lưu trữ.

Đồng thời, một PaaS self-hosted thường thực sự cần giao tiếp với một instance MinIO nội bộ trên VLAN riêng hoặc một máy chủ Gitea cục bộ qua VPN.

Đó là lý do Nitrobase thiết kế `allowPrivate` thành một tùy chọn tường minh cho từng đích đến thay vì tắt kiểm tra trên toàn cục. Các endpoint công khai vẫn được bảo vệ; các endpoint nội bộ có chủ đích được đánh dấu rõ ràng là kết nối mạng riêng.

## Những gì cơ chế bảo vệ SSRF vẫn chưa thể ngăn chặn

Một lớp bảo vệ outbound HTTP thu hẹp những gì người dùng panel có thể khiến control plane gửi request tới. Nó không phải là một tường lửa egress hoàn chỉnh.

Nó không giới hạn những gì các container ứng dụng tùy ý được triển khai trên VPS quản lý gửi request từ bên trong mạng Docker riêng của chúng, và cũng không làm cho một endpoint webhook không đáng tin cậy trở nên an toàn nếu quản trị viên cố tình bật chế độ mạng riêng cho nó. Phân tách mạng trên máy chủ vẫn là lớp phòng thủ vành đai ngoài thực sự.

## Danh sách kiểm tra outbound URL của tôi

Trước khi gọi tới một URL bên ngoài từ control plane hoặc API backend, đây là những câu hỏi tôi muốn kiểm tra:

- [ ] Các dải IPv4-mapped IPv6, NAT64, 6to4 và CGNAT có được phân tích bằng số học thay vì regex không?
- [ ] Quá trình xác thực có từ chối các hostname có phản hồi DNS trộn lẫn IP công khai và riêng tư không?
- [ ] IP đã phân giải có được ghim tại thời điểm kết nối thay vì thực hiện tra cứu DNS lần hai bên trong `fetch()` không?
- [ ] Listener `connect` của socket có xác minh lại `socket.remoteAddress` với các dải địa chỉ riêng tư không?
- [ ] Các chuyển hướng HTTP `3xx` có bị chặn thay vì tự động đi theo một cách âm thầm không?
- [ ] Giao thức `http://` thuần có bị từ chối đối với các endpoint công khai không?
- [ ] Nội dung phản hồi có được giới hạn dung lượng theo byte đi kèm với timeout request nghiêm ngặt không?
- [ ] Quyền truy cập mạng riêng có yêu cầu bật chủ động theo từng cấu hình thay vì là một cơ chế dự phòng ẩn không?

Chỉ một lệnh `fetch(url)` đơn giản đã che giấu toàn bộ những quyết định đó sau sự tiện lợi. Thay thế nó bằng một pinned client sẽ biến một rủi ro mạng ngầm ẩn thành mã hạ tầng tường minh.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
