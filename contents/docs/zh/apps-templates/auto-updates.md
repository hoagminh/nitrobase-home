---
title: 自动更新与回滚
description: 面向模板、数据库和 Git 应用的定时更新检查、备份优先更新、维护窗口以及回滚模式。
---

Nitrobase 会持续监控带有版本管理的应用（应用市场模板、独立数据库和 Git 分支）是否有新版本发布，并提供一键或自动化的“备份优先”更新及回滚保护。

## 更新检查

- 当 `APP_UPDATE_CHECK_ENABLED=true` 时，通过 `APP_UPDATE_CHECK_CRON` 定时执行（默认 `41 */6 * * *`，每 6 小时一次）。
- Git 分支最新提交检查可通过 `APP_UPDATE_CHECK_GIT=true` 独立开关。
- 发现可用更新时，仪表盘、侧边栏和应用列表会显示 **Update available** 徽标，并触发 `app.update_available` 通知事件。
- 批量更新支持单次最多更新 `50` 个应用（`APP_UPDATE_BATCH_MAX`）。

## 安全更新流水线

执行更新时，系统按以下流程推进：

1. **更新前备份：** 默认启用（自动更新时强制启用）。在修改应用前创建完整备份。
2. **部署新版本：** 解析新的发布版本/提交，渲染更新后的配置与覆盖层，拉取或构建镜像并重启服务。
3. **就绪与稳定性校验：** 等待 HTTP 健康探测通过，并确保每个容器在 `APP_READY_STABLE_MS` 期间（默认 `20s`，连续 `3` 次采样）保持就绪且无重启，同时未触发 `APP_DEPLOY_RESTART_LIMIT`（默认 `6` 次重启）。
4. **失败自动回滚：** 具体行为由模板或数据库引擎的 `[updates].rollback` 策略决定：
   - `redeploy`（默认）：重新部署先前锁定的版本/提交（数据保持不变）。
   - `restore`：恢复更新前创建的备份（适用于新版本会对数据文件执行不可逆迁移的场景，例如 MariaDB 或 Valkey 的向前升级）。如果未创建备份，则会降级为 `manual`，以避免旧版二进制程序在已迁移的数据上启动。
   - `manual`：保留现场交由运维人员人工处理，并触发 `app.update_failed` 事件。

## 自动更新与维护窗口

在应用的 **Update policy**（需要 `app.update_policy.manage` 权限）中，你可以选择自动应用 **patch** 或 **minor** 语义化版本（semver）更新（非语义化版本绝不会自动应用）：

- 自动更新始终会先执行备份。
- 新的自动更新仅在配置的维护窗口内启动：由 `APP_AUTO_UPDATE_CRON`（默认 `0 3 * * *`，每天 03:00）触发，持续时长为 `APP_AUTO_UPDATE_WINDOW_MINUTES`（默认 `120` 分钟）。
