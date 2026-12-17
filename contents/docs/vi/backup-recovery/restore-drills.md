---
title: Diễn tập khôi phục (Restore Drills)
description: Kiểm chứng bản sao lưu ứng dụng và cơ sở dữ liệu có thực sự khôi phục được bằng cách dựng bản sao tạm cô lập và đối chiếu volume, thư mục và số dòng bảng.
---

Một tệp sao lưu vượt qua kiểm tra mã băm vẫn có thể gặp lỗi khi bạn thực sự cần khôi phục. **Restore Drills** (ra mắt từ Nitrobase v0.3.0) giải quyết khoảng trống đó bằng cách khôi phục thật bản sao lưu vào một bản sao tạm ẩn, đối chiếu dữ liệu đã khôi phục với bản sao lưu, rồi tự động dọn sạch.

## Verify Archive khác gì với Restore Drill?

- **Verify archive:** Tải tệp `.tar.zst` về và kiểm tra mã băm SHA-256 cùng mọi thành phần theo `manifest.json`. Cách này chỉ chứng minh tệp lưu trữ không bị hỏng, chưa chứng minh dữ liệu có thể khôi phục thành công.
- **Restore drill:** Chạy đúng quy trình khôi phục như *Restore as a new app* vào một bản sao tạm ẩn trên máy chủ của ứng dụng (hoặc một máy chủ sẵn sàng khác do bạn chọn), đối chiếu tệp và dữ liệu database với bản sao lưu, lưu kết quả từng mục kiểm tra rồi xóa bản sao tạm.

## Cách một Restore Drill vận hành

1. **Kiểm tra dung lượng đĩa trước khi chạy:** Trước khi tải bản sao lưu, Nitrobase kiểm tra máy chủ đích có đủ dung lượng trống cho tệp nén, tệp giải nén và bản sao khôi phục (`BACKUP_DRILL_SPACE_FACTOR`, mặc định `4`, cộng thêm `BACKUP_DRILL_HEADROOM_MB`, mặc định `1024` MiB), rồi kiểm tra lại theo kích thước thực tế sau khi giải nén.
2. **Bản sao tạm cô lập:** Bản sao tạm được gắn cờ drill nên ẩn khỏi danh sách app và các lượt quét, chỉ khóa riêng bản sao của nó (các job khác trên máy chủ vẫn chạy bình thường) và vẫn tính vào giới hạn tài nguyên máy chủ trong lúc chạy.
3. **Chỉ khởi động dịch vụ database:** Chỉ dịch vụ cơ sở dữ liệu — cùng các dịch vụ được khai báo trong `depends_on` — được khởi chạy. Các dịch vụ web, worker và cron của ứng dụng **không bao giờ chạy**, vì vậy bản sao không gửi email hay webhook, và ứng dụng đang chạy không hề bị dừng, khóa hay thay đổi.
4. **Các bước đối chiếu:**
   - **Volumes & thư mục bind:** So sánh số lượng tệp và tổng số byte của từng volume và thư mục được sao lưu.
   - **PostgreSQL:** So sánh chính xác số dòng của từng bảng có trong bản dump SQL.
   - **MySQL / MariaDB:** Xác minh mọi bảng trong bản dump đều tồn tại và các bảng có dữ liệu trong dump đều có dòng.
   - **SQLite, Redis/Valkey, MongoDB:** Được khôi phục và nạp vào dịch vụ, báo cáo trạng thái *loaded, not compared* (chưa đối chiếu chi tiết từng dòng).
5. **Tự động dọn dẹp & quét tồn dư:** Bản sao tạm được xóa ngay sau khi kiểm tra xong — kể cả khi drill thất bại hoặc bị hủy. Cơ chế quét nền tự dọn các bản sao còn sót nếu panel bị khởi động lại đột ngột. Nếu không thể xóa bản sao tạm, drill bị đánh dấu **failed** và gửi cảnh báo.

