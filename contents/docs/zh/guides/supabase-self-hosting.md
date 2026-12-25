---
title: "深度解析：自托管 Supabase"
description: 了解 Nitrobase 如何部署、加固、备份和运维完整的自托管 Supabase 技术栈。
---

Nitrobase 为自托管完整的 **Supabase** 技术栈提供一流支持，直接基于官方 `supabase/supabase` 月度版本（`v1.YY.MM`）部署，并固定经过测试的容器镜像组合。

## Nitrobase 自动配置的内容

- **PostgreSQL + pgvector + Supavisor：** 完整的 Postgres 数据库引擎，内置常用扩展与连接池。
- **Kong API Gateway、GoTrue Auth、PostgREST、Realtime、Storage、Edge Functions 以及 Supabase Studio。**
- **零演示密钥：** 上游 `.env.example` 提供的是默认占位值，Nitrobase 会使用密码学随机生成的值覆盖所有不安全的演示密钥，包括 `POSTGRES_PASSWORD`、`JWT_SECRET`、HS256 `ANON_KEY`/`SERVICE_ROLE_KEY` 以及 Studio 凭据。
- **非对称 ES256 API 密钥（v1.26.04+）：** 对于 Supabase `v1.26.04` 及更新版本，Nitrobase 会自动生成新的 `SUPABASE_PUBLISHABLE_KEY`（`sb_publishable_...`）、`SUPABASE_SECRET_KEY`（`sb_secret_...`）、ES256 `JWT_KEYS`/`JWT_JWKS` 以及 `ANON_KEY_ASYMMETRIC`/`SERVICE_ROLE_KEY_ASYMMETRIC`，并应用 `overlay-api-keys.yml` 以启用非对称 JWT 验证，同时保持旧版密钥兼容可用。

## 内置 Supabase Provider 插件

Nitrobase 的 Supabase 插件会在你的 Supabase 应用页面上直接添加专属管理标签页：

- **Edge Functions：** 上传、编辑并部署边缘函数（默认每个函数最多 `50` 个文件、最大 `1 MB`），并管理加密的边缘函数密钥（`service-env/functions.env`，权限 `0600`，最多 `100` 个变量）。内置通过应用 API 网关发起请求的 HTTP 调用测试器。
- **SQL Runner：** 直接在 Postgres 容器内执行 SQL（需要 `app.database` 权限，语句超时 `30s`，并记录审计日志）。
- **Storage Repair：** 批量检查并修复存储文件元数据（`SUPABASE_STORAGE_REPAIR_BATCH=1000`）。
- **备份：** 在停止写入服务后执行一致性的 `pg_dumpall` 数据库转储，并与存储卷一同打包到单个 `.tar.zst` 归档文件中。

## 资源配置建议

完整的 Supabase 技术栈在空闲状态下通常占用 **1–1.5 GB RAM**，因此建议使用 **2 GB+ RAM** 的 VPS（并启用 swap）。
