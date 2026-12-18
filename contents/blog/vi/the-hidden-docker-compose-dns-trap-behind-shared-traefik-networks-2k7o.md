---
title: "Bẫy DNS ẩn của Docker Compose đằng sau các mạng Traefik dùng chung"
description: "Hầu hết mọi hướng dẫn self-host cho Traefik và Docker Compose đều dùng cùng một mô hình: tạo một..."
publishedAt: "2026-11-27"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "traefik"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fu2bd9ojgyiiawrmtuh9g.png"
featured: false
draft: false
---

Hầu hết mọi hướng dẫn self-host cho Traefik và Docker Compose đều dùng cùng một mô hình: tạo một mạng external `proxy`, rồi thêm nó vào file `docker-compose.yml` của mọi ứng dụng:

```yaml
services:
  kong:
    image: kong:2.8
    networks:
      - default
      - proxy
```

Cách này chạy mượt mà với ứng dụng đầu tiên của bạn. Thậm chí nó trông vẫn ổn với ứng dụng thứ hai—cho đến khi hai ứng dụng tách biệt trên cùng một VPS tình cờ dùng chung một tên service Compose như `kong`, `web`, `api`, `app`, hoặc `db`.

Điều mà hầu hết mọi người bỏ sót là **Docker Compose đăng ký tên service rút gọn làm một DNS alias trên *mọi* mạng được khai báo trong file Compose đó**—không chỉ trên mạng `default` riêng tư của ứng dụng, mà trên cả mạng `proxy` dùng chung nữa.

Nếu App A và App B đều có một service tên là `kong` gắn vào `proxy` thông qua `docker-compose.yml`, DNS tích hợp của Docker sẽ ánh xạ `kong` trên `proxy` tới *cả hai* container. Khi dashboard nội bộ của App A phân giải `http://kong:8000`, lưu lượng có thể rơi vào **container của App B** và gửi thẳng khóa `service_role` của App A tới nhầm gateway của ứng dụng khác.

Chúng tôi đã gặp đúng kiểu xung đột DNS xuyên ứng dụng (cross-app) này khi xây dựng **Nitrobase**—và để giải quyết nó, chúng tôi phải thay đổi cách các mạng dùng chung được gắn vào container trên mọi lệnh vòng đời của container.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Mô hình này không phải là network policy đầy đủ của Kubernetes hay cô lập ở tầng L7 service mesh. Mục tiêu của nó hẹp hơn và thực tế hơn cho một VPS đơn lẻ: đảm bảo các container dùng chung một mạng reverse-proxy hoặc mạng liên kết cơ sở dữ liệu không bao giờ có thể vô tình phân giải nhầm tên service của một ứng dụng khác.

## Tại sao `docker network connect` hoạt động khác với Compose

Traefik, hệ thống kiểm tra trạng thái (health probe) của Nitrobase và các liên kết cơ sở dữ liệu không bao giờ cần các tên service trần như `kong` hay `web` trên một mạng dùng chung—chúng định địa chỉ các container bằng **tên container** duy nhất của chúng (ví dụ: `myapp-kong`).

Khác với `docker compose`, khi chạy lệnh thuần:

```bash
docker network connect <shared-network> <container-name>
```

mà không kèm `--alias` thì **chỉ** đăng ký tên duy nhất của chính container đó và container ID rút gọn trên mạng đó. Không có bất kỳ tên service trần nào (`kong`, `db`, `web`) từng được đăng ký trên bridge dùng chung.

Vì vậy quy tắc của Nitrobase rất nghiêm ngặt: **các file `docker-compose.yml` được sinh ra không bao giờ khai báo mạng proxy dùng chung hay các mạng liên kết cơ sở dữ liệu.** Thay vào đó, Nitrobase ghi một file phụ trợ nhỏ trong thư mục ứng dụng (`.nitrobase-networks`, mỗi dòng là một cặp `<container>\t<network>`, và bị chặn không cho bind-mount vào bất kỳ container nào).

## Tránh race condition khi khởi động với `up --no-start` -> `attach` -> `up`

Cách khắc phục đơn giản dễ nghĩ ra nhất là:

1. Chạy `docker compose up -d`
2. Chạy `docker network connect` sau đó

Cách đó tạo ra một race condition ngay lúc khởi động. Một container cần mạng liên kết cơ sở dữ liệu ngay khi boot—hoặc cần Traefik kết nối được ngay từ giây thứ không—lại khởi chạy *trước khi* `docker network connect` kịp chạy.

Thay vào đó, mọi lệnh `compose up` trong Nitrobase (`composeLifecycleCommand`) chạy qua ba bước:

```text
1. docker compose up --no-start [--force-recreate ...]
        |   Creates/recreates containers without booting them yet
        |   (strips start-only flags: -d, --detach, --wait)
        v
2. attachNetworksScript (.nitrobase-networks)
        |   Verifies container name starts with "<folder>-"
        |   AND label nitrobase.app == <appId> (blocks name squatting)
        |   Skips already-attached pairs -> docker network connect <net> <container>
        v
3. docker compose up -d [without --force-recreate]
            Boots every container ALREADY attached to its shared networks
```

Hãy chú ý hai cơ chế bảo vệ tinh tế trong luồng đó:

- **`--force-recreate` bị loại bỏ trước Bước 3.** Nếu bạn truyền `--force-recreate` cho cả hai pha, Bước 3 sẽ lập tức tạo lại các container thêm một lần nữa—xóa sạch các gắn kết mạng bạn vừa áp dụng ở Bước 2!
- **Xác minh quyền sở hữu trước khi gắn mạng.** Trước khi chạy `docker network connect`, script kiểm tra xem tên container có bắt đầu bằng tiền tố `<folder>-` của ứng dụng *và* Docker label `nitrobase.app` của nó có khớp với app ID kỳ vọng hay không. Nếu một container khác chiếm giữ (squat) một cái tên dự đoán trước, bước gắn mạng sẽ thất bại thay vì âm thầm tham gia nhầm mạng.

