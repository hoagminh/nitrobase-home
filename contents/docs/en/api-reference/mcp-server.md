---
title: MCP Server (AI Agents)
description: Connect AI coding agents like Claude Code and Cursor to Nitrobase via the stateless Streamable HTTP MCP server at /api/mcp.
---

Nitrobase includes a built-in **Model Context Protocol (MCP)** server at `/api/mcp` (stateless **Streamable HTTP** transport, JSON responses, single JSON-RPC message per `POST`), authenticated with the same `nbk_...` API tokens as the REST API.

## Connecting Claude Code

```bash
claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
  --header "Authorization: Bearer nbk_..."
```

## Connecting Cursor or Other MCP Clients

Add the server to your **user-level** MCP config (for example `~/.cursor/mcp.json`):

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

:::caution[Never Commit API Tokens]
An MCP JSON config containing an `nbk_...` token holds a live secret. Keep it in your user-level config (such as `~/.cursor/mcp.json`)—never in a repository's `.mcp.json`, and never commit it to Git. `claude mcp add` stores credentials in your local Claude Code config.
:::

In the Nitrobase UI, **Settings → API tokens** provides a **Connect an AI agent** panel with ready-to-copy snippets for Claude Code and JSON MCP clients (pre-filled during a new token's one-time reveal).

## Recommended Token Presets

- **AI agent (read-only):** Grants `server.view`, `app.view`, `backup.view`, `monitoring.view`, and `database.view`. Exposes all passive read-only tools across servers, apps, domains, Git metadata, standalone databases, templates, backups, restore drills, and jobs (dry-run/container probes such as `preflight_app`, `preflight_git_app`, `inspect_git_repo`, `query_database`, and `list_database_users` require their action permission).
- **AI agent (operator):** Adds `app.deploy`, `backup.create`, `backup.drill`, `app.env.edit`, `app.source.manage`, `domain.manage`, `database.manage`, and `database.write`—enabling full lifecycle operations for marketplace apps, Git apps, environment variables/ports, domains, standalone databases, backups, and restore drills across all 68 MCP tools, while keeping `*.reveal` and destructive infrastructure permissions (`app.delete`, `app.move`, `backup.restore`, `server.manage`) excluded.

## How MCP Tools Work

- **Auto-generated from REST:** Every non-streaming `/api/v1` route becomes a snake_case MCP tool (`listApps` → `list_apps`, `deployApp` → `deploy_app`, `getJob` → `get_job`).
- **Permission-scoped visibility:** An agent only sees the tools its token is permitted to call.
- **Safety annotations:** Read-only tools are marked `readOnlyHint: true`; mutating tools are marked `destructiveHint: true` (except additive/non-destructive tools such as `backup_app` and `start_backup_drill`), prompting most MCP clients to ask for confirmation before running them.
- **Async jobs:** Tools that start background work return a job ID (`deploymentId`)—agents poll `get_job` until completion.
- **Full auditing & rate limiting:** Every tool call runs through the same rate limiter and audit logger as REST requests, tagged with `channel: mcp`.
