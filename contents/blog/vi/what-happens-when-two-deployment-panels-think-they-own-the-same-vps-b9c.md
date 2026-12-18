---
title: "Điều gì xảy ra khi hai panel triển khai cùng cho rằng chúng sở hữu chung một VPS?"
description: "Việc kết nối một panel triển khai với VPS rất dễ dàng. Chỉ cần cấp cho nó một địa chỉ, một SSH key và quyền..."
publishedAt: "2026-11-20"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fcrfy4sz2hoswr9i9ca0z.png"
featured: false
draft: false
---

Việc kết nối một panel triển khai với VPS rất dễ dàng.

Chỉ cần cấp cho nó một địa chỉ, một SSH key và quyền cài đặt Docker. Vài phút sau, panel đã có thể triển khai ứng dụng, cấu hình Traefik, tạo network và quản lý volume.

Câu hỏi khó chịu sẽ đến sau đó:

> Điều gì xảy ra khi một panel thứ hai kết nối vào cùng server đó và tin rằng toàn bộ hạ tầng kia cũng thuộc về nó?

Đây không phải là một xung đột đa người dùng thông thường. Cả hai panel đều có thể có quyền root. Cả hai đều có thể tin rằng database của mình đang lưu trạng thái mong muốn (desired state). Và cả hai đều có khả năng “sửa chữa” server cho đến khi nó khớp với trạng thái đó.

Một panel cập nhật Traefik. Panel kia lại đổi ngược nó về. Một panel xóa một container vì không tìm thấy trong database của mình. Panel kia lại tạo lại nó. Một màn hình dọn dẹp nhìn thấy một volume lạ và đề xuất xóa bỏ.

Từng câu lệnh riêng lẻ có thể đều đúng. Nhưng giả định về quyền sở hữu thì không.

Vấn đề này đã định hình nên cơ chế xác định quyền sở hữu server (server-ownership) trong **Nitrobase**.

Nitrobase mới ra mắt gần đây và hiện vẫn đang ở giai đoạn **Beta**. Mục tiêu của tính năng này tuy nhỏ nhưng rất quan trọng: trước khi thay đổi một VPS được quản lý, cần xác định rõ instance Nitrobase nào được phép thao tác trên đó — và từ chối nếu câu trả lời lại chỉ về một nơi khác.

## Phiên bản nguy hiểm của “trạng thái mong muốn”

Một panel triển khai thông thường hoạt động dựa trên hai góc nhìn về hệ thống:

```text
Panel database                 Actual VPS
--------------                 ----------
App A should run        <-->   containers
domain.example.com      <-->   Traefik routes
database volume exists  <-->   Docker volumes
backup runs nightly     <-->   files and schedules
```

Panel sẽ so sánh hai góc nhìn này và thực hiện các tác vụ để đưa server tiến về trạng thái mong muốn của nó.

Mô hình này hoạt động trơn tru khi chỉ có một control plane giữ quyền quyết định.

Giờ hãy thêm một panel nữa:

```text
Panel Alpha ---------\
                      >---- Same VPS
Panel Beta ----------/
```

Alpha không biết Beta đã triển khai những gì. Beta cũng không biết Alpha vẫn còn cần những tài nguyên nào. Việc không có mặt trong database của một panel không có nghĩa là tài nguyên đó bị bỏ rơi.

Điều này dẫn đến một nguyên tắc mà giờ đây tôi coi là nền tảng:

> “Tôi không nhận ra tài nguyên này” không phải là bằng chứng cho thấy tôi được phép xóa nó.

## Kết nối SSH không chứng minh quyền sở hữu

Kết nối thành công với quyền root chỉ chứng minh khả năng thực thi, chứ không chứng minh thẩm quyền.

Một SSH key cho Nitrobase biết rằng nó *có thể* chạy lệnh. Nó không cho Nitrobase biết liệu đã có một bản cài đặt khác đang quản lý server đó hay chưa.

```text
SSH authentication answers:  “May I enter this machine?”

Ownership answers:           “May this panel manage these resources?”
```

Đó là hai câu hỏi tách biệt, vì vậy Nitrobase cần một định danh tách biệt.

Mỗi bản cài đặt panel đều có một instance ID. Các tài nguyên do panel đó tạo ra hoặc tiếp quản đều mang ID này tại nhiều vị trí trên server.

## Quyền sở hữu cần nhiều hơn một marker

Một marker đơn lẻ rất dễ bị tổn thương vì hạ tầng có nhiều vòng đời khác nhau.

Một container có thể bị tạo lại. Một thư mục ứng dụng vẫn có thể tồn tại sau khi các container của nó đã bị xóa. Traefik có thể vẫn đang chạy trong khi database của panel tạm thời không khả dụng. Các bản cài đặt cũ hơn có thể chứa những tài nguyên được tạo từ trước khi cơ chế theo dõi quyền sở hữu ra đời.

