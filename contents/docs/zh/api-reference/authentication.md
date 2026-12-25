---
title: API 认证
description: 创建个人与团队 API Token（nbk_...），配置权限预设、过期时间以及 REST 和 MCP 的速率限制。
---

Nitrobase 在 `/api/v1` 提供团队作用域的 REST API，并在 `/api/mcp` 提供 Model Context Protocol（MCP）服务器。两者共用同一套以 `nbk_` 为前缀的 Bearer API Token。

## 创建 API Token

1. 前往 **Settings → API tokens**。
2. 点击 **Create token**（个人 Token 在你自身权限范围内生效；创建团队 Token 需要 `tokens.manage` 权限）。
3. 选择一个 **Preset**（权限预设）或手动勾选单项权限，并设置过期时间（最长有效期由 `API_TOKEN_MAX_TTL_DAYS` 控制，默认 `365` 天）：
   - **Read-only：** 仅查看服务器、应用、任务、备份和监控指标，不做任何变更。
   - **Deployer (CI)：** 拥有 `app.deploy`（及隐含的查看权限）——可部署、重新部署、重启应用并跟踪任务进度。
   - **Backups operator：** 拥有 `backup.create`（及隐含的查看权限）——可触发并查看备份。
   - **Admin：** 授予你当前拥有的全部团队权限。
   - **AI agent (read-only)：** 拥有 `server.view`、`app.view`、`backup.view`、`monitoring.view`——可使用除 `preflight_app`（需要 `app.deploy`）之外的所有只读 MCP 工具。
   - **AI agent (operator)：** 在只读代理权限基础上增加 `app.deploy` 和 `backup.create`——可读取全部信息，并能创建、部署、启动、停止、重启和备份应用。
4. 复制生成的 Token（`nbk_...`）。Token 仅显示**一次**，服务端仅以加密哈希形式存储。

## 认证请求

在 `Authorization` 请求头中携带 Token：

```bash
curl -H "Authorization: Bearer nbk_your_token_here" \
  https://panel.example.com/api/v1/apps
```

## 速率限制与审计

- **速率限制：** 每个 Token 每分钟 `120` 次请求（认证前按客户端 IP 计算），可通过 `API_RATE_LIMIT` 和 `API_RATE_WINDOW_MS` 环境变量调整。超出限制将返回 HTTP `429`。
- **审计日志：** 每一次 REST 和 MCP 调用都会记录到团队审计日志中（MCP 调用会标记为 `channel: mcp`）。
- **状态码：** `401`（Token 缺失、无效、已吊销或已过期）、`403`（Token 缺少所需权限）、`404`（Token 所属团队中未找到对应资源）、`429`（触发速率限制）。
