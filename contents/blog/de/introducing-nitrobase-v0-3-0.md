---
title: "Nitrobase v0.3.0: Automatisierte Restore Drills & 68 MCP-Tools"
description: "ÃœberprÃ¼fen Sie Ihre PostgreSQL- und Supabase-Backups mit isolierten Restore Drills, mehrsprachigen Benachrichtigungen und erweiterten KI-Agent-Tools."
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

Ein Backup, das nie getestet wurde, ist nur Hoffnung. Mit **Nitrobase v0.3.0** fÃ¼hren wir **Automated Restore Drills** ein, um jedes Backup in einem isolierten Container Ende-zu-Ende zu prÃ¼fen.

## Warum automatisierte Restore Drills wichtig sind

1. Startet einen temporÃ¤ren PostgreSQL-Container auf Ihrem VPS.
2. Stellt das neueste verschlÃ¼sselte Backup in dieser isolierten Instanz wieder her.
3. FÃ¼hrt IntegritÃ¤ts- und GesundheitsprÃ¼fungen durch.
4. RÃ¤umt den temporÃ¤ren Container automatisch auf und protokolliert das Ergebnis.

:::tip[Keine Auswirkung auf Produktion]
Restore Drills laufen vollstÃ¤ndig isoliert. Ihre produktiven PostgreSQL- oder Supabase-Datenbanken werden nicht unterbrochen.
:::

## Drill per API auslÃ¶sen

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## Auf v0.3.0 aktualisieren

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

Besuchen Sie unsere [Discord-Community](https://discord.gg/MAxGYSTFY) oder lesen Sie die [Restore-Drills-Dokumentation](/de/docs/backup-recovery/restore-drills).
