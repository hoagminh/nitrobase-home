---
title: "Von einer 403-Route zu 65 Scoped-MCP-Tools: Ein Blick in Nitrobases integrierten MCP-Server"
description: "Als ich zum ersten Mal über MCP in Nitrobase schrieb, war die Integration noch minimal: eine geschützte Proxy-Route zu..."
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "mcp"
  - "ai"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fb3p2kq2qsnh8jehimvaw.png"
featured: false
draft: false
---

Als ich zum ersten Mal über MCP in **Nitrobase** schrieb, war die Integration noch minimal: eine geschützte Proxy-Route zum MCP-Endpunkt von Supabase Studio, die standardmäßig `403 Forbidden` zurückgab.

Mit **Nitrobase `0.2.0`** ist MCP nicht mehr nur eine einzelne weitergeleitete Route. Nitrobase liefert jetzt seinen eigenen **integrierten Model-Context-Protocol-Server unter `/api/mcp`** mit – und stellt **65 Scoped-Tools** bereit, mit denen sich Git-Apps deployen, eigenständige Datenbanken provisionieren und abfragen, Umgebungsvariablen bearbeiten, Domains verwalten, Logs einsehen und Backups direkt aus Claude Code, Cursor oder jedem Streamable-HTTP-MCP-Client heraus ausführen lassen.

Anstatt ein zweites, driftanfälliges Backend nur für KI-Agenten zu pflegen, wird der gesamte MCP-Server (`src/server/api/mcp.ts`) direkt aus der REST-API-v1-Registry von Nitrobase (`src/server/api/v1.ts`) generiert. So funktioniert das Ganze – und so bleiben KI-Agenten produktiv, ohne dass man ihnen Root-Schlüssel für die eigenen Server in die Hand drücken muss.

## 1. Zero-Drift-Architektur: 66 REST-Routen -> 65 MCP-Tools

Wer handgepflegte MCP-Wrapper um eine bestehende API baut, sorgt garantiert dafür, dass Validierungsregeln, Auth-Prüfungen und Response-Strukturen früher oder später auseinanderlaufen.

In Nitrobase leitet `mcpTools()` jedes MCP-Tool maschinell aus `apiRoutes` ab:

- **Ein Tool pro Non-Streaming-Route:** Aus 66 REST-Routen in `/api/v1` werden 65 MCP-Tools (lediglich Streaming-Endpunkte werden übersprungen).
- **Deterministische Benennung & Schema-Zusammenführung:** Route-IDs werden von camelCase in snake_case umgewandelt (`listServers` -> `list_servers`), und die Zod-Schemas `route.params` + `route.body` werden zu einem einzigen `inputSchema` zusammengeführt. Verwendet eine Route ein Nicht-Objekt-Schema oder denselben Key-Namen in `params` und `body`, wirft `mcpTools()` einen Fehler – und die CI fängt das noch vor dem Merge ab.
- **MCP-Annotationen aus der HTTP-Semantik:** `GET`-Routen erhalten standardmäßig `{ readOnlyHint: true }`; verändernde Routen erhalten standardmäßig `{ readOnlyHint: false, destructiveHint: true, idempotentHint: false }`, sofern in der Routen-Definition nichts anderes explizit überschrieben wurde.
- **Gemeinsame Ausführung & Audit-Trail:** Jeder Tool-Aufruf läuft über `authenticateBearer` (mit denselben `nbk_...`-Tokens wie `/api/v1`) und `runApiRoute(..., "mcp " + tool.name)`, sodass Rate-Limits, Team-Isolation und Audit-Logs für REST und MCP identisch greifen.
- **Duale Ausgabe + Hinweise für asynchrone Jobs:** Jedes Tool liefert sowohl formatierten JSON-Text als `content` als auch `structuredContent` (und setzt bei Fehlern `isError: true`). Serverweite `instructions` weisen den Agenten darauf hin, dass asynchrone Operationen (Deploy, Restart, Backup, Create) eine Job-ID zurückgeben, die über `get_job` gepollt werden muss, und dass vor dem Aufruf schreibender Tools auf Produktions-Apps eine Bestätigung durch den Nutzer eingeholt werden sollte.

## 2. Stateless Streamable HTTP – und warum JSON-RPC-Batching abgelehnt wird

`/api/mcp` betreibt `WebStandardStreamableHTTPServerTransport` im zustandslosen JSON-Modus (`sessionIdGenerator: undefined`, `enableJsonResponse: true`):

- Jedes `POST /api/mcp` erstellt einen leichtgewichtigen Per-Request-Server, der auf das Token des Aufrufers beschränkt ist, verarbeitet eine einzelne JSON-RPC-Nachricht und schließt in `finally` sauber ab.
- `GET` und `DELETE` liefern `405 Method Not Allowed` zurück (keine Sticky-Server-Sessions oder langlebigen SSE-Zustände, die bei Neustarts verloren gehen könnten).
- **JSON-RPC-Batch-Arrays werden explizit abgelehnt (`400 -32600`):** Ein HTTP-`POST` entspricht genau einer JSON-RPC-Nachricht, sodass kein Aufrufer 50 Tool-Aufrufe in einen einzigen durch Rate-Limits begrenzten HTTP-Request schmuggeln kann (zudem wurde Batching in der MCP-Spezifikation `2025-06-18` ohnehin entfernt).

## 3. Was ist neu in `0.2.0`: 42 neue Tools für vollständige Lifecycle-Automatisierung

Commit `8b59e40` hat `/api/v1` und `/api/mcp` um **42 neue Operationen** in vier zentralen Workflows erweitert:

| Bereich | Neue Tools | Beispiele |
|---|---|---|
| **Git-Apps** | 15 | `inspect_git_repo`, `create_git_deploy_key`, `preflight_git_app`, `create_git_app`, `list_git_releases`, `deploy_git_commit`, `rollback_git_release`, `update_git_build_secrets`, `set_git_webhook`, `rotate_git_webhook` |
| **Eigenständige Datenbanken & Verknüpfungen** | 16 | `list_database_engines`, `create_database`, `upgrade_database`, `link_database`, `unlink_database`, lesendes `query_database`, schreibendes `execute_database`, `create_managed_user`, `grant_database_user`, `drop_database_item` |
| **Umgebungsvariablen, Secrets & Ports** | 6 | `update_app_env` (maskiert Secret-Kopien und Zugangsdaten-URLs über `updateAppEnvForApi`), `rotate_app_variable`, `rerun_app_rotate_hook`, `get_app_service_env`, `update_app_service_env`, `set_app_ports` |
| **Domains** | 5 | `list_domains`, `add_app_domain` (löst primären Service/Port automatisch auf, wenn nicht angegeben), `remove_app_domain`, `set_primary_app_domain`, `check_app_domains` |

Zusammen mit den bestehenden Routen für Server, Apps, Templates, Logs, Jobs, Backups und Monitoring kann ein KI-Agent nun ein Repository inspizieren, einen Preflight-Check für eine Git-App durchführen, eine Postgres-Instanz provisionieren, sie mit der App verknüpfen, eine Domain anbinden, einen Commit deployen und `get_job` pollen, bis das Deployment gesund läuft – alles über typisierte MCP-Tools.

## 4. Berechtigungsgefilterte Tool-Erkennung und Token-Presets für KI-Agenten

Sicherheit beginnt noch bevor ein Tool überhaupt aufgerufen wird. In `createMcpServer()`:

```ts
for (const tool of toolsOf(routes)) {
  if (!can(actor, tool.route.permission)) continue;
  server.registerTool(tool.name, ...);
}
```

Besitzt ein Token die Berechtigung für eine Route nicht, **wird das Tool gar nicht erst in `tools/list` registriert.** Der Agent verschwendet keinen Kontext für Tools, die er nicht ausführen darf, und kann sie auch nicht versehentlich aufrufen.

Unter **Settings -> API tokens** liefert Nitrobase `0.2.0` zwei dedizierte MCP-Presets mit (`src/config/permissions.ts`):

- **`AI agent (read-only)` (`agent-read-only`):** Gewährt ausschließlich `server.view`, `app.view`, `database.view`, `backup.view` und `monitoring.view`. Das ist bewusst enger gefasst als das menschliche `Read-only`-Preset – SSH-Keys, Team-Mitgliedschaften und Audit-Logs bleiben außen vor.
- **`AI agent (operator)` (`agent-operator`):** Ergänzt `app.deploy`, `app.env.edit`, `app.source.manage`, `domain.manage`, `database.manage`, `database.write` und `backup.create`.

Genauso wichtig ist, **was beide Presets auslassen**:

- Kein `app.env.reveal`, `database.credentials.reveal` oder `ssh_key.reveal` (Agenten können Secrets bearbeiten oder rotieren, ohne Zugangsdaten im Klartext auslesen zu können)
- Kein `app.delete` oder `server.manage` (kein Löschen von Produktions-Apps oder Servern)
- Kein `backup.restore` oder `backup.delete` (kein Überschreiben von Live-Daten oder Entfernen von Wiederherstellungspunkten)

## 5. Ein-Klick-Client-Snippets ohne geleakte URL-Zugangsdaten

Für die Anbindung eines KI-Clients generiert Nitrobase kopierfertige Snippets (`src/features/tokens/mcp-snippets.ts`) für:

- **Claude Code:**
  ```sh
  claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
    --header 'Authorization: Bearer <TOKEN>'
  ```
- **Cursor / Claude Code `.mcp.json`:**
  ```json
  {
    "mcpServers": {
      "nitrobase": {
        "type": "http",
        "url": "https://panel.example.com/api/mcp",
        "headers": {
          "Authorization": "Bearer <TOKEN>"
        }
      }
    }
  }
  ```

Zwei kleine Hardening-Details (`c048b5f`): `publicBaseUrl()` entfernt jegliches `user:pass@`, Query-Strings oder Fragmente, bevor die Endpunkt-URL zusammengebaut wird, und Snippets, die auf der Festplatte gespeichert werden (`fileHoldsToken: true`), zeigen einen ausdrücklichen Warnhinweis an, dass die Datei ein aktives Bearer-Token enthält.

## Meine Checkliste für die Integration eines MCP-Servers in eine bestehende Plattform

- [ ] MCP-Tools direkt aus der typisierten REST-/RPC-Registry generieren, damit Schemas, Auth und Audit-Logs niemals auseinanderlaufen
- [ ] `tools/list` anhand der Berechtigungen des Tokens filtern, statt alle Tools offenzulegen und erst beim Aufruf abzulehnen
- [ ] Streamable HTTP zustandslos halten und JSON-RPC-Batch-Arrays ablehnen, damit Rate-Limits im Verhältnis 1:1 zu den Requests bleiben
- [ ] Least-Privilege-Presets für KI-Agenten mitliefern, die Deployments und das Rotieren von Secrets erlauben, aber das Auslesen von Secrets sowie destruktives Löschen blockieren
- [ ] Nutzer immer warnen, wenn ein generiertes MCP-Konfigurations-Snippet ein Bearer-Token in einer lokalen Datei speichert

Einem KI-Agenten 65 Infrastruktur-Tools an die Hand zu geben ist nur dann praxistauglich, wenn die Berechtigungsgrenze vom Server durchgesetzt wird – und nicht von einer höflichen Zeile in einem System-Prompt.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
