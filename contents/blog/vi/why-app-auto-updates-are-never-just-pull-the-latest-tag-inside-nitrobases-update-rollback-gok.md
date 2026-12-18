---
title: "Vì sao tự động cập nhật ứng dụng không bao giờ chỉ là 'Pull tag mới nhất': Bên trong chính sách cập nhật & rollback của Nitrobase"
description: "Mọi nền tảng self-hosted rồi cũng sẽ nhận được cùng một yêu cầu tính năng: \"Bạn có thể thêm tính năng tự động cập nhật..."
publishedAt: "2026-12-13"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "docker"
  - "architecture"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fuoxbespc2q7g8yqgqvc8.png"
featured: false
draft: false
---

Mọi nền tảng self-hosted rồi cũng sẽ nhận được cùng một yêu cầu tính năng: *"Bạn có thể thêm tính năng tự động cập nhật cho các ứng dụng của tôi không?"*

Phiên bản ngây thơ chỉ gói gọn trong mười dòng shell: theo dõi một registry hoặc nhánh Git, pull tag mới nhất, chạy `docker compose up -d`, và nếu health check thất bại thì redeploy lại tag trước đó.

Trong môi trường production, vòng lặp đơn giản hóa đó sẽ thất bại theo bốn kịch bản hoàn toàn có thể đoán trước:

1. **Các bản phát hành bị gỡ (yanked) gây hạ cấp âm thầm:** Nếu bản phát hành mới nhất bị gỡ khỏi upstream (`v1.4.2` bị thu hồi, khiến `v1.4.1` trở thành bản đứng đầu danh sách), phép so sánh `latest !== current` sẽ âm thầm *hạ cấp* một ứng dụng đang chạy `v1.4.2`.
2. **Các commit trên nhánh hoặc tag không phân tích được tự động áp dụng breaking change:** Việc coi một commit mới trên nhánh `main` hoặc một tag không theo chuẩn semver giống như một bản phát hành patch sẽ vô tình đẩy các thay đổi phá vỡ tương thích (breaking changes) vào lúc nửa đêm.
3. **Các database engine nhảy vọt qua các phiên bản major không tương thích:** Việc pull `postgres:17` đè lên thư mục dữ liệu của `postgres:16` sẽ làm lỗi khi khởi động trừ khi thực sự tồn tại lộ trình nâng cấp tại chỗ (in-place upgrade).
4. **Rollback bằng cách redeploy image cũ làm hỏng dữ liệu đã migrate:** Nếu `v2.0` đã chạy một schema migration không thể đảo ngược trước khi health check thất bại, việc redeploy `v1.9` lên cơ sở dữ liệu đã được migrate chỉ khiến mọi thứ tệ hơn chứ không hề khá hơn.

Trong **Nitrobase**, toàn bộ engine phát hiện ứng viên cập nhật và ra quyết định rollback nằm gọn trong hai module TypeScript thuần túy, đã được unit-test kỹ lưỡng: `src/server/services/app-updates/candidates.ts` và `src/server/services/app-updates/policy.ts`.

Dưới đây là cách các quy tắc đó giữ cho việc tự động cập nhật luôn an toàn, nhàm chán đúng nghĩa và có thể khôi phục được.

## 1. Phát hiện ứng viên cập nhật: chỉ đề xuất những gì thực sự mới hơn và được phép

Dù một ứng dụng đến từ template, một database engine độc lập, hay một Git repository, `candidates.ts` đều chuẩn hóa mọi bước kiểm tra thành một cấu trúc `UpdateCandidate` thống nhất—và áp đặt các cơ chế bảo vệ chỉ cho phép tiến (forward-only) một cách nghiêm ngặt:

- **Bảo vệ trước bản phát hành bị gỡ & chống hạ cấp (`newerTemplateVersion`):** Nitrobase không bao giờ kiểm tra `latest !== current` một cách mù quáng. Đối với các tag semver, `updateKind(current, latest.ref)` phải trả về một hướng nâng cấp tiến hợp lệ (`patch`, `minor`, `major`); nếu cả hai bên đều không phải semver, cả hai phải chứa chữ số và `compareVersionNames(latest.ref, current) > 0`. Nếu bản phát hành đứng đầu danh sách cũ hơn phiên bản đang chạy, Nitrobase sẽ **không đề xuất gì cả**.
- **Danh sách đích cập nhật được cho phép (`isTemplateTarget`):** Ngay cả khi cập nhật thủ công, `target` được yêu cầu vẫn phải tồn tại trong danh sách `versions` đã lưu cache của template và phải thực sự mới hơn `current`—ngăn chặn việc một request lén lút đưa vào một Git ref tùy ý hoặc cố tình hạ cấp thông qua endpoint cập nhật.
- **Giới hạn nâng cấp cơ sở dữ liệu tại chỗ (`newerDatabaseVersion`):** Cơ sở dữ liệu không tự ý chọn tag cao nhất trên toàn bộ Docker Hub; chúng sắp xếp `upgradeTargets(engine, currentTag)` để chỉ chọn tag mới nhất mà registry của engine đó cho phép nâng cấp tại chỗ một cách tường minh.
- **Các Git commit (`newerCommit` & `commitUrlTemplate`):** Theo dõi chính xác mã commit SHA 40 ký tự (`branch@sha12`), đồng thời `commitUrlTemplate()` sẽ từ chối các SSH URL hoặc HTTPS URL có nhúng thông tin xác thực `username`/`password` trước khi tạo liên kết tới release note.

