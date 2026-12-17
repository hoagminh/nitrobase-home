---
title: Các Endpoint REST API
description: Tài liệu đầy đủ các endpoint /api/v1 của Nitrobase cho máy chủ, ứng dụng, template, sao lưu, giám sát và job.
---

Tất cả các đường dẫn dưới đây nằm dưới `https://<panel-cua-ban>/api/v1` và yêu cầu header `Authorization: Bearer nbk_...`. Mọi endpoint đều tự động xuất ra thành công cụ MCP tương ứng (ngoại trừ endpoint stream SSE).

## Máy chủ & Giám sát

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/servers` | `server.view` | Liệt kê danh sách máy chủ của đội ngũ. |
| `GET` | `/servers/{serverId}` | `server.view` | Lấy chi tiết một máy chủ. |
| `GET` | `/servers/{serverId}/health` | `server.view` | Trạng thái sức khỏe mới nhất (CPU, RAM, đĩa, load), số ứng dụng/DB và ngưỡng cảnh báo. |
| `GET` | `/servers/{serverId}/metrics/{range}` | `monitoring.view` | Lịch sử chỉ số theo khung thời gian `range` (`1h`, `24h` hoặc `7d`). |

## Templates

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/templates` | `app.view` | Liệt kê template khả dụng, biến đầu vào, yêu cầu và cờ `advanced`. |
| `GET` | `/templates/{templateId}/versions` | `app.view` | Liệt kê các phiên bản ổn định và `defaultRef` của một template. |

## Ứng dụng (Apps)

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps` | `app.view` | Liệt kê các ứng dụng của đội ngũ. |
| `POST` | `/apps/preflight` | `app.deploy` | Kiểm tra pre-flight chỉ đọc cho ứng dụng marketplace mới (`{ ok, checks }`). |
| `POST` | `/apps` | `app.deploy` | Tạo và triển khai ứng dụng từ template marketplace (chạy pre-flight trước; trả về `{ appId, deploymentId }`). |
| `GET` | `/apps/{appId}` | `app.view` | Xem tổng quan ứng dụng (tên miền, service; bí mật được che). |
| `GET` | `/apps/{appId}/env` | `app.view` | Lấy nội dung `.env` và metadata biến với mọi giá trị bí mật đã được che. |
| `POST` | `/apps/{appId}/logs` | `app.view` | Đọc `tail` dòng log container cuối cùng (tùy chọn lọc theo `service`, `timestamps`), đã che bí mật. |
| `GET` | `/apps/{appId}/deployments` | `app.view` | Liệt kê 50 lần triển khai gần nhất của ứng dụng (mới nhất trước). |
| `POST` | `/apps/{appId}/deploy` | `app.deploy` | Không truyền `version`: triển khai lại commit hiện tại. Có `version`: cập nhật sang phiên bản đó (tùy chọn `backupFirst`, `confirmDowngrade`). |
| `POST` | `/apps/{appId}/redeploy` | `app.deploy` | Triển khai lại ứng dụng ở commit đang ghim. |
| `POST` | `/apps/{appId}/start` | `app.deploy` | Khởi động ứng dụng đang dừng, hoặc một `service` (`{ service? }`). |
| `POST` | `/apps/{appId}/stop` | `app.deploy` | Dừng ứng dụng (giữ nguyên dữ liệu), hoặc một `service` (`{ service? }`). |
| `POST` | `/apps/{appId}/restart` | `app.deploy` | Khởi động lại ứng dụng, hoặc một `service` (`{ service? }`). |

## Biến môi trường, Secret theo Service & Cổng xuất bản

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `POST` | `/apps/{appId}/env` | `app.env.edit` | Cập nhật biến `.env` của ứng dụng (bí mật trả về được che). |
| `POST` | `/apps/{appId}/env/rotate` | `app.env.edit` | Xoay vòng một biến môi trường tự sinh của ứng dụng. |
| `POST` | `/apps/{appId}/env/rotate-hook` | `app.env.edit` | Chạy lại hook sau khi xoay vòng biến. |
| `GET` | `/apps/{appId}/services/{service}/env` | `app.view` | Lấy biến môi trường của một service cụ thể (bí mật được che). |
| `POST` | `/apps/{appId}/services/{service}/env` | `app.env.edit` | Cập nhật biến môi trường cho một service cụ thể. |
| `POST` | `/apps/{appId}/ports` | `app.env.edit` | Cấu hình cổng host xuất bản cho ứng dụng (yêu cầu `acknowledged: true`). |

## Tên miền & Kiểm tra DNS/TLS

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/domains` | `app.view` | Liệt kê toàn bộ tên miền trên các ứng dụng của đội ngũ. |
| `POST` | `/apps/{appId}/domains` | `domain.manage` | Thêm tên miền cho ứng dụng (mặc định dùng `service`/`port` của tên miền chính nếu bỏ trống). |
| `POST` | `/apps/{appId}/domains/{domainId}/remove` | `domain.manage` | Xóa tên miền khỏi ứng dụng. |
| `POST` | `/apps/{appId}/domains/{domainId}/primary` | `domain.manage` | Đặt một tên miền làm tên miền chính của ứng dụng. |
| `POST` | `/apps/{appId}/domains/check` | `app.view` | Kiểm tra phân giải DNS và trạng thái TLS của tên miền (`readOnlyHint: true`). |

