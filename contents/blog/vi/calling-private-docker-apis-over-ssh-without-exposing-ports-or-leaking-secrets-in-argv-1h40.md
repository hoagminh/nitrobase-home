---
title: "Gọi các Docker API nội bộ qua SSH mà không mở port hay làm lộ secret trong argv"
description: "Giả sử control plane của bạn đang quản lý một VPS từ xa qua SSH và cần gọi một HTTP endpoint bên trong..."
publishedAt: "2026-12-09"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F379khyzkistufjum0yw0.png"
featured: false
draft: false
---

Giả sử control plane của bạn quản lý một VPS từ xa qua SSH và cần gọi một HTTP endpoint bên trong một container đang chạy—ví dụ: kích hoạt Supabase Edge Function từ test console, chạy một RPC, hoặc khởi tạo quy trình import.

Hai cách tiếp cận dễ nghĩ tới nhất đều có những nhược điểm đáng ngại:

1. **Gọi qua public URL:** Sẽ thất bại khi ứng dụng chưa có domain công khai, nằm sau Cloudflare Access/WAF, hoặc đi qua firewall đang chặn IP của panel.
2. **Chạy `curl -H "Authorization: Bearer $SECRET" -d "$BODY" ...` qua SSH:** Làm rò rỉ toàn bộ API key và payload vào danh sách tiến trình của máy chủ từ xa (`ps aux` / `/proc/<pid>/cmdline`), dễ phát sinh lỗi shell-quoting, và khiến một response body quá lớn làm tràn bộ nhớ.

Trong **Nitrobase** (`src/server/services/gateway.ts`), các lệnh gọi HTTP phía server tới gateway của ứng dụng không bao giờ rời khỏi host được quản lý, không bao giờ mở port ra ngoài public, và không bao giờ đưa dù chỉ một header, token hay request body vào `argv`.

Dưới đây là cách hoạt động của pattern `curl -K -` dùng một lần.

## 1. Chạy một container `curl` dùng một lần trên mạng Docker nội bộ

Thay vì publish các port nội bộ lên `0.0.0.0`, `gatewayCommand()` khởi chạy một container tạm thời gắn trực tiếp vào mạng proxy nội bộ của host:

```sh
docker run --rm -i \
  --network <proxy-network> \
  <curl-image> \
  -s -S -i --no-progress-meter \
  --max-time <seconds> \
  -w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n' \
  -K - \
  | head -c <maxResponseBytes + 1>
```

Vì container tham gia vào `<proxy-network>`, nó kết nối trực tiếp tới `http://<container>:<port><path>` qua Docker DNS—không cần đi vòng qua TLS, không cần mở public port, và cờ `--rm` sẽ dọn dẹp container ngay khi request hoàn tất.

## 2. Truyền URL, headers và body hoàn toàn qua `stdin` (`-K -`)

Cờ `-K -` báo cho `curl` đọc file cấu hình từ `stdin` thay vì từ các tham số dòng lệnh.

`curlConfig()` tạo cấu hình đó hoàn toàn trong bộ nhớ sau khi kiểm tra hợp lệ chặt chẽ:

```text
url = "http://app-kong:8000/functions/v1/hello?mode=test"
request = "POST"
header = "Authorization: Bearer eyJ..."
header = "Content-Type: application/json"
data-binary = "{\"name\":\"nitrobase\"}"
```

Mọi thành phần đều được kiểm tra hợp lệ *trước khi* được tuần tự hóa:

