---
title: "为什么仅靠 pg_dump 会搞砸 Supabase 迁移：角色、pg_cron、Storage 所有者与 Vault"
description: "从纸面上看，在 Supabase Cloud 和自托管 VPS 之间迁移一个 Supabase 项目听起来就像一行命令的事……"
publishedAt: "2026-11-30"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "postgres"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fl6w6qk4yqr5ten90yez8.png"
featured: false
draft: false
---

从纸面上看，在 Supabase Cloud 和自托管 VPS 之间迁移一个 Supabase 项目听起来就像一行命令的事：

```bash
pg_dump "$SOURCE_DB" | psql "$TARGET_DB"
```

而在实际操作中，裸跑 `pg_dump` 几乎立刻就会报错失败；就算有*一部分*勉强跑通，也会悄悄丢掉让 Supabase 项目正常运转的一半要素。

平台角色（`anon`、`service_role`、`supabase_*`）会与目标实例冲突；内部 schema（`_analytics`、`_realtime`、`_supavisor`、`auth`、`storage`）会与目标自身的迁移脚本打架；`pg_cron` 定时任务会彻底消失；S3 上传会覆写 `storage.objects` 的所有者列；而如果目标 PostgreSQL 的主版本比源库更旧，你可能要等到几个 GB 的恢复跑了一半才会发现。

这正是 Nitrobase 双向 Supabase Cloud Sync（导入与导出）背后的工程实践。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。Cloud Sync 并不是零停机逻辑复制集群，它是一条结构化的迁移流水线，旨在把真实的 Supabase 项目在 Cloud 与自托管环境之间安全搬迁，既不静默丢数据，也不破坏平台状态。

## 1. 角色、Schema 与数据不能共用同一份排除列表

Supabase 数据库把你的业务表和平台托管的 schema 混在了一起，后者归 GoTrue（`auth`）、Storage（`storage`）、Realtime（`_realtime`）、Supavisor（`_supavisor`）、Vault（`vault`）以及各类扩展所有。

Nitrobase 将数据库拷贝拆分成多个独立阶段（`roles`、`schema`、`data`，外加 `vault` 和 `pg_cron`），并使用两套不同的 schema 过滤规则（`supabase-dump.ts`）：

| 导出阶段 | 排除内容 | 原因 |
|---|---|---|
| **角色（`pg_dumpall`）** | 保留的平台角色（`anon`、`authenticated`、`authenticator`、`service_role`、`supabase_*`、`pgsodium_*`、`pgtle_admin`），以及仅限超级用户的属性（`NOSUPERUSER`、`NOREPLICATION`） | 目标 Supabase 实例已经拥有这些角色；Nitrobase 只保留非超级用户安全的 `ALTER ROLE ... SET` 配置（`pgaudit.*`、`pgrst.*`、`session_replication_role`、`statement_timeout`、`track_io_timing`） |
| **结构（`pg_dump --schema-only`）** | 平台与扩展 schema（`auth`、`storage`、`supabase_functions`、`supabase_migrations`、`cron`、`vault`、`pgsodium`、`_realtime`、`_analytics`、`_supavisor` 等） | 目标实例已经自行运行了平台 DDL 与迁移；用户 DDL 会被改写为幂等形式（`IF NOT EXISTS`、`CREATE OR REPLACE`） |
| **数据（`pg_dump --data-only`）** | 更窄的排除列表：保留 `auth`、`storage` 和队列数据，同时跳过 `auth.schema_migrations`、`storage.migrations`、`supabase_functions.migrations`、`storage.buckets_vectors`、`storage.vector_indexes`（导出时还跳过 `storage.s3_multipart_uploads*`） | 用户、会话、刷新令牌、存储桶和对象记录都能顺利迁移，同时不会覆盖目标端的迁移账本或遗留的分片上传记录 |

另外两个解析器细节也避免了恢复时的意外翻车：

- **PostgreSQL ≥ 17.6 的 `\restrict` 行：** 新版 `pg_dump` 会输出 `\restrict` / `\unrestrict` 这类 `psql` 元命令；Nitrobase 在转换角色和结构时会将其注释掉，并在加载前校验数据转储文件。
- **仅限超级用户的语句：** 事件触发器、`supabase_realtime` 发布、`ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"` 以及 `SET transaction_timeout = 0;` 会从结构转储中被剥离，以确保导出时非超级用户的 Cloud 连接池角色（`postgres.<ref>`）也能顺利加载。

## 2. 为什么 `pg_cron` 任务会凭空消失且不能直接 `COPY`

如果你依赖 `pg_cron` 来触发 Edge Functions 或执行清理查询，`pg_dump --schema '*'` 会把 `cron.job` 漏掉，因为它属于扩展配置表。

即便你显式导出 `cron.job`，直接向目标端执行裸 `COPY` 也会因为按 `username` 绑定的行级安全策略（RLS）、所有者权限以及冲突的 `jobid` 序列而失败。

为此，Nitrobase 在专门的步骤中（`supabase-cron.ts`）通过 `pg_cron` 自身的 SQL API 来迁移定时任务：

```sql
select cron.alter_job(
  job_id := cron.schedule_in_database(
    'nightly-cleanup',
    '0 3 * * *',
    'select public.cleanup_expired();',
    'postgres',
    null,   -- non-superuser target: pg_cron rejects ANY explicit username, even its own!
    false   -- paused mode: do not fire jobs until cutover
  ),
  active := false
);
```

三个细节保障了这一步在生产环境中的可靠性：

