---
title: "Ich habe jede Anwendung gesichert – und die Control Plane vergessen"
description: "Früher dachte ich, mein Wiederherstellungsplan sei vollständig, weil jede Anwendung ein Backup hatte. Die Datenbank..."
publishedAt: "2026-11-13"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "backups"
  - "disasterrecovery"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ff8t0xvkqi7g3obmeieuh.png"
featured: false
draft: false
---

Früher dachte ich, mein Wiederherstellungsplan sei vollständig, weil jede Anwendung ein Backup hatte.

Die Datenbank-Dumps lagen off-site. Volumes waren archiviert. Aufbewahrungsregeln waren konfiguriert. Ich konnte auf eine Liste erfolgreicher Backup-Jobs verweisen und mich einigermaßen sicher fühlen.

Dann stellte ich mir eine andere Frage:

> Was passiert, wenn die Maschine verschwindet, auf der das Management-Panel läuft?

Die Anwendungen laufen vielleicht noch auf ihren VPS, aber das Panel enthält die Karte, die erklärt, wie alles zusammenhängt:

- welche Server existieren und wie sie erreichbar sind;
- verschlüsselte SSH-Schlüssel und Zugangsdaten;
- Umgebungsvariablen der Anwendungen;
- Domains und Routen;
- Backup-Ziele und Zeitpläne;
- Monitoring- und Benachrichtigungseinstellungen;
- Teammitgliedschaften und Berechtigungen;
- Job- und Audit-Historie.

Eine Anwendung zu verlieren ist eine Art von Ausfall. Das System zu verlieren, das weiß, wie jede einzelne Anwendung verwaltet wird, ist eine andere.

Genau dieses Problem adressieren **Self-Backup und Control-Plane-Recovery in Nitrobase**.

Nitrobase wurde erst vor Kurzem veröffentlicht und befindet sich noch in der **Beta**. Der Wiederherstellungs-Workflow ersetzt weder das Testen von Backups noch die Dokumentation der Infrastruktur. Sein Ziel ist enger gefasst: Das Panel selbst zu einer wiederherstellbaren Komponente zu machen, statt zu einem undokumentierten Single Point of Failure.

## Zwei verschiedene Dinge müssen geschützt werden

Ein Anwendungs-Backup und ein Control-Plane-Backup beantworten unterschiedliche Fragen.

| Backup | Die Frage, die es beantwortet |
|---|---|
| Anwendungs-Backup | Kann ich die Daten und Konfiguration dieser Anwendung wiederherstellen? |
| Nitrobase-Self-Backup | Kann ich das Panel wiederherstellen, das alle Server und Anwendungen kennt? |

Der Zusammenhang sieht folgendermaßen aus:

```text
┌────────────────── Nitrobase panel ──────────────────┐
│ Servers · Apps · Secrets · Domains · Schedules      │
│ Monitoring · Teams · Jobs · Backup destinations     │
└────────────────────────┬─────────────────────────────┘
                         │ manages
             ┌───────────┴───────────┐
             ▼                       ▼
      Application VPS A       Application VPS B
      database + volumes      database + volumes
             │                       │
             ▼                       ▼
        app backup A             app backup B

             Panel state ─────► self-backup
```

Wenn ich nur die beiden Anwendungs-Backups behalte, habe ich zwar noch die Daten. Was ich verliere, ist der Betriebszustand, der nötig ist, um sie auf dieselbe Weise zu verwalten.

## Was steckt im Self-Backup?

Nitrobase speichert seinen Sollzustand in PostgreSQL. Das Self-Backup erstellt:

1. einen `pg_dump` der Panel-Datenbank;
2. ein Manifest, das das Archiv beschreibt;
3. ein komprimiertes tar-Archiv;
4. eine Verschlüsselung dieses Archivs mit `ENCRYPTION_KEY`.

```text
PostgreSQL + manifest
          │
          ▼
      tar.gz archive
          │
          ▼  encrypt with ENCRYPTION_KEY
   *.tar.gz.enc + SHA-256 checksum
```

Die verschlüsselte Datei kann an denselben Backup-Zielen gespeichert werden wie Anwendungs-Backups, darunter S3-kompatibler Storage, Cloudflare R2, Backblaze B2 oder ein Server-Verzeichnis.

Für Disaster Recovery ist Off-Site-Speicherung entscheidend. Ein Backup, das nur auf dem ausgefallenen Panel-Server liegt, ist kein Wiederherstellungsplan für diesen Server.

## Die Backup-Datei allein reicht bewusst nicht aus

Die Panel-Datenbank enthält verschlüsselte SSH-Zugangsdaten, Anwendungs-Secrets und Zugangsdaten für Backup-Ziele. Nitrobase verschlüsselt diese Werte at Rest mit `ENCRYPTION_KEY`, und auch das Self-Backup-Archiv ist durch diesen Schlüssel geschützt.

