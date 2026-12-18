---
title: "Tôi đã sao lưu mọi ứng dụng nhưng lại quên mất control plane"
description: "Tôi từng nghĩ kế hoạch khôi phục của mình đã hoàn chỉnh vì mọi ứng dụng đều có bản sao lưu. Cơ sở dữ liệu..."
publishedAt: "2026-11-13"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "backups"
  - "disasterrecovery"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ff8t0xvkqi7g3obmeieuh.png"
featured: false
draft: false
---

Tôi từng nghĩ kế hoạch khôi phục của mình đã hoàn chỉnh vì mọi ứng dụng đều có bản sao lưu.

Các bản dump cơ sở dữ liệu được lưu trữ off-site. Các volume đã được nén lưu trữ. Các quy tắc lưu giữ (retention) đã được cấu hình. Tôi có thể chỉ vào danh sách các tác vụ sao lưu thành công và cảm thấy khá an tâm.

Sau đó, tôi tự đặt ra một câu hỏi khác:

> Điều gì sẽ xảy ra nếu máy chủ đang chạy bảng điều khiển quản lý biến mất?

Các ứng dụng có thể vẫn đang chạy trên các VPS của chúng, nhưng bảng điều khiển mới là nơi nắm giữ bản đồ giải thích cách mọi thứ liên kết với nhau:

- những máy chủ nào đang tồn tại và cách kết nối tới chúng;
- các SSH key và thông tin xác thực đã mã hóa;
- các biến môi trường của ứng dụng;
- tên miền và các tuyến định tuyến (routes);
- nơi lưu trữ bản sao lưu và lịch trình sao lưu;
- cài đặt giám sát và thông báo;
- thành viên nhóm và phân quyền;
- lịch sử tác vụ và nhật ký kiểm toán (audit history).

Mất một ứng dụng là một dạng sự cố. Mất hệ thống nắm giữ cách quản lý mọi ứng dụng lại là một chuyện hoàn toàn khác.

Đây chính là bài toán đằng sau tính năng **tự sao lưu (self-backup) và khôi phục control plane của Nitrobase**.

Nitrobase mới chỉ ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Quy trình khôi phục này không thay thế nhu cầu kiểm thử bản sao lưu hay viết tài liệu hạ tầng. Mục tiêu của nó cụ thể hơn: biến chính bảng điều khiển trở thành một thành phần có thể khôi phục được, thay vì một điểm lỗi đơn độc (single point of failure) không có tài liệu.

## Hai thứ khác nhau cần được bảo vệ

Bản sao lưu ứng dụng và bản sao lưu control plane trả lời cho những câu hỏi khác nhau.

| Bản sao lưu | Câu hỏi mà nó trả lời |
|---|---|
| Bản sao lưu ứng dụng | Tôi có thể khôi phục dữ liệu và cấu hình của ứng dụng này không? |
| Nitrobase self-backup | Tôi có thể khôi phục bảng điều khiển nắm giữ thông tin về tất cả máy chủ và ứng dụng không? |

Mối quan hệ giữa chúng trông như sau:

```text
┌────────────────── Nitrobase panel ──────────────────┐
│ Servers · Apps · Secrets · Domains · Schedules      │
│ Monitoring · Teams · Jobs · Backup destinations     │
└────────────────────────┬─────────────────────────────┘
                         │ manages
             ┌───────────┴───────────┐
             ▼                       ▼
      Application VPS A       Application VPS B
      database + volumes      database + volumes
             │                       │
             ▼                       ▼
        app backup A             app backup B

             Panel state ─────► self-backup
```

Nếu tôi chỉ giữ lại hai bản sao lưu ứng dụng, tôi vẫn còn dữ liệu. Thứ tôi đánh mất là trạng thái vận hành cần thiết để quản lý chúng theo đúng cách như trước.

## Bản self-backup chứa những gì?

Nitrobase lưu trữ trạng thái mong muốn (desired state) trong PostgreSQL. Tác vụ self-backup sẽ tạo ra:

1. một bản `pg_dump` của cơ sở dữ liệu bảng điều khiển;
2. một tệp manifest mô tả gói lưu trữ;
3. một gói lưu trữ tar nén;
4. bản mã hóa của gói lưu trữ đó bằng `ENCRYPTION_KEY`.

```text
PostgreSQL + manifest
          │
          ▼
      tar.gz archive
          │
          ▼  encrypt with ENCRYPTION_KEY
   *.tar.gz.enc + SHA-256 checksum
```

Tệp đã mã hóa có thể được lưu trữ tại chính các đích sao lưu dùng cho bản sao lưu ứng dụng, bao gồm bộ nhớ tương thích S3, Cloudflare R2, Backblaze B2, hoặc một thư mục trên máy chủ.

Đối với khôi phục thảm họa (disaster recovery), việc lưu trữ off-site rất quan trọng. Một bản sao lưu chỉ nằm trên chính máy chủ bảng điều khiển đã gặp sự cố không phải là phương án khôi phục cho máy chủ đó.

## Bản thân tệp sao lưu cố tình không đủ để khôi phục

Cơ sở dữ liệu của bảng điều khiển chứa thông tin xác thực SSH đã mã hóa, các secret của ứng dụng và thông tin xác thực đích lưu trữ. Nitrobase mã hóa các giá trị này khi lưu trữ (at rest) bằng `ENCRYPTION_KEY`, và gói lưu trữ self-backup cũng được bảo vệ bởi chính khóa đó.

Điều này tạo ra một nguyên tắc khôi phục quan trọng:

```text
encrypted backup + encryption key = recoverable state
encrypted backup − encryption key = unreadable archive
```

Khóa này tuyệt đối không được chỉ lưu trên cùng một máy với nguồn sao lưu.

Do đó, bộ công cụ khôi phục tối thiểu của tôi bao gồm:

- bản self-backup đã mã hóa mới nhất;
- mã kiểm tra SHA-256 checksum của nó;
- `ENCRYPTION_KEY` tương ứng;
- hướng dẫn cài đặt hoặc phiên bản phát hành;
- quyền truy cập vào đích lưu trữ sao lưu;
- một phương án dự phòng riêng để truy cập các VPS đang quản lý nếu quá trình khôi phục thất bại.

Bản self-backup bảo vệ cơ sở dữ liệu. Một bản sao tách biệt của khóa mã hóa bảo vệ khả năng đọc được dữ liệu đó.

## Dòng thời gian khôi phục

Hãy hình dung VPS chạy Nitrobase bị mất kết nối hoàn toàn, trong khi các máy chủ ứng dụng vẫn đang hoạt động.

Quy trình khôi phục sẽ là:

```text
Panel VPS fails
      │
      ▼
Install a fresh Nitrobase instance
      │
      ▼
Choose “Restore from a backup” during setup
      │
      ▼
Upload archive + checksum + old ENCRYPTION_KEY
      │
      ▼
Verify → decrypt → import → migrate → re-encrypt
      │
      ▼
Restored panel starts PAUSED
      │
      ▼
Stop the old panel permanently, verify the new one
      │
      ▼
Confirm “This database was moved — resume here”
```

Quá trình khôi phục sẽ xác minh checksum trước khi tin cậy gói lưu trữ. Nó nạp tệp SQL thông qua một role cơ sở dữ liệu không có đặc quyền cao, áp dụng các migration cần thiết cho phiên bản Nitrobase đã cài đặt, và mã hóa lại các secret đã lưu bằng khóa của bản cài đặt mới.

Bước cuối cùng này rất hữu ích: việc khôi phục trạng thái cũ không bắt buộc bảng điều khiển mới phải tiếp tục dùng khóa mã hóa cũ mãi mãi. Khóa cũ có thể được dùng để mở khóa bản sao lưu, sau đó các secret được nhập vào sẽ được bảo vệ bằng khóa của bản cài đặt mới.

## Tại sao bảng điều khiển sau khi khôi phục lại khởi động ở trạng thái tạm dừng?

Đây là phần thiết kế mà ban đầu tôi đã đánh giá thấp.

