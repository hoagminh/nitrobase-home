---
title: "Bản sao lưu chưa từng kiểm thử chỉ là lời cầu may: Cách Nitrobase 0.3.0 chạy diễn tập khôi phục tự động mà không chạm vào Production"
description: "Mọi dashboard sao lưu đều mang lại cảm giác yên tâm cho đến tận ngày bạn thực sự cần khôi phục. Một nhãn xanh..."
publishedAt: "2026-12-11"
author: "nitrobase"
category: "release"
tags:
  - "devops"
  - "backups"
  - "docker"
  - "postgres"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fpkqv58uf95jlzfpcez8y.png"
featured: false
draft: false
---

Mọi dashboard sao lưu đều mang lại cảm giác yên tâm cho đến tận ngày bạn thực sự cần khôi phục.

Một nhãn `backup succeeded` màu xanh lá chỉ chứng minh rằng một tệp lưu trữ đã được tải lên S3, R2 hoặc B2. Nó **không** chứng minh rằng:

- tệp lưu trữ không bị cắt cụt giữa chừng trong quá trình truyền,
- mọi tệp tar của volume đều giải nén ra đúng các tệp và tổng số byte như kỳ vọng, hoặc
- bản dump SQL thực sự nạp sạch sẽ vào một container cơ sở dữ liệu mới tinh với toàn bộ các dòng của từng bảng còn nguyên vẹn.

Trong **Nitrobase `0.3.0`**, chúng tôi đã phát hành tính năng **Automated Restore Drills** (`src/server/services/backup/drill.ts`, `inspect.ts` và `src/features/backups/drill.server.ts`, được bảo chứng bởi bộ smoke suite Supabase đầu-cuối). Theo yêu cầu hoặc theo lịch trình, Nitrobase sẽ tải về một bản sao lưu thật, khôi phục nó vào một bản sao cô lập dùng một lần, đối chiếu từng volume và từng bảng cơ sở dữ liệu với chính tệp lưu trữ đó, dọn dẹp xóa bỏ bản sao và ghi lại một báo cáo kiểm toán có cấu trúc—mà không bao giờ chạm vào ứng dụng production đang chạy.

Dưới đây là năm chi tiết kỹ thuật giúp các đợt diễn tập khôi phục tự động đủ an toàn để chạy trực tiếp trên các máy chủ production.

## 1. Kiểm tra dung lượng đĩa *trước khi* tải về dù chỉ một byte

Cách nhanh nhất để một đợt diễn tập khôi phục gây ra sự cố gián đoạn dịch vụ là làm đầy ổ đĩa của VPS trong lúc tải về và giải nén một tệp lưu trữ nặng nhiều gigabyte.

Trước khi bắt đầu, Nitrobase chạy `freeSpaceCommand()` trên cả thư mục làm việc tạm (staging) lẫn thư mục dữ liệu gốc của Docker (`docker info --format '{{.DockerRootDir}}'`, dự phòng là `/var/lib/docker`):

```sh
for p in "$workDir" "$dockerRoot"; do
  while [ ! -e "$p" ] && [ "$p" != / ]; do p=$(dirname -- "$p"); done
  df -Pk -- "$p" | awk 'NR == 2 { print $4 }' || exit 1
done
```

Việc đi ngược lên thư mục cha tồn tại gần nhất giúp xử lý trường hợp các thư mục staging chưa được tạo, và `parseFreeSpace()` sẽ lấy giá trị dung lượng trống **tối thiểu** trên các hệ thống tệp được kiểm tra. Nitrobase kiểm tra `estimatedNeed(archiveBytes * factor + headroomBytes)` trước khi tải về và xác minh lại một lần nữa ngay khi manifest cho biết con số `restoredBytes` chính xác.

## 2. Cô lập bản sao dùng một lần—và xác minh quá trình dọn dẹp

Một đợt diễn tập khôi phục sẽ khởi tạo một ứng dụng ẩn tạm thời (`drill-filter.ts` giữ cho nó tách biệt khỏi danh sách ứng dụng thông thường, các route công khai và nhiễu giám sát), khôi phục bản sao lưu vào đó, chạy toàn bộ các bước kiểm tra xác minh, rồi gỡ bỏ mọi container và volume bằng `teardownApp()`.

Ngay cả bước dọn dẹp cũng có một mục kiểm tra `cleanup` tường minh trong kết quả diễn tập—nếu việc xóa bản sao tạm thất bại, đợt diễn tập sẽ báo cáo lỗi rõ ràng thay vì âm thầm làm rò rỉ hàng gigabyte Docker volume mồ côi.

## 3. Xác minh từng dòng dữ liệu Postgres mà không đặt niềm tin vào văn bản dump

Việc so sánh cơ sở dữ liệu vừa khôi phục với cơ sở dữ liệu production *đang chạy* là một race condition: các dòng dữ liệu trên production thay đổi từng giây ngay sau khi bản sao lưu được tạo.

Thay vào đó, `src/server/services/backup/inspect.ts` so sánh trực tiếp **catalog của cơ sở dữ liệu đã khôi phục** với **chính snapshot của bản dump**:

