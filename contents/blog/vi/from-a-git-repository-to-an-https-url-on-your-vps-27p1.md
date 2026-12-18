---
title: "Từ một Git Repository đến URL HTTPS trên VPS của bạn"
description: "Khi một ứng dụng chạy được trên máy cá nhân, tôi thường có cảm giác phần khó nhất đã qua. Nhưng..."
publishedAt: "2026-11-08"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "git"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fushg1i15cdlxt9ofy599.png"
featured: false
draft: false
---

Khi một ứng dụng chạy được trên máy cá nhân, tôi thường có cảm giác phần khó nhất đã qua.

Nhưng để đưa nó lên VPS và gửi cho ai đó một liên kết HTTPS hoạt động được vẫn đòi hỏi nhiều công việc: clone repository, tạo file biến môi trường, chọn phương thức build, chạy container, cấu hình reverse proxy, trỏ tên miền và cấp chứng chỉ TLS.

Không có việc nào trong số này thực sự mới mẻ. Vấn đề là chúng lặp đi lặp lại ở hầu hết mọi dự án.

Đó là lý do tôi xây dựng tính năng **deploy từ Git repository** trong Nitrobase. Sản phẩm mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**, nên mục tiêu của tính năng này được giữ rất tập trung: rút ngắn con đường từ mã nguồn đến một ứng dụng có thể truy cập được trên chính VPS của bạn.

## Một lần triển khai bắt đầu từ nhiều quyết định nhỏ

Giả sử tôi có một repository chứa một ứng dụng web. Trước khi có thể chạy nó trên server, tôi cần trả lời nhiều câu hỏi:

- Nên deploy nhánh nào?
- Ứng dụng dùng Dockerfile hay cần tự động nhận diện công nghệ?
- Container lắng nghe ở port nào?
- Những biến môi trường nào là bắt buộc?
- Service nào sẽ nhận traffic cho tên miền?
- Làm thế nào để một commit mới kích hoạt một lần triển khai khác?

Với một dự án đơn lẻ, tôi có thể ghi lại quy trình trong README hoặc shell script. Tuy nhiên, khi số lượng ứng dụng tăng lên, mỗi dự án lại phát sinh những biến thể riêng. Một script cũ không còn khớp hoàn toàn nữa, cấu hình proxy nằm ở một nơi khác, và đôi khi chỉ người tạo ra hệ thống mới biết cách cập nhật nó.

Nitrobase không cố gắng thay thế Git hay Docker. Nó hướng tới việc gom các tác vụ rời rạc xung quanh chúng vào một quy trình trực quan, có thể lặp lại.

## Ba phương thức build cho ba tình huống phổ biến

Không phải repository nào cũng được chuẩn bị giống nhau. Vì vậy, Nitrobase Beta hỗ trợ ba phương thức build chính.

### Dockerfile

Nếu một repository đã có sẵn Dockerfile, tôi muốn tiếp tục sử dụng định nghĩa đó.

Dockerfile giúp dự án kiểm soát tường minh base image, các dependency, các bước build và lệnh khởi động. Trong Nitrobase, người dùng có thể chọn đường dẫn Dockerfile, build target và các build argument cần thiết.

Tùy chọn này phù hợp với các ứng dụng đã có quy trình build container ổn định hoặc yêu cầu một môi trường build chuyên biệt.

### Railpack

Không phải dự án nào cũng cần một Dockerfile viết tay.

Railpack có thể phân tích repository và tạo ra kế hoạch build dựa trên công nghệ mà nó nhận diện được. Cách tiếp cận này hữu ích cho các stack ứng dụng phổ biến khi tôi muốn tập trung vào mã nguồn thay vì bảo trì thêm một file build.

Mục tiêu không phải là che giấu hoàn toàn quá trình build. Nitrobase vẫn cần hiển thị kế hoạch build và log để khi có lỗi xảy ra, người dùng có thể thấy quy trình đã dừng ở đâu.

### Static site

Một trang web tĩnh có yêu cầu đơn giản hơn: chạy lệnh build, thu thập thư mục đầu ra và phục vụ các file được tạo ra.

Tách riêng thành một tùy chọn đồng nghĩa với việc người dùng không cần phải tạo Dockerfile chỉ để deploy tài liệu hoặc một frontend tĩnh lên VPS.

Ba phương thức này không nhằm bao phủ mọi loại repository có thể có. Chúng giải quyết ba điểm xuất phát phổ biến: một dự án đã có Dockerfile, một dự án hưởng lợi từ việc tự động nhận diện build, và một trang web chỉ cần phục vụ nội dung tĩnh.

## Triển khai thành công vẫn cần một địa chỉ công khai

Một container đang chạy không nhất thiết có nghĩa là ứng dụng đã sẵn sàng phục vụ người dùng.

Khi cấu hình mọi thứ thủ công, tôi vẫn phải kết nối container với reverse proxy, tạo route, chuẩn bị DNS và xin cấp chứng chỉ. Phần việc này thường tốn nhiều thời gian hơn mức đáng có, đặc biệt là khi tôi chỉ muốn thử nghiệm một bản build trên VPS.