Một bảng điều khiển quản lý không chỉ là công cụ xem cơ sở dữ liệu. Nó chủ động thực thi các tác vụ:

- sao lưu định kỳ;
- kiểm tra giám sát;
- cập nhật tự động;
- tác vụ triển khai và khôi phục;
- gửi thông báo.

Nếu bảng điều khiển gốc vẫn còn sống và một bản sao được khôi phục bắt đầu chạy các lịch trình giống hệt nhau, hai control plane có thể cùng tác động lên các máy chủ giống nhau.

```text
                 ┌────► backup job
Old panel ───────┤
                 └────► deploy/update
                         ▲
                         │ same VPS
                 ┌────► deploy/update
New panel ───────┤
                 └────► monitoring repair
```

Đây là bài toán split-brain. Ngay cả khi cả hai bảng điều khiển chứa dữ liệu giống hệt nhau, các lock trong bộ nhớ (in-memory locks) và bộ lập lịch (schedulers) của chúng vẫn độc lập với nhau.

Nitrobase lưu một định danh phiên bản (instance identifier) trong cơ sở dữ liệu và giữ một dấu đánh dấu (marker) tương ứng trong data volume của bảng điều khiển. Sau khi khôi phục cơ sở dữ liệu trên một máy khác, các định danh này sẽ không khớp nhau. Do đó, bảng điều khiển mới sẽ khởi động ở trạng thái tạm dừng (paused):

- không chạy tác vụ định kỳ;
- không thực hiện hành động giám sát;
- không chạy tác vụ triển khai mới;
- không tìm cách quản lý các máy chủ đang kết nối.

Chỉ sau khi quản trị viên dừng bản cài đặt gốc và xác nhận rõ ràng việc di chuyển, bảng điều khiển được khôi phục mới tiếp tục nắm quyền điều khiển.

Trạng thái tạm dừng không phải là một sự bất tiện trong quy trình khôi phục. Đó là ranh giới an toàn giúp ngăn chính quá trình khôi phục tạo ra một sự cố thứ hai.

## Điều gì xảy ra với các ứng dụng đang chạy?

Các ứng dụng nằm trên các VPS được quản lý riêng của chúng, không nằm bên trong container bảng điều khiển của Nitrobase.

Nếu chỉ máy chủ bảng điều khiển gặp sự cố, các container ứng dụng hiện tại vẫn có thể tiếp tục chạy. Thứ tạm thời bị gián đoạn là khả năng quản lý tập trung, giám sát và các tác vụ theo lịch trình.

```text
Panel unavailable      ❌ deploys, schedules, monitoring
Application VPS        ✅ existing containers may keep running
Public application     ✅ remains available if its own server is healthy
```

Sự tách biệt này giúp bạn có thêm thời gian xử lý, nhưng đừng vì thế mà chủ quan. Một khung giờ sao lưu bị bỏ lỡ, một cảnh báo đầy ổ đĩa không được gửi đi, hay một sự cố ứng dụng sẽ không được phát hiện cho đến khi bảng điều khiển hoạt động trở lại hoặc một hệ thống giám sát khác phát hiện ra nó.

## Xoay vòng khóa mã hóa (key rotation) thêm một trách nhiệm nữa

Khóa mã hóa cần có khả năng xoay vòng (rotate), nhưng các bản sao lưu cũ vẫn được mã hóa bằng khóa tồn tại tại thời điểm chúng được tạo ra.

Giả sử khóa thay đổi từ `K1` sang `K2`:

```text
older backups ── encrypted with K1
new panel data ─ encrypted with K2
newer backups ── encrypted with K2
```

Xóa `K1` ngay lập tức sẽ khiến các điểm khôi phục cũ hơn không thể đọc được nữa.

Nitrobase hỗ trợ lưu giữ các khóa mã hóa trước đó để các gói lưu trữ ứng dụng và bản self-backup cũ vẫn có thể được giải mã trong thời gian lưu giữ (retention period). Khóa cũ cần được giữ lại cho đến khi mọi bản sao lưu tạo bằng khóa đó đã hết hạn hoặc được thay thế.

