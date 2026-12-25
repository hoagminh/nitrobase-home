---
title: 告警与通知
description: 配置 Email (SMTP)、Discord、Slack、Telegram 和 HMAC 签名 Webhook 通道，支持去重与按事件订阅。
---

在 **Settings → Notifications**（需要 `notification.manage` 权限）中配置通知通道，即可实时接收任务、备份、监控阈值、TLS 证书、更新及安全事件的告警通知。

## 支持的通知通道

| 通道 | 配置项 | 说明 |
| :--- | :--- | :--- |
| **Email (SMTP)** | 主机、端口（`587`/`465`）、加密方式（`STARTTLS`、`TLS` 或内网下的 `None`）、凭据、发件人/收件人地址。 | 支持逗号分隔的多个收件人列表。 |
| **Discord** | Discord 频道 Webhook URL。 | 默认仅允许公网 HTTPS，可选开启私有网络开关。 |
| **Slack** | Slack Incoming Webhook URL。 | 默认仅允许公网 HTTPS，可选开启私有网络开关。 |
| **Telegram** | Bot Token（来自 `@BotFather`）以及数字 Chat ID 或 `@channelname`。 | Bot 必须是目标群组或频道的成员。 |
| **Webhook** | 目标端点 URL + 自动生成的 64 位十六进制签名密钥。 | 发送 JSON `POST` 请求，并在 `x-nitrobase-signature` 请求头中附带 HMAC-SHA256 签名（同时携带 `x-nitrobase-timestamp`、`x-nitrobase-event`、`x-nitrobase-delivery`）。 |

## 事件分类

每个通道均可独立勾选需要订阅的事件类型：

- **任务（Jobs）：** 部署/任务失败与成功、Git 构建失败与部署、定时任务失败/跳过、被拒绝的推送 Webhook。
- **备份（Backups）：** `backup.failed`、`backup.drill_failed`（默认启用，包含被拒绝执行的定时恢复演练）、`backup.drill_passed`（按需开启）、`backup.stale`（在 `BACKUP_STALE_DAYS` 内无成功备份，默认 2 天）。
- **监控（Monitoring）：** `alert.opened`、`alert.resolved`、`server.unreachable`、`server.reachable`。
- **域名与证书（Domains & certificates）：** `cert.expiring`（14 天内到期）、`cert.error`。
- **更新（Updates）：** `app.update_available`、`app.update_rolled_back`、`app.update_failed`。
- **安全（关键事件）：** `security.new_login`（新设备/新 IP 登录）、`security.2fa_disabled` 以及 `security.secret_revealed`（按需开启）。

## 可靠性与告警风暴防护

- **失败重试：** 投递失败时最多重试 `4` 次（`NOTIFY_MAX_ATTEMPTS`），采用从 `5s` 开始的指数退避策略。
- **去重与限流：** 同一通道上相同的 `(event, subject)` 通知会在 `30` 分钟内去重（`NOTIFY_DEDUPE_WINDOW_MS`），且单通道每小时最多投递 `30` 次（`NOTIFY_RATE_LIMIT`）。
- **关键事件直通：** 安全事件（`security.new_login`、`security.2fa_disabled`、`security.secret_revealed`）**绝不**去重或限流，确保告警风暴不会掩盖任何安全事件。
- **本地化：** 通知文案使用 `NOTIFY_LOCALE`（默认 `en`，支持 `en`、`vi`、`de`、`fr`）。投递历史保留 `30` 天。