Đối với `start` và `restart`, Nitrobase gắn mạng *trước khi* khởi chạy (các container đang dừng vẫn giữ nguyên các gắn kết mạng của chúng). Đối với `create`, nó gắn mạng ngay sau đó.

## Phát hiện và tự phục hồi các Compose alias ngoại lai

Điều gì xảy ra nếu một ứng dụng được triển khai trước khi quy tắc này tồn tại, hoặc ai đó chạy `docker compose up` thủ công với một mạng dùng chung được khai báo trong file YAML?

Tiến trình giám sát chạy nền của Nitrobase chỉ kiểm tra các container thuộc quyền sở hữu của panel instance hiện tại (`nitrobase.instance=<id>` và `nitrobase.app`) và đọc các alias của từng container trên mạng proxy. Bất kỳ alias nào khác với tên riêng của container và hex ID rút gọn đều được phân loại là **alias ngoại lai** (`foreignAliases`).

`planNetworkRepairs` sau đó xử lý hai trường hợp tự phục hồi:

| Tình trạng phát hiện | Hành động sửa chữa | Lệnh thực thi |
|---|---|---|
| Container đang ở trên mạng proxy với các Compose alias ngoại lai (`kong`, `<project>-<service>-1`, v.v.) | `realias` | `docker network disconnect` rồi ngay lập tức chạy `docker network connect` (kết nối lại trong chưa đầy một giây giúp loại bỏ toàn bộ các alias ngoại lai) |
| Container được định tuyến (`nitrobase.routed=true`) bị thiếu khỏi mạng proxy | `attach` | `docker network connect` |

Để ngăn vòng lặp ngắt kết nối/kết nối lại vô hạn nếu có thứ gì đó bên ngoài Nitrobase cứ liên tục gắn lại container cùng với các Compose alias, `guardNetworkRepairs` bổ sung một cơ chế **chống dao động (flap guard)**: nếu cùng một container yêu cầu cùng một hành động sửa chữa quá `maxAttempts` chu kỳ giám sát liên tiếp, Nitrobase sẽ ngừng kết nối lại nó ở mỗi chu kỳ và phát ra cảnh báo `network_flap` thay thế.

## Một cái bẫy bên lề với Docker `inspect` mà chúng tôi gặp phải

Khi xây dựng công cụ kiểm tra mạng, chúng tôi gặp phải một điểm kỳ quặc tinh vi đến bất ngờ của Docker CLI:

```text
{{.ID}}   <-- Go struct field name (stays on typed inspect result)
{{.Id}}   <-- JSON key name (fails typed lookup -> Docker falls back to raw JSON!)
```

Khi một template `docker inspect --format` dùng `.Id` thay vì `.ID`, Docker không thể đánh giá template theo Go struct và âm thầm chuyển sang đánh giá template trên raw JSON map. Trên các container *không có* healthcheck, JSON thô lược bỏ hoàn toàn `State.Health`—khiến `{{if .State.Health}}` bị lỗi và âm thầm loại bỏ container đó khỏi toàn bộ kết quả inspect. Tuân thủ chặt chẽ tên trường của Go struct (`.ID`, `.Name`, `.NetworkSettings.Networks`) giữ việc đánh giá đi đúng nhánh struct có kiểu dữ liệu rõ ràng và tránh bị thiếu dòng.

## Những gì việc loại bỏ Compose alias vẫn không cô lập được

Việc loại bỏ các alias tên service dùng chung giúp ngăn ngừa xung đột DNS xuyên ứng dụng ngoài ý muốn và chiếm đoạt hostname giữa các ứng dụng trên cùng mạng proxy. Nó **không** chặn lưu lượng TCP thô IP-to-IP giữa hai container cùng gắn vào một mạng bridge—nếu App A bị xâm nhập và chủ động quét subnet của bridge, nó vẫn có thể chạm tới port của container khác trên bridge đó trừ khi bạn áp dụng firewall tầng L3/cô lập mạng hoặc tách riêng host.

## Checklist của tôi cho các host chạy nhiều ứng dụng với Traefik + Docker Compose

- [ ] Không bao giờ khai báo một mạng `proxy` dùng chung bên trong các file `docker-compose.yml` của từng ứng dụng khi nhiều ứng dụng có thể trùng tên service (`web`, `api`, `app`, `kong`, `db`)
- [ ] Chỉ gắn các container cần định tuyến thông qua `docker network connect` (không dùng `--alias`) để chỉ có tên container duy nhất mới phân giải được trên mạng dùng chung
- [ ] Sử dụng `up --no-start` -> `attach` -> `up` (chỉ dùng `--force-recreate` ở pha 1) để các container khởi động khi mạng của chúng đã được kết nối sẵn
- [ ] Kiểm tra các container hiện có trên mạng proxy dùng chung của bạn (`docker inspect --format '{{.Name}} -> {{with index .NetworkSettings.Networks "proxy"}}{{join .Aliases ","}}{{end}}'`) để xem những tên service rút gọn nào đang xung đột ngay lúc này
- [ ] Bổ sung cơ chế flap guard nếu bạn chạy sửa chữa mạng tự động để sai lệch từ bên ngoài phát ra cảnh báo thay vì lặp vô tận

Các mạng Docker dùng chung có vẻ vô hại cho đến khi hai stack dùng chung từ `api` hoặc `kong`. Việc gắn container bên ngoài Compose chỉ tốn thêm vài dòng logic vòng đời nhưng loại bỏ hoàn toàn cả một lớp rò rỉ âm thầm xuyên ứng dụng.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
