---
title: "Vì sao cho phép người dùng dán docker-compose.yml tương đương trao quyền root trên VPS (và 7 kỹ thuật thoát ly mà Nitrobase chặn đứng)"
description: "Mọi nền tảng PaaS self-hosted rồi cũng sẽ thêm trình hướng dẫn \"dán docker-compose.yml của riêng bạn\"—và với AI..."
publishedAt: "2026-12-17"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmffh0l0hkjvzldbj0s5e.png"
featured: false
draft: false
---

Mọi nền tảng PaaS self-hosted rồi cũng sẽ bổ sung trình hướng dẫn "dán `docker-compose.yml` của riêng bạn"—và khi các AI coding agent tạo file Compose ngay tức thì, ngày càng có nhiều lập trình viên triển khai các file Compose YAML không đáng tin cậy hoặc chỉ tin cậy một phần lên các VPS dùng chung hơn bao giờ hết.

Vấn đề nằm ở chỗ: **chạy `docker compose up` trên một file YAML chưa được kiểm tra hợp lệ tương đương với việc trao thẳng quyền root trên máy chủ.**

Phần lớn các trình kiểm tra đơn giản chỉ chặn `privileged: true` và `/var/run/docker.sock` rồi coi như xong việc. Cách làm đó để ngỏ ít nhất **bảy** lỗ hổng thoát ly thực sự.

Trong **Nitrobase**, các file Compose mẫu và không đáng tin cậy đều đi qua [`src/server/services/templates/compose-policy.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/compose-policy.ts) và [`custom-compose.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/custom-compose.ts) theo **hai lượt kiểm tra**: một lần trên mô hình đã chuyển đổi (`raw`), và lần thứ hai trên đầu ra của `docker compose config` (`resolved`) ngay trước khi chạy `docker compose up`.

Dưới đây là 7 kỹ thuật thoát ly tinh vi mà cổng kiểm tra chính sách hai lượt này bắt được.

---

## 1. Khóa hợp nhất `<<` trong YAML và kỹ thuật luồn lách `${ENV}`

Nếu bạn kiểm tra hợp lệ file Compose YAML *trước khi* Docker nội suy biến và mở rộng các khóa hợp nhất YAML, kẻ tấn công có thể luồn một cấu hình bị cấm vượt qua bộ phân tích của bạn:

- Đặt `privileged: ${PRIV}` hoặc `volumes: ["${HOST_DIR}:/mnt"]` trong YAML, sau đó định nghĩa `PRIV=true` hoặc `HOST_DIR=/var/run/docker.sock` trong `.env`.
- Để lại các khóa hợp nhất YAML (`<<`) trong cây cấu trúc để `docker compose` áp dụng lại sau đó.

Nitrobase phân tích YAML với `{ merge: true, maxAliasCount: 100 }`, từ chối rõ ràng mọi khóa `<<` còn sót lại (`assertNoMergeKeys()`), cấm nội suy `${...}` trên các trường vô hướng nhạy cảm về bảo mật (`scalar()` + `hasInterpolation()`), và chạy lại `assertSafeCompose()` trên kết quả `docker compose config` (`resolved`) để không có gì thay đổi giữa bước kiểm tra và bước thực thi.

---

## 2. Bind mount từ máy chủ ẩn bên trong `volumes.<name>.driver_opts.device`

Chỉ kiểm tra `services.*.volumes` xem có `/etc` hay `/var/run/docker.sock` là chưa đủ. Compose còn cho phép một named volume ở cấp cao nhất gắn (bind) trực tiếp tới một đường dẫn bất kỳ trên máy chủ thông qua `driver_opts`:

```yaml
volumes:
  sneaky:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /etc/nitrobase
```

`assertSafeCompose()` kiểm tra mọi đường dẫn `volumes.<key>.driver_opts.device` ở cấp cao nhất bằng chính các quy tắc kiểm tra đường dẫn máy chủ áp dụng cho bind mount của service.

---

## 3. Mount chính thư mục ứng dụng (hoặc thư mục cha của nó) để đánh cắp secret

Ngay cả khi bạn giới hạn bind mount chỉ được phép dùng "các đường dẫn nằm trong thư mục ứng dụng", việc cho phép container mount chính `appRoot`—hoặc thư mục cha như `/etc/nitrobase` hay `/`—sẽ trao cho container toàn bộ `.env`, `custom.env`, `database-links.env`, `docker-compose.yml`, cùng các tệp đánh dấu quyền sở hữu của bảng điều khiển.

Nitrobase áp đặt hai bất biến đường dẫn nghiêm ngặt trong `compose-policy.ts`:

```ts
export const RESERVED_APP_ENTRIES = new Set([
  ".env",
  "custom.env",
  "database-links.env",
  "service-env",
  "docker-compose.yml",
  hiddenFileName("instance"),
  hiddenFileName("networks"),
]);
```

