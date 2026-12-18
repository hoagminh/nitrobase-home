---
title: "Tại sao việc ghi trực tiếp vào Docker Volume từ Host lại là lỗ hổng Symlink Escape (và cách docker cp + ustar khắc phục)"
description: "Giả sử bạn đang xây dựng một trình soạn thảo Edge Functions cho Supabase self-hosted. Container chạy functions..."
publishedAt: "2026-12-10"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "supabase"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F4r9u21tbtq5w0cqht0va.png"
featured: false
draft: false
---

Giả sử bạn đang xây dựng một trình soạn thảo Edge Functions cho Supabase self-hosted. Container chạy functions mount thư mục `/srv/app/volumes/functions` vào `/home/deno/functions`.

Cách đơn giản nhất để triển khai một function từ control plane là SSH vào máy host và ghi các tệp tin trực tiếp vào `/srv/app/volumes/functions/hello/index.ts`.

Đường tắt tưởng chừng vô hại đó chính là một lỗ hổng **container-to-host symlink escape** kinh điển:

1. Vì container sở hữu `/home/deno/functions`, mã nguồn chạy bên trong container có thể thay thế `hello` bằng một symlink trỏ tới `/etc/cron.d` — hoặc thay thế `hello/index.ts` bằng một symlink trỏ tới `/root/.ssh/authorized_keys`.
2. Bên trong container, symlink đó không trỏ tới vị trí nào nguy hiểm cả.
3. Lần tiếp theo khi control plane phía host ghi tệp vào `/srv/app/volumes/functions/hello/index.ts` với quyền `root`, **kernel của máy host sẽ lần theo symlink do container cài cắm ngay trên hệ thống tệp của host.**

Trong **Nitrobase** (`src/server/services/supabase/edge-functions.ts`), mọi thao tác đọc, ghi, đổi tên và xóa các tệp Edge Function đều đi **qua container** (`docker cp` một luồng tar trên `stdin` và `docker exec` cho `rm`/`mv`), tuyệt đối không đi qua đường dẫn volume trên host.

Dưới đây là cách mô hình này hoạt động từ đầu đến cuối.

## 1. Stream một tệp tar `ustar` có tính xác định (deterministic) qua `stdin` vào `docker cp -`

Thay vì chạm vào đường dẫn trên host hay loay hoay xử lý shell-escape với heredoc cho các tệp nhị phân (Wasm, hình ảnh, phông chữ), hàm `buildTar()` tạo trực tiếp một bản lưu trữ POSIX `ustar` tối giản ngay trong bộ nhớ:

- **Chỉ hỗ trợ tệp thông thường (`type '0'`) và thư mục (`type '5'`)** — tuyệt đối không cho phép symlink, device node hay FIFO.
- **Kiểm tra đường dẫn nghiêm ngặt trước khi đóng gói (`assertFunctionFiles`):** Mọi phân đoạn đường dẫn phải khớp với `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/` (không có dotfile, không có `..`, đường dẫn POSIX đã chuẩn hóa), tổng số lượng tệp và dung lượng byte đều được giới hạn, đồng thời các xung đột giữa tệp và thư mục (như tải lên cả `utils` lẫn `utils/hash.ts`) sẽ bị từ chối ngay từ đầu.
- **Đầu ra có tính xác định:** Các thư mục được ghi trước theo thứ tự đã sắp xếp, tiếp theo là các tệp đã sắp xếp, tự động tách các đường dẫn dài qua hai trường header `prefix` (155 byte) và `name` (100 byte) của định dạng ustar.

Buffer tar đó được pipe thẳng vào lệnh `docker cp - <container>:<dir>` qua `stdin` của SSH. Bất kỳ symlink nào bên trong container cũng sẽ chỉ được phân giải trong mount namespace riêng của container — không bao giờ chạm tới hệ thống tệp của host.

## 2. Đưa vào thư mục ẩn tạm thời, sau đó hoán đổi nguyên tử (atomic swap) bên trong container

Việc giải nén trực tiếp đè lên thư mục function đang chạy sẽ để lại các tệp ghi dở dang trên ổ đĩa nếu quá trình tải lên bị gián đoạn giữa chừng — và còn có thể đi theo một thư mục đích đã bị biến thành symlink từ trước.

