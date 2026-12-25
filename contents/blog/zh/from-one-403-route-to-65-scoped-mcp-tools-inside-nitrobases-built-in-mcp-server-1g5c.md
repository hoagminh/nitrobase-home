---
title: "从一条 403 路由到 65 个细粒度 MCP 工具：Nitrobase 内置 MCP Server 揭秘"
description: "我第一次写到 Nitrobase 里的 MCP 时，集成还非常克制：只是一条受保护的代理路由……"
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

我第一次写到 **Nitrobase** 里的 MCP 时，集成还非常克制：只是一条指向 Supabase Studio MCP 端点的受保护代理路由，而且默认返回 `403 Forbidden`。

到了 **Nitrobase `0.2.0`**，MCP 不再只是一条单点转发路由。Nitrobase 现在在 `/api/mcp` 提供了**内置的 Model Context Protocol 服务器（MCP Server）**——暴露 **65 个带权限作用域的工具**，让你直接从 Claude Code、Cursor 或任意 Streamable HTTP MCP 客户端部署 Git 应用、创建和查询独立数据库、编辑环境变量、管理域名、查看日志以及运行备份。

我们没有为了 AI Agent 单独维护一套容易漂移的第二后端，整个 MCP Server（`src/server/api/mcp.ts`）直接由 Nitrobase 的 REST API v1 注册表（`src/server/api/v1.ts`）自动生成。下面介绍它的实现原理，以及它如何在不把服务器 root 权限交给 AI Agent 的前提下，让 Agent 真正派上用场。

## 1. 零漂移架构：66 条 REST 路由 -> 65 个 MCP 工具

在现有 API 外层手写并人工维护 MCP 包装器，几乎必然会导致校验规则、鉴权检查和响应结构逐渐分叉。

在 Nitrobase 中，`mcpTools()` 直接从 `apiRoutes` 机械派生出每一个 MCP 工具：

- **每条非流式路由对应一个工具：** `/api/v1` 中的 66 条 REST 路由直接映射为 65 个 MCP 工具（仅跳过流式端点）。
- **确定性命名与 Schema 合并：** 路由 ID 从 camelCase 转换为 snake_case（`listServers` -> `list_servers`），并将 `route.params` 与 `route.body` 的 Zod schema 合并为单一的 `inputSchema`。如果某条路由使用了非对象 schema，或者 `params` 与 `body` 存在同名键，`mcpTools()` 会直接抛错——在合入前就被 CI 拦下。
- **从 HTTP 语义推导 MCP 注解：** `GET` 路由默认附带 `{ readOnlyHint: true }`；变更类路由默认附带 `{ readOnlyHint: false, destructiveHint: true, idempotentHint: false }`，除非在路由定义中显式覆盖。
- **共享执行链路与审计追踪：** 每次工具调用都经过 `authenticateBearer`（复用与 `/api/v1` 相同的 `nbk_...` 令牌）和 `runApiRoute(..., "mcp " + tool.name)`，因此速率限制、团队隔离和审计日志对 REST 与 MCP 完全一致。
- **双格式输出 + 异步作业引导：** 每个工具同时返回格式化 JSON 文本 `content` 和 `structuredContent`（失败时设置 `isError: true`）。服务端级的 `instructions` 会明确告知 Agent：异步操作（部署、重启、备份、创建）会返回作业 ID，需要通过 `get_job` 轮询；同时在针对生产应用调用非只读工具前应先向用户确认。

## 2. 无状态 Streamable HTTP——以及为什么拒绝 JSON-RPC 批处理

`/api/mcp` 以无状态 JSON 模式运行 `WebStandardStreamableHTTPServerTransport`（`sessionIdGenerator: undefined`、`enableJsonResponse: true`）：

- 每次 `POST /api/mcp` 都会按调用方令牌创建一个轻量级单请求服务器实例，处理一条 JSON-RPC 消息，并在 `finally` 中干净关闭。
- `GET` 和 `DELETE` 返回 `405 Method Not Allowed`（没有粘性服务端会话，也没有重启后会丢失的长连接 SSE 状态）。
- **明确拒绝 JSON-RPC 批处理数组（`400 -32600`）：** 一次 HTTP `POST` 严格对应一条 JSON-RPC 消息，避免调用方在单次受限流约束的 HTTP 请求里夹带 50 次工具调用（同时批处理也已在 `2025-06-18` 版 MCP 规范中被移除）。

## 3. `0.2.0` 新增内容：42 个面向全生命周期自动化的新工具

提交 `8b59e40` 为 `/api/v1` 和 `/api/mcp` 扩充了覆盖四大核心工作流的 **42 个新操作**：

