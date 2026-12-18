---
title: "Mã hóa secret khi lưu trữ không đồng nghĩa với việc giữ chúng bí mật"
description: "Mọi nền tảng triển khai rồi cũng sẽ cần đến những thông tin nhạy cảm. Một SSH private key để kết nối tới..."
publishedAt: "2026-11-17"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "selfhosted"
  - "devops"
  - "secrets"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fcmvb9azp9mnfquss1wz1.png"
featured: false
draft: false
---

Mọi nền tảng triển khai rồi cũng sẽ cần đến những thông tin nhạy cảm.

Một SSH private key để kết nối tới máy chủ. Một mật khẩu database. Một bộ thông tin xác thực S3 để sao lưu. Một Git token. Một secret của ứng dụng cần được truyền vào làm biến môi trường bên trong container.

Tuyên bố bảo mật dễ dãi nhất thường là:

> “Mọi thứ đều được mã hóa.”

Câu nói đó nghe có vẻ yên tâm, nhưng nó lại bỏ qua những câu hỏi thực sự quan trọng:

- Giá trị nào có thể băm (hash) thay vì mã hóa?
- Giá trị nào bắt buộc phải khôi phục về dạng bản rõ (plaintext) để thực hiện chức năng của nó?
- Khóa mã hóa được lưu ở đâu?
- Ai được phép hiển thị (reveal) một giá trị?
- Việc hiển thị đó có để lại bản ghi kiểm toán (audit record) không?
- Liệu secret có thể bị rò rỉ qua build argument hay log không?
- Một khi bảng điều khiển (panel) bị xâm nhập, mã hóa sẽ không còn bảo vệ được điều gì?

Những câu hỏi này đã định hình cách tôi tiếp cận việc **xử lý secret trong Nitrobase**.

Nitrobase mới chỉ ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Tôi không xem nó là giải pháp thay thế cho một hệ thống quản lý secret chuyên dụng, việc gia cố bảo mật máy chủ (host hardening) hay một cuộc đánh giá bảo mật (security review). Mục tiêu thực tế hơn nhiều: hiểu rõ từng loại dữ liệu nhạy cảm mà một PaaS tự lưu trữ (self-hosted) xử lý và tránh đánh đồng tất cả chúng thành những chuỗi ký tự giống hệt nhau trong database.

## Bắt đầu từ thao tác mà hệ thống cần thực hiện

Trước khi chọn giữa băm và mã hóa, tôi tự hỏi Nitrobase cần làm gì với giá trị đó về sau.

```text
Does Nitrobase need the original value again?
                  │
          ┌───────┴───────┐
          │               │
         No              Yes
          │               │
          ▼               ▼
        Hash            Encrypt
```

Các ví dụ sẽ giúp sự khác biệt này rõ ràng hơn:

| Giá trị nhạy cảm | Có cần khôi phục giá trị gốc không? | Cách lưu trữ |
|---|---:|---|
| Mật khẩu người dùng | Không | Password hash |
| API token | Không | Token hash; raw token chỉ hiển thị một lần |
| Mã khôi phục 2FA | Không | Hash; mã chỉ dùng một lần |
| SSH private key | Có | Đã mã hóa |
| SSH passphrase | Có | Đã mã hóa |
| Secret của nơi lưu trữ sao lưu | Có | Đã mã hóa |
| Secret biến môi trường của ứng dụng | Có | Đã mã hóa |
| TOTP seed | Có | Đã mã hóa |

Nếu Nitrobase chỉ cần trả lời câu hỏi “giá trị được gửi lên có khớp không?”, việc lưu giữ bản gốc sẽ tạo thêm rủi ro không cần thiết.

Nếu Nitrobase sau này phải xác thực với một VPS hoặc tạo ra môi trường chạy (runtime environment) cho ứng dụng, thì hàm băm một chiều là không đủ. Giá trị gốc bắt buộc phải khôi phục được, nên mã hóa là điều bắt buộc.

Bảo mật bắt đầu từ việc không lưu trữ những gì hệ thống không cần đến.

