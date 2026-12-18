---
title: "Cách một Docker Control Plane tự nâng cấp mà không chết giữa lúc khởi động lại"
description: "Nếu bạn xây dựng một control plane self-hosted chạy bên trong Docker, sớm muộn người dùng cũng sẽ yêu cầu..."
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fepqaitinzihiuc2flqip.png"
featured: false
draft: false
---

Nếu bạn xây dựng một control plane self-hosted chạy bên trong Docker, sớm muộn gì người dùng cũng sẽ yêu cầu một nút "Upgrade Panel" chỉ với một cú click.

Cách làm ngây thơ thoạt nhìn rất hấp dẫn: chạy `docker compose pull && docker compose up -d panel` ngay từ bên trong container của panel.

Ngay khoảnh khắc Docker dừng container `panel` cũ để tạo lại nó trên image mới, **tiến trình đang chạy quá trình nâng cấp sẽ bị kill ngay giữa chừng.** Không còn ai sống sót để kiểm tra xem phiên bản mới có thực sự khởi động được hay không, không ai có thể rollback nếu một migration bị lỗi, và job nâng cấp trong cơ sở dữ liệu của bạn sẽ bị đóng băng ở trạng thái `running` mãi mãi.

Đây chính là nghịch lý khởi tạo (bootstrap paradox) đằng sau cơ chế **tự nâng cấp control-plane** trong Nitrobase (`services/upgrade/state-machine.ts` và `services/upgrade/updater-script.ts`).

Nitrobase mới chỉ ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Thay vì gắn thêm một daemon chạy thường trực riêng biệt chỉ để cập nhật panel, Nitrobase tách gọn vòng đời nâng cấp qua hai tiến trình: bản thân panel thực hiện mọi bước chuẩn bị có thể hoàn tác, sau đó bàn giao việc hoán đổi container mang tính phá hủy cho một **updater container** chạy tách biệt (detached), tồn tại ngắn hạn nhưng sống lâu hơn quá trình khởi động lại.

## 1. Tách state machine qua ranh giới khởi động lại

Quá trình nâng cấp được mô hình hóa thành một finite state machine chặt chẽ với mười giai đoạn và một bảng chuyển trạng thái hợp lệ tường minh (`transitions` trong `state-machine.ts`):

```text
Panel owns:    preflight -> backup -> pull -> handoff
                                                 |
                                                 v  (detached docker run -d)
Updater owns:                             switching -> health -> succeeded
                                               |          |
                                               +----------+--> rolling_back -> rolled_back | failed
```

Việc tách quyền sở hữu dọc theo ranh giới `handoff` mang lại hai đảm bảo lớn:

1. **Không có gì thay đổi trước `handoff`.** Nếu `preflight`, bước `backup` cơ sở dữ liệu, hoặc `docker pull` thất bại, quá trình nâng cấp kết thúc gọn gàng bên trong panel trước khi `.env` hay bất kỳ container đang chạy nào bị đụng tới.
2. **Mọi chuyển đổi trạng thái chỉ đi theo một chiều tiến.** Updater in các marker có cấu trúc (`@@nitrobase-upgrade <phase>`) ra stdout. Khi bất kỳ panel nào còn sống phát lại log (`replayPhases`), các marker sai thứ tự hoặc bị trùng lặp sẽ bị bỏ qua—một marker không bao giờ có thể đẩy quá trình nâng cấp lùi lại hoặc vượt qua một pha kết thúc (`succeeded`, `rolled_back`, `failed`).

## 2. Bàn giao cho một updater container chạy tách biệt—không nội suy chuỗi shell

Khi panel đi tới `handoff`, trước tiên nó chạy `updaterClearCommand` để đảm bảo không có updater container nào từ lần trước vẫn đang chạy (từ chối nếu có một container đang hoạt động, hoặc xóa container đã hoàn tất nếu có).

Sau đó nó khởi chạy một helper container chạy tách biệt (`updaterRunCommand`) với:

- Mount Docker socket của host (`-v /var/run/docker.sock:/var/run/docker.sock`)
- Mount thư mục cài đặt của panel tại đúng đường dẫn giống hệt trên host (`-v <dir>:<dir> -w <dir>`) để các đường dẫn tương đối của Compose phân giải giống nhau
- Hai container label: `upgrade=<deploymentId>` và `instance=<instanceId>`
- **Không nội suy chuỗi vào shell script:** `UPDATER_SCRIPT` là một shell script tĩnh, hằng số. Mọi tham số đã được xác thực (`SB_TARGET`, `SB_PREVIOUS`, `SB_DIR`, `SB_PROJECT`, `SB_SERVICE`, `SB_CONTAINER`, `COMPOSE_FILE`) chỉ được truyền dưới dạng biến môi trường `-e KEY=VAL` sau khi đã kiểm tra hợp lệ bằng regex (`IMAGE_TAG`, `SAFE_NAME`, `HOST_PATH`).

Một chi tiết tinh tế của Docker: tại thời điểm khởi chạy, panel biết container *ID* của chính nó, nhưng `docker compose up -d` sẽ tạo lại panel với một **container ID mới** dưới cùng một container *name*. Vì vậy `updaterRunCommand` truyền `SB_CONTAINER=<containerName>` để updater có thể tiếp tục inspect container vừa được tạo lại sau khi hoán đổi.

## 3. Chỉnh sửa `.env` nguyên tử (atomic), `--pull never` và rollback ngoại tuyến

Bên trong `UPDATER_SCRIPT`, mọi bước đều được thiết kế để thất bại an toàn ngay cả khi registry hoặc mạng bị mất giữa chừng khi nâng cấp:

