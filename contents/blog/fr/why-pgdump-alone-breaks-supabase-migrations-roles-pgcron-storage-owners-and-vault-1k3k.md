---
title: "Pourquoi pg_dump seul casse les migrations Supabase : rôles, pg_cron, propriétaires Storage et Vault"
description: "Sur le papier, déplacer un projet Supabase entre Supabase Cloud et un VPS auto-hébergé ressemble à une..."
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

Sur le papier, déplacer un projet Supabase entre Supabase Cloud et un VPS auto-hébergé ressemble à une simple commande en une ligne :

```bash
pg_dump "$SOURCE_DB" | psql "$TARGET_DB"
```

En pratique, un `pg_dump` brut échoue presque immédiatement — et les parties qui *réussissent* suppriment silencieusement la moitié de ce qui fait fonctionner un projet Supabase.

Les rôles de la plateforme (`anon`, `service_role`, `supabase_*`) entrent en collision avec l'instance de destination. Les schémas internes (`_analytics`, `_realtime`, `_supavisor`, `auth`, `storage`) entrent en conflit avec les propres migrations de la cible. Les tâches `pg_cron` disparaissent complètement. Les uploads S3 écrasent les colonnes propriétaires de `storage.objects`. Et si la version majeure de Postgres cible est plus ancienne que celle de la source, vous ne le découvrez qu'à mi-chemin d'une restauration de plusieurs gigaoctets.

Voici l'ingénierie derrière **Supabase Cloud Sync bidirectionnel** (import et export) dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Cloud Sync n'est pas un cluster de réplication logique sans interruption de service ; c'est un pipeline de migration structuré conçu pour déplacer un véritable projet Supabase entre le Cloud et l'auto-hébergement sans perte de données silencieuse ni corruption de l'état de la plateforme.

## 1. Les rôles, le schéma et les données ne peuvent pas partager une seule liste d'exclusion

Une base de données Supabase mélange vos tables applicatives avec des schémas gérés par la plateforme et détenus par GoTrue (`auth`), Storage (`storage`), Realtime (`_realtime`), Supavisor (`_supavisor`), Vault (`vault`) et diverses extensions.

Nitrobase sépare la copie de la base de données en étapes distinctes (`roles`, `schema`, `data`, plus `vault` et `pg_cron`), en utilisant **deux filtres de schémas différents** (`supabase-dump.ts`) :

