---
title: Nitrobase Self-Backup
description: "Verschlüsselte Backups der Nitrobase-Control-Plane-Datenbank, Manifest-Format und geplante Off-Site-Kopien."
---

Zusätzlich zum Backup Ihrer Apps sichert Nitrobase seine eigene PostgreSQL-Control-Plane-Datenbank (Server, Apps, verschlüsselte Zugangsdaten, Domains, Zeitpläne, Audit-Logs und Team-Konfiguration) unter **Data → Backups** (erfordert die Berechtigung `instance.manage`, verfügbar für Instanz-Administratoren).

## Was ein Self-Backup enthält

Jedes Self-Backup wird als `nitrobase/<date>-<id>.tar.gz.enc` zusammen mit einer erfassten SHA-256-Prüfsumme hochgeladen:

1. **PostgreSQL-Dump (`nitrobase.sql`):** Vollständiger logischer Dump, erstellt mit `pg_dump` (`SELF_BACKUP_PG_DUMP`).
2. **Manifest:** Metadaten einschließlich Schema-/App-Version, Zeitstempel und Instanz-Marker.
3. **Portierbare OpenSSL-Verschlüsselung:** Gzip-komprimiertes tar-Archiv, verschlüsselt mit OpenSSL `aes-256-cbc` mit PBKDF2-SHA256 (`SELF_BACKUP_PBKDF2_ITERATIONS=200000`) und Ihrem `ENCRYPTION_KEY`.

## Obligatorisches Self-Backup vor Upgrades

Immer wenn Sie ein In-Panel-Upgrade von Nitrobase unter **Settings → Instance** auslösen, verlangt und erstellt Nitrobase ein frisches Self-Backup an Ihrem gewählten Ziel, bevor das neue Image heruntergeladen oder Datenbankmigrationen ausgeführt werden.

:::caution[Bewahren Sie Ihren ENCRYPTION_KEY getrennt auf]
Das Self-Backup-Archiv ist mit `ENCRYPTION_KEY` verschlüsselt, und auch die Secrets in der gesicherten Datenbank sind mit `ENCRYPTION_KEY` verschlüsselt. Bewahren Sie Ihre `.env` (oder Ihren `ENCRYPTION_KEY`) in einem separaten Passwort-Manager auf – niemals im selben Bucket wie Ihre Backups.
:::
