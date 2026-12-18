---
title: "Vì sao Docker âm thầm biến file cấu hình bị thiếu thành thư mục rỗng"
description: "Hầu như bất kỳ ai chạy Docker Compose đều từng ít nhất một lần gặp rắc rối với đúng trình tự này..."
publishedAt: "2026-12-02"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "linux"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7jhj5tf8miffclirieby.png"
featured: false
draft: false
---

Hầu như bất kỳ ai chạy Docker Compose đều từng ít nhất một lần gặp rắc rối với đúng trình tự này:

```yaml
services:
  clickhouse:
    image: clickhouse/clickhouse-server:24
    volumes:
      - ./clickhouse-init.sh:/docker-entrypoint-initdb.d/init.sh
```

Bạn quên tải về hoặc sao chép `clickhouse-init.sh` lên VPS trước khi chạy `docker compose up -d`.

Docker **không** trả về lỗi "file not found". Thay vào đó, nó âm thầm tạo một **thư mục rỗng** trên máy host có tên `clickhouse-init.sh` rồi bind-mount thư mục đó vào container. Container lập tức rơi vào vòng lặp crash với một thông báo lỗi khó hiểu:

```text
/docker-entrypoint-initdb.d/init.sh: Is a directory
```

Tệ hơn nữa, một khi Docker đã tạo thư mục rỗng đó trên ổ đĩa, lần deploy *tiếp theo* cố ghi file `clickhouse-init.sh` thật vào đường dẫn đó cũng sẽ thất bại — cho đến khi bạn chủ động xóa thư mục rỗng kia trước.

Chúng tôi từng gặp đúng lỗi này trong một bản cập nhật Appwrite 2.4.0 từ upstream (`./clickhouse-init.sh` được bind-mount trong file Compose upstream, nhưng lại bị sót khỏi danh sách file cần tải của template). Việc xử lý triệt để vấn đề này trong **Nitrobase** đã phát triển thành một pipeline kiểm tra bind-mount nhỏ gọn nhưng tinh tế đến bất ngờ.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Bộ kiểm tra bind-source của nó không phải là một sandbox bảo mật toàn diện cho container runtime; mục tiêu của nó hẹp hơn: ngăn Docker âm thầm biến các file cấu hình bị thiếu thành thư mục rỗng, chặn tình trạng thoát đường dẫn qua symlink bên trong volume của app, và tự động dọn dẹp các thư mục rỗng cũ mà không bao giờ gây rủi ro cho dữ liệu thật.

## 1. Phân loại mọi bind mount bên trong thư mục app

Không phải đường dẫn chưa được ghi nào trong danh sách `volumes:` cũng là lỗi. Một file Compose thường trộn lẫn giữa các file cấu hình (`./nginx.conf`, `./clickhouse-init.sh`) và các thư mục dữ liệu runtime (`./pb_data`, `./volumes/db/data`) vốn *được thiết kế* để ban đầu trống rỗng.

Nitrobase phân giải mọi bind source bên trong thư mục app (`templates/bind-sources.ts`) và chia chúng thành bốn nhóm:

| Nhóm bind-source | Cách Nitrobase nhận diện | Hành vi trước & sau `compose up` |
|---|---|---|
| **File được render (`required`)** | Các file được ghi trực tiếp trong quá trình deploy (`files`) | **Kiểm tra nghiêm ngặt:** phải tồn tại dưới dạng file thông thường (`[ -f ]`) cả trước và sau `up` (thoát với mã `97`: `BIND_FILE_MISSING_EXIT`) |
| **Dữ liệu runtime được khai báo** | `data_binds` và `[backup] paths` / `reset` trong template | Giữ nguyên như các thư mục do app quản lý (tạo bằng `mkdir -p` nếu chưa có) |
| **File upstream bị thiếu** | Các bind source chưa được ghi nhưng tồn tại dưới dạng file trong repo template upstream | **Từ chối ngay lúc render** (`TEMPLATE_BIND_SOURCE_MISSING`) trước khi chạm tới SSH |
| **Đường dẫn có tên dạng file khác (`named`)** | Các đường dẫn chưa được ghi, chưa được khai báo nhưng có tên trông giống file (`looksLikeFile`) | **Kiểm tra mềm:** không bao giờ gọi `mkdir`; in cảnh báo trước khi `up`, rồi **báo lỗi sau khi `up`** nếu Docker biến nó thành thư mục rỗng |