Daraus ergibt sich eine wichtige Wiederherstellungsregel:

```text
encrypted backup + encryption key = recoverable state
encrypted backup − encryption key = unreadable archive
```

Der Schlüssel darf nicht ausschließlich auf derselben Maschine gespeichert sein wie die Backup-Quelle.

Mein minimales Recovery-Kit umfasst daher:

- das aktuellste verschlüsselte Self-Backup;
- dessen SHA-256-Prüfsumme;
- den zugehörigen `ENCRYPTION_KEY`;
- die Installationsanleitung oder Release-Version;
- Zugang zum Backup-Ziel;
- eine separate Zugriffsmöglichkeit auf die verwalteten VPS, falls die Wiederherstellung fehlschlägt.

Das Self-Backup schützt die Datenbank. Eine separate Kopie des Schlüssels schützt die Fähigkeit, sie zu lesen.

## Ablauf einer Wiederherstellung

Angenommen, der VPS, auf dem Nitrobase läuft, fällt aus, während die Anwendungsserver weiterhin online bleiben.

Der Wiederherstellungspfad sieht dann so aus:

```text
Panel VPS fails
      │
      ▼
Install a fresh Nitrobase instance
      │
      ▼
Choose “Restore from a backup” during setup
      │
      ▼
Upload archive + checksum + old ENCRYPTION_KEY
      │
      ▼
Verify → decrypt → import → migrate → re-encrypt
      │
      ▼
Restored panel starts PAUSED
      │
      ▼
Stop the old panel permanently, verify the new one
      │
      ▼
Confirm “This database was moved — resume here”
```

Der Restore-Prozess prüft die Prüfsumme, bevor er dem Archiv vertraut. Er lädt das SQL über eine unprivilegierte Datenbankrolle, wendet die für die installierte Nitrobase-Version erforderlichen Migrationen an und verschlüsselt gespeicherte Secrets mit dem Schlüssel der neuen Installation neu.

Dieser letzte Schritt ist besonders praktisch: Die Wiederherstellung des alten Zustands zwingt das neue Panel nicht dazu, den alten Verschlüsselungsschlüssel für immer weiterzuverwenden. Der alte Schlüssel dient zum Entsperren des Backups, danach werden die importierten Secrets mit dem Schlüssel der neuen Installation geschützt.

## Warum startet das wiederhergestellte Panel im pausierten Zustand?

Das war der Teil des Designs, den ich anfangs unterschätzt habe.

Ein Control Panel ist nicht nur ein Datenbank-Viewer. Es führt aktiv Jobs aus:

- geplante Backups;
- Monitoring-Checks;
- automatische Updates;
- Deployment- und Recovery-Jobs;
- Zustellung von Benachrichtigungen.

Wenn das ursprüngliche Panel noch läuft und eine wiederhergestellte Kopie beginnt, dieselben Zeitpläne auszuführen, greifen möglicherweise zwei Control Planes auf dieselben Server zu.

```text
                 ┌────► backup job
Old panel ───────┤
                 └────► deploy/update
                         ▲
                         │ same VPS
                 ┌────► deploy/update
New panel ───────┤
                 └────► monitoring repair
```

Das ist ein Split-Brain-Problem. Selbst wenn beide Panels identische Daten enthalten, arbeiten ihre In-Memory-Locks und Scheduler unabhängig voneinander.

Nitrobase speichert eine Instanz-ID in der Datenbank und legt einen passenden Marker im Daten-Volume des Panels ab. Nach der Wiederherstellung der Datenbank auf einer anderen Maschine stimmen diese Kennungen nicht mehr überein. Das neue Panel startet daher in einem pausierten Zustand:

- keine geplanten Jobs;
- keine Monitoring-Aktionen;
- keine neuen Deployment-Jobs;
- kein Versuch, die verbundenen Server zu verwalten.

Erst nachdem der Administrator die ursprüngliche Installation gestoppt und den Umzug explizit bestätigt hat, übernimmt das wiederhergestellte Panel wieder die Kontrolle.

Die Pause ist keine lästige Hürde im Wiederherstellungsablauf. Sie ist die Sicherheitsgrenze, die verhindert, dass die Wiederherstellung selbst einen zweiten Vorfall auslöst.

## Was passiert mit den laufenden Anwendungen?

Die Anwendungen laufen auf ihren verwalteten VPS, nicht im Container des Nitrobase-Panels.

Fällt nur der Panel-Server aus, können bestehende Anwendungs-Container weiterlaufen. Was vorübergehend aussetzt, sind lediglich die zentrale Verwaltung, das Monitoring und geplante Aufgaben.

```text
Panel unavailable      ❌ deploys, schedules, monitoring
Application VPS        ✅ existing containers may keep running
Public application     ✅ remains available if its own server is healthy
```

