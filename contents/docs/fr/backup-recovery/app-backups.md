---
title: "Sauvegardes d'applications & Planifications"
description: "Sauvegardes cohérentes de bases de données et de volumes (.tar.zst), planifications automatisées, politiques de rétention, rattrapage et restaurations vérifiées."
---

Chaque application du marketplace, base de données autonome et application compose personnalisée peut être sauvegardée manuellement ou selon un calendrier récurrent, puis restaurée sur place ou clonée en tant que toute nouvelle application.

## Contenu d'une sauvegarde d'application

Les sauvegardes d'applications sont construites sur le serveur de l'application par un conteneur d'outils jetable isolé (`nitrobase-backup-tools`, sans réseau, sans `MKNOD`) sous forme d'archive compressée avec zstd (`.tar.zst`, `BACKUP_ZSTD_LEVEL=6`) et téléversée via `rclone` :

- `manifest.json` : ID de l'application, version du modèle, SHA du commit épinglé, ainsi que la somme de contrôle SHA-256 et la taille en octets de chaque membre de l'archive.
- `env.enc` : Le fichier `.env` de l'application et les secrets des services, chiffrés avec `ENCRYPTION_KEY` (AES-256-GCM Format v3).
- `compose/docker-compose.yml` : Le fichier compose déployé.
- `db/<file>` : Dump cohérent de la base de données (par ex. `pg_dumpall`, `mysqldump`, `mariadb-dump`, Redis RDB, archive MongoDB) lorsque le modèle ou le moteur définit une stratégie de base de données.
- `files/<n>.tar` & `volumes/<n>.tar` : `paths` de montage bind configurés et `volumes` Docker nommés.

Lorsqu'un modèle spécifie à la fois `stop` et un dump de base de données, Nitrobase arrête d'abord les services en écriture (en laissant le conteneur de base de données en cours d'exécution), effectue le dump cohérent de la base de données, arrête la base de données si configuré, archive les fichiers/volumes et redémarre uniquement les services qui étaient en cours d'exécution avant la sauvegarde.

## Planifications, rétention et rattrapage

1. Ouvrez une application ou une base de données et allez dans l'onglet **Backups** (permission `backup.policy.manage`).
2. Sélectionnez une **Destination**, un **Cron schedule** (par défaut `0 3 * * *`, intervalle minimum de `60` minutes via `BACKUP_MIN_INTERVAL_MINUTES`) et le nombre de rétention **Keep last** (par défaut `7`, max `1000`).
3. **Rattrapage des sauvegardes manquées (`BACKUP_CATCH_UP=true`) :** Si Nitrobase était hors ligne au moment où une sauvegarde planifiée était due, il détecte l'exécution manquée et la rattrape automatiquement au démarrage.
4. **Alertes de sauvegardes obsolètes :** Nitrobase vérifie les planifications activées quotidiennement (`BACKUP_STALE_CRON`, par défaut `37 7 * * *`) et émet `backup.stale` si aucune sauvegarde réussie n'a eu lieu au cours des `BACKUP_STALE_DAYS` derniers jours (par défaut `2` jours).

## Restaurer une sauvegarde

Nitrobase vérifie la somme de contrôle SHA-256 de l'archive, valide qu'elle ne contient que des fichiers réguliers et les membres attendus, contrôle chaque membre par rapport à `manifest.json`, puis restaure :

- **Restaurer sur place (Restore in place) :** Redéploie l'application au commit/à la version sauvegardée et charge le dump de base de données ainsi que les volumes avant de démarrer les services.
- **Restaurer en tant que nouvelle application (Restore as a new app) :** Crée une nouvelle application avec son propre dossier et ses propres domaines, chargée avec les données sauvegardées (les sauvegardes contenant des volumes Docker `external` sont refusées).
- **Télécharger l'archive :** Téléchargez les archives `.tar.zst` directement depuis le tableau de bord (permission `backup.download` ; pour les bases de données, nécessite également `database.credentials.reveal`).

## Vérification d'archive vs. Restore Drills

*Verify Archive* contrôle la somme SHA-256 et chaque membre par rapport à `manifest.json`, prouvant l'intégrité du fichier. Pour vérifier qu'une sauvegarde se restaure réellement sans erreur, lancez un **Restore Drill** automatisé (à la demande ou planifié) dans une copie jetable masquée — voir [Exercices de restauration (Restore Drills)](/fr/docs/backup-recovery/restore-drills).
