---
title: "Tại sao docker compose up -d trả về 0 không có nghĩa là ứng dụng đã sẵn sàng"
description: "Hầu hết mọi script triển khai VPS đều kết thúc theo cùng một cách:    docker compose up -d        Vào toàn màn hình..."
publishedAt: "2026-11-26"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fhenfx96ib488tqqkp60z.png"
featured: false
draft: false
---

Hầu hết mọi script triển khai VPS đều kết thúc theo cùng một cách:

```bash
docker compose up -d
```

Docker thoát với mã `0`. Pipeline CI của bạn chuyển sang màu xanh. Ba mươi giây sau, hệ thống giám sát đồng loạt báo động vì container API đang bị kẹt trong vòng lặp crash.

`docker compose up -d` chỉ cho bạn biết rằng Docker đã *khởi chạy* các container. Ngay cả khi thêm một bước kiểm tra `docker inspect` duy nhất ngay sau đó, kết quả vẫn có thể đánh lừa bạn—một container đang lặp crash sẽ liên tục chuyển đổi qua lại giữa trạng thái `restarting` và `running`, nên một lần poll tình cờ rơi đúng vào một giây nó đang `running` sẽ báo thành công giả.

Đây chính là vấn đề đằng sau cơ chế **kiểm tra mức độ sẵn sàng khi deploy và chẩn đoán OOM** trong Nitrobase.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Trình theo dõi mức độ sẵn sàng của nó không phải là một bộ APM hay distributed tracing toàn diện. Nhiệm vụ của nó hẹp hơn nhiều: theo dõi một stack Compose nhiều container theo thời gian để một lần deploy chỉ báo xanh khi mọi service thực sự duy trì được trạng thái hoạt động—và khi thất bại, nó cho bạn biết *tại sao* thay vì để bạn nhìn chằm chằm vào một thông báo timeout chung chung.

## Một mẫu kiểm tra là không bao giờ đủ: cần có một khoảng thời gian ổn định

Khi Nitrobase chạy `waitUntilHealthy`, nó poll `docker inspect` mỗi `5s` (`APP_HEALTH_INTERVAL_MS`), đọc năm trường thông tin cho mỗi container: tên service Compose, `State.Status`, `State.ExitCode`, `RestartCount`, và `State.Health.Status`.

Thay vì tuyên bố thành công ngay ở lần poll xanh đầu tiên, `ReadinessTracker` yêu cầu **mọi service** phải duy trì trạng thái sẵn sàng với **không có lần restart mới nào** qua ít nhất **3 mẫu liên tiếp** (`APP_READY_STABLE_SAMPLES`) kéo dài tối thiểu **20 giây** (`APP_READY_STABLE_MS`):

```text
docker compose up -d
        |
        v
Poll docker inspect every 5s (ReadinessTracker)
        |
        +--> Boot phase: all services not up together yet
        |      └─ backstop limit: 3x restartLimit (default: 18)
        |
        +--> All services ready at once -> reset post-boot restart baseline
        |      ├─ any service hits restartLimit (default: 6) -> fail: APP_RESTART_LOOP
        |      ├─ same container unhealthy >= 60s & >= 3 polls -> fail: APP_UNHEALTHY
        |      └─ all ready, 0 new restarts for >= 20s & >= 3 polls -> container ready
        |
        v
Run HTTP health probe (throwaway curl container on proxy network)
        |
        v
Sample docker inspect one final time (catches crashes during probe)
```

Hai quy tắc phân loại nhỏ giúp ngăn chặn các trường hợp dương tính giả phổ biến trong Compose:

- **Container chạy một lần (`exited` với mã `0`):** Các job migration cơ sở dữ liệu hoặc thiết lập ban đầu vốn được thiết kế để thoát sạch sau khi xong việc, vì vậy `exited(0)` được phân loại là `ready`.
- **Thoát với mã khác 0 (`exited` với mã `!= 0`):** Một container đang trong quá trình được Docker khởi động lại có thể thoáng hiện trạng thái `exited` ở một lần poll. Nitrobase chỉ đánh dấu là đã crash nếu nó giữ nguyên trạng thái `exited` với cùng exit code và số lần restart trong **hai mẫu liên tiếp**.

## Đếm số lần restart theo hai giai đoạn: vì sao retry lúc khởi động không phải là crash loop

