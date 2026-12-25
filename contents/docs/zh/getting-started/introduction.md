---
title: Nitrobase 简介
description: 了解 Nitrobase 的核心能力、开源许可协议与硬件要求。
---

**Nitrobase** 是一款自托管的平台即服务（PaaS）与后端即服务（BaaS）控制面板，专为希望在自有服务器上享受一键部署体验的开发者和团队打造——无需承担 Kubernetes 的复杂性，也无需担心供应商锁定。

通过 SSH 连接任意 Ubuntu 或 Debian VPS——或者直接管理 Nitrobase 所在的本机（*Localhost*）——让 Nitrobase 自动为你配置好 Docker 和 Traefik v3。之后，你就可以轻松部署 **Supabase**、**Appwrite**、**PocketBase**、**独立数据库**（PostgreSQL、MySQL、MariaDB、MongoDB、Valkey）、**n8n**、**Plausible**、**Umami**、**RustFS**、自定义 `docker-compose.yml` 技术栈，或是你自己的 **Git 仓库**，并开箱即用获得 HTTPS、备份、监控、更新以及面向 AI Agent 的 MCP 支持。

## 核心亮点

- **接入任意 VPS：** 通过 SSH 添加远程服务器或初始化 *Localhost*。引导式初始化会在修改主机前预览每一项变更，归属权标记（ownership markers）可防止两个面板在同一台服务器上发生冲突。
- **不只是容器，更是完整后端：** 内置 Supabase、Appwrite 和 PocketBase 的一等模板，提供自动生成的密钥、凭据管理面板，以及应用感知的数据库 + 数据卷备份。
- **默认安全：** 每一个 compose 文件——无论是来自应用市场模板还是你自定义编写——都会经过同一套安全策略校验（禁止挂载应用目录之外的宿主机路径、禁止特权容器、禁止使用保留标签或共享网络）。
- **开箱即用的运维体系：** 支持自动备份至 S3、Cloudflare R2、Backblaze B2 或本地服务器目录，内置自动化 Restore Drills 恢复演练与已验证恢复；支持实时服务器/容器监控与告警；支持一键更新与自动回滚；支持跨服务器迁移应用；内置 Web 终端与数据库控制台。
- **自动化与 AI Agents：** 提供团队级作用域的 REST API（`/api/v1`）与 OpenAPI 3.1 规范，以及无状态的 **MCP Server**（`/api/mcp`），让 Claude Code、Cursor 等 AI Agent 能够安全地检查和操作你的基础设施。

## 系统要求

Nitrobase 面板及其内置的 PostgreSQL 数据库大约占用 **300 MB 内存与 1 GB 磁盘空间**，其余资源全部留给你部署的应用（例如，一套完整的 Supabase 技术栈通常占用 1–1.5 GB 内存）。

- **操作系统：** 主机初始化与 VPS 安装脚本支持 Ubuntu 或 Debian（`amd64` 或 `arm64`）。Docker 安装镜像适用于任何已安装 Docker 的操作系统。
- **内存：** **建议 2 GB 及以上**（低于约 1.8 GB 时安装程序会发出警告但仍会继续）。在小型 VPS 实例上，添加 2 GB Swap 交换文件可防止构建或流量峰值期间触发 OOM 强制终止。
- **磁盘：** **建议至少 5 GB 可用空间**（低于 5 GB 时安装程序会发出警告，低于 2 GB 时会拒绝安装）。在确认容量足够的小型测试机上，可使用 `--skip-resource-check` 跳过检查。
- **单机单实例：** 容器名称（`nitrobase_app`、`nitrobase_postgres`）与数据卷名称（`nitrobase_postgres_data`、`nitrobase_data`）均为固定值。安装程序会拒绝在同一台宿主机上启动第二个实例。
- **端口（标准模式）：**
  - `22`（SSH）
  - `80` 与 `443`（通过 Traefik v3 提供 HTTP/HTTPS 服务）
  - `3000`（Nitrobase Web 面板；接入 HTTPS 后建议绑定到 `127.0.0.1:3000`）

:::tip[纯隧道模式的优势]
当使用 **Cloudflare Tunnel** 的 **Tunnel only（纯隧道）** 模式发布应用时，你可以在服务器防火墙上完全关闭 `80` 和 `443` 端口。
:::

## 许可协议

Nitrobase 采用 **Fair Source（公平源码）**模式，基于 **Functional Source License, Version 1.1, ALv2 Future License（`FSL-1.1-ALv2`）** 发布。你可以出于任何目的使用、复制、修改和自托管 Nitrobase——包括在公司内部使用及为客户提供服务——唯一限制是不得将其用于提供竞争性产品或服务。每个版本在发布两年后将自动转换为 **Apache License 2.0**。