## Secret có thể khôi phục luôn có thời điểm phải tồn tại ở dạng plaintext

Hãy xét một SSH private key.

Nitrobase lưu nó ở dạng đã mã hóa trong PostgreSQL. Khi một tác vụ (job) kết nối tới máy chủ, panel phải giải mã nó và truyền cho SSH client trong bộ nhớ.

```text
Encrypted database value
          │
          ▼
Decrypt inside the running panel
          │
          ▼
Use for one SSH operation
          │
          ▼
Do not return it to the browser or job log
```

Nguyên tắc tương tự cũng áp dụng cho các biến của ứng dụng:

```text
Encrypted app environment
          │
          ▼
Render deployment files
          │
          ▼
Transfer to the managed VPS
          │
          ▼
Container receives plaintext at runtime
```

Mã hóa khi lưu trữ (encryption at rest) bảo vệ dạng dữ liệu được lưu lại. Nó không thể giữ cho một giá trị ở trạng thái mã hóa trong khi phần mềm đang trực tiếp sử dụng chính giá trị đó làm mật khẩu hay API key.

Điều này rất quan trọng đối với mô hình mối đe dọa (threat model):

```text
Stolen database dump without ENCRYPTION_KEY     → encrypted values protected
Backup archive without ENCRYPTION_KEY           → archive unreadable
Read-only user without secret permission        → values hidden
Compromised running panel with key access        → secrets may be exposed
Root access to the managed application server   → runtime secrets may be exposed
```

Hai dòng cuối cùng chính là lý do vì sao “mã hóa khi lưu trữ” không bao giờ nên được xem là lớp bảo vệ toàn diện.

## Một khóa cài đặt bảo vệ nhiều nhóm secret khác nhau

Nitrobase dẫn xuất các khóa mã hóa từ `ENCRYPTION_KEY` của bản cài đặt và sử dụng cơ chế mã hóa có xác thực (authenticated encryption) cho các thông tin xác thực được lưu trữ.

Các cột được mã hóa bao gồm những giá trị như:

- SSH private key, mật khẩu và passphrase;
- giá trị biến môi trường của ứng dụng và tệp Compose tùy chỉnh;
- thông tin xác thực của database và kết nối liên kết;
- thông tin xác thực của nơi lưu trữ bản sao lưu;
- secret của kênh thông báo;
- token kết nối Git và các dịch vụ đám mây;
- TOTP seed;
- Cloudflare Tunnel connector token.

Hệ quả vận hành rất đơn giản:

```text
Nitrobase database + ENCRYPTION_KEY = usable control-plane state
Nitrobase database − ENCRYPTION_KEY = encrypted fields cannot be recovered
```

Trình cài đặt sẽ ghi các secret được tạo ra vào một tệp với quyền truy cập hạn chế và nhắc quản trị viên lưu giữ một bản sao bên ngoài máy chủ.

Bản sao lưu trữ bên ngoài đó không phải là tài liệu khôi phục có cũng được không có cũng xong. Nó là một phần của chính hệ thống mật mã.

## Khóa không nên nằm bên trong chính bản sao lưu mà nó mở khóa

Bản tự sao lưu (self-backup) của Nitrobase chứa database của panel, bao gồm cả các thông tin xác thực hạ tầng đã được mã hóa. Bản thân tệp lưu trữ (archive) đó cũng được mã hóa bằng khóa cài đặt.

Việc đặt `ENCRYPTION_KEY` vào bên trong tệp lưu trữ đó chẳng khác nào biến nó thành một tệp có thể tự giải mã. Ngược lại, việc chỉ giữ bản sao duy nhất ngay cạnh panel lại tạo ra lỗi ngược lại: bản sao lưu vẫn còn, nhưng không ai có thể mở được nó sau khi máy chủ chạy panel biến mất.

Do đó, bộ công cụ khôi phục gồm hai phần tách biệt:

```text
Off-site backup destination
└── nitrobase-backup.tar.gz.enc

Separate password manager / offline record
├── ENCRYPTION_KEY
├── backup destination access
└── recorded SHA-256 checksum
```

