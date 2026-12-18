---
title: "Những gì tôi học được khi cho phép người dùng dán docker-compose.yml vào một PaaS"
description: "Hỗ trợ Docker Compose tùy chỉnh thoạt nghe có vẻ đơn giản khi tôi mới nghĩ đến nó: cho phép người dùng dán một..."
publishedAt: "2026-11-12"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "selfhosted"
  - "devops"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ftrofaslqzhflg25uk97q.png"
featured: false
draft: false
---

Hỗ trợ Docker Compose tùy chỉnh thoạt nghe có vẻ đơn giản khi tôi mới nghĩ đến nó:

1. cho phép người dùng dán file `docker-compose.yml`;
2. lưu file đó trên VPS;
3. chạy `docker compose up -d`;
4. ăn mừng. 🎉

Vấn đề là một file Compose không chỉ đơn thuần là danh sách các container.

Nó có thể mount hệ thống tệp của host, tham gia vào host network, truy cập các thiết bị, thêm các Linux capability, dùng lại network của ứng dụng khác, publish các port tùy ý, hoặc mount Docker socket—điều này về cơ bản tương đương với quyền kiểm soát toàn bộ Docker host.

Vì vậy, luồng xử lý thực tế không thể là thế này:

```text
Compose file ──────────────────────────► Docker daemon
```

Nó cần một ranh giới kiểm soát ở giữa:

```text
Compose file
     │
     ▼
┌──────────────────────────────┐
│ Parse → Normalize → Inspect  │
│ Transform → Resolve → Check  │
└──────────────────────────────┘
     │                    │
     │ accepted           └────► refused with a reason
     ▼
Docker daemon
```

Đây chính là bài toán đằng sau **chính sách an toàn Compose (Compose safety policy)** trong Nitrobase.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Chính sách này không phải là một sandbox cho container và cũng không biến các image tùy ý trở nên đáng tin cậy. Nhiệm vụ cụ thể hơn của nó là ngăn một file Compose được dán vào hoặc lấy từ upstream âm thầm vượt qua các ranh giới hạ tầng mà Nitrobase có trách nhiệm bảo vệ.

## File trông có vẻ vô hại

Hãy xem xét ứng dụng đơn giản hóa sau đây:

```yaml
services:
  web:
    image: example/app:latest
    ports:
      - "8080:8080"
    volumes:
      - ./data:/app/data
```

Nó có một service, một port công khai và một thư mục dữ liệu cục bộ. Không có gì đáng ngạc nhiên ở đây.

Bây giờ hãy so sánh nó với file này:

```yaml
services:
  web:
    image: example/app:latest
    privileged: true
    network_mode: host
    volumes:
      - /:/host
      - /var/run/docker.sock:/var/run/docker.sock
```

Cả hai file đều là Compose hợp lệ. Nhưng hệ quả của chúng lại hoàn toàn khác nhau.

Service thứ hai có thể nhìn thấy hệ thống tệp của host, giao tiếp trực tiếp với Docker, thoát khỏi cơ chế tách biệt mạng thông thường và chạy với đặc quyền nâng cao. Nếu một nền tảng coi cả hai file đều là đầu vào bình thường như nhau, nền tảng đó đã giao phó toàn bộ bảo mật của máy chủ cho bất kỳ file Compose nào vô tình được dán vào.

## Quy tắc nền tảng của tôi: Compose tùy chỉnh không có ngoại lệ

Nitrobase hỗ trợ hai nguồn file Compose chính:

- các template ứng dụng được bảo trì sẵn;
- file tùy chỉnh do chủ sở hữu máy chủ dán vào.

Các template được bảo trì sẵn đôi khi có thể cần một quyền hạn nâng cao. Khi điều đó xảy ra, quyền hạn này phải được khai báo tường minh trong template, kèm theo lý do, hiển thị dưới dạng cảnh báo và được xác nhận trước khi triển khai.

Compose tùy chỉnh thì khác. Nó không có bất kỳ allowlist ẩn nào.

Phần cấu hình bảo mật vẫn được giữ trống, do đó các quyền và cấu hình sau đây sẽ bị từ chối:

| Khả năng trong Compose | Lý do cần kiểm soát chặt chẽ |
|---|---|
| `privileged: true` | Loại bỏ phần lớn ranh giới cô lập của container |
| Mount Docker socket | Trao cho container quyền kiểm soát Docker daemon |
| `network_mode: host` | Bỏ qua mạng cô lập riêng của ứng dụng |
| Host PID/IPC/UTS namespaces | Làm lộ trạng thái tiến trình hoặc namespace ở cấp độ host |
| `cap_add` và `devices` | Thêm kernel capability hoặc quyền truy cập trực tiếp vào thiết bị |
| Đường dẫn host bên ngoài thư mục ứng dụng | Cho phép một ứng dụng đọc hoặc sửa đổi dữ liệu host không liên quan |
| External network và volume | Có thể vượt qua ranh giới sở hữu giữa các ứng dụng |

