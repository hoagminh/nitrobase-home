---
title: "Nút cập nhật tôi muốn có trước khi self-host trên production"
description: "Lần triển khai đầu tiên hiếm khi là lúc khiến tôi lo lắng. Ứng dụng còn mới, chưa có..."
publishedAt: "2026-11-09"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "docker"
  - "webdev"
  - "saas"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F61dj3b2nkjijmxznkpei.png"
featured: false
draft: false
---

Lần triển khai đầu tiên hiếm khi là lúc khiến tôi lo lắng.

Ứng dụng còn mới, dữ liệu chưa nhiều, và nếu có sự cố xảy ra thì tôi thường có thể làm lại từ đầu. Khoảnh khắc đáng ngại chỉ đến vài tháng sau đó, khi ứng dụng đã thực sự đi vào sử dụng và có phiên bản mới ra mắt.

Ở thời điểm đó, “kéo image mới nhất về rồi khởi động lại container” không còn giống một kế hoạch cập nhật hoàn chỉnh nữa.

Sẽ ra sao nếu container mới khởi động lên nhưng không bao giờ đạt trạng thái healthy? Sẽ ra sao nếu một biến môi trường bị thay đổi? Sẽ ra sao nếu bản cập nhật đã migrate cơ sở dữ liệu và image cũ không thể đọc được nữa? Và nếu tôi cần quay lại, tôi phải quay về phiên bản nào và trạng thái dữ liệu nào?

Đây chính là bài toán đằng sau tính năng **cập nhật an toàn hơn (safer updates)** trong Nitrobase.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Tính năng này không hứa hẹn những lần nâng cấp hoàn toàn không có rủi ro. Mục đích của nó hẹp hơn và thực tế hơn: biến mỗi lần cập nhật thành một quy trình minh bạch với phương án khôi phục được chuẩn bị sẵn trước khi bất kỳ thay đổi nào diễn ra.

## Một bản cập nhật là một lần migration nhỏ

Tôi từng nghĩ cập nhật đơn giản là thay thế container image này bằng container image khác. Cách hiểu đó vẫn ổn cho đến khi ứng dụng có dữ liệu bền vững (persistent state).

Một bản cập nhật thực tế có thể thay đổi nhiều thứ cùng lúc:

- container image hoặc source commit;
- các biến môi trường kỳ vọng;
- schema của cơ sở dữ liệu;
- các tệp được lưu trong volume;
- khoảng thời gian ứng dụng cần để sẵn sàng hoạt động;
- hành vi của endpoint kiểm tra health.

Câu lệnh khởi chạy container mới thường là phần dễ nhất. Phần khó là xác định xem bản cập nhật có thành công hay không và biết phải làm gì khi nó thất bại.

Đó là lý do Nitrobase coi một bản cập nhật là một job chứ không phải một câu lệnh Docker đơn lẻ.

## Chuẩn bị đường lùi trước khi tiến bước

Luồng cập nhật mặc định tuân theo một trình tự đơn giản:

1. phát hiện phiên bản template, database image hoặc Git revision mới hơn;
2. tạo bản sao lưu (backup) trước khi thay đổi ứng dụng đang chạy;
3. triển khai phiên bản đã chọn;
4. chờ các bước kiểm tra health check hoàn tất;
5. chỉ giữ lại phiên bản mới khi các kiểm tra đó đạt yêu cầu;
6. chạy chiến lược rollback đã cấu hình khi quá trình triển khai hoặc xác minh thất bại.

Bước quan trọng nhất diễn ra trước khi quá trình cập nhật bắt đầu.

Nếu chỉ nghĩ đến việc khôi phục sau khi triển khai thất bại, tôi có thể phát hiện ra dữ liệu mình cần đã bị thay đổi mất rồi. Việc sao lưu trước giúp biến rollback từ một ý tưởng đầy hy vọng thành một lựa chọn khả thi thực sự.

## “Container đang chạy” là chưa đủ

Docker có thể báo một container đang chạy ngay cả khi ứng dụng bên trong nó chưa thể xử lý request.

Tiến trình có thể vẫn đang khởi động, chờ cơ sở dữ liệu, khởi động lại một worker, hoặc đang trả về lỗi từ API. Vì vậy, việc chuyển hướng traffic chỉ dựa trên trạng thái container có thể biến một lần khởi động lại thành công về mặt kỹ thuật thành một sự cố gián đoạn dịch vụ (outage).

Nitrobase sẽ chờ health check của ứng dụng sau khi triển khai phiên bản mới. Nếu ứng dụng không đạt trạng thái healthy trong khoảng thời gian dự kiến, bản cập nhật được coi là không thành công.

Đây là một điểm khác biệt nhỏ, nhưng nó thay đổi hoàn toàn ý nghĩa của nút cập nhật. Thành công không phải là “Docker đã chấp nhận câu lệnh”. Thành công là “ứng dụng mới có thể thực hiện đúng công việc mà nó được triển khai để làm”.