Nitrobase ghi nhận quyền sở hữu ở ba cấp độ:

| Tài nguyên | Bản ghi quyền sở hữu |
|---|---|
| Thư mục gốc của server được quản lý | Tệp marker `instance-id` |
| Các container Traefik và ứng dụng | Docker label `nitrobase.instance` |
| Thư mục ứng dụng | Marker dành riêng `.nitrobase-instance` |

Kết quả không phải là một hệ thống đồng thuận phân tán hoàn hảo. Nó là một tập hợp các tín hiệu bền vững được đặt ngay bên cạnh những thứ mà panel có thể sẽ chỉnh sửa hoặc xóa về sau.

```text
/etc/nitrobase/
├── instance-id                 -> panel instance
└── apps/
    └── my-app-ab12cd34/
        ├── .nitrobase-instance -> app-folder owner
        ├── compose.yml
        └── data/

Docker container labels:
nitrobase.instance=<instance-id>
```

Tên của các tệp marker được giữ cố định và dành riêng để một template ứng dụng không thể vô tình ghi đè hoặc mount đè lên chúng.

## Việc kiểm tra diễn ra trước khi thay đổi

Một cảnh báo về quyền sở hữu chỉ hiện ra sau khi quá trình bootstrap đã ghi đè cấu hình proxy thì đã quá muộn.

Trước khi Nitrobase bootstrap một server, nó kiểm tra marker ở thư mục gốc được quản lý và label quyền sở hữu trên Traefik. Nếu một trong hai chứa một instance ID khác, thao tác sẽ bị từ chối ngay trước bước đầu tiên làm thay đổi server.

```text
Connect to VPS
     |
Read root marker + Traefik label
     |
     +-- no foreign owner --> continue
     |
     +-- foreign owner ----> refuse
```

Ranh giới quyền sở hữu tương tự cũng được áp dụng cho các thao tác về sau có khả năng làm thay đổi server, bao gồm việc triển khai và cấu hình định tuyến (routing).

Chi tiết đó rất quan trọng vì quyền sở hữu không phải là thứ chỉ kiểm tra một lần khi mới thêm server. Một server có thể được khôi phục từ snapshot, di chuyển giữa các môi trường, hoặc được kết nối với một panel khác sau lần bootstrap ban đầu.

Bản thân server vẫn là nguồn bằng chứng xác thực nhất cho biết ai hiện đang nắm giữ thư mục gốc do Nitrobase quản lý.

## Sự từ chối diễn ra như thế nào

Giả sử Panel Alpha có instance ID là `alpha-01` và đã bootstrap một VPS từ trước.

Panel Beta kết nối vào bằng một root SSH key hoàn toàn hợp lệ.

```text
Panel Beta expects:  beta-07
Server marker says:  alpha-01

Result: deployment refused
```

Nitrobase báo cáo rằng một instance khác đang quản lý server thay vì cố gắng hợp nhất trạng thái của hai control plane.

Điều này có thể gây đôi chút bất tiện trong quá trình migration, nhưng việc âm thầm cùng tồn tại còn tệ hơn nhiều. Nếu cả hai panel đều có thể độc lập cập nhật reverse proxy, các route, network và thư mục ứng dụng, sẽ không còn một định nghĩa đáng tin cậy nào về trạng thái “hiện tại” nữa.

Việc từ chối biến một trạng thái hạ tầng mơ hồ thành một quyết định quản trị rõ ràng.

## Tiếp quản không nên là một tác dụng phụ ngoài ý muốn

Có những lý do chính đáng để chuyển giao thẩm quyền:

- panel cũ đã bị mất;
- database của nó được khôi phục sang một bản cài đặt mới;
- một panel staging đang được nâng cấp lên chính thức;
- quản trị viên chủ đích thay thế một control plane này bằng một control plane khác.

Nhưng “tôi có SSH key” vẫn không phải là bằng chứng đủ mạnh để tự động thực hiện việc tiếp quản.

Trình tự an toàn sẽ gần với quy trình sau hơn:

```text
1. Stop the old panel permanently
2. Recover or verify its desired state
3. Confirm which applications exist on the VPS
4. Explicitly transfer ownership
5. Let the new panel converge the server
```

Nitrobase hỗ trợ một luồng tiếp quản tường minh (explicit takeover) trong quá trình bootstrap. Đây là một ngoại lệ có chủ đích so với quy tắc từ chối thông thường, chứ không phải phương án dự phòng tự kích hoạt chỉ vì panel mới không hiểu được marker cũ.

Sự phân biệt này giúp phòng tránh một sai lầm vận hành phổ biến: dùng một panel mới để “kiểm tra thử” một server đang chạy rồi vô tình biến việc kiểm tra đó thành quyền kiểm soát.

## Tài nguyên ứng dụng cũng cần định danh riêng

