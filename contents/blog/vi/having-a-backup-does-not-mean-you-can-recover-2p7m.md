---
title: "Có bản sao lưu không có nghĩa là bạn có thể khôi phục"
description: "Trong một thời gian, định nghĩa của tôi về một lần sao lưu thành công rất đơn giản: một tệp lưu trữ được tạo đúng lịch, dung lượng của nó..."
publishedAt: "2026-11-07"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "database"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmycd87eexi4jgey40gtz.png"
featured: false
draft: false
---

Trong một thời gian, định nghĩa của tôi về một lần sao lưu thành công rất đơn giản: một tệp lưu trữ được tạo đúng lịch, dung lượng trông hợp lý, và tác vụ không báo lỗi nào.

Chỉ cần dashboard hiển thị dấu tích xanh, tôi đã thấy yên tâm.

Cuối cùng tôi nhận ra rằng điều đó chỉ chứng minh một tệp đã được tạo ra. Nó không chứng minh dữ liệu bên trong là nhất quán, và chắc chắn không đảm bảo rằng tôi có thể dùng tệp đó để đưa ứng dụng hoạt động trở lại.

Khi bắt đầu phát triển Nitrobase, tôi buộc phải nhìn nhận vấn đề này nghiêm túc hơn. Sao lưu không chỉ là một tác vụ chạy lúc 2 giờ sáng. Đó là cả một quy trình: biết cần lưu những gì, lưu ở đâu, và khôi phục như thế nào khi một VPS gặp sự cố.

Nitrobase mới ra mắt gần đây và hiện đang ở giai đoạn **Beta**. Ở thời điểm này, tôi không muốn nhấn mạnh vào một danh sách dài các tính năng. Tôi muốn tập trung vào bài toán mà sản phẩm hướng tới giải quyết: mang lại cho những người tự host (self-host) một quy trình sao lưu và khôi phục rõ ràng hơn, thay vì để họ ôm những tệp sao lưu mà có thể chẳng dùng được.

## Sao chép một volume chưa chắc đã cứu được cơ sở dữ liệu

Cách sao lưu đầu tiên mà nhiều người nghĩ đến — bao gồm cả tôi — là nén volume của container lại rồi chép sang một nơi khác.

Cách đó có thể đủ đối với các tệp tĩnh. Nhưng cơ sở dữ liệu thì khác.

PostgreSQL, MySQL hay MongoDB có thể đang ghi dữ liệu, cập nhật chỉ mục hoặc xử lý giao dịch ngay trong lúc công cụ sao lưu đọc volume. Do đó, các tệp được sao chép có thể phản ánh những thời điểm không đồng nhất với nhau.

Tác vụ sao lưu vẫn báo thành công. Dung lượng tệp nén vẫn có vẻ chuẩn xác. Vấn đề chỉ lộ rõ khi cơ sở dữ liệu không thể khởi động sau khi khôi phục, hoặc tệ hơn, khởi động được nhưng với dữ liệu thiếu nhất quán.

Đó là lý do Nitrobase tiếp cận việc sao lưu theo từng loại ứng dụng thay vì đối xử với mọi container như nhau. Một quy trình đáng tin cậy có thể cần:

1. tạm dừng các tác vụ đang ghi dữ liệu;
2. tạo một bản dump cơ sở dữ liệu nhất quán;
3. thu thập các volume và tệp cấu hình cần thiết;
4. giữ lại phần metadata cần cho quá trình khôi phục;
5. chuyển bản sao lưu ra khỏi máy chủ đang chạy ứng dụng.

Mục tiêu của các template trong Nitrobase là mô tả rõ dữ liệu nào cần được lưu và cơ sở dữ liệu cần được chuẩn bị ra sao. Với tôi, giải quyết bài toán đó quan trọng hơn nhiều so với việc chỉ thêm một nút “Backup” lên dashboard.

## Bản sao lưu cần nằm ngoài vùng rủi ro sự cố

Giữ bản sao lưu ngay trên VPS nguồn rất tiện lợi. Nó nhanh, dễ cấu hình và không cần thêm dịch vụ nào khác.

Nhưng nếu ổ đĩa hỏng, VPS bị xóa nhầm, hoặc toàn bộ máy chủ không thể truy cập được nữa, bản sao lưu đó cũng biến mất cùng với dữ liệu gốc.

