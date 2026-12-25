---
title: Nitrobase 自身备份
description: Nitrobase 控制平面数据库的加密备份、清单格式以及定时异地副本。
---

除了备份你的应用之外，Nitrobase 还会将其自身的 PostgreSQL 控制平面数据库（包含服务器、应用、加密凭据、域名、定时计划、审计日志及团队配置）备份到 **Data → Backups**（需要 `instance.manage` 权限，仅限实例管理员）。

## 自身备份包含的内容

每份自身备份都会以 `nitrobase/<date>-<id>.tar.gz.enc` 的形式上传，并记录其 SHA-256 校验和：

1. **PostgreSQL 转储（`nitrobase.sql`）：** 使用 `pg_dump`（`SELF_BACKUP_PG_DUMP`）生成的完整逻辑转储。
2. **清单（Manifest）：** 包含 Schema/应用版本、时间戳以及实例标记在内的元数据。
3. **可移植 OpenSSL 加密：** 使用 OpenSSL `aes-256-cbc` 搭配 PBKDF2-SHA256（`SELF_BACKUP_PBKDF2_ITERATIONS=200000`）和你的 `ENCRYPTION_KEY` 对 gzip 压缩的 tar 归档进行加密。

## 升级前强制自身备份

每当你在 **Settings → Instance** 中触发面板内 Nitrobase 升级时，Nitrobase 在拉取新镜像或执行数据库迁移之前，都会强制向你选择的存储目标执行一次全新的自身备份。

:::caution[请分开保管你的 ENCRYPTION_KEY]
自身备份归档使用 `ENCRYPTION_KEY` 加密，同时转储数据库中的敏感凭据也使用 `ENCRYPTION_KEY` 加密。请将你的 `.env`（或 `ENCRYPTION_KEY`）保存在独立的密码管理器中——切勿与备份文件存放在同一个存储桶内。
:::
