---
title: "Cron chỉ là phần dễ: Chạy tác vụ định kỳ an toàn bên trong container"
description: "Tôi muốn bổ sung tính năng tác vụ định kỳ vào Nitrobase vì hầu như mọi ứng dụng thực tế rồi cũng sẽ cần..."
publishedAt: "2026-11-19"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "containers"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F27jkv5mwsgdnrv73zor5.png"
featured: false
draft: false
---

Tôi muốn bổ sung tính năng tác vụ định kỳ (scheduled tasks) vào Nitrobase vì hầu như mọi ứng dụng thực tế rồi cũng sẽ cần đến nó.

Một ứng dụng Laravel cần dọn dẹp các session cũ. Một service Node.js gửi email tổng hợp định kỳ. Một sản phẩm dùng cơ sở dữ liệu cần xuất hóa đơn. Một công cụ nội bộ nhỏ import file CSV mỗi đêm.

Thoạt đầu, tính năng này nghe có vẻ cực kỳ đơn giản:

```text
cron expression + command = scheduled task
```

Nhưng rồi tôi bắt đầu đặt câu hỏi: chuyện gì sẽ xảy ra nếu lệnh được kích hoạt đúng lúc đang deploy, chạy mãi không dừng, ngốn hết bộ nhớ, in ra mật khẩu, hoặc nhắm vào một container không còn chạy nữa?

Bộ phân tích cú pháp cron (cron parser) hóa ra lại là phần dễ nhất.

Phần cốt lõi thực sự của tính năng nằm ở việc quyết định các tác vụ định kỳ phải vận hành như thế nào khi đặt cạnh phần còn lại của ứng dụng.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Tính năng tác vụ định kỳ được thiết kế để giải quyết một bài toán thực tế: chạy các lệnh lặp lại của ứng dụng ngay từ nơi vốn đã nắm rõ ứng dụng nằm ở đâu, service nào chịu trách nhiệm thực thi, và hiện tại ứng dụng đó có đang ở trạng thái an toàn để tác động hay không.

## Dòng cấu hình cron truyền thống bị mất ngữ cảnh

Trên một VPS đơn lẻ, tôi luôn có thể SSH vào và viết một dòng như thế này:

```cron
0 3 * * * docker exec my-app php artisan reports:daily
```

Nó chạy được, nhưng dòng lệnh này lại âm thầm phụ thuộc vào những thông tin chỉ nằm trong đầu tôi:

- đúng server;
- tên container hiện tại;
- service chứa lệnh cần chạy;
- lịch trình deploy;
- thời gian chạy tối đa có thể chấp nhận được;
- nơi ghi nhận stdout và stderr;
- ai sẽ nhận thông báo khi tác vụ thất bại.

Sáu tháng sau, ứng dụng có thể đã chuyển sang một VPS khác trong khi dòng cron cũ vẫn nằm trơ ở đó. Container có thể đã bị đổi tên. Một đồng nghiệp có thể deploy lại ứng dụng lúc 03:00 mà không hề hay biết có một job tạo báo cáo đang chạy dở dang.

Lệnh thì đã được tự động hóa, nhưng ngữ cảnh vận hành của nó thì không.

```text
System cron knows:       "run this text at 03:00"

Nitrobase also knows:    which app
                         which server
                         which service
                         whether the app is running
                         whether deploy or backup is active
                         who may inspect the output
```

Chính phần ngữ cảnh bổ sung đó là nơi một control plane phát huy giá trị.

## Tác vụ chạy bên trong service, không bao giờ chạy trên host

Ranh giới đầu tiên tôi muốn đặt ra rất đơn giản: một tác vụ của ứng dụng không được phép biến thành một lệnh root trá hình trên VPS.

Các tác vụ của Nitrobase chạy thông qua `docker exec` bên trong một service container được chọn. Chúng không thực thi trực tiếp trên máy host.

```text
Nitrobase scheduler
        |
        | docker exec
        v
Selected app service
        |
        v
Application command

Host shell access: no
```

