---
title: "Nitrobase v0.3.0 : Exercices de restauration automatisÃ©s & 68 outils MCP"
description: "VÃ©rifiez que vos sauvegardes PostgreSQL et Supabase se restaurent proprement grÃ¢ce aux Restore Drills isolÃ©s, aux notifications multilingues et aux outils MCP."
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

Une sauvegarde jamais testÃ©e n'est qu'un espoir. Avec **Nitrobase v0.3.0**, nous introduisons les **Automated Restore Drills** pour valider vos sauvegardes de bout en bout dans un conteneur isolÃ©.

## Pourquoi les Restore Drills sont essentiels

1. DÃ©marre un conteneur PostgreSQL Ã©phÃ©mÃ¨re sur votre VPS.
2. Restaure la derniÃ¨re sauvegarde chiffrÃ©e dans cette instance isolÃ©e.
3. ExÃ©cute des vÃ©rifications d'intÃ©gritÃ© sur la base restaurÃ©e.
4. Nettoie le conteneur temporaire et enregistre le rapport.

:::tip[Aucun impact en production]
Les exercices de restauration s'exÃ©cutent dans un conteneur Docker isolÃ© sans jamais interrompre vos bases de donnÃ©es en production.
:::

## DÃ©clencher un exercice via l'API

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## Mettre Ã  jour vers la v0.3.0

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

Rejoignez notre [communautÃ© Discord](https://discord.gg/MAxGYSTFY) ou consultez la [documentation Restore Drills](/fr/docs/backup-recovery/restore-drills).
