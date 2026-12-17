---
title: REST API Endpoints
description: Complete reference of Nitrobase /api/v1 endpoints for servers, apps, templates, backups, monitoring, and jobs.
---

All endpoints below are relative to `https://<your-panel>/api/v1` and require `Authorization: Bearer nbk_...`. Every endpoint is also automatically exposed as an MCP tool (except SSE streaming).

## Servers & Monitoring

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/servers` | `server.view` | List the team's servers. |
| `GET` | `/servers/{serverId}` | `server.view` | Get details for one server. |
| `GET` | `/servers/{serverId}/health` | `server.view` | Latest health snapshot (CPU, memory, disk, load), app/database counts, and alert thresholds. |
| `GET` | `/servers/{serverId}/metrics/{range}` | `monitoring.view` | Binned metric history over `range` (`1h`, `24h`, or `7d`). |

## Templates

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/templates` | `app.view` | List deployable templates, editable inputs, requirements, and `advanced` flags. |
| `GET` | `/templates/{templateId}/versions` | `app.view` | List stable versions and `defaultRef` for a template. |

## Apps

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps` | `app.view` | List the team's apps. |
| `POST` | `/apps/preflight` | `app.deploy` | Read-only pre-flight check for a new marketplace app (`{ ok, checks }`). |
| `POST` | `/apps` | `app.deploy` | Create and deploy a marketplace template app (runs pre-flight first; returns `{ appId, deploymentId }`). |
| `GET` | `/apps/{appId}` | `app.view` | Get app overview (domains, services; secrets masked). |
| `GET` | `/apps/{appId}/env` | `app.view` | Get `.env` text and variable metadata with all secret values masked. |
| `POST` | `/apps/{appId}/logs` | `app.view` | Read the last `tail` container log lines (optionally filtered by `service` and `timestamps`), with secrets masked. |
| `GET` | `/apps/{appId}/deployments` | `app.view` | List the app's last 50 deployments (newest first). |
| `POST` | `/apps/{appId}/deploy` | `app.deploy` | Without `version`: redeploy pinned commit. With `version`: update to it (optional `backupFirst`, `confirmDowngrade`). |
| `POST` | `/apps/{appId}/redeploy` | `app.deploy` | Redeploy the app at its pinned commit. |
| `POST` | `/apps/{appId}/start` | `app.deploy` | Start the stopped app, or one `service` (`{ service? }`). |
| `POST` | `/apps/{appId}/stop` | `app.deploy` | Stop the app (data kept), or one `service` (`{ service? }`). |
| `POST` | `/apps/{appId}/restart` | `app.deploy` | Restart the app, or one `service` (`{ service? }`). |

## Env, Service Secrets & Published Ports

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/apps/{appId}/env` | `app.env.edit` | Update app `.env` variables (returns masked secrets). |
| `POST` | `/apps/{appId}/env/rotate` | `app.env.edit` | Rotate a generated app environment variable. |
| `POST` | `/apps/{appId}/env/rotate-hook` | `app.env.edit` | Re-run a variable's post-rotation hook. |
| `GET` | `/apps/{appId}/services/{service}/env` | `app.view` | Get environment variables for a specific service (secrets masked). |
| `POST` | `/apps/{appId}/services/{service}/env` | `app.env.edit` | Update environment variables for a specific service. |
| `POST` | `/apps/{appId}/ports` | `app.env.edit` | Set published host ports for the app (requires `acknowledged: true`). |

