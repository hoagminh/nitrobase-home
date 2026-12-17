---
title: Alertes et notifications
description: Configurez des canaux Email (SMTP), Discord, Slack, Telegram et Webhook signés par HMAC avec déduplication et abonnements aux événements.
---

Configurez les canaux de notification sous **Settings → Notifications** (permission `notification.manage`) pour recevoir des alertes en temps réel concernant les tâches, les sauvegardes, les seuils de surveillance, les certificats TLS, les mises à jour et les événements de sécurité.

## Canaux pris en charge

| Canal | Configuration | Notes |
| :--- | :--- | :--- |
| **Email (SMTP)** | Hôte, port (`587`/`465`), sécurité (`STARTTLS`, `TLS` ou `None` sur réseau privé), identifiants, adresses expéditeur/destinataire. | Prend en charge les listes de destinataires séparées par des virgules. |
| **Discord** | URL du Webhook de salon Discord. | HTTPS public par défaut ; option réseau privé disponible. |
| **Slack** | URL du Slack Incoming Webhook. | HTTPS public par défaut ; option réseau privé disponible. |
| **Telegram** | Jeton de bot (via `@BotFather`) et ID de chat numérique ou `@channelname`. | Le bot doit être membre du chat/canal cible. |
| **Webhook** | URL du point de terminaison + secret de signature hexadécimal de 64 caractères généré automatiquement. | Envoie un `POST` JSON signé avec HMAC-SHA256 dans l'en-tête `x-nitrobase-signature` (`x-nitrobase-timestamp`, `x-nitrobase-event`, `x-nitrobase-delivery`). |

## Catégories d'événements

Chaque canal vous permet de choisir les événements auxquels vous abonner :

- **Tâches :** Échecs et réussites de déploiement/tâche, échecs et déploiements de build Git, échecs/omissions de tâches planifiées, webhooks push rejetés.
- **Sauvegardes :** `backup.failed`, `backup.drill_failed` (activé par défaut, y compris pour les drills planifiés refusés), `backup.drill_passed` (sur activation), `backup.stale` (aucune sauvegarde réussie dans `BACKUP_STALE_DAYS`, 2 jours par défaut).
- **Surveillance :** `alert.opened`, `alert.resolved`, `server.unreachable`, `server.reachable`.
- **Domaines et certificats :** `cert.expiring` (dans les 14 jours), `cert.error`.
- **Mises à jour :** `app.update_available`, `app.update_rolled_back`, `app.update_failed`.
- **Sécurité (Critique) :** `security.new_login` (connexion depuis un nouvel appareil/IP), `security.2fa_disabled` et `security.secret_revealed` (sur activation).

## Fiabilité et protection contre les tempêtes d'alertes

- **Nouvelles tentatives :** Les envois échoués sont réessayés jusqu'à `4` fois (`NOTIFY_MAX_ATTEMPTS`) avec un délai exponentiel à partir de `5s`.
- **Déduplication et limitation de débit :** Les notifications `(event, subject)` identiques sur un canal sont dédupliquées pendant `30` minutes (`NOTIFY_DEDUPE_WINDOW_MS`), avec un plafond de `30` envois/heure par canal (`NOTIFY_RATE_LIMIT`).
- **Contournement critique :** Les événements de sécurité (`security.new_login`, `security.2fa_disabled`, `security.secret_revealed`) ne sont **jamais** dédupliqués ni limités en débit afin qu'une tempête d'alertes ne puisse jamais masquer un incident de sécurité.
- **Localisation :** Les messages de notification utilisent `NOTIFY_LOCALE` (`en` par défaut, prend en charge `en`, `vi`, `de`, `fr`). L'historique de livraison est conservé pendant `30` jours.
