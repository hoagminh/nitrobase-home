---
title: 架构概览
description: 全面了解 Nitrobase 控制平面、受管服务器目录布局以及后台任务架构。
---

Nitrobase 以单实例控制平面的形式运行（一个应用容器 + 一个 PostgreSQL 16 容器），通过 SSH 或本机执行管理一台或多台 Linux 服务器——无需在你的服务器上安装常驻 Agent 或部署 Kubernetes。

## 整体拓扑架构

```mermaid
flowchart LR
  you([You / AI Agent]) -->|HTTPS / REST / MCP| panel["Nitrobase Panel<br/>TanStack Start + Bun + Postgres 16"]
  panel -->|SSH2 / Local nsenter| s1["Server A<br/>Docker + Traefik v3"]
  panel -->|SSH2 / Local nsenter| s2["Server B<br/>Docker + Traefik v3"]
  s1 --> a1["Supabase / Appwrite / PocketBase"]
  s2 --> a2["Standalone DBs / Git Apps / Custom Compose"]
  panel -->|rclone Backups| dest[("S3 / R2 / B2 / Local")]
```

## 控制平面

- **单实例设计：** 每个数据库仅运行**一个** Nitrobase 面板实例。任务队列、服务器级与应用级锁、定时调度器（备份、监控、更新检查、定时任务）以及 SSE/WebSocket 数据流均在进程内运行，内存占用可控（约 300 MB RAM）且无需引入额外的外部消息中间件。
- **数据库：** 内置 `postgres:16-alpine`（绝不暴露到宿主机网络），通过 Drizzle ORM 访问。
- **静态加密：** 所有敏感数据（SSH 密钥、应用环境变量、数据库密码、备份目标凭据、通知密钥等）均使用 `ENCRYPTION_KEY` 通过 AES-256-GCM + HKDF-SHA256（Format v3）进行加密。

## 受管服务器目录布局

每台受管服务器均运行标准 Docker Engine 以及 **Traefik v3** 反向代理（`nitrobase-traefik`）。Nitrobase 将所有受管状态存放在 `NITROBASE_ROOT` 下（默认为 `/etc/nitrobase`）：

```text
/etc/nitrobase/
  apps/<folder>/                  # Rendered docker-compose.yml, .env (0600), service-env/, app data
  traefik/
    traefik.yml                   # Static Traefik v3 config
    dynamic/
      middlewares.yml             # Shared security headers & middlewares
      app-<key>.yml               # Flat per-app routing files
    acme/acme.json                # Let's Encrypt certificates
  tunnel/cloudflared.env          # Cloudflare Tunnel token (0600), when enabled
  backup-work/                    # Ephemeral staging area (swept after jobs)
  git-inspect/                    # Ephemeral shallow clones during Git wizard inspection
```

## 网络隔离

- **应用专属私有网络：** 每个应用的 compose 服务在其独立的私有 Docker 默认网络内互通。
- **共享代理网络（`nitrobase-network`）：** 禁止在 compose 文件中直接声明 `nitrobase-network`。相反，Nitrobase 会在 `up`/`start` 之后仅将需要路由的容器（`nitrobase.routed=true`）**仅按容器名**（不附带服务名别名）加入该网络，从而避免两个不同应用中的 `kong` 或 `web` 服务发生名称冲突。
- **按关联隔离的数据库网络（`nitrobase-link-<id>`）：** 将应用关联到独立数据库时，仅会将相互关联的容器接入专用的桥接网络。
- **隔离的隧道网络（`nitrobase-tunnel`）：** 启用 Cloudflare Tunnel 时，Traefik 会在专用子网（`172.31.254.0/29`）上绑定私有隧道入口（`:8081`），仅 `nitrobase-cloudflared` 可以访问，应用容器和公网均无法触达。
- **面板网络（`nitrobase-panel`）：** 当通过 Traefik 代理面板自身时，Traefik 通过专用私有网络访问 `nitrobase_app:3000`。

## 任务与锁机制

部署、备份、恢复、更新、迁移以及服务器初始化均作为可追踪的 **Jobs（任务）** 运行，支持实时日志流（SSE）、服务器级与应用级互斥锁，以及面板在任务执行中途重启后的安全恢复机制。
