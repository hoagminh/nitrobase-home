---
title: "Vì sao đóng kênh SSH không dừng được lệnh đang chạy bên trong"
description: "Khi xây dựng một PaaS self-hosted, gần như mọi tác vụ quan trọng đều đi qua SSH. Khởi tạo..."
publishedAt: "2026-11-23"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "ssh"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F77huezqmh11sc4nwygf4.png"
featured: false
draft: false
---

Khi bạn xây dựng một PaaS self-hosted, gần như mọi thứ quan trọng đều đi qua SSH.

Khởi tạo Docker. Tải lên tệp Compose. Stream gói sao lưu. Hủy một bản build chạy quá lâu.

Ban đầu, ta rất dễ bị cám dỗ bọc `ssh2` trong một hàm helper nhỏ:

```ts
conn.exec(command, (err, stream) => {
  // collect stdout and stderr
});
```

Lớp trừu tượng đó hoạt động ổn cho đến lần đầu tiên người dùng nhấn **Cancel** khi `docker compose build` chạy chậm, hoặc một lệnh bị treo bên trong container lỗi, hay một thao tác ghi tệp chạm vào thư mục symlink trên máy chủ từ xa.

Việc đóng kênh SSH không đồng nghĩa với việc dừng cây tiến trình ở phía máy chủ từ xa.

Chính những vấn đề này đã định hình nên **SSH executor và các script quản lý tệp** trong Nitrobase.

Nitrobase chỉ mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Quá trình tự động hóa qua SSH vẫn phụ thuộc vào thông tin xác thực máy chủ đáng tin cậy và hành vi của hệ điều hành, vì vậy executor tập trung vào việc làm cho thao tác hủy tác vụ, xác minh host và ghi tệp từ xa trở nên nhất quán, dễ dự đoán thay vì giả định SSH là một sandbox.

## OpenSSH không phải lúc nào cũng tuân theo tín hiệu trên kênh

Giao thức SSH có hỗ trợ bản tin `signal` để client yêu cầu máy chủ gửi `SIGTERM` hoặc `SIGKILL` tới lệnh đang chạy bên trong một kênh.

Trên thực tế, cơ chế này tồn tại hai vấn đề lớn:

1. **OpenSSH từ chối các yêu cầu gửi tín hiệu qua kênh trên phiên `root`** ("requires privilege separation") hoặc bỏ qua chúng tùy thuộc vào cấu hình máy chủ và subsystem.
2. **Đóng luồng phía client vẫn để lại các tiến trình cháu tiếp tục chạy** nếu shell đã khởi chạy một quá trình build, `docker` hoặc pipeline sao lưu mà không có sự điều phối theo nhóm tiến trình (process group).

Nếu bảng điều khiển báo "Job cancelled" trong khi `docker build` vẫn tiếp tục ngốn CPU và ổ đĩa trên VPS thêm mười phút nữa, thì control plane và máy chủ lúc này đã bị lệch trạng thái.

## Gắn thẻ cho lệnh để một kênh khác có thể tìm thấy cây tiến trình

Nitrobase xử lý timeout và việc hủy tác vụ từ xa theo hai hướng trong `withRemoteTimeout()` và `SshExecutor`:

```text
Channel 1 (command):
  exec timeout --kill-after=10s 300s sh -c ': nitrobase-job-<tag>; <command>'

Cancel / Timeout fires:
  |
  +--> Channel 2 (signal): pkill -TERM -f nitrobase-job-<tag>
  |       |
  |       +--> grace period expires? --> pkill -KILL -f nitrobase-job-<tag>
  |
  +--> stream.resume() if paused for backpressure
```

Ba chi tiết nhỏ sau giúp cơ chế này hoạt động tin cậy trong thực tế:

1. **Dùng GNU `timeout` ngay trong shell:** Bọc lệnh trong `timeout --kill-after=10s` sẽ đưa tác vụ vào một nhóm tiến trình, giúp gửi tín hiệu dọn dẹp các tiến trình con một cách gọn gàng khi hết thời hạn, kèm theo một bộ đếm thời gian dự phòng cục bộ (slack timer) nếu máy chủ thiếu lệnh `timeout`.
2. **Một dấu đánh dấu vô hại trong `argv` (`: nitrobase-job-<tag>;`):** Lệnh tích hợp dấu hai chấm (`:`) trong POSIX `sh` không làm gì cả (no-op), nhưng thẻ vẫn nằm nguyên trong danh sách đối số của tiến trình `sh -c`. Nếu người dùng hủy tác vụ, Nitrobase sẽ mở một kênh thứ hai trên cùng kết nối SSH đó và chạy `pkill -TERM -f` (sau đó là `KILL` nếu hết thời gian ân hạn) nhắm chính xác vào thẻ duy nhất của lần chạy đó.
3. **Gỡ chặn các luồng đang tạm dừng khi hủy:** Khi truyền luồng dữ liệu nhị phân lớn như bản sao lưu, cơ chế backpressure có thể tạm dừng kênh SSH (`stream.pause()`). Khi hủy tác vụ, `SshExecutor` gọi `channel.resume()` để tiến trình ghi ở phía từ xa không bị kẹt chờ bộ đệm đầy khi tín hiệu `SIGTERM` tới.

Bản thân lệnh shell luôn được bọc trích dẫn chuẩn POSIX (`shellQuote`) và các thẻ tác vụ được kiểm tra chặt chẽ (`[a-z0-9]{8,32}`) để dấu đánh dấu không bao giờ có thể bị mở rộng thành một lệnh khác.

## Ghi tệp từ xa mà không đi theo symlink

Việc tải lên một tệp `.env` hoặc `compose.yml` qua SSH thường được viết đơn giản là:

```sh
cat > /etc/nitrobase/apps/my-app/compose.yml
```

Cách làm này có thể gây lỗi âm thầm theo ba kịch bản:

- Nếu một thư mục cha hoặc chính tệp đích bị thay thế bằng một symlink trỏ tới `/etc/passwd` hay thư mục của ứng dụng khác, `cat >` sẽ đi theo symlink đó và ghi đè lên tệp đích nằm ngoài `/etc/nitrobase`.
- Nếu kết nối SSH bị rớt giữa chừng, tệp đích sẽ rơi vào trạng thái ghi dở dang.
- Khoảng trắng ở đầu hoặc cuối tệp khi đọc về sẽ bị cắt mất nếu bạn chỉ gọi `.trim()` lên stdout của lệnh.

Nitrobase tải lên và đọc các tệp được quản lý thông qua `managedWriteScript()` và `managedReadScript()`, giới hạn nghiêm ngặt trong `/etc/nitrobase/`:

```text
stdin bytes
    |
    v
1. assertManagedPath()        reject "..", relative paths, outside /etc/nitrobase/
    |
    v
2. realpath -m "$dir"         refuse if any parent component is a symlink
    |
    v
3. mkdir -p && realpath -e    re-verify resolved directory still matches
    |
    v
4. mktemp -> cat -> chmod     write safely to a temp file in the same dir
    |
    v
5. mv -fT "$tmp" "$target"    atomic swap; -T replaces target symlink instead of following
```

Hãy chú ý kỹ bước 5 (`mv -fT`): nếu không có `-T`, trong trường hợp `$target` tình cờ là một symlink trỏ tới một thư mục, `mv` sẽ di chuyển tệp tạm vào *bên trong* thư mục đó thay vì thay thế chính đường dẫn đích. Còn khi đọc, `managedReadScript()` xác minh `realpath -e` trùng khớp với đường dẫn, kiểm tra `-f` (tệp thông thường), và xuất kết quả dưới dạng `base64` để mọi ký tự xuống dòng ở cuối tệp đều được giữ nguyên vẹn khi cắt khoảng trắng của stdout.

## Xác minh khóa host không phải là `() => true`

Nhiều ví dụ về SSH client chứa một lối tắt chết người:

```ts
// Silent MITM vulnerability
hostVerifier: () => true
```

Tắt kiểm tra host key biến mọi lần triển khai tự động thành một kết nối không xác thực, dễ bị tấn công xen giữa (man-in-the-middle) nghe lén hoặc can thiệp—ngay cả khi VPS vừa được cấp phát lại sạch sẽ với một định danh hoàn toàn mới mà quản trị viên cần phải xác minh.

Nitrobase sử dụng cơ chế **Trust On First Use (TOFU)** thông qua `openClient()`:

