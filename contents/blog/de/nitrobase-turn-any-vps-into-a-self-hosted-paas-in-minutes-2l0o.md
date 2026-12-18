---
title: "Nitrobase: Jeden VPS in Minuten in ein selbstgehostetes PaaS verwandeln"
description: "TL;DR: Sie wünschen sich die reibungslose Developer Experience von Vercel oder Heroku auf einem günstigen VPS..."
publishedAt: "2026-11-05"
author: "nitrobase"
category: "tutorial"
tags:
  - "devops"
  - "docker"
  - "opensource"
  - "programming"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fh1ld9zrxzr6k3tadr5ng.jpg"
featured: false
draft: false
---

> **TL;DR:** Sie wünschen sich die reibungslose Developer Experience von Vercel oder Heroku auf einem günstigen VPS mit 100 % Datenhoheit? **Nitrobase** ist eine Open-Source-PaaS-Plattform, die Docker-Installation, SSL-Zertifikate, Traefik-Routing, datenbankkonsistente Backups und Monitoring auf Ihrer eigenen Infrastruktur automatisiert.

---

## Zentrale Unterscheidungsmerkmale

Nitrobase geht weit über ein einfaches Container-Dashboard hinaus und fungiert als vollständige Backend-Operations-Engine:

* **1-Klick-Deployment für beliebte Stacks:** Stellen Sie Supabase, Appwrite, PocketBase, PostgreSQL, MySQL, MongoDB, Valkey, n8n, Umami und weitere Dienste bereit. Templates generieren automatisch Secrets, konfigurieren öffentliche Routen und machen Admin-Dashboards zugänglich.
* **Direktes Deployment aus Git & Docker Compose:** Verbinden Sie ein Git-Repository oder nutzen Sie Ihre eigene `docker-compose.yml`-Datei, um eigene Services sofort zu bauen und auszuführen.
* **Automatisiertes HTTPS & Routing:** Sofortige kostenlose `sslip.io`-Subdomains mit HTTPS out of the box, automatisierte Let's-Encrypt-Zertifikate für eigene Domains und native Integration von Cloudflare Tunnel (keine offenen Ports 80/443 erforderlich).
* **Datenbankkonsistente Backups (kein Datenverlust):** Pausiert Schreibvorgänge kurzzeitig, erstellt saubere Datenbank-Dumps, sichert Volumes und überträgt Backups an S3, Cloudflare R2, Backblaze B2 oder einen lokalen Speicher.
* **Sicherere Updates mit automatischem Rollback:** Erstellt vor jedem Upgrade automatisch Backups, überprüft Deployment-Health-Checks und stößt bei einem Fehlschlag des neuen Containers einen automatischen Rollback an.
* **1-Klick-App-Migration zwischen VPS-Servern:** Verschiebt eine App sicher von Server A auf Server B mit automatisiertem State-Transfer – Nitrobase prüft den Zustand auf dem Zielserver, bevor die Quelle bereinigt wird.
* **Echtzeit-Monitoring & Alerting:** Überwacht CPU-, RAM- und Festplattenauslastung und benachrichtigt bei Container-Abstürzen oder OOM-Kills per Telegram, Discord, Slack, E-Mail oder benutzerdefinierten Webhooks.
* **Schutzmechanismen auf Enterprise-Niveau:** Lehnt gefährliche privilegierte Container und unsichere Mounts ab, verschlüsselt alle Zugangsdaten und Keys at Rest, unterstützt Teamrollen (Owner, Admin, Dev, Viewer) und erzwingt 2FA.

---

## Workflow in 3 Schritten

1. **VPS verbinden:** Fügen Sie einen beliebigen Linux-Server per SSH-Key hinzu (oder verwenden Sie den aktuellen Host-Rechner).
2. **Anwendung auswählen:** Wählen Sie ein einsatzbereites Template (Supabase, Postgres usw.) oder verweisen Sie auf ein Git-Repo.
3. **Auf Deploy klicken:** Sie erhalten einen abgesicherten HTTPS-Link, der sofort für den Produktivbetrieb bereit ist.

---

## Für wen ist es geeignet?

* **Indie-Hacker & Entwickler:** Schnelle Deployments ohne hohe monatliche Rechnungen für Managed-Cloud-Dienste.
* **Startups & Unternehmen:** Volle Kontrolle über die Datenresidenz ohne jeglichen Vendor-Lock-in.
* **Agenturen:** Ein zentrales Dashboard zur Verwaltung dutzender Kunden-Workloads über unabhängige VPS-Instanzen hinweg.

---

## Beta ausprobieren

* **GitHub:** [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase) (Fair-Source FSL-1.1, geht nach 2 Jahren in Apache 2.0 über)
* **Hardware-Anforderungen:** Jeder Linux-VPS (AMD64 oder ARM64) mit Docker und etwa 2 GB RAM.
