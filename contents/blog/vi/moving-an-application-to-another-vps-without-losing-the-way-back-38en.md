---
title: "Di chuyển ứng dụng sang VPS khác mà không đánh mất đường quay lại"
description: "Một chiếc VPS hiếm khi là ngôi nhà vĩnh viễn của một ứng dụng. Sớm muộn gì tôi cũng có thể cần một máy chủ mạnh hơn..."
publishedAt: "2026-11-09"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "vps"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fxtbwjvn3szkvfszqb6zl.png"
featured: false
draft: false
---

Một chiếc VPS hiếm khi là ngôi nhà vĩnh viễn của một ứng dụng.

Sớm muộn gì tôi cũng có thể cần một cỗ máy mạnh hơn, một region gần người dùng hơn, hoặc đơn giản là chuyển sang một nhà cung cấp khác. Việc chọn một máy chủ mới thường khá dễ dàng. Điều khiến tôi chần chừ chính là việc di chuyển một ứng dụng đang chạy lên đó.

Tôi cần sao lưu dữ liệu, tạo lại các container, chuyển các biến môi trường, cấu hình tên miền và kiểm tra xem mọi thứ có thực sự hoạt động hay không. Nếu có sự cố xảy ra giữa chừng, câu hỏi quan trọng nhất là liệu máy chủ cũ có còn ở trạng thái cho phép ứng dụng khởi động lại được hay không.

Đây là bài toán mà tính năng **Move to another server** trong Nitrobase hướng tới giải quyết.

Nitrobase chỉ mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Tính năng này không hứa hẹn biến việc chuyển máy chủ thành một quá trình migration không gián đoạn (zero-downtime). Mục tiêu thực tế hơn của nó là biến việc di chuyển thành một quy trình có trình tự, có bước kiểm tra xác nhận và có đường quay lui (rollback) khi máy chủ đích chưa sẵn sàng.

## Một quy trình chuyển VPS thủ công điển hình

Khi tự tay di chuyển một ứng dụng Docker Compose, quy trình của tôi thường diễn ra như sau:

1. chuẩn bị VPS mới;
2. sao chép tệp Compose và `.env`;
3. chuyển cơ sở dữ liệu hoặc các volume;
4. khởi chạy các container trên máy chủ mới;
5. cập nhật DNS;
6. kiểm thử ứng dụng;
7. xóa dữ liệu khỏi máy chủ cũ.

Danh sách này nghe có vẻ hợp lý. Rủi ro nằm ở thời điểm thực hiện từng bước.

Nếu tôi xóa bản sao cũ quá sớm, tôi sẽ mất đường quay lại. Nếu cả hai bản sao tiếp tục nhận dữ liệu ghi, trạng thái của chúng có thể bị lệch nhau. Nếu tôi cập nhật DNS trước khi kiểm tra tình trạng hoạt động (health) của ứng dụng, người dùng có thể bị điều hướng thẳng tới một bản triển khai bị lỗi.

Vì vậy, di chuyển không chỉ là sao chép dữ liệu. Đó là việc bàn giao trách nhiệm từ máy chủ nguồn sang máy chủ đích vào đúng thời điểm.

## Quy tắc quan trọng nhất: không chuyển đổi trước khi ứng dụng khỏe mạnh

Khi thiết kế luồng di chuyển trong Nitrobase, tôi đã chọn một quy tắc đơn giản:

> Ứng dụng chỉ được coi là đã di chuyển xong sau khi bản sao trên máy chủ đích vượt qua bước kiểm tra health check.

Quy trình gồm bốn giai đoạn chính:

1. tạo bản sao lưu (backup) trên máy chủ nguồn;
2. khôi phục (restore) ứng dụng, dữ liệu và cấu hình trên máy chủ đích;
3. triển khai ứng dụng và chạy các kiểm tra health check trên máy chủ đích;
4. chỉ sau khi các bước kiểm tra đó thành công, mới chuyển trạng thái quản lý và xóa bản sao ở máy chủ nguồn.

Bước cuối cùng mới là điều quan trọng. Bản sao cũ không bị xóa chỉ vì việc truyền dữ liệu đã hoàn tất hay các container mới đã khởi chạy. Nitrobase sẽ chờ cho đến khi ứng dụng báo cáo trạng thái khỏe mạnh (healthy).

