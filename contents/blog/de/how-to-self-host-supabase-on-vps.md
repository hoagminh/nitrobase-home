---
title: "Supabase auf jedem VPS in 5 Minuten selbst hosten (Produktions-Guide)"
description: "Kompletter Produktions-Guide zum Self-Hosting von Supabase auf Ubuntu- oder Debian-VPS (Hetzner, DigitalOcean, Vultr) mit automatischem Docker, Traefik v3 HTTPS, ES256-Secrets und verifizierten Backups mit Nitrobase."
publishedAt: "2026-12-19"
updatedAt: "2026-12-20"
author: "nitrobase"
category: "tutorial"
tags:
  - "supabase"
  - "self-hosting"
  - "vps"
  - "docker"
  - "traefik"
  - "postgresql"
coverImage: "/uploads/nitrobase-self-host-supabase-vps-2026-12-19.png"
featured: false
draft: false
---

**TL;DR:** Um Supabase produktiv auf einem Ubuntu- oder Debian-VPS ohne manuelles Bearbeiten von `.env`-Dateien oder Traefik-SSL-Debugging selbst zu hosten, installiere [Nitrobase](/de/docs/getting-started/quickstart-vps), verbinde deinen Server per SSH und deploye ein offizielles monatliches Supabase-Release (`v1.YY.MM`) mit einem Klick. Nitrobase richtet Docker CE, Traefik v3 HTTPS (oder Cloudflare Tunnel), kryptografische ES256/HS256-API-Keys, verschlüsselte S3/R2/B2-Backups und isolierte Restore Drills ein.

Self-Hosting von Supabase bietet volle Datensouveränität, planbare VPS-Fixkosten und direkte Kontrolle über PostgreSQL-Erweiterungen und Ressourcen. Das Klonen von `supabase/supabase` und `docker compose up -d` reicht für Produktion nicht aus: Demo-Secrets müssen ersetzt, TLS-Zertifikate erneuert, monatliche Releases stabil aktualisiert und Backups verlässlich getestet werden.

Unten findest du die VPS-Dimensionierung, die betrieblichen Unterschiede zu rohem Docker Compose und das Setup für Hetzner, DigitalOcean, Vultr, Linode oder jeden Linux-Server.

## VPS-Anforderungen für selbst gehostetes Supabase

Ein vollständiger Supabase-Stack betreibt PostgreSQL (inkl. `pgvector`), Supavisor, Kong API Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions und Supabase Studio. Im Leerlauf benötigt der Stack etwa 1,0–1,5 GB RAM.

| Workload-Stufe | Mindestanforderung | Empfohlene Ausstattung | Typische VPS-Kosten | Ideal für |
| --- | --- | --- | --- | --- |
| **Dev & Staging** | 2 vCPU, 2 GB RAM (+2 GB Swap), 40 GB SSD | 2 vCPU, 4 GB RAM, 40 GB NVMe | $4–$12 / Monat | Nebenprojekte, Staging, Tests |
| **Production SaaS** | 2 vCPU, 4 GB RAM, 80 GB NVMe | 4 vCPU, 8 GB RAM, 160 GB NVMe | $12–$28 / Monat | Produktive Web-/Mobile-Apps, aktives Auth & Storage |
| **Heavy Postgres / pgvector** | 4 vCPU, 8 GB RAM, 160 GB NVMe | 8 vCPU, 16 GB RAM, 320 GB NVMe | $28–$60 / Monat | Vektorsuche, hohe Realtime-Last, Analytics |

:::tip[Unterstützte Betriebssysteme]
Verwende ein sauberes Ubuntu 22.04 / 24.04 LTS oder Debian 12 mit Root- oder `sudo`-SSH-Zugang. Aktiviere auf 2-GB-RAM-Instanzen immer 2 GB Swap für Image-Pulls und `pg_dumpall`-Spitzen.
:::

## Manuelles Docker Compose vs. Self-Hosting mit Nitrobase