| Étape du dump | Ce qui est exclu | Pourquoi |
|---|---|---|
| **Rôles (`pg_dumpall`)** | Rôles réservés de la plateforme (`anon`, `authenticated`, `authenticator`, `service_role`, `supabase_*`, `pgsodium_*`, `pgtle_admin`), ainsi que les attributs réservés aux superutilisateurs (`NOSUPERUSER`, `NOREPLICATION`) | L'instance Supabase cible possède déjà ces rôles ; Nitrobase ne conserve que les configurations `ALTER ROLE ... SET` sûres sans privilèges superutilisateur (`pgaudit.*`, `pgrst.*`, `session_replication_role`, `statement_timeout`, `track_io_timing`) |
| **Schéma (`pg_dump --schema-only`)** | Schémas de la plateforme et des extensions (`auth`, `storage`, `supabase_functions`, `supabase_migrations`, `cron`, `vault`, `pgsodium`, `_realtime`, `_analytics`, `_supavisor`, etc.) | L'instance de destination exécute déjà ses propres DDL et migrations de plateforme ; le DDL utilisateur est réécrit pour être idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`) |
| **Données (`pg_dump --data-only`)** | Liste d'exclusion plus restreinte — **conserve** les données `auth`, `storage` et de files d'attente, tout en ignorant `auth.schema_migrations`, `storage.migrations`, `supabase_functions.migrations`, `storage.buckets_vectors`, `storage.vector_indexes` (et à l'export, `storage.s3_multipart_uploads*`) | Les utilisateurs, sessions, jetons de rafraîchissement, buckets et lignes d'objets sont transférés sans écraser le registre des migrations de la destination ni les uploads multipart orphelins |

Deux autres détails du parseur évitent également les échecs de restauration inattendus :

- **Lignes `\restrict` sous Postgres ≥ 17.6 :** Les versions récentes de `pg_dump` émettent des méta-commandes `psql` `\restrict` / `\unrestrict` ; Nitrobase les commente lors des transformations des rôles et du schéma, et vérifie les dumps de données avant le chargement.
- **Instructions réservées aux superutilisateurs :** Les déclencheurs d'événements (*event triggers*), les publications `supabase_realtime`, `ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"` et `SET transaction_timeout = 0;` sont supprimés du dump de schéma afin qu'un rôle de pooler Cloud non-superutilisateur (`postgres.<ref>`) puisse charger le dump proprement lors de l'export.

## 2. Pourquoi les tâches `pg_cron` disparaissent — et ne peuvent pas être copiées via `COPY`

Si vous comptez sur `pg_cron` pour déclencher des Edge Functions ou des requêtes de nettoyage, `pg_dump --schema '*'` laisse `cron.job` de côté parce qu'il s'agit d'une table de configuration d'extension.

Même si vous dumpez `cron.job` explicitement, un `COPY` brut vers la destination échoue à cause de la sécurité au niveau des lignes (RLS) indexée par `username`, des permissions de propriétaire et des collisions sur les séquences `jobid`.

À la place, Nitrobase migre `pg_cron` lors d'une étape dédiée (`supabase-cron.ts`) via la propre API SQL de `pg_cron` :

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

Trois détails subtils rendent cette étape fiable en production :

- **`alter_job` encapsule `schedule_in_database` :** `cron.schedule_in_database` (pg_cron ≥ 1.4) effectue un upsert par `(name, owner)`, mais laisse intact l'indicateur `active` d'une tâche existante — Nitrobase définit donc explicitement `active` via `cron.alter_job`.
- **Particularité du paramètre `username` pour les non-superutilisateurs :** Sur un Postgres managé, `pg_cron` refuse *tout* argument `username` non nul provenant d'un non-superutilisateur — même si vous lui passez son propre nom d'utilisateur. Nitrobase vérifie d'abord `rolsuper`, passe `null` lorsque la cible est un non-superutilisateur, déduplique les noms en collision entre propriétaires fusionnés (`${name}-${job.jobid}`) et vous permet d'importer les tâches **en pause** (`active := false`) afin que les planifications migrées ne se déclenchent pas prématurément sur des endpoints en production.
- **Masquage des secrets dans les commandes cron et les erreurs :** Les tâches `pg_cron` de Supabase intègrent fréquemment des en-têtes `Authorization: Bearer <jwt>` ou des clés `sb_secret_...` pour les appels `pg_net`. Nitrobase analyse les commandes des tâches (`cronCommandSecrets`) pour enregistrer ces jetons auprès du système de masquage de l'exécution, et supprime les littéraux SQL entre guillemets ainsi que les jetons Bearer de toute ligne de log `cronErrorDetail`.

## 3. Le piège de la réinitialisation du propriétaire lors d'un `PutObject` S3 sur Storage

Supabase Storage stocke les fichiers binaires dans S3 (ou un stockage local compatible S3) et les métadonnées des fichiers (`id`, `owner`, `user_metadata`, `bucket_id`) dans `storage.objects`.

Lors de l'export d'une application auto-hébergée vers Supabase Cloud (`supabase-export.ts`), Nitrobase charge d'abord `storage.objects` avec le dump de données, puis copie les fichiers des buckets via `rclone` à travers le protocole S3 de Supabase.

Le hic : **chaque requête S3 `PutObject` vers Supabase Storage effectue un upsert de la ligne correspondante dans `storage.objects` — et réinitialise son `owner` ainsi que ses métadonnées utilisateur.** Si vous vous arrêtez après `rclone`, chaque fichier existe bien sur le disque, mais les politiques RLS vérifiant `owner = auth.uid()` cassent silencieusement !

Nitrobase capture un instantané du champ `owner` et des métadonnées utilisateur *avant* la copie S3 et les restaure ensuite — laissant chaque ligne de `storage.objects` associée à son fichier binaire téléversé tout en préservant son propriétaire d'origine.

## 4. Vérifications préalables bloquantes avant de déplacer le moindre octet

Les migrations qui échouent font généralement perdre le plus de temps lorsqu'elles tombent en erreur au bout de 40 minutes. Avant qu'une tâche de synchronisation ne démarre, Nitrobase exécute des vérifications préalables pures (`supabase-preflight.ts`) séparées en **facteurs bloquants stricts** (refus de démarrer) et **avertissements explicites** (affichés avant confirmation) :

```text
Preflight facts (source + target)
   │
   ├── Hard Blockers (refuse to start)
   │     ├── Postgres major downgrade (sourceMajor > targetMajor)
   │     ├── Target free disk < (dbBytes + storageBytes) * diskFactor
   │     ├── Export target not empty (user tables/functions, auth.users,
   │     │   storage.buckets/objects, vault.secrets, or Edge Functions exist)
   │     └── Export DB user lacks CREATE / rolcreaterole, or staging schema prefix taken
   │
   └── Explicit Warnings (surface before confirm)
         ├── Vault secrets: import copies pgsodium root key if available;
         │   export NEVER overwrites Cloud's pgsodium root key
         ├── Hardcoded *.supabase.co references in cron jobs, triggers, or functions
         ├── Non-base Postgres extensions & custom role passwords
         └── Edge Functions deployed without JWT verification (verify_jwt: false)
```

Notez l'asymétrie assumée concernant **Vault (`pgsodium`)** : lors de l'import depuis le Cloud vers une nouvelle instance auto-hébergée, Nitrobase indique par un avertissement si la clé racine de chiffrement du projet peut être copiée afin que les secrets Vault restent lisibles. Lors de l'export *vers* Supabase Cloud, Nitrobase ne copie intentionnellement jamais les secrets Vault — écraser la clé racine `pgsodium` d'un projet hébergé (`PUT /pgsodium`) est expérimental et peut rendre illisibles les données chiffrées avec l'ancienne clé.

## Ce que ce pipeline de migration ne peut pas encore automatiser

Étant donné que les clés d'API (`anon`, `service_role`) et les secrets JWT d'authentification diffèrent d'un projet à l'autre, les sessions utilisateur actives ne survivent pas intactes à une bascule (`CLOUD_WARN_SESSIONS`), et toute URL `*.supabase.co` codée en dur dans des triggers, des webhooks ou des clients frontend devra toujours être mise à jour après le déplacement.

## Ma checklist avant de migrer un projet Supabase

- Vérifier que la version majeure de Postgres cible est `>=` à la version majeure source et que le disque cible dispose d'une marge suffisante (tampon `diskFactor` pour les dumps + le stockage)
- Séparer les dumps `roles`, `schema` et `data` avec des listes d'exclusion de schémas différentes — en conservant les données `auth` et `storage` tout en excluant `*.schema_migrations` / `storage.migrations`
- Migrer les tâches `pg_cron` via `cron.schedule_in_database` + `cron.alter_job` (d'abord en mode `paused`) et expurger les jetons Bearer des logs de migration
- Capturer et restaurer les métadonnées `owner` et utilisateur de `storage.objects` en cas de téléversement de fichiers via l'API S3 de Supabase Storage
- Auditer `vault.secrets`, les rôles personnalisés, les extensions non incluses de base, les secrets des Edge Functions (`verify_jwt`) et les URL `*.supabase.co` codées en dur avant la bascule

Déplacer les données Postgres est la partie facile. Préserver les rôles, les planifications cron, la propriété des objets Storage et les périmètres de chiffrement est ce qui permet à l'application de continuer à fonctionner après la bascule DNS.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