## Domains & DNS/TLS Checks

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/domains` | `app.view` | List all domains across the team's apps. |
| `POST` | `/apps/{appId}/domains` | `domain.manage` | Add a domain to an app (defaults `service`/`port` to the primary domain when omitted). |
| `POST` | `/apps/{appId}/domains/{domainId}/remove` | `domain.manage` | Remove a domain from an app. |
| `POST` | `/apps/{appId}/domains/{domainId}/primary` | `domain.manage` | Set a domain as the app's primary domain. |
| `POST` | `/apps/{appId}/domains/check` | `app.view` | Check DNS resolution and TLS status for an app's domains (`readOnlyHint: true`). |

## Git Apps, Credentials, Releases & Webhooks

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/git/inspect` | `app.deploy` | Inspect a Git repository and detect build settings (`readOnlyHint: true`). |
| `POST` | `/git/credentials/deploy-key` | `app.deploy` | Create an SSH deploy key credential for Git repositories. |
| `POST` | `/git/credentials/token` | `app.deploy` | Create an HTTPS personal access token credential for Git repositories. |
| `POST` | `/git/apps/preflight` | `app.deploy` | Read-only pre-flight check for a new Git app (`readOnlyHint: true`). |
| `POST` | `/git/apps` | `app.deploy` | Create and deploy a Git app (runs pre-flight first; requires `acknowledged: true`). |
| `GET` | `/apps/{appId}/git` | `app.view` | Get Git source, build, and webhook configuration for an app. |
| `GET` | `/apps/{appId}/git/releases` | `app.view` | List Git release history for an app. |
| `GET` | `/apps/{appId}/git/deliveries` | `app.view` | List recent Git webhook deliveries for an app. |
| `POST` | `/apps/{appId}/git/deploy` | `app.deploy` | Trigger a Git build & deploy for a branch or commit. |
| `POST` | `/apps/{appId}/git/rollback` | `app.deploy` | Roll back a Git app to a previous release. |
| `POST` | `/apps/{appId}/git/source` | `app.source.manage` | Update the Git repository URL, branch, or credential. |
| `POST` | `/apps/{appId}/git/build` | `app.source.manage` | Update build strategy (`Dockerfile`, `Railpack`, `Static`) and build options. |
| `POST` | `/apps/{appId}/git/build-secrets` | `app.source.manage` | Update build-time secrets for a Git app. |
| `POST` | `/apps/{appId}/git/webhook` | `app.source.manage` | Enable or configure the Git push webhook for an app. |
| `POST` | `/apps/{appId}/git/webhook/rotate` | `app.source.manage` | Rotate the Git webhook secret for an app. |

## Standalone Databases, Links, Console & Users

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/databases/engines` | `database.view` | List supported database engines, versions, and defaults. |
| `GET` | `/databases` | `database.view` | List the team's standalone databases. |
| `GET` | `/databases/{databaseId}` | `database.view` | Get details for a standalone database. |
| `GET` | `/databases/{databaseId}/size` | `database.view` | Get current disk usage and size metrics for a database. |
| `POST` | `/databases` | `database.manage` | Create and provision a standalone database (defaults `version` to engine default). |
| `POST` | `/databases/{databaseId}/upgrade` | `database.manage` | Upgrade a standalone database to a newer version. |
| `GET` | `/apps/{appId}/databases` | `app.view` | List standalone databases linked to an app. |
| `POST` | `/databases/{databaseId}/links` | `database.manage` | Link a database to an app (defaults `urlEnv` to the engine's URL var). |
| `POST` | `/databases/links/{linkId}/unlink` | `database.manage` | Unlink a database from an app. |
| `POST` | `/databases/{databaseId}/query` | `database.manage` | Run a read-only query against a database (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/execute` | `database.write` | Execute a write/DDL statement against a database (`destructiveHint: true`). |
| `POST` | `/databases/{databaseId}/users/list` | `database.manage` | List databases and users inside a database instance (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/databases` | `database.manage` | Create a logical database inside a database instance. |
| `POST` | `/databases/{databaseId}/users` | `database.write` | Create a database user/role. |
| `POST` | `/databases/{databaseId}/grants` | `database.write` | Grant privileges to a database user. |
| `POST` | `/databases/{databaseId}/drop` | `database.write` | Drop a logical database or user from an instance. |

## Backups & Jobs

| Method | Path | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps/{appId}/backups` | `backup.view` | List an app's backups (newest first). |
| `POST` | `/apps/{appId}/backups` | `backup.create` | Start an immediate backup (`{ destinationId? }`; defaults to schedule's destination). |
| `POST` | `/backups/{backupId}/drills` | `backup.drill` | Start a restore drill into a hidden throwaway copy (`{ serverId? }`; returns `{ drillId, deploymentId }`). |
| `GET` | `/apps/{appId}/drills` | `backup.view` | List an app's restore drills (newest first) with status and per-check summaries. |
| `GET` | `/drills/{drillId}` | `backup.view` | Get a single restore drill with all per-check results (`archive`, `volume`, `path`, `database`, `table`, `cleanup`). |
| `GET` | `/backups/destinations` | `backup.view` | List team backup destinations (`{ id, name, type }`, no credentials). |
| `GET` | `/jobs` | `server.view` | List recent team jobs (deploys, backups, server actions). |
| `GET` | `/jobs/{jobId}` | `server.view` | Get status and details of a single job. |
| `GET` | `/jobs/{jobId}/stream` | `server.view` | Stream live job logs via Server-Sent Events (SSE). |

## Example Requests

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
