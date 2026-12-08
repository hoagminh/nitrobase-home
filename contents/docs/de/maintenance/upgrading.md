---
title: Nitrobase aktualisieren
description: Aktualisieren Sie Nitrobase direkt über das Panel mit automatischem Self-Backup und Health-Check-Rollback oder über die Befehlszeile.
---

Nitrobase prüft alle 6 Stunden (`UPDATE_CHECK_CRON`, Standard `23 */6 * * *`) auf neue Releases unter `RELEASE_REPO` (Standard `AydenGroup/nitrobase`). Setzen Sie `RELEASE_CHANNEL=prerelease`, um Beta-/Vorab-Updates zu erhalten, oder `UPDATE_CHECK_ENABLED=false`, um die Prüfungen zu deaktivieren.

## Option 1: Upgrade im Panel (Empfohlen)

Instanz-Administratoren können direkt unter **Settings → Instance** aktualisieren:

1. **Jobs auslaufen lassen:** Nitrobase wartet, bis keine Jobs mehr laufen, und lehnt neue Jobs ab, bis das Upgrade abgeschlossen ist.
2. **Obligatorisches Self-Backup:** Erstellt vor jeder Änderung ein frisches verschlüsseltes Self-Backup auf Ihrem gewählten Ziel.
3. **Updater-Container:** Lädt das neue Image herunter und startet einen kurzlebigen Updater-Container (`nitrobase-updater` mit `docker:28.5.1-cli`) über den Host-Docker-Socket. Der Updater sichert `.env` nach `.env.before-upgrade`, aktualisiert `NITROBASE_VERSION` und erstellt `nitrobase_app` neu.
4. **Health-Check & Rollback:** Wartet bis zu `UPGRADE_HEALTH_TIMEOUT_SECONDS` (Standard `300s`), bis `/api/health` erfolgreich antwortet. Wenn die neue Version nicht gesund wird, stellt der Updater automatisch die vorherige Version wieder her.

:::caution[Datenbankmigrationen beim Rollback]
Während der Panel-Container bei einem fehlgeschlagenen Health-Check automatisch zurückgerollt wird, werden Datenbankschema-Migrationen nicht automatisch rückgängig gemacht. Wenn eine neuere Version PostgreSQL migriert hat und anschließend fehlgeschlagen ist, stellen Sie das in Schritt 2 erstellte obligatorische Self-Backup wieder her.
:::

## Option 2: Upgrade über die Shell

### Mit dem Docker-Installer

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /opt/nitrobase:/opt/nitrobase \
  ghcr.io/aydengroup/nitrobase-installer:latest --version <version>
```

### Mit dem Installationsskript

```bash
curl -fsSL https://nitrobase.app/install.sh | sudo bash -s -- --version <version>
```

### Manuelles Docker Compose

Laden Sie in Ihrem Installationsverzeichnis die `docker-compose.prod.yml` des neuen Releases herunter, aktualisieren Sie `NITROBASE_VERSION` in `.env` und führen Sie aus:

```bash
docker compose -f docker-compose.prod.yml up -d
```
