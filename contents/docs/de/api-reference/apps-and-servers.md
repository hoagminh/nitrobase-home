---
title: REST-API-Endpunkte
description: "Vollständige Referenz der Nitrobase-/api/v1-Endpunkte für Server, Apps, Vorlagen, Backups, Monitoring und Jobs."
---

Alle unten aufgeführten Endpunkte sind relativ zu `https://<your-panel>/api/v1` und erfordern `Authorization: Bearer nbk_...`. Jeder Endpunkt wird zudem automatisch als MCP-Tool bereitgestellt (außer SSE-Streaming).

## Server & Monitoring

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `GET` | `/servers` | `server.view` | Server des Teams auflisten. |
| `GET` | `/servers/{serverId}` | `server.view` | Details zu einem einzelnen Server abrufen. |
| `GET` | `/servers/{serverId}/health` | `server.view` | Aktueller Health-Snapshot (CPU, Arbeitsspeicher, Festplatte, Auslastung), App-/Datenbank-Anzahl und Alarmschwellenwerte. |
| `GET` | `/servers/{serverId}/metrics/{range}` | `monitoring.view` | Gruppierte Metrik-Historie über `range` (`1h`, `24h` oder `7d`). |

## Vorlagen

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `GET` | `/templates` | `app.view` | Bereitstellbare Vorlagen, bearbeitbare Eingaben, Anforderungen und `advanced`-Flags auflisten. |
| `GET` | `/templates/{templateId}/versions` | `app.view` | Stabile Versionen und `defaultRef` für eine Vorlage auflisten. |

