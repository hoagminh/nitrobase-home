---
title: "Configuration de l'environnement de développement"
description: "Cloner AydenGroup/nitrobase, démarrer PostgreSQL en local sur le port 5443, appliquer les migrations Drizzle et lancer le serveur de développement Bun."
---

## Prérequis

- Runtime [Bun](https://bun.sh)
- Docker (pour la base de données PostgreSQL 16 locale)

## Installation locale

1. **Cloner le dépôt et installer les dépendances :**
   ```bash
   git clone https://github.com/AydenGroup/nitrobase.git
   cd nitrobase
   bun install
   ```

2. **Créer `.env.local` et générer les secrets :**
   ```bash
   cp .env.example .env.local
   # Renseignez ENCRYPTION_KEY et SESSION_SECRET (>= 32 caractères chacun) :
   # openssl rand -hex 32
   ```

3. **Démarrer PostgreSQL en local** (publié sur `127.0.0.1:5443`) :
   ```bash
   docker compose up -d postgres
   ```

4. **Appliquer les migrations de base de données Drizzle :**
   ```bash
   bun run db:migrate
   ```

5. **Démarrer le serveur de développement** (accessible sur `http://localhost:3000`) :
   ```bash
   bun run dev
   ```

## Commandes courantes

| Commande | Description |
| :--- | :--- |
| `bun run dev` | Démarrer le serveur de développement Vite + TanStack Start avec HMR |
| `bun run build` | Build de production |
| `bun run typecheck` | Vérification des types TypeScript (`tsc --noEmit`) |
| `bun run check` | Vérification lint et formatage Biome |
| `bun run test` | Exécuter les tests unitaires Vitest et les tests de snapshot de modèles |
| `bun run i18n:extract && bun run i18n:compile` | Extraire et compiler les catalogues de traduction Lingui |
| `bun run i18n:check` | Vérifier la complétude des catalogues de traduction |
| `bun run db:generate` | Générer une nouvelle migration SQL Drizzle depuis `src/db/schema/` |
| `bun run db:migrate` | Appliquer les migrations en attente |
