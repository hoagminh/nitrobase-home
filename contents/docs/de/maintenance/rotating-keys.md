---
title: ENCRYPTION_KEY rotieren
description: Alle gespeicherten Zugangsdaten und Secrets in PostgreSQL sicher mit einem neuen Master-ENCRYPTION_KEY neu verschlüsseln.
---

Da jedes in Nitrobase gespeicherte Secret (SSH-Schlüssel, Server-Passwörter, App-Umgebungsvariablen, Datenbank-Zugangsdaten, Backup-Zielschlüssel, Cloud-Sync-Tokens und Benachrichtigungs-Secrets) mit `ENCRYPTION_KEY` verschlüsselt wird, würde eine direkte Änderung der `.env` ohne Migration der Datenbank dazu führen, dass gespeicherte Secrets nicht mehr lesbar sind.

Verwenden Sie das mitgelieferte Skript `scripts/rotate-encryption-key.ts`, um alle Datenbank-Secrets atomar neu zu verschlüsseln.

## Rotationsverfahren

1. **Neuen 32-Byte-Schlüssel generieren** (speichern Sie ihn in Ihrem Passwort-Manager):
   ```bash
   openssl rand -hex 32
   ```

2. **Panel-Container stoppen**, damit während der Rotation keine Schreibvorgänge stattfinden:
   ```bash
   cd /opt/nitrobase
   docker compose -f docker-compose.prod.yml stop app
   ```

3. **Schlüsselrotations-Skript ausführen**, wobei `OLD_ENCRYPTION_KEY` auf Ihren aktuellen Schlüssel und `ENCRYPTION_KEY` auf den neuen Schlüssel gesetzt ist:
   ```bash
   docker compose -f docker-compose.prod.yml run --rm \
     -e OLD_ENCRYPTION_KEY='<current-key>' \
     -e ENCRYPTION_KEY='<new-key>' \
     app bun scripts/rotate-encryption-key.ts
   ```

4. **`.env` aktualisieren:**
   - Ersetzen Sie `ENCRYPTION_KEY` durch den neuen Schlüssel.
   - Fügen Sie den alten Schlüssel zu `ENCRYPTION_KEY_PREVIOUS` hinzu (kommagetrennt, neuester zuerst), damit App-Backups (`env.enc`), die vor der Rotation erstellt wurden, weiterhin entschlüsselt und wiederhergestellt werden können, bis sie ablaufen:
     ```bash
     ENCRYPTION_KEY="<new-key>"
     ENCRYPTION_KEY_PREVIOUS="<current-key>"
     ```

5. **Panel wieder starten:**
   ```bash
   docker compose -f docker-compose.prod.yml up -d app
   ```

:::note[Ältere Self-Backups]
Self-Backup-Archive (`.tar.gz.enc`), die vor der Rotation erstellt wurden, bleiben mit dem alten Schlüssel verschlüsselt. Wenn Sie ein älteres Self-Backup manuell mit `openssl` oder über First-Run Restore entschlüsseln, geben Sie den Schlüssel an, der zum Zeitpunkt der Erstellung dieses Backups aktiv war.
:::
