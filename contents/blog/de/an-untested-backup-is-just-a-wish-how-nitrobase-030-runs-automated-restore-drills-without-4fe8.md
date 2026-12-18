---
title: "Ein ungetestetes Backup ist nur ein frommer Wunsch: Wie Nitrobase 0.3.0 automatisierte Restore-Drills ausführt, ohne die Produktion anzutasten"
description: "Jedes Backup-Dashboard wirkt beruhigend – genau bis zu dem Tag, an dem du tatsächlich ein Restore brauchst. Ein grünes..."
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

Jedes Backup-Dashboard wirkt beruhigend – genau bis zu dem Tag, an dem du tatsächlich ein Restore brauchst.

Ein grünes `backup succeeded`-Badge beweist lediglich, dass ein Archiv zu S3, R2 oder B2 hochgeladen wurde. Es beweist **nicht**, dass:

- das Archiv nicht mitten im Stream abgeschnitten wurde,
- jedes Volume-Tar-Archiv mit den erwarteten Dateien und Gesamtbytes entpackt werden kann oder
- der SQL-Dump tatsächlich sauber in einen frischen Datenbank-Container geladen wird und die Zeilen jeder einzelnen Tabelle intakt sind.

In **Nitrobase `0.3.0`** haben wir **Automated Restore Drills** ausgeliefert (`src/server/services/backup/drill.ts`, `inspect.ts` und `src/features/backups/drill.server.ts`, abgesichert durch eine End-to-End-Smoke-Suite für Supabase). Auf Abruf oder nach Zeitplan lädt Nitrobase ein echtes Backup herunter, stellt es in einer isolierten Wegwerf-Kopie wieder her, überprüft jedes Volume und jede Datenbanktabelle direkt gegen das Archiv, baut die Kopie wieder ab und speichert einen strukturierten Audit-Bericht – ohne jemals die produktive Live-App anzutasten.

Hier sind die fünf Engineering-Details, die automatisierte Restore-Drills sicher genug für den Einsatz auf Produktionsservern machen.

## 1. Speicherplatz-Preflight, *bevor* auch nur ein Byte heruntergeladen wird

Der schnellste Weg, wie ein Restore-Drill einen Ausfall verursachen kann, besteht darin, beim Herunterladen und Entpacken eines mehrere Gigabyte großen Archivs die Festplatte des VPS zu füllen.

Vor dem Start führt Nitrobase `freeSpaceCommand()` sowohl für das Staging-Arbeitsverzeichnis als auch für das Data-Root-Verzeichnis von Docker (`docker info --format '{{.DockerRootDir}}'`, mit Fallback auf `/var/lib/docker`) aus:

```sh
for p in "$workDir" "$dockerRoot"; do
  while [ ! -e "$p" ] && [ "$p" != / ]; do p=$(dirname -- "$p"); done
  df -Pk -- "$p" | awk 'NR == 2 { print $4 }' || exit 1
done
```

Das Hochwandern zum nächstgelegenen existierenden Elternverzeichnis fängt Staging-Verzeichnisse ab, die noch nicht existieren, und `parseFreeSpace()` ermittelt den **minimalen** freien Speicherplatz über alle geprüften Dateisysteme hinweg. Nitrobase prüft `estimatedNeed(archiveBytes * factor + headroomBytes)` vor dem Download und verifiziert erneut, sobald das Manifest die exakten `restoredBytes` liefert.

## 2. Die Wegwerf-Kopie isolieren – und den Abbau verifizieren

Ein Restore-Drill fährt eine temporäre, versteckte App hoch (`drill-filter.ts` schließt sie aus normalen App-Listen, öffentlichen Routen und Monitoring-Rauschen aus), spielt das Backup darin ein, führt alle Verifizierungsprüfungen durch und entfernt anschließend jeden Container und jedes Volume mit `teardownApp()`.

Selbst die Bereinigung erhält einen eigenen expliziten `cleanup`-Check im Drill-Ergebnis – schlägt das Entfernen der Wegwerf-Kopie fehl, macht der Drill dies sichtbar, statt stillschweigend gigabyteweise verwaiste Docker-Volumes zurückzulassen.

## 3. Postgres-Verifizierung auf Zeilenebene, ohne dem Dump-Text blind zu vertrauen

Eine wiederhergestellte Datenbank mit der *produktiven* Live-Datenbank zu vergleichen, ist eine Race Condition: Die Zeilen in der Produktion ändern sich ab dem Moment des Backups jede Sekunde.

Stattdessen vergleicht `src/server/services/backup/inspect.ts` den **Katalog der wiederhergestellten Datenbank** direkt mit **dem eigenen Snapshot des Dumps**:

1. **Erwartete Zeilen aus dem Dump (Streaming-`awk`):** In einem schreibgeschützten Tools-Container ohne Netzwerkzugriff scannt `POSTGRES_EXPECTED_SCRIPT` `COPY <table> (...) FROM stdin;`-Blöcke bis `\.` (inklusive Verfolgung von `\connect`-Wechseln bei Multi-Datenbank-Cluster-Dumps) und gibt `U` aus, falls der Dump innerhalb eines unvollständigen `COPY`-Blocks endet.
2. **Tatsächliche Zeilen aus dem wiederhergestellten Katalog (Hex-kodierte Namen):** Anstatt SQL aus Tabellennamen zu konstruieren, die aus dem Dump geparst wurden, listet `POSTGRES_COUNTS_SQL` Basistabellen strikt über `pg_class` (`relkind = 'r'`, unter Ausschluss von `pg_*` und `information_schema`) auf, zählt Zeilen mit `SELECT count(*) FROM ONLY %I.%I` (sodass Vererbungs-Elterntabellen und TimescaleDB-Hypertables nicht doppelt mit ihren Kind-Partitionen gezählt werden) und gibt `current_database()`, Schema- und Tabellennamen **Hex-kodiert** zurück:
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
   Die Hex-Kodierung garantiert, dass Tabellennamen mit Leerzeichen, Anführungszeichen oder Zeilenumbrüchen niemals das zeilenweise Parsen beschädigen können. Bei Cluster-Dumps iteriert `postgresActualScript("cluster")` über `pg_database`-OIDs und wechselt Datenbanken sicher über `\connect :"drill_db"`.
3. **Nur das vergleichen, was das Backup enthält:** Tabellen, die vom Container-Image selbst erstellt wurden (Extensions, Init-Skripte), werden ignoriert, sodass sie niemals falsche Abweichungen auslösen.

## 4. Inode-bewusste Volume- und Pfad-Prüfungen (Achtung bei Hardlinks)

Für Docker-Volumes und eingebundene App-Pfade mountet `drill.ts` sowohl das Member-Tar als auch das wiederhergestellte Ziel **read-only** in einem Wegwerf-Tools-Container ohne Netzwerk und vergleicht die Anzahl regulärer Dateien sowie die Gesamtbytes:

- **Member-Tar (`TAR_STATS`):** Zählt reguläre Dateien (`-`) samt ihrer Größe und zählt Hardlinks (`h`) als Dateien, **ohne** Bytes hinzuzuaddieren (da sie sich auf der Festplatte den Inode ihres Ziels teilen).
- **Wiederhergestellter Ordner (`TARGET_STATS`):** Führt `find /dst -type f -printf '%D:%i %s\n'` aus und dedupliziert die Byte-Summen anhand von `<device>:<inode>` (`!seen[$1]++ { bytes += $2 }`).

Ohne Inode-Deduplizierung würde jedes Volume, das Hardlinks enthält (was bei Git-Objekten, Package-Caches oder Storage-Layern häufig vorkommt), bei jeder Byte-Anzahl-Prüfung fälschlicherweise fehlschlagen.

## 5. Ehrliche Check-Status und begrenzte Berichte

Jeder Drill speichert seine Prüfungen in einem `jsonb`-Array auf `backup_drills` mit vier expliziten Statuswerten: `passed`, `warning` (z. B. Datenbank mit SQL-Fehlern wiederhergestellt), `failed` und `skipped` (immer gekoppelt mit einem kodierten `reason` – niemals ein stillschweigendes Bestehen).

Da eine große Datenbank Hunderte von Tabellen haben kann, hält `capChecks()` die gespeicherte Zeile in einem begrenzten Rahmen und garantiert dabei, dass **alle** Nicht-Tabellen-Checks (`archive`, `volume`, `path`, `database`, `cleanup`) sowie jede fehlgeschlagene oder mit einer Warnung versehene Tabelle zuerst behalten werden, bevor bestandene Tabellen mit einem zusammenfassenden `DRILL_CHECKS_TRUNCATED`-Eintrag abgeschnitten werden.

## Meine Checkliste für den Aufbau automatisierter Restore-Drills

- [ ] Freien Speicherplatz sowohl auf dem Staging-Pfad als auch in Dockers `DockerRootDir` prüfen, bevor ein Archiv heruntergeladen wird
- [ ] In einer isolierten Wegwerf-Kopie ohne öffentliche Routen wiederherstellen und den Abbau als expliziten `cleanup`-Check festhalten
- [ ] Zeilenanzahlen wiederhergestellter Tabellen gegen den eigenen Snapshot des Dumps vergleichen – niemals gegen eine sich laufend ändernde Live-Datenbank
- [ ] Tabellen aus dem Datenbankkatalog auflisten (niemals Dump-Text in SQL interpolieren), `FROM ONLY` in Postgres verwenden und Bezeichner auf `stdout` Hex-kodieren
- [ ] Durch Hardlinks geteilte Bytes beim Vergleich von Tar-Archiven mit entpackten Volumes anhand von `<device>:<inode>` deduplizieren

Ein Backup-Job sagt dir nur, dass du ein Archiv geschrieben hast. Ein Restore-Drill zeigt dir, dass du im Ernstfall tatsächlich wieder auf die Beine kommst.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
