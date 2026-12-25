---
title: "5 分钟在任意 VPS 上自托管 Supabase（生产环境指南）"
description: "一份完整的生产级指南：使用 Nitrobase 在 Ubuntu 或 Debian VPS（Hetzner、DigitalOcean、Vultr）上自托管 Supabase，自动配置 Docker、Traefik v3 HTTPS、ES256 密钥以及可验证备份。"
publishedAt: 2026-12-19
updatedAt: 2026-12-20
author: nitrobase
category: tutorial
tags:
  - supabase
  - self-hosting
  - vps
  - docker
  - traefik
  - postgresql
coverImage: /uploads/nitrobase-self-host-supabase-vps-2026-12-19.png
featured: false
draft: false
---

**省流版（TL;DR）：** 如果你想在 Ubuntu 或 Debian VPS 上自托管 Supabase，又不想手动折腾 `.env` 文件或排查 Traefik SSL，只需安装 [Nitrobase](/docs/getting-started/quickstart-vps)，通过 SSH 连接服务器，即可一键部署锁定版本的官方 Supabase 发行版（`v1.YY.MM`）。Nitrobase 会自动配置 Docker CE、Traefik v3 HTTPS（或 Cloudflare Tunnel）、加密生成的 ES256/HS256 API 密钥、加密 S3/R2/B2 备份，以及隔离的 Restore Drills。

自托管 Supabase 让你拥有完整的数据主权、固定费率的 VPS 成本，以及对 PostgreSQL 扩展与算力的直接掌控。直接克隆 `supabase/supabase` 并运行 `docker compose up -d` 确实能把容器跑起来，但要真正上线生产，你依然必须替换默认演示密钥、配置 TLS 证书、安全跟进月度版本升级，并验证备份确实可以恢复。

下面我们将介绍推荐的 VPS 规格、与裸跑 Docker Compose 的运维差异，以及适用于 Hetzner、DigitalOcean、Vultr、Linode 或任意裸金属 Linux 服务器的分步部署流程。

## 自托管 Supabase 的 VPS 配置要求

完整的 Supabase 技术栈包含 PostgreSQL（带 `pgvector`）、Supavisor 连接池、Kong API Gateway、GoTrue Auth、PostgREST、Realtime、Storage、Edge Functions 和 Supabase Studio。空载状态下，整套栈大约占用 1.0–1.5 GB 内存。

| 负载等级 | 最低配置 | 推荐配置 | 常见 VPS 月费 | 适用场景 |
| --- | --- | --- | --- | --- |
| **开发与预发（Dev & Staging）** | 2 vCPU、2 GB 内存（+2 GB swap）、40 GB SSD | 2 vCPU、4 GB 内存、40 GB NVMe | $4–$12 / 月 | 个人副业项目、预发环境、功能测试 |
| **生产 SaaS** | 2 vCPU、4 GB 内存、80 GB NVMe | 4 vCPU、8 GB 内存、160 GB NVMe | $12–$28 / 月 | 生产 Web/移动应用、活跃 Auth 与 Storage |
| **重度 Postgres / pgvector** | 4 vCPU、8 GB 内存、160 GB NVMe | 8 vCPU、16 GB 内存、320 GB NVMe | $28–$60 / 月 | 向量检索、高并发 Realtime、数据分析 |

:::tip[支持的操作系统]
请使用干净的 Ubuntu 22.04 / 24.04 LTS 或 Debian 12 服务器，并具备 root 或 `sudo` SSH 权限。在 2 GB 内存的实例上建议开启 2 GB swap，以缓冲容器镜像拉取和 `pg_dumpall` 时的内存峰值。
:::

## 手动 Docker Compose vs. 使用 Nitrobase 自托管

与直接维护原始 Docker Compose 文件相比，通过专用控制面板管理 Supabase 在六项日常运维工作上有着显著差异：

