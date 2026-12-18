---
title: "Nitrobase v0.3.0: Automated Restore Drills & 68 MCP Tools"
description: "Verify that your PostgreSQL and Supabase backups actually restore cleanly with isolated restore drills, multi-locale notifications, and expanded AI agent tooling."
publishedAt: "2026-12-17"
author: "nitrobase"
category: "release"
tags:
  - "v0.3.0"
  - "restore-drills"
  - "postgresql"
  - "mcp"
coverImage: "/uploads/blog-v0-3-0-cover.jpg"
featured: true
draft: false
---

Backups you have never tested are just hope. In **Nitrobase v0.3.0**, we are introducing **Automated Restore Drills** so every backup can be verified end-to-end inside an isolated container before you ever need it in an emergency.

## Why Automated Restore Drills Matter

Traditional backup checks only verify that an archive file exists and is non-empty. A restore drill goes much further:

1. Spins up an ephemeral PostgreSQL container on your VPS.
2. Restores the latest encrypted backup archive into the isolated instance.
3. Runs health and integrity checks against the restored database.
4. Cleans up the temporary container and reports the drill result.

:::tip[Zero Impact on Production]
Restore drills run in a completely isolated Docker container and network. Your live PostgreSQL or Supabase workload is never paused or touched.
:::

## Triggering a Drill via API

You can schedule automated drills in the dashboard or trigger one on demand through the REST API:

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## 68 MCP Tools & Multi-Locale Notifications

Nitrobase v0.3.0 also expands the built-in MCP server to **68 tools**, allowing AI agents to inspect server health, trigger restore drills, and manage app deployments safely with RBAC permissions.

Additionally, webhook and alert notifications now support `NOTIFY_LOCALE` across `en`, `vi`, `de`, and `fr`â€”matching your team's preferred language.

## Upgrading to v0.3.0

Update your Nitrobase instance with a single command:

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

Have feedback or questions? Join our [Discord community](https://discord.gg/MAxGYSTFY) or check out the [Restore Drills documentation](/docs/backup-recovery/restore-drills).
