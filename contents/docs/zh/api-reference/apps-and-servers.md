---
title: REST API 端点
description: Nitrobase /api/v1 端点的完整参考，涵盖服务器、应用、模板、备份、监控与任务。
---

以下所有端点均相对于 `https://<your-panel>/api/v1`，并需要携带请求头 `Authorization: Bearer nbk_...`。除 SSE 流式端点外，每个端点都会自动暴露为对应的 MCP 工具。

## 服务器与监控

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/servers` | `server.view` | 列出团队的所有服务器。 |
| `GET` | `/servers/{serverId}` | `server.view` | 获取单台服务器的详细信息。 |
| `GET` | `/servers/{serverId}/health` | `server.view` | 获取最新健康快照（CPU、内存、磁盘、负载）、应用/数据库数量及告警阈值。 |
| `GET` | `/servers/{serverId}/metrics/{range}` | `monitoring.view` | 获取指定时间范围 `range`（`1h`、`24h` 或 `7d`）内的分桶监控指标历史。 |

## 模板

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/templates` | `app.view` | 列出可部署的模板、可编辑输入项、环境要求及 `advanced` 标志。 |
| `GET` | `/templates/{templateId}/versions` | `app.view` | 列出指定模板的稳定版本及 `defaultRef`。 |

## 应用

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps` | `app.view` | 列出团队的所有应用。 |
| `POST` | `/apps/preflight` | `app.deploy` | 对新的应用市场应用执行只读预检（返回 `{ ok, checks }`）。 |
| `POST` | `/apps` | `app.deploy` | 创建并部署应用市场模板应用（会先执行预检；返回 `{ appId, deploymentId }`）。 |
| `GET` | `/apps/{appId}` | `app.view` | 获取应用概览（域名、服务；密钥已脱敏）。 |
| `GET` | `/apps/{appId}/env` | `app.view` | 获取 `.env` 文本和变量元数据，所有密钥值均已脱敏。 |
| `POST` | `/apps/{appId}/logs` | `app.view` | 读取最近 `tail` 行容器日志（可选按 `service` 和 `timestamps` 过滤），密钥已脱敏。 |
| `GET` | `/apps/{appId}/deployments` | `app.view` | 列出应用最近 50 次部署记录（按时间倒序）。 |
| `POST` | `/apps/{appId}/deploy` | `app.deploy` | 不传 `version` 时重新部署当前锁定的提交；传入 `version` 时更新至该版本（可选 `backupFirst`、`confirmDowngrade`）。 |
| `POST` | `/apps/{appId}/redeploy` | `app.deploy` | 按当前锁定的提交重新部署应用。 |
| `POST` | `/apps/{appId}/start` | `app.deploy` | 启动已停止的应用，或仅启动单个 `service`（`{ service? }`）。 |
| `POST` | `/apps/{appId}/stop` | `app.deploy` | 停止应用（保留数据），或仅停止单个 `service`（`{ service? }`）。 |
| `POST` | `/apps/{appId}/restart` | `app.deploy` | 重启应用，或仅重启单个 `service`（`{ service? }`）。 |

## 环境变量、服务密钥与发布端口

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `POST` | `/apps/{appId}/env` | `app.env.edit` | 更新应用的 `.env` 变量（返回脱敏后的密钥）。 |
| `POST` | `/apps/{appId}/env/rotate` | `app.env.edit` | 轮换由系统生成的应用环境变量。 |
| `POST` | `/apps/{appId}/env/rotate-hook` | `app.env.edit` | 重新运行变量的轮换后钩子（post-rotation hook）。 |
| `GET` | `/apps/{appId}/services/{service}/env` | `app.view` | 获取特定服务的环境变量（密钥已脱敏）。 |
| `POST` | `/apps/{appId}/services/{service}/env` | `app.env.edit` | 更新特定服务的环境变量。 |
| `POST` | `/apps/{appId}/ports` | `app.env.edit` | 设置应用对外发布的主机端口（需要传入 `acknowledged: true`）。 |

## 域名与 DNS/TLS 检查

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/domains` | `app.view` | 列出团队所有应用下的全部域名。 |
| `POST` | `/apps/{appId}/domains` | `domain.manage` | 为应用添加域名（省略 `service`/`port` 时默认沿用主域名配置）。 |
| `POST` | `/apps/{appId}/domains/{domainId}/remove` | `domain.manage` | 从应用中移除指定域名。 |
| `POST` | `/apps/{appId}/domains/{domainId}/primary` | `domain.manage` | 将指定域名设为应用的主域名。 |
| `POST` | `/apps/{appId}/domains/check` | `app.view` | 检查应用域名的 DNS 解析与 TLS 状态（`readOnlyHint: true`）。 |

