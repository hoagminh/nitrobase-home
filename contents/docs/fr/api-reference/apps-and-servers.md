---
title: Points de terminaison de l'API REST
description: "Référence complète des points de terminaison /api/v1 de Nitrobase pour les serveurs, applications, modèles, sauvegardes, surveillance et tâches."
---

Tous les points de terminaison ci-dessous sont relatifs à `https://<your-panel>/api/v1` et nécessitent `Authorization: Bearer nbk_...`. Chaque point de terminaison est également exposé automatiquement en tant qu'outil MCP (à l'exception du streaming SSE).

## Serveurs & Surveillance

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/servers` | `server.view` | Lister les serveurs de l'équipe. |
| `GET` | `/servers/{serverId}` | `server.view` | Obtenir les détails d'un serveur. |
| `GET` | `/servers/{serverId}/health` | `server.view` | Dernier instantané de santé (CPU, mémoire, disque, charge), nombre d'applications/bases de données et seuils d'alerte. |
| `GET` | `/servers/{serverId}/metrics/{range}` | `monitoring.view` | Historique des métriques agrégées sur `range` (`1h`, `24h` ou `7d`). |

## Modèles

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/templates` | `app.view` | Lister les modèles déployables, les entrées modifiables, les prérequis et les indicateurs `advanced`. |
| `GET` | `/templates/{templateId}/versions` | `app.view` | Lister les versions stables et `defaultRef` pour un modèle. |

## Applications

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps` | `app.view` | Lister les applications de l'équipe. |
| `POST` | `/apps/preflight` | `app.deploy` | Vérification préalable en lecture seule pour une nouvelle application de la marketplace (`{ ok, checks }`). |
| `POST` | `/apps` | `app.deploy` | Créer et déployer une application issue d'un modèle de la marketplace (exécute d'abord la vérification préalable ; retourne `{ appId, deploymentId }`). |
| `GET` | `/apps/{appId}` | `app.view` | Obtenir l'aperçu de l'application (domaines, services ; secrets masqués). |
| `GET` | `/apps/{appId}/env` | `app.view` | Obtenir le texte `.env` et les métadonnées des variables avec toutes les valeurs secrètes masquées. |
| `POST` | `/apps/{appId}/logs` | `app.view` | Lire les `tail` dernières lignes de journaux des conteneurs (filtrées optionnellement par `service` et `timestamps`), avec les secrets masqués. |
| `GET` | `/apps/{appId}/deployments` | `app.view` | Lister les 50 derniers déploiements de l'application (du plus récent au plus ancien). |
| `POST` | `/apps/{appId}/deploy` | `app.deploy` | Sans `version` : redéployer le commit épinglé. Avec `version` : mettre à jour vers cette version (`backupFirst`, `confirmDowngrade` en option). |
| `POST` | `/apps/{appId}/redeploy` | `app.deploy` | Redéployer l'application sur son commit épinglé. |
| `POST` | `/apps/{appId}/start` | `app.deploy` | Démarrer l'application arrêtée ou un seul `service` (`{ service? }`). |
| `POST` | `/apps/{appId}/stop` | `app.deploy` | Arrêter l'application (données conservées) ou un seul `service` (`{ service? }`). |
| `POST` | `/apps/{appId}/restart` | `app.deploy` | Redémarrer l'application ou un seul `service` (`{ service? }`). |

## Variables d'environnement, secrets de service & ports publiés

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/apps/{appId}/env` | `app.env.edit` | Mettre à jour les variables `.env` de l'application (retourne les secrets masqués). |
| `POST` | `/apps/{appId}/env/rotate` | `app.env.edit` | Effectuer la rotation d'une variable d'environnement générée de l'application. |
| `POST` | `/apps/{appId}/env/rotate-hook` | `app.env.edit` | Réexécuter le hook post-rotation d'une variable. |
| `GET` | `/apps/{appId}/services/{service}/env` | `app.view` | Obtenir les variables d'environnement d'un service spécifique (secrets masqués). |
| `POST` | `/apps/{appId}/services/{service}/env` | `app.env.edit` | Mettre à jour les variables d'environnement d'un service spécifique. |
| `POST` | `/apps/{appId}/ports` | `app.env.edit` | Définir les ports hôtes publiés pour l'application (nécessite `acknowledged: true`). |