Diese Trennung verschafft Zeit, darf aber nicht zu falscher Sicherheit verleiten. Ein verpasstes Backup-Zeitfenster, eine nicht gemeldete Festplattenwarnung oder ein Anwendungsausfall bleibt unbemerkt, bis das Panel zurückkehrt oder ein anderes Monitoring-System ihn erkennt.

## Schlüsselrotation bringt eine weitere Verantwortung mit sich

Verschlüsselungsschlüssel sollten rotierbar sein, doch alte Backups bleiben mit dem Schlüssel verschlüsselt, der zum Zeitpunkt ihrer Erstellung galt.

Angenommen, der Schlüssel wechselt von `K1` zu `K2`:

```text
older backups ── encrypted with K1
new panel data ─ encrypted with K2
newer backups ── encrypted with K2
```

Wird `K1` gelöscht, werden die älteren Wiederherstellungspunkte sofort unlesbar.

Nitrobase unterstützt frühere Verschlüsselungsschlüssel, sodass alte Anwendungsarchive und Self-Backups während der Aufbewahrungsfrist weiterhin entschlüsselt werden können. Der alte Schlüssel sollte verfügbar bleiben, bis jedes damit erstellte Backup abgelaufen oder ersetzt worden ist.

Eine Rotation hat daher zwei Abschlussbedingungen:

1. aktuelle Secrets wurden erfolgreich neu verschlüsselt;
2. jedes aufbewahrte Backup ist entweder mit einem verfügbaren vorherigen Schlüssel lesbar oder bereits abgelaufen.

Das Ändern eines Schlüssels ist ein Ereignis. Der Abschluss einer Schlüsselrotation ist ein Lebenszyklus.

## Backup vor dem Upgrade des Backup-Managers

Nitrobase verlangt zudem ein Self-Backup, bevor das eigene Panel aktualisiert wird.

Die Upgrade-Sequenz lautet:

```text
wait for active jobs
        ↓
mandatory self-backup
        ↓
pull and start the new panel version
        ↓
health check
   ↙          ↘
healthy      failed
keep it      return to previous image
```

Die Rückkehr zum vorherigen Image macht eine Datenbankmigration nicht zwangsläufig rückgängig. Deshalb bleibt das Self-Backup vor dem Upgrade selbst dann notwendig, wenn ein Rollback des Container-Images möglich ist.

Ein Rollback der Anwendungsversion und eine Datenbankwiederherstellung sind unterschiedliche Werkzeuge. Dasselbe gilt für die Control Plane selbst.

## Ein Backup ist erst verifiziert, wenn die Wiederherstellung geprobt wurde

Ein grünes „Backup abgeschlossen“-Abzeichen beweist lediglich, dass eine Datei geschrieben wurde. Es beweist nicht, dass ich den Schlüssel besitze, von einer neuen Maschine auf das Ziel zugreifen kann, den Übernahmeschritt verstehe oder die Wiederherstellung in vertretbarer Zeit schaffe.

Mein Praxistest sieht so aus:

1. ein manuelles Self-Backup erstellen;
2. das verschlüsselte Archiv herunterladen und seine Prüfsumme notieren;
3. überprüfen, dass der Verschlüsselungsschlüssel außerhalb des Panel-Servers existiert;
4. eine temporäre Nitrobase-Instanz installieren;
5. das Archiv wiederherstellen, ohne die Serverkontrolle zu übernehmen;
6. bestätigen, dass Server, Anwendungen, Domains und Zeitpläne vorhanden sind;
7. die temporäre Recovery-Instanz wieder entfernen.

Der pausierte Zustand macht eine solche Prüfung sicherer, da das wiederhergestellte Panel nicht sofort damit beginnt, auf die produktive Infrastruktur zuzugreifen.

## Welches Problem dieses Feature lösen soll

Self-Hosting bündelt Wissen oft in einer Sammlung von Dateien, Secrets und dem Gedächtnis eines einzelnen Administrators. Ein Management-Panel macht dieses Wissen leichter nutzbar, wird aber selbst zu einem Zustand, der einen eigenen Wiederherstellungspfad benötigt.

Das Nitrobase-Self-Backup soll genau diese Betriebskarte bewahren. Die Prüfsumme erkennt ein beschädigtes oder falsches Archiv. Die Verschlüsselung schützt die gespeicherten Zugangsdaten. Die Anforderung eines separaten Schlüssels verhindert, dass das Archiv zu einem Klartext-Bündel von Infrastruktur-Secrets wird. Und die pausierte Wiederherstellung verhindert, dass zwei Panels dieselben Server verwalten.

Keiner dieser Mechanismen ersetzt eine Wiederherstellungsprobe.

Aber zusammen beantworten sie die Frage, die ich ursprünglich vergessen hatte zu stellen:

> Wenn das Werkzeug verschwindet, das für die Wiederherstellung von allem anderen zuständig ist – wie stelle ich dann das Werkzeug selbst wieder her?

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
