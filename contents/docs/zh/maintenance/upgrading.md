---
title: 升级 Nitrobase
description: 在面板内一键升级 Nitrobase（含自动自备份与健康检查回滚），或通过命令行手动升级。
---

Nitrobase 每 6 小时检查一次新版本（`UPDATE_CHECK_CRON`，默认 `23 */6 * * *`），默认检查仓库为 `RELEASE_REPO`（`AydenGroup/nitrobase`）。设置 `RELEASE_CHANNEL=prerelease` 可接收测试版/预发布更新，设置 `UPDATE_CHECK_ENABLED=false` 则关闭自动检查。

## 方式一：面板内升级（推荐）

实例管理员可以直接在 **Settings → Instance** 中完成升级：

1. **排空任务：** Nitrobase 会等待当前运行中的所有任务结束，并在升级完成前拒绝接受新任务。
2. **强制自备份：** 在进行任何变更之前，先向你选定的目标位置创建一份全新的加密自备份。
3. **更新器容器：** 拉取新镜像并通过宿主机 Docker socket 启动一个临时更新器容器（`nitrobase-updater`，使用 `docker:28.5.1-cli`）。更新器会将 `.env` 备份为 `.env.before-upgrade`，更新 `NITROBASE_VERSION`，并重建 `nitrobase_app`。
4. **健康检查与自动回滚：** 最多等待 `UPGRADE_HEALTH_TIMEOUT_SECONDS`（默认 `300s`）直至 `/api/health` 检查通过。如果新版本未能进入健康状态，更新器会自动回滚到先前版本。

:::caution[回滚时的数据库迁移]
虽然面板容器会在健康检查失败时自动回滚，但数据库 Schema 迁移不会自动回退。如果新版本已经对 PostgreSQL 执行了迁移随后又启动失败，请恢复第 2 步创建的强制自备份。
:::

## 方式二：通过命令行升级

### 使用 Docker 安装器

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /opt/nitrobase:/opt/nitrobase \
  ghcr.io/aydengroup/nitrobase-installer:latest --version <version>
```

### 使用安装脚本

```bash
curl -fsSL https://nitrobase.app/install.sh | sudo bash -s -- --version <version>
```

### 手动 Docker Compose 升级

进入安装目录，下载新版本对应的 `docker-compose.prod.yml`，更新 `.env` 中的 `NITROBASE_VERSION`，然后运行：

```bash
docker compose -f docker-compose.prod.yml up -d
```
