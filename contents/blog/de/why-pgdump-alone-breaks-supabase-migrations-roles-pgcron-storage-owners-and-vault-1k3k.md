---
title: "Warum pg_dump allein bei Supabase-Migrationen scheitert: Rollen, pg_cron, Storage-Owner und Vault"
description: "Auf dem Papier klingt der Umzug eines Supabase-Projekts zwischen Supabase Cloud und einem selbst gehosteten VPS wie ein..."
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

Auf dem Papier klingt der Umzug eines Supabase-Projekts zwischen Supabase Cloud und einem selbst gehosteten VPS wie ein Einzeiler:

```bash
pg_dump "$SOURCE_DB" | psql "$TARGET_DB"
```

In der Praxis scheitert ein einfaches `pg_dump` fast sofort – und die Teile, die *tatsächlich* durchlaufen, lassen stillschweigend die Hälfte von dem weg, was ein Supabase-Projekt überhaupt funktionsfähig macht.

Plattformrollen (`anon`, `service_role`, `supabase_*`) kollidieren mit der Zielinstanz. Interne Schemas (`_analytics`, `_realtime`, `_supavisor`, `auth`, `storage`) geraten mit den eigenen Migrationen des Ziels in Konflikt. `pg_cron`-Jobs verschwinden komplett. S3-Uploads überschreiben die Owner-Spalten in `storage.objects`. Und wenn die Postgres-Major-Version auf dem Ziel älter ist als auf der Quelle, fällt dir das erst mitten in einem mehrere Gigabyte großen Restore auf.

Das ist das Engineering hinter dem **bidirektionalen Supabase Cloud Sync** (Import und Export) in Nitrobase.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Cloud Sync ist kein Zero-Downtime-Cluster für logische Replikation, sondern eine strukturierte Migrations-Pipeline, die darauf ausgelegt ist, ein reales Supabase-Projekt ohne stillen Datenverlust oder korrupten Plattformzustand zwischen Cloud und Self-Hosted zu verschieben.

## 1. Rollen, Schema und Daten können sich keine gemeinsame Ausschlussliste teilen

Eine Supabase-Datenbank mischt deine Anwendungstabellen mit plattformverwalteten Schemas, die zu GoTrue (`auth`), Storage (`storage`), Realtime (`_realtime`), Supavisor (`_supavisor`), Vault (`vault`) und Extensions gehören.

Nitrobase trennt das Kopieren der Datenbank in separate Phasen (`roles`, `schema`, `data` sowie `vault` und `pg_cron`) und nutzt dabei **zwei unterschiedliche Schema-Filter** (`supabase-dump.ts`):

| Dump-Phase | Was ausgeschlossen wird | Warum |
|---|---|---|
| **Rollen (`pg_dumpall`)** | Reservierte Plattformrollen (`anon`, `authenticated`, `authenticator`, `service_role`, `supabase_*`, `pgsodium_*`, `pgtle_admin`) sowie reine Superuser-Attribute (`NOSUPERUSER`, `NOREPLICATION`) | Die Ziel-Supabase-Instanz besitzt diese Rollen bereits; Nitrobase behält nur nicht-superuser-pflichtige `ALTER ROLE ... SET`-Konfigurationen (`pgaudit.*`, `pgrst.*`, `session_replication_role`, `statement_timeout`, `track_io_timing`) |
| **Schema (`pg_dump --schema-only`)** | Plattform- und Extension-Schemas (`auth`, `storage`, `supabase_functions`, `supabase_migrations`, `cron`, `vault`, `pgsodium`, `_realtime`, `_analytics`, `_supavisor` usw.) | Auf der Zielinstanz laufen bereits ihre eigene Plattform-DDL und ihre eigenen Migrationen; Benutzer-DDL wird idempotent umgeschrieben (`IF NOT EXISTS`, `CREATE OR REPLACE`) |
| **Daten (`pg_dump --data-only`)** | Engere Ausschlussliste – **behält** `auth`-, `storage`- und Queue-Daten bei, überspringt aber `auth.schema_migrations`, `storage.migrations`, `supabase_functions.migrations`, `storage.buckets_vectors`, `storage.vector_indexes` (und beim Export `storage.s3_multipart_uploads*`) | Benutzer, Sessions, Refresh-Tokens, Buckets und Objektzeilen werden übernommen, ohne das Migrations-Ledger des Ziels oder verwaiste Multipart-Uploads zu überschreiben |