Khi khởi động mới một ứng dụng nhiều container, các service phụ thuộc vào cơ sở dữ liệu thường xuyên bị crash và tự khởi động lại vài lần trong lúc Postgres hoặc MySQL hoàn tất quá trình khởi tạo. Nhiều file Compose gốc cố tình dựa vào `restart: unless-stopped` như cơ chế vòng lặp retry của chúng.

Nếu bạn tính mọi lần restart ngay từ giây thứ không vào một ngưỡng giới hạn khắt khe, các ứng dụng hoàn toàn khỏe mạnh sẽ bị đánh rớt ngay lần deploy đầu tiên. Tệ hơn nữa, bạn không thể chỉ theo dõi kiểu "service riêng lẻ này đã từng ở trạng thái `running` một lần chưa?", bởi vì một container web đang retry *vẫn* có những khoảng thời gian ngắn ở trạng thái `running` giữa các lần kết nối cơ sở dữ liệu thất bại.

Nitrobase giải quyết vấn đề này bằng cách chia việc theo dõi restart thành hai giai đoạn:

| Giai đoạn | Khi nào áp dụng | Ngưỡng thất bại | Lý do |
|---|---|---|---|
| **Giai đoạn khởi động (Boot phase)** | Trước khi *tất cả* các service sẵn sàng cùng lúc | `3 × restartLimit` (mặc định `18`) | Cho phép các lần retry hợp lệ khi chờ dependency mà vẫn fail-fast thay vì phải đợi hết toàn bộ thời gian timeout 5 phút |
| **Giai đoạn sau khởi động (Post-boot phase)** | Bắt đầu từ mẫu đầu tiên mà *tất cả* service cùng sẵn sàng một lúc (mốc `RestartCounter` mới) | `restartLimit` (mặc định `6`) | Phát hiện các crash loop thực sự sau khi stack đã khởi động xong; số lần restart ít hơn vẫn sẽ phát ra cảnh báo `job.warning` nêu tên service (`api (↻2)`) |

Nếu một container bị tạo lại giữa chừng khi đang chờ và Docker đặt lại `RestartCount` về `0`, `RestartCounter` sẽ tự động cập nhật lại mốc cơ sở để giá trị chênh lệch không bao giờ bị âm.

## Dành cho các container `unhealthy` khởi động chậm một khoảng thời gian ân hạn

Docker đánh dấu một container là `unhealthy` ngay khi thời gian `start_period` cộng với số lần `retries` trôi qua. Trên một VPS cấu hình nhỏ với cache lạnh hoặc các tác vụ migration nặng trong lần chạy đầu, một service có thể tạm thời chuyển sang `unhealthy` rồi tự phục hồi ngay ở lần healthcheck kế tiếp.

Thay vì đánh trượt ngay ở lần poll `unhealthy` đầu tiên, `ReadinessTracker` theo dõi chuỗi trạng thái unhealthy cho từng service gắn với số lần restart hiện tại của container đó:

- Một service chỉ bị đánh lỗi `APP_UNHEALTHY` nếu *cùng một* instance container đó giữ trạng thái `unhealthy` liên tục trong ít nhất **60 giây** (`APP_UNHEALTHY_GRACE_MS`) qua tối thiểu **3 mẫu liên tiếp** (`APP_UNHEALTHY_SAMPLES`).
- Nếu container khởi động lại hoặc phục hồi, chuỗi unhealthy của nó sẽ được đặt lại.
- Các container ở trạng thái `dead` sẽ bị đánh lỗi ngay lập tức.

Sau khi vượt qua khoảng thời gian kiểm tra độ ổn định của container, Nitrobase chạy một HTTP probe cô lập từ một container `curl` dùng một lần gắn vào mạng proxy—và sau đó thực hiện **thêm một mẫu `docker inspect` cuối cùng**, vì một probe phản hồi chậm có thể mất vài giây, đủ để một service thiếu ổn định kịp bị crash trong lúc đó.

## Bắt trọn các vụ OOM kill âm thầm mà không bị lừa bởi các cờ cũ

Khi một container chạm ngưỡng giới hạn bộ nhớ, Linux kernel sẽ kết thúc nó bằng tín hiệu `SIGKILL`. Thường thì ứng dụng thậm chí không kịp ghi dù chỉ một dòng lỗi ra log—bạn chỉ thấy exit code `137` và một vòng lặp restart.

