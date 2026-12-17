---
title: "App-Backups & Zeitpläne"
description: "Konsistente Datenbank- und Volume-Backups (.tar.zst), automatische Zeitpläne, Aufbewahrungsrichtlinien, Nachhol-Läufe und verifizierte Wiederherstellungen."
---

Jede Marketplace-App, eigenständige Datenbank und benutzerdefinierte Compose-App kann manuell oder nach einem wiederkehrenden Zeitplan gesichert und anschließend an Ort und Stelle wiederhergestellt oder als brandneue App geklont werden.

## Was ein App-Backup enthält

App-Backups werden auf dem Server der App von einem isolierten Einweg-Tools-Container (`nitrobase-backup-tools`, ohne Netzwerk, ohne `MKNOD`) als zstd-komprimiertes Archiv (`.tar.zst`, `BACKUP_ZSTD_LEVEL=6`) erstellt und über `rclone` hochgeladen:

- `manifest.json`: App-ID, Template-Version, gepinnter Commit-SHA sowie SHA-256-Prüfsumme und Bytegröße jedes Archiv-Elements.
- `env.enc`: Die `.env` der App und Dienst-Secrets, verschlüsselt mit `ENCRYPTION_KEY` (AES-256-GCM Format v3).
- `compose/docker-compose.yml`: Die bereitgestellte Compose-Datei.
- `db/<file>`: Konsistenter Datenbank-Dump (z. B. `pg_dumpall`, `mysqldump`, `mariadb-dump`, Redis RDB, MongoDB-Archiv), wenn das Template oder die Engine eine Datenbank-Strategie definiert.
- `files/<n>.tar` & `volumes/<n>.tar`: Konfigurierte Bind-`paths` und benannte Docker-`volumes`.

Wenn ein Template sowohl `stop` als auch einen Datenbank-Dump vorsieht, stoppt Nitrobase zuerst die schreibenden Dienste (wobei der Datenbank-Container weiterläuft), erstellt einen konsistenten Datenbank-Dump, stoppt die Datenbank falls konfiguriert, archiviert Dateien/Volumes und startet anschließend nur die Dienste neu, die vor dem Backup liefen.

## Zeitpläne, Aufbewahrung & Nachhol-Läufe

1. Öffnen Sie eine App oder Datenbank und wechseln Sie in den Tab **Backups** (`backup.policy.manage`-Berechtigung).
2. Wählen Sie ein **Destination**, einen **Cron schedule** (Standard `0 3 * * *`, Mindestintervall `60` Minuten über `BACKUP_MIN_INTERVAL_MINUTES`) und die Aufbewahrungsanzahl **Keep last** (Standard `7`, maximal `1000`).
3. **Nachholen verpasster Backups (`BACKUP_CATCH_UP=true`):** Wenn Nitrobase zum Zeitpunkt eines geplanten Backups offline war, erkennt es den verpassten Lauf und holt ihn beim Start automatisch nach.
4. **Warnungen bei veralteten Backups:** Nitrobase überprüft aktivierte Zeitpläne täglich (`BACKUP_STALE_CRON`, Standard `37 7 * * *`) und löst `backup.stale` aus, wenn innerhalb von `BACKUP_STALE_DAYS` (Standard `2` Tage) kein erfolgreiches Backup stattgefunden hat.

## Ein Backup wiederherstellen

Nitrobase überprüft die SHA-256-Prüfsumme des Archivs, validiert, dass es nur reguläre Dateien und erwartete Elemente enthält, gleicht jedes Element mit `manifest.json` ab und führt anschließend die Wiederherstellung durch:

- **An Ort und Stelle wiederherstellen (Restore in place):** Stellt die App auf dem gesicherten Commit/der gesicherten Version wieder bereit und lädt den Datenbank-Dump sowie die Volumes, bevor die Dienste gestartet werden.
- **Als neue App wiederherstellen (Restore as a new app):** Erstellt eine neue App mit eigenem Verzeichnis und eigenen Domains, geladen mit den gesicherten Daten (Backups mit als `external` markierten Docker-Volumes werden abgelehnt).
- **Archiv herunterladen:** Laden Sie `.tar.zst`-Archive direkt aus dem Dashboard herunter (`backup.download`-Berechtigung; bei Datenbanken ist zusätzlich `database.credentials.reveal` erforderlich).

## Archivprüfung vs. Restore Drills

*Verify Archive* prüft die SHA-256-Prüfsumme und alle Bestandteile gegen `manifest.json` und beweist damit die Dateiintegrität. Um zu prüfen, ob sich ein Backup tatsächlich sauber wiederherstellen lässt, führen Sie einen automatisierten **Restore Drill** (manuell oder geplant) in einer versteckten Wegwerf-Kopie aus – siehe [Automatisierte Restore Drills](/de/docs/backup-recovery/restore-drills).