Lưu ý lý do **bước kiểm tra file upstream** (`assertBindSourcesFetched`) chỉ kích hoạt khi `needsUpstreamListing` trả về `true`: nếu tất cả các bind source chưa được ghi đều là thư mục không có phần mở rộng như `volumes/db/data`, Nitrobase sẽ bỏ qua hoàn toàn lời gọi liệt kê upstream bổ sung. Ngay khi có một đường dẫn trông giống file, nó sẽ xác minh xem upstream có thực sự cung cấp một file tại đường dẫn đó hay không để loại bỏ các template manifest bị lỗi ngay lúc render thay vì để crash trên VPS của người dùng.

## 2. Vì sao `.db` và `.sqlite` cố tình *không* được xem là file cấu hình

Việc đoán "đường dẫn này có phải là file không?" dựa vào phần mở rộng của tên file rất dễ sai nếu bạn khớp quá rộng (`config/bind-files.ts`):

- **Được bao gồm (`BIND_FILE_EXTENSIONS` & `BIND_FILE_NAMES`):** Các định dạng cấu hình (`conf`, `cfg`, `cnf`, `ini`, `toml`, `yml`, `yaml`, `json`, `xml`, `properties`, `env`, `exs`, `lua`, `tpl`), script khởi động (`sh`, `bash`, `js`, `mjs`, `cjs`, `ts`, `py`, `rb`, `php`, `sql`), TLS/keys (`pem`, `crt`, `cert`, `key`, `p12`, `pfx`), tài liệu tĩnh (`html`, `txt`), và các file chuẩn không có phần mở rộng (`Caddyfile`, `Dockerfile`, `htpasswd`, `.htpasswd`).
- **Cố tình loại trừ:** Các phần mở rộng của cơ sở dữ liệu và trạng thái runtime (`db`, `sqlite`, `sqlite3`, `rdb`, `aof`, `log`, `lock`, `pid`, `sock`, `bin`, `dat`).

Tại sao lại loại trừ `.db` và `.sqlite`? Bởi vì các ứng dụng thường tự tạo những file này lúc runtime — và một số Docker image thực tế lại kỳ vọng một *thư mục* có dấu chấm trong tên như `./data.db/`. Việc loại trừ các phần mở rộng trạng thái runtime giúp tránh cảnh báo nhầm và tránh làm hỏng quá trình deploy, trong khi vẫn bắt được mọi file cấu hình hoặc init script bị thiếu.

## 3. Kiểm tra symlink hai lượt và cơ chế tự phục hồi chỉ dùng `rmdir`

Việc kiểm tra bind mount trên VPS phát sinh thêm hai trường hợp biên (`apps/commands.ts`):

```text
1. emptyDirsAtFilesScript (before writing rendered files)
        └─ If target file path is a real, non-symlink empty directory:
           rmdir -- "$p"   (NEVER rm -rf! Non-empty dirs stay intact and fail safely)
        v
2. Write rendered files to app folder
        v
3. bindSourcesCheckScript (before compose up)
        ├─ realpath -m == expected path? (if not -> exit 98: symlink escape!)
        ├─ required file -> must pass [ -f ] (else exit 97)
        ├─ named file    -> never mkdir; warn if missing or empty dir
        ├─ data dir      -> mkdir -p if missing
        └─ realpath -e == expected path? (re-verify no symlink created/followed)
        v
4. docker compose up -d
        v
5. bindSourcesCheckScript (after compose up, after: true)
        └─ Any `named` file that is now an empty dir (Docker created it!) -> exit 97
```

