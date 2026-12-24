---
title: "Supabase Cloud vs. Self-Hosted Kostenvergleich (2026): Echte Workload-Rechnung & Migrations-Playbook"
description: "Ein ehrlicher Kostenvergleich zwischen Supabase Cloud (Pro, Team, Compute-Add-ons, Egress, PITR) und selbst gehostetem Supabase auf einem 10–48 $/Monat VPS – inklusive versteckter Betriebskosten und sicherer Migration per Nitrobase Cloud Sync."
publishedAt: "2026-12-22"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "self-hosting"
  - "vps"
  - "cloud-cost"
  - "migration"
  - "postgresql"
coverImage: "/uploads/blog-supabase-cloud-vs-self-hosted-cost-cover.jpg"
featured: true
draft: false
---

**TL;DR:** Für ein einzelnes MVP mit geringem Traffic auf Supabase Cloud Pro (25 $/Monat Grundgebühr inkl. 10 $ Compute-Guthaben) ist Managed Hosting unter Berücksichtigung der Entwicklerzeit oft die bessere Wahl. Die Rechnung kippt, sobald Dedicated Compute Add-ons (60–210+ $/Monat pro Projekt), getrennte Staging-Umgebungen, hoher uncached Egress (0,09 $/GB) oder der Team-Tarif (599 $/Monat) hinzukommen. Ab diesem Punkt trägt ein 10–48 $/Monat VPS mit Nitrobase (plus ~2–10 $/Monat für Off-Site-S3- oder R2-Backups) mehrere Produktions-Stacks zu festen Hardwarekosten.

Die meisten Vergleiche zu Supabase Self-Hosted vs. Cloud Kosten fallen in eines von zwei Extremen: Posts mit der Behauptung *„Self-Hosting ist 90 % günstiger“*, die Backups, SMTP und Betriebszeit ignorieren, oder Cloud-Rechner, die ausblenden, wie schnell projektbezogene Compute-Add-ons und Egress in Produktion ansteigen.

Unten stehen die Einzelposten-Rechnungen für vier typische Workloads, die laufenden Nebenkosten beim Self-Hosting, die Grenzen eines einzelnen VPS und die Migration von Supabase Cloud mit [Nitrobase Supabase Cloud Sync](/de/docs/guides/supabase-cloud-sync).

## Realer Kostenvergleich: Supabase Cloud vs. Self-Hosted VPS

