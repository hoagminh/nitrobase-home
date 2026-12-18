---
title: "Container đang chạy không đồng nghĩa với ứng dụng khỏe mạnh"
description: "Trong một thời gian dài, phản xạ đầu tiên của tôi mỗi khi một ứng dụng self-hosted gặp sự cố luôn là..."
publishedAt: "2026-11-10"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fj2mxvd2vkjdn7lqxd7nm.png"
featured: false
draft: false
---

Trong một thời gian dài, phản xạ đầu tiên của tôi mỗi khi một ứng dụng self-hosted gặp sự cố luôn giống nhau:

```bash
docker ps
```

Nếu container xuất hiện trong danh sách, tôi liền thấy yên tâm. Ứng dụng đang chạy—hoặc ít nhất là Docker bảo vậy.

Sự khác biệt đó quan trọng hơn tôi từng nghĩ.

Một container vẫn có thể đang chạy trong khi ứng dụng bên trong không thể kết nối tới database. Nó có thể tự restart sau mỗi vài phút, trả về lỗi từ API, ngốn gần như toàn bộ bộ nhớ khả dụng, hoặc vẫn tiếp tục chạy trong khi dung lượng ổ đĩa đang âm thầm tiến sát mức 100%.

Đến lúc người dùng báo cho tôi biết một trang không thể truy cập được, vấn đề gốc rễ có thể đã tồn tại hàng giờ đồng hồ trước đó.

Đây chính là bài toán đứng sau tính năng **giám sát và cảnh báo** trong Nitrobase.

Nitrobase chỉ mới ra mắt gần đây và hiện vẫn đang ở giai đoạn **Beta**. Mục tiêu của tính năng này không phải là thay thế một observability stack hoàn chỉnh, mà là trả lời một câu hỏi nhỏ hơn nhưng thiết thực với những ai đang tự vận hành ứng dụng trên VPS của mình:

> Có chuyện gì đang xảy ra trên server này cần tôi chú ý ngay lúc này không?

## Trạng thái “Up” chỉ là một mảnh ghép

Docker cung cấp cho chúng ta nhiều thông tin hữu ích về vòng đời, nhưng trạng thái của một container không đồng nhất với trạng thái của dịch vụ bên trong nó.

Giờ đây, tôi nhìn nhận sức khỏe của một ứng dụng theo nhiều lớp:

1. VPS có thể truy cập được không?
2. Container có đang chạy không?
3. Nó có chạy ổn định không, hay đang bị restart liên tục?
4. Ứng dụng có phản hồi health check không?
5. Server có còn đủ CPU, bộ nhớ và dung lượng ổ đĩa không?

Mỗi lớp đều có thể gặp sự cố một cách độc lập.

Một server có thể vẫn online trong khi một service nào đó đã dừng. Một container có thể đang chạy trong khi HTTP endpoint của nó trả về lỗi. Một ứng dụng có thể vẫn phản hồi bình thường trong khi dung lượng trống trên ổ đĩa của server ít đến mức lần ghi dữ liệu tiếp theo vào database sẽ thất bại.

Chỉ nhìn vào một tín hiệu duy nhất sẽ tạo ra một bức tranh dễ gây an tâm giả tạo nhưng lại thiếu sót.

## Restart loop là những lỗi ngụy trang dưới vỏ bọc “đang hoạt động”

Một restart policy rất hữu ích vì nó giúp khởi động lại tiến trình sau một lỗi tạm thời. Nhưng chính nó cũng có thể che giấu một vấn đề dai dẳng.

Hãy tưởng tượng một service vừa khởi động, kết nối thất bại tới database, thoát ra, rồi lại khởi động lại. Khi bạn kiểm tra nhanh bằng `docker ps`, rất có thể bạn bắt gặp đúng khoảnh khắc ngắn ngủi nó đang chạy. Nhìn từ bên ngoài, mọi thứ trông vẫn bình thường. Nhưng thực tế, nó chưa bao giờ duy trì được trạng thái ổn định đủ lâu để phục vụ ứng dụng một cách đáng tin cậy.

Nitrobase theo dõi số lần restart của container và xem việc restart lặp đi lặp lại là một trạng thái cần được cảnh báo. Trong quá trình triển khai, nền tảng cũng chờ các service duy trì trạng thái sẵn sàng trong một khoảng thời gian ổn định thay vì coi lần khởi động thành công đầu tiên là bằng chứng cho thấy bản release đã hoạt động trơn tru.