- **Các thành phần URL không bao giờ nhận host do người dùng tự nhập:** `gatewayUrl()` kiểm tra `container` theo biểu thức `/^[a-z0-9][a-z0-9_.-]*$/`, `port` nằm trong khoảng `1..65535`, `path` theo `/^\/[A-Za-z0-9._~\-/]*$/` (từ chối rõ ràng `..`), và kiểm tra riêng `query` theo danh sách cho phép đã được mã hóa phần trăm.
- **Kiểm soát header & byte NUL:** Tên header phải khớp với `/^[A-Za-z0-9-]{1,64}$/`, giá trị header không được chứa `\r` hay `\n` (ngăn chặn CRLF injection), và `curlConfigString()` từ chối các byte NUL `\0` đồng thời escape `\`, `"`, `\n`, `\r`, `\t` và `\v`.
- **Không lộ thông tin nhạy cảm trong `ps`:** Trên VPS từ xa, `ps aux` chỉ thấy `curl ... -K -`. Token, cookie và JSON payload chỉ đi qua pipe `stdin` của SSH.

## 3. Giới hạn `stdout` bằng `head -c`—và đưa status + timing ra `stderr`

Một endpoint nội bộ gặp sự cố có thể dễ dàng trả về khối JSON nặng 200 MB hoặc một luồng dữ liệu vô hạn. Việc chuyển hướng `stdout` qua `| head -c <maxResponseBytes + 1>` giúp giới hạn bộ nhớ và băng thông một cách gọn gàng (byte `+ 1` giúp `parseGatewayResponse()` phát hiện chính xác `truncated = Buffer.byteLength(stdout, "utf8") > maxResponseBytes`).

Có một điểm cần lưu ý: nếu bạn xuất metadata từ cờ `-w` của `curl` ra `stdout`, **`head -c` sẽ cắt mất phần này mỗi khi response bị cắt ngắn!**

Bằng cách điều hướng `-w` sang `stderr` kèm một marker duy nhất:

```text
-w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n'
```

`stdout` giữ nguyên 100% là HTTP response thuần túy (headers + body từ `curl -i`), trong khi `stderr` trả về chính xác mã trạng thái HTTP và tổng độ trễ ngay cả khi `stdout` bị cắt ngắn—và `gatewayError()` sẽ loại bỏ dòng marker nếu bản thân `curl` báo lỗi truyền tải.

## 4. Đừng quên các khối `HTTP/1.1 100 Continue`

Khi gửi body cho request `POST` kèm `curl -i`, các upstream gateway thường trả về một khối header trung gian `1xx` trước response thực sự:

```http
HTTP/1.1 100 Continue

HTTP/1.1 200 OK
Content-Type: application/json

{"ok":true}
```

Một bộ phân tích đơn giản chỉ tách theo chuỗi `\r\n\r\n` đầu tiên sẽ hiểu nhầm `100 Continue` là trạng thái cuối cùng và coi phần header `200 OK` thực sự là body. `parseGatewayResponse()` lặp qua các khối `HTTP/x.y <status>` ở đầu cho đến khi `status >= 200 || status < 100`, nhờ đó các response trung gian `1xx` được bỏ qua hoàn toàn.

## Checklist của tôi khi gọi các HTTP service Docker nội bộ qua SSH

- Dùng container chạy một lần `docker run --rm -i --network <private-net>` thay vì mở port của các service nội bộ
- Truyền URL, method, headers và `data-binary` qua `curl -K -` trên `stdin` để secret không bao giờ xuất hiện trong `argv` hay `ps`
- Kiểm tra tên container, port, path (không chứa `..`), query, tên/giá trị header (không chứa `\r`/`\n`) và byte NUL trước khi ghi cấu hình curl
- Giới hạn `stdout` bằng `head -c <max + 1>` và xuất `-w '%{stderr}<marker>%{http_code} %{time_total}\n'` để việc cắt ngắn không làm mất mã trạng thái hay thời gian phản hồi
- Bỏ qua các khối header `1xx` (`100 Continue`) ở đầu khi phân tích kết quả từ `curl -i`

Việc chạy `curl -K -` bên trong một container tạm thời trên mạng nội bộ giúp biến một câu lệnh SSH dài dòng, dễ làm lộ secret thành một lệnh gọi gateway nội bộ có kiểm soát, dễ truy vết và hoàn toàn không phải mở port ra ngoài.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