## Domaines & vérifications DNS/TLS

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/domains` | `app.view` | Lister tous les domaines de toutes les applications de l'équipe. |
| `POST` | `/apps/{appId}/domains` | `domain.manage` | Ajouter un domaine à une application (utilise par défaut `service`/`port` du domaine principal s'ils sont omis). |
| `POST` | `/apps/{appId}/domains/{domainId}/remove` | `domain.manage` | Supprimer un domaine d'une application. |
| `POST` | `/apps/{appId}/domains/{domainId}/primary` | `domain.manage` | Définir un domaine comme domaine principal de l'application. |
| `POST` | `/apps/{appId}/domains/check` | `app.view` | Vérifier la résolution DNS et le statut TLS des domaines d'une application (`readOnlyHint: true`). |

## Applications Git, identifiants, releases & webhooks

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/git/inspect` | `app.deploy` | Inspecter un dépôt Git et détecter les paramètres de build (`readOnlyHint: true`). |
| `POST` | `/git/credentials/deploy-key` | `app.deploy` | Créer un identifiant de clé de déploiement SSH pour les dépôts Git. |
| `POST` | `/git/credentials/token` | `app.deploy` | Créer un identifiant de jeton d'accès personnel HTTPS pour les dépôts Git. |
| `POST` | `/git/apps/preflight` | `app.deploy` | Vérification préalable en lecture seule pour une nouvelle application Git (`readOnlyHint: true`). |
| `POST` | `/git/apps` | `app.deploy` | Créer et déployer une application Git (exécute d'abord la vérification préalable ; nécessite `acknowledged: true`). |
| `GET` | `/apps/{appId}/git` | `app.view` | Obtenir la source Git, le build et la configuration du webhook d'une application. |
| `GET` | `/apps/{appId}/git/releases` | `app.view` | Lister l'historique des releases Git d'une application. |
| `GET` | `/apps/{appId}/git/deliveries` | `app.view` | Lister les livraisons récentes de webhooks Git pour une application. |
| `POST` | `/apps/{appId}/git/deploy` | `app.deploy` | Déclencher un build et un déploiement Git pour une branche ou un commit. |
| `POST` | `/apps/{appId}/git/rollback` | `app.deploy` | Revenir à une release précédente pour une application Git. |
| `POST` | `/apps/{appId}/git/source` | `app.source.manage` | Mettre à jour l'URL du dépôt Git, la branche ou l'identifiant. |
| `POST` | `/apps/{appId}/git/build` | `app.source.manage` | Mettre à jour la stratégie de build (`Dockerfile`, `Railpack`, `Static`) et les options de build. |
| `POST` | `/apps/{appId}/git/build-secrets` | `app.source.manage` | Mettre à jour les secrets de build pour une application Git. |
| `POST` | `/apps/{appId}/git/webhook` | `app.source.manage` | Activer ou configurer le webhook de push Git pour une application. |
| `POST` | `/apps/{appId}/git/webhook/rotate` | `app.source.manage` | Effectuer la rotation du secret du webhook Git pour une application. |

## Bases de données autonomes, liaisons, console & utilisateurs

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/databases/engines` | `database.view` | Lister les moteurs de bases de données pris en charge, les versions et les valeurs par défaut. |
| `GET` | `/databases` | `database.view` | Lister les bases de données autonomes de l'équipe. |
| `GET` | `/databases/{databaseId}` | `database.view` | Obtenir les détails d'une base de données autonome. |
| `GET` | `/databases/{databaseId}/size` | `database.view` | Obtenir l'utilisation actuelle du disque et les métriques de taille d'une base de données. |
| `POST` | `/databases` | `database.manage` | Créer et provisionner une base de données autonome (utilise par défaut la version du moteur pour `version`). |
| `POST` | `/databases/{databaseId}/upgrade` | `database.manage` | Mettre à niveau une base de données autonome vers une version plus récente. |
| `GET` | `/apps/{appId}/databases` | `app.view` | Lister les bases de données autonomes liées à une application. |
| `POST` | `/databases/{databaseId}/links` | `database.manage` | Lier une base de données à une application (utilise par défaut la variable d'URL du moteur pour `urlEnv`). |
| `POST` | `/databases/links/{linkId}/unlink` | `database.manage` | Dissocier une base de données d'une application. |
| `POST` | `/databases/{databaseId}/query` | `database.manage` | Exécuter une requête en lecture seule sur une base de données (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/execute` | `database.write` | Exécuter une instruction d'écriture/DDL sur une base de données (`destructiveHint: true`). |
| `POST` | `/databases/{databaseId}/users/list` | `database.manage` | Lister les bases de données et les utilisateurs dans une instance de base de données (`readOnlyHint: true`). |
| `POST` | `/databases/{databaseId}/databases` | `database.manage` | Créer une base de données logique dans une instance de base de données. |
| `POST` | `/databases/{databaseId}/users` | `database.write` | Créer un utilisateur/rôle de base de données. |
| `POST` | `/databases/{databaseId}/grants` | `database.write` | Accorder des privilèges à un utilisateur de base de données. |
| `POST` | `/databases/{databaseId}/drop` | `database.write` | Supprimer une base de données logique ou un utilisateur d'une instance. |

## Sauvegardes & Tâches

| Méthode | Chemin | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/apps/{appId}/backups` | `backup.view` | Lister les sauvegardes d'une application (de la plus récente à la plus ancienne). |
| `POST` | `/apps/{appId}/backups` | `backup.create` | Démarrer une sauvegarde immédiate (`{ destinationId? }` ; utilise par défaut la destination de la planification). |
| `POST` | `/backups/{backupId}/drills` | `backup.drill` | Lancer un restore drill dans une copie jetable masquée (`{ serverId? }` ; retourne `{ drillId, deploymentId }`). |
| `GET` | `/apps/{appId}/drills` | `backup.view` | Lister les restore drills d'une application (du plus récent au plus ancien) avec statut et résumé des contrôles. |
| `GET` | `/drills/{drillId}` | `backup.view` | Obtenir un restore drill avec tous les contrôles détaillés (`archive`, `volume`, `path`, `database`, `table`, `cleanup`). |
| `GET` | `/backups/destinations` | `backup.view` | Lister les destinations de sauvegarde de l'équipe (`{ id, name, type }`, sans identifiants). |
| `GET` | `/jobs` | `server.view` | Lister les tâches récentes de l'équipe (déploiements, sauvegardes, actions serveur). |
| `GET` | `/jobs/{jobId}` | `server.view` | Obtenir le statut et les détails d'une tâche unique. |
| `GET` | `/jobs/{jobId}/stream` | `server.view` | Diffuser les journaux de tâche en direct via Server-Sent Events (SSE). |

## Exemples de requêtes

```bash
# List apps
curl -H "Authorization: Bearer $TOKEN" https://panel.example.com/api/v1/apps

# Trigger a redeploy (returns { "deploymentId": "..." })
curl -X POST -H "Authorization: Bearer $TOKEN" \
  https://panel.example.com/api/v1/apps/<appId>/redeploy

# Read last 100 masked log lines
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tail": 100}' \
  https://panel.example.com/api/v1/apps/<appId>/logs
```
