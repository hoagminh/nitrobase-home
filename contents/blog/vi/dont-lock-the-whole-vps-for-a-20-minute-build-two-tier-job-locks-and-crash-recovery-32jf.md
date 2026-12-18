---
title: "Đừng khóa toàn bộ VPS cho một lượt build 20 phút: Khóa job hai tầng và khôi phục sau sự cố"
description: "Khi bạn xây dựng một control plane chạy các lệnh SSH và Docker trên VPS, lỗi concurrency đầu tiên..."
publishedAt: "2026-12-01"
author: "nitrobase"
category: "engineering"
tags:
  - "architecture"
  - "devops"
  - "typescript"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F5ao6wrnbtct7g727uzrz.png"
featured: false
draft: false
---

Khi bạn xây dựng một control plane chạy các lệnh SSH và Docker trên VPS, lỗi concurrency đầu tiên sẽ lộ diện rất nhanh: hai lượt deploy chạy chồng chéo lên nhau, cùng ghi vào `.env` và `docker-compose.yml` tại một thời điểm và làm hỏng ứng dụng.

Cách khắc phục hiển nhiên nhất là dùng một mutex duy nhất cho mỗi server (`lock(serverId)`).

Cách này ngăn được việc deploy chồng chéo—nhưng ngay lập tức tạo ra một bài toán vận hành mới đầy đau đầu. Ngay khi App A bắt đầu một lượt Git Docker build kéo dài 20 phút hoặc một tác vụ bảo trì định kỳ tốn thời gian, toàn bộ server bị khóa cứng. Bạn không thể chỉnh sửa biến môi trường của App B, thêm domain cho App C hay chạy backup cho App D cho đến khi App A hoàn tất.

Trong khi đó, một vấn đề thứ hai vẫn âm thầm ẩn náu cho đến lần đầu tiên panel bị restart ngoài ý muốn: chuyện gì sẽ xảy ra nếu tiến trình control plane bị chết giữa chừng trong lúc backup hoặc restore, ngay sau khi đã chạy `docker compose stop` trên Postgres?

Đây chính là thiết kế đằng sau cơ chế **khóa job, xả hàng đợi khi rảnh (idle draining) và khôi phục sau sự cố (crash recovery)** trong Nitrobase.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Job runner của nó không phải là một workflow engine phân tán đa vùng như Temporal; nó chạy bên trong một tiến trình control-plane duy nhất với các quy tắc khóa thuần túy đã được unit-test (`locks.ts`), idle hooks (`idle-hooks.ts`) và cơ chế khôi phục khi khởi động (`recovery.ts`).

## 1. Khóa hai tầng dùng chung một registry

Thay vì phải chọn giữa "khóa toàn bộ server" hoặc "chỉ khóa ứng dụng", Nitrobase kết hợp hai phạm vi khóa trong cùng một tập `serverLocks` (`jobs/locks.ts`):

- **Server lock (`<serverId>`):** Được nắm giữ bởi các job cấp server (`bootstrap`, `deploy`, `backup`, chuyển dữ liệu đa server qua `alsoLock`) và các thao tác thay đổi ngắn `withServerLock`.
- **App lock (`app:<appId>`):** Được nắm giữ bởi các job dài hơi ở phạm vi ứng dụng (Git build và các lượt chạy tác vụ theo lịch).

Hai phạm vi này chặn chéo nhau một cách bất đối xứng tùy thuộc vào việc thao tác đó ảnh hưởng đến một ứng dụng hay toàn bộ host:

| Thao tác đến | Bị chặn bởi `<serverId>`? | Bị chặn bởi `app:<appId>`? | Lý do |
|---|---|---|---|
| **Job phạm vi ứng dụng** (build / task cho App A) | Chỉ khi bị giữ bởi một job toàn server (`appId: null`), một job khác của App A, hoặc một mutation `withServerLock` thuần | Chỉ khi `app:A` đã bị khóa | Hai lượt build trên App A không thể chạy chồng lên nhau, nhưng các tác vụ và cài đặt của App B vẫn thông thoáng |
| **Job cấp server cho App B** (deploy / backup) | Có (bao gồm bất kỳ server nào trong `alsoLock`) | Chỉ khi `app:B` bị khóa | Lượt build 20 phút của App A không làm nghẽn việc deploy App B |
| **Job toàn server (`appId: null`)** (bootstrap, dọn orphan) | Có | Có—bị chặn bởi *bất kỳ* khóa `app:*` nào đang hoạt động trên server đó | Các thao tác toàn host không bao giờ xung đột với các lượt build hay tác vụ đang chạy |
| **Mutation `withServerLock`** (cài đặt, domain, tài nguyên) | Có | Chỉ `app:<appId>` khi có truyền `appId`; *tất cả* khóa app khi ở phạm vi toàn server | Việc chỉnh sửa domain của App B vẫn mượt mà trong lúc App A đang biên dịch |

