---
title: Eigenständige Datenbanken
description: "PostgreSQL, MySQL, MariaDB, Valkey und MongoDB mit Web-Konsolen, Verbindungszeichenfolgen und privater App-Verknüpfung bereitstellen und verwalten."
---

Unter **Daten → Datenbanken** ermöglicht Ihnen Nitrobase die Bereitstellung eigenständiger Datenbankserver auf Basis offizieller Docker-Images – komplett mit automatischen Backups, In-Browser-Abfragekonsolen und privater App-Verknüpfung.

## Unterstützte Engines

| Engine | Standardversion | Verfügbare Versionen | Standardport | Konsole | Benutzer- / DB-Verwaltung | In-Place-Upgrade-Richtlinie |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **PostgreSQL** | `18.6` | `18.6`, `17.11`, `16.15`, `15.19`, `14.24` | `5432` | SQL (`psql`) | Ja (mit DB-Eigentümern) | Patch innerhalb von Major (`redeploy`-Rollback) |
| **MySQL** | `8.4.11` | `8.4.11`, `9.7.2` | `3306` | SQL (`mysql`) | Ja | Patch innerhalb von Major (`redeploy`-Rollback) |
| **MariaDB** | `11.8.9` | `11.8.9`, `11.4.13`, `10.11.19` | `3306` | SQL (`mariadb`) | Ja | Vorwärts (`restore`-Rollback) |
| **Valkey** | `9.1.2` | `9.1.2`, `9.0.6`, `8.1.10` | `6379` | Redis (`valkey-cli`) | Einzelnes Passwort | Vorwärts (`restore`-Rollback) |
| **MongoDB** | `8.0.32` | `8.0.32`, `9.0.2` | `27017` | JSON (`mongosh`) | Standard-Benutzer/DB | Patch innerhalb von Major (`redeploy`-Rollback) |

:::note[Standardmäßig privates Netzwerk]
Eigenständige Datenbanken werden **nicht** über Traefik geroutet und laufen standardmäßig in einem `internal`-Docker-Netzwerk. Wenn Sie externen Zugriff benötigen, aktivieren Sie explizit den veröffentlichten Host-Port unter **Einstellungen → Veröffentlichte Ports** (oder stellen Sie eine Verbindung über einen SSH-Tunnel her).
:::

## Datenbanken mit Apps verknüpfen

Anstatt Datenbank-Ports öffentlich freizugeben, verknüpfen Sie eine Datenbank direkt mit einer beliebigen App auf demselben Server:

1. Öffnen Sie die Datenbank und gehen Sie zum Tab **Verknüpfungen** (oder verknüpfen Sie sie in den Einstellungen der App).
2. Nitrobase erstellt ein isoliertes Bridge-Netzwerk (`nitrobase-link-<id>`) und bindet ausschließlich den Datenbankcontainer sowie die Container der verknüpften App über den Containernamen an (sodass eine Datenbank namens `db` niemals mit dem eigenen `db`-Dienst einer App kollidiert).
3. Nitrobase injiziert Verbindungs-Umgebungsvariablen automatisch – standardmäßig die Verbindungs-URL (`DATABASE_URL`, `REDIS_URL` oder `MONGODB_URL`) sowie optional einzelne Bestandteile (`PGHOST`/`PGPORT`/usw., `MYSQL_*`, `REDIS_*`, `MONGODB_*`).
4. Bei Engines mit Benutzerverwaltung (PostgreSQL, MySQL, MariaDB) können Sie Apps mit einem dedizierten Login mit minimalen Rechten oder dem Haupt-Login verknüpfen (erfordert `database.write`).

## Integrierte Web-Konsole

Jede Datenbank enthält eine auditierte Web-Konsole im Dashboard:

- **SQL-Konsole (PostgreSQL / MySQL / MariaDB):** Läuft standardmäßig im schreibgeschützten Modus innerhalb einer `READ ONLY`-Transaktion mit einem Statement-Timeout von 15 Sekunden (`DATABASE_CONSOLE_TIMEOUT_MS`) und einem Limit von 500 Zeilen (`DATABASE_CONSOLE_MAX_ROWS`). Schreibanweisungen erfordern die Berechtigung `database.write`.
- **Befehlskonsole (Valkey / MongoDB):** Führt pro Ausführung einen Befehl oder ein JSON-Befehlsdokument aus (`SCAN` statt `KEYS` im schreibgeschützten Modus für Valkey).
- **Raten- & Gleichzeitigkeitslimits:** Bis zu 2 gleichzeitige Konsolenausführungen und 60 Ausführungen pro Minute pro Mitglied/Token.

## Backups & Upgrades

Jede Engine verwendet ihre native konsistente Backup-Strategie (`postgres`-Cluster-Dump, `mysql`, `mariadb`, `redis`-RDB-Snapshot, `mongodb`-Archiv). Engine und Version werden als `<engine>@<tag>` (z. B. `postgres@18.6`) gespeichert, sodass Backups, Wiederherstellungen, Klone und Server-Umzüge die exakte Version beibehalten.