Vấn đề mà cơ chế này giải quyết không nằm ở việc đếm số lần restart quá khó. Vấn đề là nhớ để kiểm tra chúng, hiểu chúng trong đúng ngữ cảnh, và nhận ra dấu hiệu bất thường trước khi nó biến thành một sự cố gián đoạn thực sự.

## OOM kill cần một lời giải thích rõ ràng hơn là mã thoát 137

Một trong những trải nghiệm kém hữu ích nhất khi vận hành container là phát hiện một tiến trình vừa thoát với exit code 137.

Con số đó có thể là một manh mối, nhưng nó không trả lời ngay được liệu kernel đã kill container do vượt quá giới hạn bộ nhớ hay tiến trình dừng vì một nguyên nhân khác.

Nitrobase kiểm tra trạng thái container và các sự kiện bộ nhớ của cgroup để xác định tình trạng out-of-memory kill. Khi sự cố xảy ra, cảnh báo có thể chỉ rõ service bị ảnh hưởng cùng mức giới hạn bộ nhớ đã cấu hình cho nó.

Ngữ cảnh đó thay đổi hoàn toàn bước xử lý tiếp theo.

Nếu không có thông tin này, có thể tôi sẽ chỉ restart container rồi ngồi chờ lỗi tương tự lặp lại. Khi có nó, tôi có thể quyết định xem service có cần tăng giới hạn bộ nhớ không, workload có đang tăng đột biến ngoài dự kiến hay ứng dụng đang bị rò rỉ bộ nhớ cần điều tra.

Giám sát phát huy giá trị cao nhất khi nó không chỉ thông báo chung chung rằng “có lỗi xảy ra”, mà còn giúp thu hẹp nguyên nhân.

## Dung lượng ổ đĩa cạn kiệt âm thầm, rồi bùng phát cùng lúc

Các đợt tăng vọt CPU rất dễ thấy và áp lực bộ nhớ thường gây ra triệu chứng ngay lập tức. Còn mức sử dụng ổ đĩa thì dễ bị bỏ qua hơn nhiều.

Database ngày một phình to. Các image cũ tích tụ dần. Log ngày càng nặng. Bản backup được lưu cục bộ mà không bao giờ dọn dẹp. Server vẫn tiếp tục hoạt động, nên chẳng có khoảnh khắc rõ ràng nào buộc ta phải để tâm.

Cho đến khi một thao tác ghi bị lỗi.

Đến lúc đó, biểu hiện lỗi của ứng dụng có thể trông chẳng liên quan gì đến nguyên nhân gốc rễ. Một lỗi database, một lần triển khai thất bại hay một bản backup dở dang đều có thể bắt nguồn từ cùng một nguyên nhân: filesystem đã đầy.

Nitrobase theo dõi mức sử dụng ổ đĩa và bộ nhớ của server, đồng thời gửi cảnh báo khi vượt qua các ngưỡng đã cấu hình. Giá trị ở đây không nằm ở những biểu đồ cầu kỳ, mà là cơ hội để bạn hành động khi server vẫn còn đủ khoảng trống để phục hồi an toàn.

## Cảnh báo phải đi tới đúng nơi tôi vẫn thường theo dõi

Một dashboard giám sát chỉ có ích khi tôi nhớ mở nó lên.

Với một vài ứng dụng self-hosted quy mô nhỏ, tôi không muốn phải mở thêm một trang nữa cả ngày chỉ để canh chừng. Tôi muốn những thay đổi trạng thái quan trọng được gửi thẳng đến kênh mà tôi vẫn kiểm tra hằng ngày.

Nitrobase có thể gửi thông báo qua:

- email;
- Slack;
- Discord;
- Telegram;
- signed webhook phục vụ các luồng tự động hóa tùy chỉnh.

Cách này giúp vòng lặp giám sát luôn đơn giản:

1. Nitrobase kiểm tra server và các container trên đó.
2. Một trạng thái chuyển từ bình thường sang mức cần chú ý.
3. Cảnh báo được ghi nhận và gửi tới kênh đã chọn.
4. Tôi mở bảng điều khiển hoặc kết nối vào server với một lý do rõ ràng để kiểm tra.

