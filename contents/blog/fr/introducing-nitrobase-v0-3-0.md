---
title: "Nitrobase v0.3.0 : Exercices de restauration automatisés & 68 outils MCP"
description: "Vérifiez que vos sauvegardes PostgreSQL et Supabase se restaurent proprement grâce aux Restore Drills isolés, aux notifications multilingues et aux outils MCP."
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

Une sauvegarde jamais testée n'est qu'un espoir. Avec **Nitrobase v0.3.0**, nous introduisons les **Automated Restore Drills** pour valider vos sauvegardes de bout en bout dans un conteneur isolé.

## Pourquoi les Restore Drills sont essentiels

1. Démarre un conteneur PostgreSQL éphémère sur votre VPS.
2. Restaure la dernière sauvegarde chiffrée dans cette instance isolée.
3. Exécute des vérifications d'intégrité sur la base restaurée.
4. Nettoie le conteneur temporaire et enregistre le rapport.

:::tip[Aucun impact en production]
Les exercices de restauration s'exécutent dans un conteneur Docker isolé sans jamais interrompre vos bases de données en production.
:::

## Déclencher un exercice via l'API

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## 68 outils MCP & Notifications multilingues

Nitrobase v0.3.0 étend également le serveur MCP intégré à **68 outils**, permettant aux agents IA de vérifier l'état des serveurs, de lancer des exercices de restauration et de gérer vos déploiements en toute sécurité grâce au contrôle d'accès RBAC.

De plus, les notifications et webhooks prennent désormais en charge `NOTIFY_LOCALE` en `en`, `vi`, `de` et `fr`, selon la langue préférée de votre équipe.

## Mettre à jour vers la v0.3.0

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

Rejoignez notre [communauté Discord](https://discord.gg/C6vPwEpNV7) ou consultez la [documentation Restore Drills](/fr/docs/backup-recovery/restore-drills).