- `assertBindableInApp()` từ chối việc mount chính `appRoot` hoặc bất kỳ đường dẫn nào có phân đoạn đầu tiên nằm trong `RESERVED_APP_ENTRIES`.
- `assertNotAboveApp()` từ chối `/` hoặc bất kỳ thư mục tổ tiên nào chứa `appRoot`—**ngay cả khi** danh sách cho phép (allowlist) của template cố tình cho phép điều đó.

---

## 4. `privileged: true` ẩn bên trong các hook `post_start` / `pre_stop`

Docker Compose hiện đại hỗ trợ các lifecycle hook (`post_start` và `pre_stop`) mang cờ `privileged` riêng—tách biệt hoàn toàn với `service.privileged`.

```ts
for (const hook of [...listOf(svc.post_start), ...listOf(svc.pre_stop)]) {
  if (isObj(hook) && isTruthy(hook.privileged)) {
    fail("COMPOSE_PRIVILEGED_HOOK", { service: name });
  }
}
```

Nitrobase cũng sử dụng `isTruthy()` khớp với ngữ nghĩa của YAML 1.1 / Compose (`yes`, `on`, `1`, `"true"`) thay vì chỉ kiểm tra `=== true` của JavaScript.

---

## 5. Thoát ly trong lúc build: `build.ssh`, `build.entitlements`, `build.privileged`, và `additional_contexts`

Một file Compose độc hại thậm chí không cần container phải khởi chạy—nó có thể thoát ly ngay trong quá trình `docker compose build`:

- `build.ssh` chuyển tiếp socket của SSH agent trên máy chủ vào bên trong container build.
- `build.entitlements` và `build.privileged` cấp các quyền BuildKit nâng cao.
- `build.context: https://...` tải về build context từ xa.
- `build.dockerfile` hoặc `build.additional_contexts` có thể trỏ ra ngoài `appRoot` (ví dụ: `../../etc`).

`checkBuild()` chặn `build.ssh`, `build.entitlements`, `build.privileged`, các context dạng URL từ xa, `build.network` khác `default`/`none`, cùng bất kỳ đường dẫn `dockerfile` hoặc `additional_contexts` nào thoát ra ngoài `appRoot`.

---

## 6. Chiếm quyền namespace và volume từ các container lân cận

Ngay cả khi không mount từ máy chủ, Compose vẫn cho phép một service gắn vào namespace hoặc volume của container khác thông qua `container:<name>`:

- `pid`, `ipc`, `uts`, `userns_mode`, `cgroup`, và `network_mode` đều được kiểm tra bởi `namespaceTarget()` để một service không thể tham gia vào `host` hoặc một `container:<id>` bên ngoài ứng dụng của chính nó.
- `volumes_from` từ chối thẳng các tham chiếu `container:` và bất kỳ tên service nào không được khai báo trong cùng file Compose đó.
- `extends.file` bị từ chối để file Compose không thể kéo vào các file YAML tùy ý từ hệ thống tệp trên máy chủ.

---

## 7. Giả mạo control-plane: label dành riêng và network dùng chung

Trong một hệ thống PaaS đa ứng dụng, các Docker label và network *chính là* control-plane:

- **Giả mạo label:** Nếu một service không đáng tin cậy tự đặt các label sở hữu `routed`, `app`, hoặc `instance` của bảng điều khiển, hệ thống giám sát hoặc Traefik có thể định tuyến lưu lượng tới nó hoặc gán nhầm quyền sở hữu. `assertSafeCompose()` từ chối mọi tiền tố label dành riêng và xác minh chính xác các giá trị `app`, `instance`, và `routed` trên từng service, đồng thời loại bỏ các label dành riêng của bảng điều khiển khỏi các network cấp cao nhất.
- **Luồn lách network:** Các network proxy dùng chung và network liên kết cơ sở dữ liệu (`nitrobase_link_*`) được giữ riêng và bị từ chối trong Compose YAML—ngay cả khi có trong allowlist. Nitrobase chỉ gắn container vào các network dùng chung *sau khi* đã chạy `up` thông qua `docker network connect`, ngăn không cho Compose đăng ký các bí danh DNS service giả mạo trên các network dùng chung.
- **`ports` không giới hạn:** Chỉ những cổng được phê duyệt rõ ràng trong `publishedPorts` mới vượt qua `checkPorts()` (với tùy chọn chỉ ràng buộc loopback `127.0.0.1` để truy cập qua SSH tunnel).

---

## Tổng kết

Việc cô lập (sandbox) `docker-compose.yml` do người dùng cung cấp là bài toán gồm hai lớp:

1. **Kiểm tra hai lần (`raw` + `docker compose config`):** Không bao giờ chỉ tin tưởng file YAML trước bước nội suy.
2. **Từ chối theo mặc định trên toàn bộ bề mặt Compose:** Bao phủ `driver_opts.device`, các đường dẫn tổ tiên phía trên `appRoot`, các lifecycle hook (`post_start`/`pre_stop`), các trường `build.*`, các đích namespace/volume `container:`, và các label/network thuộc control-plane.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