Sự khắt khe này là có chủ đích. Một PaaS không thể cam kết sự tách biệt giữa các ứng dụng trong khi lại âm thầm chấp nhận những cấu hình phá bỏ chính sự tách biệt đó.

## Các port được publish sẽ được chuyển đổi, không sao chép nguyên xi

Một file Compose được dán vào có thể chứa:

```yaml
ports:
  - "8080:8080"
```

Nitrobase loại bỏ các port được publish thông thường khỏi file Compose được tạo cho ứng dụng. Lưu lượng HTTP được định tuyến qua Traefik bằng service và container port đã chọn trong quá trình thiết lập.

```text
Internet
   │
   ▼
Traefik :443
   │  route: app.example.com
   ▼
web:8080 on a private Docker network
```

Điều này giúp tránh việc cấp cho mỗi ứng dụng một điểm truy cập công khai không liên quan bên cạnh tuyến domain được quản lý.

Khi một ứng dụng thực sự cần một raw TCP port—ví dụ như kết nối cơ sở dữ liệu—port đó phải được khai báo và bật một cách tường minh. Khi đó Nitrobase sẽ kiểm tra các port dành riêng (reserved ports), các port đã được ứng dụng khác sử dụng và các port đang lắng nghe trên máy chủ.

Sự phân biệt này rất hữu ích:

```text
“The Compose file contains a port”
                 ≠
“That port should be exposed on the public host”
```

## Đường dẫn tương đối phải nằm gọn trong phạm vi ứng dụng

Các bind mount tương đối rất tiện lợi:

```yaml
volumes:
  - ./config:/app/config:ro
  - ./data:/app/data
```

Nitrobase ghim các đường dẫn này bên trong thư mục riêng của ứng dụng. Bất kỳ đường dẫn nào thoát ra ngoài bằng `..` đều bị từ chối.

```yaml
# refused
volumes:
  - ../../another-app/data:/app/data
```

Quá trình kiểm tra cũng cần xem xét đến symlink. Một đường dẫn có thể trông như nằm trong thư mục ứng dụng trong khi một symlink trên host lại trỏ đến một nơi khác.

Đó là lý do Nitrobase kiểm tra chính sách này hai lần:

1. đối chiếu với mô hình Compose nguồn trước khi triển khai;
2. đối chiếu với mô hình `docker compose config --format json` đã được phân giải đầy đủ, sau đó xác minh các nguồn bind trên máy chủ.

```text
./data ──► /opt/apps/my-app/data          ✅
./data ──► symlink ──► /etc               ❌
```

Chỉ kiểm tra văn bản thôi là chưa đủ khi đường dẫn cuối cùng phụ thuộc vào hệ thống tệp đích.

## Các label dành riêng không thuộc quyền sở hữu của ứng dụng

Việc định tuyến của Traefik phụ thuộc vào các Docker label. Nếu các ứng dụng tùy chỉnh có thể định nghĩa chính những label dành riêng mà Nitrobase đang sử dụng, chúng có thể can thiệp vào việc định tuyến dành cho ứng dụng khác.

Vì lý do đó, các label thuộc các namespace dành riêng như `traefik.*` và `com.docker.*` sẽ bị loại bỏ. Nitrobase tự tạo cấu hình định tuyến riêng từ các domain được định nghĩa trong bảng điều khiển.

```yaml
labels:
  # removed from custom Compose
  - traefik.http.routers.catch-all.rule=HostRegexp(`{host:.+}`)
```

Ứng dụng vẫn kiểm soát các label riêng của chính nó. Nhưng nó không kiểm soát tầng định tuyến (routing plane) của nền tảng.

## Vì sao chỉ kiểm tra YAML một lần là chưa đủ

Compose hỗ trợ nội suy biến môi trường (environment interpolation), nhiều dạng biểu diễn cho cùng một thiết lập, và một bước phân giải làm thay đổi cấu trúc của tài liệu.

Ví dụ:

```yaml
volumes:
  - ${DATA_PATH}:/app/data
```

Mức độ an toàn của mount đó phụ thuộc vào giá trị của `DATA_PATH`, chứ không phải đoạn văn bản hiển thị bên cạnh `volumes`.

