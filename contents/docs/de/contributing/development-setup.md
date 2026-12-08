---
title: Einrichtung der Entwicklungsumgebung
description: "AydenGroup/nitrobase klonen, lokales PostgreSQL auf Port 5443 starten, Drizzle-Migrationen anwenden und den Bun-Dev-Server ausführen."
---

## Voraussetzungen

- [Bun](https://bun.sh) Runtime
- Docker (für die lokale PostgreSQL-16-Datenbank)

## Lokale Einrichtung

1. **Repository klonen und Abhängigkeiten installieren:**
   ```bash
   git clone https://github.com/AydenGroup/nitrobase.git
   cd nitrobase
   bun install
   ```

2. **`.env.local` erstellen und Secrets generieren:**
   ```bash
   cp .env.example .env.local
   # ENCRYPTION_KEY und SESSION_SECRET ausfüllen (jeweils >= 32 Zeichen):
   # openssl rand -hex 32
   ```

3. **Lokales PostgreSQL starten** (veröffentlicht auf `127.0.0.1:5443`):
   ```bash
   docker compose up -d postgres
   ```

4. **Drizzle-Datenbankmigrationen anwenden:**
   ```bash
   bun run db:migrate
   ```

5. **Entwicklungsserver starten** (erreichbar unter `http://localhost:3000`):
   ```bash
   bun run dev
   ```

## Häufige Befehle

| Befehl | Beschreibung |
| :--- | :--- |
| `bun run dev` | Vite + TanStack Start Dev-Server mit HMR starten |
| `bun run build` | Produktions-Build |
| `bun run typecheck` | TypeScript-Typprüfung (`tsc --noEmit`) |
| `bun run check` | Biome-Lint- und Formatierungsprüfung |
| `bun run test` | Vitest-Unit- und Template-Snapshot-Tests ausführen |
| `bun run i18n:extract && bun run i18n:compile` | Lingui-Übersetzungskataloge extrahieren und kompilieren |
| `bun run i18n:check` | Vollständigkeit der Übersetzungskataloge prüfen |
| `bun run db:generate` | Neue Drizzle-SQL-Migration aus `src/db/schema/` generieren |
| `bun run db:migrate` | Ausstehende Migrationen anwenden |