## Git 应用、凭证、发布记录与 Webhook

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `POST` | `/git/inspect` | `app.deploy` | 检测 Git 仓库并自动识别构建配置（`readOnlyHint: true`）。 |
| `POST` | `/git/credentials/deploy-key` | `app.deploy` | 为 Git 仓库创建 SSH 部署密钥凭证。 |
| `POST` | `/git/credentials/token` | `app.deploy` | 为 Git 仓库创建 HTTPS 个人访问令牌（Personal Access Token）凭证。 |
| `POST` | `/git/apps/preflight` | `app.deploy` | 对新的 Git 应用执行只读预检（`readOnlyHint: true`）。 |
| `POST` | `/git/apps` | `app.deploy` | 创建并部署 Git 应用（会先执行预检；需要传入 `acknowledged: true`）。 |
| `GET` | `/apps/{appId}/git` | `app.view` | 获取应用的 Git 源码、构建与 Webhook 配置。 |
| `GET` | `/apps/{appId}/git/releases` | `app.view` | 列出应用的 Git 发布历史。 |
| `GET` | `/apps/{appId}/git/deliveries` | `app.view` | 列出应用最近的 Git Webhook 投递记录。 |
| `POST` | `/apps/{appId}/git/deploy` | `app.deploy` | 触发指定分支或提交的 Git 构建与部署。 |
| `POST` | `/apps/{appId}/git/rollback` | `app.deploy` | 将 Git 应用回滚到之前的发布版本。 |
| `POST` | `/apps/{appId}/git/source` | `app.source.manage` | 更新 Git 仓库 URL、分支或访问凭证。 |
| `POST` | `/apps/{appId}/git/build` | `app.source.manage` | 更新构建策略（`Dockerfile`、`Railpack`、`Static`）及构建选项。 |
| `POST` | `/apps/{appId}/git/build-secrets` | `app.source.manage` | 更新 Git 应用的构建时密钥。 |
| `POST` | `/apps/{appId}/git/webhook` | `app.source.manage` | 为应用启用或配置 Git 推送 Webhook。 |
| `POST` | `/apps/{appId}/git/webhook/rotate` | `app.source.manage` | 轮换应用的 Git Webhook 密钥。 |

## 独立数据库、关联、控制台与用户

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/databases/engines` | `database.view` | 列出支持的数据库引擎、版本及默认配置。 |
| `GET` | `/databases` | `database.view` | 列出团队的独立数据库。 |
| `GET` | `/databases/{databaseId}` | `database.view` | 获取独立数据库的详细信息。 |
| `GET` | `/databases/{databaseId}/size` | `database.view` | 获取数据库当前的磁盘占用与大小指标。 |
| `POST` | `/databases` | `database.manage` | 创建并置备独立数据库（省略 `version` 时使用引擎默认版本）。 |
| `POST` | `/databases/{databaseId}/upgrade` | `database.manage` | 将独立数据库升级到新版本。 |
| `GET` | `/apps/{appId}/databases` | `app.view` | 列出已关联到指定应用的独立数据库。 |
| `POST` | `/databases/{databaseId}/links` | `database.manage` | 将数据库关联到应用（省略 `urlEnv` 时默认使用该引擎的 URL 环境变量名）。 |
| `POST` | `/databases/links/{linkId}/unlink` | `database.manage` | 解除数据库与应用的关联。 |
| `POST` | `/databases/{databaseId}/query` | `database.manage` | 对数据库执行只读查询（`readOnlyHint: true`）。 |
| `POST` | `/databases/{databaseId}/execute` | `database.write` | 对数据库执行写入或 DDL 语句（`destructiveHint: true`）。 |
| `POST` | `/databases/{databaseId}/users/list` | `database.manage` | 列出数据库实例内的逻辑数据库和用户（`readOnlyHint: true`）。 |
| `POST` | `/databases/{databaseId}/databases` | `database.manage` | 在数据库实例内创建逻辑数据库。 |
| `POST` | `/databases/{databaseId}/users` | `database.write` | 创建数据库用户/角色。 |
| `POST` | `/databases/{databaseId}/grants` | `database.write` | 为数据库用户授予权限。 |
| `POST` | `/databases/{databaseId}/drop` | `database.write` | 从实例中删除逻辑数据库或用户。 |

## 备份与任务

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps/{appId}/backups` | `backup.view` | 列出应用的备份记录（按时间倒序）。 |
| `POST` | `/apps/{appId}/backups` | `backup.create` | 立即发起一次备份（`{ destinationId? }`；默认使用备份计划的目标位置）。 |
| `POST` | `/backups/{backupId}/drills` | `backup.drill` | 在隐藏的临时副本中启动一次 Restore Drills（`{ serverId? }`；返回 `{ drillId, deploymentId }`）。 |
| `GET` | `/apps/{appId}/drills` | `backup.view` | 列出应用的 Restore Drills 记录（按时间倒序），含状态与各项检查摘要。 |
| `GET` | `/drills/{drillId}` | `backup.view` | 获取单次 Restore Drills 的完整检查结果（`archive`、`volume`、`path`、`database`、`table`、`cleanup`）。 |
| `GET` | `/backups/destinations` | `backup.view` | 列出团队的备份目标位置（`{ id, name, type }`，不包含凭证）。 |
| `GET` | `/jobs` | `server.view` | 列出团队最近的任务（部署、备份、服务器操作等）。 |
| `GET` | `/jobs/{jobId}` | `server.view` | 获取单个任务的状态与详情。 |
| `GET` | `/jobs/{jobId}/stream` | `server.view` | 通过 Server-Sent Events（SSE）实时流式传输任务日志。 |

## 请求示例

```bash
# List apps
curl -H "Authorization: Bearer $TOKEN" https://panel.example.com/api/v1/apps

# Trigger a redeploy (returns { "deploymentId": "..." })
curl -X POST -H "Authorization: Bearer $TOKEN" \
  https://panel.example.com/api/v1/apps/<appId>/redeploy

# Read last 100 masked log lines
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tail": 100}' \
  https://panel.example.com/api/v1/apps/<appId>/logs
```