1. **Từ chối khi chưa đủ điều kiện tiên quyết (`exit 2`):** Trước khi thay đổi bất cứ thứ gì, updater kiểm tra xem `.env` có tồn tại không và `docker image inspect "$SB_IMAGE_REPO:$SB_TARGET"` có thành công ở local hay không. Nếu không, nó thoát với mã `UPDATER_EXIT.refused (2)`—chưa có gì bị chạm tới.
2. **Ghi lại `.env` một cách nguyên tử:** Nó sao chép `.env` sang `.env.before-upgrade` (`cp -p`), chỉnh sửa một tệp tạm `.env.upgrade-tmp`, đặt `chmod 600`, và thay thế `.env` một cách nguyên tử bằng `mv -f`.
3. **Chuyển đổi ngoại tuyến (`--pull never`):** Nó chạy:
   ```sh
   docker compose --project-directory "$SB_DIR" --project-name "$SB_PROJECT" \
     up -d --no-deps --pull never "$SB_SERVICE"
   ```
   Việc dùng `--no-deps` tránh khởi động lại các service không liên quan, và `--pull never` đảm bảo cả quá trình nâng cấp lẫn rollback sau đó không bao giờ bị chặn bởi một registry bên ngoài.
4. **Xác minh image + health:** `wait_healthy` kiểm tra định kỳ `docker inspect` cho đến khi **cả** `{{.Config.Image}}` bằng `$SB_IMAGE_REPO:$SB_TARGET` **và** `State.Status/Health` bằng `running/healthy` (đủ thời gian cho các database migration ở entrypoint hoàn tất).
5. **Tự động rollback:** Nếu `compose up` thất bại hoặc health check bị quá thời gian (timeout), updater xuất phần cuối của `docker logs` từ container panel đang lỗi, ghi lại `.env` về `SB_PREVIOUS`, chạy `compose up -d --no-deps --pull never`, và đợi container cũ báo trạng thái `running/healthy` trở lại.

## 4. Cách panel *mới* (hoặc *được khôi phục*) tiếp nhận kết quả nâng cấp đã hoàn tất

Lưu ý rằng `updaterRunCommand` cố ý bỏ qua cờ `--rm`.

Khi updater hoàn tất, container đã dừng của nó vẫn được giữ lại đủ lâu để bất kỳ panel nào đang hoạt động lúc đó—phiên bản mới nếu thành công, phiên bản được khôi phục nếu rollback, hoặc phiên bản ban đầu nếu `handoff` bị từ chối—có thể kiểm tra nó thông qua `updaterStateCommand` (trạng thái từ `docker inspect`, mã thoát và label `upgrade`):

| Mã thoát của updater | Pha được phát lại cuối cùng | Kết quả ánh xạ (`outcomeOfUpdater`) | Ý nghĩa |
|---|---|---|---|
| `0` | `succeeded` | `succeeded` | Image panel mới đang chạy và healthy |
| `10` | `rolled_back` | `rolled_back` | Chuyển đổi hoặc kiểm tra health thất bại; image trước đó đã healthy trở lại |
| `2` | không phải `switching` | `rolled_back` | Điều kiện tiên quyết bị từ chối trước khi có bất kỳ thay đổi nào; phiên bản cũ vẫn đang chạy |
| `11` (hoặc khác) | bất kỳ | `failed` | Rollback thất bại hoặc gặp sự cố bất ngờ; `.env.before-upgrade` vẫn còn trên đĩa để khôi phục thủ công |

Panel còn sống sẽ phát lại các marker `@@nitrobase-upgrade <phase>` từ `docker logs`, nối toàn bộ output của updater vào job triển khai, chốt trạng thái cuối cùng của job, rồi xóa container updater đã dừng.

## Điều mà thiết kế này không thể giải quyết một cách thần kỳ

Một cơ chế rollback container tự động chỉ khôi phục lại image trước đó và tệp `.env`, **chứ không** khôi phục một database schema migration mang tính phá hủy. Nếu một bản phát hành mới xóa một cột hoặc thay đổi cấu trúc bảng theo cách mà bản binary cũ không thể đọc được, chỉ riêng việc rollback image là không đủ—đó là lý do vì sao `backup` chạy như một giai đoạn bắt buộc *trước* `pull` và `handoff`, để người vận hành vẫn luôn có một bản snapshot trước khi nâng cấp trên đĩa.

## Danh sách kiểm tra của tôi để tự nâng cấp một service chạy trên Docker

- Không bao giờ chạy `docker compose up` lên chính container của mình từ bên trong cùng tiến trình đó
- Giữ tất cả các bước có thể hoàn tác (`preflight`, `backup`, `pull`) trong ứng dụng chính; chỉ bàn giao phần hoán đổi + kiểm tra health + rollback cho một helper container chạy tách biệt
- Truyền tham số cho updater thông qua các biến môi trường đã được xác thực, không nội suy chuỗi shell
- Dùng `--pull never` cho cả bước chuyển đổi và rollback để việc khôi phục không bao giờ phụ thuộc vào uptime của registry
- Giữ lại container updater đã thoát (không dùng `--rm`) kèm các marker giai đoạn có cấu trúc và các mã thoát riêng biệt để ứng dụng mới khởi động có thể tiếp nhận log và trạng thái cuối cùng của nó

Tự nâng cấp sẽ không còn đáng sợ ngay khoảnh khắc tiến trình thực hiện việc hoán đổi không còn là tiến trình bị thay thế nữa.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
