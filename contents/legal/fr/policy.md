---
title: "Politique de confidentialité"
description: "Découvrez comment le site web Nitrobase traite les données des visiteurs et comment le logiciel auto-hébergé Nitrobase conserve vos données d'infrastructure strictement sur vos propres serveurs."
lastUpdated: "2026-11-27"
---

## 1. Vue d'ensemble

La présente Politique de confidentialité décrit la manière dont les données sont traitées sur :

1. **Le site web Nitrobase** (`https://nitrobase.app`), y compris nos pages de présentation, la documentation et le script d'installation public (`https://nitrobase.app/install.sh`).
2. **Le logiciel auto-hébergé Nitrobase** (`github.com/AydenGroup/nitrobase`), que vous téléchargez et exécutez sur vos propres serveurs sous la licence **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)**.

Nitrobase étant un panneau de contrôle **100 % auto-hébergé**, il n'existe aucun service cloud hébergé Nitrobase collectant vos identifiants de serveur, bases de données ou données applicatives.

## 2. Logiciel auto-hébergé Nitrobase (Vos serveurs, vos données)

Lorsque vous installez et exécutez Nitrobase sur votre propre VPS ou machine locale :

- **Aucune télémétrie ni communication sortante cachée :** Nitrobase ne nous renvoie **aucune** statistique d'utilisation, adresse IP de serveur, information de compte, journal de déploiement ou rapport de plantage.
- **Propriété locale complète :** Chaque compte utilisateur du panneau, équipe, clé SSH, mot de passe serveur, variable d'environnement, enregistrement de base de données, métrique de surveillance, journal d'audit et archive de sauvegarde réside exclusivement sur l'infrastructure que vous contrôlez.
- **Chiffrement logiciel au repos :** Les secrets stockés dans la base PostgreSQL de votre panneau et les fichiers `env.enc` des sauvegardes d'applications sont chiffrés sur votre serveur via **AES-256-GCM** authentifié avec **HKDF-SHA256** (Format `v3:`) dérivé de votre propre `ENCRYPTION_KEY`. Les archives portables d'auto-sauvegarde du panneau (`.tar.gz.enc`) sont chiffrées avec OpenSSL **AES-256-CBC** (PBKDF2-SHA256, 200 000 itérations) à l'aide de votre `ENCRYPTION_KEY`. Nous n'avons jamais accès à votre `ENCRYPTION_KEY` ni à vos données chiffrées.

### Connexions sortantes effectuées par votre instance auto-hébergée

Votre instance Nitrobase auto-hébergée n'effectue des requêtes réseau sortantes que vers les services externes nécessaires aux fonctionnalités que vous utilisez ou configurez — directement depuis votre serveur vers ces fournisseurs tiers :

- **Vérification des versions et modèles :** Interroge `RELEASE_REPO` (par défaut `AydenGroup/nitrobase` sur GitHub) et les dépôts de modèles en amont sur GitHub pour vérifier les nouvelles versions. Vous pouvez désactiver ces vérifications en définissant `UPDATE_CHECK_ENABLED=false` dans `.env`, ou pointer `RELEASE_REPO` / `RELEASE_API_URL` vers votre propre serveur Git.
- **Registres de conteneurs :** Télécharge les images Docker depuis GHCR (`ghcr.io`), Docker Hub ou les registres déclarés dans vos applications/modèles.
- **TLS & Domaines :** Contacte Let's Encrypt (ACME) lors de l'émission/renouvellement de certificats HTTPS et `sslip.io` lors de l'utilisation de domaines gratuits automatiques.
- **Intégrations configurées par l'utilisateur :** Se connecte directement aux destinations de sauvegarde (S3, Cloudflare R2, Backblaze B2), hébergeurs Git, Cloudflare Tunnel, canaux de notification (SMTP, Discord, Slack, Telegram, Webhooks) ou fournisseurs Cloud Sync (Supabase Cloud, Appwrite Cloud) que vous configurez explicitement.

Chaque service tiers auquel vous vous connectez est régi par sa propre politique de confidentialité.

## 3. Informations traitées par le site web Nitrobase (`https://nitrobase.app`)

Lorsque vous visitez `https://nitrobase.app` ou téléchargez `https://nitrobase.app/install.sh` :

- **Journaux standards d'hébergement et de CDN :** Notre infrastructure d'hébergement/CDN (Cloudflare) peut traiter des métadonnées HTTP standards — telles que l'adresse IP, l'agent utilisateur du navigateur, l'URL demandée et l'horodatage — à des fins de sécurité, de protection DDoS et de fiabilité.
- **Préférences :** Votre navigateur stocke des préférences locales légères (telles que la langue sélectionnée `en`/`vi`/`de`/`fr` et le thème clair/sombre).
- **Communications volontaires :** Si vous nous écrivez à `support@nitrobase.app` ou soumettez une demande ou une inscription aux actualités sur le site, nous utilisons vos coordonnées uniquement pour répondre à votre message ou partager les mises à jour produit demandées.

## 4. Comment nous utilisons les informations du site web

Les informations collectées via `https://nitrobase.app` sont utilisées strictement pour :

- Fournir la documentation, le contenu du site web et le script d'installation de manière fiable et sécurisée.
- Prévenir les abus, les attaques automatisées et les perturbations non autorisées de notre infrastructure web.
- Répondre aux demandes de support, de sécurité, de licence ou d'ordre juridique que vous nous adressez.

Nous **ne vendons, ne louons ni n'échangeons jamais** vos informations personnelles à des tiers.

## 5. Conservation des données et vos droits

- **Données auto-hébergées :** Vous contrôlez la conservation, la suppression, les sauvegardes et l'accès pour toutes les données au sein de votre propre instance Nitrobase directement sur vos serveurs.
- **Communications sur le site web :** Les e-mails ou demandes qui nous sont envoyés sont conservés uniquement le temps nécessaire pour traiter votre demande ou respecter nos obligations légales.
- **Vos droits relatifs à la vie privée :** Selon votre juridiction (y compris le RGPD et le CCPA), vous pouvez demander l'accès, la rectification ou la suppression de toute coordonnée personnelle que vous nous avez communiquée par e-mail.

## 6. Modifications de cette politique

Nous pouvons mettre à jour cette Politique de confidentialité de temps à autre pour refléter les évolutions de notre site web ou des exigences légales. Toute mise à jour sera publiée sur cette page avec une date `Dernière mise à jour` actualisée.

## 7. Nous contacter

Si vous avez des questions concernant cette Politique de confidentialité ou souhaitez exercer vos droits, veuillez nous contacter :

- **E-mail :** support@nitrobase.app
- **GitHub :** https://github.com/AydenGroup/nitrobase
- **Site web :** https://nitrobase.app
