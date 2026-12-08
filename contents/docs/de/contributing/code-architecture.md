---
title: "Codebase-Architektur & Standards"
description: "Tech-Stack, Verzeichnisstruktur, Datenbankmigrationen, Lingui-i18n-Konventionen und Pull-Request-Prüfungen."
---

## Tech-Stack

- **Runtime:** Bun
- **Framework:** TanStack Start (React 19, Nitro) + TanStack Router & TanStack Query
- **Datenbank:** PostgreSQL 16 + Drizzle ORM
- **UI:** Mantine 9, Lucide-Icons, React Compiler, Monaco Editor, xterm.js, Recharts
- **i18n:** Lingui (englischer Quellkatalog, vietnamesische Übersetzung)
- **Infrastruktur:** `ssh2`, Docker, Traefik v3, Cloudflare Tunnel, `@modelcontextprotocol/sdk`

## Projektstruktur

```text
src/
  features/<feature>/   # <x>.functions.ts (Server-Funktionen), <x>.server.ts (Logik), schema.ts, <x>.query.ts
  components/           # Mantine-UI-Komponenten nach Feature, plus ui/ Primitives
  routes/               # Schlanke dateibasierte TanStack-Routen (+ api/ Routen: v1, mcp, webhooks, streams)
  config/               # Registries & Einstellungen: permissions, statuses, identifiers, database engines, server.ts
  db/schema/            # Drizzle-ORM-Tabellendefinitionen
  plugins/              # Template-Provider-Plugins (z. B. Supabase)
  server/
    api/                # REST-v1-Routen-Registry, OpenAPI-3.1-Generator, MCP-Server
    services/           # Executor (SSH/lokal), Server-Bootstrap, Template-Engine, Monitoring, Backups, Cloud Sync
    routes/             # Nitro-Routen (WebSocket-Terminal)
    plugins/            # Startup-Plugin (Scheduler, Recovery, Catch-up)
  locales/              # Lingui-Kataloge (en.json, vi.json)
templates/              # App-Templates (template.toml + docker-compose.yml / overlay.yml)
drizzle/                # SQL-Migrationen (0000_baseline.sql + inkrementelle Migrationen)
scripts/                # install.sh, migrate.ts, rotate-encryption-key.ts, i18n- & Smoke-Skripte
```

## Datenbankmigrationen

Das Schema liegt in `src/db/schema/*.ts`, und `drizzle/` beginnt mit einer Baseline (`0000_baseline.sql`). Nach Änderungen an Schema-Dateien führen Sie `bun run db:generate` aus (committen Sie sowohl das generierte SQL als auch den Snapshot) und anschließend `bun run db:migrate`. Für benutzerdefiniertes SQL (Trigger, Datenmigrationen) verwenden Sie `bunx drizzle-kit generate --custom --name <name>`.

## Codequalität & Standards

- **Linting & Formatierung:** Biome (`bun run check`) und Stylelint für CSS.
- **Internationalisierung:** Jeder für Benutzer sichtbare Text muss über Lingui laufen (`i18n._(...)` oder `msg()` auf Modulebene). Führen Sie nach Änderungen an UI- oder Template-Strings `bun run i18n:extract && bun run i18n:compile` sowie `bun run i18n:check` aus.
- **Commits:** Folgen Sie [Conventional Commits](https://www.conventionalcommits.org/) (durchgesetzt durch Lefthook + Commitlint).
- **Vor-PR-Prüfungen:** Stellen Sie sicher, dass `bun run typecheck`, `bun run check` und `bun run test` alle erfolgreich durchlaufen, bevor Sie einen Pull Request eröffnen.
