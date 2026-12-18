---
title: "Từ một route 403 đến 65 công cụ MCP giới hạn phạm vi: Bên trong MCP Server tích hợp sẵn của Nitrobase"
description: "Khi tôi lần đầu viết về MCP trong Nitrobase, phần tích hợp chỉ ở mức tối thiểu: một proxy route được bảo vệ trỏ tới..."
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "mcp"
  - "ai"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fb3p2kq2qsnh8jehimvaw.png"
featured: false
draft: false
---

Khi tôi lần đầu viết về MCP trong **Nitrobase**, phần tích hợp chỉ ở mức tối thiểu: một proxy route được bảo vệ trỏ tới endpoint MCP của Supabase Studio và mặc định trả về `403 Forbidden`.

Với **Nitrobase `0.2.0`**, MCP không còn chỉ là một route chuyển tiếp đơn lẻ nữa. Nitrobase giờ đây tích hợp sẵn **Model Context Protocol server riêng tại `/api/mcp`** — cung cấp **65 công cụ giới hạn phạm vi (scoped tools)** để triển khai ứng dụng Git, khởi tạo và truy vấn database độc lập, chỉnh sửa biến môi trường, quản lý domain, kiểm tra log và chạy sao lưu trực tiếp từ Claude Code, Cursor hoặc bất kỳ Streamable HTTP MCP client nào.

Thay vì phải duy trì một backend thứ hai dễ bị lệch đồng bộ chỉ dành cho các AI agent, toàn bộ MCP server (`src/server/api/mcp.ts`) được sinh trực tiếp từ registry REST API v1 của Nitrobase (`src/server/api/v1.ts`). Dưới đây là cách nó hoạt động và cách giữ cho AI agent hữu ích mà không cần trao cho chúng quyền root trên các server của bạn.

## 1. Kiến trúc không lệch đồng bộ (zero-drift): 66 REST route -> 65 công cụ MCP

Việc tự viết và bảo trì thủ công các lớp bọc (wrapper) MCP quanh một API có sẵn chắc chắn sẽ dẫn đến việc các quy tắc kiểm tra dữ liệu (validation), bước xác thực (auth) và cấu trúc phản hồi (response shape) dần bị sai lệch theo thời gian.

Trong Nitrobase, `mcpTools()` suy xuất tự động mọi công cụ MCP từ `apiRoutes`:

- **Mỗi route không streaming tương ứng một công cụ:** 66 REST route trong `/api/v1` trở thành 65 công cụ MCP (chỉ các endpoint dạng streaming được bỏ qua).
- **Đặt tên nhất quán & gộp schema:** Các route ID được chuyển từ camelCase sang snake_case (`listServers` -> `list_servers`), đồng thời các Zod schema của `route.params` + `route.body` được gộp thành một `inputSchema` duy nhất. Nếu một route sử dụng schema không phải dạng object hoặc trùng tên key giữa `params` và `body`, `mcpTools()` sẽ ném ra lỗi — và CI sẽ bắt được ngay trước khi merge.
- **MCP annotation dựa trên ngữ nghĩa HTTP:** Các route `GET` mặc định có `{ readOnlyHint: true }`; các route thay đổi dữ liệu mặc định có `{ readOnlyHint: false, destructiveHint: true, idempotentHint: false }`, trừ khi được ghi đè tường minh trong phần định nghĩa route.
- **Dùng chung luồng thực thi & nhật ký kiểm toán (audit trail):** Mọi lượt gọi công cụ đều đi qua `authenticateBearer` (sử dụng cùng loại token `nbk_...` như `/api/v1`) và `runApiRoute(..., "mcp " + tool.name)`, nhờ đó giới hạn tần suất (rate limit), cô lập theo nhóm (team isolation) và audit log được áp dụng giống hệt nhau cho cả REST và MCP.
- **Đầu ra kép + hướng dẫn xử lý tác vụ bất đồng bộ:** Mỗi công cụ trả về cả `content` dạng văn bản JSON đã định dạng lẫn `structuredContent` (đặt `isError: true` khi thất bại). Phần `instructions` ở cấp server thông báo cho agent biết rằng các thao tác bất đồng bộ (deploy, restart, backup, create) sẽ trả về một job ID để kiểm tra tiến trình qua `get_job`, đồng thời yêu cầu xác nhận với người dùng trước khi gọi các công cụ có khả năng thay đổi dữ liệu trên ứng dụng production.