Zwei kleinere Parser-Details verhindern zudem unerwartete Restore-Fehler:

- **`\restrict`-Zeilen ab Postgres ≥ 17.6:** Neuere `pg_dump`-Versionen geben `\restrict`- / `\unrestrict`-`psql`-Metabefehle aus; Nitrobase kommentiert sie während der Rollen- und Schema-Transformationen aus und prüft Daten-Dumps vor dem Laden.
- **Reine Superuser-Anweisungen:** Event-Trigger, `supabase_realtime`-Publikationen, `ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"` und `SET transaction_timeout = 0;` werden aus dem Schema-Dump entfernt, damit eine Nicht-Superuser-Cloud-Pooler-Rolle (`postgres.<ref>`) beim Export sauber laden kann.

## 2. Warum `pg_cron`-Jobs verschwinden – und sich nicht per `COPY` übertragen lassen

Wenn du `pg_cron` nutzt, um Edge Functions oder Cleanup-Queries auszulösen, lässt `pg_dump --schema '*'` die Tabelle `cron.job` zurück, weil es sich um eine Extension-Konfigurationstabelle handelt.

Selbst wenn du `cron.job` explizit dumpst, scheitert ein rohes `COPY` in das Ziel an Row-Level Security auf Basis von `username`, an Owner-Berechtigungen und an kollidierenden `jobid`-Sequenzen.

Stattdessen migriert Nitrobase `pg_cron` in einem eigenen Schritt (`supabase-cron.ts`) über die SQL-API von `pg_cron` selbst:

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

Drei subtile Details machen diesen Schritt in der Produktion zuverlässig:

- **`alter_job` umschließt `schedule_in_database`:** `cron.schedule_in_database` (pg_cron ≥ 1.4) führt ein Upsert über `(name, owner)` aus, lässt das `active`-Flag eines bestehenden Jobs aber unangetastet – daher setzt Nitrobase `active` explizit über `cron.alter_job`.
- **Eigenheit bei `username` ohne Superuser-Rechte:** Auf Managed Postgres lehnt `pg_cron` *jedes* nicht-leere (`non-null`) `username`-Argument von einem Nicht-Superuser ab – selbst dann, wenn du dessen eigenen Benutzernamen übergibst. Nitrobase prüft zuerst `rolsuper`, übergibt `null`, wenn das Ziel kein Superuser ist, dedupliziert kollidierende Namen über zusammengeführte Owner hinweg (`${name}-${job.jobid}`) und ermöglicht es, Jobs **pausiert** (`active := false`) zu importieren, damit migrierte Zeitpläne nicht vorzeitig gegen Live-Endpunkte feuern.
- **Secrets aus Cron-Befehlen und Fehlern schwärzen:** Supabase-`pg_cron`-Jobs betten für `pg_net`-Aufrufe häufig `Authorization: Bearer <jwt>` oder `sb_secret_...`-Keys ein. Nitrobase scannt Job-Befehle (`cronCommandSecrets`), um diese Tokens beim Run-Redactor zu registrieren, und entfernt in Anführungszeichen gesetzte SQL-Literale sowie Bearer-Tokens aus jeder `cronErrorDetail`-Logzeile.

## 3. Die `PutObject`-Owner-Reset-Falle bei Storage S3

Supabase Storage speichert Binärdateien in S3 (oder lokalem S3-kompatiblem Storage) und Dateimetadaten (`id`, `owner`, `user_metadata`, `bucket_id`) in `storage.objects`.

