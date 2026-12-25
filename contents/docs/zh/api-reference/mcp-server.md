---
title: MCP Server（AI 代理）
description: 通过位于 /api/mcp 的无状态 Streamable HTTP MCP Server，将 Claude Code、Cursor 等 AI 编程代理连接到 Nitrobase。
---

Nitrobase 在 `/api/mcp` 内置了 **Model Context Protocol（MCP）** 服务器（采用无状态 **Streamable HTTP** 传输协议、JSON 响应，每次 `POST` 传输单条 JSON-RPC 消息），并与 REST API 共用同一套 `nbk_...` API Token 进行认证。

## 连接 Claude Code

```bash
claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
  --header "Authorization: Bearer nbk_..."
```

## 连接 Cursor 或其他 MCP 客户端

将服务器配置添加到你的**用户级** MCP 配置文件中（例如 `~/.cursor/mcp.json`）：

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

:::caution[切勿提交 API Token]
包含 `nbk_...` Token 的 MCP JSON 配置文件持有真实有效的密钥。请将其保存在用户级配置中（如 `~/.cursor/mcp.json`），切勿写入代码仓库的 `.mcp.json`，也切勿提交到 Git。`claude mcp add` 会将凭证安全地保存在本地的 Claude Code 配置中。
:::

在 Nitrobase 界面中，**Settings → API tokens** 页面提供了 **Connect an AI agent** 面板，内置可直接复制的 Claude Code 与 JSON MCP 客户端配置片段（在新 Token 的一次性展示期间会自动预填）。

## 推荐的 Token 预设

- **AI agent (read-only)：** 授予 `server.view`、`app.view`、`backup.view`、`monitoring.view` 和 `database.view`。暴露涵盖服务器、应用、域名、Git 元数据、独立数据库、模板、备份、Restore Drills 和任务的全部被动只读工具（`preflight_app`、`preflight_git_app`、`inspect_git_repo`、`query_database`、`list_database_users` 等预演/容器探针工具仍需对应的操作权限）。
- **AI agent (operator)：** 额外增加 `app.deploy`、`backup.create`、`backup.drill`、`app.env.edit`、`app.source.manage`、`domain.manage`、`database.manage` 和 `database.write`——解锁全部 68 个 MCP 工具，支持应用市场应用、Git 应用、环境变量/端口、域名、独立数据库、备份与 Restore Drills 的完整生命周期操作，同时排除 `*.reveal` 以及高危基础设施权限（`app.delete`、`app.move`、`backup.restore`、`server.manage`）。

## MCP 工具的工作机制

- **基于 REST 自动生成：** 每个非流式 `/api/v1` 路由都会自动映射为一个 snake_case 命名的 MCP 工具（`listApps` → `list_apps`、`deployApp` → `deploy_app`、`getJob` → `get_job`）。
- **按权限控制可见性：** 代理只能看到其 Token 有权调用的工具。
- **安全注解：** 只读工具标记为 `readOnlyHint: true`；变更类工具标记为 `destructiveHint: true`（`backup_app`、`start_backup_drill` 等追加型/非破坏性工具除外），以便大多数 MCP 客户端在执行前提示用户确认。
- **异步任务：** 启动后台操作的工具会返回任务 ID（`deploymentId`），代理可通过轮询 `get_job` 跟踪直至完成。
- **完整审计与速率限制：** 每一次工具调用都会经过与 REST 请求相同的速率限制器和审计日志记录器，并打上 `channel: mcp` 标签。