Cách này khớp với tư duy quen thuộc của các lập trình viên khi làm việc với các lệnh ứng dụng.

```text
php artisan queue:prune-batches
bin/rails runner "Report.generate"
node scripts/send-digest.js
python manage.py clearsessions
```

Lệnh sẽ chạy với đúng hệ thống tệp, biến môi trường, các gói cài đặt, user và giới hạn tài nguyên của container đó. Nếu image của ứng dụng không có sẵn một chương trình nào đó, tác vụ định kỳ cũng không thể tự dưng mượn bản cài trên máy host để dùng.

Giới hạn này là có chủ đích. Tác vụ thuộc về ứng dụng, vì vậy nó phải nằm gọn trong ranh giới runtime của ứng dụng đó.

## Tham số trực tiếp và shell script là hai công cụ khác nhau

Nitrobase hỗ trợ hai chế độ chạy lệnh.

Chế độ đơn giản và an toàn hơn là danh sách tham số (argument list):

```text
Program: php
Argument: artisan
Argument: reports:daily
Argument: --quiet
```

Về mặt cấu trúc, danh sách này sẽ trở thành:

```text
["php", "artisan", "reports:daily", "--quiet"]
```

Mỗi mục được giữ nguyên như một tham số độc lập. Sẽ không có shell expansion, pipe, chuyển hướng (redirection), hay việc vô tình diễn giải các ký tự đặc biệt như `;` và `$()`.

Chế độ shell tồn tại cho những tác vụ thực sự cần đến các hành vi của shell:

```sh
php artisan cache:prune && php artisan reports:daily
```

| Chế độ | Phù hợp nhất cho | Diễn giải qua shell |
|---|---|---:|
| Danh sách tham số | Một chương trình với các tham số tường minh | Không |
| Shell script | Pipe, chuyển hướng, biến môi trường, nhiều lệnh nối tiếp | Có |

Tôi luôn ưu tiên chế độ danh sách tham số bất cứ khi nào nó diễn đạt được công việc cần làm. Chế độ shell rất hữu ích, nhưng nó cũng đẩy trách nhiệm xử lý dấu ngoặc kép (quoting), mở rộng biến (expansion) và bảo vệ secret sang phía người vận hành.

## Điều gì xảy ra nếu quá trình deploy bắt đầu cùng lúc?

Đây là câu hỏi đầu tiên biến yêu cầu “thêm cron” thành một tính năng vận hành thực thụ.

Hãy hình dung một tác vụ bắt đầu dựng lại search index đúng lúc quá trình deploy thay thế container của nó. Hoặc quá trình backup tạm ngưng các luồng ghi vào cơ sở dữ liệu ngay khi một tác vụ import định kỳ đang chèn dữ liệu.

Chạy song song cả hai sẽ dẫn đến kết quả khó lường. Nitrobase vốn đã có cơ chế khóa (lock) cho các thao tác trên server và ứng dụng, nên các tác vụ định kỳ cũng dùng chung tầng điều phối này.

```text
03:00 scheduled task becomes due
              |
              v
     Is the app/server busy?
          /           \
        no             yes
        |               |
        v          task policy
      run          /          \
                 skip         queue
                  |             |
            record reason   wait for idle
```

Mỗi tác vụ có thể chọn một chính sách xử lý xung đột (collision policy):

- **Skip (Bỏ qua)** ghi nhận rằng lượt chạy đã không diễn ra vì server đang bận.
- **Queue (Xếp hàng)** chờ cho đến khi thao tác đang xung đột nhả lock, tối đa theo thời gian chờ đã cấu hình.

Không có chính sách nào đúng cho mọi trường hợp.

Với một tác vụ làm mới cache chạy mỗi năm phút, bỏ qua một lượt có thể chẳng sao cả. Nhưng với quy trình xuất hóa đơn hằng ngày, chờ đợi sẽ an toàn hơn nhiều so với việc âm thầm đánh mất công việc của cả một ngày.

Điểm quan trọng là sự xung đột trở thành một trạng thái có thể quan sát được, chứ không phải một cuộc tranh chấp ngầm (race condition) giữa hai tiến trình shell không liên quan.

