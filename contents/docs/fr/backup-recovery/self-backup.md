---
title: Auto-sauvegarde Nitrobase
description: "Sauvegardes chiffrées de la base de données du plan de contrôle Nitrobase, format du manifeste et copies hors site planifiées."
---

En plus de sauvegarder vos applications, Nitrobase sauvegarde sa propre base de données PostgreSQL du plan de contrôle (serveurs, applications, identifiants chiffrés, domaines, planifications, journaux d'audit et configuration d'équipe) sous **Data → Backups** (nécessite la permission `instance.manage`, disponible pour les administrateurs d'instance).

## Contenu d'une auto-sauvegarde

Chaque auto-sauvegarde est téléversée sous `nitrobase/<date>-<id>.tar.gz.enc` accompagnée d'une somme de contrôle SHA-256 enregistrée :

1. **Dump PostgreSQL (`nitrobase.sql`) :** Dump logique complet créé avec `pg_dump` (`SELF_BACKUP_PG_DUMP`).
2. **Manifeste :** Métadonnées incluant la version du schéma/de l'application, l'horodatage et le marqueur d'instance.
3. **Chiffrement OpenSSL portable :** Archive tar compressée avec gzip, chiffrée à l'aide d'OpenSSL `aes-256-cbc` avec PBKDF2-SHA256 (`SELF_BACKUP_PBKDF2_ITERATIONS=200000`) et votre `ENCRYPTION_KEY`.

## Auto-sauvegarde obligatoire avant mise à niveau

Chaque fois que vous déclenchez une mise à niveau de Nitrobase depuis le panneau sous **Settings → Instance**, Nitrobase exige et effectue une nouvelle auto-sauvegarde vers la destination de votre choix avant de télécharger la nouvelle image ou d'exécuter les migrations de base de données.

:::caution[Conservez votre ENCRYPTION_KEY séparément]
L'archive d'auto-sauvegarde est chiffrée avec `ENCRYPTION_KEY`, et les secrets à l'intérieur de la base de données sauvegardée sont également chiffrés avec `ENCRYPTION_KEY`. Stockez votre fichier `.env` (ou votre `ENCRYPTION_KEY`) dans un gestionnaire de mots de passe distinct — jamais dans le même bucket que vos sauvegardes.
:::
