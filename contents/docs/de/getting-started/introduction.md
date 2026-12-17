---
title: Einführung in Nitrobase
description: Überblick über Nitrobase, Kernfunktionen, Lizenz und Hardware-Anforderungen.
---

**Nitrobase** ist ein selbst gehostetes Platform-as-a-Service (PaaS)- und Backend-as-a-Service (BaaS)-Control-Panel für Entwickler und Teams, die Click-to-Deploy-Komfort auf ihren eigenen Servern wünschen – ohne Kubernetes-Komplexität oder Vendor Lock-in.

Verbinden Sie einen beliebigen Ubuntu- oder Debian-VPS über SSH – oder verwalten Sie die Maschine, auf der Nitrobase läuft (*Localhost*) – und lassen Sie Nitrobase Docker und Traefik v3 einrichten. Von dort aus deployen Sie **Supabase**, **Appwrite**, **PocketBase**, **eigenständige Datenbanken** (PostgreSQL, MySQL, MariaDB, MongoDB, Valkey), **n8n**, **Plausible**, **Umami**, **RustFS**, benutzerdefinierte `docker-compose.yml`-Stacks oder Ihre eigenen **Git-Repositories** – mit integriertem HTTPS, Backups, Monitoring, Updates und MCP-Unterstützung für KI-Agenten.

## Wichtige Highlights

- **Bringen Sie jeden VPS mit:** Fügen Sie Remote-Server über SSH hinzu oder richten Sie *Localhost* ein. Ein geführter Bootstrap zeigt jede Änderung vorab an, bevor der Host berührt wird, und Ownership-Marker verhindern, dass zwei Panels auf demselben Server kollidieren.
- **Backends, nicht nur Container:** Erstklassige Vorlagen für Supabase, Appwrite und PocketBase mit generierten Geheimnissen, Zugangsdaten-Panels und App-bewussten Datenbank- und Volume-Backups.
- **Standardmäßig sicher:** Jede Compose-Datei – ob aus einer Marketplace-Vorlage oder Ihrem eigenen benutzerdefinierten Compose – durchläuft dieselbe Sicherheitsrichtlinie (keine Host-Mounts außerhalb des App-Ordners, keine privilegierten Container, keine reservierten Labels oder geteilten Netzwerke).
- **Betrieb inklusive:** Automatisierte Backups auf S3, Cloudflare R2, Backblaze B2 oder einen lokalen Serverordner mit automatisierten Restore Drills und verifizierten Wiederherstellungen; Live-Server-/Container-Monitoring und Alerts; Ein-Klick-Updates mit automatischem Rollback; Umzug von Apps zwischen Servern; ein Web-Terminal und Datenbank-Konsolen.
- **Automatisierung & KI-Agenten:** Team-bezogene REST-API (`/api/v1`) mit OpenAPI 3.1 und ein zustandsloser **MCP-Server** (`/api/mcp`), damit KI-Agenten wie Claude Code und Cursor Ihre Infrastruktur sicher inspizieren und bedienen können.

## Systemanforderungen

Das Nitrobase-Panel und seine PostgreSQL-Datenbank benötigen etwa **300 MB RAM und 1 GB Festplattenspeicher**. Die verbleibende Kapazität steht für die von Ihnen deployten Apps zur Verfügung (ein vollständiger Supabase-Stack benötigt beispielsweise typischerweise 1–1,5 GB RAM).

- **Betriebssystem:** Ubuntu oder Debian (`amd64` oder `arm64`) für den Host-Bootstrap und das VPS-Installationsskript. Jedes Betriebssystem mit Docker funktioniert mit dem Docker-Installer-Image.
- **RAM:** **2 GB empfohlen** (der Installer warnt unter ~1,8 GB und fährt fort). Auf kleinen VPS-Instanzen verhindert eine 2-GB-Swap-Datei OOM-Kills bei Builds oder Lastspitzen.
- **Festplatte:** **5 GB frei empfohlen** (der Installer warnt unter 5 GB und bricht unter 2 GB ab). Verwenden Sie `--skip-resource-check` auf kleinen Testmaschinen, wenn Sie wissen, was passt.
- **Eine Installation pro Maschine:** Die Container (`nitrobase_app`, `nitrobase_postgres`) und Volumes (`nitrobase_postgres_data`, `nitrobase_data`) verwenden feste Namen. Der Installer weigert sich, eine zweite Installation auf demselben Host zu starten.
- **Ports (Standardmodus):**
  - `22` (SSH)
  - `80` & `443` (HTTP/HTTPS über Traefik v3)
  - `3000` (Nitrobase-Web-Panel; nach Einrichtung von HTTPS an `127.0.0.1:3000` binden)

:::tip[Vorteil von Tunnel-Only]
Wenn Sie Apps über **Cloudflare Tunnel** im Modus **Tunnel only** veröffentlichen, können die Ports `80` und `443` in Ihrer Server-Firewall vollständig geschlossen bleiben.
:::

## Lizenz

Nitrobase ist **Fair Source** und wird unter der **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)** veröffentlicht. Sie dürfen Nitrobase für jeden Zweck verwenden, kopieren, modifizieren und selbst hosten – einschließlich innerhalb Ihres Unternehmens und für Kunden –, außer um ein konkurrierendes Produkt oder einen konkurrierenden Dienst anzubieten. Jede Version wird zwei Jahre nach Veröffentlichung automatisch in die **Apache License 2.0** umgewandelt.