Nếu quá trình khôi phục, triển khai hoặc health check thất bại, bản sao chưa hoàn chỉnh trên máy chủ đích sẽ bị xóa bỏ và ứng dụng trên máy chủ nguồn sẽ được khởi động lại.

Đây không phải một kỹ thuật migration mới mẻ hay khác thường. Giá trị của nó đến từ việc áp dụng nhất quán một trình tự an toàn hơn thay vì phụ thuộc vào trí nhớ trong lúc chuyển máy chủ.

## Bản sao lưu là cầu nối giữa hai máy chủ

Nitrobase sử dụng chính quy trình sao lưu và khôi phục của mình để di chuyển ứng dụng.

Máy chủ nguồn tạo ra một bản sao chứa dữ liệu, cấu hình và thông tin cần thiết cho việc phục hồi. Máy chủ đích đọc bản sao đó để tái tạo ứng dụng với cùng định danh và các biến môi trường.

Vì cả hai máy chủ đều cần truy cập vào bản sao lưu, nó phải nằm trên bộ nhớ dùng chung (shared storage) như:

- Amazon S3 hoặc một dịch vụ tương thích S3 khác;
- Cloudflare R2;
- Backblaze B2.

Một thư mục chỉ tồn tại trên máy chủ nguồn sẽ không thể dùng cho quy trình này vì máy chủ đích không có cách nào để đọc được nó.

Yêu cầu đó củng cố thêm một nguyên tắc mà tôi thấy hữu ích ngay cả khi không đổi nhà cung cấp VPS: một bản sao lưu quan trọng nên được lưu trữ bên ngoài máy chủ đang chạy ứng dụng.

## Đây không phải là migration không gián đoạn (zero-downtime)

Tôi muốn nói rõ về giới hạn này vì cụm từ “di chuyển chỉ với một cú nhấp chuột” rất dễ tạo ra kỳ vọng sai lầm.

Trong quá trình di chuyển, Nitrobase tạo bản sao lưu và dừng ứng dụng nguồn để không có dữ liệu mới nào được ghi thêm sau thời điểm sao lưu. Ứng dụng vẫn ở trạng thái dừng trong lúc bản sao được tải xuống, triển khai và kiểm tra trên máy chủ đích.

Điều đó có nghĩa là sẽ có thời gian gián đoạn (downtime). Thời lượng gián đoạn phụ thuộc vào:

- kích thước của cơ sở dữ liệu và các volume;
- tốc độ tải lên và tải xuống của bộ nhớ sao lưu;
- thời gian cần để kéo (pull) các container image;
- thời gian khởi động của ứng dụng;
- thời lượng chạy các kiểm tra health check.

Đổi lại, dữ liệu nguồn không tiếp tục thay đổi sau khi bản sao lưu đã được tạo. Với nhiều ứng dụng self-hosted quy mô nhỏ, việc chấp nhận một khoảng thời gian bảo trì có kiểm soát sẽ dễ dàng hơn nhiều so với việc cố gắng đồng bộ hóa hai bản sao đang cùng hoạt động.

Nếu một workload thực sự đòi hỏi zero-downtime, nó cần một kiến trúc chuyên biệt cho replication, điều hướng lưu lượng và đồng bộ dữ liệu. Nitrobase Beta không cố gắng thay thế các hệ thống đó.

## Điều gì xảy ra với tên miền?

Một khi ứng dụng đã chạy trên máy chủ mới, tên miền của nó cũng cần trỏ về đúng máy chủ đích.

Với tên miền miễn phí `sslip.io`, địa chỉ đã bao gồm IP của máy chủ, nên Nitrobase có thể tự động cập nhật nó theo máy chủ đích trong quá trình di chuyển.

Với tên miền tùy chỉnh (custom domain), hệ thống không thể tự sửa bản ghi DNS trong một tài khoản mà nó không nắm quyền kiểm soát. Sau khi ứng dụng đã sẵn sàng trên máy chủ mới, nhật ký tác vụ (job log) sẽ liệt kê các bản ghi mà người dùng cần cập nhật.

