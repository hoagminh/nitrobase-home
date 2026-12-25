---
title: 代码库架构与规范
description: 技术栈、目录结构、数据库迁移、Lingui 国际化规范及 Pull Request 检查项。
---

## 技术栈

- **运行时：** Bun
- **框架：** TanStack Start（React 19、Nitro）+ TanStack Router 与 TanStack Query
- **数据库：** PostgreSQL 16 + Drizzle ORM
- **UI：** Mantine 9、Lucide 图标、React Compiler、Monaco Editor、xterm.js、Recharts
- **国际化（i18n）：** Lingui（英文源词条目录，越南语翻译）
- **基础设施：** `ssh2`、Docker、Traefik v3、Cloudflare Tunnel、`@modelcontextprotocol/sdk`

## 项目目录结构

```text
src/
  features/<feature>/   # <x>.functions.ts (server functions), <x>.server.ts (logic), schema.ts, <x>.query.ts
  components/           # Mantine UI components by feature, plus ui/ primitives
  routes/               # Thin TanStack file-based routes (+ api/ routes: v1, mcp, webhooks, streams)
  config/               # Registries & settings: permissions, statuses, identifiers, database engines, server.ts
  db/schema/            # Drizzle ORM table definitions
  plugins/              # Template provider plugins (e.g. Supabase)
  server/
    api/                # REST v1 route registry, OpenAPI 3.1 generator, MCP server
    services/           # Executor (SSH/local), server bootstrap, template engine, monitoring, backups, cloud sync
    routes/             # Nitro routes (WebSocket terminal)
    plugins/            # Startup plugin (schedulers, recovery, catch-up)
  locales/              # Lingui catalogs (en.json, vi.json)
templates/              # App templates (template.toml + docker-compose.yml / overlay.yml)
drizzle/                # SQL migrations (0000_baseline.sql + incremental migrations)
scripts/                # install.sh, migrate.ts, rotate-encryption-key.ts, i18n & smoke scripts
```

## 数据库迁移

Schema 定义位于 `src/db/schema/*.ts`，`drizzle/` 目录从基线迁移文件（`0000_baseline.sql`）开始。修改 Schema 文件后，请运行 `bun run db:generate`（需同时提交生成的 SQL 与快照文件）和 `bun run db:migrate`。如需编写自定义 SQL（触发器、数据迁移），请使用 `bunx drizzle-kit generate --custom --name <name>`。

## 代码质量与规范

- **代码检查与格式化：** 使用 Biome（`bun run check`），CSS 使用 Stylelint。
- **国际化：** 所有面向用户的可见字符串都必须经过 Lingui（`i18n._(...)` 或模块级的 `msg()`）。修改 UI 或模板文案后，请运行 `bun run i18n:extract && bun run i18n:compile` 以及 `bun run i18n:check`。
- **提交规范：** 遵循 [Conventional Commits](https://www.conventionalcommits.org/)（由 Lefthook + Commitlint 强制校验）。
- **提交 PR 前检查：** 在发起 Pull Request 前，请确保 `bun run typecheck`、`bun run check` 和 `bun run test` 全部通过。