## “Skipped” không giống với “failed”

Ban đầu tôi nghĩ một lượt chạy chỉ cần ba trạng thái: đang chạy (running), thành công (success) và thất bại (failed).

Nhiêu đó không đủ để giải thích điều gì đã thực sự xảy ra.

Nitrobase ghi nhận các kết quả sau:

| Trạng thái | Ý nghĩa |
|---|---|
| `success` | Lệnh kết thúc bình thường với mã thoát 0 |
| `failed` | Lệnh kết thúc với mã thoát khác 0 |
| `skipped` | Ứng dụng không khả dụng hoặc chính sách lock đã ngăn lượt chạy |
| `timeout` | Lệnh vượt quá thời gian chạy cho phép |
| `oom` | Container bị kill do vượt quá giới hạn bộ nhớ |
| `killed` | Một tín hiệu (signal) khác đã kết thúc lệnh vì lý do khác |

Những sự phân biệt này làm thay đổi cách chúng ta phản ứng và xử lý.

```text
failed  -> inspect application error
timeout -> inspect workload or raise the time limit
oom     -> inspect memory use and container limit
skipped -> inspect scheduling and lock policy
killed  -> inspect signals and container lifecycle
```

Đánh đồng cả năm trường hợp thành “cron thất bại” sẽ che mất đúng thông tin cần thiết để khắc phục sự cố.

## Timeout cần có hai lớp ranh giới

Một lệnh chạy định kỳ không thể được phép chạy mãi mãi chỉ vì không có ai ngồi canh nó.

Nitrobase áp dụng timeout ngay bên trong container khi image có sẵn shell và tiện ích `timeout` cần thiết. Đồng thời, nó cũng đặt một ngưỡng thời gian phía host bao quanh quá trình thực thi Docker.

```text
Application command
        |
        +-- in-container timeout
        |
        +-- host-side Docker execution timeout
```

Timeout lớp trong có thể ngắt tiến trình ứng dụng một cách gọn gàng. Timeout lớp ngoài đảm bảo bản thân job của control plane không bị treo cứng nếu Docker client hoặc container gặp hành vi bất thường.

Các image không có shell vẫn hoạt động bình thường ở chế độ tham số trực tiếp; chúng chỉ đơn giản dựa vào ranh giới thực thi lớp ngoài.

Giới hạn chạy mặc định là năm phút, và hệ thống cài đặt có thể cấu hình mức tối đa riêng. Một tác vụ thực sự cần thời gian dài hơn có thể yêu cầu tăng thêm trong phạm vi giới hạn đó.

Mục tiêu không phải là đoán ra khoảng thời gian hoàn hảo, mà là biến việc “không giới hạn thời gian” thành một quyết định có chủ đích thay vì một mặc định vô tình.

## Mã thoát không phải lúc nào cũng giải thích được lỗi OOM kill

Một tiến trình bị ngắt do tràn bộ nhớ trông có thể giống hệt một lỗi signal thông thường. Docker cũng có cờ `OOMKilled`, nhưng cờ này có thể vẫn giữ trạng thái cũ từ một sự cố trước đó cho đến khi container được khởi động lại.

Để tránh quy kết nhầm cho lượt chạy hiện tại, Nitrobase kiểm tra bộ đếm OOM-kill trong cgroup của container trước và sau khi chạy lệnh khi cgroup v2 cung cấp chỉ số này.

```text
OOM counter before run:  4
OOM counter after run:   5
                         ^
                         this run caused an OOM kill
```

Khi bộ đếm không khả dụng, hệ thống sẽ lùi về cơ chế theo dõi sự thay đổi trạng thái của Docker.

Đây là một chi tiết cài đặt nhỏ, nhưng nó mang lại thông báo hữu ích hơn rất nhiều so với dòng “process exited 137”.

## Output rất hữu ích, cho đến khi nó làm rò rỉ secret

Khi một tác vụ gặp lỗi vào ban đêm, output của nó thường là thứ đầu tiên tôi cần xem vào sáng hôm sau.

