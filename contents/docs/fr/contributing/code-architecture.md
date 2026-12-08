---
title: "Architecture du code & Standards"
description: "Pile technique, arborescence du projet, migrations de base de données, conventions i18n Lingui et vérifications avant pull request."
---

## Pile technique

- **Runtime :** Bun
- **Framework :** TanStack Start (React 19, Nitro) + TanStack Router & TanStack Query
- **Base de données :** PostgreSQL 16 + Drizzle ORM
- **Interface utilisateur :** Mantine 9, icônes Lucide, React Compiler, Monaco Editor, xterm.js, Recharts
- **i18n :** Lingui (catalogue source anglais, traduction vietnamienne)
- **Infrastructure :** `ssh2`, Docker, Traefik v3, Cloudflare Tunnel, `@modelcontextprotocol/sdk`

## Arborescence du projet

```text
src/
  features/<feature>/   # <x>.functions.ts (fonctions serveur), <x>.server.ts (logique), schema.ts, <x>.query.ts
  components/           # Composants UI Mantine par fonctionnalité, plus primitives ui/
  routes/               # Routes TanStack basées sur les fichiers (+ routes api/ : v1, mcp, webhooks, streams)
  config/               # Registres et paramètres : permissions, statuses, identifiers, database engines, server.ts
  db/schema/            # Définitions de tables Drizzle ORM
  plugins/              # Plugins de fournisseurs de modèles (ex. Supabase)
  server/
    api/                # Registre des routes REST v1, générateur OpenAPI 3.1, serveur MCP
    services/           # Exécuteur (SSH/local), bootstrap serveur, moteur de modèles, surveillance, sauvegardes, synchro cloud
    routes/             # Routes Nitro (terminal WebSocket)
    plugins/            # Plugin de démarrage (planificateurs, reprise, rattrapage)
  locales/              # Catalogues Lingui (en.json, vi.json)
templates/              # Modèles d'applications (template.toml + docker-compose.yml / overlay.yml)
drizzle/                # Migrations SQL (0000_baseline.sql + migrations incrémentales)
scripts/                # install.sh, migrate.ts, rotate-encryption-key.ts, scripts i18n et smoke
```

## Migrations de base de données

Le schéma réside dans `src/db/schema/*.ts` et `drizzle/` démarre à partir d'une base (`0000_baseline.sql`). Après avoir modifié des fichiers de schéma, exécutez `bun run db:generate` (committez à la fois le SQL généré et le snapshot) puis `bun run db:migrate`. Pour du SQL personnalisé (triggers, migrations de données), utilisez `bunx drizzle-kit generate --custom --name <name>`.

## Qualité du code et standards

- **Linting et formatage :** Biome (`bun run check`) et Stylelint pour le CSS.
- **Internationalisation :** Chaque chaîne visible par l'utilisateur doit passer par Lingui (`i18n._(...)` ou `msg()` au niveau du module). Exécutez `bun run i18n:extract && bun run i18n:compile` et `bun run i18n:check` après avoir modifié des chaînes d'interface ou de modèle.
- **Commits :** Suivez [Conventional Commits](https://www.conventionalcommits.org/) (appliqué par Lefthook + Commitlint).
- **Vérifications avant PR :** Assurez-vous que `bun run typecheck`, `bun run check` et `bun run test` réussissent tous avant d'ouvrir une pull request.
