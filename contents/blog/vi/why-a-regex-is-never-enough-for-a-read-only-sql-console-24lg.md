---
title: "Vì sao Regex không bao giờ đủ cho một SQL Console chỉ đọc"
description: "Hầu như mọi admin panel self-hosted cuối cùng đều thêm một tab \"Run SQL\" với nút gạt Read-Only. Nguyên..."
publishedAt: "2026-11-25"
author: "nitrobase"
category: "engineering"
tags:
  - "postgres"
  - "mysql"
  - "security"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fbcfb78tvodzelswjkzwf.png"
featured: false
draft: false
---

Hầu như mọi admin panel self-hosted cuối cùng đều thêm một tab "Run SQL" với nút gạt **Read-Only**.

Nguyên mẫu đầu tiên hầu như lúc nào cũng giống nhau: trim câu truy vấn, kiểm tra xem nó có bắt đầu bằng `SELECT` hay không, rồi pipe thẳng vào `psql` hoặc `mysql` bên trong container database.

Cách này chạy ổn được năm phút—cho đến khi có ai đó gửi một trong những thứ sau:

```sql
-- 1. Client meta-command (runs a shell inside the container, not SQL)
\! id

-- 2. Transaction breakout
SELECT 1; COMMIT; DROP TABLE users;

-- 3. MySQL executable comment (looks like a comment, executes on the server)
/*!50000 DROP TABLE users */

-- 4. Postgres nested block comments & dollar quotes hiding semicolons
/* outer /* inner */ */ SELECT $$ ; $$; DELETE FROM sessions;
```

Ngay cả khi không ai cố tình vượt rào, chỉ một câu `SELECT * FROM events` vô tình chạy trên bảng 10 triệu dòng cũng có thể stream hàng gigabyte dữ liệu về control plane của bạn và khiến dashboard bị OOM-kill.

Đây chính là thiết kế đằng sau **database console** trong Nitrobase.

Nitrobase chỉ mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Console của nó không nhằm thay thế một desktop SQL IDE đầy đủ. Mục tiêu hẹp hơn nhiều: cho phép bạn kiểm tra các database PostgreSQL, MySQL và MariaDB ở môi trường production trực tiếp từ trình duyệt, đồng thời thực thi cơ chế an toàn chỉ đọc ngay bên trong chính database engine—chứ không chỉ dựa vào một parser JavaScript.

## Lớp 1: Coi SQL lexer là hàng rào hỗ trợ, không bao giờ là ranh giới bảo mật

Nitrobase thực sự có phân tích đầu vào trước khi bất kỳ thứ gì chạm tới container (`scanSql` và `checkConsoleSql`), bằng cách dùng một lexer nhận diện theo từng dialect thay vì một hàm `.split(";")` hay regex `^SELECT` ngây thơ:

- **PostgreSQL dialect:** Xử lý block comment lồng nhau `/* /* ... */ */`, chuỗi dollar-quoted (`$$...$$` và `$tag$...$tag$`), cùng các chuỗi escape bằng dấu gạch chéo ngược `E'...'`.
- **MySQL / MariaDB dialect:** Xử lý comment một dòng `#`, định danh bọc trong backtick, và gắn cờ các comment thực thi trên server (`/*! ... */` và `/*M! ... */` của MariaDB).
- **Chặn lệnh phía client:** Từ chối mọi dấu gạch chéo ngược nằm ngoài chuỗi/comment (`\!`, `\copy`, `\i`) và chặn các lệnh MySQL CLI (`SYSTEM`, `SOURCE`, `TEE`, `PAGER`, `DELIMITER`, v.v.).
- **Quy tắc chỉ đọc:** Trong Postgres, từ chối các lệnh điều khiển transaction (`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `PREPARE`) và các lệnh ghi đè session/role (`SET ROLE`, `SET SESSION AUTHORIZATION`, `SET TRANSACTION`, `SET default_transaction_read_only`). Trong MySQL/MariaDB, giới hạn câu lệnh trong một allowlist chỉ đọc tường minh (`SELECT`, `SHOW`, `DESCRIBE`, `EXPLAIN`, `WITH`, `TABLE`, `VALUES`, `USE`) và chặn `INTO OUTFILE` / `INTO DUMPFILE`.

Tại sao phải mất công viết một lexer thực thụ nếu nó không phải là ranh giới bảo mật? Có hai lý do:

1. **Phản hồi rõ ràng, tức thì** trước khi tạo tiến trình trong container (ví dụ: từ chối một chuỗi dollar quote chưa đóng hoặc một lệnh `mysql` client với mã lỗi cụ thể).
2. **Ghi audit log an toàn (`maskSqlLiterals`):** Mọi chuỗi literal và phần thân dollar-quoted đều được thay bằng `'…'` trước khi ghi log—nhờ vậy một lệnh ở chế độ ghi như `ALTER ROLE app PASSWORD '...'` không bao giờ làm rò rỉ thông tin xác thực dạng plaintext vào lịch sử audit. Nếu câu SQL thậm chí không thể tách token (do dấu nháy chưa đóng), hệ thống sẽ xử lý theo cơ chế fail-closed bằng cách che toàn bộ phần từ dấu nháy đầu tiên trở đi.

Dẫu vậy, bất kỳ parser nào cũng có thể có các trường hợp biên—chẳng hạn một câu `SELECT` gọi một hàm volatile gây ra tác dụng phụ. Đó là lý do lớp thực thi thực sự nằm ở Lớp 2.

## Lớp 2: Thực thi chế độ chỉ đọc ngay bên trong database engine

Khi một truy vấn chạy ở chế độ chỉ đọc, Nitrobase **không** đăng nhập bằng tài khoản superuser hay root của database. Thay vào đó, sau mỗi lần deploy, nó cấp phát một cách lũy đẳng (idempotent) một role riêng có quyền tối thiểu (`nitrobase_console`) cho từng engine:

| Engine | Role chỉ đọc & cách ly | Bảo vệ transaction & timeout |
|---|---|---|
| **PostgreSQL** | `nitrobase_console` với `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, `PASSWORD NULL` (chặn đăng nhập TCP SCRAM; chỉ dùng Unix socket trong container), `pg_read_all_data` + `pg_read_all_stats`, và `default_transaction_read_only = on` | `PGOPTIONS` thiết lập `default_transaction_read_only=on` và `statement_timeout`; thực thi qua `psql -c 'BEGIN' -c 'SET TRANSACTION READ ONLY' -c "SET LOCAL statement_timeout = ..." -c "$sql" -c 'ROLLBACK'` |
| **MySQL 8** | `'nitrobase_console'@'localhost'` qua `--protocol=socket`, `SET PERSIST partial_revokes = ON`, `GRANT SELECT, SHOW VIEW ON *.*`, sau đó `REVOKE SELECT, SHOW VIEW ON mysql.*` (không thể đọc các hash mật khẩu trong `mysql.user`) | `SET SESSION TRANSACTION READ ONLY`, `SET SESSION max_execution_time`, `START TRANSACTION READ ONLY`, kết thúc bằng `ROLLBACK` |
| **MariaDB** | `'nitrobase_console'@'localhost'` qua `--protocol=socket` (vì MariaDB không có `partial_revokes`, Nitrobase làm mới quyền `SELECT, SHOW VIEW` theo từng database—loại trừ `mysql`, `information_schema`, `performance_schema`, `sys`—trước mỗi lần chạy chỉ đọc) | `SET SESSION TRANSACTION READ ONLY`, `SET SESSION max_statement_time`, `START TRANSACTION READ ONLY`, kết thúc bằng `ROLLBACK` |

Có hai chi tiết tinh tế ở đây quan trọng hơn nhiều so với vẻ ngoài ban đầu:

1. **Truyền SQL qua `psql -c "$sql"` (đọc từ `stdin`, không bao giờ qua argv):** Vì `psql` không bao giờ diễn giải các meta-command dùng dấu gạch chéo ngược bên trong `-c`, nên ngay cả khi một dấu gạch chéo ngược bằng cách nào đó lọt qua bước kiểm tra, `\! sh` vẫn bị từ chối như một câu SQL không hợp lệ thay vì mở shell. Trong khi đó, việc đọc SQL từ `stdin` giữ cho câu truy vấn và mật khẩu không xuất hiện trong output của `ps` trên máy host (`MYSQL_PWD` cũng tương tự, được đọc từ biến môi trường bên trong container chứ không bao giờ truyền qua `-p`).
2. **Khóa quyền truy cập `mysql.*` và đăng nhập qua TCP:** Một user MySQL "chỉ đọc" với quyền `SELECT ON *.*` vẫn có thể đọc các hash mật khẩu từ `mysql.user` trừ khi `mysql.*` bị thu hồi một cách tường minh. Và việc đặt `PASSWORD NULL` cho `nitrobase_console` trong Postgres đảm bảo nó không bao giờ có thể xác thực qua TCP—mà chỉ có thể qua `docker exec` trên Unix socket cục bộ.

## Lớp 3: Giới hạn stdout và stderr *bên trong* container

Ngăn chặn thao tác ghi mới chỉ giải quyết được một nửa vấn đề. Ngăn một truy vấn khổng lồ làm sập control plane là nửa còn lại.

Nếu bạn để `docker exec` chạy không giới hạn rồi mới cắt bớt output ở phía Node.js, database client vẫn sẽ đọc và serialize toàn bộ bảng qua SSH vào bộ nhớ. Thay vào đó, Nitrobase bọc database client trong một pipeline POSIX `sh` nhỏ gọn ngay bên trong container:

```text
docker exec -i <container> sh -c '...'
   │
   ├── stdout ──► head -c <maxBytes> ──► triggers SIGPIPE (stops DB client early)
   │                ▲
   │                └── appends "\n__nitrobase_exit_<nonce>__:<exitCode>" via FD 4
   │
   └── stderr ──► tail -c <maxErrorBytes> ──► drains NOTICE floods, keeps final ERROR
```

Hãy nhìn kỹ xem cơ chế chuyển hướng FD đó mang lại cho bạn điều gì:

- **`head -c` trên stdout** ngừng đọc ngay khi chạm ngưỡng giới hạn byte, gửi tín hiệu `SIGPIPE` ngược lại cho `psql` hoặc `mysql` để một câu `SELECT *` mất kiểm soát dừng ngay lập tức bên trong container.
- **`tail -c` trên stderr** xả bớt luồng `NOTICE` ồn ào mà không nạp chúng vào RAM của panel, trong khi vẫn giữ lại những byte *cuối cùng*—nơi chứa dòng `ERROR:` thực sự.
- **Một dấu đánh dấu nonce hex ngẫu nhiên cho mỗi lần chạy (`__nitrobase_exit_<nonce>__:<status>`)** đi ngay sau output của client trên stdout. Kết quả truy vấn không thể giả mạo được nó, và nếu `head -c` đã cắt cụt stdout trước khi dấu đánh dấu kịp xuất hiện, Nitrobase lập tức phát hiện dấu đánh dấu bị thiếu và đánh dấu kết quả là đã bị cắt bớt (đồng thời được hỗ trợ thêm bởi một collector giới hạn byte thứ hai ở phía Node).

Đối với các script nhiều câu lệnh trong MySQL/MariaDB, Nitrobase dùng đúng mẹo nonce tương tự (`SELECT '__nitrobase_result_<nonce>__' AS ...`) ngay trước câu lệnh cuối cùng để parser tách gọn tập kết quả sau cùng ra khỏi các câu lệnh trước đó.

## Những gì thiết kế này vẫn chưa giải quyết được

Một transaction chỉ đọc và giới hạn byte giúp bảo vệ tính toàn vẹn dữ liệu và bộ nhớ của panel, chứ không bảo vệ hoàn toàn CPU hay I/O của database. Một câu `CROSS JOIN` không có index vẫn có thể ngốn CPU cho đến khi `statement_timeout` hoặc `max_execution_time` kích hoạt.

Và khi người dùng chủ động chuyển console sang **chế độ Ghi (Write mode)**, Nitrobase sẽ kết nối bằng tài khoản superuser/root chính của database—lúc này lưới an toàn được chủ ý tắt đi, dựa vào bước xác nhận chế độ tường minh và audit log đã che literal thay vì hạn chế câu truy vấn.

## Checklist của tôi khi xây dựng một SQL console trên trình duyệt

- Không bao giờ tin tưởng regex hay `.split(";")` làm ranh giới bảo mật chỉ đọc
- Chặn các meta-command phía client (`\!` của `psql`, `SYSTEM`/`SOURCE` của `mysql`) và tránh truyền SQL thô hoặc mật khẩu qua CLI argv
- Chạy các truy vấn chỉ đọc dưới một role DB riêng có quyền tối thiểu, bên trong một transaction `READ ONLY` kèm statement timeout ở phía server
- Hạn chế role chỉ đọc truy cập vào các bảng thông tin xác thực hệ thống (`mysql.*`) và khóa nó chỉ được truy cập qua socket cục bộ nếu có thể
- Giới hạn stdout (`head -c` + `SIGPIPE`) và stderr (`tail -c`) *bên trong* container, sử dụng dấu đánh dấu nonce theo từng lần chạy để phát hiện việc cắt cụt dữ liệu một cách chính xác
- Che các chuỗi literal (và fail-closed với SQL sai cú pháp) trước khi ghi truy vấn vào audit log

Regex chỉ kiểm tra xem một câu truy vấn *trông như thế nào*. Việc thực thi role, transaction và giới hạn luồng ngay bên trong container mới kiểm soát được những gì nó *thực sự có thể làm*.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
