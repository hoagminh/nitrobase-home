---
title: "Tính năng MCP quan trọng nhất tôi đã thêm chính là mã 403"
description: "Các bản demo MCP thường bắt đầu từ phần thú vị nhất. Bạn kết nối trợ lý AI với một dịch vụ, đặt một..."
publishedAt: "2026-11-18"
author: "nitrobase"
category: "engineering"
tags:
  - "mcp"
  - "supabase"
  - "selfhosted"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fdtwwf114mpb30j0av175.png"
featured: false
draft: false
---

Các bản demo MCP thường bắt đầu từ phần thú vị nhất.

Bạn kết nối một trợ lý AI với dịch vụ, đặt câu hỏi bằng ngôn ngữ thông thường, rồi xem nó kiểm tra schema, khám phá dữ liệu hoặc hỗ trợ công việc lập trình.

Tuy nhiên, khi cân nhắc thêm một đường dẫn MCP vào template Supabase trong **Nitrobase**, câu hỏi đầu tiên của tôi lại kém phần hào hứng hơn nhiều:

> Điều gì sẽ xảy ra nếu ai đó ngoài Internet công khai phát hiện ra endpoint này?

Hiện tại, câu trả lời được thiết kế một cách chủ đích sao cho thật tẻ nhạt:

```http
HTTP/1.1 403 Forbidden

Access is forbidden.
```

Chính thiết lập mặc định đó mới là tính năng tôi quan tâm nhất.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Hỗ trợ MCP của nền tảng hiện tập trung vào các bản triển khai Supabase: Nitrobase dành sẵn một route riêng trỏ tới endpoint MCP của Supabase Studio, nhưng route này bị chặn trừ khi chủ sở hữu máy chủ chủ động mở nó cho các địa chỉ cục bộ đáng tin cậy.

Đây không phải là câu chuyện trao cho AI toàn quyền kiểm soát VPS không giới hạn. Đây là câu chuyện về việc cung cấp một giao diện hữu ích mà không âm thầm biến nó thành một bề mặt quản trị công khai.

## Vì sao MCP hữu ích trong trường hợp này

MCP, viết tắt của Model Context Protocol, cung cấp cho AI client một cách thức có cấu trúc để giao tiếp với công cụ hoặc nguồn dữ liệu.

Nếu không có MCP, một cuộc hội thoại điển hình xoay quanh cơ sở dữ liệu sẽ biến thành vòng lặp sao chép và dán:

```text
Open terminal
    |
Run a schema command
    |
Copy the output
    |
Paste it into the assistant
    |
Receive a suggested query
    |
Copy it back to the terminal
```

Với một instance Supabase có hỗ trợ MCP, client có thể tự khám phá các khả năng mà Supabase cung cấp và sử dụng chúng trực tiếp trong ngữ cảnh làm việc.

Điều này giúp rút ngắn đáng kể các tác vụ như:

- tìm hiểu một schema cơ sở dữ liệu còn xa lạ;
- điều tra nguyên nhân một truy vấn của ứng dụng bị lỗi;
- chuẩn bị câu lệnh SQL trong khi vẫn đối chiếu trực tiếp với schema thực tế;
- khám phá một dự án đang phát triển mà không phải liên tục xuất thủ công phần ngữ cảnh;
- hỗ trợ đồng đội làm quen và thao tác với một stack Supabase self-hosted.

Sức hút là quá rõ ràng: giảm thiểu thao tác trung gian thủ công giữa câu hỏi và hệ thống đang nắm giữ câu trả lời.

Nhưng rủi ro cũng rõ ràng không kém: hệ thống nắm giữ câu trả lời đó rất có thể cũng đang chứa dữ liệu production.

## Một route cũng chính là một ranh giới bảo mật

Một stack Supabase self-hosted bao gồm nhiều dịch vụ nằm phía sau một điểm truy cập công khai duy nhất. Nitrobase sử dụng một chuỗi reverse-proxy để điều hướng từng đường dẫn tới đúng dịch vụ tương ứng.

