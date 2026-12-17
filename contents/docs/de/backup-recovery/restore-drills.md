---
title: Automatisierte Restore Drills
description: Prüfen Sie, ob App- und Datenbank-Backups tatsächlich wiederherstellbar sind, indem sie in eine isolierte Wegwerf-Kopie geladen und gegen das Archiv verglichen werden.
---

Ein Backup-Archiv mit gültiger Prüfsumme kann im Ernstfall trotzdem bei der Wiederherstellung scheitern. **Restore Drills** (eingeführt in Nitrobase v0.3.0) schließen diese Lücke, indem sie ein Backup tatsächlich in eine versteckte Wegwerf-Kopie wiederherstellen, die Daten mit dem Archiv abgleichen und die Kopie anschließend automatisch entfernen.

## Verify Archive vs. Restore Drill

- **Verify Archive:** Lädt das `.tar.zst`-Archiv herunter und prüft den SHA-256-Hash sowie jeden Bestandteil gegen `manifest.json`. Das beweist nur die Dateiintegrität, nicht die Wiederherstellbarkeit.
- **Restore Drill:** Nutzt denselben Wiederherstellungspfad wie *Restore as a new app* in eine versteckte Wegwerf-Kopie auf dem Server der App (oder einem anderen bereiten Server), vergleicht Dateien und Datenbankinhalte mit dem Archiv, speichert Einzelergebnisse und löscht die Kopie danach wieder.

## Ablauf eines Restore Drills

1. **Pre-Flight & Speicherplatzprüfung:** Vor dem Download prüft Nitrobase, ob genügend freier Speicherplatz für Archiv, entpackte Dateien und wiederhergestellte Kopie vorhanden ist (`BACKUP_DRILL_SPACE_FACTOR`, Standard `4`, plus `BACKUP_DRILL_HEADROOM_MB`, Standard `1024` MiB), und prüft nach dem Entpacken erneut mit den realen Größen.
2. **Isolierte Wegwerf-Kopie:** Die Kopie ist als Drill-App markiert, bleibt in App-Listen und Scans unsichtbar, sperrt nur sich selbst (andere Jobs auf dem Server laufen weiter) und zählt während der Laufzeit zu den Server-Limits.
3. **Nur Datenbankdienst startet:** Nur der Datenbankdienst – zusammen mit Diensten aus `depends_on` – wird gestartet. Web-, Worker- und Cron-Dienste starten **niemals**, sodass keine E-Mails oder Webhooks ausgelöst werden und die Live-App unberührt bleibt.
4. **Vergleichsprüfungen:**
   - **Volumes & Bind-Ordner:** Vergleicht Dateianzahl und Gesamtgröße in Bytes jedes gesicherten Volumes und Ordners.
   - **PostgreSQL:** Vergleicht die exakte Zeilenanzahl jeder im SQL-Dump enthaltenen Tabelle.
   - **MySQL / MariaDB:** Prüft, ob jede gesicherte Tabelle existiert und vom Dump befüllte Tabellen Zeilen enthalten.
   - **SQLite, Redis/Valkey, MongoDB:** Werden geladen und als *loaded, not compared* protokolliert (Zeilenvergleich ist für diese Engines noch nicht implementiert).
5. **Automatisches Aufräumen & Sweep:** Die Wegwerf-Kopie wird sofort nach Abschluss entfernt – auch bei Fehlschlag oder Abbruch. Ein Hintergrund-Sweep räumt Kopien auf, die nach einem unerwarteten Neustart zurückbleiben. Schlägt das Entfernen fehl, wird der Drill als **failed** markiert und gemeldet.

:::caution[Datenbankinterne Jobs & Einschränkungen]
- **Interne Datenbank-Scheduler:** Im Dump enthaltene Jobs (`pg_cron`, MySQL Events) werden mit wiederhergestellt und können während des Drills laufen – planen Sie Drills außerhalb der Stoßzeiten.
- **Externe Volumes:** Backups mit als `external` markierten Docker-Volumes werden für Restore Drills (und *Restore as a new app*) abgelehnt.
- **Anwendungsstart:** Restore Drills prüfen Datenwiederherstellung und Integrität; sie starten noch keine Web-Container und prüfen keine HTTP-Endpunkte der App.
:::

## Manuelle & geplante Drills

- **Manuell:** Öffnen Sie den Tab **Backups** einer App (oder **Data → Backups**), wählen Sie im Backup-Menü **Run restore drill** (optional auf einem anderen bereiten Server; Server-Ordner-Backups laufen auf dem Server, auf dem der Ordner liegt).
- **Geplant:** Aktivieren Sie einen Drill-Zeitplan zusammen mit dem Backup-Zeitplan der App. Geplante Drills laufen nur bei aktivem Backup-Zeitplan und höchstens einmal pro `BACKUP_DRILL_MIN_INTERVAL_MINUTES` (Standard `1440` Minuten / 1 Tag). War Nitrobase offline, holt `BACKUP_DRILL_CATCH_UP` (Standard `true`) beim Start einen verpassten Drill nach.
- **Ergebnisse & Benachrichtigungen:** Jeder Drill speichert seinen Status (`passed`, `warning` / *passed with warnings*, `failed` oder `cancelled`) sowie bis zu `BACKUP_DRILL_MAX_CHECKS` (`500`) Einzelprüfungen. `backup.drill_failed` benachrichtigt standardmäßig – auch wenn ein geplanter Drill abgelehnt wird –, während `backup.drill_passed` optional aktivierbar ist.

## Berechtigungen, REST-API & MCP

Restore Drills nutzen die eigene Berechtigung `backup.drill` (erfordert `backup.view`, `app.view` und `app.deploy`; bei eigenständigen Datenbanken zusätzlich `database.manage`). Sie ist in der Rolle **Developer** und im Token-Preset **AI agent (operator)** enthalten, während `backup.restore` weiterhin nicht über die API verfügbar ist.

- `POST /api/v1/backups/{backupId}/drills` (`start_backup_drill`) — Startet einen Drill (`{ serverId? }`); liefert `{ drillId, deploymentId }`.
- `GET /api/v1/apps/{appId}/drills` (`list_backup_drills`) — Listet die Restore Drills einer App samt Zusammenfassung auf.
- `GET /api/v1/drills/{drillId}` (`get_backup_drill`) — Liefert alle Einzelprüfungen eines Drills (`archive`, `volume`, `path`, `database`, `table`, `cleanup`).

## Umgebungsvariablen

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `BACKUP_DRILL_MIN_INTERVAL_MINUTES` | `1440` | Mindestabstand (Minuten) zwischen zwei geplanten Restore Drills (1 Tag). |
| `BACKUP_DRILL_SPACE_FACTOR` | `4` | Benötigter freier Speicherplatz als Vielfaches der Archivgröße vor dem Download. |
| `BACKUP_DRILL_HEADROOM_MB` | `1024` | Zusätzlicher freier Speicherpuffer (MiB), der nach dem Drill frei bleiben muss. |
| `BACKUP_DRILL_MAX_CHECKS` | `500` | Maximale Anzahl gespeicherter Einzelprüfungen pro Drill. |
| `BACKUP_DRILL_CATCH_UP` | `true` | Holt beim Start einen während einer Downtime verpassten geplanten Drill nach. |