Sự tách biệt này gây ra đôi chút bất tiện khi khôi phục, nhưng nó ngăn bản sao lưu tự mang theo khả năng giải mã của chính mình.

## Hiển thị secret là một hành động có kiểm soát, không phải tùy chọn giao diện

Việc che một trường mật khẩu bằng các dấu chấm không phải là cơ chế kiểm soát truy cập. Nếu bất kỳ người dùng nào đã đăng nhập đều có thể bấm vào biểu tượng con mắt, giá trị đó vẫn bị phơi bày cho quá nhiều người.

Nitrobase tách biệt quyền đọc thông thường khỏi quyền truy cập secret thông qua phân quyền nhóm (team permissions). Người dùng có quyền xem (viewer) có thể kiểm tra trạng thái hạ tầng mà không mặc nhiên nhận được thông tin xác thực ở dạng plaintext.

Khi một người dùng có thẩm quyền chủ động yêu cầu hiển thị một secret đã lưu:

1. giao diện (UI) sẽ yêu cầu xác nhận;
2. máy chủ kiểm tra lại quyền truy cập một lần nữa;
3. giá trị plaintext được trả về cho riêng thao tác đó;
4. hành động hiển thị được ghi vào audit log.

```text
“Can view the application”
              ≠
“Can reveal its credentials”
```

Bản ghi kiểm toán không làm cho việc tiết lộ dữ liệu trở nên an toàn tuyệt đối, nhưng nó biến việc tiết lộ từ một sự kiện UI vô hình thành một hành động quản trị có thể truy vết trách nhiệm.

Đối với một số loại secret, Nitrobase loại bỏ hoàn toàn khả năng hiển thị lại. Build secret có thể được thêm, thay thế hoặc xóa, nhưng không thể xem lại sau khi đã lưu. API token và một số mật khẩu được tạo tự động chỉ hiển thị một lần; sau đó chỉ còn lại giá trị băm hoặc không còn bản sao nào có thể dùng lại.

## Build argument không phải nơi để đặt secret

Quá trình build container mở ra một con đường rò rỉ khác.

Một giá trị được truyền vào dưới dạng build argument thông thường có thể lộ ra trong lịch sử build, metadata của cache hoặc một image layer tùy thuộc vào cách Dockerfile sử dụng nó.

```dockerfile
# Poor secret boundary
ARG NPM_TOKEN
RUN npm config set //registry.npmjs.org/:_authToken "$NPM_TOKEN"
```

Nitrobase tách biệt build argument khỏi build secret. Build secret được truyền qua cơ chế secret mount của BuildKit:

```dockerfile
RUN --mount=type=secret,id=NPM_TOKEN \
    NPM_TOKEN="$(cat /run/secrets/NPM_TOKEN)" npm install
```

Mục đích là để secret chỉ tồn tại cho bước build đó mà không trở thành một build argument hay bị sao chép vào image layer cuối cùng.

Điều này vẫn phụ thuộc vào việc Dockerfile có hành xử đúng đắn hay không. Một bước build hoàn toàn có thể cố tình in ra hoặc sao chép secret đã được mount. Nền tảng có thể cung cấp phương thức truyền tải an toàn hơn, nhưng không thể khiến các chỉ thị build không đáng tin cậy trở nên trung thực.

## Log cần một lớp phòng thủ riêng

Mã hóa database chẳng có tác dụng gì nếu chính thông tin xác thực đó lại xuất hiện trong thông báo lỗi của một job.

Các lệnh vận hành có thể thất bại, và các công cụ bên ngoài thường đưa luôn tham số, URL hoặc chi tiết phản hồi vào stderr. Một backup client có thể in ra một endpoint chứa thông tin xác thực. Một lỗi SSH có thể chứa chi tiết kết nối. Một lỗi webhook có thể lặp lại một phần cấu hình request của nó.

Nitrobase coi các trường có khả năng chứa secret là dữ liệu nhạy cảm khi tạo metadata kiểm toán và đầu ra lỗi. Các dịch vụ thực thi lệnh cũng che bớt (redact) những giá trị đích đến và thông tin xác thực đã biết trước khi lỗi của job được lưu lại hoặc hiển thị.