Đường đi của MCP trông đại khái như sau:

```text
MCP client
    |
    | HTTPS /mcp
    v
Application reverse proxy
    |
    v
Supabase gateway
    |
    | /api/mcp
    v
Supabase Studio MCP handler
```

Về mặt kỹ thuật, việc thêm đường dẫn vào proxy rất đơn giản. Việc quyết định những gì được phép đi qua nó mới thực sự là phần việc cốt lõi.

Do đó, template Supabase của Nitrobase định nghĩa hai lớp ranh giới:

| Đường dẫn đến | Mục đích | Kết quả mặc định |
|---|---|---|
| `/api/mcp` | Đường dẫn nội bộ của Studio | Bị chặn |
| `/mcp` | Điểm truy cập MCP dự kiến | Bị chặn |

Đường dẫn nội bộ trực tiếp bị từ chối để tránh trở thành một lối đi vòng ngoài ý muốn. Route `/mcp` gọn gàng hơn cũng khởi đầu bằng một quy tắc ngắt request và trả về mã `403`.

Nói cách khác, việc triển khai Supabase **không** tự động công khai khả năng MCP của nó.

```text
MCP code exists        yes
Proxy route exists     yes
Public access exists   no
```

Sự phân biệt đó rất dễ bị lu mờ khi một tính năng bị đơn giản hóa thành một ô đánh dấu mang tên “Enable MCP”.

## Việc mở truy cập phải là một thay đổi có chủ đích

Template hiện tại bao gồm một phần “danger zone” rõ ràng trong cấu hình gateway. Để cho phép truy cập MCP, người vận hành phải gỡ bỏ quy tắc ngắt mặc định, bật giới hạn IP và thêm các địa chỉ cục bộ đáng tin cậy.

Một phiên bản rút gọn của chính sách dự kiến trông như sau:

```yaml
plugins:
  - name: ip-restriction
    config:
      allow:
        - 127.0.0.1
        - 10.0.0.24
```

Phần quan trọng không nằm ở cú pháp YAML, mà nằm ở quyết định đằng sau mỗi địa chỉ được liệt kê.

```text
Who needs MCP access?
        |
        +-- AI client on the same machine -> loopback address
        |
        +-- Client over a private network -> private/VPN address
        |
        +-- Everyone on the internet      -> do not allow by default
```

Danh sách cho phép (allowlist) không phải là một cơ chế xác thực hoàn chỉnh, và cũng không thay thế được bảo mật truyền tải hay mô hình phân quyền vốn có của Supabase. Nó là một lớp ranh giới giúp giảm thiểu số lượng máy thậm chí có thể chạm tới được endpoint.

Với một sản phẩm đang ở giai đoạn Beta, tôi thà hiển thị rõ ranh giới đó ra còn hơn giả vờ rằng mọi loại MCP client và mọi mô hình mạng đều có thể được cấu hình an toàn chỉ bằng một công tắc dùng chung.

## Vì sao tôi không công khai nó ngay sau khi triển khai

Nitrobase vốn đã biết cách cấp một route HTTPS cho ứng dụng. Sẽ rất dễ dàng nếu cho phép truy cập `/mcp` ngay lập tức và mô tả đó là một trải nghiệm làm quen mượt mà hơn.

Nhưng sự tiện lợi tại thời điểm triển khai có thể tạo ra sự mơ hồ về sau:

- Endpoint này được mở cho môi trường phát triển cục bộ hay cho production?
- Client chạy trên VPS, trên máy tính cá nhân hay trên một dịch vụ AI được lưu trữ bên ngoài?
- MCP server sử dụng database role nào?
- Các tool khả dụng chỉ có thể kiểm tra trạng thái, hay có thể thay đổi dữ liệu?
- Các prompt và kết quả trả về từ tool có bị gửi ra khỏi mạng của người vận hành hay không?
- Endpoint này có tiếp tục bị lộ ra ngoài sau khi quá trình thử nghiệm kết thúc không?