| Betriebsbereich | Manuelles `docker compose` | Nitrobase Self-Hosted Control Panel |
| --- | --- | --- |
| **Secrets & API-Keys** | Demo-Keys aus `.env.example` bleiben leicht aktiv | Jedes Secret wird kryptografisch generiert und per AES-256-GCM verschlüsselt gespeichert |
| **Supabase `v1.26.04+` ES256 Keys** | Manuelle JWKS- und `overlay-api-keys.yml`-Pflege | Erzeugt automatisch `sb_publishable_...`, `sb_secret_...` und ES256 `JWT_KEYS` |
| **HTTPS & Reverse Proxy** | Manuelle Nginx/Caddy/Traefik-Konfiguration | Automatisches Traefik v3 Let's Encrypt SSL oder [Cloudflare Tunnel](/de/docs/server-networking/cloudflare-tunnel) ohne offene Ports |
| **Datenbank- & Storage-Backups** | Fehleranfällige `pg_dump`-Cronjobs ohne Roles/Vault | Konsistentes `pg_dumpall` + Storage als `.tar.zst` in S3, Cloudflare R2 oder Backblaze B2 |
| **Backup-Verifizierung** | Selten getestet, bis ein Ausfall eintritt | Automatisierte [Restore Drills](/de/docs/backup-recovery/restore-drills) in isolierten Containern |
| **Supabase-Cloud-Migration** | Manueller Dump, Schema-Diff und Storage-Sync | Integrierter [Supabase Cloud Sync](/de/docs/guides/supabase-cloud-sync) |

## Schritt 1: Nitrobase auf deinem VPS installieren

Verbinde dich per SSH mit deinem Ubuntu- oder Debian-Server, lade das offizielle Installationsskript herunter und prüfe es vor der Ausführung (oder sieh den Quellcode in [scripts/install.sh auf GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh) ein):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

Das Skript prüft Voraussetzungen, installiert bei Bedarf Docker, generiert einen `ENCRYPTION_KEY` und startet das Nitrobase Control Panel. Öffne anschließend die im Terminal angezeigte Dashboard-URL und erstelle dein Admin-Konto.

Wenn du kein Host-Shell-Skript ausführen möchtest, nutze das offizielle Docker-Installer-Image (`ghcr.io/aydengroup/nitrobase-installer:latest`) oder die manuelle Einrichtung in der [Quickstart-on-VPS-Dokumentation](/de/docs/getting-started/quickstart-vps).

## Schritt 2: Zielserver verbinden & bootstrappen

Du kannst Supabase auf demselben VPS oder auf entfernten SSH-Servern ausrollen:

1. Öffne **Servers -> Add Server** im Nitrobase-Dashboard.
2. Gib IP-Adresse, SSH-Port und SSH-Key ein (Host-Key-Prüfung per SSH2 TOFU Fingerprint).
3. Klicke auf **Bootstrap Server**, um Docker CE, isolierte Netzwerke unter `/etc/nitrobase/apps` und Traefik v3 mit Let's Encrypt HTTPS einzurichten.

:::note[Keine öffentlichen Ports öffnen?]
Wenn dein VPS hinter einer strikten Firewall liegt, aktiviere beim Server-Setup den **Tunnel-Only-Modus** mit [Cloudflare Tunnel](/de/docs/server-networking/cloudflare-tunnel).
:::

## Schritt 3: Den kompletten Supabase-Stack mit einem Klick deployen

1. Navigiere zu **Apps -> Deploy New App** und wähle **Supabase**.
2. Wähle den Zielserver und ein offizielles monatliches Release (z. B. `v1.26.04` oder neuer).
3. Hinterlege deine Domain (z. B. `supabase.deinedomain.de`) mit vorher gesetztem DNS-`A`-Record auf deine VPS-IP.
4. Klicke auf **Deploy**.