Beim Export einer selbst gehosteten App zurück in die Supabase Cloud (`supabase-export.ts`) lädt Nitrobase zuerst `storage.objects` mit dem Daten-Dump und kopiert anschließend die Bucket-Dateien per `rclone` über das S3-Protokoll von Supabase.

Der Haken: **Jedes S3-`PutObject` gegen Supabase Storage führt ein Upsert auf die zugehörige `storage.objects`-Zeile aus – und setzt deren `owner` sowie die Benutzer-Metadaten zurück.** Wenn du nach `rclone` aufhörst, liegt zwar jede Datei auf der Platte, aber RLS-Policies, die `owner = auth.uid()` prüfen, schlagen stillschweigend fehl!

Nitrobase erstellt *vor* dem S3-Kopiervorgang einen Snapshot von `owner` und den Benutzer-Metadaten und stellt sie danach wieder her – so bleibt jede `storage.objects`-Zeile mit ihrer hochgeladenen Binärdatei verknüpft und die ursprüngliche Eigentümerschaft vollständig erhalten.

## 4. Preflight-Blocker, bevor auch nur ein einziges Byte bewegt wird

Fehlgeschlagene Migrationen kosten meist dann die meiste Zeit, wenn sie erst nach 40 Minuten abbrechen. Bevor ein Sync-Job startet, führt Nitrobase reine Preflight-Checks (`supabase-preflight.ts`) aus, die in **harte Blocker** (Start verweigern) und **explizite Warnungen** (vor der Bestätigung angezeigt) unterteilt sind:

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

Bemerkenswert ist die bewusste Asymmetrie bei **Vault (`pgsodium`)**: Beim Import aus der Cloud in eine frische selbst gehostete Instanz weist Nitrobase darauf hin, ob der Verschlüsselungs-Root-Key des Projekts kopiert werden kann, damit Vault-Secrets lesbar bleiben. Beim Export *in* die Supabase Cloud kopiert Nitrobase Vault-Secrets absichtlich nie – das Überschreiben des `pgsodium`-Root-Keys eines gehosteten Projekts (`PUT /pgsodium`) ist experimentell und kann Daten, die mit dem alten Key verschlüsselt wurden, unlesbar machen.

## Was diese Migrations-Pipeline noch nicht automatisieren kann

Da sich API-Keys (`anon`, `service_role`) und Auth-JWT-Secrets zwischen Projekten unterscheiden, überstehen aktive Benutzersessions einen Cutover nicht unverändert (`CLOUD_WARN_SESSIONS`), und fest einkodierte `*.supabase.co`-URLs in Triggern, Webhooks oder Frontend-Clients müssen nach dem Umzug weiterhin angepasst werden.

## Meine Checkliste vor der Migration eines Supabase-Projekts

- Sicherstellen, dass die Ziel-Postgres-Major-Version `>=` der Quell-Major-Version ist und die Ziel-Festplatte ausreichend Reserve hat (`diskFactor`-Puffer für Dumps + Storage)
- `roles`-, `schema`- und `data`-Dumps mit unterschiedlichen Schema-Ausschlusslisten trennen – `auth`- und `storage`-Daten behalten, während `*.schema_migrations` / `storage.migrations` ausgeschlossen werden
- `pg_cron`-Jobs über `cron.schedule_in_database` + `cron.alter_job` migrieren (zuerst im Modus `paused`) und Bearer-Tokens aus Migrations-Logs entfernen
- Owner- und Benutzer-Metadaten von `storage.objects` per Snapshot sichern und wiederherstellen, wenn Dateien über die S3-API von Supabase Storage hochgeladen werden
- Vor dem Cutover `vault.secrets`, benutzerdefinierte Rollen, Nicht-Standard-Extensions, Edge-Function-Secrets (`verify_jwt`) und fest einkodierte `*.supabase.co`-URLs überprüfen

Postgres-Daten zu verschieben ist der einfache Teil. Rollen, Cron-Zeitpläne, Storage-Eigentümerschaft und Verschlüsselungsgrenzen zu bewahren sorgt dafür, dass die App nach der DNS-Umstellung weiterläuft.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