## Git Apps, Thông tin xác thực, Bản phát hành & Webhook

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `POST` | `/git/inspect` | `app.deploy` | Kiểm tra kho Git và nhận diện cấu hình build (`readOnlyHint: true`). |
| `POST` | `/git/credentials/deploy-key` | `app.deploy` | Tạo khóa SSH deploy key cho kho Git. |
| `POST` | `/git/credentials/token` | `app.deploy` | Tạo token HTTPS (PAT) cho kho Git. |
| `POST` | `/git/apps/preflight` | `app.deploy` | Kiểm tra pre-flight chỉ đọc cho ứng dụng Git mới (`readOnlyHint: true`). |
| `POST` | `/git/apps` | `app.deploy` | Tạo và triển khai ứng dụng Git (chạy pre-flight trước; yêu cầu `acknowledged: true`). |
| `GET` | `/apps/{appId}/git` | `app.view` | Xem cấu hình nguồn Git, build và webhook của ứng dụng. |
| `GET` | `/apps/{appId}/git/releases` | `app.view` | Liệt kê lịch sử bản phát hành Git của ứng dụng. |
| `GET` | `/apps/{appId}/git/deliveries` | `app.view` | Liệt kê các lần gửi webhook Git gần đây của ứng dụng. |
| `POST` | `/apps/{appId}/git/deploy` | `app.deploy` | Kích hoạt build & triển khai Git theo nhánh hoặc commit. |
| `POST` | `/apps/{appId}/git/rollback` | `app.deploy` | Rollback ứng dụng Git về bản phát hành trước đó. |
| `POST` | `/apps/{appId}/git/source` | `app.source.manage` | Cập nhật URL kho Git, nhánh hoặc thông tin xác thực. |
| `POST` | `/apps/{appId}/git/build` | `app.source.manage` | Cập nhật phương thức build (`Dockerfile`, `Railpack`, `Static`) và tùy chọn build. |
| `POST` | `/apps/{appId}/git/build-secrets` | `app.source.manage` | Cập nhật bí mật lúc build cho ứng dụng Git. |
| `POST` | `/apps/{appId}/git/webhook` | `app.source.manage` | Bật hoặc cấu hình webhook tự động khi push Git. |
| `POST` | `/apps/{appId}/git/webhook/rotate` | `app.source.manage` | Xoay vòng khóa bí mật webhook Git của ứng dụng. |

