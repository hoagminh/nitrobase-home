---
title: MCP-Server (KI-Agenten)
description: Verbinden Sie KI-Coding-Agenten wie Claude Code und Cursor über den zustandslosen Streamable-HTTP-MCP-Server unter /api/mcp mit Nitrobase.
---

Nitrobase enthält einen integrierten **Model Context Protocol (MCP)**-Server unter `/api/mcp` (zustandsloser **Streamable HTTP**-Transport, JSON-Antworten, einzelne JSON-RPC-Nachricht pro `POST`), der mit denselben `nbk_...`-API-Tokens wie die REST-API authentifiziert wird.

## Claude Code verbinden

```bash
claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
  --header "Authorization: Bearer nbk_..."
```

## Cursor oder andere MCP-Clients verbinden

Fügen Sie den Server zu Ihrer **benutzerweiten** MCP-Konfiguration hinzu (zum Beispiel `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "nitrobase": {
      "url": "https://panel.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer nbk_..."
      }
    }
  }
}
```

:::caution[API-Tokens niemals committen]
Eine MCP-JSON-Konfiguration mit einem `nbk_...`-Token enthält ein aktives Secret. Bewahren Sie sie in Ihrer benutzerweiten Konfiguration auf (z. B. `~/.cursor/mcp.json`) – niemals in der `.mcp.json` eines Repositorys, und committen Sie sie niemals nach Git. `claude mcp add` speichert Zugangsdaten in Ihrer lokalen Claude-Code-Konfiguration.
:::

In der Nitrobase-Oberfläche bietet **Settings → API tokens** ein Panel **Connect an AI agent** mit direkt kopierbaren Snippets für Claude Code und JSON-MCP-Clients (vorausgefüllt während der einmaligen Anzeige eines neuen Tokens).

## Empfohlene Token-Vorlagen

- **AI agent (read-only):** Gewährt `server.view`, `app.view`, `backup.view`, `monitoring.view` und `database.view`. Stellt alle passiven schreibgeschützten Tools für Server, Apps, Domains, Git-Metadaten, eigenständige Datenbanken, Templates, Backups, Restore Drills und Jobs bereit (Dry-Run-/Container-Probes wie `preflight_app`, `preflight_git_app`, `inspect_git_repo`, `query_database` und `list_database_users` erfordern ihre jeweilige Aktionsberechtigung).
- **AI agent (operator):** Fügt `app.deploy`, `backup.create`, `backup.drill`, `app.env.edit`, `app.source.manage`, `domain.manage`, `database.manage` und `database.write` hinzu – ermöglicht vollständige Lebenszyklus-Operationen für Marketplace-Apps, Git-Apps, Umgebungsvariablen/Ports, Domains, eigenständige Datenbanken, Backups und Restore Drills über alle 68 MCP-Tools hinweg, während `*.reveal` und destruktive Infrastruktur-Berechtigungen (`app.delete`, `app.move`, `backup.restore`, `server.manage`) ausgeschlossen bleiben.

## Funktionsweise der MCP-Tools

- **Automatisch aus REST generiert:** Jede nicht-streamende `/api/v1`-Route wird zu einem MCP-Tool im snake_case-Format (`listApps` → `list_apps`, `deployApp` → `deploy_app`, `getJob` → `get_job`).
- **Berechtigungsbasierte Sichtbarkeit:** Ein Agent sieht nur die Tools, die sein Token aufrufen darf.
- **Sicherheitsannotationen:** Schreibgeschützte Tools sind mit `readOnlyHint: true` markiert; verändernde Tools tragen `destructiveHint: true` (außer additiven/nicht-destruktiven Tools wie `backup_app` und `start_backup_drill`), wodurch die meisten MCP-Clients vor der Ausführung um Bestätigung bitten.
- **Asynchrone Jobs:** Tools, die Hintergrundarbeiten starten, geben eine Job-ID (`deploymentId`) zurück – Agenten fragen `get_job` bis zum Abschluss ab.
- **Vollständiges Auditing & Rate-Limiting:** Jeder Tool-Aufruf durchläuft denselben Rate-Limiter und Audit-Logger wie REST-Anfragen und ist mit `channel: mcp` markiert.