## 2. Streamable HTTP phi trạng thái (stateless) — và lý do JSON-RPC batching bị từ chối

`/api/mcp` chạy `WebStandardStreamableHTTPServerTransport` ở chế độ JSON phi trạng thái (`sessionIdGenerator: undefined`, `enableJsonResponse: true`):

- Mỗi yêu cầu `POST /api/mcp` tạo ra một server gọn nhẹ theo từng request, gắn với phạm vi quyền của token người gọi, xử lý một thông điệp JSON-RPC duy nhất và đóng gọn gàng trong khối `finally`.
- `GET` và `DELETE` trả về `405 Method Not Allowed` (không dùng sticky session trên server hay giữ trạng thái SSE dài hạn dễ bị mất khi khởi động lại).
- **Mảng batch JSON-RPC bị từ chối tường minh (`400 -32600`):** Một HTTP `POST` tương ứng với đúng một thông điệp JSON-RPC, nhờ đó người gọi không thể nhồi nhét 50 lượt gọi công cụ vào trong một HTTP request bị giới hạn rate limit (ngoài ra, cơ chế batching cũng đã bị loại bỏ khỏi đặc tả MCP từ phiên bản `2025-06-18`).

## 3. Có gì mới trong `0.2.0`: 42 công cụ mới cho tự động hóa toàn bộ vòng đời ứng dụng

Commit `8b59e40` đã mở rộng `/api/v1` và `/api/mcp` thêm **42 thao tác mới** trải rộng trên bốn luồng công việc cốt lõi:

| Lĩnh vực | Công cụ mới | Ví dụ |
|---|---|---|
| **Ứng dụng Git** | 15 | `inspect_git_repo`, `create_git_deploy_key`, `preflight_git_app`, `create_git_app`, `list_git_releases`, `deploy_git_commit`, `rollback_git_release`, `update_git_build_secrets`, `set_git_webhook`, `rotate_git_webhook` |
| **Database độc lập & liên kết** | 16 | `list_database_engines`, `create_database`, `upgrade_database`, `link_database`, `unlink_database`, `query_database` (chỉ đọc), `execute_database` (ghi), `create_managed_user`, `grant_database_user`, `drop_database_item` |
| **Biến môi trường, secret & port** | 6 | `update_app_env` (ẩn bản sao secret và URL chứa thông tin xác thực thông qua `updateAppEnvForApi`), `rotate_app_variable`, `rerun_app_rotate_hook`, `get_app_service_env`, `update_app_service_env`, `set_app_ports` |
| **Domain** | 5 | `list_domains`, `add_app_domain` (tự động xác định service/port chính nếu bỏ trống), `remove_app_domain`, `set_primary_app_domain`, `check_app_domains` |

Kết hợp với các route hiện có cho server, ứng dụng, template, log, job, backup và giám sát (monitoring), một AI agent giờ đây có thể kiểm tra repository, chạy preflight cho ứng dụng Git, khởi tạo một instance Postgres, liên kết nó với ứng dụng, gắn domain, triển khai một commit và theo dõi `get_job` cho đến khi bản triển khai hoạt động ổn định — tất cả đều thông qua các công cụ MCP được định kiểu chặt chẽ.

## 4. Khám phá công cụ lọc theo quyền và các preset token cho AI agent

Bảo mật bắt đầu ngay từ trước khi bất kỳ công cụ nào được gọi. Trong `createMcpServer()`:

```ts
for (const tool of toolsOf(routes)) {
  if (!can(actor, tool.route.permission)) continue;
  server.registerTool(tool.name, ...);
}
```

