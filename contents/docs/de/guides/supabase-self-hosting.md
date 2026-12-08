---
title: "Deep Dive: Supabase selbst hosten"
description: Wie Nitrobase den vollständigen selbst gehosteten Supabase-Stack bereitstellt, absichert, sichert und betreibt.
---

Nitrobase bietet erstklassige Unterstützung für das Self-Hosting des kompletten **Supabase**-Stacks direkt aus den offiziellen monatlichen `supabase/supabase`-Releases (`v1.YY.MM`), die ein getestetes Set an Container-Images festlegen.

## Was Nitrobase bereitstellt

- **PostgreSQL + pgvector + Supavisor:** Vollständige Postgres-Engine mit Erweiterungen und Connection Pooling.
- **Kong API Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions und Supabase Studio.**
- **Keine Demo-Geheimnisse:** Die Upstream-`.env.example` liefert Standardwerte, und Nitrobase überschreibt jedes unsichere Demo-Geheimnis durch kryptographisch generierte Werte – einschließlich `POSTGRES_PASSWORD`, `JWT_SECRET`, HS256 `ANON_KEY`/`SERVICE_ROLE_KEY` und Studio-Zugangsdaten.
- **Asymmetrische ES256-API-Schlüssel (v1.26.04+):** Für Supabase `v1.26.04` und neuer generiert Nitrobase automatisch die neuen `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`), `SUPABASE_SECRET_KEY` (`sb_secret_...`), ES256 `JWT_KEYS`/`JWT_JWKS` sowie `ANON_KEY_ASYMMETRIC`/`SERVICE_ROLE_KEY_ASYMMETRIC` und wendet `overlay-api-keys.yml` an, um asymmetrische JWT-Verifizierung zu aktivieren, während Legacy-Schlüssel weiterhin funktionieren.

## Integriertes Supabase-Provider-Plugin

Das Supabase-Plugin von Nitrobase fügt direkt auf Ihrer Supabase-App-Seite dedizierte Verwaltungs-Tabs hinzu:

- **Edge Functions:** Edge Functions hochladen, bearbeiten und deployen (standardmäßig bis zu `50` Dateien und `1 MB` pro Function) sowie verschlüsselte Edge-Function-Geheimnisse verwalten (`service-env/functions.env`, Modus `0600`, bis zu `100` Variablen). Enthält einen HTTP-Invoke-Tester über das API-Gateway der App.
- **SQL Runner:** SQL direkt im Postgres-Container ausführen (`app.database`-Berechtigung, `30s` Statement-Timeout, protokolliert).
- **Storage Repair:** Storage-Dateimetadaten im Batch prüfen und reparieren (`SUPABASE_STORAGE_REPAIR_BATCH=1000`).
- **Backups:** Konsistente `pg_dumpall`-Datenbank-Dumps (erstellt nach dem Stoppen der Schreibdienste) kombiniert mit Storage-Volumes in einem einzigen `.tar.zst`-Archiv.

## Ressourcenempfehlungen

Ein vollständiger Supabase-Stack verbraucht im Ruhezustand typischerweise **1–1,5 GB RAM**, daher wird ein VPS mit **2 GB+ RAM** (mit aktiviertem Swap) empfohlen.
