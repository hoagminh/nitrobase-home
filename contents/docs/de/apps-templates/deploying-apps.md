---
title: Marketplace-Apps bereitstellen
description: "Kuratierte Open-Source-Vorlagen bereitstellen, darunter Supabase, Appwrite, PocketBase, n8n, Plausible, Umami und RustFS."
---

Nitrobase wird mit einem integrierten Marketplace kuratierter Open-Source-Vorlagen geliefert, die unter `templates/` definiert sind. Jede Vorlage generiert automatisch starke Secrets, durchläuft die Compose-Sicherheitsrichtlinie von Nitrobase und bringt eine App-spezifische Backup- und Health-Check-Konfiguration mit.

## Verfügbare Marketplace-Vorlagen

| Vorlage | Kategorie | Beschreibung |
| :--- | :--- | :--- |
| **Supabase** | Backend | Vollständige Postgres-Plattform: Datenbank, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions und Studio. Unterstützt Import aus und Export nach Supabase Cloud. |
| **Appwrite** | Backend | Auth, Datenbanken, Storage, Messaging, Realtime und Appwrite Console (Hinweis: Der Runtime-Executor für Functions/Sites ist aus Gründen der Host-Sicherheit deaktiviert, da er Zugriff auf den Docker-Socket erfordert). Unterstützt Import/Export mit Appwrite Cloud. |
| **PocketBase** | Backend | Einzel-Binary-Backend aus verifizierten offiziellen Release-Prüfsummen: Realtime-SQLite-Datenbank, Auth, Dateispeicher und Admin-UI (`/_/`). |
| **Standalone Database** | Datenbank | Verwaltetes PostgreSQL, MySQL, MariaDB, Valkey oder MongoDB mit Web-Konsole, Verbindungszeichenfolgen und App-Verknüpfung. |
| **n8n** | Automatisierung | Workflow-Automatisierung mit über 400 Integrationen, Code-Schritten und KI-Agenten auf Postgres (Owner-Konto und Verschlüsselungsschlüssel werden automatisch verwaltet). |
| **Plausible** | Analytics | Datenschutzfreundliche Web-Analytics auf ClickHouse und PostgreSQL (offizielle CE-Versionszweige). |
| **Umami** | Analytics | Cookie-freie Web-Analytics auf PostgreSQL (Standard-Admin-Passwort wird beim ersten Start automatisch rotiert). |
| **RustFS** | Storage | Apache-2.0-lizenzierter S3-kompatibler Objektspeicher mit S3-API auf der Hauptdomain und Web-Konsole auf `console.<domain>`. |
| **From Git Repository** | Benutzerdefiniert | Eigenen Code aus einem Git-Branch mit Dockerfile-, Railpack- oder Static-Site-Buildern bauen und bereitstellen. |
| **Custom Compose** | Benutzerdefiniert | Beliebige `docker-compose.yml` einfügen und unter derselben Sicherheitsrichtlinie und Backup-Engine bereitstellen. |

## Bereitstellungsablauf

1. Gehen Sie zu **Apps → Neue App** und wählen Sie eine Vorlage aus.
2. Wählen Sie einen bereiten **Server** und eine **Version** (für reproduzierbare erneute Bereitstellungen zum Zeitpunkt des Deployments auf einen Commit-SHA angepinnt).
3. Konfigurieren Sie eine optionale **Benutzerdefinierte Domain** (leer lassen für eine automatische kostenlose `*.sslip.io`-HTTPS-Domain) sowie bearbeitbare Umgebungsvariablen.
4. Nitrobase führt eine **Pre-Flight-Prüfung** durch, die Serverbereitschaft, Festplatten-/RAM-Limits, Ports, Domain-Verfügbarkeit und Compose-Richtlinie validiert, bevor etwas erstellt wird.
5. Klicken Sie auf **Bereitstellen**. Nitrobase schreibt `/etc/nitrobase/apps/<folder>/`, lädt Images herunter, startet Container, bindet geroutete Dienste an `nitrobase-network` an, führt HTTP-Health- und Stabilitätsprüfungen durch und zeigt generierte Zugangsdaten im Bereich **Zugangsdaten** der App an.

## Funktionen nach der Bereitstellung

- **Umgebungseditor:** Variablen mit automatischer Secret-Maskierung bearbeiten; `initial_only`-Variablen frieren nach der ersten Bereitstellung ein; `rotatable`-Secrets können neu generiert (mit optionalen SQL-Hooks nach der Rotation) und mit einem Klick erneut bereitgestellt werden.
- **Ressourcenlimits:** Speicherlimits, weiche Reservierungen und CPU-Kerne pro Dienst überschreiben.
- **Veröffentlichte Ports:** Opt-in-Host-Port-Veröffentlichung für Vorlagen, die `[[ports]]` deklarieren (standardmäßig deaktiviert, konfigurierbar unter **Einstellungen → Veröffentlichte Ports**).
- **Geplante Aufgaben:** Wiederkehrende Cron-Jobs in einem beliebigen App-Container ausführen (Tab **Aufgaben**, bis zu 20 Aufgaben pro App, Mindestintervall 5 Minuten).