Nếu một token không sở hữu quyền của route tương ứng, **công cụ đó thậm chí sẽ không được đăng ký trong `tools/list`.** Nhờ vậy agent không bao giờ lãng phí context vào những công cụ mình không thể chạy, và cũng không thể vô tình gọi nhầm chúng.

Trong **Settings -> API tokens**, Nitrobase `0.2.0` cung cấp sẵn hai preset chuyên biệt cho MCP (`src/config/permissions.ts`):

- **`AI agent (read-only)` (`agent-read-only`):** Chỉ cấp các quyền `server.view`, `app.view`, `database.view`, `backup.view` và `monitoring.view`. Phạm vi này được chủ ý thu hẹp hơn so với preset `Read-only` dành cho con người — loại bỏ quyền xem SSH key, danh sách thành viên nhóm và audit log.
- **`AI agent (operator)` (`agent-operator`):** Bổ sung thêm các quyền `app.deploy`, `app.env.edit`, `app.source.manage`, `domain.manage`, `database.manage`, `database.write` và `backup.create`.

Quan trọng không kém là **những gì cả hai preset đều loại trừ**:

- Không có `app.env.reveal`, `database.credentials.reveal` hay `ssh_key.reveal` (agent có thể chỉnh sửa hoặc xoay vòng secret nhưng không thể đọc xuất thông tin xác thực dạng văn bản thuần)
- Không có `app.delete` hay `server.manage` (không thể xóa sổ ứng dụng hay server production)
- Không có `backup.restore` hay `backup.delete` (không thể ghi đè dữ liệu đang chạy hay xóa các điểm khôi phục)

## 5. Đoạn cấu hình client một chạm mà không làm rò rỉ thông tin xác thực trên URL

Để kết nối một AI client, Nitrobase tạo sẵn các đoạn cấu hình (snippet) có thể sao chép ngay (`src/features/tokens/mcp-snippets.ts`) cho:

- **Claude Code:**
  ```sh
  claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
    --header 'Authorization: Bearer <TOKEN>'
  ```
- **Cursor / Claude Code `.mcp.json`:**
  ```json
  {
    "mcpServers": {
      "nitrobase": {
        "type": "http",
        "url": "https://panel.example.com/api/mcp",
        "headers": {
          "Authorization": "Bearer <TOKEN>"
        }
      }
    }
  }
  ```

Hai chi tiết tăng cường bảo mật nhỏ (`c048b5f`): `publicBaseUrl()` sẽ loại bỏ mọi thành phần `user:pass@`, chuỗi truy vấn (query string) hoặc fragment trước khi tạo URL endpoint, và các đoạn cấu hình được lưu xuống ổ đĩa (`fileHoldsToken: true`) sẽ hiển thị cảnh báo rõ ràng rằng tệp này đang chứa một bearer token đang hoạt động.

## Checklist của tôi khi bổ sung MCP server vào một nền tảng có sẵn

- [ ] Sinh các công cụ MCP trực tiếp từ registry REST/RPC định kiểu chặt chẽ để schema, cơ chế xác thực và audit log không bao giờ bị lệch
- [ ] Lọc `tools/list` theo quyền của token thay vì phơi bày mọi công cụ rồi mới báo lỗi lúc gọi
- [ ] Giữ Streamable HTTP ở chế độ phi trạng thái và từ chối mảng batch JSON-RPC để rate limit luôn tương ứng 1:1 với từng request
- [ ] Cung cấp các preset quyền tối thiểu cho AI agent cho phép triển khai và xoay vòng secret, đồng thời chặn quyền xem lộ secret và các thao tác xóa mang tính hủy diệt
- [ ] Cảnh báo người dùng bất cứ khi nào một đoạn cấu hình MCP được tạo ra có lưu bearer token trong tệp cục bộ

Trao cho một AI agent 65 công cụ hạ tầng chỉ thực sự khả thi khi ranh giới phân quyền được thực thi cứng từ phía server — chứ không phải bằng một câu dặn dò lịch sự trong system prompt.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
