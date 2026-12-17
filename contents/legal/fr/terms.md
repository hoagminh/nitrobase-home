---
title: "Conditions d'utilisation"
description: "Conditions d'utilisation du site web, résumé de la licence logicielle FSL-1.1-ALv2, modèles tiers et clauses de non-responsabilité pour Nitrobase."
lastUpdated: "2026-11-27"
---

## 1. Champ d'application et accord

Les présentes Conditions d'utilisation (« Conditions ») régissent votre utilisation du site web **Nitrobase** (`https://nitrobase.app`), de la documentation et du script d'installation public (`https://nitrobase.app/install.sh`).

Le téléchargement, l'installation, la modification, la redistribution et l'utilisation du **logiciel Nitrobase** (`github.com/AydenGroup/nitrobase`) sont régis par la licence **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)** incluse dans [`LICENSE.md`](https://github.com/AydenGroup/nitrobase/blob/main/LICENSE.md). **En cas de conflit entre les présentes Conditions et `LICENSE.md` concernant vos droits sur le logiciel Nitrobase, `LICENSE.md` prévaut.**

## 2. Licence logicielle (`FSL-1.1-ALv2`)

Nitrobase est un logiciel **fair source** (Copyright © 2026 Jimmy Phong), publié sous `FSL-1.1-ALv2` :

- **Usages autorisés :** Sous réserve des conditions de `LICENSE.md`, vous pouvez utiliser, copier, modifier, créer des œuvres dérivées, auto-héberger et redistribuer Nitrobase à toute fin autre qu'une Utilisation Concurrentielle (« Competing Use ») — y compris l'usage interne personnel ou en entreprise, l'éducation non commerciale, la recherche non commerciale et les services professionnels fournis à des clients à l'aide de Nitrobase.
- **Aucune utilisation concurrentielle :** Vous ne pouvez **pas** mettre Nitrobase à disposition de tiers dans un produit ou service commercial qui se substitue à Nitrobase, se substitue à un autre produit ou service que nous proposons avec Nitrobase, ou offre des fonctionnalités identiques ou substantiellement similaires à Nitrobase.
- **Conversion future vers Apache 2.0 :** Chaque version de Nitrobase devient automatiquement disponible sous la licence **Apache License, Version 2.0** au deuxième anniversaire de la date de mise à disposition de cette version.
- **Redistribution et attribution :** Toute copie redistribuée, modification ou œuvre dérivée doit inclure une copie ou un lien vers `LICENSE.md` et conserver toutes les mentions de droit d'auteur.
- **Brevets et marques :** `LICENSE.md` inclut une licence de brevet pour les usages autorisés (qui prend fin en cas de litige en matière de brevets contre le logiciel). Ni `LICENSE.md` ni les présentes Conditions n'accordent le droit d'utiliser le nom **Nitrobase**, le logo ou les marques, sauf dans la mesure requise pour afficher les détails de licence et identifier Nitrobase comme origine du logiciel.

## 3. Responsabilité liée à l'infrastructure auto-hébergée

Nitrobase est un logiciel auto-hébergé qui s'exécute entièrement sur l'infrastructure que vous possédez ou louez. Vous êtes seul responsable de :

- **Coûts d'hébergement et cloud tiers :** Tous les frais de VPS, bande passante, stockage (S3/R2/B2), DNS et domaines auprès de fournisseurs tiers.
- **Secrets et contrôle d'accès :** La protection de votre fichier `.env`, de `ENCRYPTION_KEY`, `SESSION_SECRET`, `SETUP_TOKEN`, des clés SSH, des jetons API/MCP `nbk_...`, des rôles RBAC d'équipe et de l'authentification à deux facteurs (2FA). En cas de perte de `ENCRYPTION_KEY`, les secrets stockés et les sauvegardes chiffrées ne peuvent plus être déchiffrés.
- **Sauvegardes et reprise après sinistre :** La configuration de sauvegardes hors site, le test périodique des restaurations et la vérification des migrations de bases de données avant toute mise à niveau en production.
- **Administration système et conformité :** Le maintien des mises à jour de sécurité du système hôte, des règles de pare-feu et de la conformité légale/réglementaire pour les applications et données que vous hébergez.

## 4. Logiciels et modèles tiers

Nitrobase vous aide à déployer des applications, bases de données et outils tiers — notamment Supabase, Appwrite, PocketBase, PostgreSQL, MySQL, MariaDB, Valkey, MongoDB, n8n, Plausible, Umami, RustFS, Docker, Traefik, rclone, Railpack et Cloudflare Tunnel.

- Chaque projet tiers est régi par sa **propre licence** (par exemple Apache 2.0, MIT, PostgreSQL, BSD-3-Clause, GPL-2.0, AGPL, Sustainable Use License ou la licence **SSPL-1.0** de MongoDB, qui n'est pas une licence open source approuvée par l'OSI).
- Il vous incombe d'examiner et de respecter les licences et conditions de chaque modèle, image de conteneur ou service cloud tiers (tel que Supabase Cloud ou Appwrite Cloud) que vous déployez ou connectez.

## 5. Utilisation acceptable du site web

Lors de l'utilisation de `https://nitrobase.app` et de ses points de distribution (tels que `/install.sh`), vous vous engagez à ne pas :

- Utiliser le site web en violation des lois ou réglementations applicables.
- Lancer d'attaques par déni de service, de scraping automatisé abusif ou de tentatives de compromettre ou perturber l'infrastructure d'hébergement du site web.
- Déformer votre affiliation avec Nitrobase ou distribuer des installateurs modifiés en les faisant passer pour des versions officielles de Nitrobase.

Rien dans la présente section ne restreint les droits qui vous sont expressément accordés pour le logiciel Nitrobase sous `FSL-1.1-ALv2` (ou Apache 2.0 après la date de conversion de 2 ans).

## 6. Propriété intellectuelle

- **Logiciel et documentation Nitrobase :** Sous licence `FSL-1.1-ALv2` telle que spécifiée dans `LICENSE.md` (Copyright © 2026 Jimmy Phong).
- **Marques et identité visuelle :** Le nom, le logo et les éléments de marque Nitrobase restent la propriété exclusive du détenteur des droits d'auteur de Nitrobase.
- **Vos applications et données :** Vous conservez à 100 % la propriété et les droits de propriété intellectuelle sur votre propre code source, vos bases de données, schémas, fichiers et déploiements.

## 7. Exclusion de garanties

LE SITE WEB NITROBASE, LA DOCUMENTATION, LES SCRIPTS D'INSTALLATION, LES MODÈLES ET LE LOGICIEL SONT FOURNIS **« EN L'ÉTAT » (« AS IS »)** ET **« SELON DISPONIBILITÉ » (« AS AVAILABLE »)**, SANS GARANTIE D'AUCUNE SORTE, EXPRESSE OU IMPLICITE, Y COMPRIS, SANS S'Y LIMITER, LES GARANTIES DE QUALITÉ MARCHANDE, D'ADÉQUATION À UN USAGE PARTICULIER, DE TITRE, DE DISPONIBILITÉ OU D'ABSENCE DE CONTREFAÇON.

## 8. Limitation de responsabilité

DANS TOUTE LA MESURE PERMISE PAR LA LOI APPLICABLE, NITROBASE, SON DÉTENTEUR DE DROITS D'AUTEUR, SES CONTRIBUTEURS OU AFFILIÉS NE POURRONT EN AUCUN CAS ÊTRE TENUS RESPONSABLES ENVERS VOUS DE TOUT DOMMAGE INDIRECT, ACCESSOIRE, SPÉCIAL, CONSÉCUTIF OU PUNITIF, NI DE TOUTE PERTE DE DONNÉES, DE PROFITS OU D'INTERRUPTION DE SERVEUR DÉCOULANT DU SITE WEB OU DU LOGICIEL OU S'Y RAPPORTANT, MÊME S'ILS ONT ÉTÉ INFORMÉS DE LA POSSIBILITÉ DE TELS DOMMAGES.

## 9. Modifications des présentes Conditions

Nous pouvons mettre à jour ces Conditions du site web de temps à autre en publiant une version révisée sur cette page et en actualisant la date `Dernière mise à jour`. Les modifications de la licence logicielle pour toute version déjà publiée de Nitrobase restent soumises aux termes de `FSL-1.1-ALv2` (y compris sa conversion irrévocable en Apache License 2.0 après 2 ans).

## 10. Contact

Si vous avez des questions concernant ces Conditions ou les licences Nitrobase, veuillez nous contacter :

- **E-Mail :** support@nitrobase.app
- **GitHub :** https://github.com/AydenGroup/nitrobase
- **Site web :** https://nitrobase.app