Quy trình mà Nitrobase đang hướng tới cho phép gửi các bản sao lưu ra bộ nhớ ngoài như các dịch vụ tương thích S3, Cloudflare R2 hoặc Backblaze B2. Điều quan trọng không nằm ở số lượng tùy chọn lưu trữ, mà là ngăn việc dữ liệu gốc và bản sao cứu hộ cùng biến mất trong một sự cố.

Lịch trình và chính sách lưu giữ (retention) cũng cần được tính đến. Giữ quá ít bản sao lưu sẽ giới hạn các điểm khôi phục có sẵn. Ngược lại, giữ lại tất cả mãi mãi sớm muộn cũng sẽ ngốn hết toàn bộ dung lượng lưu trữ.

Với một dự án nhỏ, tôi thường bắt đầu bằng một kế hoạch đơn giản:

- tạo một bản sao lưu mỗi ngày;
- giữ ít nhất bảy bản sao gần nhất;
- lưu một bản bên ngoài VPS production;
- định kỳ khôi phục thử một bản sao lưu sang một ứng dụng tách biệt.

Những con số cụ thể không quan trọng bằng việc chúng có phù hợp với lượng dữ liệu mà bạn chấp nhận mất được và thời gian bạn có thể chờ ứng dụng khôi phục hay không.

## Vấn đề thực sự chỉ lộ diện khi bạn cần khôi phục

Đây có lẽ là bài học quan trọng nhất tôi từng rút ra: nếu chưa bao giờ kiểm thử việc khôi phục, tôi thực sự không biết mình có đang sở hữu một bản sao lưu dùng được hay không.

Đang giữa lúc sự cố xảy ra là thời điểm tệ nhất để phát hiện ra một tệp lưu trữ bị thiếu biến môi trường, yêu cầu một phiên bản image khác, hoặc đòi hỏi một mật khẩu mà chẳng ai nhớ phải tìm ở đâu.

Nitrobase được thiết kế để một bản sao lưu có thể được khôi phục trực tiếp vào ứng dụng hiện có hoặc dùng để tạo một ứng dụng mới. Lựa chọn thứ hai cho phép kiểm thử bản khôi phục mà không đụng chạm gì đến môi trường production.

Quy trình tôi mong muốn rất mạch lạc:

1. tạo một ứng dụng riêng từ bản sao lưu;
2. xác nhận các container của nó khởi động thành công;
3. kiểm tra dữ liệu và các chức năng quan trọng;
4. chỉ chuyển lưu lượng (traffic) sang khi ứng dụng đã khôi phục thực sự sẵn sàng.

Một bài kiểm thử khôi phục định kỳ thường cho tôi biết nhiều thông tin giá trị hơn hàng tá thông báo “sao lưu thành công”.

## Cập nhật ứng dụng cũng cần có đường lùi

Không phải sự cố nào cũng bắt nguồn từ lỗi phần cứng. Rất nhiều sự cố khởi phát từ một thay đổi hết sức bình thường: một container image mới, một cập nhật cấu hình, hay một commit vừa được deploy.

Một trong những vấn đề Nitrobase hướng tới giải quyết là biến sao lưu thành một phần của quy trình cập nhật:

1. tạo một điểm khôi phục trước khi thực hiện thay đổi;
2. deploy phiên bản mới;
3. chạy kiểm tra tình trạng (health check);
4. rollback nếu phiên bản mới không hoạt động.

Tôi từng nghĩ sao lưu và rollback là một. Trên thực tế, chúng bảo vệ những phần khác nhau của hệ thống. Rollback đưa phiên bản ứng dụng trước đó trở lại. Còn sao lưu bảo vệ trạng thái dữ liệu khi một bản cập nhật làm thay đổi cơ sở dữ liệu hoặc volume.

Kết hợp lại, chúng giúp việc cập nhật bớt giống một canh bạc may rủi. Nó trở thành một quy trình có điểm xuất phát, có bước xác minh và có đường quay lại.

## Di chuyển sang VPS khác cũng là một bài toán khôi phục

Khi nâng cấp máy chủ, đổi nhà cung cấp, hoặc chuyển workload sang một region khác, tôi từng phải tự tạo bản sao lưu, chép tệp, dựng lại dự án Compose, cập nhật tên miền và kiểm tra thủ công từng container.

Chỉ cần sót một biến môi trường thôi cũng có thể khiến quá trình đó kéo dài thêm hàng giờ đồng hồ.

