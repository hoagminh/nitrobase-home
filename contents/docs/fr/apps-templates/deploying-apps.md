---
title: Déployer des applications du marketplace
description: Déployez des modèles open source sélectionnés incluant Supabase, Appwrite, PocketBase, n8n, Plausible, Umami et RustFS.
---

Nitrobase est livré avec un marketplace intégré de modèles open source sélectionnés, définis sous `templates/`. Chaque modèle génère automatiquement des secrets robustes, passe par la politique de sécurité Compose de Nitrobase et inclut une configuration de sauvegarde et de contrôle de santé adaptée à l'application.

## Modèles disponibles sur le marketplace

| Modèle | Catégorie | Description |
| :--- | :--- | :--- |
| **Supabase** | Backend | Plateforme Postgres complète : base de données, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions et Studio. Prend en charge l'import et l'export avec Supabase Cloud. |
| **Appwrite** | Backend | Auth, bases de données, stockage, messagerie, temps réel et Appwrite Console (remarque : l'exécuteur d'exécution Functions/Sites est désactivé pour la sécurité de l'hôte car il nécessite l'accès au socket Docker). Prend en charge l'import/export avec Appwrite Cloud. |
| **PocketBase** | Backend | Backend en binaire unique compilé à partir des sommes de contrôle officielles vérifiées : base de données SQLite temps réel, authentification, stockage de fichiers et interface d'administration (`/_/`). |
| **Standalone Database** | Base de données | PostgreSQL, MySQL, MariaDB, Valkey ou MongoDB géré avec console web, chaînes de connexion et liaison aux applications. |
| **n8n** | Automatisation | Automatisation de workflows avec plus de 400 intégrations, étapes de code et agents IA sur Postgres (compte propriétaire et clé de chiffrement gérés automatiquement). |
| **Plausible** | Analytics | Analytics web respectueux de la vie privée sur ClickHouse et PostgreSQL (branches de version CE officielles). |
| **Umami** | Analytics | Analytics web sans cookies sur PostgreSQL (mot de passe administrateur par défaut automatiquement renouvelé au premier démarrage). |
| **RustFS** | Stockage | Stockage objet compatible S3 sous licence Apache-2.0 avec API S3 sur le domaine principal et console web sur `console.<domain>`. |
| **From Git Repository** | Personnalisé | Construisez et déployez votre propre code depuis une branche Git avec les builders Dockerfile, Railpack ou Static site. |
| **Custom Compose** | Personnalisé | Collez n'importe quel `docker-compose.yml` et déployez-le sous la même politique de sécurité et le même moteur de sauvegarde. |

## Flux de déploiement

1. Allez dans **Applications → Nouvelle application** et sélectionnez un modèle.
2. Choisissez un **Serveur** prêt et une **Version** (épinglée à un SHA de commit lors du déploiement pour des redéploiements reproductibles).
3. Configurez un **Domaine personnalisé** facultatif (laissez vide pour obtenir automatiquement un domaine HTTPS gratuit `*.sslip.io`) et les variables d'environnement modifiables.
4. Nitrobase exécute une **vérification préalable (Pre-flight check)** validant la disponibilité du serveur, les limites disque/RAM, les ports, la disponibilité du domaine et la politique compose avant de créer quoi que ce soit.
5. Cliquez sur **Déployer**. Nitrobase écrit `/etc/nitrobase/apps/<folder>/`, télécharge les images, démarre les conteneurs, attache les services routés à `nitrobase-network`, exécute les contrôles de santé HTTP et de stabilité, et affiche les identifiants générés dans le panneau **Identifiants** de l'application.

## Fonctionnalités post-déploiement

- **Éditeur d'environnement :** Modifiez les variables avec masquage automatique des secrets ; les variables `initial_only` sont figées après le premier déploiement ; les secrets `rotatable` peuvent être régénérés (avec des hooks SQL post-rotation facultatifs) et redéployés en un clic.
- **Limites de ressources :** Surchargez les limites de mémoire, les réservations souples et les cœurs CPU par service.
- **Ports publiés :** Publication opt-in de ports hôtes pour les modèles qui déclarent `[[ports]]` (désactivée par défaut, configurée sous **Paramètres → Ports publiés**).
- **Tâches planifiées :** Exécutez des tâches cron récurrentes dans n'importe quel conteneur d'application (onglet **Tâches**, jusqu'à 20 tâches par application, intervalle minimum de 5 minutes).
