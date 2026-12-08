---
title: Streaming des journaux de tâches en temps réel (SSE)
description: Diffusez en direct les journaux de déploiement, de build et de sauvegarde via Server-Sent Events (SSE) avec reprise par Last-Event-ID.
---

Les points de terminaison modificateurs tels que deploy, redeploy, start, stop, restart, création d'application et sauvegarde renvoient immédiatement un identifiant de tâche (`deploymentId`). Vous pouvez soit interroger `GET /api/v1/jobs/{jobId}`, soit diffuser les journaux en direct en temps réel via **Server-Sent Events (SSE)**.

## Point de terminaison

```http
GET /api/v1/jobs/{jobId}/stream
Authorization: Bearer nbk_...
Accept: text/event-stream
```

Nécessite la permission `server.view`.

## Exemple avec `curl`

```bash
curl -N -H "Authorization: Bearer $TOKEN" \
  https://panel.example.com/api/v1/jobs/<jobId>/stream
```

## Comportement du flux d'événements

- **Événements `log` :** Émis au fur et à mesure que les lignes de journal de la tâche sont produites (mis en mémoire tampon jusqu'à `JOB_MEMORY_LINES=2000` et vidés par lots dans PostgreSQL).
- **Événement `complete` :** Envoyé une fois la tâche terminée (réussie, échouée ou annulée), après quoi le flux se ferme.
- **Heartbeat :** Des battements de maintien de connexion périodiques toutes les `15s` (`SSE_HEARTBEAT_MS`) empêchent les proxys de fermer les connexions inactives lors de longs téléchargements d'images ou de builds.
- **Reprise :** Passez l'en-tête `Last-Event-ID` lors de la reconnexion pour reprendre à partir de la dernière ligne de journal reçue sans perdre de sortie.
