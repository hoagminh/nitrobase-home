---
title: 服务器连接（SSH 与 Localhost）
description: 了解 Nitrobase 如何通过 SSH2 连接远程 VPS 节点，以及如何通过 nsenter 管理本机。
---

Nitrobase 支持两种服务器连接模式——两者通过统一的执行器层，运行完全相同的 Docker、Traefik、备份与监控命令。

## 1. 远程服务器（SSH2）

远程 Linux 服务器通过 **SSH2**（`ssh2` 库）进行管理：

- **身份认证：** 支持 SSH 私钥（Ed25519 或 RSA，可在 Nitrobase 内生成或在 **Settings → SSH keys** 中导入）或密码认证。所有私钥、私钥口令和密码均使用 AES-256-GCM（Format v3）静态加密存储。
- **主机密钥校验：** Nitrobase 会校验服务器的 SSH 主机密钥指纹（采用 TOFU——首次使用时信任，密钥变更时需显式确认），以防范中间人（MITM）攻击。
- **超时与保活：** 可通过 `SSH_READY_TIMEOUT_MS`（默认 `10s`）、`SSH_KEEPALIVE_MS`（`10s`）、`COMMAND_TIMEOUT_MS`（`10m`）和 `TERMINAL_IDLE_TIMEOUT_MS`（`30m`）进行配置。
- **无常驻 Agent：** Nitrobase 直接通过 SSH/SFTP 执行命令、拉取日志流、采集监控指标和传输文件，无需在你的 VPS 上安装任何后台守护进程。

## 2. 本机服务器（Localhost 宿主机模式）

每次全新安装 Nitrobase 时，系统都会自动创建一个 **Localhost** 服务器条目，代表面板自身运行的机器。

- 在 `docker-compose.prod.yml` 中，`nitrobase_app` 以 `privileged: true` 和 `pid: host` 运行。
- 执行模式由 `LOCAL_EXEC_MODE` 控制（默认 `auto`）：
  - `auto`：自动检测 Nitrobase 是否运行在容器内（检查 `/.dockerenv`、`/run/.containerenv` 或 cgroup mountinfo），并通过 `nsenter` 进入 PID 1 的命名空间直接管理宿主机操作系统与 Docker 守护进程——无需配置本机 SSH 回环连接。
  - `container`：始终使用 `nsenter`。
  - `host`：直接在宿主机上执行命令（适用于在 Docker 之外运行 Nitrobase，例如本地开发环境）。

:::note[macOS / Windows 上的 Docker Desktop]
在 Docker Desktop 上运行 Nitrobase 时，*Localhost* 服务器指的是 Docker 内部的 Linux 虚拟机，而非你的 macOS 或 Windows 宿主机操作系统。
:::
