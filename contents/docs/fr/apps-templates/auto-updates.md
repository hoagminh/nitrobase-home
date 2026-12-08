---
title: Mises à jour automatiques et rollback
description: Vérifications planifiées des mises à jour pour les modèles, bases de données et applications Git ; mises à jour avec sauvegarde préalable ; fenêtres de maintenance ; et modes de rollback.
---

Nitrobase surveille les applications versionnées (modèles du marketplace, bases de données autonomes et branches Git) pour détecter les nouvelles versions et propose des mises à jour en un clic ou automatiques avec sauvegarde préalable et protection par rollback.

## Vérifications des mises à jour

- Planifiées via `APP_UPDATE_CHECK_CRON` (par défaut `41 */6 * * *`, toutes les 6 heures) lorsque `APP_UPDATE_CHECK_ENABLED=true`.
- Les vérifications des extrémités de branches Git peuvent être activées ou désactivées indépendamment avec `APP_UPDATE_CHECK_GIT=true`.
- Les mises à jour disponibles apparaissent avec un badge **Mise à jour disponible** sur le tableau de bord, la barre latérale et la liste des applications, et déclenchent l'événement de notification `app.update_available`.
- Les mises à jour groupées vous permettent de mettre à jour jusqu'à `50` applications (`APP_UPDATE_BATCH_MAX`) en un seul lot.

## Pipeline de mise à jour sécurisé

Lorsqu'une mise à jour s'exécute :

1. **Sauvegarde avant mise à jour :** Activée par défaut (obligatoire pour les mises à jour automatiques). Crée une sauvegarde complète avant de modifier l'application.
2. **Déploiement de la nouvelle version :** Résout la nouvelle release ou le nouveau commit, génère les configurations et overlays mis à jour, télécharge ou construit les images et redémarre les services.
3. **Vérification de disponibilité et de stabilité :** Attend les sondes de santé HTTP et s'assure que chaque conteneur reste prêt sans redémarrage pendant `APP_READY_STABLE_MS` (par défaut `20s`, `3` échantillons consécutifs) et n'atteint pas `APP_DEPLOY_RESTART_LIMIT` (par défaut `6` redémarrages).
4. **Rollback automatique en cas d'échec :** Le comportement est déterminé par la politique `[updates].rollback` du modèle ou du moteur de base de données :
   - `redeploy` (par défaut) : Redéploie la version ou le commit précédemment épinglé (les données restent intactes).
   - `restore` : Restaure la sauvegarde prise avant la mise à jour (utilisé lorsqu'une nouvelle version migre les fichiers de données de manière irréversible, comme les montées de version de MariaDB ou Valkey). Si aucune sauvegarde n'a été prise, bascule vers `manual` afin que d'anciens binaires ne soient jamais démarrés sur des données migrées.
   - `manual` : Laisse l'application en attente d'une intervention de l'opérateur et émet `app.update_failed`.

## Mises à jour automatiques et fenêtres de maintenance

Dans la **Politique de mise à jour** d'une application (permission `app.update_policy.manage`), vous pouvez choisir d'appliquer automatiquement les versions semver **patch** ou **minor** (les versions non-semver ne sont jamais appliquées automatiquement) :

- Les mises à jour automatiques effectuent toujours une sauvegarde au préalable.
- Les nouvelles mises à jour automatiques ne démarrent que pendant la fenêtre de maintenance configurée : `APP_AUTO_UPDATE_CRON` (par défaut `0 3 * * *`, tous les jours à 03h00) pendant `APP_AUTO_UPDATE_WINDOW_MINUTES` (par défaut `120` minutes).
