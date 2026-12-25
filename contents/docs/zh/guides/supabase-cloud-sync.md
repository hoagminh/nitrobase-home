---
title: Cloud Sync（Supabase 与 Appwrite）
description: 通过 TLS 校验与迁移前预检，实现 Supabase Cloud 与 Appwrite Cloud 项目的导入与导出。
---

Nitrobase 的 **Cloud Sync** 引擎同时支持 **Supabase Cloud** 和 **Appwrite Cloud** 的一次性**导入**（云端 → 自托管）和**导出**（自托管 → 空云端项目）。

## Supabase Cloud Sync

### 1. 配置根 CA 证书（TLS `verify-full`）

Nitrobase 使用 `sslmode=verify-full` 连接 Supabase 的会话连接池（session pooler）。请将 Supabase 的根 CA 证书（来自 [`supabase/cli`](https://github.com/supabase/cli) 的 `prod-ca-2021.crt` 和 `prod-ca-2025.crt`）放入 `certs/supabase-root-ca.pem`，或将 `CLOUD_SYNC_SUPABASE_CA_FILE` 指向你的 CA 证书包，也可以直接在连接表单中粘贴额外的 PEM 证书。

### 2. 添加云连接

前往 **Settings → Cloud connections → Add connection** 并选择 **Supabase**：

- **Project reference：** 来自 `https://<reference>.supabase.co` 的 20 位项目标识符。
- **Personal access token：** 在 Supabase Account → Access tokens 中获取（通过 Management API 读取项目元数据、连接池设置和 Edge Functions）。
- **Database password：** 在 Project Settings → Database 中获取。
- **Storage S3 access key ID & secret（可选）：** 在 Project Settings → Storage → S3 access keys 中获取（通过 `rclone` 复制存储文件时需要）。
- **Pooler host（可选）：** 留空时将从项目的会话连接池配置中自动检测。

点击 **Test connection** 验证 Management API、数据库（连接池）与存储（S3）的连通性。

### 3. 导入或导出

- **导入：** 前往 **Apps → New App → Import from Supabase cloud**（需要 `app.sync` 权限）。Nitrobase 会先执行预检（统计数据表、行数、存储桶、函数数量，检查 PostgreSQL 版本兼容性，并确保可用磁盘空间 ≥ 总大小的 `2.5×`），随后部署一个新的自托管 Supabase 应用并迁移以下内容：
  - **数据库**（使用主版本匹配的 PostgreSQL 客户端镜像，包含 CVE-2025-8714 `\restrict` 修复）
  - **存储文件**（使用 `rclone` 并发传输）
  - **Edge Functions**
  - **pg_cron 定时任务：** 默认以 `paused`（暂停）状态重建（`CLOUD_SYNC_CRON_JOBS=paused`），避免误触发旧 URL，也可选择 `active` 或 `skip`。
- **导出：** 在现有自托管 Supabase 应用的 **Cloud sync** 标签页中，可将数据库、存储文件和 Edge Functions 导出到一个空的托管 Supabase 项目中（可选在复制期间暂停写入，以获得精确的一致性快照）。

## Appwrite Cloud Sync

在 **Settings → Cloud connections** 中，你还可以连接 **Appwrite Cloud** 项目（填写 `https://<region>.cloud.appwrite.io/v1`、Project ID 以及限定作用域的临时 API Key）以执行：

- **从 Appwrite Cloud 导入：** 创建一个拥有**相同 Project ID** 的自托管 Appwrite 应用（客户端应用只需更改端点地址），并迁移**用户与团队**、**数据库**、**存储文件**、**函数配置与变量**以及**平台配置**。
- **导出至 Appwrite Cloud：** 将上述相同资源导出到一个空的 Appwrite Cloud 项目中（需要云端 API Key 具备 `migrations.read` 和 `migrations.write` 权限范围）。