Khi một lượt Git build dài hoàn tất việc biên dịch dưới khóa `app:<appId>` và sẵn sàng cho pha chuyển đổi (cutover) ngắn ngủi, nó sẽ tạm thời nâng cấp khóa thông qua `ctx.withServerLock(step)`—chờ một cách gọn gàng cho đến khi không còn job cấp server nào giữ `<serverId>`, mà không hề làm nghẽn cả server trong suốt 20 phút trước đó.

## 2. Các đoạn critical an toàn khi hủy và lưu vết side effect

Việc nhấn **Cancel** trên một lượt deploy đang chạy rất hữu ích—cho đến khi người dùng bấm hủy ngay giữa chừng một quá trình restore, nằm kẹt giữa `docker compose down` và bước nạp bản backup dump.

`JobContext` của Nitrobase tách biệt các bước thông thường có thể ngắt ngang khỏi các bước mang tính nguyên tử (atomic):

- **`ctx.critical(label, step)`:** Đánh dấu một bước không được phép bị cắt ngang giữa chừng. Nếu có yêu cầu hủy gửi đến trong lúc đang ở trong critical section, `cancelPending` sẽ được ghi nhận và việc hủy sẽ chờ cho đến khi bước critical đó hoàn thành.
- **Nhật ký side-effect được lưu bền vững (`servicesStopped`, `setWorkDir`, `setRollback`):** Trước khi một job dừng các container (ví dụ: dừng database trước khi thực hiện cold backup) hoặc tạo thư mục staging trên VPS, nó sẽ ghi chính xác tên các service và đường dẫn thư mục đó vào bản ghi deployment *trước khi* trả về.

Ngay cả khi job kết thúc với lỗi—hoặc tiến trình Node bị giết bằng `SIGKILL` chỉ 5 mili-giây sau đó—database đã biết chính xác những service nào bị bỏ lại ở trạng thái dừng và thư mục staging nào còn sót lại.

## 3. Khôi phục sau sự cố khi khởi động (và tiếp quản job)

Vì các job đang chạy tồn tại trong tiến trình control-plane, bất kỳ deployment nào vẫn còn trạng thái `pending` hoặc `running` trong Postgres sau khi tiến trình khởi động lại đều là những job đã bị gián đoạn bởi một lần crash hoặc restart.

Khi khởi động, `recoverOrphanedJobs()` chạy một lần (`deployments.server.ts` + `jobs/recovery.ts`):

```text
Control plane boots
        │
        ├── Instance paused (restored/cloned DB)? ──► skip recovery (never fight the live owner!)
        │
        v
1. hook.adopt()
        └─ Let features claim surviving jobs (e.g. a panel self-upgrade finished by the new panel)
        v
2. Mark remaining pending/running rows failed (JOB_INTERRUPTED)
        v
3. hook.onInterrupted(ids) + hook.removeWorkDir(...)
        └─ Notify owning features & delete orphaned staging folders on remote VPSes
        v
4. Group stoppedServices per app ──► launch one locked `app_recover` job per affected app
        └─ Brings back ONLY the services the dead job had stopped
```

Hãy chú ý hai chi tiết âm thầm nhưng giúp bản thân quá trình khôi phục không tự gây ra thiệt hại:

- **Chốt chặn cho instance tạm dừng (Paused-instance guard):** Nếu panel khởi động từ một database được restore hoặc clone (`instancePauseReason()`), cơ chế khôi phục khi khởi động sẽ bị bỏ qua hoàn toàn để một panel bản sao không bao giờ vươn tay ra và khởi động lại các container trên những server thuộc quyền sở hữu của instance production thật.
- **Tiếp quản trước khi đánh dấu lỗi:** Quá trình tự nâng cấp panel (self-upgrade) chủ đích khởi động lại control plane ngay giữa job; việc gọi `hook.adopt()` *trước khi* đánh dấu các job là `JOB_INTERRUPTED` cho phép panel vừa khởi động xong tiếp quản và hoàn tất bản ghi nâng cấp một cách gọn gàng.