Đó là lý do luồng di chuyển ứng dụng của Nitrobase được thiết kế để:

1. sao lưu ứng dụng trên máy chủ nguồn;
2. khôi phục nó trên máy chủ đích;
3. xác minh bản triển khai mới;
4. chỉ gỡ bỏ bản cũ sau khi máy chủ đích đã hoạt động ổn định.

Nếu quá trình thất bại, môi trường đích còn dang dở sẽ được dọn dẹp sạch sẽ và ứng dụng gốc được khởi động lại.

Điều quan trọng với tôi là máy chủ nguồn không bị xóa quá sớm. Tôi muốn giữ lại một đường lùi cho đến khi biết chắc ngôi nhà mới của ứng dụng đang vận hành trơn tru.

## Chính công cụ quản lý cũng có thể trở thành điểm lỗi

Có một điểm mù khác mà tôi nhận ra khá muộn: chúng ta thường sao lưu các workload nhưng lại quên sao lưu chính công cụ đang quản lý chúng.

Bảng điều khiển (panel) của Nitrobase chứa thông tin về các máy chủ, ứng dụng và cấu hình sao lưu. Nếu máy chạy panel gặp sự cố mà không có bản sao lưu trạng thái đó, tôi sẽ phải dựng lại toàn bộ môi trường quản lý theo trí nhớ.

Nitrobase hướng tới khắc phục điểm mù này bằng cơ chế tự sao lưu có mã hóa đối với trạng thái của panel. Nó không thay thế cho việc bảo vệ khóa SSH, thông tin xác thực hay tài liệu ứng phó sự cố, nhưng mang lại một điểm khởi đầu rõ ràng hơn để dựng lại panel ở một nơi khác.

## Danh sách kiểm tra tôi thường dùng

Sau khi làm tính năng này, tôi bắt đầu dùng những câu hỏi dưới đây để đánh giá một kế hoạch khôi phục:

- Tôi đang sao lưu những cơ sở dữ liệu, volume, tệp tải lên và tệp cấu hình nào?
- Có ít nhất một bản sao được lưu bên ngoài VPS production hay không?
- Lần sao lưu thành công gần nhất diễn ra vào lúc nào?
- Ai là người có quyền truy cập các thông tin xác thực cần thiết cho việc khôi phục?
- Sẽ mất bao lâu để dựng lại ứng dụng trên một VPS mới?
- Bản sao lưu mới nhất đã từng được khôi phục thành công lần nào chưa?
- Nếu một bản cập nhật thất bại, phiên bản ứng dụng và dữ liệu của nó sẽ quay về trạng thái ổn định trước đó bằng cách nào?

Nếu chỉ cần một trong những câu hỏi này mà tôi không thể trả lời rõ ràng, tôi biết quy trình vẫn còn lỗ hổng.

## Bài toán mà Nitrobase Beta hướng tới giải quyết

Tôi từng nghĩ sao lưu là một kết quả đầu ra: một tệp `.tar.gz`, một bản dump cơ sở dữ liệu, hay một dòng log báo thành công.

Giờ đây, tôi xem đó là một vòng lặp: tạo đúng bản sao cần thiết, đưa nó ra khỏi vùng rủi ro sự cố, kiểm thử khả năng khôi phục và cập nhật quy trình theo sự thay đổi của ứng dụng.

Đó chính là bài toán mà Nitrobase đang cố gắng giải quyết trong phiên bản Beta: biến sao lưu và khôi phục thành một quy trình trực quan, có thể lặp lại và kiểm thử được, thay vì một mớ tệp tin và câu lệnh chỉ được nhớ tới sau khi sự cố đã xảy ra.

Vì sản phẩm mới ra mắt gần đây, Nitrobase vẫn cần thêm nhiều phản hồi và thử nghiệm trong các môi trường thực tế. Nó không hứa hẹn loại bỏ mọi rủi ro vận hành. Mục tiêu hiện tại đơn giản hơn nhiều: giúp những người tự host chuẩn bị sẵn một lộ trình khôi phục rõ ràng trước khi họ thực sự cần đến nó.

Nếu bạn đang vận hành một ứng dụng self-hosted và chưa từng kiểm thử bản sao lưu mới nhất của mình, hôm nay có lẽ là lúc thích hợp để làm việc đó.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