Nitrobase stream output của tác vụ vào log job thông thường và giữ lại phần đuôi (tail) có giới hạn dung lượng cùng với lịch sử chạy. Lịch sử này cho biết tác vụ được chạy thủ công hay theo lịch, bắt đầu lúc nào, chạy trong bao lâu, mã thoát và trạng thái cuối cùng.

Nhưng output của ứng dụng có thể chứa những giá trị nhạy cảm:

```text
Connecting with DATABASE_URL=postgres://user:password@db/app
```

Trước khi lưu output của tác vụ xuống đĩa, Nitrobase sẽ che (mask) các giá trị secret đã biết của ứng dụng. Bộ che dữ liệu cũng tính đến trường hợp một giá trị bị cắt ngang qua nhiều chunk dữ liệu stream chứ không giả định mỗi chunk luôn là một dòng hoàn chỉnh.

Đây là một lớp phòng vệ bổ sung, chứ không phải sự đảm bảo tuyệt đối.

Ứng dụng có thể biến đổi secret, chỉ in ra một phần, mã hóa nó, hoặc nạp một thông tin xác thực lúc runtime mà Nitrobase không hề biết. Một lệnh định kỳ an toàn ngay từ đầu vẫn nên tránh việc in thông tin nhạy cảm ra output.

```text
Best:       command never prints the secret
Fallback:   known secret is masked from captured output
Still bad:  relying on redaction as the only protection
```

Dung lượng output cũng được giới hạn. Việc chỉ giữ phần cuối giúp ngăn một tác vụ in quá nhiều log làm phình cơ sở dữ liệu của panel vô hạn, trong khi vẫn bảo toàn được đoạn log có khả năng cao nhất chứa thông báo lỗi cuối cùng.

## Chạy thủ công giúp kiểm thử lịch trình dễ dàng hơn

Đợi đến 03:00 sáng chỉ để phát hiện ra một lỗi gõ nhầm không phải là một quy trình làm việc tốt.

Mọi tác vụ đều có thể được kích hoạt thủ công. Lượt chạy thủ công sử dụng cùng một ranh giới container, cơ chế điều phối lock, timeout, xử lý output và phân loại trạng thái y hệt như một lượt chạy theo lịch.

Điều đó có nghĩa là vòng lặp thiết lập hiệu quả sẽ là:

1. Chọn service.
2. Nhập lệnh theo chế độ danh sách tham số hoặc shell.
3. Thiết lập timeout và chính sách khi server bận.
4. Chạy thử thủ công.
5. Kiểm tra output và trạng thái thoát.
6. Bật lịch chạy cron.

Chạy thử thủ công không thể chứng minh tác vụ sẽ luôn thành công mãi mãi, nhưng nó bắt được những lỗi cấu hình phổ biến nhất mà không cần tạo thêm một luồng thực thi thứ hai.

## Các giới hạn về lịch trình đều có chủ đích

Nitrobase kiểm tra tính hợp lệ của biểu thức cron 5 trường và từ chối các lịch chạy dày hơn mức tối thiểu đã cấu hình. Mặc định, ngưỡng tối thiểu này là năm phút.

Hệ thống cũng giới hạn số lượng tác vụ trên mỗi ứng dụng và chỉ lưu giữ một số lượng lượt chạy gần nhất theo cấu hình.

Những giới hạn này nhằm tránh biến Nitrobase thành một hệ thống hàng đợi công việc (job queue) tải cao.

```text
Scheduled tasks are good for:
  - nightly cleanup
  - periodic reports
  - regular application maintenance
  - small imports and synchronizations

They are not a replacement for:
  - millisecond scheduling
  - distributed queues
  - thousands of concurrent jobs
  - workflow orchestration with dependencies
```

Nếu một ứng dụng cần cơ chế thử lại (retry), kiểm soát đồng thời (concurrency), độ ưu tiên công việc và xử lý bền vững cho từng phần tử, phần logic đó thuộc về một hệ thống queue hoặc workflow chuyên dụng bên trong ứng dụng.