Tuy nhiên, việc che dữ liệu trên log (log redaction) có một giới hạn quan trọng:

> Đó là lớp phòng thủ cuối cùng, chứ không phải bằng chứng cho thấy dữ liệu đầu ra bất kỳ không chứa secret.

Một ứng dụng có thể tự in ra biến môi trường của chính nó. Một script tùy chỉnh có thể echo ra một token. Một lỗi sai định dạng từ bên thứ ba có thể làm lộ giá trị dưới một hình thức không lường trước.

Mô hình an toàn hơn là:

```text
Do not put the secret in command-line text when avoidable
                     ↓
Use files, stdin, environment, or dedicated secret mounts
                     ↓
Redact known values from captured output
                     ↓
Restrict who can read job logs
```

Mỗi lớp đều giả định rằng lớp đứng trước nó có thể thất bại.

## Xác thực bảo vệ cánh cửa dẫn vào các thao tác với secret

Lưu trữ secret an toàn cũng trở nên vô nghĩa nếu kẻ tấn công có thể dễ dàng đăng nhập với tư cách quản trị viên.

Nitrobase trang bị:

- xác thực bằng mật khẩu;
- xác thực hai yếu tố TOTP tùy chọn;
- mã khôi phục dùng một lần đã được băm;
- trạng thái giới hạn tần suất (rate-limit) lưu trữ bền vững cho các lần thử đăng nhập và 2FA;
- vai trò trong nhóm và phân quyền theo phạm vi;
- API token có thời hạn cùng phạm vi quyền (scope) rõ ràng;
- bản ghi kiểm toán cho các hành động quản trị.

Các biện pháp kiểm soát này giúp giảm thiểu những rủi ro phổ biến ở cấp độ tài khoản, nhưng chúng không thay thế được việc đặt panel sau HTTPS, giới hạn phơi bày mạng, bảo trì máy chủ và bảo vệ tài khoản email của quản trị viên.

Control plane có giá trị cao chính vì nó nắm giữ quyền truy cập vào các hệ thống khác. Cần xem nó là một hạ tầng đặc quyền (privileged infrastructure), chứ không phải một trang dashboard thông thường.

## Xoay vòng khóa (key rotation) là một quá trình di chuyển dữ liệu, không phải phép thay thế chuỗi

Việc thay đổi `ENCRYPTION_KEY` trong tệp biến môi trường mà không chuyển đổi các bản mã (ciphertext) hiện có sẽ khiến toàn bộ secret đã lưu không thể đọc được nữa.

Một quy trình xoay vòng khóa an toàn cần thực hiện:

1. dừng các thao tác có thể ghi thêm secret mới;
2. giải mã mọi trường đã mã hóa bằng khóa hiện tại;
3. mã hóa lại chúng bằng khóa mới;
4. cập nhật cấu hình của bản cài đặt;
5. duy trì quyền truy cập vào các khóa trước đó chừng nào các bản sao lưu cũ vẫn còn tồn tại.

```text
current database secrets      K1 ── migrate ──► K2
old application backups      K1 ──────────────► keep K1 available
new application backups      K2
```

Quá trình chuyển đổi database có thể đã hoàn tất trong khi vòng đời của các bản sao lưu thì chưa. Xóa khóa cũ quá sớm có thể làm vô hiệu các điểm khôi phục vẫn đang nằm trong thời hạn lưu giữ (retention window).

Nitrobase hỗ trợ lưu giữ các khóa trước đó chính vì lý do này. Một khóa cũ cần được giữ lại cho đến khi mọi tệp sao lưu được tạo bằng khóa đó đã hết hạn hoặc được thay thế.

## Những gì mô hình bảo mật này không bảo vệ được

Việc nêu rõ các giới hạn là rất cần thiết.

Mã hóa khi lưu trữ không bảo vệ được secret trong các trường hợp sau:

