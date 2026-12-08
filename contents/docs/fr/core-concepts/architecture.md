---
title: "Vue d'ensemble de l'architecture"
description: "Présentation générale du plan de contrôle Nitrobase, de l'organisation des serveurs gérés et de l'architecture des tâches en arrière-plan."
---

Nitrobase fonctionne comme un plan de contrôle mono-instance (un conteneur applicatif + un conteneur PostgreSQL 16) qui gère un ou plusieurs serveurs Linux via SSH ou exécution locale sur l'hôte — sans installer d'agents résidents ni Kubernetes sur vos serveurs.

## Topologie générale

```mermaid
flowchart LR
  you([Vous / Agent IA]) -->|HTTPS / REST / MCP| panel["Nitrobase Panel<br/>TanStack Start + Bun + Postgres 16"]
  panel -->|SSH2 / nsenter local| s1["Serveur A<br/>Docker + Traefik v3"]
  panel -->|SSH2 / nsenter local| s2["Serveur B<br/>Docker + Traefik v3"]
  s1 --> a1["Supabase / Appwrite / PocketBase"]
  s2 --> a2["BDD autonomes / Apps Git / Compose personnalisé"]
  panel -->|Sauvegardes rclone| dest[("S3 / R2 / B2 / Local")]
```

## Plan de contrôle

- **Conception mono-instance :** Exécutez **une** instance du panneau Nitrobase par base de données. Les files d'attente de tâches, les verrous par serveur et par application, les planificateurs cron (sauvegardes, surveillance, vérifications de mises à jour, tâches planifiées) et les flux SSE/WebSocket s'exécutent dans le même processus pour une consommation mémoire prévisible (~300 Mo de RAM) et sans surcharge de broker externe.
- **Base de données :** `postgres:16-alpine` intégré (jamais exposé sur le réseau de l'hôte), accessible via Drizzle ORM.
- **Secrets au repos :** Toutes les valeurs sensibles (clés SSH, variables d'environnement des applications, mots de passe de bases de données, identifiants des destinations de sauvegarde, secrets de notification) sont chiffrées avec `ENCRYPTION_KEY` via AES-256-GCM + HKDF-SHA256 (Format v3).

## Organisation d'un serveur géré

Chaque serveur géré exécute le moteur Docker standard et un proxy inverse **Traefik v3** (`nitrobase-traefik`). Nitrobase stocke tout l'état géré sous `NITROBASE_ROOT` (par défaut `/etc/nitrobase`) :

```text
/etc/nitrobase/
  apps/<folder>/                  # docker-compose.yml généré, .env (0600), service-env/, données de l'app
  traefik/
    traefik.yml                   # Configuration statique Traefik v3
    dynamic/
      middlewares.yml             # En-têtes de sécurité et middlewares partagés
      app-<key>.yml               # Fichiers de routage plats par application
    acme/acme.json                # Certificats Let's Encrypt
  tunnel/cloudflared.env          # Jeton Cloudflare Tunnel (0600), lorsqu'activé
  backup-work/                    # Zone de transit éphémère (nettoyée après les tâches)
  git-inspect/                    # Clones superficiels éphémères lors de l'inspection par l'assistant Git
```

## Isolation réseau

- **Réseau privé par application :** Les services Compose de chaque application communiquent sur leur propre réseau Docker privé par défaut.
- **Réseau proxy partagé (`nitrobase-network`) :** Les fichiers Compose ne sont jamais autorisés à déclarer `nitrobase-network` directement. À la place, Nitrobase rattache uniquement les conteneurs routés (`nitrobase.routed=true`) après `up`/`start` par **nom de conteneur uniquement** (sans alias de nom de service), évitant ainsi toute collision entre deux applications disposant d'un service `kong` ou `web`.
- **Réseaux de base de données par liaison (`nitrobase-link-<id>`) :** Lier une application à une base de données autonome rattache uniquement les conteneurs liés à un réseau bridge dédié.
- **Réseau tunnel isolé (`nitrobase-tunnel`) :** Lorsque Cloudflare Tunnel est activé, Traefik lie son point d'entrée tunnel privé (`:8081`) sur un sous-réseau dédié (`172.31.254.0/29`) accessible uniquement par `nitrobase-cloudflared`, jamais par les conteneurs applicatifs ni par Internet.
- **Réseau du panneau (`nitrobase-panel`) :** Lorsque le panneau lui-même est servi via Traefik, Traefik atteint `nitrobase_app:3000` via un réseau privé dédié.

## Tâches et verrous

Les déploiements, sauvegardes, restaurations, mises à jour, déplacements et initialisations de serveurs s'exécutent en tant que **tâches (Jobs)** suivies avec diffusion de journaux en direct (SSE), verrouillage par serveur et par application, et reprise propre au démarrage si le panneau redémarre en cours d'exécution.