1. **Số dòng kỳ vọng từ bản dump (xử lý luồng bằng `awk`):** Bên trong một tools container chỉ đọc và không có mạng, `POSTGRES_EXPECTED_SCRIPT` quét các khối `COPY <table> (...) FROM stdin;` cho đến dấu kết thúc `\.` (theo dõi cả các lệnh chuyển `\connect` trên những bản dump cluster đa cơ sở dữ liệu) và xuất ra `U` nếu tệp dump kết thúc giữa chừng bên trong một khối `COPY` chưa hoàn tất.
2. **Số dòng thực tế từ catalog đã khôi phục (tên được mã hóa hex):** Thay vì dựng câu lệnh SQL từ tên bảng phân tích từ tệp dump, `POSTGRES_COUNTS_SQL` liệt kê các bảng cơ sở hoàn toàn từ `pg_class` (`relkind = 'r'`, loại trừ `pg_*` và `information_schema`), đếm số dòng bằng `SELECT count(*) FROM ONLY %I.%I` (để các bảng cha kế thừa và TimescaleDB hypertable không bị đếm trùng với các partition con), rồi trả về `current_database()`, schema và tên bảng **được mã hóa hex**:
   ```sql
   SELECT encode(convert_to(current_database(), 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(n.nspname, 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(c.relname, 'UTF8'), 'hex') || ' ' ||
          (xpath('/row/c/text()', query_to_xml(
            format('SELECT count(*) AS c FROM ONLY %I.%I', n.nspname, c.relname),
            false, true, ''
          )))[1]::text
   FROM pg_class c ...
   ```
   Việc mã hóa hex đảm bảo rằng tên bảng chứa khoảng trắng, dấu nháy hoặc ký tự xuống dòng không bao giờ có thể làm hỏng quá trình phân tích theo dòng. Đối với bản dump cấp cluster, `postgresActualScript("cluster")` duyệt qua các OID trong `pg_database` và chuyển cơ sở dữ liệu một cách an toàn bằng `\connect :"drill_db"`.
3. **Chỉ đối chiếu những gì bản sao lưu nắm giữ:** Các bảng do chính container image tạo ra (extension, script khởi tạo) được bỏ qua để chúng không bao giờ gây ra cảnh báo sai lệch giả.

## 4. Kiểm tra volume và đường dẫn có nhận biết inode (lưu ý các hard link)

Đối với các Docker volume và đường dẫn ứng dụng được bind, `drill.ts` mount cả tệp tar thành phần lẫn thư mục đích đã khôi phục ở chế độ **chỉ đọc (read-only)** vào một tools container dùng một lần không có mạng, rồi so sánh số lượng tệp thông thường và tổng số byte:

- **Tệp tar thành phần (`TAR_STATS`):** Đếm các tệp thông thường (`-`) kèm kích thước của chúng, và đếm các hard link (`h`) như tệp nhưng **không** cộng thêm số byte (vì trên ổ đĩa chúng dùng chung inode với tệp đích).
- **Thư mục đã khôi phục (`TARGET_STATS`):** Chạy `find /dst -type f -printf '%D:%i %s\n'` và khử trùng lặp số byte theo `<device>:<inode>` (`!seen[$1]++ { bytes += $2 }`).

Nếu không khử trùng lặp theo inode, bất kỳ volume nào chứa hard link (rất phổ biến trong các đối tượng Git, bộ nhớ đệm gói hoặc các tầng lưu trữ) sẽ đều bị đánh trượt oan ở mọi bước kiểm tra tổng số byte.

## 5. Trạng thái kiểm tra trung thực và báo cáo giới hạn kích thước

Mỗi đợt diễn tập lưu các mục kiểm tra của mình trong một mảng `jsonb` trên `backup_drills` với bốn trạng thái rõ ràng: `passed`, `warning` (ví dụ: cơ sở dữ liệu được khôi phục nhưng có lỗi SQL), `failed` và `skipped` (luôn đi kèm một mã `reason` cụ thể—không bao giờ âm thầm cho qua như đạt).

Vì một cơ sở dữ liệu lớn có thể có hàng trăm bảng, `capChecks()` giữ cho kích thước dòng dữ liệu được lưu nằm trong giới hạn, đồng thời đảm bảo giữ lại **mọi** mục kiểm tra không thuộc cấp bảng (`archive`, `volume`, `path`, `database`, `cleanup`) và mọi bảng gặp lỗi hoặc cảnh báo trước khi cắt bớt các bảng đạt chuẩn bằng một mục tóm tắt `DRILL_CHECKS_TRUNCATED`.

## Checklist của tôi để xây dựng diễn tập khôi phục tự động

- [ ] Kiểm tra dung lượng đĩa trống trên cả đường dẫn staging lẫn `DockerRootDir` của Docker trước khi tải tệp lưu trữ
- [ ] Khôi phục vào một bản sao dùng một lần được cô lập, không có route công khai, và ghi nhận bước dọn dẹp như một mục kiểm tra `cleanup` tường minh
- [ ] So sánh số dòng của các bảng đã khôi phục với chính snapshot của bản dump—tuyệt đối không so sánh với một cơ sở dữ liệu đang chạy thay đổi liên tục
- [ ] Liệt kê bảng từ catalog của cơ sở dữ liệu (không bao giờ nội suy văn bản dump vào SQL), dùng `FROM ONLY` trong Postgres và mã hóa hex các định danh trên stdout
- [ ] Khử trùng lặp số byte của hard link theo `<device>:<inode>` khi so sánh tệp lưu trữ tar với các volume đã giải nén

Một tác vụ sao lưu chỉ cho bạn biết rằng bạn đã ghi được một tệp lưu trữ. Một đợt diễn tập khôi phục mới cho bạn biết rằng bạn thực sự có thể hồi phục sau thảm họa.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