:::caution[Tác vụ nội bộ database & giới hạn hiện tại]
- **Lịch chạy trong database:** Các tác vụ lưu ngay trong database (`pg_cron`, MySQL events) cũng được khôi phục theo bản dump và có thể chạy trong lúc drill đang mở — hãy lên lịch drill vào khung giờ thấp điểm.
- **External volumes:** Bản sao lưu có Docker volume dạng `external` bị từ chối cho restore drill (và cho *Restore as a new app*).
- **Khởi động tầng web:** Restore drill kiểm chứng dữ liệu khôi phục và tính toàn vẹn; hiện chưa khởi chạy container web hay kiểm tra phản hồi HTTP của ứng dụng trên dữ liệu mới khôi phục.
:::

## Chạy thủ công & Lên lịch tự động

- **Chạy thủ công:** Mở tab **Backups** của ứng dụng (hoặc **Data → Backups**), mở menu của một bản sao lưu và chọn **Run restore drill** (có thể chọn máy chủ khác đang sẵn sàng; bản sao lưu lưu tại thư mục máy chủ chạy trên chính máy chủ giữ thư mục đó).
- **Lên lịch tự động:** Bật lịch drill đi kèm lịch sao lưu của ứng dụng. Drill theo lịch chỉ chạy khi lịch sao lưu của ứng dụng đang bật, tối đa một lần mỗi `BACKUP_DRILL_MIN_INTERVAL_MINUTES` (mặc định `1440` phút / 1 ngày). Nếu Nitrobase ngoại tuyến khi tới lịch, `BACKUP_DRILL_CATCH_UP` (mặc định `true`) sẽ chạy bù một lượt drill khi khởi động lại.
- **Kết quả & cảnh báo:** Mỗi lượt drill lưu trạng thái (`passed`, `warning` / *passed with warnings*, `failed`, hoặc `cancelled`) và tối đa `BACKUP_DRILL_MAX_CHECKS` (`500`) mục kiểm tra chi tiết. Sự kiện `backup.drill_failed` bật thông báo mặc định — kể cả khi một drill theo lịch bị từ chối (ví dụ máy chủ đã xóa hoặc app chuyển sang Git app) — còn `backup.drill_passed` có thể bật tùy chọn.

## Phân quyền, REST API & MCP

Restore drills có quyền riêng là `backup.drill` (yêu cầu kèm `backup.view`, `app.view` và `app.deploy`; với database độc lập cần thêm `database.manage`). Quyền này được cấp cho vai trò **Developer** và preset token **AI agent (operator)** trong khi `backup.restore` vẫn không mở trên API.

- `POST /api/v1/backups/{backupId}/drills` (`start_backup_drill`) — Bắt đầu một restore drill (`{ serverId? }`); trả về `{ drillId, deploymentId }`.
- `GET /api/v1/apps/{appId}/drills` (`list_backup_drills`) — Liệt kê các lượt restore drill của ứng dụng và tóm tắt kết quả.
- `GET /api/v1/drills/{drillId}` (`get_backup_drill`) — Xem chi tiết từng mục kiểm tra của một drill (`archive`, `volume`, `path`, `database`, `table`, `cleanup`).

## Biến môi trường

| Biến | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `BACKUP_DRILL_MIN_INTERVAL_MINUTES` | `1440` | Khoảng cách tối thiểu (phút) giữa hai lượt restore drill theo lịch (1 ngày). |
| `BACKUP_DRILL_SPACE_FACTOR` | `4` | Hệ số dung lượng đĩa trống cần có so với kích thước tệp sao lưu trước khi tải. |
| `BACKUP_DRILL_HEADROOM_MB` | `1024` | Dung lượng đĩa dự phòng tối thiểu (MiB) phải còn lại sau khi chạy drill. |
| `BACKUP_DRILL_MAX_CHECKS` | `500` | Số mục kiểm tra chi tiết tối đa được lưu cho mỗi drill (phần vượt được gom dòng tóm tắt). |
| `BACKUP_DRILL_CATCH_UP` | `true` | Chạy bù một lượt drill theo lịch bị lỡ khi Nitrobase khởi động lại. |
