---
title: "Équipes & Contrôle d'accès basé sur les rôles (RBAC)"
description: "Équipes multi-locataires, modèle de permissions, rôles, administrateurs d'instance et liens d'invitation dans Nitrobase."
---

Nitrobase est multi-locataire par conception. Chaque serveur, clé SSH, application, base de données autonome, destination de sauvegarde, canal de notification et jeton API appartient à une **Équipe (Team)**.

## Rôles d'équipe

Les rôles sont définis dans `src/config/permissions.ts` et classés hiérarchiquement (les membres de rang supérieur gèrent ceux de rang inférieur ; un administrateur ne peut pas rétrograder un propriétaire, et une équipe conserve toujours au moins un propriétaire) :

| Rôle | Rang | Capacités |
| :--- | :---: | :--- |
| **Owner** | 40 | Accès complet à toutes les permissions d'équipe, y compris renommer/supprimer l'équipe (`team.manage`) et gérer les propriétaires. |
| **Admin** | 30 | Toutes les permissions d'équipe sauf la suppression/le renommage de l'équipe (`team.manage`) et la gestion des propriétaires. Peut gérer les serveurs, clés SSH, membres, jetons API, destinations et notifications. |
| **Developer** | 20 | Déployer, redéployer, démarrer/arrêter/redémarrer des applications ; modifier et révéler les variables d'environnement/secrets des applications ; ouvrir les terminaux de conteneurs ; exécuter du SQL et gérer les bases de données (`database.manage`, `database.write`, `database.credentials.reveal`) ; gérer les domaines, sources Git, tâches planifiées et politiques de mise à jour ; créer, restaurer, exécuter des restore drills (`backup.drill`) et télécharger des sauvegardes ; consulter le journal d'audit. **Ne peut pas** gérer les serveurs, clés SSH, destinations de sauvegarde, canaux de notification, membres d'équipe, ni supprimer/déplacer des applications. |
| **Viewer** | 10 | Accès en lecture seule (`team.view`, `server.view`, `ssh_key.view`, `app.view`, `database.view`, `backup.view`, `monitoring.view`, `cloud_connection.view`). Tous les secrets et identifiants restent masqués. |

## Administrateurs d'instance

Le premier compte créé lors de la configuration initiale (First-Run Setup) est un **Administrateur d'instance**. Les permissions au niveau de l'instance (`instance.manage`) ne sont jamais accordées par un rôle d'équipe — elles appartiennent exclusivement aux administrateurs d'instance et couvrent :

- **Paramètres → Instance :** Domaine du panneau, configuration HTTPS et mises à niveau de Nitrobase depuis le panneau.
- **Auto-sauvegarde Nitrobase :** Création et téléchargement de sauvegardes chiffrées de la base de données du panneau.
- **Création d'équipes :** Contrôlée par `TEAM_CREATION` (`admins` par défaut, ou `everyone` pour autoriser tout utilisateur à créer des équipes supplémentaires).

## Inviter des membres d'équipe

1. Ouvrez **Paramètres → Équipe** et créez un lien d'invitation avec le rôle souhaité.
2. Les liens d'invitation expirent après `INVITE_TTL_HOURS` (par défaut **72 heures**).
3. Partagez l'URL d'invitation avec votre coéquipier (si `APP_URL` est défini, des URL absolues complètes sont générées).
4. Les actions d'équipe — y compris les invitations, changements de rôle et révélations de secrets — sont consignées dans le **Journal d'audit**.
