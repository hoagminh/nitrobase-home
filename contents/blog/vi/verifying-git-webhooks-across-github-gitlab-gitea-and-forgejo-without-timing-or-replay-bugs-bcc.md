---
title: "Xác thực Git Webhook trên GitHub, GitLab, Gitea và Forgejo không lỗi timing hay replay"
description: "Hỗ trợ \"push to deploy\" trên nhiều nền tảng lưu trữ Git nghe có vẻ như một tính năng làm gọn trong cuối tuần: mở endpoint POST..."
publishedAt: "2026-12-03"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "git"
  - "devops"
  - "typescript"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fa5nvu14j6ilj3bekqu7q.png"
featured: false
draft: false
---

Hỗ trợ "push to deploy" trên nhiều nền tảng lưu trữ Git nghe có vẻ như một tính năng làm gọn trong cuối tuần: mở `POST /api/webhooks/:id`, kiểm tra signature header, parse JSON body rồi kích hoạt build.

Nhưng rồi các trường hợp biên bắt đầu chất đống:

- Gitea và Forgejo gửi kèm header `X-GitHub-Event` bên cạnh các header riêng của chúng — nên nếu kiểm tra GitHub trước thì việc xác thực chữ ký cho Gitea sẽ hỏng ngay.
- GitLab hoàn toàn không ký payload bằng HMAC; nó gửi thẳng shared secret thô qua `X-Gitlab-Token`, khiến phép so sánh `===` hay kiểm tra độ dài thông thường làm rò rỉ byte và độ dài của secret qua độ trễ phản hồi (timing).
- Trả về `401` ngay lập tức khi webhook ID không tồn tại sẽ cho phép kẻ tấn công dò tìm các URL hook hợp lệ dựa trên thời gian phản hồi.
- Các lần gửi lại (retry) từ nhà cung cấp hoặc payload bị chặn bắt có thể kích hoạt build trùng lặp nếu không kiểm tra delivery ID và timestamp đúng cách.

Đây chính là thiết kế đằng sau cơ chế **xác thực Git push webhook** trong Nitrobase (`services/git/webhooks.ts` và `features/git/webhook.server.ts`).

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Pipeline webhook của nó không thay thế cho một WAF hay API gateway hoàn chỉnh, và được giữ gọn nhẹ một cách có chủ đích cho một control plane tự host (self-hosted). Mục tiêu của nó hẹp hơn: xác thực gọn gàng các sự kiện push từ GitHub, GitLab, Gitea, Forgejo và các script CI tùy chỉnh mà không bị rò rỉ timing, lỗi replay hay bão build.

## 1. Thứ tự khớp nhà cung cấp rất quan trọng (Gitea gửi các header `X-GitHub-*`)

Mỗi nền tảng Git ký và định dạng push webhook hơi khác nhau một chút:

| Nhà cung cấp | Header nhận diện | Cơ chế xác thực | Header ID chống replay |
|---|---|---|---|
| **Gitea / Forgejo** | `X-Gitea-Event` hoặc `X-Forgejo-Event` | HMAC-SHA256 dạng hex thô của body (`X-Forgejo-Signature` / `X-Gitea-Signature`) | `X-Forgejo-Delivery` / `X-Gitea-Delivery` |
| **GitLab** | `X-Gitlab-Event` | Shared secret dạng thô (`X-Gitlab-Token`) | `X-Gitlab-Event-UUID` / `Idempotency-Key` |
| **GitHub** | `X-GitHub-Event` (và *không phải* Gitea/Forgejo) | `sha256=<hex>` HMAC-SHA256 của body (`X-Hub-Signature-256`) | `X-GitHub-Delivery` |
| **Generic HMAC (CI/scripts)** | `X-Nitrobase-Signature` | `sha256=<hex>` = `HMAC-SHA256(secret, "<timestamp>.<body>")` + cửa sổ timestamp | `X-Nitrobase-Delivery` |