| 运维关注点 | 手动 `docker compose` | Nitrobase 自托管控制面板 |
| --- | --- | --- |
| **密钥与 API Keys** | 很容易把上游 `.env.example` 的演示密钥直接暴露上线 | 所有密钥均通过密码学随机生成，并存放在 AES-256-GCM 加密保险库中 |
| **Supabase `v1.26.04+` ES256 密钥** | 需要手动配置 JWKS 和 `overlay-api-keys.yml` | 自动生成 `sb_publishable_...`、`sb_secret_...` 以及 ES256 `JWT_KEYS` |
| **HTTPS 与反向代理** | 手动配置 Nginx/Caddy/Traefik 并维护证书续签 | 自动化 Traefik v3 Let's Encrypt SSL，或零公网端口开放的 [Cloudflare Tunnel](/docs/server-networking/cloudflare-tunnel) |
| **数据库与存储备份** | 脆弱的 `pg_dump` 定时脚本，容易漏掉角色、Vault 和存储文件 | 一致性 `pg_dumpall` + 存储卷 `.tar.zst` 归档，自动上传至 S3、Cloudflare R2 或 Backblaze B2 |
| **备份验证** | 往往直到故障发生时才第一次测试 | 在隔离的临时容器中自动执行 [Restore Drills](/docs/backup-recovery/restore-drills) |
| **Supabase Cloud 迁移** | 手动导出、比对 Schema、同步存储桶 | 内置 [Supabase Cloud Sync](/docs/guides/supabase-cloud-sync) |

## 第 1 步：在 VPS 上安装 Nitrobase

通过 SSH 登录到你的 Ubuntu 或 Debian 服务器，下载官方安装脚本，先检查内容再执行（也可以在 GitHub 上查阅带版本记录的源码 [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)）：

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

安装脚本会自动检查前置依赖、按需安装 Docker、生成 `ENCRYPTION_KEY`，并启动 Nitrobase 控制面板。完成后，打开终端输出的面板地址并创建管理员账号。

如果你不希望在宿主机上直接运行 Shell 脚本，可以使用官方 Docker 安装器镜像（`ghcr.io/aydengroup/nitrobase-installer:latest`），或参考 [VPS 快速上手文档](/docs/getting-started/quickstart-vps) 进行手动部署。

## 第 2 步：连接并初始化目标服务器

你可以把 Supabase 直接部署在运行 Nitrobase 的同一台 VPS 上，也可以通过 SSH 连接远程 VPS 节点：

1. 在 Nitrobase 面板中进入 **Servers -> Add Server**。
2. 填入你的 VPS IP 地址、SSH 端口和 SSH 密钥（Nitrobase 会通过 SSH2 TOFU 指纹校验主机密钥）。
3. 点击 **Bootstrap Server**，自动完成 Docker CE 安装、`/etc/nitrobase/apps` 下的隔离应用网络配置，以及带 Let's Encrypt HTTPS 的 Traefik v3 部署。

:::note[希望完全不开放公网端口？]
如果你的 VPS 位于严格防火墙之后，或者你不想开放 `80` 和 `443` 端口，可以在服务器初始化时启用 **Tunnel-Only 模式**，通过 [Cloudflare Tunnel](/docs/server-networking/cloudflare-tunnel) 暴露服务。
:::

## 第 3 步：一键部署完整 Supabase 技术栈

1. 进入 **Apps -> Deploy New App**，选择 **Supabase**。
2. 选择目标服务器，并指定一个锁定的月度发行版本（例如 `v1.26.04` 或更新版本）。
3. 填写你的域名（例如 `supabase.yourdomain.com`）。请先在 DNS 中将 `A` 记录指向你的 VPS IP，以便 Let's Encrypt 立即签发 TLS 证书。
4. 点击 **Deploy**。

