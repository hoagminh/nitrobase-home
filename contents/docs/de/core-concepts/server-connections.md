---
title: "Serververbindungen (SSH & Localhost)"
description: Wie Nitrobase sich über SSH2 mit Remote-VPS-Knoten verbindet und den lokalen Host über nsenter verwaltet.
---

Nitrobase unterstützt zwei Serververbindungsmodi – beide führen exakt dieselben Docker-, Traefik-, Backup- und Monitoring-Befehle über eine einheitliche Executor-Schicht aus.

## 1. Remote-Server (SSH2)

Remote-Linux-Server werden über **SSH2** (`ssh2`-Bibliothek) verwaltet:

- **Authentifizierung:** Privater SSH-Schlüssel (Ed25519 oder RSA, in Nitrobase generiert oder unter **Einstellungen → SSH-Schlüssel** importiert) oder Passwort-Authentifizierung. Alle privaten Schlüssel, Passphrasen und Passwörter werden at Rest mit AES-256-GCM (Format v3) verschlüsselt.
- **Host-Key-Überprüfung:** Nitrobase prüft den SSH-Host-Key-Fingerabdruck des Servers (TOFU – Trust On First Use – mit expliziter Bestätigung bei Änderungen), um vor MITM-Angriffen zu schützen.
- **Timeouts & Keepalive:** Konfigurierbar über `SSH_READY_TIMEOUT_MS` (Standard `10s`), `SSH_KEEPALIVE_MS` (`10s`), `COMMAND_TIMEOUT_MS` (`10m`) und `TERMINAL_IDLE_TIMEOUT_MS` (`30m`).
- **Kein residenter Agent:** Nitrobase führt Befehle aus, streamt Logs, erfasst Metriken und überträgt Dateien über SSH/SFTP, ohne einen Hintergrund-Daemon auf Ihrem VPS zu installieren.

## 2. Localhost-Server (Host-Modus)

Jede frische Nitrobase-Installation legt automatisch einen **Localhost**-Servereintrag an, der die Maschine repräsentiert, auf der das Panel selbst läuft.

- In `docker-compose.prod.yml` läuft `nitrobase_app` mit `privileged: true` und `pid: host`.
- Gesteuert durch `LOCAL_EXEC_MODE` (Standard `auto`):
  - `auto`: Erkennt, ob Nitrobase in einem Container läuft (`/.dockerenv`, `/run/.containerenv` oder cgroup-Mountinfo), und nutzt `nsenter` in die Namespaces von PID 1, um das Host-OS und den Docker-Daemon direkt zu verwalten – kein SSH-Loopback erforderlich.
  - `container`: Verwendet immer `nsenter`.
  - `host`: Führt Befehle direkt auf dem Host aus (wird verwendet, wenn Nitrobase außerhalb von Docker läuft, z. B. in der Entwicklung).

:::note[Docker Desktop unter macOS / Windows]
Wenn Sie Nitrobase unter Docker Desktop ausführen, bezieht sich der *Localhost*-Server auf die interne Linux-VM von Docker und nicht auf Ihr macOS- oder Windows-Host-OS.
:::
