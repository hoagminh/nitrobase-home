---
title: Máy chủ MCP (AI Agents)
description: Kết nối AI coding agent như Claude Code và Cursor tới Nitrobase thông qua máy chủ MCP Streamable HTTP tại /api/mcp.
---

Nitrobase tích hợp sẵn máy chủ **Model Context Protocol (MCP)** tại `/api/mcp` (giao thức **Streamable HTTP** stateless, phản hồi JSON, một thông điệp JSON-RPC mỗi yêu cầu `POST`), sử dụng cùng API token `nbk_...` với REST API.

## Kết nối Claude Code

```bash
claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
  --header "Authorization: Bearer nbk_..."
```

## Kết nối Cursor hoặc MCP Client khác

Thêm cấu hình vào tệp MCP **cấp người dùng** (ví dụ `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "nitrobase": {
      "url": "https://panel.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer nbk_..."
      }
    }
  }
}
```

:::caution[Không bao giờ commit API Token]
Tệp cấu hình MCP JSON chứa token `nbk_...` là một khóa bí mật đang hoạt động. Hãy lưu trong cấu hình cấp người dùng (như `~/.cursor/mcp.json`) — không đặt trong `.mcp.json` của kho mã nguồn và không commit lên Git. Lệnh `claude mcp add` tự lưu token trong cấu hình cục bộ của Claude Code.
:::

Trong giao diện Nitrobase, mục **Settings → API tokens** có sẵn bảng **Connect an AI agent** cung cấp sẵn đoạn cấu hình cho Claude Code và các client dùng JSON (tự điền sẵn token ngay tại màn hình hiển thị token dùng một lần).

## Preset Token khuyến nghị cho AI Agent

- **AI agent (read-only):** Cấp `server.view`, `app.view`, `backup.view`, `monitoring.view` và `database.view`. Mở toàn bộ công cụ chỉ đọc thụ động cho máy chủ, ứng dụng, tên miền, thông tin Git, cơ sở dữ liệu độc lập, template, sao lưu, restore drill và job (các công cụ kiểm tra/thăm dò container như `preflight_app`, `preflight_git_app`, `inspect_git_repo`, `query_database` và `list_database_users` yêu cầu quyền hành động tương ứng).
- **AI agent (operator):** Bổ sung `app.deploy`, `backup.create`, `backup.drill`, `app.env.edit`, `app.source.manage`, `domain.manage`, `database.manage` và `database.write` — cho phép vận hành đầy đủ vòng đời ứng dụng marketplace, ứng dụng Git, biến môi trường/cổng, tên miền, cơ sở dữ liệu độc lập, sao lưu và restore drills trên toàn bộ 68 công cụ MCP, đồng thời vẫn loại trừ các quyền `*.reveal` và thao tác hạ tầng phá hủy (`app.delete`, `app.move`, `backup.restore`, `server.manage`).

## Cơ chế hoạt động của công cụ MCP

- **Tự sinh từ REST API:** Mọi route `/api/v1` không phải stream đều tự động trở thành công cụ MCP dạng snake_case (`listApps` → `list_apps`, `deployApp` → `deploy_app`, `getJob` → `get_job`).
- **Ẩn theo quyền token:** Agent chỉ nhìn thấy đúng các công cụ mà token của nó được phép gọi.
- **Chú thích an toàn:** Công cụ chỉ đọc gắn `readOnlyHint: true`; công cụ thay đổi trạng thái gắn `destructiveHint: true` (ngoại trừ các công cụ không phá hủy như `backup_app` và `start_backup_drill`), giúp hầu hết MCP client hỏi xác nhận người dùng trước khi chạy.
- **Job bất đồng bộ:** Các công cụ khởi tạo tác vụ nền trả về mã job (`deploymentId`) — agent dùng `get_job` để theo dõi đến khi hoàn tất.
- **Kiểm toán & giới hạn tần suất đầy đủ:** Mọi lệnh MCP đều đi qua cùng bộ rate limit và audit log như REST API, gắn nhãn `channel: mcp`.