部署过程中，Nitrobase 会自动完成以下操作：
- 拉取锁定的上游 `supabase/supabase` 发行版镜像。
- 生成独一无二的 `POSTGRES_PASSWORD`、`JWT_SECRET`、`ANON_KEY`、`SERVICE_ROLE_KEY` 和 Studio 凭据（彻底杜绝上游演示默认值）。
- 在 `v1.26.04+` 版本上自动配置非对称 ES256 `JWT_KEYS` / `JWT_JWKS`、`SUPABASE_PUBLISHABLE_KEY`、`SUPABASE_SECRET_KEY` 以及 `overlay-api-keys.yml`。
- 通过 SSE 实时流式输出部署日志，并在校验所有容器健康检查通过后将服务标记为在线。

关于 Supabase 专属管理标签页（Edge Functions 管理器、带审计日志的 SQL Runner 以及 Storage Repair），请参阅 [自托管 Supabase 深度指南](/docs/guides/supabase-self-hosting)。

## 第 4 步：配置加密备份与自动化 Restore Drills

仅对单个数据库执行 `pg_dump` 并不足以完整备份 Supabase，因为它会漏掉 Postgres 角色、`pg_cron` 任务、存储属主以及 Vault 密钥。具体原因可参阅 [为什么单靠 `pg_dump` 会破坏 Supabase 的迁移、角色、存储属主与 Vault](/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k)。

在 Nitrobase 中配置可验证备份的步骤如下：

1. 进入 **Backups -> Destinations**，接入一个 S3 兼容存储桶（Cloudflare R2、Backblaze B2、AWS S3 或 MinIO）。
2. 打开你的 Supabase 应用 -> **Backups**，设置每日定时计划并开启保留策略清理。Nitrobase 会将一致性 `pg_dumpall` 与存储卷一起打包为压缩的 `.tar.zst` 归档。
3. 开启 **Automated Restore Drills**，让 Nitrobase 定期启动隔离的临时容器，恢复最新备份并运行完整性校验；一旦异常立即告警，全程不触碰生产数据库。工作原理可阅读 [Nitrobase v0.3.0 中的自动化 Restore Drills](/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8)。

## 第 5 步：从 Supabase Cloud 迁移现有项目

如果你目前运行在 Supabase Cloud 上，正面临算力或出站流量限制，可以直接使用 Nitrobase 内置的 [Supabase Cloud Sync](/docs/guides/supabase-cloud-sync)。它提供引导式的一次性导入，将你的数据库、存储桶和 Edge Functions 迁移到自托管实例，方便你在预发环境充分验证，再择机短暂切换 DNS 和 API 密钥。

## 常见问题解答（FAQ）

### 在 VPS 上自托管 Supabase 需要多少内存？
完整的 Supabase 技术栈在空闲状态下占用 1.0–1.5 GB 内存。开发或预发环境建议至少 2 GB 内存 + 2 GB swap，生产负载建议 4 GB 到 8 GB 内存。

### 自托管 Supabase 是免费的吗？
是的。Supabase 和 Nitrobase 都可以免费自托管在你自己的硬件上。你只需支付 VPS 服务商的费用（在 Hetzner、DigitalOcean 或 Vultr 上通常为每月 $5–$20），外加每月几美元的异地 S3/R2 备份存储费。

### 可以在同一台 VPS 上运行多个 Supabase 实例或其他应用吗？
可以。Nitrobase 在 Traefik v3 之后将每个应用隔离在独立的目录和 Docker 网络中，只要 VPS 内存充足，你完全可以在同一台机器上同时运行 Supabase、Next.js/Git 应用、Redis、n8n 或 PocketBase。

### Nitrobase 如何在升级 Supabase 时避免破坏 `.env` 密钥？
Nitrobase 锁定官方月度 `supabase/supabase` 发行版本，升级时会自动延续加密保险库中的现有密钥；如果健康检查失败，还会按策略自动回滚。

### AI 编程助手可以管理我自托管的 Supabase VPS 吗？
可以。Nitrobase 内置了带有细粒度 RBAC 权限控制的 [Model Context Protocol (MCP) Server](/docs/api-reference/mcp-server)，让 Cursor 或 Claude Code 等 AI 助手无需 root SSH 权限，就能查看日志、检查健康状态并触发受权操作。