Nitrobase đảm nhận việc kích hoạt định kỳ và ranh giới vận hành cho tác vụ đó. Nó không cố đóng vai một nền tảng xử lý job phân tán.

## Khởi động lại scheduler cũng là một ranh giới

Bộ lập lịch (scheduler) chạy bên trong tiến trình của Nitrobase và đăng ký các tác vụ đang bật mỗi khi panel khởi động. Các lượt chạy bị lỡ trong thời gian hệ thống ngừng hoạt động sẽ không được chạy bù sau đó.

Tôi nghĩ hành vi này rất đáng được nêu rõ ngay từ đầu.

Tự động chạy bù nghe có vẻ hữu ích, nhưng việc chạy dồn hàng loạt lệnh bảo trì bị lỡ cùng lúc sau sự cố server có thể còn tệ hơn là bỏ qua chúng. Một số lệnh không có tính lũy đẳng (idempotent). Một số lệnh khác thì không còn phù hợp khi đã qua khung giờ dự kiến.

Nếu một tác vụ bắt buộc phải chạy đúng một lần bất chấp thời gian ngừng hoạt động, chính ứng dụng đó phải tự lưu trạng thái bền vững và quyết định phần việc nào còn dang dở. Bộ lập lịch không nên tự ý đoán.

## Danh sách kiểm tra của tôi cho một tác vụ container định kỳ

Trước khi bật một tác vụ mới, giờ đây tôi luôn tự hỏi:

- [ ] Lệnh đã chạy đúng trong service cần thiết chưa?
- [ ] Có thể dùng danh sách tham số trực tiếp thay cho shell script không?
- [ ] Chạy lặp lại nhiều lần có an toàn không?
- [ ] Nên bỏ qua (skip) hay xếp hàng chờ (queue) khi đang có deploy hoặc backup?
- [ ] Thời gian timeout hợp lý là bao nhiêu?
- [ ] Điều gì xảy ra nếu tiến trình vượt quá giới hạn bộ nhớ của container?
- [ ] Lệnh có in ra thông tin xác thực, token hay dữ liệu cá nhân không?
- [ ] Output có đủ ngắn gọn để hữu ích khi kiểm tra không?
- [ ] Ai sẽ nhận thông báo khi tác vụ thất bại hoặc bị bỏ qua?
- [ ] Đã chạy thử thủ công thành công chưa?
- [ ] Nếu panel offline và bị lỡ một lượt chạy thì có chấp nhận được không?

Biểu thức cron chỉ là một gạch đầu dòng trong đó vì nó hiếm khi là phần khó nhất.

## Bài toán mà tính năng này hướng tới giải quyết

Tôi không xây dựng tính năng tác vụ định kỳ vì việc viết một dòng crontab quá khó.

Tôi xây dựng nó vì một dòng crontab nằm ngoài nền tảng ứng dụng sẽ không thể biết khi nào ứng dụng đang được di chuyển, deploy, backup, dừng hoạt động, đổi tên hay gặp lỗi thiếu bộ nhớ.

Nitrobase vốn đã nắm giữ toàn bộ ngữ cảnh vận hành đó. Đưa các lệnh lặp lại vào cùng một mô hình đồng nghĩa với việc tác vụ có thể đi theo ứng dụng và tuân thủ chung các ranh giới an toàn.

```text
schedule
   + container identity
   + app/server locks
   + timeout
   + classified outcome
   + bounded, masked output
   + run history and notifications
   = an operational task, not just a cron line
```

Đây vẫn là một bản triển khai Beta, và các workload thực tế sẽ còn làm lộ ra những tình huống mà tôi chưa từng gặp. Tôi đặc biệt mong nhận được phản hồi về chính sách xử lý xung đột, hành vi với các lượt chạy bị lỡ, các lệnh bảo trì chạy dài, cũng như dung lượng output đáng giữ lại.

Bài học rút ra cho đến lúc này rất đơn giản:

> Lên lịch cho một lệnh thì dễ. Lên lịch cho nó mà không bỏ quên mọi thứ xung quanh lệnh đó mới là tính năng thực sự.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