Nitrobase hướng đến việc gắn kết bước triển khai với việc tạo endpoint. Một ứng dụng mới có thể nhận một tên miền `sslip.io` để thử nghiệm mà chưa cần tên miền riêng ngay. Với môi trường production, người dùng có thể thêm tên miền riêng và sử dụng chứng chỉ Let's Encrypt.

Vấn đề mà tính năng này giải quyết không chỉ là HTTPS. Nó thu hẹp khoảng cách giữa hai trạng thái:

> “Container của tôi đang chạy” và “Người dùng có thể mở ứng dụng của tôi qua một URL.”

Khoảng cách đó trông có vẻ nhỏ trên sơ đồ kiến trúc, nhưng thường ẩn chứa một lượng cấu hình thủ công đáng ngạc nhiên.

## Push code mới không nên phải làm lại quy trình từ đầu

Sau lần triển khai đầu tiên, câu hỏi tiếp theo luôn là: chuyện gì sẽ xảy ra khi repository nhận một commit mới?

Cách đơn giản nhất là SSH vào server, pull code về và chạy lại chuỗi lệnh tương tự. Cách này hoạt động, nhưng phụ thuộc vào trí nhớ và có thể tạo ra sự sai khác giữa các bản phát hành.

Các ứng dụng được tạo từ Git trong Nitrobase đều có push webhook riêng. Khi webhook được thêm vào repository, mỗi lần push lên nhánh đã chọn có thể kích hoạt một lượt build và triển khai mới.

Webhook được xác thực bằng một secret thay vì tin tưởng mọi request gửi tới endpoint. Mục tiêu là biến việc triển khai lại thành một phản hồi có kiểm soát trước thay đổi của repository, đồng thời vẫn lưu giữ đầy đủ log khi quá trình build gặp lỗi.

Vì Nitrobase vẫn đang ở giai đoạn Beta, phần này đặc biệt cần phản hồi từ các repository thực tế. Mỗi hệ sinh thái build đều có những trường hợp ngoại lệ riêng, và log rõ ràng cũng quan trọng không kém gì tự động hóa.

## Biến môi trường không nên nằm trong repository

Đưa một ứng dụng từ Git lên server làm nảy sinh một vấn đề quen thuộc khác: mã nguồn có thể được quản lý phiên bản, nhưng các giá trị bí mật (secrets) thì không nên lưu chung với nó.

Database URL, API key và signing secret thường khác nhau giữa môi trường local và production. Chúng cần được nhập riêng, thay đổi có kiểm soát và tránh xuất hiện ở những nơi không cần đến giá trị thô.

Nitrobase cung cấp cấu hình biến môi trường riêng cho từng ứng dụng và che giá trị secret trên giao diện. Điều này không xóa bỏ trách nhiệm quản lý thông tin xác thực, nhưng tách biệt cấu hình runtime khỏi repository thay vì khuyến khích người dùng commit file `.env`.

Với tôi, đây là một phần thiết yếu của việc triển khai từ Git. Clone và build mã nguồn mới chỉ là nửa đầu. Cung cấp đúng cấu hình cho môi trường runtime mới là yếu tố quyết định ứng dụng có thực sự chạy được hay không.

## Tính năng này đang cố gắng giải quyết vấn đề gì?

Triển khai từ Git không phải là một ý tưởng mới. Nhiều nền tảng đã mang lại trải nghiệm rất tốt cho quy trình này.

Điều Nitrobase đang khám phá là làm sao mang trải nghiệm đó lên hạ tầng mà chính người dùng sở hữu. VPS, container và dữ liệu vẫn nằm trong môi trường của người dùng; Nitrobase đảm nhận các bước kết nối mã nguồn với quá trình build, runtime và HTTPS endpoint.

Quy trình mà tôi muốn hướng tới có thể tóm gọn trong năm bước:

1. chọn repository và nhánh;
2. chọn Dockerfile, Railpack hoặc static site;
3. nhập các biến môi trường;
4. triển khai và nhận một URL HTTPS;
5. cấu hình webhook để các lần push sau có thể tự động triển khai lại ứng dụng.

Git, Docker, reverse proxy và TLS vẫn hiện diện phía sau các bước này. Nitrobase không làm chúng biến mất. Mục tiêu của nó là giúp người dùng không phải dựng lại toàn bộ sự kết nối giữa chúng cho từng dự án.

## Một tính năng trong một sản phẩm còn ở giai đoạn đầu

Nitrobase mới bước vào giai đoạn Beta gần đây, nên tính năng triển khai từ Git vẫn cần được kiểm thử thêm với nhiều framework và cấu trúc repository khác nhau.

Tôi không kỳ vọng nó đoán đúng mọi dự án. Điều đầu tiên tôi muốn nó làm tốt là mang lại một lộ trình rõ ràng: người dùng cần biết Nitrobase đang clone commit nào, đã chọn phương thức build nào, cần những cấu hình gì và lỗi xảy ra ở đâu.

Nếu bạn đang có một ứng dụng nhỏ trong một Git repository và một chiếc VPS trống, đây chính là khoảng cách mà tính năng này đang cố gắng rút ngắn.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
