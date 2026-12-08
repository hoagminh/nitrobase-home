---
title: Configuration initiale et création de l'administrateur
description: Récupération de votre compte administrateur d'instance ou restauration à partir d'une auto-sauvegarde existante lors du premier lancement.
---

Lorsque vous ouvrez une installation fraîche de Nitrobase à l'adresse `http://<server-ip>:3000` (recommandé via un tunnel SSH tel que `ssh -L 3000:localhost:3000 root@<server-ip>` avant la configuration HTTPS), vous êtes accueilli par la page **Configuration initiale**.

## Jeton de configuration à usage unique

Pour éviter que quiconque accédant à un panneau neuf sur Internet ne le réclame avant vous, Nitrobase exige toujours un **jeton de configuration** (`Setup Token`) à usage unique jusqu'à ce que le premier compte existe :

- **Installé avec le script ou l'installateur Docker :** L'installateur a généré un `SETUP_TOKEN` de 32 caractères, l'a enregistré dans `.env` et l'a affiché dans votre terminal.
- **Installation Compose manuelle sans `SETUP_TOKEN` :** Nitrobase génère automatiquement un jeton à usage unique au démarrage et le consigne dans les journaux jusqu'à la création du premier compte :
  ```bash
  docker compose logs app | grep "Setup token"
  ```

## Option A : Créer l'administrateur de l'instance

1. Ouvrez `http://<server-ip>:3000` (ou `http://localhost:3000` via un tunnel SSH).
2. Saisissez votre **jeton de configuration**.
3. Saisissez votre adresse e-mail d'administrateur et votre mot de passe (**8 caractères minimum**).
4. Validez pour créer le premier compte. Ce compte devient l'**administrateur de l'instance** et le **propriétaire** de l'équipe initiale.

## Option B : Restaurer à partir d'une auto-sauvegarde

Si vous déplacez une installation Nitrobase existante vers un nouveau serveur :

1. Sur l'écran de configuration initiale, choisissez **Restaurer à partir d'une sauvegarde**.
2. Saisissez le **jeton de configuration**.
3. Téléversez l'archive d'auto-sauvegarde chiffrée (`nitrobase/<date>-<id>.tar.gz.enc`, jusqu'à 256 Mo par défaut).
4. Saisissez sa **somme de contrôle SHA-256** (affichée dans **Données → Sauvegardes**) et l'**ancien `ENCRYPTION_KEY`** du serveur précédent.
5. Nitrobase vérifie la somme de contrôle, déchiffre l'archive, charge le dump avec un rôle PostgreSQL non privilégié (`nitrobase_restore`), exécute les éventuelles migrations pour la version actuelle et rechiffre les secrets avec l'`ENCRYPTION_KEY` du nouveau serveur.
6. Le panneau restauré démarre dans un état **En pause** (protection contre le split-brain) jusqu'à ce qu'un administrateur d'instance confirme la prise en charge.

## Liste de contrôle post-configuration

Après la connexion, la liste de contrôle **Premiers pas** du tableau de bord vous guide à travers :

1. **Préparer un serveur :** Amorcer *Localhost* ou ajouter un VPS distant via SSH.
2. **Déployer votre première application :** Choisir un modèle de la place de marché, une base de données autonome, un dépôt Git ou un fichier compose personnalisé (un domaine gratuit `*.sslip.io` avec HTTPS est provisionné automatiquement pour les applications routées).
3. **Ajouter une destination de sauvegarde hors site :** Configurer S3, Cloudflare R2 ou Backblaze B2 sous **Données → Destinations** et associer une planification de sauvegarde.
4. **Sécuriser le panneau :** Configurer un domaine pour le panneau avec HTTPS sous **Paramètres → Instance**, activer l'**authentification à deux facteurs (2FA)** et configurer les canaux de notification.
