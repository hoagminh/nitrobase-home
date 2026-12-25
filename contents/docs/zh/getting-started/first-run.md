---
title: 首次运行配置与管理员创建
description: 首次启动时认领实例管理员账号，或从现有自备份中恢复。
---

当你在浏览器中打开新安装的 Nitrobase（地址为 `http://<server-ip>:3000`，在配置 HTTPS 前建议先通过 SSH 隧道访问，例如 `ssh -L 3000:localhost:3000 root@<server-ip>`），系统会显示**首次运行配置（First-Run Setup）**页面。

## 一次性 Setup Token

为防止他人在你之前访问刚部署好的面板并抢先认领，Nitrobase 在第一个账号创建完成前始终需要一次性 **Setup Token**：

- **使用安装脚本或 Docker 安装镜像部署：** 安装程序会自动生成 32 位字符的 `SETUP_TOKEN`，将其写入 `.env` 文件并在终端中打印。
- **未使用 `SETUP_TOKEN` 的手动 Compose 安装：** Nitrobase 会在启动时自动生成一次性令牌并输出到日志中，直到创建首个账号为止：
  ```bash
  docker compose logs app | grep "Setup token"
  ```

## 方式 A：创建实例管理员

1. 打开 `http://<server-ip>:3000`（或通过 SSH 隧道打开 `http://localhost:3000`）。
2. 输入你的 **Setup Token**。
3. 输入管理员邮箱和密码（**至少 8 位字符**）。
4. 提交以创建首个账号。该账号将成为**实例管理员（Instance Administrator）**，同时也是初始团队的**所有者（Owner）**。

## 方式 B：从自备份恢复

如果你正在将现有的 Nitrobase 实例迁移到新服务器：

1. 在首次运行界面选择 **Restore from a backup**（从备份恢复）。
2. 输入 **Setup Token**。
3. 上传加密的自备份归档文件（`nitrobase/<date>-<id>.tar.gz.enc`，默认最大支持 256 MB）。
4. 输入对应的 **SHA-256 校验和**（可在 **Data → Backups** 中查看）以及旧服务器上的**旧 `ENCRYPTION_KEY`**。
5. Nitrobase 会验证校验和、解密归档文件，以非特权 PostgreSQL 角色（`nitrobase_restore`）导入数据，执行当前版本所需的数据库迁移，并使用新服务器的 `ENCRYPTION_KEY` 重新加密所有密钥。
6. 恢复后的面板默认以**暂停（Paused）**状态启动（Split-Brain Guard 脑裂保护机制），直到实例管理员确认接管。

## 安装后检查清单

登录后，控制台的 **Getting started** 检查清单会引导你完成以下配置：

1. **准备服务器：** 初始化 *Localhost*，或通过 SSH 添加远程 VPS。
2. **部署你的第一个应用：** 从应用市场模板、独立数据库、Git 仓库或自定义 compose 文件中进行部署（对于启用路由的应用，系统会自动配置免费的 `*.sslip.io` 域名与 HTTPS）。
3. **添加异地备份目标：** 在 **Data → Destinations** 中配置 S3、Cloudflare R2 或 Backblaze B2，并关联备份计划。
4. **加固面板安全：** 在 **Settings → Instance** 中为面板配置带 HTTPS 的域名，启用**双因素认证（2FA）**，并设置通知渠道。