Vì Gitea và Forgejo đính kèm `X-GitHub-Event` để tương thích ngược, Nitrobase đánh giá các nhà cung cấp theo thứ tự độ đặc hiệu nghiêm ngặt (`[gitea, gitlab, github, generic]`) và loại trừ tường minh các header của Gitea/Forgejo bên trong `github.matches`. Nếu không có thứ tự đó, một webhook Forgejo hợp lệ sẽ bị định tuyến nhầm sang trình xác thực của GitHub và bị từ chối vì chữ ký không có tiền tố `sha256=`.

## 2. So sánh thời gian hằng (constant-time) không rò rỉ độ dài

Hàm `crypto.timingSafeEqual(a, b)` của Node sẽ ném ra `RangeError` nếu hai buffer có độ dài khác nhau. Một cách xử lý phổ biến là:

```ts
if (a.length !== b.length) return false; // Leaks expected secret length!
return timingSafeEqual(Buffer.from(a), Buffer.from(b));
```

Với `X-Gitlab-Token` của GitLab (nơi bản thân header *chính là* shared secret) hoặc các signature header sai định dạng, việc return sớm khi lệch độ dài sẽ làm lộ thông tin về độ dài.

Hàm `safeEqual(a, b)` của Nitrobase băm **cả hai** chuỗi thành các digest SHA-256 cố định 32 byte trước khi so sánh:

```ts
export function safeEqual(a: string, b: string): boolean {
	const left = createHash("sha256").update(a, "utf8").digest();
	const right = createHash("sha256").update(b, "utf8").digest();
	return timingSafeEqual(left, right) && a.length === b.length;
}
```

Cả hai đầu vào luôn đi qua bước so sánh digest có độ dài cố định bất kể header của kẻ tấn công ngắn hay dài đến đâu.

## 3. Đóng lỗ hổng timing oracle trên các URL webhook không tồn tại

Ngay cả khi kiểm tra chữ ký theo thời gian hằng, một endpoint vẫn có thể làm lộ những webhook ID nào đang tồn tại nếu các URL không hợp lệ thoát sớm:

```text
POST /api/webhooks/<hookId>
        │
        ├── Rate limit: per-IP bucket (only when IP known) + per-hook bucket
        ├── Body cap: readBody(request, WEBHOOK_MAX_BODY_BYTES) -> 413 if oversized
        │
        ├── Unknown hookId OR unknown provider?
        │     ├─ Run dummy DB lookup (apps.id = NO_APP)
        │     ├─ Run dummy provider.verify() with randomBytes(32) secret
        │     └─ Return 401
        │
        └── Known hookId + bad signature?
              ├─ Fire rejected(...) log ASYNCHRONOUSLY (never await before response!)
              └─ Return identical 401
```

Ba chi tiết nhỏ giữ cho ranh giới này kín kẽ:

1. **Hook ID mờ đục (opaque):** `webhookId` là một token `base64url` ngẫu nhiên 24 byte (`32` ký tự), không bao giờ được suy xuất từ `app.id`, và các secret là 32 byte ngẫu nhiên được lưu trữ ở dạng mã hóa khi nghỉ (encrypted at rest).
2. **Khối lượng xử lý tương đương khi trượt:** Khi một `hookId` không tồn tại hoặc thiếu header nhà cung cấp được nhận diện, Nitrobase vẫn thực hiện một lần truy vấn cơ sở dữ liệu và một lần xác thực HMAC thực sự với một secret 32 byte ngẫu nhiên trước khi trả về `401`.
3. **Ghi log từ chối bất đồng bộ:** Khi một hook *thực sự* trượt bước xác thực chữ ký, việc ghi bản ghi từ chối chạy theo kiểu fire-and-forget (`void rejected(...)`) để một hook hợp lệ nhưng sai chữ ký phản hồi nhanh ngang với một hook không tồn tại.

