---
title: 安全与加密
description: 静态认证加密 AES-256-GCM（Format v3）、Compose 安全策略、SSRF 防护与登录加固机制。
---

安全机制贯穿 Nitrobase 的每一层——从存储密钥的认证加密，到严格的 Docker Compose 沙箱限制和登录速率限制。

## 静态密钥加密（Format v3）

PostgreSQL 中存储的所有敏感数据——包括 SSH 私钥、服务器密码、应用环境变量、服务密钥文件、数据库凭据、备份目标密钥、Cloud Sync 令牌以及通知密钥——均采用 **Format v3** 进行静态加密：

- **加密算法：** `AES-256-GCM`（带 12 字节随机 IV 与固定 16 字节认证标签的认证加密）。
- **密钥派生：** 使用 `HKDF-SHA256` 从 `ENCRYPTION_KEY` 派生 32 字节密钥，固定盐值为 `nitrobase/secrets-at-rest`，info 为 `aes-256-gcm/v3`。
- **密文格式：** `v3:` + `base64(iv[12] || authTag[16] || ciphertext)`。
- **篡改检测：** 任何篡改、截断、前缀缺失或密钥错误都会导致 GCM 认证立即失败。
- **密钥轮换回退：** 解密时，如果当前 `ENCRYPTION_KEY` 的 GCM 认证失败，Nitrobase 会自动依次尝试 `ENCRYPTION_KEY_PREVIOUS` 中的各个旧密钥（逗号分隔，最新的在前），确保密钥轮换前的备份归档（`env.enc`）依然可以恢复。

:::note[自备份归档加密]
数据库字段和应用 `env.enc` 文件采用 AES-256-GCM（Format v3），而 Nitrobase 的可移植**自备份**归档（`.tar.gz.enc`）则使用 OpenSSL `aes-256-cbc -pbkdf2 -md sha256 -iter 200000` 配合 `ENCRYPTION_KEY` 加密，以便你在任意机器上通过标准 `openssl` 命令完成解密。
:::

## Docker Compose 安全策略

无论是应用市场模板、上游 GitHub 仓库还是自定义 compose 文件，都会在渲染阶段以及服务器上经过完整插值解析后的 `docker compose config --format json` 模型阶段接受双重解析、重写与校验：

- **禁止宿主机逃逸：** 相对绑定挂载、`env_file` 与构建上下文均被严格限定在 `/etc/nitrobase/apps/<folder>` 目录内。严禁挂载应用目录本身、`.env`、`custom.env`、`service-env/` 或 `docker-compose.yml`，且会校验宿主机路径不存在符号链接穿越。
- **默认禁止不安全权限：** `privileged`、`network_mode: host`、`pid/ipc/uts/userns_mode: host`、`cap_add`、`devices`、`security_opt`、Docker Socket 挂载、应用目录之外的宿主机路径以及外部数据卷/网络默认全部拒绝，除非模板的 `[security]` 段落显式加入白名单（并在部署向导中触发确认警告）。
- **始终禁止项：** 其他应用的 `container:` 命名空间、`network_mode: bridge`、`device_cgroup_rules`、`cgroup_parent`、`runtime`、`sysctls`、`isolation`、`oom_kill_disable`、`use_api_socket`、`external_links`、`include`、远程构建上下文，以及在安全相关字段中使用 `$` 变量插值。
- **禁止保留标签与端口：** `traefik.*`、`com.docker.*` 和 `nitrobase.*` 标签会被剥离或拦截；已发布的 `ports` 也会被剥离，除非通过模板的 `[[ports]]` 显式声明启用（宿主机保留端口 `22, 80, 443, 2375, 2376, 3000` 始终禁止占用）。

## 密钥脱敏与审计

- **自动密钥脱敏：** 在模板中标记为 `secret = true` 的环境变量，以及变量名匹配 `SECRET_ENV_NAME_PATTERN`（`PASS|SECRET|TOKEN|PRIVATE|_KEY$|^KEY$|ENC_KEY|CRYPTO`）或变量值为包含凭据的 URL 的环境变量，均会在 UI、API 响应和容器日志中自动脱敏。
- **审计追踪：** 每一项管理操作、API/MCP 调用以及密钥查看记录都会写入团队的审计日志（默认保留 365 天，单次最多支持导出 50,000 条记录）。

## 账号与会话加固

- **密码哈希：** 使用 `bcrypt`（`PASSWORD_BCRYPT_COST`，默认 `12`）进行哈希存储，要求至少 8 位字符。
- **双因素认证（2FA）：** 支持基于 TOTP 的动态口令，并提供 10 个一次性恢复码（`TWO_FACTOR_RECOVERY_CODES`）。
- **速率限制：** 内置针对失败登录（`LOGIN_RATE_PER_IP=20`、`LOGIN_RATE_PER_ACCOUNT=8`，每 15 分钟）、2FA 尝试（每 15 分钟 `6` 次）、注册（每 15 分钟 `10` 次）、API 请求（每分钟 `120` 次）及 Webhook（每分钟 `30` 次）的限流保护。
- **SSRF 防护：** 通知 Webhook、SMTP 主机、S3 端点以及 Cloud Sync 连接默认拦截内网/回环/链路本地地址与明文 HTTP，除非显式开启允许（例如在通知渠道/S3 配置中打开 `Private network` 开关）。
