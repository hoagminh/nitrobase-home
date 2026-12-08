---
title: Ersteinrichtung & Administrator-Erstellung
description: Beanspruchen des Instanz-Administrator-Kontos oder Wiederherstellen aus einer bestehenden Selbstsicherung beim ersten Start.
---

Wenn Sie eine frische Nitrobase-Installation unter `http://<server-ip>:3000` öffnen (empfohlen über einen SSH-Tunnel wie `ssh -L 3000:localhost:3000 root@<server-ip>`, bevor HTTPS konfiguriert ist), begrüßt Sie die Seite **Ersteinrichtung**.

## Einmaliges Setup-Token

Um zu verhindern, dass jemand, der ein frisches Panel im Internet erreicht, es vor Ihnen beansprucht, erfordert Nitrobase immer ein einmaliges **Setup-Token**, bis das erste Konto existiert:

- **Mit dem Skript oder Docker-Installer installiert:** Der Installer hat ein 32-stelliges `SETUP_TOKEN` generiert, in `.env` gespeichert und in Ihrem Terminal ausgegeben.
- **Manuelle Compose-Installation ohne `SETUP_TOKEN`:** Nitrobase generiert beim Start automatisch ein einmaliges Token und protokolliert es, bis das erste Konto erstellt wurde:
  ```bash
  docker compose logs app | grep "Setup token"
  ```

## Option A: Instanz-Administrator erstellen

1. Öffnen Sie `http://<server-ip>:3000` (oder `http://localhost:3000` über einen SSH-Tunnel).
2. Geben Sie Ihr **Setup-Token** ein.
3. Geben Sie Ihre Administrator-E-Mail-Adresse und Ihr Passwort (**mindestens 8 Zeichen**) ein.
4. Senden Sie das Formular ab, um das erste Konto zu erstellen. Dieses Konto wird zum **Instanz-Administrator** und zum **Eigentümer** des ersten Teams.

## Option B: Aus einer Selbstsicherung wiederherstellen

Wenn Sie eine bestehende Nitrobase-Installation auf einen neuen Server umziehen:

1. Wählen Sie auf dem Bildschirm für die Ersteinrichtung **Aus einem Backup wiederherstellen**.
2. Geben Sie das **Setup-Token** ein.
3. Laden Sie das verschlüsselte Selbstsicherungsarchiv hoch (`nitrobase/<date>-<id>.tar.gz.enc`, standardmäßig bis zu 256 MB).
4. Geben Sie die **SHA-256-Prüfsumme** (angezeigt unter **Daten → Backups**) und den **alten `ENCRYPTION_KEY`** vom vorherigen Server ein.
5. Nitrobase überprüft die Prüfsumme, entschlüsselt das Archiv, lädt den Dump als unprivilegierte PostgreSQL-Rolle (`nitrobase_restore`), führt eventuelle Migrationen für die aktuelle Version aus und verschlüsselt Geheimnisse für den `ENCRYPTION_KEY` des neuen Servers neu.
6. Das wiederhergestellte Panel startet im Zustand **Pausiert** (Split-Brain-Schutz), bis ein Instanz-Administrator die Übernahme bestätigt.

## Checkliste nach der Einrichtung

Nach der Anmeldung führt Sie die Checkliste **Erste Schritte** im Dashboard durch folgende Punkte:

1. **Server vorbereiten:** *Localhost* einrichten (Bootstrap) oder einen Remote-VPS über SSH hinzufügen.
2. **Erste App deployen:** Wählen Sie eine Marketplace-Vorlage, eine eigenständige Datenbank, ein Git-Repository oder eine benutzerdefinierte Compose-Datei (eine kostenlose `*.sslip.io`-Domain mit HTTPS wird für geroutete Apps automatisch bereitgestellt).
3. **Off-Site-Backup-Ziel hinzufügen:** Konfigurieren Sie S3, Cloudflare R2 oder Backblaze B2 unter **Daten → Ziele** und verknüpfen Sie einen Backup-Zeitplan.
4. **Panel absichern:** Konfigurieren Sie eine Panel-Domain mit HTTPS unter **Einstellungen → Instanz**, aktivieren Sie die **Zwei-Faktor-Authentifizierung (2FA)** und richten Sie Benachrichtigungskanäle ein.
