---
title: Architekturübersicht
description: Überblick über die Nitrobase-Control-Plane, das Layout verwalteter Server und die Architektur von Hintergrund-Jobs.
---

Nitrobase läuft als Single-Instance-Control-Plane (ein App-Container + ein PostgreSQL-16-Container), die einen oder mehrere Linux-Server über SSH oder lokale Host-Ausführung verwaltet – ganz ohne residente Agents oder Kubernetes auf Ihren Servern zu installieren.

## High-Level-Topologie

```mermaid
flowchart LR
  you([Sie / KI-Agent]) -->|HTTPS / REST / MCP| panel["Nitrobase Panel<br/>TanStack Start + Bun + Postgres 16"]
  panel -->|SSH2 / Lokales nsenter| s1["Server A<br/>Docker + Traefik v3"]
  panel -->|SSH2 / Lokales nsenter| s2["Server B<br/>Docker + Traefik v3"]
  s1 --> a1["Supabase / Appwrite / PocketBase"]
  s2 --> a2["Eigenständige DBs / Git-Apps / Custom Compose"]
  panel -->|rclone Backups| dest[("S3 / R2 / B2 / Lokal")]
```

## Control Plane

- **Single-Instance-Design:** Betreiben Sie **eine** Nitrobase-Panel-Instanz pro Datenbank. Job-Warteschlangen, server- und app-bezogene Sperren, Cron-Scheduler (Backups, Monitoring, Update-Prüfungen, geplante Aufgaben) sowie SSE/WebSocket-Streams laufen im selben Prozess – für vorhersagbaren Speicherverbrauch (~300 MB RAM) und ohne Overhead durch externe Broker.
- **Datenbank:** Gebündeltes `postgres:16-alpine` (niemals im Host-Netzwerk veröffentlicht), auf das über Drizzle ORM zugegriffen wird.
- **Secrets at Rest:** Alle sensiblen Werte (SSH-Schlüssel, App-Umgebungsvariablen, Datenbankpasswörter, Zugangsdaten für Backup-Ziele, Benachrichtigungs-Secrets) werden mit `ENCRYPTION_KEY` mittels AES-256-GCM + HKDF-SHA256 (Format v3) verschlüsselt.

## Layout verwalteter Server

Jeder verwaltete Server betreibt die Standard-Docker-Engine und einen **Traefik v3** Reverse Proxy (`nitrobase-traefik`). Nitrobase speichert alle verwalteten Zustände unter `NITROBASE_ROOT` (Standard `/etc/nitrobase`):

```text
/etc/nitrobase/
  apps/<folder>/                  # Gerenderte docker-compose.yml, .env (0600), service-env/, App-Daten
  traefik/
    traefik.yml                   # Statische Traefik-v3-Konfiguration
    dynamic/
      middlewares.yml             # Gemeinsame Sicherheits-Header & Middlewares
      app-<key>.yml               # Flache Routing-Dateien pro App
    acme/acme.json                # Let's-Encrypt-Zertifikate
  tunnel/cloudflared.env          # Cloudflare-Tunnel-Token (0600), falls aktiviert
  backup-work/                    # Ephemerer Staging-Bereich (wird nach Jobs bereinigt)
  git-inspect/                    # Ephemere Shallow-Clones während der Git-Wizard-Prüfung
```

## Netzwerkisolation

- **Privates Netzwerk pro App:** Die Compose-Services jeder App kommunizieren über ihr eigenes privates Standard-Docker-Netzwerk.
- **Gemeinsames Proxy-Netzwerk (`nitrobase-network`):** Compose-Dateien dürfen `nitrobase-network` niemals direkt deklarieren. Stattdessen hängt Nitrobase nach `up`/`start` nur geroutete Container (`nitrobase.routed=true`) ausschließlich über den **Containernamen** ein (kein Service-Name-Alias), wodurch verhindert wird, dass zwei Apps mit einem `kong`- oder `web`-Service kollidieren.
- **Datenbank-Netzwerke pro Verknüpfung (`nitrobase-link-<id>`):** Beim Verknüpfen einer App mit einer eigenständigen Datenbank werden nur die verknüpften Container in ein dediziertes Bridge-Netzwerk eingebunden.
- **Isoliertes Tunnel-Netzwerk (`nitrobase-tunnel`):** Wenn Cloudflare Tunnel aktiviert ist, bindet Traefik seinen privaten Tunnel-Entrypoint (`:8081`) an ein dediziertes Subnetz (`172.31.254.0/29`), das nur für `nitrobase-cloudflared` erreichbar ist – niemals für App-Container oder das öffentliche Internet.
- **Panel-Netzwerk (`nitrobase-panel`):** Wenn das Panel selbst über Traefik bereitgestellt wird, erreicht Traefik `nitrobase_app:3000` über ein dediziertes privates Netzwerk.

## Jobs & Sperren

Deployments, Backups, Wiederherstellungen, Updates, Verschiebungen und Server-Bootstraps laufen als nachverfolgte **Jobs** mit Live-Log-Streaming (SSE), server- und app-bezogenen Sperren sowie sauberer Wiederherstellung beim Start, falls das Panel mitten im Job neu startet.
