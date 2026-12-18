---
title: "Giám sát VPS không cần agent chỉ với một lệnh SSH (và 5 cái bẫy của /proc trên Linux)"
description: "Khi bạn giám sát các VPS từ xa qua SSH mà không cài đặt agent daemon tùy chỉnh, phiên bản đầu tiên..."
publishedAt: "2026-12-07"
author: "nitrobase"
category: "engineering"
tags:
  - "linux"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Foi6w6yx2omu6grhd4sf9.png"
featured: false
draft: false
---

Khi bạn giám sát các VPS từ xa qua SSH mà không cài đặt một agent daemon tùy chỉnh, phiên bản đầu tiên hầu như luôn trông giống một vòng lặp các lệnh shell: một lệnh gọi SSH cho `top`, một cho `free`, một cho `df`, một cho `docker ps`, và một cho `docker stats`.

Cách đó chạy ổn trên một server đang rảnh rỗi. Nhưng trên cả một dàn server với chu kỳ polling dày đặc, việc mở 6 đến 8 kênh thực thi SSH cho mỗi tick sẽ làm tăng độ trễ, đốt CPU ở cả hai phía, và biến các lỗi cục bộ thành bài toán xử lý timeout đầy rối rắm.

Trong **Nitrobase** (`src/server/services/monitoring/commands.ts` và `parsers.ts`), mỗi tick giám sát chỉ chạy **duy nhất một lệnh SSH cho mỗi server**—thu thập số liệu `/proc`, dung lượng ổ đĩa, trạng thái health của container, cờ OOM, trạng thái mạng proxy và mức sử dụng tài nguyên trực tiếp của container chỉ trong một round-trip, mà không cần cài agent hay kéo các secret của container qua mạng.

Dưới đây là cách bộ ghép kênh một lệnh này hoạt động, cùng năm cái bẫy tinh vi của Linux và Docker có thể âm thầm làm sai lệch số liệu nếu bạn parse một cách ngây thơ.

## 1. Ghép các collector vào một SSH round-trip duy nhất

`combineCollectorCommands()` bọc mỗi collector trong một subshell cô lập riêng, đứng trước là một dấu phân cách có cấu trúc (`@@nitrobase-collector <id>`):

```sh
printf '\n@@nitrobase-collector %s\n' server
(
  printf '\n@@nitrobase-section %s\n' stat; head -n 1 /proc/stat
  printf '\n@@nitrobase-section %s\n' loadavg; cat /proc/loadavg
  printf '\n@@nitrobase-section %s\n' meminfo; cat /proc/meminfo
  printf '\n@@nitrobase-section %s\n' netdev; cat /proc/net/dev
  printf '\n@@nitrobase-section %s\n' uptime; cat /proc/uptime
  printf '\n@@nitrobase-section %s\n' df; df -kPT
) 2>/dev/null

printf '\n@@nitrobase-collector %s\n' containers
(
  command -v docker >/dev/null 2>&1 || exit 0
  ids=$(docker ps -aq --no-trunc)
  [ -n "$ids" ] || exit 0
  printf '\n@@nitrobase-section %s\n' inspect; docker inspect --format '...' $ids
  printf '\n@@nitrobase-section %s\n' stats; docker stats --no-stream --no-trunc --format '{{json .}}'
) 2>/dev/null
```

Hai chi tiết nhỏ giúp cơ chế này vận hành bền bỉ trên production:

- **Cô lập bằng subshell `( ... ) 2>/dev/null`:** Nếu Docker chưa được cài trên một VPS mới (`command -v docker || exit 0`), hoặc không có container nào (`[ -n "$ids" ] || exit 0`), thì chỉ riêng subshell đó thoát—các chỉ số `/proc` của máy chủ vẫn được trả về nguyên vẹn trong cùng một phản hồi SSH.
- **Parse marker hai tầng (`splitCollectorOutput` + `splitSections`):** Mọi parser đều là hàm thuần (pure) và được viết theo hướng phòng thủ—các dòng không nhận diện được sẽ bị bỏ qua và các trường bị thiếu trở thành `null` thay vì ném lỗi làm rơi mất cả tick.

## 2. Năm cái bẫy của Linux `/proc`, `df` và Docker dễ đánh lừa các parser đơn giản

Đọc trực tiếp từ `/proc` sạch sẽ hơn nhiều so với việc scrape output phụ thuộc locale của `top` hay `free`, nhưng các bộ đếm thô của kernel cũng ẩn chứa nhiều góc khuất:

### Bẫy 1: Đếm trùng jiffies CPU `guest` trong `/proc/stat`

Dòng `cpu ` đầu tiên của `/proc/stat` có tới 10 trường số:

```text
user  nice  system  idle  iowait  irq  softirq  steal  [guest  guest_nice]
```

