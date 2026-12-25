---
title: 应用备份与定时计划
description: 一致性数据库与存储卷备份（.tar.zst）、自动定时计划、保留策略、漏跑补执行以及恢复校验。
---

每一个应用市场应用、独立数据库以及自定义 Compose 应用都可以手动备份或按定时计划自动备份，并在之后原地恢复或克隆为一个全新的应用。

## 应用备份包含的内容

应用备份由应用所在服务器上的一个隔离的临时工具容器（`nitrobase-backup-tools`，无网络访问、无 `MKNOD` 权限）打包为 zstd 压缩归档（`.tar.zst`，`BACKUP_ZSTD_LEVEL=6`），并通过 `rclone` 上传：

- `manifest.json`：应用 ID、模板版本、固定的 commit SHA，以及归档中每个成员的 SHA-256 校验和与字节大小。
- `env.enc`：应用的 `.env` 与服务密钥，使用 `ENCRYPTION_KEY` 加密（AES-256-GCM Format v3）。
- `compose/docker-compose.yml`：当前部署使用的 Compose 文件。
- `db/<file>`：当模板或引擎定义了数据库备份策略时，包含一致性数据库转储文件（例如 `pg_dumpall`、`mysqldump`、`mariadb-dump`、Redis RDB、MongoDB 归档）。
- `files/<n>.tar` 与 `volumes/<n>.tar`：已配置的绑定挂载目录（`paths`）和命名 Docker 存储卷（`volumes`）。

当模板同时指定了 `stop` 与数据库转储时，Nitrobase 会先停止写入服务（保持数据库容器运行），执行一致性数据库转储，随后按配置停止数据库，打包文件与存储卷，并在完成后仅重启备份前原本处于运行状态的服务。

## 定时计划、保留策略与漏跑补执行

1. 打开目标应用或数据库，进入 **Backups** 标签页（需要 `backup.policy.manage` 权限）。
2. 选择 **Destination**（存储目标）、**Cron schedule**（默认 `0 3 * * *`，通过 `BACKUP_MIN_INTERVAL_MINUTES` 限制最小间隔为 `60` 分钟）以及 **Keep last** 保留份数（默认 `7`，最大 `1000`）。
3. **漏跑备份自动补执行（`BACKUP_CATCH_UP=true`）：** 如果在定时备份触发时 Nitrobase 处于离线状态，系统会在启动时检测到错过的任务并自动补执行。
4. **过期备份告警：** Nitrobase 每天会检查已启用的备份计划（`BACKUP_STALE_CRON`，默认 `37 7 * * *`）；如果在 `BACKUP_STALE_DAYS`（默认 `2` 天）内没有成功完成的备份，则会触发 `backup.stale` 告警事件。

## 恢复备份

Nitrobase 会校验归档文件的 SHA-256 校验和，验证归档内仅包含常规文件与预期成员，将每个成员与 `manifest.json` 逐一核对，随后执行恢复：

- **原地恢复（Restore in place）：** 按备份时的 commit/版本重新部署应用，并在启动服务前加载数据库转储与存储卷。
- **恢复为新应用（Restore as a new app）：** 创建一个拥有独立目录和域名的新应用，并加载备份数据（包含标记为 `external` 的 Docker 存储卷的备份会被拒绝）。
- **下载归档（Download archive）：** 直接从控制面板下载 `.tar.zst` 归档文件（需要 `backup.download` 权限；对于数据库，还需具备 `database.credentials.reveal` 权限）。

## 校验归档与 Restore Drills 的区别

*Verify archive*（校验归档）会检查归档文件的 SHA-256 校验和，并将每个成员与 `manifest.json` 比对，以证明文件本身完整无损。若要验证备份确实能顺利恢复，请运行自动化的 **Restore Drill**（按需或定时执行），在隐藏的临时副本中真实演练恢复过程——详见[自动化 Restore Drills（恢复演练）](/docs/backup-recovery/restore-drills)。
