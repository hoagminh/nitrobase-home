---
title: Benutzerdefinierte Docker-Compose-Deployments
description: Multi-Container-Stacks mit Ihrer eigenen docker-compose.yml bereitstellen – mit automatischer Sicherheitsvalidierung, Traefik-Routing und Volume-Backups.
---

Wenn Sie einen Multi-Container-Stack benötigen, der nicht im Marketplace enthalten ist, verwenden Sie die Vorlage **Custom compose** (`source.type = "inline"`).

## So funktioniert Custom Compose

1. Gehen Sie zu **Apps → Neue App → Custom compose**.
2. Fügen Sie den Inhalt Ihrer `docker-compose.yml` sowie optionale `.env`-Variablen ein (verschlüsselt in `apps.custom_spec_encrypted` gespeichert).
3. Wählen Sie aus, zu welchen Diensten und Container-Ports Traefik routen soll, und wählen Sie die benannten Volumes aus, die in Backups einbezogen werden sollen.
4. Der Bereitstellungsassistent analysiert Ihre Compose-Datei in Echtzeit und validiert sie vor der Bereitstellung gegen die **Compose-Sicherheitsrichtlinie** von Nitrobase.
5. Nach der Bereitstellung können Sie Ihre Compose-Datei jederzeit unter **App → Einstellungen** mit einer Diff-Vorschau bearbeiten und **Speichern** oder **Speichern und erneut bereitstellen** wählen.

## Routing- & Sicherheitsregeln

Custom-Compose-Apps durchlaufen exakt dieselbe Rewrite- und Sicherheitspipeline wie Marketplace-Vorlagen (mit leeren `[security]`-Allowlists):

- **Traefik-Routing:** Nitrobase entfernt alle `traefik.*`- oder `com.docker.*`-Labels und generiert eine saubere dynamische Routendatei unter `/etc/nitrobase/traefik/dynamic/app-<key>.yml`. Geroutete Container werden erst nach `docker compose up` über den Containernamen mit `nitrobase-network` verbunden.
- **Veröffentlichte Ports:** Alle `ports:`-Einträge in Ihrer Compose-Datei werden automatisch entfernt; HTTP/HTTPS-Verkehr läuft über Traefik.
- **Neustartrichtlinie:** Dienste ohne explizite `restart:`-Richtlinie erhalten `APP_DEFAULT_RESTART` (standardmäßig `unless-stopped`), damit sie nach einem Host-Neustart wieder anlaufen (während `restart: always` zu `unless-stopped` normalisiert wird, sodass ein manuelles Stoppen bestehen bleibt).
- **Bind-Mounts:** Relative Pfade müssen innerhalb des App-Ordners (`/etc/nitrobase/apps/<folder>`) bleiben. Wenn Ihre Compose-Datei Konfigurationsdateien einhängt, die Ihre App zur Laufzeit selbst erstellt, listen Sie diese im Assistenten unter **Dateien, die die App selbst erstellt** (`dataBinds`) auf, damit Nitrobase ein von Docker erstelltes leeres Verzeichnis nicht als Fehler wegen einer fehlenden Datei behandelt.
- **Backups:** Geplante und manuelle Backups stoppen die App kurzzeitig und archivieren alle ausgewählten benannten Volumes in verschlüsselte `.tar.zst`-Bundles.
