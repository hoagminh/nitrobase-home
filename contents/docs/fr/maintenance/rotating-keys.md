---
title: Rotation de ENCRYPTION_KEY
description: Rechiffrer en toute sécurité tous les identifiants et secrets stockés dans PostgreSQL avec une nouvelle clé maître ENCRYPTION_KEY.
---

Comme chaque secret stocké dans Nitrobase (clés SSH, mots de passe serveur, variables d'environnement d'application, identifiants de base de données, clés de destination de sauvegarde, jetons de synchronisation cloud et secrets de notification) est chiffré avec `ENCRYPTION_KEY`, modifier directement le fichier `.env` sans migrer la base de données rendrait les secrets stockés illisibles.

Utilisez le script fourni `scripts/rotate-encryption-key.ts` pour rechiffrer tous les secrets de la base de données de manière atomique.

## Procédure de rotation

1. **Générez une nouvelle clé de 32 octets** (enregistrez-la dans votre gestionnaire de mots de passe) :
   ```bash
   openssl rand -hex 32
   ```

2. **Arrêtez le conteneur du panneau** afin qu'aucune écriture ne se produise pendant la rotation :
   ```bash
   cd /opt/nitrobase
   docker compose -f docker-compose.prod.yml stop app
   ```

3. **Exécutez le script de rotation de clé** avec `OLD_ENCRYPTION_KEY` défini sur votre clé actuelle et `ENCRYPTION_KEY` sur la nouvelle clé :
   ```bash
   docker compose -f docker-compose.prod.yml run --rm \
     -e OLD_ENCRYPTION_KEY='<current-key>' \
     -e ENCRYPTION_KEY='<new-key>' \
     app bun scripts/rotate-encryption-key.ts
   ```

4. **Mettez à jour `.env` :**
   - Remplacez `ENCRYPTION_KEY` par la nouvelle clé.
   - Ajoutez l'ancienne clé à `ENCRYPTION_KEY_PREVIOUS` (séparées par des virgules, la plus récente en premier) afin que les sauvegardes d'applications (`env.enc`) créées avant la rotation puissent toujours être déchiffrées et restaurées jusqu'à leur expiration :
     ```bash
     ENCRYPTION_KEY="<new-key>"
     ENCRYPTION_KEY_PREVIOUS="<current-key>"
     ```

5. **Redémarrez le panneau :**
   ```bash
   docker compose -f docker-compose.prod.yml up -d app
   ```

:::note[Anciennes auto-sauvegardes]
Les archives d'auto-sauvegarde (`.tar.gz.enc`) prises avant la rotation restent chiffrées avec l'ancienne clé. Lorsque vous déchiffrez manuellement une ancienne auto-sauvegarde avec `openssl` ou via First-Run Restore, fournissez la clé qui était active au moment de la création de cette sauvegarde.
:::