## Cơ sở dữ liệu độc lập, Liên kết, Console & Người dùng

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/databases/engines` | `database.view` | Liệt kê các engine cơ sở dữ liệu được hỗ trợ, phiên bản và mặc định. |
| `GET` | `/databases` | `database.view` | Liệt kê các cơ sở dữ liệu độc lập của đội ngũ. |
| `GET` | `/databases/{databaseId}` | `database.view` | Xem chi tiết một cơ sở dữ liệu độc lập. |
| `GET` | `/databases/{databaseId}/size` | `database.view` | Xem dung lượng đĩa hiện tại và chỉ số kích thước của cơ sở dữ liệu. |
| `POST` | `/databases` | `database.manage` | Tạo và khởi chạy cơ sở dữ liệu độc lập (mặc định dùng `version` mặc định của engine). |
| `POST` | `/databases/{databaseId}/upgrade` | `database.manage` | Nâng cấp cơ sở dữ liệu độc lập lên phiên bản mới hơn. |
| `GET` | `/apps/{appId}/databases` | `app.view` | Liệt kê các cơ sở dữ liệu độc lập đã liên kết với ứng dụng. |
| `POST` | `/databases/{databaseId}/links` | `database.manage` | Liên kết cơ sở dữ liệu vào ứng dụng (mặc định `urlEnv` theo biến URL của engine). |
| `POST` | `/databases/links/{linkId}/unlink` | `database.manage` | Hủy liên kết cơ sở dữ liệu khỏi ứng dụng. |
| `POST` | `/databases/{databaseId}/query` | `database.manage` | Chạy truy vấn chỉ đọc trên cơ sở dữ liệu (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/execute` | `database.write` | Thực thi câu lệnh ghi/DDL trên cơ sở dữ liệu (`destructiveHint: true`). |
| `POST` | `/databases/{databaseId}/users/list` | `database.manage` | Liệt kê cơ sở dữ liệu và người dùng bên trong instance (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/databases` | `database.manage` | Tạo cơ sở dữ liệu logic bên trong instance. |
| `POST` | `/databases/{databaseId}/users` | `database.write` | Tạo người dùng/role cơ sở dữ liệu. |
| `POST` | `/databases/{databaseId}/grants` | `database.write` | Cấp quyền cho người dùng cơ sở dữ liệu. |
| `POST` | `/databases/{databaseId}/drop` | `database.write` | Xóa cơ sở dữ liệu logic hoặc người dùng khỏi instance. |

## Sao lưu & Jobs

| Phương thức | Đường dẫn | Quyền yêu cầu | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps/{appId}/backups` | `backup.view` | Liệt kê các bản sao lưu của ứng dụng (mới nhất trước). |
| `POST` | `/apps/{appId}/backups` | `backup.create` | Tạo bản sao lưu ngay (`{ destinationId? }`; mặc định dùng đích của lịch sao lưu). |
| `POST` | `/backups/{backupId}/drills` | `backup.drill` | Chạy restore drill trên bản sao tạm ẩn (`{ serverId? }`; trả về `{ drillId, deploymentId }`). |
| `GET` | `/apps/{appId}/drills` | `backup.view` | Liệt kê các lượt restore drill của ứng dụng (mới nhất trước) kèm trạng thái và tóm tắt kiểm tra. |
| `GET` | `/drills/{drillId}` | `backup.view` | Xem chi tiết một restore drill với đầy đủ kết quả kiểm tra (`archive`, `volume`, `path`, `database`, `table`, `cleanup`). |
| `GET` | `/backups/destinations` | `backup.view` | Liệt kê điểm lưu trữ sao lưu (`{ id, name, type }`, không chứa khóa bí mật). |
| `GET` | `/jobs` | `server.view` | Liệt kê các job gần đây của đội ngũ (deploy, backup, thao tác máy chủ). |
| `GET` | `/jobs/{jobId}` | `server.view` | Xem trạng thái và chi tiết của một job. |
| `GET` | `/jobs/{jobId}/stream` | `server.view` | Stream log job trực tiếp qua Server-Sent Events (SSE). |

## Ví dụ gọi API

```bash
# Liệt kê ứng dụng
curl -H "Authorization: Bearer $TOKEN" https://panel.example.com/api/v1/apps

# Kích hoạt triển khai lại (trả về { "deploymentId": "..." })
curl -X POST -H "Authorization: Bearer $TOKEN" \
  https://panel.example.com/api/v1/apps/<appId>/redeploy

# Đọc 100 dòng log mới nhất (đã che bí mật)
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tail": 100}' \
  https://panel.example.com/api/v1/apps/<appId>/logs
```