## 2. Các cổng kiểm soát chính sách (Policy gates): `notify`, `patch`, `minor`—và không bao giờ là `major` hay `commit`

Nitrobase chủ đích giới hạn `APP_UPDATE_POLICIES` chỉ gồm ba chế độ: `"notify"` (mặc định), `"patch"`, và `"minor"`.

```ts
export function autoUpdateAllowed(
  policy: AppUpdatePolicy,
  kind: AppUpdateKind | null,
): boolean {
  if (policy === "notify" || !kind) return false;
  if (kind === "patch") return true;
  return policy === "minor" && kind === "minor";
}
```

Hãy chú ý những gì `autoUpdateAllowed()` **không bao giờ** tự động áp dụng:

- **Các bản phát hành `major`:** Các thay đổi phá vỡ tương thích (breaking changes) luôn đòi hỏi sự phê duyệt rõ ràng từ con người.
- **Các bản cập nhật `commit`:** Các commit mới trên nhánh đang theo dõi hoặc template dựa trên commit không bao giờ được tự động triển khai khi không có người giám sát.
- **Các quy chuẩn phiên bản `unknown`:** Nếu một tag phiên bản không thể phân tích theo chuẩn semver (ngay cả khi nó xếp hạng cao hơn về mặt giá trị số), Nitrobase sẽ lùi về chế độ chỉ thông báo (notify-only).

Các bản cập nhật tự động cũng chỉ chạy nghiêm ngặt trong khung thời gian bảo trì (maintenance window) do người dùng cấu hình (`windowOpen(start, now, minutes)`).

## 3. Quyết định rollback: vì sao `redeploy` có thể tệ hơn `manual`

Khi một bản cập nhật thất bại, hành động khôi phục phù hợp phụ thuộc vào **hai** yếu tố: liệu ứng dụng đang chạy đã thực sự bị tác động hay chưa, và liệu bản cập nhật của stack có thực hiện migrate dữ liệu không thể đảo ngược hay không (`mode`: `"redeploy"` | `"restore"` | `"manual"`).

`decideRollback()` mô hình hóa tường minh cả bốn kịch bản kết quả:

| `appTouched` | `mode` | `backupTaken` | Quyết định (`RollbackDecision`) | Lý do |
|---|---|---|---|---|
| `false` | bất kỳ | bất kỳ | `{ action: "none" }` | Quá trình build hoặc kiểm tra tiền điều kiện thất bại trước khi tệp/container bị thay đổi; ứng dụng cũ vẫn đang chạy |
| `true` | `"manual"` | bất kỳ | `{ action: "manual", reason: "mode" }` | Template/engine ủy quyền việc khôi phục cho người vận hành |
| `true` | `"redeploy"` | bất kỳ | `{ action: "redeploy" }` | An toàn để áp dụng lại tệp, biến môi trường (env) và image của phiên bản trước |
| `true` | `"restore"` | `true` | `{ action: "restore" }` | Phiên bản mới có thể đã migrate dữ liệu không thể đảo ngược; khôi phục bản sao lưu trước khi cập nhật |
| `true` | `"restore"` | `false` | `{ action: "manual", reason: "no_backup" }` | **Không bao giờ lùi về `redeploy`:** khởi chạy mã cũ trên dữ liệu đã migrate có thể làm hỏng dữ liệu |

Hàng cuối cùng đó (`{ action: "manual", reason: "no_backup" }`) là bất biến an toàn quan trọng nhất trong tệp này. Khi chế độ cập nhật khai báo có các migration không thể đảo ngược (`restore`) và không có bản sao lưu trước cập nhật nào tồn tại cho tác vụ đó, việc lùi về `redeploy` bị nghiêm cấm—con người phải trực tiếp kiểm tra trạng thái thay vì để hệ thống tự động khiến tình trạng hỏng dữ liệu trở nên nghiêm trọng hơn.

Đối với thao tác rollback thủ công, `downgradeRisk()` thể hiện sự phân biệt tương tự trên giao diện người dùng (UI): trả về `"irreversible"` khi rollback một ứng dụng ở chế độ `restore`, so với `"downgrade"` cho các lần rollback phiên bản thông thường.

## Danh sách kiểm tra khi xây dựng tính năng tự động cập nhật ứng dụng self-hosted

- So sánh phiên bản theo hướng tiến (so sánh semver hoặc nhận biết giá trị số) để một bản phát hành bị gỡ ở upstream không bao giờ kích hoạt việc hạ cấp âm thầm
- Xác thực đích cập nhật thủ công đối chiếu với danh sách phiên bản được liệt kê từ nguồn thay vì chấp nhận các ref tùy ý
- Giới hạn tự động cập nhật chỉ áp dụng cho `patch` / `minor` trong một khung thời gian bảo trì tường minh—không bao giờ tự động áp dụng `major`, `commit` nhánh thô, hoặc các tag `unknown`
- Phân biệt rõ lỗi trước khi chuyển đổi (`appTouched: false` -> `none`) với lỗi sau khi chuyển đổi
- Không bao giờ lùi về `redeploy` khi một bản cập nhật ở chế độ `restore` thất bại mà không có bản sao lưu trước cập nhật; hãy chuyển sang `manual`

Tự động cập nhật một ứng dụng rất dễ khi mọi thứ đều thành công. Việc tách biệt phát hiện ứng viên, cổng kiểm soát chính sách và các quyết định rollback an toàn cho dữ liệu thành các quy tắc thuần túy, dễ kiểm thử mới là thứ giữ cho hệ thống an toàn khi bản cập nhật gặp sự cố.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
