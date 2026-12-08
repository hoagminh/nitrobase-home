---
title: "Domains & SSL (Traefik v3)"
description: "Automatische kostenlose sslip.io-HTTPS-Domains, benutzerdefinierte Domains mit Let's Encrypt, DNS-Prüfungen und Zertifikatsüberwachung."
---

Nitrobase verwendet **Traefik v3** (`nitrobase-traefik`) mit flachen dynamischen Routing-Dateien unter `/etc/nitrobase/traefik/dynamic/app-<key>.yml`, sodass Routing-Änderungen sofort und ohne Proxy-Neustarts wirksam werden.

## Kostenlose automatische Domains (`sslip.io`)

Wenn Sie eine geroutete App ohne Angabe einer benutzerdefinierten Domain bereitstellen, stellt Nitrobase automatisch eine kostenlose `*.sslip.io`-Domain bereit (konfigurierbar über `FREE_DOMAIN_PROVIDER`), die auf die öffentliche IP des Servers verweist – komplett mit einem automatischen Let's Encrypt-HTTPS-Zertifikat.

## Benutzerdefinierte Domains hinzufügen

1. Erstellen Sie bei Ihrem DNS-Anbieter einen **A-Record** (oder CNAME), der Ihre Domain (z. B. `app.example.com`) auf die öffentliche IP-Adresse Ihres Servers verweist.
2. Öffnen Sie Ihre App in Nitrobase, wechseln Sie in den Tab **Domains** und fügen Sie die Domain hinzu.
3. Nitrobase führt DNS-Prüfungen durch, schreibt die aktualisierte dynamische Traefik-Routing-Datei und Traefik fordert automatisch ein TLS-Zertifikat von Let's Encrypt an (`ACME_EMAIL`, standardmäßig die E-Mail-Adresse des Instanz-Administrators).
4. Nach dem Deployment oder nach Routing-Änderungen prüft Nitrobase nach Ablauf von `DOMAIN_RECHECK_DELAY_MS` (Standard `20s`) automatisch erneut die Erreichbarkeit der Domain und den TLS-Status.

## Multi-Service- & Pfad-Routing

Vorlagen können mehrere geroutete Dienste und Pfad-Präfixe in `[[domains]]` deklarieren:

- **Primäre Domain:** Wird dem primären Dienst zugewiesen (z. B. `app.example.com`).
- **Sekundäre Subdomains:** Zusätzliche Dienste erhalten `<subdomain>.<domain>` (z. B. leitet RustFS die S3-API über `app.example.com` und die Konsole über `console.app.example.com`).
- **Pfadbasiertes Routing:** Dienste auf demselben Host können unter bestimmten Pfad-Präfixen eingebunden werden (das längste Präfix gewinnt) – Appwrite leitet beispielsweise die Konsole unter `/`, die API unter `/v1` und Realtime unter `/v1/realtime` weiter.
- **Basic Auth:** Vorlagen können eine `basic_auth`-Middleware deklarieren, die auf mit bcrypt gehashten Zugangsdaten basiert (`0600`-Datei).
- **Richtlinien für zusätzliche Domains:** Einige Apps (z. B. authentifizierungssensible Backends) warnen vor zusätzlichen Domains für einen Dienst oder lehnen diese ab, wenn die Anmeldung nur über die primäre Domain funktioniert.

## Überwachung des Zertifikatsablaufs

Nitrobase überprüft täglich die TLS-Zertifikate jeder verwalteten Domain (`CERT_SCAN_CRON`, Standard `23 6 * * *`) und löst die Benachrichtigungsereignisse `cert.expiring` (innerhalb von `CERT_EXPIRY_WARNING_DAYS`, Standard `14` Tage) oder `cert.error` aus, falls eine Verlängerung fehlschlägt.

## Panel-Domain (HTTPS für Nitrobase)

Konfigurieren Sie eine benutzerdefinierte HTTPS-Domain für das Nitrobase-Panel selbst – entweder bei der Installation (`--domain panel.example.com`) oder später unter **Settings → Instance → Panel domain**. Sobald sie aktiviert ist, setzen Sie `PANEL_BIND=127.0.0.1:3000` in `.env`, damit unverschlüsseltes HTTP auf dem Host nicht mehr erreichbar ist.