- Trong lần kết nối đầu tiên tới một máy chủ mới (chưa có `expected`), `hostVerifier` tính toán dấu vân tay SHA-256 và lưu lại qua `onFirstSeen` *trước khi* đánh dấu kết nối đã sẵn sàng.
- Mọi lệnh, phép kiểm tra hoặc phiên shell tiếp theo đều đối chiếu khóa nhận được với dấu vân tay đã lưu.
- Nếu khóa của VPS bất ngờ thay đổi, Nitrobase sẽ ném ra lỗi `HostKeyMismatchError` và từ chối kết nối thay vì âm thầm tin tưởng khóa mới.

## Một kết nối SSH cho mỗi tác vụ, kèm giải mã UTF-8 chuẩn xác và kiểm soát luồng

Việc mở một phiên bắt tay TCP và trao đổi khóa SSH mới cho từng lệnh nhỏ như `docker inspect` hay `mkdir` sẽ làm chậm quá trình triển khai và chạm ngưỡng giới hạn kết nối `MaxStartups` trên OpenSSH.

`SshExecutor` khởi tạo muộn (lazy) một kết nối SSH cho mỗi tác vụ, tái sử dụng kết nối đó qua các kênh (`exec`, `upload`, `readFile`), xóa ngay promise đã lưu cache khi xảy ra sự kiện `close` để bước tiếp theo tự kết nối lại nếu bị rớt mạng, đồng thời gắn kèm mỗi luồng với:

- **`StringDecoder("utf8")`:** Ngăn các ký tự log UTF-8 nhiều byte bị cắt đôi thành ký tự lỗi (replacement character) qua ranh giới các gói tin TCP.
- **Kiểm soát luồng tường minh (`onFlowControl`):** Cung cấp các hook `pause()` và `resume()` cho bên gọi như tác vụ stream sao lưu, giữ mức tiêu thụ bộ nhớ ổn định khi tốc độ ghi xuống S3 hoặc ổ đĩa chậm hơn giao diện mạng của VPS.

## Những giới hạn giả định của một SSH executor

Một executor đảm bảo cách Nitrobase gửi lệnh, hủy lệnh, ghi tệp trong `/etc/nitrobase` và kiểm tra khóa host.

Nó không giới hạn những lệnh nào được phép chạy một khi đã xác thực với tư cách người dùng SSH—nếu kẻ tấn công chiếm được cơ sở dữ liệu và khóa mã hóa của control plane, hoặc đã nắm quyền root trên VPS, thì cơ chế ghim khóa host (host-key pinning) và `managedWriteScript` không thể ngăn chặn hành vi lạm dụng có chủ đích. Bảo mật ở tầng đó vẫn phụ thuộc vào việc bảo vệ control plane và thông tin đăng nhập VPS.

## Danh sách kiểm tra của tôi khi chạy lệnh từ xa qua SSH

Trước khi tin tưởng sử dụng một tầng thực thi SSH tự động trên môi trường production, đây là những trường hợp biên tôi luôn kiểm tra:

- Khóa host có được xác minh bằng dấu vân tay SHA-256 đã lưu thay vì chấp nhận mọi khóa hay không?
- Thao tác hủy tác vụ có kết thúc cả các tiến trình cháu trên VPS thay vì chỉ đóng socket cục bộ hay không?
- Có cơ chế timeout dự phòng ngay bên trong máy chủ từ xa phòng trường hợp mất kết nối mạng giữa chừng khi lệnh đang chạy hay không?
- Đường dẫn tệp từ xa có được chuẩn hóa và kiểm tra bằng `realpath` để ngăn chặn thoát khỏi thư mục qua symlink (symlink escape) hay không?
- Thao tác ghi tệp từ xa có được ghi qua tệp tạm rồi hoán đổi nguyên tử (atomic swap) bằng `mv -T` hay không?
- Các luồng nhị phân dài có hỗ trợ cơ chế backpressure `pause()` / `resume()` để những bản sao lưu lớn không làm máy chủ bị tràn bộ nhớ (OOM) hay không?
- Luồng log UTF-8 có được giải mã bằng bộ giải mã có trạng thái (stateful decoder) qua ranh giới các gói tin hay không?

Chạy `conn.exec("docker compose up -d")` thì ngày đầu tiên đã hoạt động ngay. Nhưng xử lý tốt timeout, symlink, hủy tác vụ và chống tấn công MITM mới là thứ biến một lớp bọc SSH thành phần mềm hạ tầng thực thụ.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
