---
title: "Nitrobase v0.3.0 发布：自动化 Restore Drills 与 68 个 MCP 工具"
description: "通过隔离的 Restore Drills 验证你的 PostgreSQL 和 Supabase 备份能否真正干净恢复，同时带来多语言通知以及更丰富的 AI Agent 工具集。"
publishedAt: "2026-12-17"
author: "nitrobase"
category: "release"
tags:
  - "v0.3.0"
  - "restore-drills"
  - "postgresql"
  - "mcp"
coverImage: "/uploads/blog-v0-3-0-cover.jpg"
featured: true
draft: false
---

从未演练过的备份，只是一厢情愿的祈祷。在 **Nitrobase v0.3.0** 中，我们正式推出 **自动化 Restore Drills**，让每一份备份都能在真正遇到紧急故障之前，先在隔离容器内完成端到端的恢复验证。

## 为什么自动化 Restore Drills 至关重要

传统的备份检查只能确认归档文件存在且不为空。而一次完整的恢复演练会走得远得多：

1. 在你的 VPS 上拉起一个临时的 PostgreSQL 容器。
2. 将最新的加密备份归档恢复到这个隔离实例中。
3. 对恢复后的数据库执行健康与完整性检查。
4. 清理临时容器并上报演练结果。

:::tip[对生产环境零影响]
Restore Drills 运行在完全隔离的 Docker 容器与网络中。你的线上 PostgreSQL 或 Supabase 工作负载绝不会被暂停或触碰。
:::

## 通过 API 触发演练

你可以在控制面板中配置定时自动演练，也可以随时通过 REST API 按需触发：

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## 68 个 MCP 工具与多语言通知

Nitrobase v0.3.0 还将内置的 MCP Server 扩展至 **68 个工具**，让 AI Agent 能够在 RBAC 权限约束下安全地巡检服务器健康、触发 Restore Drills 并管理应用部署。

此外，Webhook 与告警通知现已支持通过 `NOTIFY_LOCALE` 切换 `en`、`vi`、`de` 和 `fr` 多语言，贴合你团队的语言偏好。

## 升级到 v0.3.0

运行一行命令即可更新你的 Nitrobase 实例：

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

有任何反馈或疑问？欢迎加入我们的 [Discord 社区](https://discord.gg/C6vPwEpNV7)，或查阅 [Restore Drills 文档](/docs/backup-recovery/restore-drills)。