## 4. Xả hàng đợi tuần tự với idle hook được bảo vệ bằng backoff

Chuyện gì xảy ra khi bạn thay đổi các route Traefik trên một ứng dụng trong lúc một job khác đang giữ khóa server?

Thay vì từ chối chỉnh sửa hoặc dựng thêm một daemon hàng đợi chạy nền riêng biệt, Nitrobase ghi nhận `routesPending` và gắn một idle listener (`jobs/idle-hooks.ts`) sẽ kích hoạt bên trong `releaseServer(serverId)` mỗi khi khóa server được giải phóng:

1. `pendingRoutesListener` chọn ứng dụng **cũ nhất** đang có `routesPending` đã hết thời gian chờ (cooldown) và khởi chạy *một* job cập nhật routes.
2. Khi job đó hoàn tất và giải phóng khóa server, `releaseServer` lại thông báo cho listener một lần nữa—xả dần các ứng dụng đang chờ một cách tuần tự tuyệt đối mà không cần thêm bất kỳ hạ tầng hàng đợi nào.
3. Để đảm bảo một cập nhật route bị lỗi không bao giờ quay cuồng trong vòng lặp vô tận, mỗi ứng dụng đều có một khoảng chờ `backoffMs` lưu trong bộ nhớ (`attempts`). Nếu việc khởi chạy job chỉ thất bại vì một job khác đã nhanh tay chiếm khóa trước, mục cooldown này sẽ được xóa ngay lập tức để nó chạy vào lần giải phóng khóa kế tiếp; còn nếu job thực sự đã chạy và thất bại, nó sẽ lùi thời gian thử lại (back off) và giao diện vẫn hiển thị nút "Apply routes" thủ công.

## Những gì một job runner trong cùng tiến trình vẫn chưa thể mang lại

Hệ thống lock set và idle hook chạy ngay trong tiến trình giúp việc triển khai trên một node control-plane đơn lẻ trở nên đơn giản (không cần Redis hay broker bên ngoài), nhưng nó giả định chỉ có **một tiến trình control-plane hoạt động** trên mỗi database. Việc mở rộng theo chiều ngang dạng active-active qua nhiều bản sao control-plane sẽ đòi hỏi phải chuyển các khóa và thông báo rảnh sang Postgres advisory lock hoặc một hàng đợi dùng chung.

## Checklist của tôi cho job runner trên PaaS / control-plane

- [ ] Tách khóa cấp host khỏi khóa cấp ứng dụng để một lượt build 20 phút không bao giờ chặn các ứng dụng không liên quan trên cùng server
- [ ] Cho phép các job dài ở phạm vi ứng dụng nâng cấp khóa ngắn hạn (`withServerLock`) chỉ dành riêng cho bước chuyển đổi (cutover) cuối cùng
- [ ] Bọc các bước có tính phá hủy hoặc không thể ngắt ngang vào các critical section an toàn khi hủy
- [ ] Lưu bền vững `stoppedServices` và `workDir` *trước khi* thay đổi trạng thái host để quá trình khôi phục khi khởi động có thể dọn dẹp sau `SIGKILL`
- [ ] Bảo vệ quá trình khôi phục khi khởi động bằng một bước tiếp quản (cho các lần tự nâng cấp) và một bước kiểm tra instance bản sao
- [ ] Thêm cơ chế backoff theo từng ứng dụng vào các idle listener khi giải phóng khóa để các job chạy nối tiếp bị lỗi không thể lặp liên tục (tight-loop)

Kiểm soát đồng thời hiệu quả trong một PaaS tự host (self-hosted) chủ yếu nằm ở việc thu hẹp phạm vi ảnh hưởng: giữ cho các ứng dụng không liên quan tiếp tục vận hành mượt mà trong khi các job dài đang chạy, và để lại đủ dấu vết trên đĩa để có thể khôi phục gọn gàng khi tiến trình gặp sự cố.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