Marker ở cấp server trả lời cho câu hỏi ai đang quản lý thư mục gốc Nitrobase và Traefik. Việc dọn dẹp (cleanup) cần một câu trả lời cụ thể hơn: ai đã tạo ra thư mục ứng dụng này và các container của nó?

Nitrobase gắn instance label vào các container thông qua quá trình chuyển đổi Compose mà nó vốn đã áp dụng khi triển khai. Đồng thời, nó cũng ghi instance marker vào thư mục gốc của từng ứng dụng.

Điều này cho phép tác vụ quét tài nguyên mồ côi (orphan scan) phân loại tài nguyên thành ba nhóm:

| Phân loại | Ý nghĩa | Cho phép xóa tự động? |
|---|---|---:|
| `self` | Thuộc sở hữu của instance panel này | Chỉ khi thỏa mãn thêm các kiểm tra an toàn khác |
| `foreign` | Có tồn tại một instance ID khác | Không |
| `unknown` | Không ghi nhận chủ sở hữu hợp lệ | Mặc định là không |

Nhóm `unknown` đặc biệt quan trọng.

Unknown có thể mang nhiều ý nghĩa:

- ứng dụng được tạo từ trước khi có ownership marker;
- thư mục được sao chép thủ công;
- một marker đã bị xóa;
- một công cụ khác đã tạo ra các tài nguyên tương tự;
- panel hiện tại chỉ có bằng chứng chưa đầy đủ.

Không có trường hợp nào trong số đó đồng nghĩa với “an toàn để xóa”.

```text
Known to be mine      -> potentially manageable
Known to be foreign   -> leave it alone
Unknown               -> also leave it alone
```

Sự không chắc chắn được xem là lý do để giữ lại dữ liệu.

## Tại sao volume kế thừa quyền sở hữu từ project

Thoạt nhìn, việc gắn trực tiếp một instance label lên mọi Docker volume có vẻ đơn giản hơn.

Nitrobase chủ đích tránh phụ thuộc vào cách đó.

Các label của Docker volume về cơ bản là bất biến trong vòng đời mà Compose kỳ vọng. Việc thay đổi chúng có thể khiến Compose yêu cầu tạo lại volume — đúng kiểu hành vi mà quá trình chuyển giao quyền sở hữu phải tránh bằng mọi giá khi volume đang chứa dữ liệu ứng dụng.

Thay vào đó, một named volume được liên kết với Compose project của nó, và quyền sở hữu của project được suy ra từ thư mục ứng dụng cùng các container đã được gắn label.

```text
App folder marker ----\
                       >---- Compose project ---- named volumes
Container labels -----/
```

Cách này ít trực quan hơn so với việc gắn label cho mọi đối tượng, nhưng nó tránh biến việc sửa chữa metadata thành một thao tác gây mất dữ liệu.

Hệ thống quản lý quyền sở hữu an toàn nhất không phải là hệ thống có nhiều label nhất. Đó là hệ thống không phá hủy dữ liệu trong lúc cố gắng hoàn thiện các label của mình.

## Dọn dẹp mới là lúc quyền sở hữu thực sự phát huy tác dụng

Metadata về quyền sở hữu rất dễ mô tả lúc triển khai. Giá trị thực sự của nó chỉ lộ rõ khi xóa bỏ.

Chế độ xem tài nguyên mồ côi (orphan view) của Nitrobase có thể tìm ra các thư mục ứng dụng, các container đã gắn label và các volume không còn tương ứng với ứng dụng nào trong database của panel hiện tại.

Nhưng nó không đánh đồng “không có trong database của tôi” với “của tôi để xóa sạch”.

Trước khi gỡ bỏ một tài nguyên mồ côi, Nitrobase kiểm tra lại một lần nữa:

1. tài nguyên đó vẫn không có mặt trong danh sách ứng dụng mà panel biết;
2. phân loại chủ sở hữu của nó nằm trong diện được phép;
3. không có container nào trong project đó đang chạy;
4. quản trị viên đã nhập đúng chuỗi xác nhận bắt buộc;
5. trạng thái không hề thay đổi giữa lúc xem trước và lúc chạy tác vụ thực tế.

Các tài nguyên `foreign` sẽ bị từ chối.

Những tài nguyên không có chủ sở hữu được ghi nhận đòi hỏi một luồng xử lý chặt chẽ hơn, chỉ dành riêng cho quản trị viên cấp instance cùng một cụm từ xác nhận tường minh. Giao diện cũng sẽ cảnh báo rằng chúng có thể thuộc về một panel khác hoặc đã tồn tại từ trước khi có ownership marker.

Ngay cả khi đó, đây vẫn là một quyết định chấp nhận rủi ro của con người — chứ không phải bằng chứng do phần mềm tự tạo ra.