Thông báo không phải là kết luận chẩn đoán. Nó là cầu nối giữa thời điểm sự cố xảy ra và lúc có người biết rằng sự cố đó đã xảy ra.

## Tôi không muốn nhận cảnh báo cho mọi chỉ số

Càng nhiều thông báo không có nghĩa là giám sát càng tốt hơn.

Nếu mỗi đợt CPU tăng vọt ngắn ngủi đều biến thành một tin nhắn, rồi sẽ đến lúc tôi phớt lờ luôn kênh thông báo đó. Nếu một cảnh báo cứ lặp đi lặp lại liên tục trong khi cùng một vấn đề vẫn đang tồn tại, tín hiệu hữu ích sẽ biến thành nhiễu.

Những cảnh báo tôi thực sự quan tâm là các thay đổi trạng thái mang ý nghĩa vận hành:

- server mất kết nối;
- một service chạy dài hạn bị dừng;
- một container rơi vào vòng lặp restart;
- xảy ra sự cố OOM kill;
- áp lực ổ đĩa hoặc bộ nhớ vượt qua một ngưỡng đáng lưu ý;
- health check của ứng dụng không còn đạt.

Đây là hướng đi mà tôi muốn tính năng giám sát của Nitrobase theo đuổi: không phải metric nào cũng đáng để làm phiền bạn, nhưng mỗi lần làm phiền đều phải giải thích rõ điều gì đã thay đổi và cần kiểm tra ở đâu.

## Những gì giám sát của Nitrobase không hướng tới

Tôi muốn làm rõ ranh giới của tính năng Beta này.

Nitrobase không cố gắng thay thế Prometheus, Grafana, Loki, OpenTelemetry hay một nền tảng quản lý sự cố chuyên dụng. Những công cụ đó hỗ trợ truy vấn chuyên sâu, phân tích dài hạn, distributed tracing, dashboard tùy biến và định tuyến cảnh báo phức tạp.

Với một hệ thống quy mô lớn, mức độ observability như vậy là điều bắt buộc.

Nitrobase tập trung vào nền tảng vận hành cơ bản cho các ứng dụng đang chạy trên hạ tầng VPS mà chính nó quản lý. Nó biết ứng dụng nào nằm trên server nào, những container nào phải luôn chạy, template định nghĩa health check ra sao và đội ngũ nào cần nhận thông báo.

Ngữ cảnh sẵn có đó giúp Nitrobase đưa ra các cấu hình mặc định hữu ích mà không bắt bạn phải dựng riêng một hệ thống giám sát trước khi triển khai ứng dụng đầu tiên.

## Vấn đề mà tính năng này muốn giải quyết

Phần khó nhất khi self-host ở quy mô nhỏ thường không phải là sửa lỗi, mà là phát hiện lỗi đủ sớm khi cách khắc phục vẫn còn đơn giản.

Tôi muốn biết về một vòng lặp restart trước khi người dùng gặp phải tình trạng lỗi chập chờn. Tôi muốn thấy cảnh báo OOM kill trước khi cứ loay hoay restart đi restart lại cùng một container. Tôi muốn nhận cảnh báo ổ đĩa khi vẫn còn kịp dọn bớt dữ liệu cũ hoặc mở rộng volume.

Trên hết, tôi muốn cụm từ “mọi thứ trông vẫn ổn” mang ý nghĩa nhiều hơn là “tên container có hiện ra trong `docker ps`”.

Tính năng giám sát của Nitrobase hướng tới việc gom các tín hiệu rời rạc từ server thành một tập hợp nhỏ các trạng thái có thể hành động ngay, hiển thị trên một giao diện thống nhất và gửi thẳng đến những kênh mà đội ngũ của bạn vẫn sử dụng.

Đây vẫn là một tính năng Beta và cần được kiểm thử thêm trên nhiều nhà cung cấp VPS, loại workload và container stack khác nhau. Ngưỡng cảnh báo phù hợp với ứng dụng này có thể lại gây nhiễu cho ứng dụng khác, và health check cũng chỉ hữu ích ngang với những gì nó thực sự kiểm tra được.

Nhưng có một nguyên tắc mà tôi luôn muốn giữ vững:

> Một nền tảng self-hosting hữu ích không chỉ giúp triển khai ứng dụng, mà còn phải cho bạn biết khi nào ứng dụng đó âm thầm ngừng hoạt động khỏe mạnh.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
