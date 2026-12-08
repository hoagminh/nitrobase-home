---
title: "Cloud Sync (Supabase & Appwrite)"
description: Projekte aus Supabase Cloud und Appwrite Cloud importieren und Apps dorthin exportieren – mit TLS-Verifizierung und Pre-Flight-Checks.
---

Die **Cloud-Sync**-Engine von Nitrobase unterstützt einmalige **Importe** (Cloud → selbst gehostet) und **Exporte** (selbst gehostet → leeres Cloud-Projekt) sowohl für **Supabase Cloud** als auch für **Appwrite Cloud**.

## Supabase Cloud Sync

### 1. Root-CA-Zertifikate konfigurieren (TLS `verify-full`)

Nitrobase verbindet sich über `sslmode=verify-full` mit dem Session-Pooler von Supabase. Legen Sie die Root-CA-Zertifikate von Supabase (`prod-ca-2021.crt` und `prod-ca-2025.crt` aus [`supabase/cli`](https://github.com/supabase/cli)) in `certs/supabase-root-ca.pem` ab, richten Sie `CLOUD_SYNC_SUPABASE_CA_FILE` auf Ihr CA-Bundle aus oder fügen Sie im Verbindungsformular ein zusätzliches PEM-Zertifikat ein.

### 2. Cloud-Verbindung hinzufügen

Gehen Sie zu **Einstellungen → Cloud-Verbindungen → Verbindung hinzufügen** und wählen Sie **Supabase**:

- **Project Reference:** Die 20-stellige Referenz aus `https://<reference>.supabase.co`.
- **Personal Access Token:** Aus Supabase Account → Access tokens (liest Projektmetadaten, Pooler-Einstellungen und Edge Functions über die Management API).
- **Datenbank-Passwort:** Aus Project Settings → Database.
- **Storage S3 Access Key ID & Secret (optional):** Aus Project Settings → Storage → S3 access keys (erforderlich, um Storage-Dateien über `rclone` zu kopieren).
- **Pooler-Host (optional):** Wird automatisch aus den Session-Pooler-Einstellungen des Projekts erkannt, wenn das Feld leer bleibt.

Klicken Sie auf **Verbindung testen**, um den Zugriff auf Management API, Datenbank (Pooler) und Storage (S3) zu überprüfen.

### 3. Importieren oder Exportieren

- **Import:** Gehen Sie zu **Apps → Neue App → Aus Supabase Cloud importieren** (`app.sync`-Berechtigung). Nitrobase führt einen Pre-Flight-Check durch (Zählen von Tabellen, Zeilen, Buckets, Functions, Prüfung der Postgres-Versionskompatibilität sowie Sicherstellung von freiem Speicherplatz ≥ `2,5×` Gesamtgröße), deployt eine neue selbst gehostete Supabase-App und kopiert:
  - **Datenbank** (mit einem zur Hauptversion passenden Postgres-Client-Image samt CVE-2025-8714 `\restrict`-Fix)
  - **Storage-Dateien** (parallele `rclone`-Übertragungen)
  - **Edge Functions**
  - **pg_cron-Jobs:** Werden standardmäßig `paused` neu erstellt (`CLOUD_SYNC_CRON_JOBS=paused`), damit alte URLs nicht versehentlich aufgerufen werden; alternativ `active` oder `skip` wählen.
- **Export:** Exportieren Sie auf dem Tab **Cloud Sync** einer bestehenden selbst gehosteten Supabase-App Datenbank, Storage-Dateien und Edge Functions in ein leeres gehostetes Supabase-Projekt (mit der Option, Schreibvorgänge während des Kopierens für einen exakten Snapshot anzuhalten).

## Appwrite Cloud Sync

Unter **Einstellungen → Cloud-Verbindungen** können Sie außerdem ein **Appwrite Cloud**-Projekt (`https://<region>.cloud.appwrite.io/v1`, Project ID und einen temporären API-Schlüssel mit passenden Scopes) verbinden, um:

- **Aus Appwrite Cloud zu importieren:** Erstellt eine selbst gehostete Appwrite-App mit derselben **Project ID** (sodass Client-Apps nur den Endpunkt ändern müssen) und migriert **Benutzer und Teams**, **Datenbanken**, **Storage-Dateien**, **Function-Einstellungen & -Variablen** sowie **Plattformen**.
- **Nach Appwrite Cloud zu exportieren:** Exportiert dieselben Ressourcen in ein leeres Appwrite-Cloud-Projekt (erfordert die Scopes `migrations.read` und `migrations.write` auf dem Cloud-API-Schlüssel).