Docker cung cấp trường `State.OOMKilled`, thoạt nhìn rất rõ ràng cho đến khi bạn gặp phải hai cái bẫy:

1. **`State.OOMKilled` có tính chất lưu giữ (sticky).** Docker thiết lập cờ này cho *lần thoát cuối cùng* của container và giữ nguyên giá trị `true` cho đến khi container thoát lại lần nữa hoặc được tạo lại. Nếu một container bị OOM kill từ ba ngày trước và hôm nay gặp lỗi do thay đổi cấu hình sai, việc đọc `State.OOMKilled` một cách ngây thơ sẽ đổ lỗi cho bộ nhớ trong khi bộ nhớ chẳng liên quan gì đến sự cố lần này.
2. **OOM ở cấp host so với cấp container.** Nếu `HostConfig.Memory` bằng `0` (không cấu hình giới hạn cho container), chính *máy host* mới là bên hết RAM—khuyên người dùng "tăng giới hạn bộ nhớ cho container" trong trường hợp này là hoàn toàn sai lầm.

Lệnh `composeOomCommand` của Nitrobase chỉ kiểm tra các label và trạng thái của container (không bao giờ đụng tới biến môi trường hay secret) và in ra **đồng hồ của chính máy host trước tiên**:

```text
now<TAB>1795694400
api<TAB>true<TAB>536870912<TAB>2026-11-26T12:00:05.123456789Z
```

Sau đó `parseOomKills` áp dụng ba bộ lọc:

- So sánh `State.FinishedAt` với `now - withinSeconds` bằng **đồng hồ của chính máy host**, loại bỏ sự lệch giờ giữa control plane và VPS đồng thời bỏ qua các vụ OOM kill cũ xảy ra từ trước khi quá trình deploy bắt đầu.
- Bỏ qua mọi lần kill mà `HostConfig.Memory <= 0` để các gợi ý về giới hạn container chỉ hiển thị khi chính giới hạn container là nguyên nhân gây ra kill.
- Kết hợp kiểm tra OOM với các mẫu nhận diện lỗi từ log đã được mã hóa (`FailureHints`) mà không bao giờ sao chép log thô của container (vốn có thể chứa secret) vào luồng sự kiện của job.

## Những gì mà kiểm tra độ sẵn sàng khi deploy vẫn chưa thể chứng minh

Độ ổn định của container và một HTTP probe thành công chỉ xác nhận rằng các tiến trình của bạn đã khởi động sạch sẽ và phản hồi được request mà không bị crash trong khoảng thời gian chờ. Chúng không thể phát hiện các lỗi rò rỉ bộ nhớ âm ỉ gây OOM ba tiếng sau đó, tình trạng deadlock ở background worker không có healthcheck, hay các lỗi dữ liệu tinh vi ở tầng ứng dụng. Những vấn đề đó thuộc về giám sát liên tục và kiểm thử ở cấp độ ứng dụng.

## Checklist của tôi để đảm bảo độ sẵn sàng đáng tin cậy khi deploy Compose

- Không bao giờ coi mã thoát `0` của `docker compose up -d` hay một lần poll `docker inspect` duy nhất là "đã sẵn sàng"
- Yêu cầu một khoảng thời gian ổn định qua nhiều mẫu (`running` / `healthy`, không có lần restart mới nào) trước khi kết luận thành công
- Tách biệt các lần retry chờ dependency lúc khởi động khỏi các crash loop sau khởi động để những lần khởi động đầu tiên bình thường không bị đánh lỗi oan
- Xử lý riêng các container migration chạy một lần (`exited(0)`) và yêu cầu hai mẫu liên tiếp trước khi kết luận lỗi với các trạng thái thoát khác 0
- Lấy mẫu lại trạng thái container *sau khi* đã chạy xong các HTTP probe
- Lọc `State.OOMKilled` theo `State.FinishedAt` dựa trên đồng hồ của chính máy host và xác minh `HostConfig.Memory > 0` trước khi quy trách nhiệm cho giới hạn bộ nhớ của container

Mã thoát `0` chỉ có nghĩa là Docker đã tiếp nhận yêu cầu của bạn. Việc theo dõi độ ổn định, số lần restart, chuỗi trạng thái health và mốc thời gian OOM theo thời gian mới thực sự cho bạn biết ứng dụng có vượt qua được quá trình khởi động hay không.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