Hàm `deployFunctionScript()` giải nén tệp tar vào một thư mục staging ẩn (`.nitrobase-staging-<id>`) rồi thực hiện hoán đổi ngay bên trong container:

```sh
set -e
[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" = true ] || {
  echo "Container is not running" >&2
  exit 96
}
docker cp - "$container:$dir"
docker exec "$container" sh -c 'cd "$1" && rm -rf -- "$2" && mv -T -- "$3" "$2"' \
  sh "$dir" "$name" "$staging"
```

Có ba chi tiết nhỏ chuẩn POSIX đảm nhận phần việc quan trọng ở đây:

- **Thư mục staging ẩn không xuất hiện khi liệt kê:** `eachFolderScript()` duyệt qua `for d in ./*/;` (tự động bỏ qua các dotfile như `.nitrobase-staging-*`) và bỏ qua tường minh các symlink bằng điều kiện `[ -d "$n" ] && [ ! -L "$n" ]`.
- **`rm -rf -- "$2"` hủy liên kết (unlink) chính symlink bị cài cắm:** Nếu container đã thay thế `$name` bằng một symlink, `rm -rf` sẽ xóa bản thân entry symlink đó chứ không lần theo nó để xóa thư mục đích.
- **`mv -T -- "$3" "$2"` ngăn chặn việc lồng thư mục ngoài ý muốn:** Nếu không có cờ `-T` (`--no-target-directory`), trong trường hợp `$2` vì lý do nào đó vẫn tồn tại dưới dạng thư mục, `mv` sẽ di chuyển thư mục staging vào *bên trong* `$2/$staging` thay vì thay thế `$2`.

## 3. Đọc tar theo hướng phòng thủ (`docker cp <c>:<dir>/. -`)

Việc đọc mã nguồn function ngược trở lại trình soạn thảo cũng sử dụng chung ranh giới daemon tương tự:

```sh
docker cp "$container:$dir/$folder/." - | base64
```

Trên control plane, hàm `parseTarBytes()` phân tích luồng dữ liệu một cách cẩn trọng:

- Hỗ trợ các header tên dài chuẩn PAX (`x`) và GNU (`L`), đồng thời loại bỏ tiền tố `./` ở đầu.
- **Âm thầm bỏ qua symlink, device, FIFO và bất kỳ đường dẫn không an toàn nào** (ghi nhận chúng vào `skipped[]` thay vì đọc nội dung).
- Áp đặt giới hạn `maxFiles` và `maxBytes` (`FUNCTION_SOURCE_LIMITS`) trước khi cấp phát các buffer không giới hạn.

Và khi liệt kê thư mục bên trong các container tối giản (Alpine/BusyBox so với Debian/Ubuntu), `eachFolderScript()` tránh dùng `find -printf` vốn chỉ có trên GNU bằng cách dò thử `stat -c %Y "$n" 2>/dev/null || stat -f %m "$n" 2>/dev/null`.

## Danh sách kiểm tra khi đọc/ghi tệp bên trong container volume

- Không bao giờ đọc hoặc ghi trực tiếp từ host bằng quyền `root` vào một bind mount thuộc quyền sở hữu của container — một symlink do container cài cắm sẽ biến thao tác đó thành lỗ hổng thoát ra máy host (host escape)
- Stream dữ liệu ghi dưới dạng tar `ustar` qua `stdin` tới `docker cp - <container>:<dir>` (và đọc qua `docker cp <container>:<path>/. -`)
- Từ chối symlink, dotfile, `..` và các xung đột đường dẫn giữa tệp với thư mục trước khi tạo hoặc tiếp nhận bản lưu trữ tar
- Giải nén vào một thư mục staging ẩn, sau đó chạy `rm -rf -- "$target" && mv -T -- "$staging" "$target"` bên trong container
- Bỏ qua symlink (`[ ! -L "$n" ]`) và dotfile khi liệt kê các thư mục bên trong container

Nguyên tắc rất đơn giản: nếu một container không đáng tin cậy hoặc bán tin cậy có quyền ghi vào một thư mục, hãy để chính namespace của container đó phân giải mọi đường dẫn bên trong — tuyệt đối không giao việc đó cho kernel của máy host.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