## Label không phải là ranh giới bảo mật trước quyền root

Điều quan trọng là không nên thần thánh hóa cơ chế này.

Một quản trị viên có quyền root có thể sửa các tệp marker, tạo lại container hoặc thay đổi Docker label. Một panel thứ hai mang tính phá hoại với quyền root không giới hạn có thể phớt lờ mọi tín hiệu quyền sở hữu.

Cơ chế này được thiết kế để ngăn ngừa xung đột control plane ngoài ý muốn và việc dọn dẹp thiếu an toàn giữa các bản cài đặt Nitrobase hợp tác với nhau.

Nó không bảo vệ server khỏi một kẻ tấn công vốn đã chiếm được quyền kiểm soát host.

```text
Protects against:
  ✓ accidental double management
  ✓ mistaken cleanup by another Nitrobase panel
  ✓ treating unknown resources as disposable

Does not protect against:
  ✗ malicious root access
  ✗ manual deletion outside Nitrobase
  ✗ forged or edited ownership markers
```

Ranh giới bảo mật vẫn nằm ở chính VPS và thông tin xác thực root của nó. Ownership marker chỉ bổ sung thêm lớp an toàn vận hành bên trong ranh giới đó.

## Khôi phục và quyền sở hữu có mối liên hệ chặt chẽ

Tính năng này cũng giải thích tại sao việc khôi phục một control plane không chỉ đơn thuần là import một database.

Panel được khôi phục phải biết mình là sự tiếp nối của instance cũ hay là một thẩm quyền mới đang cố gắng tiếp quản. Nếu hai bản sao của cùng một panel cùng hoạt động, cả hai đều có thể mang chung trạng thái mong muốn và thông tin xác thực.

Điều đó tạo ra vấn đề chia tách não bộ (split-brain) ngay cả khi nội dung database của chúng ban đầu khớp nhau.

Do đó, quy trình khôi phục nên bao gồm:

```text
old panel stopped
        +
restored control-plane state
        +
verified instance identity
        +
explicit resume on the new machine
        =
one active authority
```

Quyền sở hữu server là một lớp trong quy trình đó. Nó ngăn một instance mới không liên quan âm thầm chiếm lấy cùng một hạ tầng, trong khi các cơ chế kiểm soát khôi phục ngăn hai bản sao của cùng một instance hành động đồng thời.

## Checklist của tôi trước khi kết nối một VPS có sẵn

- [ ] Có panel Nitrobase nào khác vẫn đang chạy không?
- [ ] Server đã chứa dữ liệu tại `/etc/nitrobase` chưa?
- [ ] Ai đã tạo ra container Traefik hiện tại?
- [ ] Các thư mục ứng dụng đã được ghi nhận trong database của panel chưa?
- [ ] Tôi đang khôi phục panel cũ hay đang tạo một panel thực sự mới?
- [ ] Tôi đã dừng control plane cũ trước khi tiếp quản chưa?
- [ ] Đã có bản sao lưu ngoài server (off-site backup) trước khi thay đổi quyền sở hữu chưa?
- [ ] Có tài nguyên nào đang mang chủ sở hữu không xác định không?
- [ ] Tôi đã kiểm tra kỹ các volume không rõ nguồn gốc trước khi cân nhắc dọn dẹp chưa?
- [ ] Đây là tác vụ kiểm tra thông tin hay là cấp quyền quản lý?

Câu hỏi cuối cùng đó rất dễ bị bỏ qua. Kết nối vào một máy chủ không nên tự động đồng nghĩa với việc tiếp nhận quản lý mọi thứ nằm trên đó.

## Vấn đề mà tính năng này hướng tới giải quyết

Self-hosting trao cho người dùng quyền kiểm soát đối với server và dữ liệu của chính họ. Một panel quản lý nên giảm bớt các thao tác lặp đi lặp lại mà không âm thầm mặc định rằng mọi đối tượng nhìn thấy qua SSH đều thuộc về nó.

Các ownership marker của Nitrobase cố gắng làm cho giả định đó trở nên tường minh:

```text
Panel identity
      |
      +-- marks server root
      +-- labels containers
      +-- marks app folders
      |
      v
future operations can ask:
“Is this actually mine to change?”
```

Vẫn còn nhiều trường hợp biên (edge case) cần kiểm thử trong giai đoạn Beta — các bản cài đặt cũ, quá trình tiếp quản mới hoàn tất một phần, thư mục ứng dụng được sao chép thủ công, snapshot server, và khôi phục khi mất trạng thái của control plane.

Nhưng nguyên tắc mà tôi muốn giữ vững rất đơn giản:

> Quyền truy cập hạ tầng không phải là quyền sở hữu hạ tầng, và sự không chắc chắn không phải là giấy phép để xóa.

Đôi khi tính năng triển khai an toàn nhất lại chính là tính năng từ chối triển khai.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
