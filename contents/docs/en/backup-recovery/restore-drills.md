---
title: Automated Restore Drills
description: Verify that app and database backups actually restore by testing them in an isolated throwaway copy and comparing volumes, folders, and database rows.
---

A backup archive that passes checksum verification can still fail to restore when you need it most. **Restore Drills** (introduced in Nitrobase v0.3.0) close that gap by actually restoring a backup into a hidden throwaway copy, verifying the restored data against the archive, and cleaning up the copy automatically.

## Verify Archive vs. Restore Drill

- **Verify archive:** Downloads the `.tar.zst` archive and verifies its SHA-256 hash and every member against `manifest.json`. It proves the archive file is intact, not that its contents restore cleanly.
- **Restore drill:** Runs the same restore path as *Restore as a new app* into a hidden throwaway copy on the app's server (or another ready server you select), compares the restored files and database contents with the archive, records per-check results, and removes the throwaway copy afterwards.

## How a Restore Drill Runs

1. **Pre-flight & disk space check:** Before downloading the archive, Nitrobase checks that the target server has enough free disk space for the archive, extracted members, and restored copy (`BACKUP_DRILL_SPACE_FACTOR`, default `4`, plus `BACKUP_DRILL_HEADROOM_MB`, default `1024` MiB), then re-checks with the actual extracted sizes.
2. **Isolated throwaway copy:** The copy is marked as a drill app so it stays hidden from app listings and scans, locks only its own copy (leaving the server's other jobs running), and counts toward server capacity limits while active.
3. **Database-only startup:** Only the database service—and services it declares in `depends_on`—starts in the throwaway copy. The app's web, worker, and cron services **never start**, so the copy sends no emails or webhooks, and the live app is never stopped, locked, or modified.
4. **Comparison checks:**
   - **Volumes & bind folders:** Compares file counts and total byte sizes of every backed-up volume and folder.
   - **PostgreSQL:** Compares the exact row count of every table present in the SQL dump.
   - **MySQL / MariaDB:** Verifies that every dumped table exists and that tables populated by the dump contain rows.
   - **SQLite, Redis/Valkey, MongoDB:** Restored and loaded, reported as *loaded, not compared* (row-level comparison is not yet implemented for these engines).
5. **Automatic cleanup & sweep:** The throwaway copy is removed as soon as checks finish—including when a drill fails or is cancelled. A background sweep removes any leftover drill copies after an unexpected restart. If a throwaway copy cannot be removed, the drill is marked **failed** and triggers an alert.

:::caution[Database-Internal Jobs & Limitations]
- **In-database schedulers:** Jobs stored inside the database itself (`pg_cron`, MySQL events) are restored with the dump and may run inside the throwaway copy while the drill is active—schedule drills during off-peak hours.
- **External volumes:** Backups containing Docker volumes marked `external` are refused for restore drills (and for *Restore as a new app*).
- **Application boot:** Restore drills verify data restoration and integrity; they do not yet boot the app's web containers or test HTTP endpoints against the restored data.
:::

## Manual & Scheduled Drills

- **On demand:** Open an app's **Backups** tab (or **Data → Backups**), open a backup's menu, and select **Run restore drill** (optionally choosing a different ready server; server-folder backups run on the server that holds the folder).
- **Scheduled:** Enable a drill schedule alongside the app's backup schedule. Scheduled drills run only while the app's scheduled backups are enabled, at most once per `BACKUP_DRILL_MIN_INTERVAL_MINUTES` (default `1440` minutes / 1 day). If Nitrobase was offline when a scheduled drill was due, `BACKUP_DRILL_CATCH_UP` (default `true`) runs one missed drill at startup.
- **Results & alerts:** Each drill stores its status (`passed`, `warning` / *passed with warnings*, `failed`, or `cancelled`) and up to `BACKUP_DRILL_MAX_CHECKS` (`500`) individual checks. `backup.drill_failed` notifies by default—including when a scheduled drill is refused (for example, if the server was removed or the app became a Git app)—while `backup.drill_passed` is available as an opt-in notification.

## Permissions, REST API & MCP

Restore drills use their own permission, `backup.drill` (which requires `backup.view`, `app.view`, and `app.deploy`; standalone databases also require `database.manage`). It is granted to the **Developer** role and the **AI agent (operator)** token preset while keeping `backup.restore` off the API.

- `POST /api/v1/backups/{backupId}/drills` (`start_backup_drill`) — Start a drill (`{ serverId? }`); returns `{ drillId, deploymentId }`.
- `GET /api/v1/apps/{appId}/drills` (`list_backup_drills`) — List an app's restore drills and check summaries.
- `GET /api/v1/drills/{drillId}` (`get_backup_drill`) — Inspect one drill's full per-check results (`archive`, `volume`, `path`, `database`, `table`, `cleanup`).

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `BACKUP_DRILL_MIN_INTERVAL_MINUTES` | `1440` | Minimum interval (minutes) between scheduled restore drills (1 day). |
| `BACKUP_DRILL_SPACE_FACTOR` | `4` | Required free disk space as a multiple of archive size before download. |
| `BACKUP_DRILL_HEADROOM_MB` | `1024` | Extra free disk headroom (MiB) preserved after drill space needs. |
| `BACKUP_DRILL_MAX_CHECKS` | `500` | Maximum individual checks stored per drill (overflow summarized). |
| `BACKUP_DRILL_CATCH_UP` | `true` | Run one missed scheduled drill on startup if Nitrobase was offline. |
