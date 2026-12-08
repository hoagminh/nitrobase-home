---
title: Mettre à jour Nitrobase
description: Mettez à jour Nitrobase depuis le panneau avec auto-sauvegarde automatique et restauration sur échec du contrôle de santé, ou depuis la ligne de commande.
---

Nitrobase vérifie les nouvelles versions toutes les 6 heures (`UPDATE_CHECK_CRON`, par défaut `23 */6 * * *`) sur `RELEASE_REPO` (par défaut `AydenGroup/nitrobase`). Définissez `RELEASE_CHANNEL=prerelease` pour recevoir les mises à jour bêta/pré-version, ou `UPDATE_CHECK_ENABLED=false` pour désactiver les vérifications.

## Option 1 : Mise à jour depuis le panneau (Recommandé)

Les administrateurs d'instance peuvent effectuer la mise à jour directement depuis **Settings → Instance** :

1. **Drainage des tâches :** Nitrobase attend qu'aucune tâche ne soit en cours d'exécution et refuse les nouvelles tâches jusqu'à la fin de la mise à jour.
2. **Auto-sauvegarde obligatoire :** Effectue une nouvelle auto-sauvegarde chiffrée vers la destination de votre choix avant toute modification.
3. **Conteneur de mise à jour :** Télécharge la nouvelle image et lance un conteneur éphémère (`nitrobase-updater` utilisant `docker:28.5.1-cli`) via le socket Docker de l'hôte. Ce conteneur sauvegarde `.env` vers `.env.before-upgrade`, met à jour `NITROBASE_VERSION` et recrée `nitrobase_app`.
4. **Contrôle de santé et restauration :** Attend jusqu'à `UPGRADE_HEALTH_TIMEOUT_SECONDS` (`300s` par défaut) que `/api/health` réussisse. Si la nouvelle version ne devient pas saine, le conteneur de mise à jour restaure automatiquement la version précédente.

:::caution[Migrations de base de données lors d'une restauration]
Bien que le conteneur du panneau revienne automatiquement à la version précédente en cas d'échec du contrôle de santé, les migrations de schéma de base de données ne sont pas annulées automatiquement. Si une version plus récente a migré PostgreSQL puis a échoué, restaurez l'auto-sauvegarde obligatoire effectuée à l'étape 2.
:::

## Option 2 : Mise à jour depuis le shell

### Avec l'installateur Docker

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /opt/nitrobase:/opt/nitrobase \
  ghcr.io/aydengroup/nitrobase-installer:latest --version <version>
```

### Avec le script d'installation

```bash
curl -fsSL https://nitrobase.app/install.sh | sudo bash -s -- --version <version>
```

### Docker Compose manuel

Dans votre répertoire d'installation, téléchargez le fichier `docker-compose.prod.yml` de la nouvelle version, mettez à jour `NITROBASE_VERSION` dans `.env` et exécutez :

```bash
docker compose -f docker-compose.prod.yml up -d
```
