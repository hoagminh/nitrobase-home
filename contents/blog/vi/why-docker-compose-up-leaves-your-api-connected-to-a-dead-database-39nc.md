---
title: "Vì sao docker compose up khiến API của bạn vẫn kết nối tới một database đã chết"
description: "Giả sử bạn tăng giới hạn bộ nhớ cho service postgresql của mình (hoặc chỉnh sửa một biến môi trường trên..."
publishedAt: "2026-12-04"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "postgres"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0zjild2sw1jtxgjgoe8l.png"
featured: false
draft: false
---

Giả sử bạn tăng giới hạn bộ nhớ cho service `postgresql` của mình (hoặc chỉnh một biến môi trường trên Redis) rồi deploy lại:

```bash
docker compose up -d
```

Docker Compose phát hiện `postgresql` đã thay đổi và tạo lại container của nó. Mọi service khác—`api`, `worker`, `scheduler`—không bị đụng tới, nên Compose in ra `Running` bên cạnh chúng và thoát với mã `0`.

Sau đó, request thực tế đầu tiên đi vào `api` và gặp lỗi `ECONNRESET`, `connection terminated unexpectedly`, hoặc bị dính IP container cũ được cache trong connection pool.

Trừ khi file Compose gốc cấu hình tường minh `depends_on.<service>.restart: true`, **`docker compose up` sẽ tạo lại dependency vừa thay đổi trong khi vẫn để các service phụ thuộc đang chạy bám vào container cũ đã chết.**

Cách xử lý tạm bợ kiểu lười là chạy `docker compose restart` cho toàn bộ stack—điều này khởi động lại một cách không cần thiết các service chẳng liên quan (như object storage, analytics hay một cache riêng biệt) và gây ra downtime hoàn toàn có thể tránh được.

Đây chính là bug (`BUG-023`) đứng sau tính năng **khởi động lại có chọn lọc các service phụ thuộc** (targeted dependent restarts) trong Nitrobase (`services/apps/dependents.ts` và `features/apps/app-jobs.server.ts`).

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Cơ chế này không phải là service mesh hay proxy rút kết nối (connection-draining proxy); nhiệm vụ của nó mang tính thực dụng và chính xác đến từng điểm: xác định *chính xác* những container nào đã được `compose up` tạo lại, duyệt bắc cầu qua `depends_on`, và chỉ khởi động lại các service phụ thuộc đang chạy mà vẫn trỏ về container cũ—theo đúng thứ tự phụ thuộc.

## 1. Lấy dấu vân tay container trước và sau `compose up`

Thay vì đoán từ phần diff của YAML xem Compose *có thể* tạo lại gì, Nitrobase đọc trực tiếp trạng thái thực tế từ Docker ngay trước và ngay sau `docker compose up` (`composeIdentityCommand`):

```text
docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}\t{{.Id}}\t{{.State.StartedAt}}\t{{.State.Status}}'
```

Định danh của mỗi service được tạo thành dấu vân tay (fingerprint) dưới dạng danh sách đã sắp xếp gồm các `<id>@<startedAt>` trên toàn bộ container của nó (`parseContainerIdentities`):

- **Cùng dấu vân tay trước & sau `up`:** Compose giữ nguyên service này chạy bình thường mà không đụng vào.
- **Khác dấu vân tay:** Compose đã tạo lại hoặc (khởi động) lại service này.
- **Không có gì trước `up` (lần deploy đầu tiên):** Trước đó chưa có gì chạy cả, nên không cần khởi động lại thêm.

Vì cách này so sánh trực tiếp container ID và thời điểm khởi động thực tế, nó tự động xử lý các trường hợp biên khi Compose *đã* khởi động lại một service phụ thuộc thông qua `depends_on.restart: true`—dấu vân tay của service phụ thuộc đó cũng đã thay đổi, nên Nitrobase sẽ không khởi động lại nó lần thứ hai.

## 2. Duyệt bắc cầu `depends_on`—nhưng bỏ qua các job chạy một lần

Không phải cạnh `depends_on` nào cũng đại diện cho một kết nối mạng đang hoạt động:

```yaml
services:
  migrate:
    command: ["prisma", "migrate", "deploy"]
    restart: "no"
  api:
    depends_on:
      postgresql:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
  worker:
    depends_on:
      - api
```

Nếu `postgresql` bị tạo lại, cả `api` (phụ thuộc trực tiếp) lẫn `worker` (phụ thuộc bắc cầu qua `api`) đều cần kết nối lại.

Mặt khác, `docker compose up` luôn chạy lại container `migrate` dạng one-shot ở mỗi lần deploy—dấu vân tay của nó *luôn* thay đổi, dù `api` hoàn toàn không giữ kết nối sống nào tới một container migration đã chạy xong.

`dependentsToRestart` xử lý gọn gàng cả hai trường hợp:

| Loại cạnh / service | Có đưa vào đồ thị restart không? | Lý do |
|---|---|---|
| `depends_on: [postgresql]` hoặc `condition: service_healthy` / `service_started` | **Có** (duyệt bắc cầu, an toàn trước vòng lặp) | Các service phụ thuộc đang giữ connection pool sống hoặc cache DNS IP trỏ tới service vừa bị tạo lại |
| `condition: service_completed_successfully` (`runtimeOnly: true`) | **Không** | Bước init/migration chạy một lần; các service phụ thuộc không giữ kết nối runtime tới nó |
| Các service `oneShot` (container chạy một lần rồi thoát) | **Không** (không bao giờ là nguyên nhân gây restart) | Việc chạy lại migration khi deploy không được làm khởi động lại các service chạy dài hạn đang khỏe mạnh |
| Các service không liên quan và không đổi (ví dụ `minio`, `redis`) | **Không** | Không thể đi tới từ bất kỳ service nào thay đổi trong `depends_on`; không gây downtime thừa |
| Các service đã được tạo lại/khởi động lại sẵn | **Không** | Đã tự động kết nối lại với các dependency của chúng trong quá trình `compose up` |

Danh sách restart cuối cùng được sắp xếp topo theo thứ tự dependency trước (`orderByDependencies`), khớp với cách `docker compose restart <services...>` khởi động lại chúng.

## 3. Đợi DB mới healthy *trước khi* khởi động lại các service phụ thuộc

Thời điểm thực hiện cũng quan trọng ngang với việc bạn chọn đúng service (`restartDependents` trong `app-jobs.server.ts`):

```text
1. Snapshot container identities (`before`)
        v
2. Run `docker compose up -d`
        v
3. Wait until the app is healthy (`waitUntilHealthy` #1)
        └─ Ensures recreated `postgresql` is actually accepting connections first!
        v
4. Snapshot container identities (`after`) -> `dependentsToRestart(before, after, dependsOn)`
        v
5. Restart ONLY the affected running dependents (`composeRestartServicesCommand`)
        v
6. Run a fresh `waitUntilHealthy` #2 (its own full timeout budget)
```

Có hai chi tiết ở đây giúp tránh các lỗi chập chờn tinh vi khi deploy:

- **Khởi động lại *sau* lượt kiểm tra sẵn sàng đầu tiên** đảm bảo `api` và `worker` không lập tức rơi vào vòng lặp crash-loop do cố kết nối trong lúc database vừa tạo lại vẫn đang chạy recovery.
- **Cấp cho `waitUntilHealthy` thứ hai một quỹ timeout riêng** đảm bảo việc database khởi động chậm không ăn hết quỹ thời gian cần thiết để các container API vừa restart boot lên gọn gàng.
- **Cho phép tắt với các stack tự phục hồi:** Những template có các service vốn đã tự kết nối lại mượt mà không cần restart có thể tắt bước này bằng `restart_dependents = false`.

## Những gì phân tích `depends_on` vẫn chưa thể nhìn thấy

Cách tiếp cận này dựa trên đồ thị `depends_on` được khai báo trong file Compose. Nếu một ứng dụng kết nối tới `postgresql` hoặc `redis` mà không khai báo trong `depends_on`—ví dụ như một file Compose tùy chỉnh chỉ dựa hoàn toàn vào vòng lặp retry—Nitrobase sẽ không biết service đó phụ thuộc vào container vừa tạo lại. Tương tự, các ứng dụng bên ngoài kết nối xuyên qua nhiều Compose project riêng biệt thông qua shared database link cũng nằm ngoài đồ thị `depends_on` của một project đơn lẻ.

## Checklist của tôi khi cập nhật dependency trong Docker Compose

- Nhớ rằng `docker compose up -d` *không* khởi động lại các service phụ thuộc của một service vừa bị tạo lại, trừ khi có cấu hình `depends_on.<svc>.restart: true`
- Lấy dấu vân tay container (`Id` + `StartedAt`) trước và sau `up` thay vì đoán xem Compose đã tạo lại gì
- Duyệt bắc cầu `depends_on`, nhưng loại trừ các container one-shot và các cạnh `condition: service_completed_successfully`
- Đợi các database vừa tạo lại vượt qua health check *trước khi* khởi động lại các service phụ thuộc của chúng
- Kiểm tra lại trạng thái sẵn sàng với một quỹ timeout mới sau khi đã khởi động lại các service phụ thuộc

Việc khởi động lại mù quáng toàn bộ stack chẳng khác nào đổi một vấn đề này lấy downtime không cần thiết. So sánh định danh container trước và sau `compose up` cho phép bạn chỉ khởi động lại đúng những service thực sự bị mất upstream—và giữ nguyên mọi thứ khác tiếp tục chạy.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
