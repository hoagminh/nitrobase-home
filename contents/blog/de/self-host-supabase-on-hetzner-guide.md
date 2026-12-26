---
title: "Supabase auf Hetzner Cloud selbst hosten (Guide 2026): CAX vs. CPX, Cloudflare Tunnel & R2-Backups"
description: "Ein praxisnaher Leitfaden für das Self-Hosting von Supabase auf Hetzner Cloud mit Nitrobase – inklusive CAX-ARM64- vs. CPX-x86-Sizing, Hetzner Cloud Firewall, Cloudflare Tunnel ohne offene Web-Ports und Off-Site-Backups auf Cloudflare R2 mit Restore Drills."
publishedAt: "2026-12-26"
author: "nitrobase"
category: "tutorial"
tags:
  - "supabase"
  - "hetzner"
  - "self-hosting"
  - "cloudflare-tunnel"
  - "cloudflare-r2"
  - "vps"
coverImage: "/uploads/blog-self-host-supabase-hetzner-cover.jpg"
featured: true
draft: false
---

**TL;DR:** Für kalkulierbare Flat-Rate-Kosten beim Self-Hosting von Supabase auf Hetzner Cloud eignet sich ein **CAX21 (4 vCPU ARM64, 8 GB RAM)** in der EU oder ein **CPX31 (4 vCPU AMD x86, 8 GB RAM)** in EU/US/SG mit Ubuntu 24.04 LTS. Sperre die Ports `80` und `443` in der Hetzner Cloud Firewall, deploye ein fixiertes Supabase-Release (`v1.YY.MM`) über [Nitrobase](/de/docs/getting-started/quickstart-vps), veröffentliche Studio und APIs per **Cloudflare Tunnel (`Tunnel only`)** und plane Off-Site-`.tar.zst`-Backups auf **Cloudflare R2** samt automatisierten Restore Drills.

Hetzner Cloud ist wegen seiner NVMe-Leistung, der niedrigen RAM-Kosten und 20 TB inkludiertem Traffic an EU-Standorten eine häufige Wahl für Self-Hosted Supabase. Günstige Hardware ist jedoch nur der Anfang: Für einen sicheren Betrieb braucht es zusätzlich restriktive SSH-/Firewall-Regeln, generierte Secrets, Off-Site-Backups und regelmäßige Restore-Prüfungen.

## Den passenden Hetzner-Server wählen: CAX (ARM64) vs. CPX (x86_64)

