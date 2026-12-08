---
title: "Surveillance, journaux et terminal web"
description: Télémétrie en direct des serveurs et des conteneurs, agrégations de métriques, règles d'alerte intégrées, streaming de journaux en direct et terminaux web xterm.js.
---

Nitrobase collecte la télémétrie des serveurs et des conteneurs directement via SSH ou exécution locale sur l'hôte — sans Prometheus, Grafana ni agent hôte externe.

## Surveillance des serveurs et des conteneurs

- **Boucle de collecte :** Interroge chaque serveur prêt toutes les `15s` (`MONITORING_INTERVAL_MS`, activable via `MONITORING_ENABLED=true`) pour récupérer le CPU, la charge moyenne, la mémoire, le swap, l'utilisation disque, les E/S réseau et les statistiques/statuts par conteneur.
- **Rétention et agrégations :** Les échantillons bruts sont conservés pendant `24` heures (`METRICS_RAW_RETENTION_HOURS`) et agrégés en tranches de `5` minutes conservées pendant `7` jours (`METRICS_ROLLUP_RETENTION_DAYS`), alimentant les graphiques d'historique `1h`, `24h` et `7d`.
- **Règles d'alerte intégrées :**
  - **Utilisation du disque :** S'ouvre à `85%` (`ALERT_DISK_PERCENT`), se résout en dessous de `80%` (`ALERT_HYSTERESIS_PERCENT=5`).
  - **Utilisation de la mémoire :** S'ouvre à `90%` (`ALERT_MEMORY_PERCENT`), se résout en dessous de `85%`.
  - **Boucles de redémarrage :** Se déclenche lorsqu'un conteneur redémarre `3` fois en `10` minutes (`ALERT_RESTART_LOOP_COUNT`, `ALERT_RESTART_LOOP_WINDOW_MINUTES`).
  - **OOM kills et services arrêtés :** Détectés directement depuis l'inspection du conteneur.
  - **Serveur inaccessible :** Se déclenche après `3` échecs consécutifs (`ALERT_UNREACHABLE_FAILURES`).
  - **Auto-réparation du réseau proxy :** Répare automatiquement les conteneurs détachés de `nitrobase-network`, ou déclenche une alerte `network_flap` après `3` tentatives de réparation consécutives (`NETWORK_REPAIR_MAX_ATTEMPTS`).

## Journaux de conteneurs en direct

Diffusez stdout/stderr des conteneurs en temps réel dans le navigateur (`/api/apps/<appId>/logs`) ou récupérez les dernières lignes masquées via l'API REST ou le serveur MCP (`POST /api/v1/apps/{appId}/logs`). Les valeurs secrètes sont automatiquement masquées avant de quitter le serveur. Jusqu'à `4` flux de journaux simultanés par utilisateur (`APP_LOG_STREAMS_PER_USER`) sont pris en charge.

## Terminal web interactif

Ouvrez un terminal PTY interactif complet propulsé par **xterm.js** via WebSockets :

- **Terminal serveur** (permission `server.terminal`) : Accès shell direct sur un VPS géré ou sur Localhost.
- **Terminal conteneur** (permission `app.terminal`) : Shell interactif `docker exec` dans n'importe quel conteneur d'application en cours d'exécution.
- **Sécurité :** Les sessions sont revalidées toutes les `30s` (`SESSION_REVALIDATE_INTERVAL_MS`), fermées immédiatement si la session de l'utilisateur est révoquée, déconnectées après `30` minutes d'inactivité (`TERMINAL_IDLE_TIMEOUT_MS`) et enregistrées dans le journal d'audit.