Và hãy để ý chi tiết về bộ giới hạn tốc độ (rate limiter): Nitrobase theo dõi riêng hai bucket `byIp` và `byHook`, và nếu các header từ proxy không cung cấp IP của client (`ip === null`), nó **chỉ** áp dụng `byHook` — không bao giờ gộp chung mọi người gửi vào một bucket IP `"unknown"` dùng chung để tránh việc một caller gây nhiễu làm cạn hạn mức của tất cả mọi người.

## 4. Chống replay, sai lệch timestamp và gộp build (coalescing)

Vượt qua bước xác thực chữ ký chỉ chứng minh người gửi từng biết secret tại *một thời điểm nào đó*. Trước khi đưa một bản build Docker vào hàng đợi, `handleGitWebhook` kiểm tra thêm ba yếu tố nữa:

- **Dung sai timestamp đã ký (Generic HMAC):** Timestamp được nối trực tiếp vào buffer được ký (`"<timestamp>.<body>"`), và độ lệch (`Math.abs(now / 1000 - timestamp) > toleranceSeconds`) được kiểm tra *sau* khi xác thực chữ ký để các request không có chữ ký không thể dò thời gian của server.
- **Khử trùng lặp delivery hai lớp:** Mọi delivery ID đã xác thực đều được kiểm tra qua bộ nhớ đệm in-memory (`seenDelivery`) và được bảo chứng bằng một partial unique index trong Postgres trên `(app_id, provider, delivery_id) WHERE delivery_id IS NOT NULL`. Các delivery bị replay hoặc gửi lại sẽ trả về `202 { ok: true, status: "duplicate" }` mà không kích hoạt thêm bản build thứ hai.
- **Lọc nhánh/xóa nhánh và gộp build:** Các sự kiện không phải push, push tag (`!ref.startsWith("refs/heads/")`), xóa nhánh (`deleted: true` hoặc chuỗi SHA `after` gồm 40 số 0), và push lên các nhánh khác đều được ghi nhận là `ignored`. Khi nhiều lần push đến liên tiếp nhanh chóng cho nhánh đang theo dõi, `enqueueBuild` sẽ gộp chúng lại để các delivery đã bị thay thế không xếp chồng các bản build dư thừa.

## Những gì việc xác thực webhook vẫn chưa bảo vệ được

Việc xác thực chữ ký và delivery ID chỉ xác nhận rằng nền tảng Git đã gửi một payload push cụ thể đúng một lần. Chúng không xác minh chữ ký commit GPG, không ngăn được một tài khoản lập trình viên bị xâm nhập push mã độc lên nhánh đang theo dõi, và cũng không ngăn được việc thiếu header `X-GitHub-Delivery` trên các script tùy chỉnh bỏ qua `X-Nitrobase-Delivery` (dù Generic HMAC vẫn giới hạn replay thông qua cửa sổ timestamp đã ký).

## Checklist của tôi cho các endpoint Git push webhook

- Đọc các byte body thô (kèm giới hạn kích thước byte chặt chẽ) và xác thực HMAC trên buffer thô — không bao giờ dùng JSON đã serialize lại
- Kiểm tra các header của Gitea/Forgejo *trước* GitHub để các header tương thích không làm định tuyến sai bước xác thực
- So sánh secret và chữ ký theo thời gian hằng thông qua digest SHA-256 độ dài cố định để không bao giờ rò rỉ độ dài
- Thực hiện khối lượng công việc DB + HMAC tương đương trên các hook ID không tồn tại và ghi log từ chối bất đồng bộ để tránh timing oracle
- Không bao giờ fallback về một bucket rate-limit IP `"unknown"` dùng chung khi thiếu các header IP từ proxy
- Khử trùng lặp delivery ID từ nhà cung cấp trong Postgres (partial unique index) và gộp các lần push nhanh liên tiếp trước khi build

Phần lớn các lỗi webhook đều vô hình trên happy path. Xử lý trước các điểm dị biệt của header, so sánh thời gian hằng, cân bằng thời gian phản hồi và khử trùng lặp replay ngay từ đầu sẽ giúp push-to-deploy vận hành êm ái ngay cả khi mở ra internet công cộng.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