Do đó, quá trình xoay vòng khóa có hai điều kiện hoàn tất:

1. các secret hiện tại đã được mã hóa lại thành công;
2. mọi bản sao lưu đang được giữ lại đều có thể đọc được bằng một khóa cũ hiện có hoặc đã quá hạn lưu giữ.

Thay đổi một khóa là một sự kiện. Hoàn tất một đợt xoay vòng khóa là cả một vòng đời.

## Sao lưu trước khi nâng cấp chính trình quản lý sao lưu

Nitrobase cũng yêu cầu thực hiện một bản self-backup trước khi nâng cấp chính bảng điều khiển của nó.

Trình tự nâng cấp diễn ra như sau:

```text
wait for active jobs
        ↓
mandatory self-backup
        ↓
pull and start the new panel version
        ↓
health check
   ↙          ↘
healthy      failed
keep it      return to previous image
```

Việc quay lại image trước đó không nhất thiết đảo ngược được một database migration. Đó là lý do tại sao bản self-backup trước khi nâng cấp vẫn luôn cần thiết ngay cả khi container image có thể rollback được.

Rollback phiên bản ứng dụng và khôi phục cơ sở dữ liệu là hai công cụ khác nhau. Điều tương tự cũng đúng với chính control plane.

## Một bản sao lưu chưa được xác thực cho đến khi bạn diễn tập khôi phục

Một huy hiệu màu xanh “backup completed” chỉ chứng minh rằng một tệp đã được ghi xuống. Nó không chứng minh rằng tôi đang nắm giữ khóa, có thể truy cập đích lưu trữ từ một máy mới, hiểu rõ bước tiếp quản (takeover), hay có thể khôi phục trong khoảng thời gian chấp nhận được.

Bài kiểm thử thực tế của tôi trông như sau:

1. tạo một bản self-backup thủ công;
2. tải xuống gói lưu trữ đã mã hóa và ghi lại mã checksum của nó;
3. xác minh rằng khóa mã hóa tồn tại bên ngoài máy chủ bảng điều khiển;
4. cài đặt một phiên bản Nitrobase tạm thời;
5. khôi phục gói lưu trữ mà không kích hoạt lại quyền điều khiển máy chủ;
6. xác nhận rằng các máy chủ, ứng dụng, tên miền và lịch trình đều có mặt đầy đủ;
7. gỡ bỏ phiên bản khôi phục tạm thời.

Trạng thái tạm dừng giúp kiểu kiểm tra này an toàn hơn vì bảng điều khiển được khôi phục không lập tức bắt đầu vận hành hạ tầng thực tế.

## Bài toán mà tính năng này đang cố gắng giải quyết

Việc tự vận hành (self-hosting) thường tập trung tri thức hệ thống vào một tập hợp các tệp tin, secret và trí nhớ của một quản trị viên duy nhất. Một bảng điều khiển quản lý giúp khối tri thức đó dễ sử dụng hơn, nhưng đồng thời bản thân nó cũng trở thành trạng thái hệ thống cần có lộ trình khôi phục riêng.

Tính năng Nitrobase self-backup được tạo ra nhằm bảo toàn bản đồ vận hành đó. Checksum giúp phát hiện gói lưu trữ bị hỏng hoặc không hợp lệ. Mã hóa bảo vệ các thông tin xác thực được lưu trữ. Yêu cầu tách biệt khóa ngăn gói lưu trữ biến thành một bó secret hạ tầng dạng văn bản thuần (plaintext). Cơ chế khôi phục ở trạng thái tạm dừng ngăn hai bảng điều khiển cùng lúc quản lý một tập máy chủ.

Không có cơ chế nào trong số đó thay thế được việc diễn tập khôi phục.

Nhưng kết hợp lại, chúng trả lời cho câu hỏi mà ban đầu tôi đã quên đặt ra:

> Nếu công cụ chịu trách nhiệm khôi phục mọi thứ khác biến mất, làm thế nào để tôi khôi phục chính công cụ đó?

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
