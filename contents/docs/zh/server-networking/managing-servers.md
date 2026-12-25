---
title: 服务器管理与初始化引导
description: 添加远程 VPS 节点或本机（Localhost），支持变更预览的引导式初始化、归属标记以及资源限制。
---

Nitrobase 既可以管理其自身运行的机器（*Localhost*），也可以通过 SSH 管理任意数量的远程 **Ubuntu 或 Debian** 服务器。

## 添加远程服务器

1. 导航至 **Servers → Add Server**。
2. 填写服务器信息：
   - **Host IP / Hostname**
   - **SSH Port**（默认 `22`）
   - **Username**（默认 `root`）
   - **Authentication：** 选择 SSH 密钥（在 **Settings → SSH keys** 中管理）或密码认证。
3. 测试连接，以验证 SSH 可达性以及主机密钥指纹。

## 引导式服务器初始化（Bootstrap）

在对服务器进行任何修改之前，**Bootstrap** 会先检查目标主机，并清晰展示即将执行的每一项变更预览：

- **操作系统与基础软件包：** 验证是否为 Ubuntu 或 Debian（`/etc/os-release`），并安装缺失的基础工具（`ca-certificates`、`curl`、`wget`、`git`、`jq`、`openssl`）。
- **Docker Engine：** 如尚未安装，则从 Docker 官方 apt 仓库安装 `docker-ce`、`docker-ce-cli`、`containerd.io`、`docker-buildx-plugin` 和 `docker-compose-plugin`，并启用 `docker` 服务。
- **目录结构：** 创建 `/etc/nitrobase`（包含 `apps/`、`traefik/dynamic/`、`traefik/acme/`、`logs/` 等目录）。
- **共享代理网络：** 创建 `nitrobase-network` Docker 桥接网络。
- **Traefik v3：** 启动 `nitrobase-traefik` 容器（默认镜像 `traefik:v3.6.25`），启用动态文件路由与 Let's Encrypt ACME 支持。
- **防火墙与端口检测：** 检查 `80` 和 `443` 端口是否可达/可用（若已配置为仅使用 Cloudflare Tunnel 模式，则会跳过公网端口检测）。
- **归属标记：** 为 Traefik 容器打上 `nitrobase.instance=<instanceId>` 标签，防止两个 Nitrobase 面板误管同一台服务器并发生冲突。

## 服务器资源限制

在 **Server → Settings → Resource limits** 中，管理员可以强制要求部署到该服务器上的每个服务都配置内存/CPU 限制。在应用预检阶段，如果该服务器上所有应用配置的内存或 CPU 限制总和超过了硬件资源的 `RESOURCE_OVERCOMMIT_PERCENT`（默认 `100%`），Nitrobase 会发出告警。