Tôi thích sự tách bạch này vì Nitrobase chỉ tự động hóa những gì nó kiểm soát thay vì tỏ ra mình có quyền thay đổi DNS bên ngoài.

## Điều gì xảy ra nếu Nitrobase khởi động lại giữa chừng?

Một đợt chuyển máy chủ có thể mất nhiều thời gian. Trong khoảng thời gian đó, bản thân bảng điều khiển Nitrobase có thể tự khởi động lại hoặc gặp sự cố.

Trước khi bước vào phần công việc có thể cần phải hoàn tác, Nitrobase lưu trữ bền vững (persist) trạng thái phục hồi. Nếu quá trình bị gián đoạn trước khi ứng dụng chính thức chuyển sang máy chủ đích, cơ chế phục hồi khi khởi động (startup recovery) sẽ trả các tên miền và trạng thái quản lý về máy chủ nguồn, xóa bản sao chưa hoàn chỉnh ở máy chủ đích và khởi động lại các dịch vụ đã bị dừng.

Chi tiết này không hiển thị nổi bật trên giao diện, nhưng nó rất quan trọng đối với tôi. Một quy trình đáng tin cậy không chỉ xử lý được các lỗi dự kiến; mà còn phải biết mình đang dừng ở đâu khi chính bộ điều phối (coordinator) bị gián đoạn.

## Các bước kiểm tra trước khi quá trình di chuyển bắt đầu

Không phải ứng dụng nào cũng có thể di chuyển ngay lập tức. Nitrobase từ chối bắt đầu nếu phát hiện các điều kiện không an toàn như:

- máy chủ đích chưa ở trạng thái Ready hoặc không thể truy cập;
- một tác vụ khác đang sử dụng ứng dụng đó;
- ứng dụng chưa từng được triển khai lần nào;
- máy chủ đích đã có sẵn một thư mục ứng dụng mang cùng định danh;
- đích lưu trữ sao lưu được chọn chỉ nằm cục bộ trên một máy chủ duy nhất;
- máy chủ nguồn và máy chủ đích không thuộc cùng một team.

Những bước kiểm tra này không làm quá trình di chuyển nhanh hơn. Chúng đảm bảo các lỗi có thể dự đoán trước sẽ xuất hiện trước khi Nitrobase dừng ứng dụng nguồn.

## Bài toán mà tính năng này muốn giải quyết

Tôi không xây dựng tính năng chuyển VPS vì việc sao chép tệp quá khó. Tôi xây dựng nó vì ranh giới giữa “đang sao chép” và “đã di chuyển thành công” thường rất mập mờ.

Một quy trình di chuyển đáng tin cậy cần phải trả lời được:

- Bản sao dữ liệu nào là bản cuối cùng?
- Khi nào thì ứng dụng nguồn bị dừng?
- Máy chủ đích có thực sự khỏe mạnh hay không?
- Khi nào thì an toàn để xóa bản sao ở nguồn?
- Hệ thống quay về máy chủ nguồn như thế nào nếu có sự cố?

Nitrobase cố gắng gói gọn những câu trả lời đó vào một tác vụ với nhật ký (log), trạng thái và cơ chế rollback hiển thị rõ ràng.

## Một tính năng Beta cần được kiểm chứng trong thực tế

Luồng di chuyển này vẫn là một phần của Nitrobase Beta. Mỗi ứng dụng có đặc thù dữ liệu và thời gian khởi động khác nhau, vì vậy tính năng này cần thêm phản hồi từ các môi trường thực tế.

Khi thử nghiệm, tôi vẫn khuyên nên bắt đầu với một ứng dụng không quá quan trọng, xác minh rằng bản sao lưu có thể khôi phục được và chọn một khung giờ bảo trì phù hợp. Tự động hóa giúp quy trình nhất quán hơn, nhưng nó không thay thế được việc hiểu rõ dữ liệu và kế hoạch phục hồi của chính bạn.

Kết quả tôi mong muốn rất đơn giản: khi một chiếc VPS không còn phù hợp nữa, việc rời bỏ nó không nên mang cảm giác như một canh bạc.

Mã nguồn Nitrobase: https://github.com/AydenGroup/nitrobase