*Die Zahlen basieren auf veröffentlichten Listenpreisen (Stand Dezember 2026: [Supabase Pricing](https://supabase.com/pricing), [Hetzner Cloud](https://www.hetzner.com/cloud), [DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets)). Supabase Pro (25 $/Monat) und Team (599 $/Monat) enthalten ein 10 $/Monat Organisations-Compute-Guthaben, 8 GB Datenbank-Speicher pro Projekt (0,125 $/GB darüber), 100 GB File Storage (0,0213 $/GB darüber) und 250 GB uncached Egress (0,09 $/GB darüber). Hetzner-EU-Preise verstehen sich netto zzgl. MwSt. im üblichen EUR/USD-Wechselkursbereich; US-Standorte bei Hetzner sind teurer und enthalten weniger Inklusiv-Traffic.*

| Workload-Profil | Supabase Cloud Rechnung / Monat | Self-Hosted VPS + Nitrobase / Monat | Fazit |
| --- | --- | --- | --- |
| **1. Einzelnes MVP / Nebenprojekt**<br>1 App, 2 GB RAM, 10 GB DB, 20 GB Storage, 100 GB Egress | **~30,25 $/Monat**<br>Pro (25 $) + Small Compute (15 $) − 10 $ Credit + 2 GB Disk (0,25 $) | **~12–26 $/Monat**<br>Hetzner EU CPX21 4 GB (~10–11 $) oder DO 4 GB (24 $) + R2/B2-Backups (~1–2 $) | **In der Cloud bleiben**, sofern keine 2+ Projekte oder volle VPS-Kontrolle geplant sind |
| **2. Wachsendes Produktions-SaaS**<br>1 Prod (4 GB Dedicated) + 1 Staging (Micro), 40 GB DB, 80 GB Storage, 400 GB uncached Egress | **~102,50 $/Monat** *(~202,50 $/Monat mit 7-Tage-PITR)*<br>Pro (25 $) + Medium (60 $) + Micro (10 $) − 10 $ Credit + 32 GB Disk (4 $) + 150 GB Egress (13,50 $) | **~21–73 $/Monat**<br>Hetzner EU CPX31 8 GB (~19–22 $) oder DO 8 GB (48 $) + R2/B2-Backups (~2–5 $) + SMTP (0–20 $) | **Self-Hosting rechnet sich ab hier**, besonders bei steigendem Egress oder weiteren Staging-Instanzen |
| **3. Agentur / Multi-Projekt-Studio**<br>3 Prod-Apps (2× 4 GB + 1× 8 GB), 100 GB DB gesamt, 250 GB Storage, 1 TB uncached Egress | **~325 $/Monat** *(ohne PITR)*<br>Pro (25 $) + 2× Medium (120 $) + Large (110 $) − 10 $ Credit + 76 GB Disk (9,50 $) + 150 GB Storage (3,20 $) + 750 GB Egress (67,50 $) | **~60–75 $/Monat**<br>2× Hetzner EU CPX31 oder 1× 16 GB VPS (~35–45 $) + R2/B2-Backups (~5–10 $) + SMTP (20 $) | **Klarer Kostenvorteil für Self-Hosting.** Feste Hardware trägt mehrere Stacks und Terabytes an Traffic |
| **4. Reguliertes Enterprise / SOC2**<br>SOC2 Type II, SAML SSO, 8 GB Dedicated CPU, 7-Tage-PITR | **~799+ $/Monat**<br>Team (599 $) + Large (110 $) − 10 $ Credit + 7-Tage-PITR (100 $) | **VPS-Kosten + Compliance- & SRE-Aufwand**<br>Hardware ~25–65 $/Monat, aber Audits, SSO und 24/7-Bereitschaft kosten deutlich mehr | **Bei Supabase Team bleiben**, außer eine auditierte SOC2/ISO-Infrastruktur existiert bereits |

### Wo die Kosten in der Supabase Cloud wirklich steigen

Drei Posten überraschen Teams häufig, sobald eine Anwendung produktiv wächst:

1. **Projektbezogenes Dedicated Compute:** Das 10 $-Compute-Guthaben deckt genau eine Shared-CPU-Micro-Instanz (1 GB RAM). Dedizierte CPUs beginnen bei Medium (60 $/Monat) oder Large (110 $/Monat) pro Projekt, und eine zusätzliche Staging-Umgebung kostet eine weitere Compute-Instanz.
2. **Uncached Egress (0,09 $/GB):** Datenbank-Traffic, API-Abfragen, Auth, Edge Functions und nicht gecachte Storage-Downloads teilen sich das 250-GB-Kontingent. 1 TB uncached Traffic erzeugt 67,50 $/Monat an Zusatzkosten, während die meisten 10–48 $/Monat VPS-Tarife bereits 4 TB bis 20 TB monatlichen Traffic enthalten.
3. **Point-in-Time Recovery (PITR) & Team-Tarif:** 7-Tage-PITR kostet ~100 $/Monat (0,137 $/Stunde), und der Wechsel in den Team-Tarif für SSO/SOC2 hebt die Grundgebühr von 25 $ auf 599 $/Monat. Compute- und PITR-Add-ons werden vom Standard-Pro-Spend-Cap nicht begrenzt.

## Versteckte Kosten beim Self-Hosting von Supabase

Wer eine 100 $-Cloud-Rechnung mit einem 12 $-VPS vergleicht, lässt die Begleitdienste außen vor. Kalkulieren Sie beim Self-Hosting vier zusätzliche Posten ein:

| Versteckter Posten | Realistische Kosten / Monat | Warum er unverzichtbar ist |
| --- | --- | --- |
| **Off-Site-Backup-Speicher (S3 / R2 / B2)** | **1–10 $/Monat** | Backups auf demselben VPS gehen bei einem Serverausfall verloren. Cloudflare R2 (0,015 $/GB, kein Egress) oder Backblaze B2 (0,006 $/GB) sichern verschlüsselte `.tar.zst`-Archive extern. |
| **Transaktionale E-Mails (SMTP)** | **0–20 $/Monat** | Selbst gehostetes GoTrue Auth benötigt einen zuverlässigen SMTP-Anbieter (Resend, Postmark, AWS SES) für Registrierung, Magic Links und Passwort-Resets. Versenden Sie Auth-Mails nicht direkt von einer VPS-IP. |
| **Control Plane & Monitoring-Overhead** | **0 $ Lizenz** (Nitrobase ist kostenlos selbst hostbar) + RAM-Reserve | Für Nitrobase plus einen vollständigen Supabase-Stack auf einem Host sind 4 GB RAM in Produktion empfohlen (2 GB RAM + 2 GB Swap reichen für Staging). |
| **Betriebs- & Wartungszeit** | **1–3 Stunden/Monat** (mit Automatisierung) | Linux-Sicherheitsupdates, Firewall-Pflege, Prüfung von Restore-Drill-Berichten und Major-Postgres-Upgrades liegen weiterhin bei Ihrem Team. |

:::note[Warum das richtige Operations-Tool die Gesamtkosten verändert]
Reines Docker-Compose-Self-Hosting scheitert oft an den Gesamtbetriebskosten (TCO), weil Entwickler Wochenenden mit defekten `pg_dump`-Skripten, versehentlichen `.env`-Rotationen oder abgelaufenen TLS-Zertifikaten verbringen. Universelle PaaS-Panels wie Coolify und Dokploy helfen beim Deployen von Apps. Nitrobase konzentriert sich auf den sicheren Betrieb selbst gehosteter Backends: fixierte Supabase-Releases (`v1.YY.MM`), konsistente Backup-Orchestrierung, [automatisierte Restore Drills](/de/docs/backup-recovery/restore-drills) und AES-256-GCM-Secret-Management halten den Wartungsaufwand niedrig. Den vollständigen Vergleich finden Sie in [Nitrobase vs. Coolify vs. Dokploy für Self-Hosted Supabase](/de/blog/nitrobase-vs-coolify-vs-dokploy-supabase).
:::

## Was Self-Hosting (und Nitrobase) nicht ersetzt

Vor der Migration sollten die Unterschiede zu einem Managed Service klar benannt sein:

- **Kontinuierliches WAL-basiertes Point-in-Time Recovery (PITR):** Nitrobase erstellt konsistente, angehaltene Snapshot-Backups (`pg_dumpall` + Storage-Volumes + `env.enc` als `.tar.zst`), keine sekündliche WAL-Archivierung. Ihr RPO entspricht Ihrem Backup-Intervall.
- **Managed Multi-AZ High Availability:** Nitrobase verwaltet mehrere VPS per SSH, aber jeder Supabase-Stack läuft auf einem einzelnen Node ohne automatisches Multi-Region-Failover.
- **Schlüsselfertige Compliance-Zertifizierungen:** SOC2-, ISO-27001- und HIPAA-Audits liegen beim Self-Hosting im Verantwortungsbereich Ihrer Organisation und Ihres VPS-Anbieters.
- **Zero-Ops-Host-Härtung:** Automatische OS-Sicherheitsupdates, SSH-Key-Hygiene, UFW/Cloudflare-Tunnel-Absicherung und Disaster-Recovery-Tests auf neuer Hardware bleiben Aufgabe Ihres Teams.

## Migration von Supabase Cloud auf einen VPS mit Nitrobase Cloud Sync

Wenn die Kostenrechnung für Self-Hosting spricht, ist der riskanteste Schritt der Umzug produktiver Daten ohne beschädigte Schemas, verlorene Storage-Objekte oder doppelt auslösende `pg_cron`-Jobs.

Nitrobase enthält [Supabase Cloud Sync](/de/docs/guides/supabase-cloud-sync). Cloud Sync ist eine geführte Einmal-Import/Export-Engine, keine kontinuierliche Zwei-Wege-CDC-Replikation. Für einen produktiven Umzug mit minimaler Ausfallzeit führen Sie zuerst einen Staging-Testlauf durch und planen anschließend ein kurzes Write-Freeze-Wartungsfenster (typischerweise 5–15 Minuten je nach Datenbankgröße) für den finalen Import und die Client-Umstellung ein.

![Architekturdiagramm des Nitrobase Supabase Cloud Sync Migrationsflusses von Supabase Cloud auf einen Self-Hosted VPS](/uploads/blog-supabase-cloud-sync-migration-flow.jpg)

### Schritt 1: VPS bereitstellen und Nitrobase sicher installieren

Starten Sie mit einem sauberen Ubuntu 22.04/24.04- oder Debian 12-VPS. Planen Sie mindestens 4 GB RAM für Produktion ein und stellen Sie sicher, dass mindestens 2,5× freier Festplattenspeicher relativ zur Größe Ihrer Supabase-Cloud-DB und Ihres Storage verfügbar ist.

Laden Sie das Installationsskript zuerst herunter und prüfen Sie es vor der Ausführung (oder sehen Sie den Quellcode in [scripts/install.sh auf GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh) ein):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

Alternativ können Sie das offizielle Docker-Installer-Image (`ghcr.io/aydengroup/nitrobase-installer:latest`) nutzen, siehe [VPS Quickstart Docs](/de/docs/getting-started/quickstart-vps).

### Schritt 2: Supabase Root-CA-Zertifikate konfigurieren (TLS `verify-full`)

Nitrobase verweigert unsichere Datenbankverbindungen beim Cloud Sync und verbindet sich per `sslmode=verify-full` mit dem Supabase Session Pooler. Legen Sie die offiziellen Root-CA-Zertifikate von Supabase (`prod-ca-2021.crt` und `prod-ca-2025.crt` aus [`supabase/cli`](https://github.com/supabase/cli)) unter `certs/supabase-root-ca.pem` ab, verweisen Sie mit `CLOUD_SYNC_SUPABASE_CA_FILE` auf Ihr CA-Bundle oder fügen Sie das PEM direkt im Verbindungsformular ein.

### Schritt 3: Supabase-Cloud-Projekt verbinden

Navigieren Sie in Nitrobase zu **Settings → Cloud connections → Add connection**, wählen Sie **Supabase** und hinterlegen Sie:

- **Project reference:** Die 20-stellige ID aus `https://<reference>.supabase.co`.
- **Personal access token:** Aus Supabase Account → Access tokens (liest Projekt-Metadaten, Pooler-Einstellungen und Edge Functions über die Management API).
- **Database password:** Aus Project Settings → Database.
- **Storage S3 access key ID & secret (optional):** Aus Project Settings → Storage → S3 access keys. Erforderlich zum parallelen Kopieren von Storage-Dateien per `rclone`.
- **Pooler host (optional):** Wird automatisch erkannt, wenn das Feld leer bleibt.

Klicken Sie auf **Test connection**, um Management API, PostgreSQL Session Pooler (TLS `verify-full`) und Storage S3 vorab zu prüfen.

### Schritt 4: Pre-Flight-Checks & geführten Import starten

Öffnen Sie **Apps → New App → Import from Supabase cloud** (`app.sync`-Berechtigung erforderlich). Vor der eigentlichen Übertragung prüft Nitrobase automatisch:

- Anzahl der Tabellen, Zeilen, Storage-Buckets und Edge Functions.
- Kompatibilität der PostgreSQL-Hauptversion.
- Ob mindestens `>= 2,5×` freier Speicherplatz auf dem Ziel-VPS verfügbar ist.

Nach erfolgreichem Pre-Flight deployt Nitrobase ein fixiertes offizielles Supabase-Release (`v1.YY.MM`) mit frisch generierten kryptografischen Schlüsseln (inkl. asymmetrischer ES256-Keys ab `v1.26.04+`) und kopiert:

1. **Datenbank:** Dump und Restore über ein zur Hauptversion passendes PostgreSQL-Client-Image (inkl. CVE-2025-8714 `\restrict`-Fix), ohne die typischen Fallstricke aus [Warum `pg_dump` allein Supabase-Backups zerstört](/de/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).
2. **Storage-Dateien:** Parallele Übertragung aller Bucket-Objekte mit `rclone`.
3. **Edge Functions:** Import der Funktionspakete in Ihren Self-Hosted Stack.
4. **`pg_cron`-Sicherheit:** Geplante `pg_cron`-Jobs werden standardmäßig im Zustand `paused` neu angelegt (`CLOUD_SYNC_CRON_JOBS=paused`), damit alte Webhooks oder Abrechnungs-Jobs nicht doppelt ausgeführt werden.

### Schritt 5: Cutover durchführen und Backups einrichten

Diese Checkliste beschränkt die Umstellung auf ein kurzes Wartungsfenster:

1. **Testlauf zuerst:** Führen Sie Schritte 3–4 auf einer Staging-Domain aus und testen Sie Auth, RLS-Policies, Storage-URLs und Edge Functions gegen eine Staging-App.
2. **Kurzes Write-Freeze-Fenster:** Schalten Sie Ihre Produktions-App kurzzeitig in den Wartungs- oder Read-Only-Modus, starten Sie den finalen Cloud-Sync-Import und aktualisieren Sie Ihre Umgebungsvariablen (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` / `ANON_KEY`, `SUPABASE_SECRET_KEY` / `SERVICE_ROLE_KEY`) sowie die SMTP-Konfiguration.
3. **`pg_cron` prüfen & aktivieren:** Kontrollieren Sie die importierten `pg_cron`-Jobs im Nitrobase SQL Runner, passen Sie fest codierte URLs an und heben Sie die Pause auf.
4. **Off-Site-Backups & Restore Drills aktivieren:** Richten Sie sofort geplante S3/R2/B2-Backups und [automatisierte Restore Drills](/de/docs/backup-recovery/restore-drills) ein, damit Nitrobase Ihre `.tar.zst`-Archive regelmäßig in einem isolierten Datenbank-Container wiederherstellt und Zeilenzahlen sowie Volumes prüft. Die Architektur erklärt [Ein ungetestetes Backup ist nur ein Wunsch](/de/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).
5. **Cloud als Rollback-Netz behalten:** Lassen Sie das Supabase-Cloud-Projekt 48–72 Stunden bestehen, bevor Sie es pausieren oder löschen. Nitrobase Cloud Sync unterstützt bei Bedarf auch den **Export** zurück in ein leeres Supabase-Cloud-Projekt.

Für die vollständige Einrichtung von Traefik v3 HTTPS, Cloudflare Tunnel und gehärteten Supabase-Defaults lesen Sie [Supabase in 5 Minuten auf jedem VPS selbst hosten](/de/blog/how-to-self-host-supabase-on-vps) und die [Supabase Self-Hosting Docs](/de/docs/guides/supabase-self-hosting).

## Häufig gestellte Fragen (FAQ)

### Ab welcher monatlichen Rechnung lohnt sich das Self-Hosting von Supabase?
Für die meisten Teams liegt der Wendepunkt bei etwa 75–100+ $/Monat in der Supabase Cloud, meist sobald ein Dedicated-Compute-Add-on (Medium 60 $/Monat oder Large 110 $/Monat), getrennte Staging-/Produktionsprojekte oder mehr als 250 GB uncached Egress anfallen. Unter ~30–50 $/Monat für ein einzelnes Projekt ist Supabase Cloud Pro unter Einbeziehung der Betriebszeit meist wirtschaftlicher.

### Ist Nitrobase Supabase Cloud Sync eine kontinuierliche Zero-Downtime-Replikation?
Nein. Cloud Sync ist eine geführte Einmal-Import/Export-Engine, keine kontinuierliche CDC-Replikation. Für Produktions-Workloads sollten Sie zuerst einen Staging-Testlauf durchführen und ein kurzes Write-Freeze-Wartungsfenster für den finalen Snapshot-Import und die Umstellung einplanen.

### Welche VPS-Spezifikationen brauche ich für Self-Hosted Supabase?
Ein vollständiger Supabase-Stack benötigt im Leerlauf etwa 1–1,5 GB RAM. Für Staging oder Tests sind 2 GB RAM + 2 GB Swap das Minimum. Für den Produktivbetrieb mit Nitrobase und Supabase auf demselben Host sind 4 GB RAM (2–4 vCPU, 80 GB+ NVMe) die empfohlene Basis.

### Kann ich später wieder zurück in die Supabase Cloud wechseln?
Ja. Nitrobase Cloud Sync unterstützt sowohl den **Import** (Supabase Cloud → Self-Hosted) als auch den **Export** (Self-Hosted → leeres Supabase-Cloud-Projekt), inklusive der Option, Schreibdienste während des Exports für einen konsistenten Snapshot zu pausieren.

### Enthält Self-Hosted Supabase automatische Backups und Point-in-Time Recovery (PITR)?
Self-Hosting bringt kein verwaltetes WAL-basiertes PITR wie in der Supabase Cloud mit. Mit Nitrobase erhalten Sie geplante Supabase-aware Snapshot-Backups (`pg_dumpall`, Rollen, Storage-Volumes und verschlüsselte Secrets) nach S3, Cloudflare R2 oder Backblaze B2 sowie automatisierte Restore Drills, die die Wiederherstellbarkeit laufend verifizieren.