## Không phải mọi rollback đều có ý nghĩa giống nhau

Một bài học tôi rút ra khi xây dựng quy trình này là rollback ứng dụng và khôi phục dữ liệu là hai thao tác khác nhau.

Với một số bản cập nhật, định dạng dữ liệu vẫn giữ nguyên tính tương thích. Trong trường hợp đó, Nitrobase có thể triển khai lại phiên bản ứng dụng trước đó mà vẫn giữ nguyên dữ liệu.

Những bản cập nhật khác lại thực hiện một migration cơ sở dữ liệu không thể đảo ngược. Việc chạy một image cũ hơn trên schema mới đó có thể khiến tình hình tệ hơn. Với những ứng dụng này, template có thể yêu cầu khôi phục lại bản backup đã chụp trước khi cập nhật.

Nitrobase hỗ trợ ba hướng tiếp cận rollback:

- **Redeploy:** quay lại phiên bản ứng dụng trước đó mà không thay thế dữ liệu của nó.
- **Restore:** khôi phục bản backup trước khi cập nhật trong trường hợp bản nâng cấp có thể đã làm thay đổi dữ liệu theo hướng không tương thích.
- **Manual:** dừng quá trình khôi phục tự động và ghi lại nhật ký rõ ràng cho những trường hợp cần quyết định của người vận hành.

Chiến lược phù hợp tùy thuộc vào từng ứng dụng. Nitrobase không cố giả vờ rằng mọi lỗi đều có thể giải quyết chỉ bằng cách chạy lại container image trước đó.

## Cập nhật tự động vẫn cần có giới hạn

Khi các bản cập nhật thủ công đã có sẵn lộ trình khôi phục, việc cập nhật tự động sẽ bớt đáng sợ hơn—nhưng chúng vẫn cần được kiểm soát chặt chẽ.

Trong Nitrobase, một ứng dụng có thể được cấu hình để áp dụng các bản phát hành patch hoặc minor trong một khung thời gian bảo trì (maintenance window). Cập nhật tự động luôn tạo bản backup trước, và những phiên bản không thể phân tích một cách an toàn sẽ không được tự động áp dụng.

Tôi thích mô hình này hơn là chạy theo `latest` một cách mù quáng. Nó đặt việc tự động hóa vào một phạm vi rõ ràng:

- cấp độ phát hành nào được phép áp dụng;
- khi nào bản cập nhật được phép chạy;
- cách xác minh thành công;
- hành động khôi phục nào sẽ diễn ra khi thất bại.

Tự động hóa rất hữu ích khi nó giúp một quyết định trở nên nhất quán và lặp lại được. Nó trở nên nguy hiểm khi loại bỏ quyền quyết định mà không giữ lại các lớp bảo vệ đi kèm.

## Bài toán mà tính năng này đang cố giải quyết

Self-hosting cho tôi toàn quyền kiểm soát server và dữ liệu, nhưng nó cũng buộc tôi phải chịu trách nhiệm vào khoảnh khắc bản cập nhật gặp sự cố.

Những câu hỏi hóc búa không hề phức tạp, nhưng người ta rất dễ trì hoãn việc trả lời:

- Tôi đã có bản backup mới nhất chưa?
- Bản backup đó có thực sự khôi phục được ứng dụng không?
- Phiên bản nào đang chạy ở thời điểm hiện tại?
- Tôi sẽ xác định phiên bản mới có healthy hay không bằng cách nào?
- Việc quay lui chỉ cần image cũ, hay cần cả dữ liệu cũ nữa?
- Điều gì sẽ xảy ra nếu quá trình triển khai thất bại giữa chừng?

Nitrobase cố gắng đưa những câu trả lời đó vào chính quy trình cập nhật, với nhật ký công việc (job log), bước xác minh health tường minh và chính sách rollback gắn liền với ứng dụng.

## Vẫn là một tính năng Beta

Quy trình này là một phần của Nitrobase Beta, và các ứng dụng thực tế sẽ làm lộ ra những tình huống mà template và môi trường thử nghiệm chưa bao phủ hết.

Một ứng dụng có quá trình migration cơ sở dữ liệu kéo dài, cơ chế health check đặc thù, hoặc định dạng phát hành tùy chỉnh có thể cần cách xử lý khác. Với các workload quan trọng, tôi vẫn sẽ bắt đầu trên một instance staging, kiểm tra kỹ quy trình restore và lên lịch cho lần cập nhật đầu tiên trong khung thời gian bảo trì.

Mục tiêu không phải là làm cho các bản cập nhật trở nên vô hại. Mục tiêu là khiến sự cố trở nên có thể lường trước, quan sát được và khôi phục được.

Đó chính là nút cập nhật tôi mong muốn: không chỉ đơn thuần tiến về phía trước, mà luôn chuẩn bị sẵn đường lùi trước tiên.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