- tiến trình panel đang chạy bị xâm nhập và có thể truy cập vào khóa;
- kẻ tấn công chiếm được quyền root trên máy chủ chạy panel;
- kẻ tấn công chiếm được quyền root trên một VPS được quản lý và đọc cấu hình runtime;
- một ứng dụng cố tình ghi log secret của chính nó;
- một quản trị viên có thẩm quyền hiển thị và sao chép thông tin xác thực;
- một image độc hại lạm dụng các biến môi trường được cấp cho nó.

Nitrobase là một hệ thống bắt buộc phải sử dụng các thông tin xác thực hạ tầng. Nó không phải là một dịch vụ zero-knowledge nơi máy chủ có thể vận hành mà không bao giờ tiếp cận dữ liệu plaintext.

Do đó, mục tiêu bảo mật được thiết kế theo nhiều lớp:

```text
Minimize what is stored
        ↓
Hash values that need only verification
        ↓
Encrypt values that must be recovered
        ↓
Restrict and audit plaintext access
        ↓
Reduce exposure during build and execution
        ↓
Make key loss and compromise part of recovery planning
```

## Danh sách kiểm tra khi xử lý secret của tôi

- [ ] Hệ thống có cần khôi phục giá trị này không, hay chỉ cần lưu một giá trị băm?
- [ ] Secret đã được mã hóa trước khi ghi xuống bộ nhớ lưu trữ bền vững chưa?
- [ ] Khóa mã hóa của nó có được lưu bên ngoài database và các bản sao lưu không?
- [ ] Người dùng chỉ có quyền đọc (read-only) có thể xem hoặc hiển thị nó không?
- [ ] Hành động chủ động hiển thị secret có được ghi lại trong audit log không?
- [ ] Giá trị này có thể xuất hiện trong dòng lệnh, build layer hay job log không?
- [ ] Đích đến lúc chạy (runtime) có đủ tin cậy để nhận bản plaintext không?
- [ ] Có thể xoay vòng khóa mà không làm hỏng các bản sao lưu đang được lưu giữ không?
- [ ] Quy trình khôi phục đã được kiểm thử chỉ với bản sao lưu và bộ công cụ khôi phục bên ngoài chưa?

Với tôi, danh sách kiểm tra này hữu ích hơn nhiều so với tuyên bố “chúng tôi mã hóa các secret”, bởi vì nó theo sát giá trị đó xuyên suốt toàn bộ vòng đời của nó.

## Vấn đề mà giải pháp này hướng tới

Một PaaS tự lưu trữ (self-hosted) nằm ở vị trí trung gian giữa con người và hạ tầng. Để giảm bớt các tác vụ lặp đi lặp lại, nó được cấp những thông tin xác thực đủ quyền năng để triển khai ứng dụng, truy cập máy chủ, khôi phục database và chỉnh sửa định tuyến (routing).

Giả vờ rằng những giá trị đó không bao giờ trở thành plaintext là điều gây hiểu lầm. Còn để mặc chúng không được bảo vệ chỉ vì panel cần dùng đến chúng thì lại là thiếu trách nhiệm.

Nitrobase cố gắng chọn một hướng đi thực tế giữa hai thái cực đó: băm những gì không cần khôi phục, mã hóa những gì cần khôi phục, buộc việc truy cập plaintext phải diễn ra có chủ đích, giảm thiểu phơi bày ngoài ý muốn, và ghi rõ giới hạn mà lớp bảo vệ dừng lại.

Dự án vẫn đang ở giai đoạn Beta, và các cơ chế nhạy cảm về bảo mật cần được kiểm chứng từ nhiều môi trường và mô hình mối đe dọa ngoài phạm vi của riêng tôi. Mọi góp ý về hệ thống phân cấp khóa, mô hình hiển thị secret, cơ chế che log và quy trình khôi phục đều vô cùng quý giá.

Nguyên tắc mà tôi muốn giữ vững rất đơn giản:

> Một secret không tự nhiên trở nên an toàn chỉ vì cột chứa nó trong database được mã hóa. Toàn bộ hành trình của nó mới là điều quan trọng.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
