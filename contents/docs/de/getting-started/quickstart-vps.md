---
title: Schnellstart auf einem frischen VPS
description: Nitrobase unter Ubuntu oder Debian mit dem automatisierten Installationsskript oder auf jedem Betriebssystem mit dem Docker-Installer-Image installieren.
---

Nitrobase bietet zwei automatisierte Installationsmethoden, die exakt dasselbe Layout erzeugen (`/opt/nitrobase` mit `.env` und `docker-compose.prod.yml`, Compose-Projekt `nitrobase`, Container `nitrobase_app`), sodass Upgrades im Panel bei beiden identisch funktionieren.

## Option 1: Installationsskript (Ubuntu- oder Debian-VPS)

Verbinden Sie sich mit einem frischen **Ubuntu- oder Debian**-VPS (`amd64` oder `arm64`) und führen Sie folgenden Befehl aus:

```bash
curl -fsSL https://nitrobase.app/install.sh | sudo bash
```

Falls `nitrobase.app` nicht erreichbar ist, verwenden Sie die Kopie im Repository:

```bash
curl -fsSL https://raw.githubusercontent.com/AydenGroup/nitrobase/main/scripts/install.sh | sudo bash
```

Jedes GitHub-Release hängt außerdem seine versionierte `install.sh` an, und jedes laufende Nitrobase-Panel stellt seine eigene Version unter `https://<panel>/api/install.sh` bereit.

## Option 2: Docker-Installer-Image (Jedes Betriebssystem mit Docker)

Führen Sie auf einer beliebigen Maschine mit Docker (`amd64` oder `arm64`) das offizielle Installer-Image aus (`:latest` folgt dem neuesten stabilen Release; verwenden Sie `:beta` für Pre-Releases):

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /opt/nitrobase:/opt/nitrobase \
  ghcr.io/aydengroup/nitrobase-installer:latest
```

:::note[Übereinstimmende Mount-Pfade]
Der Mount des Installationsverzeichnisses (`-v /opt/nitrobase:/opt/nitrobase`) **muss auf beiden Seiten exakt denselben Pfad verwenden**, damit Docker den Compose-Projektordner auf dem Host auflösen kann und Upgrades im Panel ihn später einhängen können. Ändern Sie für einen benutzerdefinierten Ordner beide Seiten und übergeben Sie `--dir`:
`-v /srv/nitrobase:/srv/nitrobase ... --dir /srv/nitrobase`.
:::

Beide Images sind auch auf Docker Hub als `jimmyphong/nitrobase` und `jimmyphong/nitrobase-installer` gespiegelt, während GHCR (`ghcr.io/aydengroup/nitrobase`) die Standardquelle bleibt.

### Docker Desktop (macOS / Windows)

Unter macOS wird `/opt` von Docker Desktop standardmäßig nicht geteilt. Installieren Sie stattdessen unter `$HOME/nitrobase` (unter Windows aus einer WSL-2-Shell ausführen):

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$HOME/nitrobase:$HOME/nitrobase" \
  ghcr.io/aydengroup/nitrobase-installer:latest --dir "$HOME/nitrobase"
```

Beachten Sie, dass der *Localhost*-Server unter Docker Desktop die Linux-VM von Docker und nicht Ihr Host-Betriebssystem ist.

## Was der Installer tut

Der Installer ist **idempotent** – bei erneuter Ausführung bleiben Ihre Geheimnisse und Ihre Datenbank erhalten:

1. **Preflight-Checks:** Prüft Root-Zugriff, Betriebssystem (`ubuntu`/`debian` auf dem Host), CPU, RAM (warnt unter ~1,8 GB), Festplatte (warnt unter 5 GB, stoppt unter 2 GB) und Ports. Installiert Docker CE aus dem offiziellen apt-Repository von Docker, falls es fehlt (fragt zuerst nach, sofern nicht `--yes` übergeben wird).
2. **Geheimnis-Generierung:** Erstellt `/opt/nitrobase/.env` mit den Berechtigungen `0600` und generiert `ENCRYPTION_KEY`, `SESSION_SECRET` sowie `POSTGRES_PASSWORD`.
3. **Einmaliges Setup-Token:** Generiert ein 32-stelliges Hex-`SETUP_TOKEN` und gibt es in Ihrem Terminal aus, damit niemand vor Ihnen ein frisches Panel beanspruchen kann.
4. **Release-Kanal:** Wenn ein Pre-Release installiert wird und `.env` keinen `RELEASE_CHANNEL` enthält, wird `RELEASE_CHANNEL=prerelease` gesetzt, sodass das Panel nachfolgende Pre-Releases anbietet.
5. **Dienste starten:** Lädt `docker-compose.prod.yml` herunter, startet `nitrobase_postgres` und `nitrobase_app`, wartet bis `/api/health` gesund ist (bis zu 300 s) und gibt die nächsten Schritte aus.

## Installer-Optionen

Übergeben Sie Optionen nach `sudo bash -s --` (Skript) oder nach dem Image-Namen (Docker-Installer):

| Option | Beschreibung |
| :--- | :--- |
| `--version <v>` | Bestimmtes Release installieren (z. B. `0.2.0`). Zum Wechseln der Version erneut ausführen. |
| `--dir <path>` | Installationsverzeichnis (Standard `/opt/nitrobase`). |
| `--panel-bind <addr:port>` | Host-Bind-Adresse (Standard `0.0.0.0:3000`; `127.0.0.1:3000`, wenn `--domain` gesetzt ist). |
| `--domain <host>` | Panel über HTTPS via Traefik + Let's Encrypt bereitstellen; setzt `APP_URL` und `TRUST_PROXY=true`. |
| `--repo <owner/name>` | Releases aus einem Fork installieren (Standard `AydenGroup/nitrobase`). Für Gitea/Forgejo zusätzlich `--api-url` und `--raw-url` übergeben. |
| `--image <name>` / `--compose-url <url>` | Panel-Image oder Compose-Datei-URL überschreiben. |
| `--yes` | Vor der Installation von Docker nicht nachfragen. |
| `--skip-resource-check` | RAM- und Festplatten-Mindestanforderungen auf kleinen Testmaschinen umgehen. |
| `--uninstall` | Container stoppen und entfernen, Daten-Volumes und `.env` jedoch behalten. |
| `--uninstall --purge` | Auch Daten-Volumes löschen und den Installationsordner leeren (erfordert die Eingabe von `purge <dir>` oder nicht-interaktiv `-e NITROBASE_PURGE_CONFIRM="purge <dir>"`). |
| `--print-config` / `--help` | Aufgelöste Konfiguration ohne Änderungen ausgeben oder Hilfe anzeigen. |

## Swap auf einem kleinen VPS hinzufügen

Auf einem VPS mit 1–2 GB RAM verhindert das Hinzufügen einer 2-GB-Swap-Datei plötzliche OOM-Container-Kills:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Zugriff auf Ihr Panel

Sobald alles gesund ist, öffnen Sie `http://<server-ip>:3000` (oder tunneln Sie zuerst über SSH: `ssh -L 3000:localhost:3000 root@<server-ip>`) und fahren Sie mit der **Ersteinrichtung** fort.