Nếu bạn cộng tất cả 10 trường để tính `total`, tỷ lệ phần trăm CPU sẽ bị sai trên các máy chủ ảo hóa—bởi vì Linux **đã tính gộp `guest` và `guest_nice` vào bên trong `user` và `nice` rồi**.

`parseCpuStat()` cắt chính xác 8 cột đầu tiên (`fields.slice(0, 8)`) và tính `idle = fields[3] + (fields[4] ?? 0)` (`idle + iowait`). Giữa hai tick, `cpuPercent()` cũng kiểm tra để tránh trường hợp bộ đếm bị reset sau khi reboot (`if (total <= 0 || idle < 0) return null`).

### Bẫy 2: Dùng `MemFree` thay vì `MemAvailable`

Linux tận dụng triệt để phần RAM trống cho page cache và buffers. Nếu tính `MemTotal - MemFree`, một server hoàn toàn khỏe mạnh trông sẽ như đang ngốn tới 95% RAM.

`parseMeminfo()` tính `MemTotal - MemAvailable` (khớp với cách tính của `free` hiện đại), và chỉ fallback về `MemFree + Buffers + Cached` nếu không có `MemAvailable` trên các kernel cũ.

### Bẫy 3: Đếm trùng lưu lượng mạng Docker trong `/proc/net/dev`

Mỗi gói tin đi vào container đều đi qua card mạng của host (`eth0`/`ens3`) **và** một Docker bridge (`docker0`/`br-*`) **và** một cặp interface `veth*`. Nếu cộng tổng mọi interface trong `/proc/net/dev`, băng thông báo cáo sẽ cao gấp 2 đến 3 lần băng thông thực tế của server.

`parseNetDev()` lọc bỏ `ignorePrefixes` (loopback `lo`, các Docker bridge và interface `veth*`) trước khi cộng `rx` (cột 0) và `tx` (cột 8), đồng thời `rate()` trả về `null` nếu bộ đếm bị tràn vòng (wrap) hoặc reset (`delta < 0`).

### Bẫy 4: Rác từ bind-mount và overlay trong `df`

Trên một Docker host, `df -kPT` trả về cả các pseudo filesystem (`tmpfs`, `overlay`, `squashfs`), các mount của container, và chính thiết bị khối gốc (root block device) được bind-mount dưới nhiều đường dẫn khác nhau (như `/etc/hosts` hoặc các volume của container).

`parseDf()` loại bỏ các pseudo filesystem cũng như các tiền tố mount bị bỏ qua (`isReportedMount()`), và khử trùng lặp những filesystem nền giống hệt nhau—chỉ giữ lại **đường dẫn mount ngắn nhất** (ví dụ `/`) để một ổ đĩa bị đầy không bắn ra năm cảnh báo trùng lặp.

### Bẫy 5: Làm rò rỉ secret của container qua `docker inspect`

Việc chạy lệnh `docker inspect $ids` thông thường sẽ trả về toàn bộ cấu hình JSON của mọi container—bao gồm cả `.Config.Env` chứa toàn bộ mật khẩu database, API key và JWT secret trên server—trong mỗi tick giám sát.

Thay vào đó, `INSPECT_FORMAT` **chỉ** yêu cầu các trường vận hành phân tách bằng dấu tab:

```text
{{.Name}}  <app-label>  <service-label>  {{.State.Status}}  {{.State.Health.Status}}
{{.RestartCount}}  <compose-project>  {{.State.OOMKilled}}  {{.State.ExitCode}}
```

Các biến môi trường và secret của container thậm chí không bao giờ rời khỏi VPS từ xa trong suốt quá trình giám sát.

## Checklist của tôi cho việc giám sát qua SSH không cần agent

- [ ] Gom toàn bộ collector của host và container vào một lệnh SSH duy nhất cho mỗi server mỗi tick bằng các subshell `( ... )` và marker có cấu trúc
- [ ] Cắt `/proc/stat` về 8 cột đầu tiên để không đếm trùng thời gian `guest` / `guest_nice`
- [ ] Dùng `MemAvailable` (không dùng `MemFree`) từ `/proc/meminfo` và bảo vệ mọi độ chênh lệch (delta) của bộ đếm trước trường hợp giá trị âm do tràn vòng/reboot
- [ ] Loại trừ `lo`, các Docker bridge và `veth*` trong `/proc/net/dev`, đồng thời khử trùng lặp các thiết bị bind-mount trong `df -kPT` về đường dẫn mount ngắn nhất của chúng
- [ ] Dùng allowlist tường minh cho `docker inspect --format` để các secret trong `.Config.Env` không bao giờ đi qua đường truyền giám sát

Bạn không cần phải cài một monitoring agent nặng nề lên mọi VPS chỉ để lấy số liệu CPU, bộ nhớ, ổ đĩa, mạng và trạng thái container đáng tin cậy—bạn chỉ cần một lệnh SSH có cấu trúc tốt cùng các parser tôn trọng đúng cách Linux thực sự báo cáo các bộ đếm của mình.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
