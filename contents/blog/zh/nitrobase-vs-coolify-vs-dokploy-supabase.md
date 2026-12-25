---
title: "自托管 Supabase 选型对比：Nitrobase vs Coolify vs Dokploy（2026）"
description: "面向在 VPS 上自托管 Supabase 的 Nitrobase、Coolify 与 Dokploy 客观技术对比——涵盖密钥管理、备份、Restore Drills、Cloud Sync、升级与 MCP 自动化。"
publishedAt: "2026-12-20"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "coolify"
  - "dokploy"
  - "self-hosting"
  - "paas"
  - "docker"
coverImage: "/uploads/blog-nitrobase-vs-coolify-vs-dokploy-cover.jpg"
featured: true
draft: false
---

**TL;DR：** Coolify 和 Dokploy 擅长部署通用 Web 应用、Nixpacks 构建以及覆盖广泛的 Docker 模板目录。Nitrobase 则专注于安全运维自托管后端。它可以在任意 Ubuntu 或 Debian VPS 上管理自托管 Supabase 部署（包括生产环境，外加 Appwrite、PocketBase、独立数据库和 Git 应用），并提供一次性 Supabase Cloud Sync、带自动化 Restore Drills 的 Supabase 感知备份编排、AES-256-GCM 静态密钥加密，以及内置 68 个工具的 RBAC MCP Server。

寻找 Coolify 或 Dokploy 的 Supabase 替代方案时，开发者通常会遇到同一堵墙：在几乎任何 Docker 面板上 60 秒拉起一个 Supabase 模板都很容易，但把这套 12 容器的 BaaS 技术栈在生产环境中安全稳定地运维数月，则是完全不同的另一回事。

下面从架构、Supabase 生命周期管理、备份、安全性以及 Day-2 运维五个维度，对比 Nitrobase、Coolify 与 Dokploy。

## 横向对比：Nitrobase vs. Coolify vs. Dokploy

