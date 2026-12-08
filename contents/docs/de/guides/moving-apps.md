---
title: Apps zwischen Servern umziehen
description: Live-Apps und eigenständige Datenbanken mit automatischer Verifizierung und Rollback zwischen verwalteten Servern migrieren.
---

Sie müssen auf einen größeren VPS upgraden, in eine andere Region umziehen oder den Hosting-Anbieter wechseln? Nitrobase kann jede deployte App oder eigenständige Datenbank zwischen Servern umziehen (`app.move`-Berechtigung) – mit automatischem Rollback, falls etwas fehlschlägt.

## So funktioniert der Umzug einer App

Öffnen Sie **App → Einstellungen → Auf einen anderen Server umziehen**, wählen Sie den bereiten Zielserver (sowie bei Bedarf ein Off-Site-Speicherziel zur Übertragung des Backup-Archivs) und starten Sie den Umzugs-Job:

1. **Pre-Flight & Backup:** Nitrobase prüft, ob der Zielserver bereit ist, und erstellt auf dem Quellserver ein vollständiges, konsistentes Backup der App (Datenbank-Dump + Volumes + verschlüsselte `.env` + gepinnter Commit/Version).
2. **Wiederherstellung auf dem Ziel:** Stellt die App auf dem Zielserver mit derselben **App-ID, denselben Daten und denselben Umgebungsvariablen** wieder her.
3. **Health-Verifizierung:** Startet die Container auf dem Zielserver und wartet, bis alle Health- und Stabilitätsprüfungen bestanden sind.
4. **Cutover & Bereinigung:** Erst nachdem die Zielinstanz als gesund bestätigt wurde, entfernt Nitrobase die alte Kopie vom Quellserver.

## Ausfallsicherheit

Wenn ein Schritt vor dem Cutover fehlschlägt, löscht Nitrobase die unvollständige Kopie auf dem Zielserver und startet die ursprüngliche App auf dem Quellserver unverändert neu.

## Domains & DNS nach dem Umzug

- **Kostenlose `*.sslip.io`-Domains:** Werden automatisch aktualisiert, um auf die IP-Adresse des Zielservers zu zeigen.
- **Benutzerdefinierte Domains:** Das Protokoll des Umzugs-Jobs listet die genauen DNS-Einträge (A/CNAME) auf, die Sie bei Ihrem DNS-Anbieter aktualisieren müssen, um auf die IP des neuen Servers zu verweisen.