Nitrobase không thể tự trả lời những câu hỏi đó chỉ vì nó là công cụ đã cài đặt stack này.

Vì vậy, thiết lập mặc định an toàn hơn là:

```text
deploy capability -> keep it closed -> understand the client -> open the narrowest path
```

Cách làm này thêm một bước thủ công, nhưng nó ngăn không cho một template hạ tầng tự ý đưa ra quyết định bảo mật thay cho mọi người dùng.

## MCP không làm mất đi nhu cầu phải hiểu rõ về phân quyền

Các tool có cấu trúc tốt hơn việc yêu cầu trợ lý tự ứng biến lệnh shell, nhưng “có cấu trúc” không đồng nghĩa với “an toàn”.

Có nhiều lớp tách biệt cần xem xét:

| Lớp | Câu hỏi cần trả lời |
|---|---|
| Network | Những client nào có thể kết nối tới `/mcp`? |
| Transport | Kết nối có được bảo vệ trên đường truyền không? |
| Authentication | Server biết client là ai bằng cách nào? |
| Database role | Phiên làm việc có thể truy cập những dữ liệu và thao tác nào? |
| Tool policy | Trợ lý được phép gọi những MCP tool nào? |
| Human approval | Những thay đổi nào bắt buộc phải có xác nhận? |
| Logging | Các tham số hoặc kết quả nhạy cảm có thể xuất hiện trong log không? |

Một IP allowlist chỉ giải quyết được câu hỏi đầu tiên.

Nếu một MCP server có khả năng thực thi một thao tác nào đó, một client đã kết nối sớm muộn gì cũng có thể thử gọi thao tác ấy. Quyền hạn ở tầng cơ sở dữ liệu phía sau kết nối vẫn là chốt chặn thực thi cuối cùng, vì vậy một trợ lý phục vụ phát triển không nên được thừa hưởng quyền superuser của môi trường production chỉ vì giao diện của nó trông thân thiện.

Tôi sử dụng mô hình tư duy sau:

```text
Assistant intention
      !=
MCP tool definition
      !=
Database permission
```

Mỗi lớp cần mặc định rằng lớp nằm phía trên nó hoàn toàn có thể mắc sai lầm.

## Quy trình thực tế cho một hệ thống self-hosted

Nếu tự bật route MCP hiện tại cho môi trường phát triển của riêng mình, tôi sẽ thực hiện theo thứ tự sau:

1. Xác định nơi MCP client sẽ chạy.
2. Ưu tiên chạy trên cùng một host hoặc trong mạng riêng thay vì dùng địa chỉ nguồn công khai.
3. Chỉ cho phép đúng địa chỉ nguồn đó trong cấu hình gateway của Supabase.
4. Sử dụng HTTPS ngay cả khi endpoint đã được giới hạn bằng allowlist.
5. Chỉ cấp cho tài khoản cơ sở dữ liệu bên dưới đúng những quyền cần thiết cho tác vụ.
6. Kiểm tra kỹ các tool mà server công bố trước khi phê duyệt lời gọi.
7. Thử nghiệm với dữ liệu không phải production trước.
8. Xóa mục allowlist khi không còn sử dụng tích hợp này nữa.

Luồng truy cập thu được cần thật sự thu hẹp:

```text
One known client
      |
Private or restricted network
      |
HTTPS /mcp
      |
Supabase authorization
      |
Least-privileged database access
```

Nếu bất kỳ mắt xích nào chưa rõ ràng, giữ nguyên mã `403` mặc định là một lựa chọn hoàn toàn hợp lý.

## Những gì Nitrobase hiện làm được -- và những gì chưa làm

Hành vi ở bản Beta hiện tại được giữ ở phạm vi nhỏ một cách có chủ đích.

Những gì Nitrobase làm:

- triển khai một stack Supabase self-hosted;
- dành sẵn một đường dẫn proxy `/mcp` riêng biệt;
- chặn đường dẫn trực tiếp `/api/mcp`;
- chặn `/mcp` theo mặc định;
- cung cấp một mẫu cấu hình để giới hạn quyền truy cập chỉ cho các IP đáng tin cậy.

