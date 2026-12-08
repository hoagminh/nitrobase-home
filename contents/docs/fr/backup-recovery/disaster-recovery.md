---
title: "Reprise après sinistre & Protection Split-Brain"
description: "Restaurer Nitrobase sur un nouveau serveur à partir d'une auto-sauvegarde (dans le panneau ou via CLI) et comprendre la protection split-brain."
---

Si le serveur hébergeant le panneau Nitrobase tombe en panne ou si vous devez migrer le panneau vers une nouvelle machine, vous pouvez restaurer l'ensemble de votre plan de contrôle à partir d'une **auto-sauvegarde** (`nitrobase/<date>-<id>.tar.gz.enc`) et de votre ancienne `ENCRYPTION_KEY`.

## Option 1 : Restaurer depuis le panneau (Recommandé)

1. Installez une nouvelle instance Nitrobase sur la nouvelle machine (à l'aide du script d'installation, de l'installateur Docker ou de Compose manuel).
2. Ouvrez la page **First-Run Setup** du panneau et sélectionnez **Restore from a backup**.
3. Saisissez le **Setup Token** de la nouvelle instance, téléversez `nitrobase/<date>-<id>.tar.gz.enc` et saisissez à la fois sa **somme de contrôle SHA-256** (affichée dans **Data → Backups**) et l'**ancienne `ENCRYPTION_KEY`**.
4. Nitrobase vérifie la somme de contrôle, déchiffre l'archive (avec des limites contre les bombes de décompression de `2 GB` décompressé / `256 MB` téléversé), charge `nitrobase.sql` à l'aide d'un rôle PostgreSQL non privilégié (`nitrobase_restore`, bloquant `COPY ... PROGRAM` ou les instructions superutilisateur), exécute les éventuelles migrations pour la nouvelle version et rechiffre tous les secrets stockés avec la `ENCRYPTION_KEY` du nouveau serveur.

## Option 2 : Restauration manuelle via CLI

Si vous préférez restaurer manuellement sur une installation fraîche configurée avec les **mêmes** `ENCRYPTION_KEY` et `SESSION_SECRET` :

```bash
# 1. Vérifier l'intégrité par rapport à la somme de contrôle enregistrée dans Data → Backups
sha256sum backup.tar.gz.enc

# 2. Déchiffrer et extraire
export ENCRYPTION_KEY='<your-old-encryption-key>'
openssl enc -d -aes-256-cbc -pbkdf2 -md sha256 -iter 200000 \
  -pass env:ENCRYPTION_KEY -in backup.tar.gz.enc | tar -xzf -

# 3. Démarrer PostgreSQL et charger le dump
docker compose -f docker-compose.prod.yml up -d postgres
docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -U nitrobase -d nitrobase < nitrobase-backup/nitrobase.sql

# 4. Démarrer le panneau
docker compose -f docker-compose.prod.yml up -d
```

## Protection Split-Brain

Chaque base de données Nitrobase stocke un `instance_id` qui est comparé à un fichier marqueur sur le volume de données du panneau (`INSTANCE_MARKER_FILE`, par défaut `.data/instance-id`, surchargeable avec `INSTANCE_ID`).

Lorsqu'une base de données est restaurée sur une nouvelle machine, le marqueur ne correspond pas, donc le panneau démarre en mode **Paused** :

- Aucune tâche en arrière-plan, sauvegarde planifiée, mise à jour d'application ou boucle de surveillance ne s'exécute.
- Les serveurs gérés ne sont pas modifiés tant que l'ancien panneau pourrait encore être en cours d'exécution.

**Arrêtez d'abord définitivement l'ancienne installation Nitrobase**, puis connectez-vous en tant qu'administrateur d'instance et cliquez sur **"This database was moved — resume here"** pour reprendre la propriété.
