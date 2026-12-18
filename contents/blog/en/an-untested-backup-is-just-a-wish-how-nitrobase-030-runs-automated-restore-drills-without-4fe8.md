---
title: "An Untested Backup Is Just a Wish: How Nitrobase 0.3.0 Runs Automated Restore Drills Without Touching Production"
description: "Every backup dashboard looks reassuring right up until the day you actually need a restore.  A green..."
publishedAt: "2026-12-11"
author: "nitrobase"
category: "release"
tags:
  - "devops"
  - "backups"
  - "docker"
  - "postgres"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fpkqv58uf95jlzfpcez8y.png"
featured: false
draft: false
---

Every backup dashboard looks reassuring right up until the day you actually need a restore.

A green `backup succeeded` badge only proves that an archive was uploaded to S3, R2, or B2. It does **not** prove that:

- the archive was not truncated mid-stream,
- every volume tar extracts with the expected files and byte totals, or
- the SQL dump actually loads cleanly into a fresh database container with every table's rows intact.

In **Nitrobase `0.3.0`**, we shipped **Automated Restore Drills** (`src/server/services/backup/drill.ts`, `inspect.ts`, and `src/features/backups/drill.server.ts`, backed by an end-to-end Supabase smoke suite). On demand or on a schedule, Nitrobase downloads a real backup, restores it into a throwaway isolated copy, verifies every volume and database table against the archive itself, tears the copy down, and records a structured audit reportâ€”without ever touching the live production app.

Here are the five engineering details that make automated restore drills safe enough to run on production servers.

## 1. Disk-space preflight *before* downloading a byte

The fastest way for a restore drill to cause an outage is filling up the VPS disk while downloading and extracting a multi-gigabyte archive.

Before starting, Nitrobase runs `freeSpaceCommand()` against both the staging work directory and Docker's data root (`docker info --format '{{.DockerRootDir}}'`, falling back to `/var/lib/docker`):

```sh
for p in "$workDir" "$dockerRoot"; do
  while [ ! -e "$p" ] && [ "$p" != / ]; do p=$(dirname -- "$p"); done
  df -Pk -- "$p" | awk 'NR == 2 { print $4 }' || exit 1
done
```

Walking up to the nearest existing parent handles staging directories that do not exist yet, and `parseFreeSpace()` takes the **minimum** free space across the checked filesystems. Nitrobase checks `estimatedNeed(archiveBytes * factor + headroomBytes)` before download and verifies again once the manifest reveals exact `restoredBytes`.

## 2. Isolate the throwaway copyâ€”and verify teardown

A restore drill spins up a temporary hidden app (`drill-filter.ts` keeps it excluded from normal app lists, public routes, and monitoring noise), restores the backup into it, runs all verification checks, and removes every container and volume with `teardownApp()`.

Even cleanup gets its own explicit `cleanup` check in the drill resultâ€”if removing the throwaway copy fails, the drill surfaces it instead of silently leaking gigabytes of orphaned Docker volumes.

## 3. Row-level Postgres verification without trusting dump text

Comparing a restored database against the *live* production database is a race condition: production rows change every second after the backup was taken.

Instead, `src/server/services/backup/inspect.ts` compares the **restored database's catalog** directly against **the dump's own snapshot**:

1. **Expected rows from the dump (streaming `awk`):** Inside a read-only, networkless tools container, `POSTGRES_EXPECTED_SCRIPT` scans `COPY <table> (...) FROM stdin;` blocks up to `\.` (tracking `\connect` switches across multi-database cluster dumps) and emits `U` if the dump ends inside an unfinished `COPY` block.
2. **Actual rows from the restored catalog (hex-encoded names):** Rather than building SQL from table names parsed out of the dump, `POSTGRES_COUNTS_SQL` enumerates base tables strictly from `pg_class` (`relkind = 'r'`, excluding `pg_*` and `information_schema`), counts rows with `SELECT count(*) FROM ONLY %I.%I` (so inheritance parents and TimescaleDB hypertables are not double-counted with child partitions), and returns `current_database()`, schema, and table names **hex-encoded**:
   ```sql
   SELECT encode(convert_to(current_database(), 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(n.nspname, 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(c.relname, 'UTF8'), 'hex') || ' ' ||
          (xpath('/row/c/text()', query_to_xml(
            format('SELECT count(*) AS c FROM ONLY %I.%I', n.nspname, c.relname),
            false, true, ''
          )))[1]::text
   FROM pg_class c ...
   ```
   Hex-encoding guarantees that table names containing spaces, quotes, or newlines can never corrupt line parsing. For cluster dumps, `postgresActualScript("cluster")` iterates `pg_database` OIDs and switches databases safely with `\connect :"drill_db"`.
3. **Compare only what the backup holds:** Tables created by the container image itself (extensions, init scripts) are ignored so they never trigger false mismatches.

## 4. Inode-aware volume & path checks (mind the hard links)

For Docker volumes and bound app paths, `drill.ts` mounts both the member tar and the restored target **read-only** in a throwaway tools container with no network and compares regular file counts and total bytes:

- **Member tar (`TAR_STATS`):** Counts regular files (`-`) with their size, and counts hard links (`h`) as files **without** adding bytes (because on disk they share their target's inode).
- **Restored folder (`TARGET_STATS`):** Runs `find /dst -type f -printf '%D:%i %s\n'` and deduplicates byte counts by `<device>:<inode>` (`!seen[$1]++ { bytes += $2 }`).

Without inode deduplication, any volume containing hard links (common in Git objects, package caches, or storage layers) would falsely fail every byte-count check.

## 5. Honest check statuses and bounded reports

Every drill stores its checks in a `jsonb` array on `backup_drills` with four explicit statuses: `passed`, `warning` (e.g., database restored with SQL errors), `failed`, and `skipped` (always paired with a coded `reason`â€”never a silent pass).

Because a large database can have hundreds of tables, `capChecks()` keeps the stored row bounded while guaranteeing **every** non-table check (`archive`, `volume`, `path`, `database`, `cleanup`) and every failed/warning table is kept first before truncating passing tables with a `DRILL_CHECKS_TRUNCATED` summary entry.

## My checklist for building automated restore drills

- [ ] Check free disk space on both the staging path and Docker's `DockerRootDir` before downloading an archive
- [ ] Restore into an isolated throwaway copy with no public routes, and record teardown as an explicit `cleanup` check
- [ ] Compare restored table row counts against the dump's own snapshotâ€”never against a moving live database
- [ ] Enumerate tables from the database catalog (never interpolating dump text into SQL), use `FROM ONLY` in Postgres, and hex-encode identifiers on stdout
- [ ] Deduplicate hard-linked bytes by `<device>:<inode>` when comparing tar archives to extracted volumes

A backup job only tells you that you wrote an archive. A restore drill tells you that you can actually come back from a disaster.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