Do đó, một bước kiểm tra đáng tin cậy cần xem xét cả ý định ban đầu lẫn kết quả cuối cùng:

```text
Raw YAML
   │
   ├─► reject unsafe fields and interpolation locations
   │
   ▼
Resolved Compose model
   │
   ├─► verify the final networks, mounts, namespaces and ports
   │
   ▼
Host filesystem checks
```

Nitrobase chạy lại chính sách này tại thời điểm triển khai trên mô hình JSON đã được Docker Compose phân giải. Lượt kiểm tra thứ hai không hề dư thừa; nó bắt được những điều mà biểu diễn ban đầu có thể chưa thể hiện rõ ràng.

## Chính sách này cũng thực hiện một số điều chỉnh vận hành nhỏ

An toàn không chỉ là chặn các đặc quyền nguy hiểm.

Nếu một service chạy dài hạn không có restart policy, Nitrobase sẽ tự động thêm vào để container khởi động lại sau khi VPS reboot. Một service migration hoặc khởi tạo chạy một lần phải khai báo tường minh:

```yaml
restart: "no"
```

Nếu không, một init container vốn chỉ định chạy một lần có thể bị khởi động lại liên tục.

Bản xem trước triển khai (deploy preview) sẽ báo cáo các thay đổi như port bị gỡ bỏ, label dành riêng bị xóa hoặc restart policy được thêm vào. Tôi muốn những thay đổi này được hiển thị rõ ràng thay vì âm thầm viết lại hạ tầng của người dùng.

## Những gì chính sách này không thể đảm bảo

Ranh giới này rất quan trọng, nhưng nó vẫn có những giới hạn.

Một file Compose được chấp nhận vẫn có thể triển khai:

- một image chứa lỗ hổng phần mềm;
- một ứng dụng tự làm rò rỉ các secret của chính nó;
- một cơ sở dữ liệu được cấu hình với mật khẩu yếu;
- một service tiêu tốn quá nhiều CPU;
- một image có entrypoint tải xuống và thực thi mã không đáng tin cậy.

Chính sách này kiểm soát cách các container tương tác với host và nền tảng. Nó không chứng minh rằng phần mềm bên trong các container đó là an toàn.

```text
Compose policy protects the infrastructure boundary.
Image trust protects the software supply chain.
Application security protects the data and users.
```

Đó là các lớp bảo vệ liên quan đến nhau, không phải những cam kết có thể thay thế cho nhau.

## Danh sách kiểm tra của tôi trước khi chấp nhận Compose tùy chỉnh

Khi rà soát lại luồng xử lý này, đây là những câu hỏi tôi luôn tự đặt ra:

- Service có thể mount Docker socket không?
- Một đường dẫn bind có thể thoát ra khỏi thư mục ứng dụng không?
- Nó có thể tham gia vào mạng của host hoặc mạng của một ứng dụng khác không?
- Nó có thể publish một port mà không có quyết định tường minh không?
- Nó có thể ghi đè các label định tuyến của nền tảng không?
- Cơ chế nội suy (interpolation) có thể che giấu giá trị cuối cùng của một trường nhạy cảm về bảo mật không?
- Mô hình Compose đã phân giải có được kiểm tra lại trước khi thực thi không?
- Các thay đổi chuyển đổi tự động có được hiển thị cho người dùng không?

Danh sách kiểm tra này kém thú vị hơn một nút triển khai chỉ với một cú nhấp chuột, nhưng chính nó là thứ giúp nút bấm đó trở nên khả thi.

## Vấn đề mà tính năng này đang cố gắng giải quyết

Hỗ trợ Compose tùy chỉnh rất giá trị vì nó cho phép mọi người mang vào những ứng dụng chưa có sẵn dưới dạng template. Nhưng sự linh hoạt mà không có ranh giới sẽ biến chiếc VPS thành một root shell dùng chung được viết dưới dạng YAML.

Chính sách của Nitrobase cố gắng giữ vững cả hai vế:

```text
Bring your own application     ✅
Bring arbitrary host control   ❌
```

Nó vẫn là một phần của Nitrobase Beta. Compose có bề mặt tính năng rất rộng, Docker không ngừng phát triển, và những file thực tế khác thường sẽ tiếp tục làm lộ ra các trường hợp cần thông báo lỗi rõ ràng hơn hoặc bổ sung thêm các bước kiểm tra.

Tuy nhiên, nguyên tắc cốt lõi khó có thể thay đổi:

> Một nền tảng triển khai cần phải hiểu rõ hạ tầng mà nó sắp thực thi—chứ không chỉ đơn thuần chuyển giao nó cho Docker và hy vọng mọi thứ sẽ ổn.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