Hiện tại, Nitrobase không biến toàn bộ bảng điều khiển thành một MCP server. Trợ lý AI không được cấp một công cụ của Nitrobase để có thể triển khai ứng dụng, xóa volume, xoay vòng secret hay điều khiển mọi VPS đang kết nối.

Nền tảng cũng không tự động đánh giá liệu một AI client, một database role hay một mạng cụ thể nào đó có đáng tin cậy hay không. Những quyết định đó vẫn thuộc về chủ sở hữu máy chủ.

Tôi cho rằng việc nêu rõ ranh giới này rất quan trọng. “Nitrobase hỗ trợ MCP” không nên bị hiểu nhầm thành “kết nối AI rồi trao quyền root cho nó”. Trong bản triển khai hiện tại, điều đó có nghĩa là hệ thống Supabase của Nitrobase hiểu route MCP và khởi đầu từ một chính sách mạng đóng.

## Danh sách kiểm tra trước khi mở MCP của tôi

Trước khi gỡ bỏ mã `403` đó, tôi muốn có câu trả lời rõ ràng cho các câu hỏi sau:

- Đây là cơ sở dữ liệu của môi trường development, staging hay production?
- MCP client đang chạy ở đâu?
- Nó có thể kết nối qua loopback, VPN hay mạng riêng không?
- `/api/mcp` có vẫn bị chặn dưới dạng đường dẫn trực tiếp không?
- `/mcp` có được giới hạn cho các địa chỉ nguồn xác định rõ ràng không?
- Kết nối có được bảo vệ bằng HTTPS không?
- Phiên MCP sẽ sử dụng danh tính và database role nào?
- Role đó có thể thực hiện những thao tác nào?
- Client có hỏi xác nhận trước các thao tác ghi hoặc phá hủy dữ liệu không?
- Dữ liệu đầu vào hoặc kết quả của tool có thể chứa secret hay dữ liệu cá nhân không?
- Đã có kế hoạch thu hồi quyền truy cập khi không còn nhu cầu sử dụng chưa?

Danh sách kiểm tra này cố tình dài hơn đoạn cấu hình. Dòng cấu hình bật quyền truy cập rất ngắn; nhưng quyết định tin cậy đằng sau nó thì không hề đơn giản.

## Vấn đề mà tính năng này hướng tới giải quyết

Tôi muốn mô hình self-hosted có thể phối hợp tốt với các công cụ lập trình mới mà không buộc mọi người phải công khai mọi endpoint giao thức mới ngay khi chúng vừa xuất hiện.

MCP có thể giúp việc tìm hiểu và vận hành cơ sở dữ liệu dễ dàng hơn thông qua quy trình làm việc có sự hỗ trợ của AI. Còn Nitrobase giúp việc triển khai stack Supabase bên dưới lên hạ tầng do chính người dùng sở hữu trở nên thuận tiện hơn.

Sự kết hợp hữu ích không chỉ đơn thuần là:

```text
self-hosted Supabase + AI = convenience
```

Mà là:

```text
self-hosted Supabase
        +
an explicit MCP route
        +
a closed-by-default boundary
        +
permissions chosen by the owner
        =
convenience with a place to apply control
```

Vẫn còn nhiều việc phải làm. Tôi muốn Nitrobase giúp việc thiết lập client đáng tin cậy trở nên dễ dàng hơn, hiển thị rõ ràng trạng thái mở truy cập hiện tại, và giúp người vận hành nắm bắt được quyền hạn phía sau một kết nối MCP mà không che giấu mô hình bảo mật.

Còn hiện tại, phiên bản đầu tiên trung thực nhất là một endpoint đã tồn tại, một route được nhận diện đúng, và một phản hồi mặc định nói không.

Đôi khi cách tốt nhất để ra mắt một tính năng mạnh mẽ là bắt đầu bằng một mã `403` tử tế.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
