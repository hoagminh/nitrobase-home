---
title: "Vì sao render lại file .env làm hỏng Production (và cách giữ lại, đóng băng và xoay vòng secret an toàn)"
description: "Tạo file .env trong lần deploy đầu tiên của một Docker Compose stack rất dễ. Bạn điền domain,..."
publishedAt: "2026-12-08"
author: "nitrobase"
category: "tutorial"
tags:
  - "devops"
  - "docker"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fm89nmtaljihazgkk0ym0.png"
featured: false
draft: false
---

Tạo file `.env` trong lần deploy đầu tiên của một Docker Compose stack rất dễ. Bạn điền domain, sinh vài mật khẩu ngẫu nhiên và JWT secret, ghi ra file `.env`, rồi chạy `docker compose up -d`.

Rắc rối bắt đầu từ lần deploy **thứ hai**—khi người dùng đổi domain, cập nhật template, sửa một biến trên UI, hoặc bấm "Đặt lại về mặc định":

- Nếu bạn render lại template từ đầu, bạn sẽ sinh lại `POSTGRES_PASSWORD` hoặc `JWT_SECRET` và lập tức làm hỏng database đang chạy cùng toàn bộ các session đã ký.
- Nếu bạn đóng băng toàn bộ biến một cách mù quáng sau lần deploy đầu tiên, việc đổi domain sẽ khiến `SITE_URL`, `API_URL` và `JWKS` trỏ mãi vào các giá trị cũ.
- Nếu người dùng chỉnh sửa một file `.env` đã bị che (`********`), một thao tác lưu thiếu kiểm soát có thể ghi đè secret thật bằng các dấu hoa thị nguyên văn—hoặc để một tab trình duyệt cũ ghi đè mất secret vừa mới được xoay vòng.

Đây là mô hình trạng thái đứng sau **`src/server/services/apps/env-state.ts`** trong **Nitrobase**. Thay vì coi `.env` như một tập hợp phẳng các chuỗi, Nitrobase tách từng biến theo các quy tắc vòng đời riêng biệt để mọi thao tác render lại, đổi domain, chỉnh sửa, đặt lại và xoay vòng secret đều vận hành nhất quán, dễ đoán.

## 1. Giữ lại các secret đã sinh—tính lại các giá trị dẫn xuất

Các biến trong template được chia làm hai loại cơ bản: **trình sinh ngẫu nhiên** và **giá trị dẫn xuất tất định**.

Trong `env-state.ts`, `GENERATORS` liệt kê mọi biểu thức tạo ra kết quả không thể tái tạo giống hệt:

```ts
const GENERATORS = new Set([
  "password", "base64", "hex", "uuid", "jwt",
  "bcrypt", "opaque_key", "signing_keys", "jwt_es256",
]);
```

Ở mỗi lần render tiếp theo, `carryOverValues()` **chỉ** giữ lại giá trị đã lưu trước đó khi biến thuộc loại được sinh ngẫu nhiên (hoặc bị đóng băng tường minh). Mọi thứ khác—như các URL tạo từ `${domain}` hoặc `${url}`, hay `jwks`—đều được tính toán lại một cách sạch sẽ.

Có hai chi tiết tinh tế ở đây giúp ngăn ngừa các lỗi thực tế:

- **`jwks` cố ý không nằm trong `GENERATORS`:** Vì tài liệu JWKS JSON được suy ra một cách tất định từ `signing_keys` (`JWT_KEYS`) đã được giữ lại, việc loại nó khỏi `GENERATORS` giúp nó giữ nguyên ổn định ở các lần deploy thông thường *và* tự động cập nhật ngay khoảnh khắc `JWT_KEYS` được xoay vòng.
- **Giá trị cũ rỗng không bao giờ được giữ lại (`previous[name] !== ""`):** Nếu một template gốc ban đầu để giá trị giữ chỗ rỗng và bản cập nhật template sau đó chuyển biến này sang dạng generator, chuỗi rỗng sẽ được coi là chưa thiết lập để secret mới được sinh ra khi nâng cấp.

## 2. Đóng băng các biến `initial_only` *sau* lần `compose up` đầu tiên

Nhiều Docker image (Postgres, Appwrite, Supabase) chỉ đọc một số biến môi trường **duy nhất một lần** trong quá trình khởi tạo thư mục dữ liệu rồi bỏ qua chúng mãi mãi về sau—ví dụ như email admin ban đầu suy ra từ `${domain}` hoặc mật khẩu lúc khởi tạo.

Nếu sau này người dùng đổi domain của ứng dụng và bạn tính lại biến `initial_only` đó trong `.env`, UI sẽ hiển thị một tài khoản đăng nhập admin không thực sự tồn tại trong database.

Nitrobase theo dõi `initialised` (danh sách tên các biến `initial_only` có mặt khi một lần deploy lần đầu chạy tới bước `compose up`):

