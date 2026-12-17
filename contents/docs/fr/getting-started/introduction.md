---
title: Introduction à Nitrobase
description: Présentation de Nitrobase, des fonctionnalités principales, de la licence et des prérequis matériels.
---

**Nitrobase** est un panneau de contrôle Platform-as-a-Service (PaaS) et Backend-as-a-Service (BaaS) auto-hébergé, conçu pour les développeurs et les équipes qui souhaitent un déploiement en un clic sur leurs propres serveurs, sans la complexité de Kubernetes ni dépendance vis-à-vis d'un fournisseur.

Connectez n'importe quel VPS Ubuntu ou Debian via SSH — ou gérez la machine sur laquelle Nitrobase s'exécute (*Localhost*) — et laissez Nitrobase configurer Docker et Traefik v3. À partir de là, déployez **Supabase**, **Appwrite**, **PocketBase**, des **bases de données autonomes** (PostgreSQL, MySQL, MariaDB, MongoDB, Valkey), **n8n**, **Plausible**, **Umami**, **RustFS**, des stacks `docker-compose.yml` personnalisés ou vos propres **dépôts Git** avec HTTPS, sauvegardes, surveillance, mises à jour et support MCP pour agents IA intégrés.

## Points forts

- **Utilisez n'importe quel VPS :** Ajoutez des serveurs distants via SSH ou amorcez *Localhost*. L'amorçage guidé prévisualise chaque modification avant de toucher à l'hôte, et des marqueurs de propriété empêchent deux panneaux d'entrer en conflit sur un même serveur.
- **Des backends, pas seulement des conteneurs :** Modèles de premier ordre pour Supabase, Appwrite et PocketBase avec secrets générés, panneaux d'identifiants et sauvegardes cohérentes base de données + volumes.
- **Sécurisé par défaut :** Chaque fichier compose — qu'il provienne d'un modèle de la place de marché ou de votre propre compose personnalisé — passe par la même politique de sécurité (aucun montage hôte en dehors du dossier de l'application, aucun conteneur privilégié, aucune étiquette réservée ni réseau partagé).
- **Opérations incluses :** Sauvegardes automatisées vers S3, Cloudflare R2, Backblaze B2 ou un dossier serveur local avec exercices de restauration automatisés (Restore Drills) et restaurations vérifiées ; surveillance et alertes en direct des serveurs/conteneurs ; mises à jour en un clic avec retour arrière automatique ; déplacement d'applications entre serveurs ; terminal web et consoles de bases de données.
- **Automatisation et agents IA :** API REST limitée à l'équipe (`/api/v1`) avec OpenAPI 3.1 et un **serveur MCP** sans état (`/api/mcp`) afin que des agents IA comme Claude Code et Cursor puissent inspecter et exploiter votre infrastructure en toute sécurité.

## Prérequis système

Le panneau Nitrobase et sa base de données PostgreSQL utilisent environ **300 Mo de RAM et 1 Go d'espace disque**. La capacité restante est dédiée aux applications que vous déployez (par exemple, un stack Supabase complet utilise généralement 1 à 1,5 Go de RAM).

- **Système d'exploitation :** Ubuntu ou Debian (`amd64` ou `arm64`) pour l'amorçage de l'hôte et le script d'installation VPS. Tout système d'exploitation doté de Docker fonctionne avec l'image d'installation Docker.
- **RAM :** **2 Go recommandés** (l'installateur avertit en dessous d'environ 1,8 Go et continue). Sur les petits VPS, l'ajout d'un fichier d'échange (swap) de 2 Go évite les arrêts OOM lors des builds ou des pics de charge.
- **Disque :** **5 Go libres recommandés** (l'installateur avertit en dessous de 5 Go et refuse en dessous de 2 Go). Utilisez `--skip-resource-check` sur les petites machines de test lorsque vous savez ce qui convient.
- **Une installation par machine :** Les conteneurs (`nitrobase_app`, `nitrobase_postgres`) et les volumes (`nitrobase_postgres_data`, `nitrobase_data`) utilisent des noms fixes. L'installateur refuse de démarrer une seconde installation sur le même hôte.
- **Ports (Mode standard) :**
  - `22` (SSH)
  - `80` et `443` (HTTP/HTTPS via Traefik v3)
  - `3000` (Panneau web Nitrobase ; à lier à `127.0.0.1:3000` une fois derrière HTTPS)

:::tip[Avantage du mode Tunnel uniquement]
Lorsque vous publiez des applications via **Cloudflare Tunnel** en mode **Tunnel uniquement**, les ports `80` et `443` peuvent rester totalement fermés sur le pare-feu de votre serveur.
:::

## Licence

Nitrobase est **fair source**, publié sous la licence **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)**. Vous pouvez utiliser, copier, modifier et auto-héberger Nitrobase à toute fin — y compris au sein de votre entreprise et pour des clients — sauf pour proposer un produit ou un service concurrent. Chaque version est automatiquement convertie en **Apache License 2.0** deux ans après sa publication.