## Apps

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps` | `app.view` | Apps des Teams auflisten. |
| `POST` | `/apps/preflight` | `app.deploy` | Schreibgeschützte Vorabprüfung für eine neue Marketplace-App (`{ ok, checks }`). |
| `POST` | `/apps` | `app.deploy` | Marketplace-Vorlagen-App erstellen und bereitstellen (führt zuerst die Vorabprüfung aus; gibt `{ appId, deploymentId }` zurück). |
| `GET` | `/apps/{appId}` | `app.view` | App-Übersicht abrufen (Domains, Services; Secrets maskiert). |
| `GET` | `/apps/{appId}/env` | `app.view` | `.env`-Text und Variablen-Metadaten abrufen, wobei alle Secret-Werte maskiert sind. |
| `POST` | `/apps/{appId}/logs` | `app.view` | Die letzten `tail` Container-Logzeilen lesen (optional gefiltert nach `service` und `timestamps`), mit maskierten Secrets. |
| `GET` | `/apps/{appId}/deployments` | `app.view` | Die letzten 50 Bereitstellungen der App auflisten (neueste zuerst). |
| `POST` | `/apps/{appId}/deploy` | `app.deploy` | Ohne `version`: gepinnten Commit erneut bereitstellen. Mit `version`: auf diese Version aktualisieren (optional `backupFirst`, `confirmDowngrade`). |
| `POST` | `/apps/{appId}/redeploy` | `app.deploy` | Die App auf ihrem gepinnten Commit erneut bereitstellen. |
| `POST` | `/apps/{appId}/start` | `app.deploy` | Die gestoppte App oder einen einzelnen `service` starten (`{ service? }`). |
| `POST` | `/apps/{appId}/stop` | `app.deploy` | Die App (Daten bleiben erhalten) oder einen einzelnen `service` stoppen (`{ service? }`). |
| `POST` | `/apps/{appId}/restart` | `app.deploy` | Die App oder einen einzelnen `service` neu starten (`{ service? }`). |

## Umgebungsvariablen, Service-Secrets & veröffentlichte Ports

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `POST` | `/apps/{appId}/env` | `app.env.edit` | App-`.env`-Variablen aktualisieren (gibt maskierte Secrets zurück). |
| `POST` | `/apps/{appId}/env/rotate` | `app.env.edit` | Eine generierte App-Umgebungsvariable rotieren. |
| `POST` | `/apps/{appId}/env/rotate-hook` | `app.env.edit` | Den Post-Rotation-Hook einer Variable erneut ausführen. |
| `GET` | `/apps/{appId}/services/{service}/env` | `app.view` | Umgebungsvariablen für einen bestimmten Service abrufen (Secrets maskiert). |
| `POST` | `/apps/{appId}/services/{service}/env` | `app.env.edit` | Umgebungsvariablen für einen bestimmten Service aktualisieren. |
| `POST` | `/apps/{appId}/ports` | `app.env.edit` | Veröffentlichte Host-Ports für die App festlegen (erfordert `acknowledged: true`). |

## Domains & DNS-/TLS-Prüfungen

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `GET` | `/domains` | `app.view` | Alle Domains über alle Apps des Teams hinweg auflisten. |
| `POST` | `/apps/{appId}/domains` | `domain.manage` | Eine Domain zu einer App hinzufügen (verwendet standardmäßig `service`/`port` der primären Domain, wenn weggelassen). |
| `POST` | `/apps/{appId}/domains/{domainId}/remove` | `domain.manage` | Eine Domain von einer App entfernen. |
| `POST` | `/apps/{appId}/domains/{domainId}/primary` | `domain.manage` | Eine Domain als primäre Domain der App festlegen. |
| `POST` | `/apps/{appId}/domains/check` | `app.view` | DNS-Auflösung und TLS-Status für die Domains einer App prüfen (`readOnlyHint: true`). |

## Git-Apps, Zugangsdaten, Releases & Webhooks

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `POST` | `/git/inspect` | `app.deploy` | Ein Git-Repository untersuchen und Build-Einstellungen erkennen (`readOnlyHint: true`). |
| `POST` | `/git/credentials/deploy-key` | `app.deploy` | Eine SSH-Deploy-Key-Zugangsinformation für Git-Repositories erstellen. |
| `POST` | `/git/credentials/token` | `app.deploy` | Eine HTTPS-Personal-Access-Token-Zugangsinformation für Git-Repositories erstellen. |
| `POST` | `/git/apps/preflight` | `app.deploy` | Schreibgeschützte Vorabprüfung für eine neue Git-App (`readOnlyHint: true`). |
| `POST` | `/git/apps` | `app.deploy` | Eine Git-App erstellen und bereitstellen (führt zuerst die Vorabprüfung aus; erfordert `acknowledged: true`). |
| `GET` | `/apps/{appId}/git` | `app.view` | Git-Quelle, Build- und Webhook-Konfiguration für eine App abrufen. |
| `GET` | `/apps/{appId}/git/releases` | `app.view` | Git-Release-Verlauf für eine App auflisten. |
| `GET` | `/apps/{appId}/git/deliveries` | `app.view` | Letzte Git-Webhook-Zustellungen für eine App auflisten. |
| `POST` | `/apps/{appId}/git/deploy` | `app.deploy` | Einen Git-Build & ein Deployment für einen Branch oder Commit auslösen. |
| `POST` | `/apps/{appId}/git/rollback` | `app.deploy` | Eine Git-App auf ein vorheriges Release zurücksetzen. |
| `POST` | `/apps/{appId}/git/source` | `app.source.manage` | Git-Repository-URL, Branch oder Zugangsdaten aktualisieren. |
| `POST` | `/apps/{appId}/git/build` | `app.source.manage` | Build-Strategie (`Dockerfile`, `Railpack`, `Static`) und Build-Optionen aktualisieren. |
| `POST` | `/apps/{appId}/git/build-secrets` | `app.source.manage` | Build-Time-Secrets für eine Git-App aktualisieren. |
| `POST` | `/apps/{appId}/git/webhook` | `app.source.manage` | Den Git-Push-Webhook für eine App aktivieren oder konfigurieren. |
| `POST` | `/apps/{appId}/git/webhook/rotate` | `app.source.manage` | Das Git-Webhook-Secret für eine App rotieren. |

## Eigenständige Datenbanken, Verknüpfungen, Konsole & Benutzer

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `GET` | `/databases/engines` | `database.view` | Unterstützte Datenbank-Engines, Versionen und Standardwerte auflisten. |
| `GET` | `/databases` | `database.view` | Eigenständige Datenbanken des Teams auflisten. |
| `GET` | `/databases/{databaseId}` | `database.view` | Details zu einer eigenständigen Datenbank abrufen. |
| `GET` | `/databases/{databaseId}/size` | `database.view` | Aktuelle Festplattennutzung und Größenmetriken für eine Datenbank abrufen. |
| `POST` | `/databases` | `database.manage` | Eine eigenständige Datenbank erstellen und bereitstellen (verwendet standardmäßig die Engine-Standardversion für `version`). |
| `POST` | `/databases/{databaseId}/upgrade` | `database.manage` | Eine eigenständige Datenbank auf eine neuere Version aktualisieren. |
| `GET` | `/apps/{appId}/databases` | `app.view` | Mit einer App verknüpfte eigenständige Datenbanken auflisten. |
| `POST` | `/databases/{databaseId}/links` | `database.manage` | Eine Datenbank mit einer App verknüpfen (verwendet standardmäßig die URL-Variable der Engine für `urlEnv`). |
| `POST` | `/databases/links/{linkId}/unlink` | `database.manage` | Verknüpfung einer Datenbank mit einer App aufheben. |
| `POST` | `/databases/{databaseId}/query` | `database.manage` | Eine schreibgeschützte Abfrage gegen eine Datenbank ausführen (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/execute` | `database.write` | Eine Schreib-/DDL-Anweisung gegen eine Datenbank ausführen (`destructiveHint: true`). |
| `POST` | `/databases/{databaseId}/users/list` | `database.manage` | Datenbanken und Benutzer innerhalb einer Datenbankinstanz auflisten (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/databases` | `database.manage` | Eine logische Datenbank innerhalb einer Datenbankinstanz erstellen. |
| `POST` | `/databases/{databaseId}/users` | `database.write` | Einen Datenbankbenutzer bzw. eine Rolle erstellen. |
| `POST` | `/databases/{databaseId}/grants` | `database.write` | Einem Datenbankbenutzer Berechtigungen erteilen. |
| `POST` | `/databases/{databaseId}/drop` | `database.write` | Eine logische Datenbank oder einen Benutzer aus einer Instanz löschen. |

## Backups & Jobs

| Methode | Pfad | Berechtigung | Beschreibung |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps/{appId}/backups` | `backup.view` | Backups einer App auflisten (neueste zuerst). |
| `POST` | `/apps/{appId}/backups` | `backup.create` | Ein sofortiges Backup starten (`{ destinationId? }`; verwendet standardmäßig das Ziel des Zeitplans). |
| `POST` | `/backups/{backupId}/drills` | `backup.drill` | Einen Restore Drill in einer versteckten Wegwerf-Kopie starten (`{ serverId? }`; gibt `{ drillId, deploymentId }` zurück). |
| `GET` | `/apps/{appId}/drills` | `backup.view` | Restore Drills einer App auflisten (neueste zuerst) samt Status und Prüf-Zusammenfassung. |
| `GET` | `/drills/{drillId}` | `backup.view` | Einen einzelnen Restore Drill mit allen Einzelprüfungen abrufen (`archive`, `volume`, `path`, `database`, `table`, `cleanup`). |
| `GET` | `/backups/destinations` | `backup.view` | Backup-Ziele des Teams auflisten (`{ id, name, type }`, ohne Zugangsdaten). |
| `GET` | `/jobs` | `server.view` | Letzte Team-Jobs auflisten (Deployments, Backups, Server-Aktionen). |
| `GET` | `/jobs/{jobId}` | `server.view` | Status und Details eines einzelnen Jobs abrufen. |
| `GET` | `/jobs/{jobId}/stream` | `server.view` | Live-Job-Logs über Server-Sent Events (SSE) streamen. |

## Beispielanfragen

```bash
# List apps
curl -H "Authorization: Bearer $TOKEN" https://panel.example.com/api/v1/apps

# Trigger a redeploy (returns { "deploymentId": "..." })
curl -X POST -H "Authorization: Bearer $TOKEN" \
  https://panel.example.com/api/v1/apps/<appId>/redeploy

# Read last 100 masked log lines
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tail": 100}' \
  https://panel.example.com/api/v1/apps/<appId>/logs
```