| 领域 | 新增工具数 | 示例 |
|---|---|---|
| **Git 应用** | 15 | `inspect_git_repo`、`create_git_deploy_key`、`preflight_git_app`、`create_git_app`、`list_git_releases`、`deploy_git_commit`、`rollback_git_release`、`update_git_build_secrets`、`set_git_webhook`、`rotate_git_webhook` |
| **独立数据库与关联** | 16 | `list_database_engines`、`create_database`、`upgrade_database`、`link_database`、`unlink_database`、只读 `query_database`、写入 `execute_database`、`create_managed_user`、`grant_database_user`、`drop_database_item` |
| **环境变量、密钥与端口** | 6 | `update_app_env`（通过 `updateAppEnvForApi` 对密钥副本与凭证 URL 脱敏）、`rotate_app_variable`、`rerun_app_rotate_hook`、`get_app_service_env`、`update_app_service_env`、`set_app_ports` |
| **域名** | 5 | `list_domains`、`add_app_domain`（省略时自动解析主服务/端口）、`remove_app_domain`、`set_primary_app_domain`、`check_app_domains` |

结合原有的服务器、应用、模板、日志、作业、备份与监控路由，AI Agent 现在可以完整执行：检查代码仓库、预检 Git 应用、创建 PostgreSQL 实例、将其关联到应用、绑定域名、部署指定提交，并持续轮询 `get_job` 直到部署健康——全程都通过强类型 MCP 工具完成。

## 4. 按权限过滤的工具发现与 AI Agent 令牌预设

安全从工具被调用之前就已经生效。在 `createMcpServer()` 中：

```ts
for (const tool of toolsOf(routes)) {
  if (!can(actor, tool.route.permission)) continue;
  server.registerTool(tool.name, ...);
}
```

如果令牌不具备某条路由的权限，**该工具甚至根本不会注册到 `tools/list` 中**。Agent 既不会把上下文浪费在无权执行的工具上，也不可能误调用它们。

在 **Settings -> API tokens** 中，Nitrobase `0.2.0` 内置了两套专门的 MCP 预设（`src/config/permissions.ts`）：

- **`AI agent (read-only)`（`agent-read-only`）：** 仅授予 `server.view`、`app.view`、`database.view`、`backup.view` 和 `monitoring.view`。它刻意比面向人类的 `Read-only` 预设更窄——不包含 SSH 密钥、团队成员信息与审计日志。
- **`AI agent (operator)`（`agent-operator`）：** 额外增加 `app.deploy`、`app.env.edit`、`app.source.manage`、`domain.manage`、`database.manage`、`database.write` 和 `backup.create`。

同样重要的是**这两套预设共同排除了什么**：

- 不包含 `app.env.reveal`、`database.credentials.reveal` 或 `ssh_key.reveal`（Agent 可以编辑或轮换密钥，但无法导出明文凭证）
- 不包含 `app.delete` 或 `server.manage`（无法抹除生产应用或服务器）
- 不包含 `backup.restore` 或 `backup.delete`（无法覆盖线上数据或删除恢复点）

## 5. 一键复制客户端配置片段，且不泄露 URL 凭证

为了方便连接 AI 客户端，Nitrobase 会生成开箱即用的配置片段（`src/features/tokens/mcp-snippets.ts`）：

- **Claude Code：**
  ```sh
  claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
    --header 'Authorization: Bearer <TOKEN>'
  ```
- **Cursor / Claude Code `.mcp.json`：**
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

这里还有两个加固细节（`c048b5f`）：`publicBaseUrl()` 在构造端点 URL 前会剥离任何 `user:pass@`、查询字符串和片段；而对于需要保存到磁盘的配置片段（`fileHoldsToken: true`），界面会明确提示该文件包含有效的 Bearer Token。

## 我的为现有平台接入 MCP Server 检查清单

- [ ] 直接从强类型 REST/RPC 注册表生成 MCP 工具，确保 Schema、鉴权和审计日志永不漂移
- [ ] 按令牌权限过滤 `tools/list`，而不是暴露全部工具等到调用时才报错
- [ ] 保持 Streamable HTTP 无状态并拒绝 JSON-RPC 批处理数组，确保限流与请求严格 1:1 对应
- [ ] 提供最小权限的 AI Agent 预设：允许部署和轮换密钥，同时阻断明文密钥查看与破坏性删除
- [ ] 每当生成的 MCP 配置片段会把 Bearer Token 写入本地文件时，明确向用户发出提醒

把 65 个基础设施工具交给 AI Agent，只有在权限边界由服务端强制执行——而不是靠系统提示词里一句礼貌的叮嘱——时才真正可行。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
