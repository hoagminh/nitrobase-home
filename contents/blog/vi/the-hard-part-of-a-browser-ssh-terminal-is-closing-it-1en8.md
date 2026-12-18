---
title: "Phần Khó Nhất của SSH Terminal Trên Trình Duyệt Là Đóng Nó Lại"
description: "Một terminal trên trình duyệt trông có vẻ là một tính năng UI đơn giản: xterm.js trên trình duyệt ..."
publishedAt: "2026-11-22"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "selfhosted"
  - "devops"
  - "websockets"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fuwh7459lzeigmq8cv3jc.png"
featured: false
draft: false
---

Terminal trên trình duyệt trông có vẻ như một tính năng UI đơn giản:

```text
xterm.js in browser  <──WebSocket──>  SSH PTY on VPS
```

Hầu hết các bài hướng dẫn triển khai nó chỉ trong năm mươi dòng code. Upgrade một WebSocket, kết nối một SSH client, đẩy stdin theo một chiều, đẩy stdout theo chiều còn lại.

Phần khó không nằm ở việc mở shell.

Phần khó nằm ở tất cả những gì xảy ra trong khi kết nối WebSocket đó vẫn đang mở:

- Điều gì xảy ra nếu một tab trình duyệt khác mở WebSocket bằng cookie của người dùng?
- Điều gì xảy ra nếu quản trị viên xóa người dùng đó khỏi nhóm trong khi phiên bash của họ vẫn đang mở?
- Điều gì xảy ra nếu người dùng đóng tab *trong lúc* quá trình bắt tay SSH vẫn đang kết nối?
- Điều gì xảy ra nếu ai đó bỏ mặc một dấu nhắc root tương tác không hoạt động trong suốt sáu giờ?
- Điều gì xảy ra nếu ai đó dán 50 KB văn bản hoặc gửi một frame thay đổi kích thước với 10.000 cột?

Những câu hỏi này đã định hình nên **WebSocket terminal handler** trong Nitrobase.

Nitrobase mới ra mắt gần đây và vẫn đang ở giai đoạn **Beta**. Việc cung cấp shell cho máy chủ host hoặc container từ một web panel tạo ra rủi ro vận hành thực sự, vì vậy terminal handler được thiết kế xoay quanh các ranh giới rõ ràng thay vì coi WebSocket chỉ như một đường ống trung chuyển mỏng.

## Trình duyệt không thực thi CORS đối với các WebSocket upgrade

Một lệnh gọi `fetch()` cross-origin thông thường sẽ bị trình duyệt chặn trừ khi máy chủ cho phép thông qua các header CORS.

Các WebSocket upgrade lại hoạt động khác. Bất kỳ trang web bên thứ ba nào cũng có thể thử:

```js
new WebSocket("wss://your-panel.example.com/api/servers/<id>/terminal");
```

Nếu người dùng đã đăng nhập vào panel của bạn, trình duyệt sẽ tự động đính kèm cookie phiên vào quá trình bắt tay WebSocket đó. Nếu không có bước kiểm tra origin rõ ràng, một trang web độc hại có thể kết nối tới endpoint shell của panel thay mặt người dùng—một kiểu tấn công được gọi là **Cross-Site WebSocket Hijacking (CSWSH)**.

Nitrobase kiểm tra `Origin` trước khi chấp nhận upgrade:

```text
WebSocket upgrade request
        |
        +--> Origin header missing or malformed      --> 403 Forbidden
        |
        +--> Origin host != Host / X-Forwarded-Host  --> 403 Forbidden
        |
        +--> Origin host matches                     --> check cookie + RBAC
```

Trình duyệt luôn đính kèm header `Origin` trong các WebSocket upgrade và mã JavaScript ở phía client không thể giả mạo nó, vì vậy việc so sánh `Origin` với `Host` đích (hoặc `X-Forwarded-Host` được proxy chuyển tiếp) sẽ chặn các yêu cầu upgrade cross-site trước khi bất kỳ thao tác tra cứu phiên hay xử lý SSH nào được chạy.

## Mở phiên là một bước kiểm tra HTTP; duy trì nó là bài toán về trạng thái

Trên các route HTTP API thông thường, việc thu hồi phiên của người dùng hoặc thay đổi vai trò trong nhóm của họ sẽ có hiệu lực ngay ở request tiếp theo.

Một WebSocket terminal thì khác. Một khi đã được upgrade, nó có thể duy trì kết nối hàng giờ liền mà không cần gửi thêm bất kỳ HTTP request nào khác.

Hãy hình dung một tình huống thực tế trong nhóm:

```text
14:00  User opens a host shell as a Team Operator (allowed)
14:05  Admin removes User from the team (or drops terminal permission)
14:06  Browser WebSocket is STILL connected to bash on the VPS
```

Việc chỉ kiểm tra quyền trong lúc `upgrade` sẽ để mặc shell đó tiếp tục tồn tại cho đến khi người dùng tự nguyện đóng tab.

Nitrobase đăng ký mọi terminal socket đang mở (cũng như luồng SSE trực tiếp) vào một registry quản lý kết nối trực tiếp trong tiến trình (`trackLiveConnection`). Mỗi mục được theo dõi sẽ lưu lại `sessionId`, `userId`, `teamId` đang hoạt động và quyền yêu cầu (`server.terminal` cho host shell, `app.terminal` cho container shell):

1. **Hook thu hồi tức thì:** Việc đăng xuất hoặc thu hồi phiên sẽ thông báo ngay lập tức cho các kết nối trực tiếp tương ứng.
2. **Cơ chế dự phòng xác thực lại định kỳ:** Cứ mỗi 30 giây, registry sẽ xác thực hàng loạt các phiên đang hoạt động và quyền trong nhóm với cơ sở dữ liệu.

Khi một phiên hết hạn hoặc thành viên bị mất quyền `server.terminal` hay `app.terminal`, Nitrobase sẽ ghi một thông báo đã được bản địa hóa trực tiếp vào luồng terminal, hủy bỏ PTY/executor ở máy chủ từ xa và đóng WebSocket với mã đóng tùy chỉnh (`4403` khi quyền truy cập nhóm thay đổi, `4401` khi phiên kết thúc).

## Đóng tab giữa chừng khi đang bắt tay sẽ gây rò rỉ shell từ xa

Việc kết nối tới một VPS từ xa qua SSH tốn thời gian—độ trễ mạng, xác thực khóa và khởi tạo PTY trên máy chủ đều diễn ra bất đồng bộ sau khi sự kiện `open` của WebSocket được kích hoạt.

Nếu người dùng tải lại trang hoặc đóng tab trình duyệt sau khi nhấp vào "Terminal" chỉ 200 mili-giây, sự kiện `close` của WebSocket sẽ kích hoạt *trước khi* `executor.shell()` hoàn tất:

```text
t=0ms    WS open -> start async SSH connect + PTY spawn
t=150ms  User closes tab -> WS close fires (session doesn't exist yet!)
t=400ms  SSH connect finishes -> PTY spawns -> nobody is listening!
```

Nếu không theo dõi rõ ràng, tiến trình `bash` hoặc `docker exec -it` bị mồ côi đó sẽ tiếp tục chạy mở trên máy chủ được quản lý vô thời hạn.

Nitrobase đặt cờ `closed` trên trạng thái kết nối khi sự kiện `close` kích hoạt và kiểm tra cờ này tại hai điểm kiểm soát trong luồng thiết lập bất đồng bộ:

- ngay sau khi `getExecutor(target.server)` hoàn tất;
- ngay sau khi `executor.shell(...)` hoàn tất.

Nếu `state.closed` chuyển thành `true` trong lúc đang chờ một trong hai bước đó, `teardown()` sẽ ngay lập tức đóng cả phiên shell lẫn SSH executor bên dưới.

## Input frame, nội dung dán và kích thước resize đều không đáng tin cậy

Ngay cả một người dùng terminal đã được xác thực cũng không thể làm sập tiến trình PTY hoặc treo máy chủ bằng các WebSocket frame sai định dạng.

Nitrobase xác thực và giới hạn kích thước mọi frame trong `parseTerminalMessage()`:

| Biện pháp kiểm soát | Giới hạn / Hành vi | Lý do tồn tại |
|---|---|---|
| Giới hạn đầu vào mỗi frame | `4 KiB` (`4096` đơn vị mã UTF-16) | Các frame quá khổ sẽ bị hủy toàn bộ kèm thông báo trên terminal thay vì đưa vào bộ đệm vô hạn |
| Chia nhỏ nội dung dán ở client | `chunkTerminalInput()` | Chia nội dung dán lớn thành các frame theo thứ tự dưới `4 KiB`, bảo toàn các cặp surrogate UTF-16 và tính đến độ phình khi escape JSON (lên tới 6 lần đối với ký tự điều khiển) |
| Giới hạn kích thước resize terminal | `cols`: `10..500`, `rows`: `5..200` | Ngăn các payload resize mang giá trị âm, `NaN` hoặc quá lớn đi tới PTY |
| Thời gian chờ nhàn rỗi (Idle timeout) | `TERMINAL_IDLE_TIMEOUT_MS` | Đóng các shell không có người dùng; chỉ được đặt lại bởi các input frame thực tế, không bao giờ bởi các sự kiện resize chạy ngầm |

