---
title: Bases de données autonomes
description: Déployez et gérez PostgreSQL, MySQL, MariaDB, Valkey et MongoDB avec consoles web, chaînes de connexion et liaison privée aux applications.
---

Sous **Données → Bases de données**, Nitrobase vous permet de déployer des serveurs de bases de données autonomes basés sur les images Docker officielles, avec sauvegardes automatisées, consoles de requête intégrées au navigateur et liaison privée aux applications.

## Moteurs pris en charge

| Moteur | Version par défaut | Versions disponibles | Port par défaut | Console | Gestion des utilisateurs / BDD | Politique de mise à niveau sur place |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **PostgreSQL** | `18.6` | `18.6`, `17.11`, `16.15`, `15.19`, `14.24` | `5432` | SQL (`psql`) | Oui (avec propriétaires de BDD) | Correctif dans la version majeure (rollback `redeploy`) |
| **MySQL** | `8.4.11` | `8.4.11`, `9.7.2` | `3306` | SQL (`mysql`) | Oui | Correctif dans la version majeure (rollback `redeploy`) |
| **MariaDB** | `11.8.9` | `11.8.9`, `11.4.13`, `10.11.19` | `3306` | SQL (`mariadb`) | Oui | En avant (rollback `restore`) |
| **Valkey** | `9.1.2` | `9.1.2`, `9.0.6`, `8.1.10` | `6379` | Redis (`valkey-cli`) | Mot de passe unique | En avant (rollback `restore`) |
| **MongoDB** | `8.0.32` | `8.0.32`, `9.0.2` | `27017` | JSON (`mongosh`) | Utilisateur/BDD par défaut | Correctif dans la version majeure (rollback `redeploy`) |

:::note[Confidentialité réseau par défaut]
Les bases de données autonomes ne sont **pas** routées via Traefik et s'exécutent par défaut sur un réseau Docker `internal`. Si vous avez besoin d'un accès externe, activez explicitement le port hôte publié sous **Paramètres → Ports publiés** (ou connectez-vous via un tunnel SSH).
:::

## Lier des bases de données aux applications

Au lieu d'exposer publiquement les ports de base de données, liez directement une base de données à n'importe quelle application sur le même serveur :

1. Ouvrez la base de données et accédez à l'onglet **Liaisons** (ou liez-la depuis les paramètres de l'application).
2. Nitrobase crée un réseau bridge isolé (`nitrobase-link-<id>`) et attache uniquement le conteneur de la base de données et les conteneurs de l'application liée par nom de conteneur (ainsi une base de données nommée `db` n'entre jamais en conflit avec le propre service `db` d'une application).
3. Nitrobase injecte automatiquement les variables d'environnement de connexion — par défaut l'URL de connexion (`DATABASE_URL`, `REDIS_URL` ou `MONGODB_URL`) et, en option, les composants individuels (`PGHOST`/`PGPORT`/etc., `MYSQL_*`, `REDIS_*`, `MONGODB_*`).
4. Pour les moteurs avec gestion des utilisateurs (PostgreSQL, MySQL, MariaDB), vous pouvez lier des applications avec un identifiant dédié à privilèges minimaux ou avec l'identifiant principal (nécessite `database.write`).

## Console web intégrée

Chaque base de données inclut une console web auditée dans le tableau de bord :

- **Console SQL (PostgreSQL / MySQL / MariaDB) :** S'exécute par défaut en mode lecture seule dans une transaction `READ ONLY` avec un délai d'expiration de requête de 15 secondes (`DATABASE_CONSOLE_TIMEOUT_MS`) et une limite de 500 lignes (`DATABASE_CONSOLE_MAX_ROWS`). Les instructions d'écriture nécessitent la permission `database.write`.
- **Console de commandes (Valkey / MongoDB) :** Exécute une commande ou un document de commande JSON par exécution (`SCAN` au lieu de `KEYS` en mode lecture seule pour Valkey).
- **Limites de débit et de concurrence :** Jusqu'à 2 exécutions simultanées de console et 60 exécutions par minute par membre/jeton.

## Sauvegardes et mises à niveau

Chaque moteur utilise sa stratégie de sauvegarde cohérente native (dump de cluster `postgres`, `mysql`, `mariadb`, instantané RDB `redis`, archive `mongodb`). Le moteur et la version sont stockés sous la forme `<engine>@<tag>` (par ex. `postgres@18.6`) afin que les sauvegardes, restaurations, clones et déplacements de serveur conservent la version exacte.
