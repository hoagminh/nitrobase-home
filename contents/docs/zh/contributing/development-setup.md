---
title: 开发环境搭建
description: 克隆 AydenGroup/nitrobase，在 5443 端口启动本地 PostgreSQL，应用 Drizzle 迁移并运行 Bun 开发服务器。
---

## 前置要求

- [Bun](https://bun.sh) 运行时
- Docker（用于运行本地 PostgreSQL 16 数据库）

## 本地搭建步骤

1. **克隆仓库并安装依赖：**
   ```bash
   git clone https://github.com/AydenGroup/nitrobase.git
   cd nitrobase
   bun install
   ```

2. **创建 `.env.local` 并生成密钥：**
   ```bash
   cp .env.example .env.local
   # Fill in ENCRYPTION_KEY and SESSION_SECRET (>= 32 chars each):
   # openssl rand -hex 32
   ```

3. **启动本地 PostgreSQL**（监听于 `127.0.0.1:5443`）：
   ```bash
   docker compose up -d postgres
   ```

4. **应用 Drizzle 数据库迁移：**
   ```bash
   bun run db:migrate
   ```

5. **启动开发服务器**（访问地址为 `http://localhost:3000`）：
   ```bash
   bun run dev
   ```

## 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `bun run dev` | 启动支持 HMR 的 Vite + TanStack Start 开发服务器 |
| `bun run build` | 执行生产构建 |
| `bun run typecheck` | 运行 TypeScript 类型检查（`tsc --noEmit`） |
| `bun run check` | 运行 Biome 代码检查与格式化校验 |
| `bun run test` | 运行 Vitest 单元测试与模板快照测试 |
| `bun run i18n:extract && bun run i18n:compile` | 提取并编译 Lingui 翻译词条目录 |
| `bun run i18n:check` | 校验翻译词条目录的完整性 |
| `bun run db:generate` | 根据 `src/db/schema/` 生成新的 Drizzle SQL 迁移文件 |
| `bun run db:migrate` | 应用待执行的数据库迁移 |
