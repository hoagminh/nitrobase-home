---
title: 灾难恢复与 Split-Brain Guard（脑裂保护）
description: 通过自备份在面板内或经由 CLI 在新服务器上恢复 Nitrobase，并了解脑裂保护机制。
---

如果运行 Nitrobase 面板的服务器发生故障，或者你需要将面板迁移到新机器，只需一份**自身备份**（`nitrobase/<date>-<id>.tar.gz.enc`）以及旧的 `ENCRYPTION_KEY`，即可恢复整个控制平面。

## 方式一：通过面板恢复（推荐）

1. 在新机器上全新安装一个 Nitrobase 实例（使用安装脚本、Docker 安装器或手动 Compose 均可）。
2. 打开面板的 **First-Run Setup**（首次初始化）页面，选择 **Restore from a backup**。
3. 输入新实例的 **Setup Token**，上传 `nitrobase/<date>-<id>.tar.gz.enc`，并同时填写其 **SHA-256 checksum**（可在 **Data → Backups** 中查看）和**旧的 `ENCRYPTION_KEY`**。
4. Nitrobase 会验证校验和、解密归档（附带解压炸弹防护限制：解压后上限 `2 GB` / 上传上限 `256 MB`）、使用非特权 PostgreSQL 角色（`nitrobase_restore`，拦截 `COPY ... PROGRAM` 及超级用户语句）导入 `nitrobase.sql`、针对新版本执行必要的数据库迁移，并使用新服务器的 `ENCRYPTION_KEY` 重新加密所有已存储的密钥。

## 方式二：通过 CLI 手动恢复

如果你更倾向于在配置了**相同** `ENCRYPTION_KEY` 和 `SESSION_SECRET` 的全新安装环境上手动恢复：

```bash
# 1. Verify integrity against the checksum recorded in Data → Backups
sha256sum backup.tar.gz.enc

# 2. Decrypt and extract
export ENCRYPTION_KEY='<your-old-encryption-key>'
openssl enc -d -aes-256-cbc -pbkdf2 -md sha256 -iter 200000 \
  -pass env:ENCRYPTION_KEY -in backup.tar.gz.enc | tar -xzf -

# 3. Start PostgreSQL and load the dump
docker compose -f docker-compose.prod.yml up -d postgres
docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -U nitrobase -d nitrobase < nitrobase-backup/nitrobase.sql

# 4. Start the panel
docker compose -f docker-compose.prod.yml up -d
```

## Split-Brain Guard（脑裂保护）

每个 Nitrobase 数据库都存储着一个 `instance_id`，它会与面板数据卷上的标记文件（`INSTANCE_MARKER_FILE`，默认 `.data/instance-id`，可通过 `INSTANCE_ID` 覆盖）进行比对。

当数据库恢复到一台新机器上时，标记文件不匹配，面板会以 **Paused（已暂停）** 状态启动：

- 不会执行任何后台任务、定时备份、应用更新或监控循环。
- 在旧面板可能仍在运行期间，不会对任何托管服务器进行改动。

**请先永久停止旧的 Nitrobase 实例**，然后以实例管理员身份登录新面板，点击 **"This database was moved — resume here"** 接管所有权。