- **Trước lần `compose up` đầu tiên (`initialised === null`):** `frozenInitialValues()` trả về tập rỗng, nhờ đó người dùng vẫn có thể tự do chỉnh sửa hoặc đổi domain trước khi ứng dụng khởi động.
- **Sau lần `compose up` đầu tiên:** `keepFrozenValues()` từ chối mọi thao tác sửa trực tiếp, xóa hoặc đặt lại đối với biến `initial_only` đã bị đóng băng (`ENV_INITIAL_ONLY`). Ngay cả khi một biến cha thay đổi và kích hoạt việc loại bỏ bắc cầu, `keepFrozenValues()` vẫn khôi phục giá trị đã đóng băng để file `.env` luôn khớp với những gì container đã dùng lúc khởi tạo.

## 3. Xoay vòng bắc cầu thông qua đồ thị phụ thuộc ngược

Đổi `JWT_SECRET` trong một stack như Supabase là vô nghĩa—hoặc thậm chí làm hỏng hoàn toàn phần xác thực—nếu `ANON_KEY` và `SERVICE_ROLE_KEY` vẫn giữ nguyên chữ ký cũ.

`dependentsOf()` phân tích mọi biểu thức trong template (`referencedVariables()`), dựng một đồ thị phụ thuộc ngược và duyệt bắc cầu bằng thuật toán BFS:

```text
JWT_SECRET (rotated)
  ├─> ANON_KEY (dropped -> re-signed on next render)
  └─> SERVICE_ROLE_KEY (dropped -> re-signed on next render)
```

`rotationDrops()` trả về `[name, ...dependentsOf(definitions, [name])]` sau khi đã lọc bỏ các giá trị `initial_only` đang bị đóng băng. Những key này bị xóa khỏi env đang lưu để ngay ở lần render kế tiếp, hệ thống sinh lại secret vừa xoay vòng và tính toán lại toàn bộ token phụ thuộc phía sau trong một lượt xử lý nguyên tử.

## 4. Chỉnh sửa an toàn với giá trị che, lưu theo delta và đặt lại không phá hủy

Có bốn cơ chế bảo vệ giúp người dùng an toàn khi chỉnh sửa `.env` từ UI hoặc API:

| Thao tác | Hàm | Quy tắc an toàn |
|---|---|---|
| **Dán hàng loạt `.env`** | `applyEnvEdit()` | `********` (`SECRET_MASK`) giữ nguyên secret đang lưu; bỏ qua một biến *template* sẽ giữ nguyên nó (không thể xóa các key bắt buộc của template); bỏ qua một biến *tùy chỉnh* sẽ xóa biến đó |
| **Trình chỉnh sửa UI có cấu trúc** | `applyEnvChanges()` | Chỉ gửi các delta `{ set, remove }`—các key không chạm tới không bao giờ bị gửi lại, ngăn một tab cũ ghi đè secret mới vừa xoay vòng; gửi `********` làm giá trị sẽ ném lỗi `ENV_VALUE_MASKED` |
| **Đặt lại về mặc định của template** | `applyEnvReset()` | Bỏ giá trị ghi đè trên một biến *được sinh ngẫu nhiên* sẽ giữ nguyên giá trị đang lưu (`keepStored`) thay vì âm thầm sinh lại mật khẩu mới—chỉ thao tác **Rotate** tường minh mới thay thế secret |
| **Biến môi trường secret phạm vi service** | `editServiceEnv()` | Từ chối mọi biến đã được định nghĩa trong block `environment:` của Compose thuộc service đó (`ENV_TEMPLATE_OWNED`), vì `environment:` trong Docker Compose âm thầm ghi đè `env_file` |

## Checklist của tôi để quản lý trạng thái `.env` qua các lần deploy

- Tách riêng các trình sinh không thể tái tạo khỏi các giá trị dẫn xuất tất định (`${domain}`, `jwks`) để khi render lại, các secret vẫn giữ ổn định trong khi cấu hình dẫn xuất được tính lại
- Theo dõi các biến `initial_only` và *chỉ* đóng băng chúng sau lần `compose up` thực tế đầu tiên, từ chối mọi chỉnh sửa mà container đang chạy sẽ bỏ qua
- Duyệt đồ thị phụ thuộc ngược khi chỉnh sửa và xoay vòng để các key dẫn xuất phía sau (như JWT) tự động được ký lại
- Gửi các delta `{ set, remove }` từ trình chỉnh sửa có cấu trúc thay vì toàn bộ nội dung `.env`, và không bao giờ để thao tác "Đặt lại giá trị ghi đè" âm thầm xoay vòng một secret đang chạy
- Từ chối các key trong `env_file` trùng với các mục trong `environment:` của Compose để người dùng không bao giờ bị bất ngờ bởi thứ tự ưu tiên ghi đè âm thầm

Viết một file `.env` lần đầu thì rất dễ. Xem nó như một đồ thị phụ thuộc định kiểu với các quy tắc giữ lại, đóng băng và xoay vòng mới là điều giúp bạn ghi lại nó đến lần thứ năm mươi mà vẫn an toàn.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
