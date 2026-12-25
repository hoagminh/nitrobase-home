---
title: "Nitrobase v0.3.0: Automatisierte Restore Drills & 68 MCP-Tools"
description: "Überprüfen Sie Ihre PostgreSQL- und Supabase-Backups mit isolierten Restore Drills, mehrsprachigen Benachrichtigungen und erweiterten KI-Agent-Tools."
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

Ein Backup, das nie getestet wurde, ist nur Hoffnung. Mit **Nitrobase v0.3.0** führen wir **Automated Restore Drills** ein, um jedes Backup in einem isolierten Container Ende-zu-Ende zu prüfen.

## Warum automatisierte Restore Drills wichtig sind

1. Startet einen temporären PostgreSQL-Container auf Ihrem VPS.
2. Stellt das neueste verschlüsselte Backup in dieser isolierten Instanz wieder her.
3. Führt Integritäts- und Gesundheitsprüfungen durch.
4. Räumt den temporären Container automatisch auf und protokolliert das Ergebnis.

:::tip[Keine Auswirkung auf Produktion]
Restore Drills laufen vollständig isoliert. Ihre produktiven PostgreSQL- oder Supabase-Datenbanken werden nicht unterbrochen.
:::

## Drill per API auslösen

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## 68 MCP-Tools & Mehrsprachige Benachrichtigungen

Nitrobase v0.3.0 erweitert den integrierten MCP-Server auf **68 Tools**, sodass KI-Agenten den Serverstatus prüfen, Restore Drills auslösen und App-Deployments sicher mit RBAC-Berechtigungen verwalten können.

Darüber hinaus unterstützen Webhook- und Alarmbenachrichtigungen jetzt `NOTIFY_LOCALE` für `en`, `vi`, `de` und `fr` – passend zur bevorzugten Sprache Ihres Teams.

## Auf v0.3.0 aktualisieren

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

Besuchen Sie unsere [Discord-Community](https://discord.gg/C6vPwEpNV7) oder lesen Sie die [Restore-Drills-Dokumentation](/de/docs/backup-recovery/restore-drills).
