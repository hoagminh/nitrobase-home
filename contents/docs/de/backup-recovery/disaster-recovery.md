---
title: "Disaster Recovery & Split-Brain-Schutz"
description: "Wiederherstellung von Nitrobase auf einem neuen Server aus einem Self-Backup (im Panel oder per CLI) und Funktionsweise des Split-Brain-Schutzes."
---

Wenn der Server ausfällt, auf dem das Nitrobase-Panel läuft, oder Sie das Panel auf einen neuen Rechner migrieren müssen, können Sie Ihre gesamte Control Plane aus einem **Self-Backup** (`nitrobase/<date>-<id>.tar.gz.enc`) sowie Ihrem alten `ENCRYPTION_KEY` wiederherstellen.

## Option 1: Wiederherstellung über das Panel (Empfohlen)

1. Installieren Sie eine frische Nitrobase-Instanz auf dem neuen Rechner (über das Installationsskript, den Docker-Installer oder manuelles Compose).
2. Öffnen Sie die Seite **First-Run Setup** des Panels und wählen Sie **Restore from a backup**.
3. Geben Sie das **Setup Token** der neuen Instanz ein, laden Sie `nitrobase/<date>-<id>.tar.gz.enc` hoch und geben Sie sowohl die **SHA-256-Prüfsumme** (angezeigt unter **Data → Backups**) als auch den **alten `ENCRYPTION_KEY`** ein.
4. Nitrobase überprüft die Prüfsumme, entschlüsselt das Archiv (mit Schutzlimits gegen Dekompressionsbomben von `2 GB` entpackt / `256 MB` Upload), lädt `nitrobase.sql` mithilfe einer unprivilegierten PostgreSQL-Rolle (`nitrobase_restore`, die `COPY ... PROGRAM` oder Superuser-Anweisungen blockiert), führt eventuelle Migrationen für die neue Version aus und verschlüsselt alle gespeicherten Secrets mit dem `ENCRYPTION_KEY` des neuen Servers neu.

## Option 2: Manuelle CLI-Wiederherstellung

Wenn Sie die Wiederherstellung lieber manuell auf einer frischen Installation vornehmen möchten, die mit **demselben** `ENCRYPTION_KEY` und `SESSION_SECRET` konfiguriert ist:

```bash
# 1. Integrität anhand der in Data → Backups gespeicherten Prüfsumme verifizieren
sha256sum backup.tar.gz.enc

# 2. Entschlüsseln und entpacken
export ENCRYPTION_KEY='<your-old-encryption-key>'
openssl enc -d -aes-256-cbc -pbkdf2 -md sha256 -iter 200000 \
  -pass env:ENCRYPTION_KEY -in backup.tar.gz.enc | tar -xzf -

# 3. PostgreSQL starten und den Dump laden
docker compose -f docker-compose.prod.yml up -d postgres
docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -U nitrobase -d nitrobase < nitrobase-backup/nitrobase.sql

# 4. Das Panel starten
docker compose -f docker-compose.prod.yml up -d
```

## Split-Brain-Schutz

Jede Nitrobase-Datenbank speichert eine `instance_id`, die mit einer Marker-Datei auf dem Daten-Volume des Panels abgeglichen wird (`INSTANCE_MARKER_FILE`, Standard `.data/instance-id`, überschreibbar mit `INSTANCE_ID`).

Wenn eine Datenbank auf einem neuen Rechner wiederhergestellt wird, stimmt der Marker nicht überein, sodass das Panel im Zustand **Paused** startet:

- Es laufen keine Hintergrundjobs, geplanten Backups, App-Updates oder Überwachungsschleifen.
- Verwaltete Server werden nicht angetastet, solange das alte Panel möglicherweise noch läuft.

**Stoppen Sie zuerst die alte Nitrobase-Installation dauerhaft**, melden Sie sich dann als Instanz-Administrator an und klicken Sie auf **"This database was moved — resume here"**, um die Eigentümerschaft zu übernehmen.