Beim Deployment übernimmt Nitrobase:
- Das Ziehen der getesteten `supabase/supabase`-Release-Images.
- Die kryptografische Erzeugung von `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY` und Studio-Zugangsdaten (null Demo-Defaults).
- Die Provisionierung asymmetrischer ES256-`JWT_KEYS`/`JWT_JWKS`, `SUPABASE_PUBLISHABLE_KEY` und `SUPABASE_SECRET_KEY` mit `overlay-api-keys.yml` ab `v1.26.04+`.
- Echtzeit-SSE-Deployment-Logs und Container-Health-Checks vor der Freigabe.

Alle Supabase-spezifischen Tabs (Edge Functions, SQL Runner, Storage Repair) stehen im [Self-Hosting-Supabase-Guide](/de/docs/guides/supabase-self-hosting).

## Schritt 4: Verschlüsselte Backups & automatisierte Restore Drills aktivieren

Ein einzelnes `pg_dump` reicht für Supabase nicht aus, da Rollen, `pg_cron`-Jobs, Storage-Besitzer und Vault-Secrets verloren gehen. Die technischen Hintergründe erklärt [Warum `pg_dump` allein Supabase-Backups zerstört](/de/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).

1. Verbinde unter **Backups -> Destinations** einen S3-kompatiblen Bucket (Cloudflare R2, Backblaze B2, AWS S3 oder MinIO).
2. Aktiviere in deiner Supabase-App unter **Backups** tägliche Zeitpläne (`pg_dumpall` + Storage in `.tar.zst`).
3. Schalte **Automated Restore Drills** ein, damit Nitrobase Backups regelmäßig in einem isolierten Container testweise wiederherstellt und verifiziert, ohne die Produktivdatenbank zu beeinflussen. Mehr dazu unter [Automatisierte Restore Drills in Nitrobase v0.3.0](/de/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).

## Schritt 5: Bestehendes Projekt aus der Supabase Cloud migrieren

Mit [Supabase Cloud Sync](/de/docs/guides/supabase-cloud-sync) führst du einen geführten Einmal-Import von Datenbank, Storage-Buckets und Edge Functions auf deine selbst gehostete Instanz aus und prüfst alles auf Staging vor der kurzen DNS- und API-Key-Umstellung.

## Häufig gestellte Fragen (FAQ)

### Wie viel RAM benötigt selbst gehostetes Supabase auf einem VPS?
Im Leerlauf benötigt der Stack 1,0–1,5 GB RAM. Für Dev/Staging reichen 2 GB RAM + 2 GB Swap, für Produktion empfehlen sich 4 GB bis 8 GB RAM.

### Ist selbst gehostetes Supabase kostenlos?
Ja. Sowohl Supabase als auch Nitrobase lassen sich kostenlos selbst hosten. Du zahlst lediglich deinen VPS-Anbieter (meist $5–$20/Monat bei Hetzner, DigitalOcean oder Vultr) und wenige Dollar pro Monat für externe S3/R2-Backups.

### Kann ich mehrere Supabase-Instanzen oder andere Apps auf demselben VPS betreiben?
Ja. Nitrobase isoliert jede App in eigenen Verzeichnissen und Docker-Netzwerken hinter Traefik v3, sodass Supabase parallel zu Next.js/Git-Apps, Redis, n8n oder PocketBase laufen kann.

### Wie funktionieren Supabase-Upgrades ohne kaputte `.env`-Secrets?
Nitrobase nutzt festgelegte monatliche `supabase/supabase`-Releases, übernimmt verschlüsselte Vault-Secrets beim Upgrade und unterstützt Policy-gesteuerte Rollbacks bei fehlgeschlagenen Health Checks.

### Können AI Coding Agents meinen selbst gehosteten Supabase-VPS verwalten?
Ja. Nitrobase enthält einen integrierten [Model Context Protocol (MCP) Server](/de/docs/api-reference/mcp-server) mit RBAC-Berechtigungen für Cursor, Claude Code und andere Agents ohne direkten Root-SSH-Zugang.