Hãy nhìn kỹ hai chi tiết phòng vệ trong shell pipeline ở trên:

- **Phòng vệ trước symlink do container tạo ra (`BIND_ESCAPE_EXIT = 98`):** Vì một container đang chạy có thể ghi vào bên trong thư mục được bind-mount, một container bị xâm nhập có thể thay thế một thành phần đường dẫn bằng symlink trỏ ra ngoài thư mục app (chẳng hạn `/etc` hoặc file `.env` của một app khác). Việc kiểm tra `realpath -m` *trước* khi chạm vào đường dẫn và `realpath -e` *sau* đó đảm bảo Nitrobase không bao giờ đi theo một symlink ra ngoài `appRoot`.
- **Tự phục hồi bằng `rmdir`, tuyệt đối không dùng `rm -rf` (`emptyDirsAtFilesScript`):** Nếu một lần deploy lỗi trước đó đã để Docker tạo ra một thư mục rỗng ngay tại vị trí lẽ ra thuộc về `clickhouse-init.sh`, Nitrobase sẽ tự động xóa nó trước khi tải file thật lên — và chỉ dùng `rmdir` sau khi xác nhận `[ -d ] && [ ! -L ] && realpath -m == path`. Nếu có bất kỳ file thật nào nằm bên trong thư mục đó, `rmdir` sẽ từ chối xóa và quá trình upload sẽ báo lỗi rõ ràng thay vì xóa sạch dữ liệu.

## Những gì việc kiểm tra bind-source vẫn chưa thể bắt được

Việc kiểm tra một file cấu hình được bind-mount có tồn tại dưới dạng file thông thường hay không giúp xác nhận Docker sẽ mount một file chứ không phải một thư mục rỗng. Tuy nhiên, nó không thể kiểm tra *cú pháp* bên trong `nginx.conf` hay `clickhouse-config.xml`, cũng như không thể kiểm tra các bind source được phân giải động từ biến shell (`$VAR`) trước khi Compose bung chúng ra (dù `resolvedBindSources` có đọc các đường dẫn đã được bung từ `docker compose config --format json` trước khi chạy `up`).

## Checklist của tôi cho các file bind-mount trong Docker Compose

- Không bao giờ chạy `mkdir -p` một cách mù quáng cho mọi đường dẫn bind mount — chính bạn sẽ tự biến các file cấu hình bị thiếu thành thư mục
- Xác minh các bind source là file cấu hình/script đã render tồn tại dưới dạng file thông thường (`[ -f ]`) trước khi chạy `docker compose up`
- Loại trừ các phần mở rộng trạng thái runtime (`.db`, `.sqlite`, `.sock`, `.pid`, `.log`) khỏi logic suy đoán "phải là file"
- Kiểm tra `realpath` trước và sau khi tạo/xác thực đường dẫn bind để các volume mà container có quyền ghi không thể cài symlink trỏ ra ngoài thư mục app
- Dọn dẹp các thư mục rỗng còn sót lại từ các lần deploy thất bại trước đó chỉ bằng `rmdir` — tuyệt đối không dùng `rm -rf`
- Kiểm tra lại các bind source có tên dạng file *sau* khi chạy `docker compose up` để phát hiện mọi thư mục rỗng mà Docker vừa âm thầm tạo ra

Cơ chế tự tạo thư mục của Docker rất tiện lợi cho các data volume nhưng lại âm thầm phá hỏng mọi thứ đối với file cấu hình. Chỉ vài dòng phân loại cùng các bước kiểm tra `realpath` + `rmdir` đã đủ biến một vòng lặp crash `Is a directory` khó hiểu thành một thông báo lỗi rõ ràng ngay từ trước khi container kịp khởi động.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