Hãy chú ý đến điểm khác biệt cuối cùng đó: cửa sổ trình duyệt sẽ tự thay đổi kích thước khi laptop gắn vào dock hoặc chia đôi màn hình. Việc đặt lại bộ đếm thời gian chờ nhàn rỗi khi nhận frame `resize` có thể vô tình giữ một terminal bị bỏ quên tiếp tục mở, do đó chỉ có dữ liệu nhập tương tác mới đặt lại bộ đếm này.

Ngoài ra, nếu người dùng bắt đầu gõ lệnh trong khi phiên SSH vẫn đang kết nối (`t=100ms`), `message` sẽ chờ `state.ready` để các phím bấm ban đầu đó được xếp hàng đợi gọn gàng và truyền đi ngay khi PTY sẵn sàng—hoặc bị loại bỏ nếu kết nối thất bại.

## Container shell và host shell là hai quyền tách biệt

Không phải thành viên nào trong nhóm cần kiểm tra một container ứng dụng cũng nên được cấp shell đăng nhập trên máy chủ VPS nền bên dưới.

Nitrobase tách quyền truy cập terminal thành hai endpoint và hai quyền RBAC riêng biệt:

- **`/api/servers/:serverId/terminal` (`server.terminal`):** Mở một host shell trên VPS được quản lý.
- **`/api/apps/:appId/terminal?service=...` (`app.terminal`):** Chạy một lệnh `docker exec -it` đáng tin cậy trực tiếp bên trong một service container cụ thể thay vì đưa người dùng vào dấu nhắc root của VPS.

Cả hai endpoint đều dùng chung hoàn toàn cùng một lớp ranh giới `createTerminalHandler()`, kiểm tra origin, theo dõi thu hồi trực tiếp, bộ đếm nhàn rỗi và nhật ký kiểm toán. Mọi phiên đều ghi lại cả sự kiện kiểm toán khi mở lẫn sự kiện kiểm toán khi đóng kèm theo lý do kết thúc (`closed`, `TERMINAL_IDLE`, `TERMINAL_ACCESS_CHANGED` hoặc `TERMINAL_SESSION_ENDED`).

## Những gì một terminal trên trình duyệt vẫn không thể bảo vệ

Cơ chế bảo vệ terminal kiểm soát *ai* được phép mở và duy trì shell qua HTTP/WebSocket.

Một khi người vận hành được cấp quyền đã có một host shell hoặc container shell đang hoạt động, họ sẽ nắm giữ bất kỳ đặc quyền nào mà người dùng SSH hoặc người dùng container bên dưới sở hữu. Việc kiểm tra origin và thu hồi trực tiếp không giới hạn những lệnh nào mà một người dùng được ủy quyền có thể chạy bên trong phiên của họ, cũng như không thay thế cho việc cấu hình người dùng container theo nguyên tắc đặc quyền tối thiểu hay quản lý SSH key ở cấp độ host.

## Danh sách kiểm tra WebSocket terminal của tôi

Trước khi đưa một shell tương tác vào bảng điều khiển web chạy thực tế, đây là những ranh giới tôi luôn xác minh:

- [ ] Quá trình WebSocket upgrade có xác thực `Origin` đối chiếu với `Host` / `X-Forwarded-Host` không?
- [ ] Quyền hạn có được xác minh cả ở bước `upgrade` lẫn một lần nữa bên trong `open` không?
- [ ] Việc thu hồi phiên hoặc thay đổi vai trò trong nhóm có chấm dứt ngay lập tức các terminal đang mở hay không?
- [ ] Việc ngắt kết nối trong khi SSH vẫn đang kết nối có dọn dẹp PTY mới được khởi tạo thay vì làm rò rỉ nó không?
- [ ] Các giá trị `rows` và `cols` do client gửi lên có được giới hạn trong phạm vi số nguyên hợp lý không?
- [ ] Các input frame của WebSocket có bị giới hạn kích thước và các đoạn dán lớn có được chia nhỏ an toàn ở phía client không?
- [ ] Các shell nhàn rỗi có được tự động đóng mà không để các sự kiện `resize` giữ chúng tiếp tục hoạt động không?
- [ ] Cả thời điểm bắt đầu và đóng terminal (kèm lý do) có được ghi vào nhật ký kiểm toán không?

Kết nối `xterm.js` với một luồng SSH giúp bạn có được bản demo hoạt động chỉ trong một buổi chiều. Nhưng việc xây dựng luồng thu dọn và thu hồi xoay quanh nó mới là điều giúp nó đủ an toàn để vận hành trên môi trường production.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
