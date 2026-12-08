---
title: Déploiements Docker Compose personnalisés
description: Déployez des piles multi-conteneurs avec votre propre fichier docker-compose.yml avec validation de sécurité automatique, routage Traefik et sauvegardes de volumes.
---

Lorsque vous avez besoin d'une pile multi-conteneurs qui ne figure pas dans le marketplace, utilisez le modèle **Custom compose** (`source.type = "inline"`).

## Fonctionnement de Custom Compose

1. Allez dans **Applications → Nouvelle application → Custom compose**.
2. Collez le contenu de votre `docker-compose.yml` et les variables `.env` facultatives (stockées chiffrées dans `apps.custom_spec_encrypted`).
3. Choisissez vers quel(s) service(s) et port(s) de conteneur Traefik doit router, et sélectionnez les volumes nommés à inclure dans les sauvegardes.
4. L'assistant de déploiement analyse votre fichier compose en temps réel et le valide par rapport à la **Politique de sécurité Compose** de Nitrobase avant le déploiement.
5. Après le déploiement, vous pouvez modifier votre fichier compose à tout moment dans **Application → Paramètres** avec un aperçu des différences et choisir **Enregistrer** ou **Enregistrer et redéployer**.

## Règles de routage et de sécurité

Les applications Custom compose passent exactement par le même pipeline de réécriture et de sécurité que les modèles du marketplace (avec des listes d'autorisation `[security]` vides) :

- **Routage Traefik :** Nitrobase supprime tous les labels `traefik.*` ou `com.docker.*` et génère un fichier de route dynamique propre sous `/etc/nitrobase/traefik/dynamic/app-<key>.yml`. Les conteneurs routés sont attachés à `nitrobase-network` par nom de conteneur uniquement après `docker compose up`.
- **Ports publiés :** Toutes les entrées `ports:` de votre fichier compose sont automatiquement supprimées ; le trafic HTTP/HTTPS passe par Traefik.
- **Politique de redémarrage :** Les services sans politique `restart:` explicite reçoivent `APP_DEFAULT_RESTART` (`unless-stopped` par défaut) afin qu'ils redémarrent après un redémarrage de l'hôte (tandis que `restart: always` est normalisé en `unless-stopped` pour qu'un arrêt manuel soit conservé).
- **Montages bind :** Les chemins relatifs doivent rester à l'intérieur du dossier de l'application (`/etc/nitrobase/apps/<folder>`). Si votre compose monte des fichiers de configuration que votre application crée elle-même à l'exécution, listez-les sous **Fichiers créés par l'application elle-même** (`dataBinds`) dans l'assistant afin que Nitrobase ne considère pas un répertoire vide créé par Docker comme une erreur de fichier manquant.
- **Sauvegardes :** Les sauvegardes planifiées et manuelles arrêtent brièvement l'application et archivent tous les volumes nommés sélectionnés dans des archives `.tar.zst` chiffrées.