- **用 `alter_job` 包裹 `schedule_in_database`：** `cron.schedule_in_database`（pg_cron ≥ 1.4）按 `(name, owner)` 执行 upsert，但不会更新已存在任务的 `active` 标志，因此 Nitrobase 会通过 `cron.alter_job` 显式设置 `active`。
- **非超级用户的 `username` 怪癖：** 在托管 PostgreSQL 上，只要调用方不是超级用户，`pg_cron` 就会拒绝*任何*非空的 `username` 参数——哪怕你传的就是它自己的用户名。Nitrobase 会先检查 `rolsuper`，面向非超级用户时传入 `null`，对合并所有者后重名的任务自动去重（`${name}-${job.jobid}`），并支持以暂停状态（`active := false`）导入任务，避免迁移中的定时任务在切流前就提前打向线上端点。
- **对定时任务命令与报错中的密钥进行脱敏：** Supabase 的 `pg_cron` 任务经常为了调用 `pg_net` 而内嵌 `Authorization: Bearer <jwt>` 或 `sb_secret_...` 密钥。Nitrobase 会扫描任务命令（`cronCommandSecrets`）将这些令牌注册到运行日志脱敏器中，并从所有 `cronErrorDetail` 日志行里剥离带引号的 SQL 字面量和 Bearer 令牌。

## 3. Storage S3 `PutObject` 的所有者重置陷阱

Supabase Storage 将文件二进制内容存放在 S3（或本地 S3 兼容存储）中，而把文件元数据（`id`、`owner`、`user_metadata`、`bucket_id`）存在 `storage.objects` 表里。

当把自托管应用导出回 Supabase Cloud（`supabase-export.ts`）时，Nitrobase 会先随数据转储加载 `storage.objects`，再通过 `rclone` 走 Supabase 的 S3 协议拷贝存储桶文件。

坑就在这里：每次对 Supabase Storage 发起 S3 `PutObject` 请求，都会 upsert 对应的 `storage.objects` 行，并重置它的 `owner` 和用户元数据。如果跑完 `rclone` 就收工，虽然所有文件都在磁盘上，但凡校验 `owner = auth.uid()` 的 RLS 策略都会静默失效。

Nitrobase 会在 S3 拷贝*之前*对 `owner` 和用户元数据拍下快照，拷贝完成后再将其还原，让每一行 `storage.objects` 既匹配上传后的二进制文件，又完整保留原始所有权。

## 4. 在搬运第一个字节之前执行预检拦截

失败的迁移最浪费时间的情况，莫过于跑了 40 分钟才报错。在同步任务启动前，Nitrobase 会运行纯逻辑的预检（`supabase-preflight.ts`），分为硬性阻塞项（拒绝启动）和显式警告项（确认前展示）：

```text
预检事实（源端 + 目标端）
   │
   ├── 硬性阻塞项（拒绝启动）
   │     ├── PostgreSQL 主版本降级（sourceMajor > targetMajor）
   │     ├── 目标端可用磁盘 < (dbBytes + storageBytes) * diskFactor
   │     ├── 导出目标非空（已存在用户表/函数、auth.users、
   │     │   storage.buckets/objects、vault.secrets 或 Edge Functions）
   │     └── 导出数据库用户缺少 CREATE / rolcreaterole，或暂存 schema 前缀已被占用
   │
   └── 显式警告项（确认前提示）
         ├── Vault 密钥：导入时如可用则复制 pgsodium 根密钥；
         │   导出时绝不覆盖 Cloud 的 pgsodium 根密钥
         ├── 定时任务、触发器或函数中硬编码的 *.supabase.co 引用
         ├── 非基础 PostgreSQL 扩展与自定义角色密码
         └── 未开启 JWT 校验部署的 Edge Functions（verify_jwt: false）
```

注意 Vault（`pgsodium`）上的不对称设计：从 Cloud 导入到全新的自托管实例时，Nitrobase 会提示项目的加密根密钥是否可以复制，以保证 Vault 密钥继续可读。而导出*到* Supabase Cloud 时，Nitrobase 刻意从不复制 Vault 密钥，因为覆盖托管项目的 `pgsodium` 根密钥（`PUT /pgsodium`）属于实验性操作，可能导致旧密钥加密的数据永久不可读。

## 这条迁移流水线依然无法自动化的部分

由于不同项目的 API 密钥（`anon`、`service_role`）和认证 JWT 密钥各不相同，活跃用户会话无法在切流后原封不动保留（`CLOUD_WARN_SESSIONS`）；此外，触发器、Webhook 或前端客户端里任何硬编码的 `*.supabase.co` URL 在迁移完成后仍需手动更新。

## 我在迁移 Supabase 项目前的检查清单

- 确认目标 PostgreSQL 主版本 `>=` 源端主版本，且目标磁盘留有足够余量（为转储文件与存储预留 `diskFactor` 缓冲）
- 将 `roles`、`schema` 和 `data` 转储拆分并使用不同的 schema 排除列表，保留 `auth` 与 `storage` 数据，同时排除 `*.schema_migrations` 和 `storage.migrations`
- 通过 `cron.schedule_in_database` + `cron.alter_job`（先以 `paused` 模式）迁移 `pg_cron` 任务，并从迁移日志中擦除 Bearer 令牌
- 若通过 Supabase Storage 的 S3 API 上传文件，先快照再还原 `storage.objects` 的 owner/user 元数据
- 切流前审计 `vault.secrets`、自定义角色、非基础扩展、Edge Function 密钥（`verify_jwt`）以及硬编码的 `*.supabase.co` URL

搬运 PostgreSQL 数据是最容易的部分；真正能让应用在 DNS 切换后稳稳跑起来的，是完整保留角色、定时任务、存储所有权与加密边界。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
