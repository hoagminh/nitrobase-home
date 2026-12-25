---
title: 部署应用市场应用
description: 一键部署精选开源模板，包括 Supabase、Appwrite、PocketBase、n8n、Plausible、Umami 和 RustFS。
---

Nitrobase 内置了精选开源应用市场，所有模板均定义在 `templates/` 目录下。每个模板都会自动生成高强度密钥、通过 Nitrobase 的 compose 安全策略校验，并预设了应用感知的备份与健康检查配置。

## 可用的应用市场模板

| 模板 | 分类 | 说明 |
| :--- | :--- | :--- |
| **Supabase** | 后端 | 完整的 PostgreSQL 平台：数据库、GoTrue Auth、PostgREST、Realtime、Storage、Edge Functions 和 Studio。支持从 Supabase Cloud 导入以及导出到 Supabase Cloud。 |
| **Appwrite** | 后端 | 包含 Auth、数据库、存储、消息、实时通信以及 Appwrite Console（注意：出于宿主机安全考虑，需要访问 Docker socket 的 Functions/Sites 运行时执行器默认禁用）。支持 Appwrite Cloud 导入/导出。 |
| **PocketBase** | 后端 | 基于经过官方校验和验证的发布版构建的单二进制后端：实时 SQLite 数据库、认证、文件存储以及管理后台（`/_/`）。 |
| **Standalone Database** | 数据库 | 托管版 PostgreSQL、MySQL、MariaDB、Valkey 或 MongoDB，内置网页控制台、连接字符串与应用关联功能。 |
| **n8n** | 自动化 | 基于 PostgreSQL 的工作流自动化平台，支持 400+ 集成、代码节点与 AI Agent（所有者账号和加密密钥由系统自动管理）。 |
| **Plausible** | 分析 | 基于 ClickHouse 和 PostgreSQL 的隐私优先网站分析工具（采用官方 CE 版本分支）。 |
| **Umami** | 分析 | 基于 PostgreSQL 的无 Cookie 网站分析工具（首次启动时自动轮换默认管理员密码）。 |
| **RustFS** | 存储 | Apache-2.0 协议的 S3 兼容对象存储，主域名提供 S3 API，网页控制台部署在 `console.<domain>`。 |
| **From Git Repository** | 自定义 | 使用 Dockerfile、Railpack 或静态站点构建器，直接从 Git 分支构建并部署你自己的代码。 |
| **Custom Compose** | 自定义 | 粘贴任意 `docker-compose.yml`，在相同的安全策略与备份引擎保护下完成部署。 |

## 部署流程

1. 进入 **Apps → New App** 并选择一个模板。
2. 选择处于就绪状态的 **Server** 和目标 **Version**（部署时会锁定到具体 commit SHA，确保后续重新部署可复现）。
3. 配置可选的 **Custom domain**（留空将自动分配免费的 `*.sslip.io` HTTPS 域名）以及可编辑的环境变量。
4. 在创建任何资源之前，Nitrobase 会执行 **Pre-flight check**（预检），校验服务器就绪状态、磁盘/内存限额、端口、域名可用性以及 compose 安全策略。
5. 点击 **Deploy**。Nitrobase 会写入 `/etc/nitrobase/apps/<folder>/`、拉取镜像、启动容器、将需要路由的服务接入 `nitrobase-network`、运行 HTTP 健康与稳定性检查，并在应用的 **Credentials** 面板中展示生成的凭据。

## 部署后功能

- **环境变量编辑器：** 编辑变量时自动遮蔽敏感密钥；`initial_only` 变量在首次部署后锁定；`rotatable` 密钥支持一键重新生成（可选配合轮换后 SQL 钩子）并重新部署。
- **资源限额：** 按服务单独覆盖内存硬限制、软预留（soft reservations）和 CPU 核数。
- **宿主机暴露端口：** 对于声明了 `[[ports]]` 的模板，支持按需开启宿主机端口映射（默认关闭，可在 **Settings → Published ports** 中配置）。
- **定时任务：** 在任意应用容器内运行周期性 cron 任务（**Tasks** 标签页，每个应用最多 20 个任务，最小间隔 5 分钟）。
