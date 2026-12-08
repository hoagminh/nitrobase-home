---
title: "Server verwalten & Bootstrap"
description: "Remote-VPS-Nodes oder Localhost hinzufügen, geführter Bootstrap mit Änderungsvorschau, Eigentumsmarkierungen und Ressourcenlimits."
---

Nitrobase kann sowohl den Rechner verwalten, auf dem es selbst läuft (*Localhost*), als auch eine beliebige Anzahl von Remote-Servern mit **Ubuntu oder Debian** über SSH.

## Einen Remote-Server hinzufügen

1. Navigieren Sie zu **Servers → Add Server**.
2. Geben Sie die Serverdetails ein:
   - **Host IP / Hostname**
   - **SSH Port** (Standard `22`)
   - **Username** (Standard `root`)
   - **Authentication:** Wählen Sie einen SSH-Schlüssel (verwaltet unter **Settings → SSH keys**) oder Passwort-Authentifizierung.
3. Testen Sie die Verbindung, um die SSH-Erreichbarkeit und den Host-Key-Fingerprint zu überprüfen.

## Geführter Server-Bootstrap

Bevor Änderungen am Server vorgenommen werden, inspiziert **Bootstrap** den Host und zeigt eine explizite Vorschau aller geplanten Änderungen:

- **OS & Pakete:** Überprüft Ubuntu oder Debian (`/etc/os-release`) und installiert fehlende Basis-Tools (`ca-certificates`, `curl`, `wget`, `git`, `jq`, `openssl`).
- **Docker Engine:** Installiert bei Bedarf `docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin` und `docker-compose-plugin` aus dem offiziellen apt-Repository von Docker und aktiviert den Dienst `docker`.
- **Verzeichnisstruktur:** Erstellt `/etc/nitrobase` (`apps/`, `traefik/dynamic/`, `traefik/acme/`, `logs/` usw.).
- **Gemeinsames Proxy-Netzwerk:** Erstellt das Docker-Bridge-Netzwerk `nitrobase-network`.
- **Traefik v3:** Startet den Container `nitrobase-traefik` (standardmäßig `traefik:v3.6.25`) mit dynamischem Datei-Routing und Unterstützung für Let's Encrypt ACME.
- **Firewall- & Port-Prüfungen:** Prüft, ob die Ports `80` und `443` erreichbar bzw. verfügbar sind (oder überspringt öffentliche Port-Prüfungen, wenn der Server nur für Cloudflare Tunnel konfiguriert ist).
- **Eigentumsmarkierung:** Versieht den Traefik-Container mit dem Label `nitrobase.instance=<instanceId>`, damit niemals zwei Nitrobase-Panels versehentlich denselben Server verwalten und miteinander in Konflikt geraten.

## Server-Ressourcenlimits

Unter **Server → Settings → Resource limits** können Administratoren Speicher- und CPU-Limits für jeden auf diesem Server bereitgestellten Dienst vorschreiben. Während des App-Preflight-Checks warnt Nitrobase, wenn die Summe der konfigurierten Speicher- oder CPU-Limits über alle Apps hinweg `RESOURCE_OVERCOMMIT_PERCENT` (Standard `100%`) der Server-Hardware überschreiten würde.