*Preishinweis: Die folgenden Spannen sind Richtwerte (zzgl. MwSt.). Prüfe aktuelle Preise, Verfügbarkeit und Traffic-Kontingente vor dem Provisionieren direkt bei [Hetzner Cloud](https://www.hetzner.com/cloud), da US- und Singapur-Standorte in der Regel teurer sind und weniger inkludierten Traffic bieten als EU-Standorte.*

Als Richtwert für eine Standardkonfiguration benötigt ein kompletter Supabase-Stack im Leerlauf typischerweise etwa 1,0–1,5 GB RAM; der tatsächliche Verbrauch hängt von Version, aktivierten Diensten und Postgres-Speichereinstellungen ab (siehe [Supabase Self-Hosting Guide](/de/docs/guides/supabase-self-hosting)). Aktuelle Nitrobase-Releases und offizielle Supabase-Images unterstützen `amd64` und `arm64`; prüfe dennoch `linux/arm64`-Unterstützung für eigene Container oder Extensions:

| Hetzner-Tarif | Architektur & Region | Spezifikation | Nur EU-Richtpreis (US/SG höher) | Typischer Einsatz |
| --- | --- | --- | --- | --- |
| **CAX11** | Ampere ARM64 (EU) | 2 vCPU, 4 GB RAM, 40 GB NVMe | ~$4–$5 / Mo. (EU) | Staging, Dev-Umgebungen, leichte Nebenprojekte |
| **CPX21** | AMD x86_64 (EU / US / SG) | 3 vCPU, 4 GB RAM, 80 GB NVMe | ~$8–$11 / Mo. (EU) | Einzelne kleine Prod-App oder US/SG-Staging |
| **CAX21** | Ampere ARM64 (EU) | 4 vCPU, 8 GB RAM, 80 GB NVMe | ~$7–$9 / Mo. (EU) | Ausgewogenes RAM/Kosten-Verhältnis für EU-Supabase + Restore Drills |
| **CPX31** | AMD x86_64 (EU / US / SG) | 4 vCPU, 8 GB RAM, 160 GB NVMe | ~$16–$22 / Mo. (EU) | Produktion in US/SG oder bei reinen x86-Zusatzcontainern |
| **CAX31 / CPX41** | ARM64 (EU) / x86 (Alle) | 8 vCPU, 16 GB RAM, 160–240 GB NVMe | ~$14–$35 / Mo. (EU) | Intensives `pgvector`, Multi-Projekt-Setups, hohe Realtime-Last |

:::tip[ARM64 (`CAX`) Kompatibilität]
Prüfe vor der Wahl von `CAX`, ob alle benötigten Container-Images und Postgres-Extensions `linux/arm64`-Builds bereitstellen. Wähle `CPX` (x86_64) für US-/Singapur-Standorte oder reine `linux/amd64`-Images.
:::

## Referenzarchitektur: Keine offenen Web-Ports + R2-Backups ohne Egress-Gebühren

Statt Traefik direkt auf den öffentlichen Ports `80` und `443` zu exponieren, kombinierst du die Hetzner Cloud Firewall mit Nitrobases nativer [Cloudflare-Tunnel-Integration](/de/docs/server-networking/cloudflare-tunnel) und [Cloudflare R2 als Backup-Ziel](/de/docs/backup-recovery/destinations):

![Hetzner-Cloud-VPS-Architektur mit gesperrten Ports 80/443, isoliertem nitrobase-tunnel-Netzwerk, Supabase-Stack und Cloudflare-R2-Backups](/uploads/blog-hetzner-tunnel-r2-architecture.jpg)

## Schritt 1: Hetzner-Server & Cloud Firewall einrichten

1. Erstelle in der **Hetzner Cloud Console** einen Server mit Ubuntu 24.04 LTS (oder Debian 12), hinterlege deinen SSH-Public-Key und aktiviere IPv4.
2. Erstelle und verknüpfe eine Hetzner Cloud Firewall:
   - **Bei Cloudflare Tunnel Only (empfohlen):** Beschränke eingehendes TCP `22` (SSH) auf deine tatsächlich erreichbare Admin-IP oder Bastion-/VPN-Egress-CIDR (wenn SSH später über Tailscale läuft, nutzt es das Tailscale-Interface statt Port `22`, sodass öffentliches Port `22` ebenfalls geschlossen werden kann). Lasse TCP `80` und `443` geschlossen.
   - **Bei direktem Traefik-v3-Let's-Encrypt-HTTPS:** Erlaube TCP `22` (eingeschränkt auf deine Admin-IP/CIDR), TCP `80` und TCP `443`.
   - Belasse ausgehenden Traffic offen für Docker, `cloudflared` und `rclone`.
3. Lege auf 4-GB-Servern 2 GB Swap für Image-Pulls und `pg_dumpall`-Spitzen an:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Schritt 2: Nitrobase prüfen und installieren

Lade das Skript zuerst herunter, prüfe genau, was es installiert und ändert (Docker CE, `/opt/nitrobase`, `.env`, Compose-Stack), und vergleiche es mit den versionierten Release-Assets unter [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) oder [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh), bevor du `sudo` ausführst:

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
# Erst nach Prüfung des Skripts mit Root-Rechten ausführen
sudo bash install.sh
```

Alternativ kannst du ohne Host-Shell-Skript das offizielle Docker-Installer-Image (`ghcr.io/aydengroup/nitrobase-installer:latest`) gemäß dem [VPS Quickstart Guide](/de/docs/getting-started/quickstart-vps) verwenden.

## Schritt 3: Fixiertes Supabase-Release deployen

1. Öffne das Nitrobase-Dashboard und wähle **Apps → New App → Supabase**.
2. Wähle ein offizielles monatliches `supabase/supabase`-Release (`v1.YY.MM`).
3. Nitrobase ersetzt sämtliche Demo-Standardwerte durch kryptografisch generierte Secrets (`POSTGRES_PASSWORD`, `JWT_SECRET`, HS256-Keys sowie ab `v1.26.04+` asymmetrische ES256-Keys).

Details zu SQL Runner, Edge Functions und Storage Repair findest du im [Supabase Self-Hosting Guide](/de/docs/guides/supabase-self-hosting) und in [How to Self-Host Supabase on Any VPS in 5 Minutes](/de/blog/how-to-self-host-supabase-on-vps).

## Schritt 4: Supabase ohne öffentliche Web-Ports per Cloudflare Tunnel bereitstellen

Nitrobase isoliert Tunnel-Traffic in einem eigenen privaten Docker-Netzwerk (`nitrobase-tunnel`, Standard `172.31.254.0/29`), das **nur** `nitrobase-traefik` (`172.31.254.2:8081`) und `nitrobase-cloudflared` teilen:

1. Erstelle unter **Cloudflare Zero Trust → Networks → Tunnels** einen `cloudflared`-Tunnel und kopiere das Connector-Token.
2. Öffne in Nitrobase **Server → Settings → Cloudflare Tunnel**, füge das Token ein (gespeichert unter `/etc/nitrobase/tunnel/cloudflared.env` mit `0600` und verschlüsselt in PostgreSQL) und aktiviere **Tunnel only**.
3. Lege in Cloudflare Zero Trust Public Hostnames (z. B. `api.yourdomain.com` und `studio.yourdomain.com`) mit Ziel an:

```text
http://nitrobase-traefik:8081
```

4. Markiere die Domains im Tab **Domains** deiner Supabase-App als **Via Cloudflare Tunnel**.

Hintergrund zur Netzwerkisolation: [I Wanted HTTPS on My VPS Without Opening Ports 80 and 443](/de/blog/i-wanted-https-on-my-vps-without-opening-ports-80-and-443-30i2).

:::tip[Supabase Studio mit Cloudflare Access absichern]
Schalte eine **Cloudflare-Access**-Richtlinie (E-Mail-OTP, GitHub oder Google) vor `studio.yourdomain.com`, damit dein Datenbank-Dashboard nie offen im Internet steht.
:::

## Schritt 5: Off-Site-Backups auf Cloudflare R2 & Restore Drills einrichten

Hetzner-Snapshots liegen im selben Provider-Konto. Mit Cloudflare R2 erhältst du anbieterunabhängige Off-Site-Backups ohne R2-Egress-Gebühren – beachte jedoch, dass Restore Drills beim Herunterladen der Archive weiterhin VPS-Bandbreite, Zeit und temporären lokalen Speicherplatz benötigen (standardmäßig verlangt der Preflight `4×` Archivgröße plus `1024 MiB` freien Speicher, siehe [Automated Restore Drills](/de/docs/backup-recovery/restore-drills)):

1. Erstelle in Cloudflare einen **R2-Bucket** und ein auf diesen Bucket beschränktes API-Token (Object Read & Write).
2. Gehe in Nitrobase zu **Data → Destinations → Add destination**, wähle **Cloudflare R2**, trage Account-ID, Bucket und Keys ein und klicke auf **Test** (End-to-End-Prüfung **Write → Read → Delete** per `rclone/rclone:1.71.1`).
3. Aktiviere im Tab **Backups** deiner Supabase-App einen täglichen Cron-Plan (z. B. `0 3 * * *`) sowie **Scheduled Restore Drills**.

Bei jedem Backup stoppt Nitrobase zunächst schreibende Dienste bei laufendem PostgreSQL, erstellt ein konsistentes `pg_dumpall`, packt Volumes und verschlüsseltes `env.enc` in ein `.tar.zst`-Archiv mit `manifest.json` (SHA-256) und lädt es nach R2 hoch. Ein [Automated Restore Drill](/de/docs/backup-recovery/restore-drills) lädt das Archiv herunter, prüft SHA-256, startet eine isolierte **reine Datenbank-Kopie**, vergleicht exakte PostgreSQL-Zeilenzahlen sowie Volume-Datei-/Byte-Summen, protokolliert das Ergebnis und löscht die Testkopie wieder. *(Hinweis: Restore Drills prüfen Datenwiederherstellung und -integrität, starten jedoch keine HTTP-Smoke-Tests für Kong, Auth, PostgREST oder Edge Functions.)*

## Grenzen & Wann ein einzelner Hetzner-VPS nicht reicht

- **Single-Node-Fehlerdomäne:** Bei Wartung oder Ausfall des Hetzner-Hosts ist Supabase offline, bis der Node zurückkehrt oder das R2-Backup auf einem neuen VPS wiederhergestellt wurde.
- **Snapshot-Backups statt kontinuierlichem PITR:** Konsistente `.tar.zst`-Backups bieten tägliche/stündliche Wiederherstellungspunkte, kein sekundengenaues WAL-Streaming-PITR.
- **Latenz & Traffic nach Region:** Die günstigsten Preise und 20 TB Traffic gelten in der EU; US-/Singapur-Standorte bieten 1–2 TB Traffic.
- **Betriebs- & Compliance-Pflichten:** OS-Updates, SSH-Hardening und ggf. SOC2/HIPAA bleiben deine Verantwortung. Siehe [Supabase Cloud vs. Self-Hosted Cost Guide (2026)](/de/blog/supabase-cloud-vs-self-hosted-cost-guide) und [Nitrobase vs Coolify vs Dokploy](/de/blog/nitrobase-vs-coolify-vs-dokploy-supabase).

## Häufig gestellte Fragen (FAQ)

### Ist Hetzner CAX (ARM64) oder CPX (x86_64) besser für Supabase?
In der EU bietet **CAX21 (4 vCPU ARM64, 8 GB RAM)** das beste Preis-Leistungs-Verhältnis, da Nitrobase und offizielle Supabase-Images nativ auf `arm64` laufen. Wähle **CPX31 (x86_64)** für US/Singapur oder x86-only-Drittanbieter-Container.

### Wie viel RAM braucht man auf Hetzner für Supabase inklusive Restore Drills?
Für Produktion sind **8 GB RAM (`CAX21` / `CPX31`)** empfohlen, damit PostgreSQL genügend Speicher hat und Restore Drills einen temporären Postgres-Container starten können, ohne Live-Workloads zu belasten.

### Warum Cloudflare R2 statt Hetzner Storage Box für Backups?
Beide funktionieren über `rclone`, doch **Cloudflare R2** trennt Backups anbieterübergreifend von Hetzner und berechnet **$0 Egress-Kosten** beim Herunterladen der Archive während täglicher Restore Drills.

### Kann ich statt Cloudflare Tunnel auch direkt Traefik Let's Encrypt nutzen?
Ja. Öffne einfach Ports `80` und `443` in der Hetzner Cloud Firewall, wenn du direkte Verbindungen ohne Cloudflare-Proxy (z. B. ohne Upload-Größenlimits) bevorzugst.

### Was passiert, wenn mein Hetzner-VPS komplett ausfällt?
Solange deine Backups auf Cloudflare R2 liegen und dein `ENCRYPTION_KEY` sicher im Passwortmanager gespeichert ist, kannst du einen neuen Hetzner-VPS aufsetzen, Nitrobase installieren, R2 verbinden und Supabase aus dem letzten geprüften `.tar.zst`-Archiv wiederherstellen.