*基于截至 2026 年 12 月各项目官方文档记载的内置功能（[Nitrobase 文档](/docs)、[Coolify 文档](https://coolify.io/docs)、[Dokploy 文档](https://docs.dokploy.com)），不包含第三方插件或用户自定义脚本。具体功能可能因版本与部署配置而异。*

| 能力 | [Nitrobase](/docs) | [Coolify](https://coolify.io/docs) | [Dokploy](https://docs.dokploy.com) |
| --- | --- | --- | --- |
| **核心定位** | **BaaS 优先的 PaaS**（Supabase、Appwrite、PocketBase、数据库、Git 应用） | **通用 PaaS**（丰富的 Web 应用与一键服务目录） | **通用 PaaS**（轻量级 Docker 与 Compose 部署） |
| **Supabase 部署** | 锁定官方发布版本（`v1.YY.MM`）、加固的 ES256/HS256 密钥、先备份后升级与策略驱动回滚 | 一键 Docker Compose 服务模板 | 一键 Docker Compose 模板 |
| **Supabase Cloud Sync** | **内置一次性导入/导出**（数据库、基于 `rclone` 的 Storage、Edge Functions 与 `pg_cron`；非持续复制） | 无内置（需手动 `pg_dump` / CLI 脚本） | 无内置（需手动 `pg_dump` / CLI 脚本） |
| **Supabase 备份** | **原生 Supabase 感知编排**（将数据库、角色、数据卷与加密 env 作为整体）备份至 S3/R2/B2 | 定时将 Postgres / 数据卷备份至 S3（完整栈需自行编排） | 定时将 Postgres / 数据卷备份至 S3（完整栈需自行编排） |
| **自动化 Restore Drills** | **内置**（恢复至隔离 Docker 容器并校验数据表/数据卷，对生产零影响） | 手动恢复测试 | 手动恢复测试 |
| **密钥与加密** | **AES-256-GCM 静态加密**（主 `ENCRYPTION_KEY` 与 Postgres 分离、原子密钥轮换 + `ENCRYPTION_KEY_PREVIOUS` 兼容旧备份） | 加密数据库存储 + `.env` 管理 | 控制平面数据库内加密环境变量 |
| **反向代理与 SSL** | Traefik v3 自动 HTTPS + 原生 **Cloudflare Tunnel** | Traefik / Caddy 自动 HTTPS + Cloudflare Tunnel | Traefik 自动 HTTPS |
| **服务器监控** | **无 Agent SSH**（`/proc` 指标、容器状态、WebSocket 终端） | 内置服务器指标 + SSH | 内置服务器与容器监控 |
| **AI Agent / MCP 集成** | **内置 MCP Server**（68 个 RBAC 作用域工具，带限流与审计）+ OpenAPI 3.1 | REST API（社区 MCP 封装） | REST API |
| **多服务器与集群** | 基于 SSH 的多 VPS 管理（Ubuntu/Debian；单应用单节点，不支持 Swarm/K8s） | 多服务器 + Docker Swarm | 多服务器 + Docker Swarm |
| **技术栈与资源占用** | TypeScript（Bun + TanStack Start + PostgreSQL 16） | PHP（Laravel）+ PostgreSQL + Redis | TypeScript（Next.js）+ PostgreSQL + Redis |

## 为什么自托管 Supabase 会打破通用 PaaS 的假设

通用 Docker Compose 面板把 Supabase 当成普通的多容器应用看待：一份 YAML 文件加一段 `.env` 配置。但在生产环境中，Supabase 的行为更像是一个分布式数据库平台，而不是无状态的 Web 应用。

![通用 Docker Compose PaaS 工作流与 Nitrobase BaaS 感知生命周期的架构对比图](/uploads/blog-nitrobase-vs-coolify-vs-dokploy-architecture.jpg)

以下五个 Day-2 运维鸿沟，区分了通用面板与 BaaS 优先的控制平面。

### 1. 仅靠 `pg_dump` 不足以完成完整的 Supabase 恢复

虽然 `pg_dump` 可以备份 PostgreSQL 中的数据库 Schema、业务数据、Storage 元数据表以及加密后的 Vault 记录，但仅靠它并不足以还原出一个可用的 Supabase 实例。完整恢复还依赖于集群级 PostgreSQL 角色与权限、存放在 Docker 数据卷上的实际 Storage 对象文件、用于解密 Vault 条目的外部加密密钥与运行时密钥，以及 `pg_cron` 定时任务和 Schema 归属关系的一致性恢复。

使用 Coolify 或 Dokploy 的团队*可以*通过组合独立的 PostgreSQL 转储、数据卷快照、配置备份与自定义恢复脚本来实现完整备份。Nitrobase 则开箱自带原生的 Supabase 感知备份编排，将数据库转储、集群角色、数据卷和加密密钥作为一个整体协同处理。完整拆解请参阅[《为什么仅靠 `pg_dump` 会让 Supabase 备份失效》](/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k)。

### 2. 未经验证的备份 vs. 自动化 Restore Drills

Coolify 和 Dokploy 都支持配置 S3 定时备份，这是很好的基线。但问题在于，S3 上传成功只能证明文件写上去了，不能证明归档没有损坏，也不能证明它真的能成功导入 PostgreSQL。

Nitrobase 内置了 [自动化 Restore Drills](/docs/backup-recovery/restore-drills)。按计划或手动触发时，它会从 S3、Cloudflare R2 或 Backblaze B2 下载 `.tar.zst` 备份，对照 `manifest.json` 校验 SHA-256 校验和，并启动一个仅包含数据库的隔离一次性副本（Web、Worker 和 Cron 容器不会启动，因此不会触发任何 Webhook 或邮件）。它会精确核对每张转储表的 PostgreSQL 行数，以及每个备份卷或目录的文件数与总字节数，记录逐项检查的审计报告，然后销毁临时副本——全程不暂停也不触碰生产环境。

需要注意的是，Restore Drills 验证的是数据恢复与完整性，而非完整的 HTTP 应用启动：目前不会启动 Kong、GoTrue Auth、PostgREST、Storage API 或 Edge Functions 来运行端到端 HTTP 冒烟测试。架构详情可阅读[《未经测试的备份只是一厢情愿》](/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8)。

### 3. 先备份后升级与迁移感知的回滚策略

手动升级自托管 Supabase 栈，或者盲目重新渲染 Compose 模板，可能会意外轮换移动端客户端依赖的密钥，或者让 Kong 和 PostgREST 指向过期容器。更糟的是，如果升级执行了不可逆的数据库迁移后失败，单纯把旧容器镜像重新部署到已经迁移过的 Schema 上只会雪上加霜。

Nitrobase 采用“先备份后升级”的流水线，并为每个模板定义了显式的回滚策略（`[updates].rollback`），而不是假设所有故障都能靠重新部署旧镜像解决：

- **一致的升级前备份：** 默认开启（定时自动更新时强制开启）。对于 Supabase，Nitrobase 会先停止写入服务同时保持 PostgreSQL 运行，执行一致的 `pg_dumpall`，将数据卷/文件与 `env.enc` 打包成单个 `.tar.zst` 归档并由 `manifest.json`（锁定 commit SHA + 每个成员的 SHA-256 校验和）追踪，最后仅重启此前正在运行的服务。这属于静默快照备份，而非基于 WAL 的持续时间点恢复（PITR）。
- **密钥继承与健康校验：** 锁定官方 Supabase 发布版本，冻结并继承已生成的加密密钥（`JWT_SECRET`、`ANON_KEY`、`SERVICE_ROLE_KEY`、`POSTGRES_PASSWORD`），并在稳定观察窗口内验证 HTTP 就绪探针。
- **显式回滚策略（`redeploy`、`restore` 或 `manual`）：** 仅当数据保持向后兼容时，才重新部署上一个锁定的 commit（`redeploy`）；当数据或 Schema 迁移不可逆时，使用 `restore` 回滚到升级前快照（如果未创建备份则自动降级为 `manual`，防止旧版本程序在已迁移的数据库上启动）；或者在 `manual` 模式下暂停，交由运维人员人工介入。

详见工程拆解[《为什么应用自动更新绝不只是“拉取 latest 标签”》](/blog/why-app-auto-updates-are-never-just-pull-the-latest-tag-inside-nitrobases-update-rollback-gok)以及[自动更新与回滚文档](/docs/apps-templates/auto-updates)。

:::note[关于密钥加密与威胁模型的说明]
仅有 AES-256-GCM 并不能让密钥管理变得安全，真正起作用的是密钥分离与轮换。在 Nitrobase 中，主 `ENCRYPTION_KEY` 独立存放在控制平面宿主机的 `.env` 中，与 PostgreSQL 分离，从而保护可恢复的敏感信息（SSH 私钥、TOTP 种子、备份凭据、Cloud Sync 令牌与应用环境变量）免受单纯数据库泄露的影响。不需要恢复的值（用户密码、仅展示一次的入站 API 令牌以及一次性 2FA 恢复码）则采用哈希而非加密。通过 `scripts/rotate-encryption-key.ts` 进行密钥轮换时，会原子性地重新加密所有数据库密钥，并通过 `ENCRYPTION_KEY_PREVIOUS` 确保旧的加密备份（`env.enc`）依然可恢复。与所有自托管面板一样，如果攻击者获取了控制平面 VPS 本身的 root 权限，静态加密无法阻止他们，因此宿主机安全加固依然至关重要。完整架构请参阅[《静态加密密钥不等于保住了密钥》](/blog/encrypting-secrets-at-rest-is-not-the-same-as-keeping-them-secret-307k)和[轮换 `ENCRYPTION_KEY`](/docs/maintenance/rotating-keys)。
:::

### 4. 从 Supabase Cloud 引导式一次性迁移（非持续复制）

如果你已经在运行 Supabase Cloud（Pro 或 Team），并希望迁移到每月 12–28 美元的 Hetzner 或 DigitalOcean VPS，通用 PaaS 工具会把所有迁移脚本都留给你自己写。

Nitrobase 在控制面板中内置了 [Supabase Cloud Sync](/docs/guides/supabase-cloud-sync)。Cloud Sync 是一个引导式的一次性导入/导出迁移引擎，而不是持续双向复制。导入过程中，Nitrobase 会执行前置检查（表/存储桶数量、Postgres 版本兼容性以及 `>= 2.5x` 剩余磁盘空间），通过 TLS `verify-full` 建立连接，复制你的数据库、Storage 文件（通过并行 `rclone`）以及 Edge Functions，并将 `pg_cron` 任务默认以 `paused` 状态重建，避免意外触发旧端点。由于它基于快照而非持续 CDC 复制，生产割接时仍应安排一个短暂的写入冻结维护窗口，用于完成最终拷贝和端点切换。

### 5. 基于作用域 MCP Server 的 AI 原生运维

如今许多团队都在用 AI 编程助手（Cursor、Claude Code、Antigravity）查看日志、执行备份、检查服务器健康或触发部署。与其把 VPS 的原始 root SSH 权限交给 AI Agent，Nitrobase 内置了原生 [MCP Server](/docs/api-reference/mcp-server)，提供 68 个受 RBAC 作用域约束的工具、按令牌划分的权限预设、限流以及完整的审计日志。关于其安全模型的设计思路，可阅读[《从一个 403 路由到 65 个作用域 MCP 工具》](/blog/from-one-403-route-to-65-scoped-mcp-tools-inside-nitrobases-built-in-mcp-server-1g5c)（该架构文章记录了最初的 65 个工具实现，当前版本已扩展至 68 个工具）。

## 什么场景该选哪款工具？

没有任何一款工具能通吃所有场景：

- **选择 Coolify，如果：** 你需要最庞大的社区一键开源应用目录（n8n、Plausible、Ghost、WordPress、MinIO 等）、面向数十种前后端框架的重度 Nixpacks/buildpack Git 工作流，或成熟的多节点 Docker Swarm 集群。
- **选择 Dokploy，如果：** 你偏爱轻量、极简的 TypeScript/Next.js 面板，专注于直接明了的 Docker Compose、Git 部署和 Swarm 编排，而不需要 BaaS 专属功能。
- **选择 Nitrobase，如果：** Supabase、Appwrite、PocketBase 或生产级 PostgreSQL 是你技术栈的核心，你希望在同一个控制平面内获得加固的一键 BaaS 部署、Supabase Cloud Sync、可验证的 Restore Drills、AES-256-GCM 密钥轮换、无 Agent SSH 监控以及受 RBAC 约束的 MCP 自动化。

## Nitrobase 不能替代什么

在以下四种明确场景中，Nitrobase 并不是合适的替代品：

- **拥有 200+ 应用的自托管应用商店：** Nitrobase 聚焦于 BaaS 技术栈（Supabase、Appwrite、PocketBase）、独立数据库以及 Git/Compose 应用，并不打算复刻 Coolify 数百个社区 SaaS 模板的规模。
- **多节点 Swarm 或 Kubernetes 编排：** Nitrobase 通过 SSH 管理多台 VPS 服务器，但每个应用都在单节点上运行，不提供 Docker Swarm 或 Kubernetes 集群调度。
- **所有 Nixpacks/buildpack PaaS 工作流：** 如果你的核心工作流是部署数十个多语言 buildpack Web 服务，而非运维 BaaS/数据库后端，Coolify 或 Dokploy 可能更契合。
- **VPS 安全加固与独立灾备规划：** 控制面板无法替代操作系统安全更新、防火墙/SSH 加固、外部监控，以及定期在完全独立硬件上进行的灾备演练。

:::tip[可以渐进式迁移吗？]
可以。许多团队会把静态前端继续留在 Cloudflare Pages 或 Vercel，同时将计算密集的 Supabase Cloud 或托管 Postgres 负载迁移到由 Nitrobase 管理的 VPS 上。具体能节省多少基础设施成本，取决于你的负载特征、存储与带宽用量以及团队的运维投入。
:::

## 在测试 VPS 上评估 Nitrobase

要在全新的 Ubuntu 22.04/24.04 或 Debian 12 VPS 上评估 Nitrobase，建议先下载并审查安装脚本（或在 GitHub 上查看带版本控制的 [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)），然后再运行：

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

如果你完全不想在宿主机运行 Shell 脚本，可以使用官方 Docker 安装器镜像（`ghcr.io/aydengroup/nitrobase-installer:latest`），或参考 [VPS 快速入门文档](/docs/getting-started/quickstart-vps) 中的完整手动安装与前置检查说明。安装完成后，可以继续阅读[《5 分钟在任意 VPS 上自托管 Supabase》](/blog/how-to-self-host-supabase-on-vps)或 [Supabase 自托管指南](/docs/guides/supabase-self-hosting)。

## 常见问题

### Nitrobase 是 Coolify 用于 Supabase 的直接替代品吗？
当你的核心负载是 Supabase、Appwrite、PocketBase、独立数据库或 Git 应用时，Nitrobase 可以作为 Coolify 的替代方案，并额外提供一次性 Supabase Cloud Sync、自动化 Restore Drills 以及 AES-256-GCM 密钥轮换等 BaaS 专属工作流。如果你依赖 Coolify 200+ 通用自托管 SaaS 模板的生态，Coolify 的覆盖面依然更广。

### 可以在同一台 VPS 上同时运行 Nitrobase 和 Coolify 或 Dokploy 吗？
通常不建议在同一台 VPS 上运行两个独立的控制面板，尤其是当两者都试图管理相同的 Docker 资源、反向代理端口（`80`/`443`）或路由配置时。虽然在严格隔离反向代理、端口、网络和归属边界的前提下技术上可行，但为单一控制面板分配一台干净的 Ubuntu 或 Debian VPS，可以避免难以排查的路由与生命周期冲突。

### 相比 Coolify 和 Dokploy，Nitrobase 占用多少内存？
Nitrobase 基于 Bun 和 PostgreSQL 构建，采用无 Agent SSH 监控（不会在目标服务器上安装任何后台常驻 Agent）。在同时运行 Nitrobase 与完整 Supabase 技术栈的单台 VPS 上，生产环境建议以 4 GB 内存作为基线，测试或预发环境可使用 2 GB 内存 + 2 GB Swap。

### Nitrobase 是否支持在不开放 80 和 443 端口的情况下使用 Cloudflare Tunnel？
支持。Nitrobase 原生支持 Traefik v3 自动 Let's Encrypt HTTPS 和 Cloudflare Tunnel，让你无需在 VPS 防火墙上开放入站 HTTP/HTTPS 端口，即可安全暴露 Supabase Studio、API 和 Git 应用。

### Nitrobase 自托管免费吗？
免费。Nitrobase 采用 fair-source 许可，在你自己的 VPS 硬件上自托管完全免费，不按服务器数量或部署数量收费。
