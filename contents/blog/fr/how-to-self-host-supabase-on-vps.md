---
title: "Comment auto-héberger Supabase sur n'importe quel VPS en 5 minutes (Guide Production)"
description: "Guide complet de production pour auto-héberger Supabase sur un VPS Ubuntu ou Debian (Hetzner, DigitalOcean, Vultr) avec Docker automatisé, HTTPS Traefik v3, secrets ES256 et sauvegardes vérifiées via Nitrobase."
publishedAt: "2026-12-19"
updatedAt: "2026-12-20"
author: "nitrobase"
category: "tutorial"
tags:
  - "supabase"
  - "self-hosting"
  - "vps"
  - "docker"
  - "traefik"
  - "postgresql"
coverImage: "/uploads/nitrobase-self-host-supabase-vps-2026-12-19.png"
featured: false
draft: false
---

**TL;DR :** Pour auto-héberger Supabase en production sur un VPS Ubuntu ou Debian sans éditer manuellement des fichiers `.env` ni déboguer SSL sous Traefik, installez [Nitrobase](/fr/docs/getting-started/quickstart-vps), connectez votre serveur via SSH et déployez une version mensuelle officielle de Supabase (`v1.YY.MM`) en un clic. Nitrobase configure Docker CE, HTTPS Traefik v3 (ou Cloudflare Tunnel), les clés API cryptographiques ES256/HS256, les sauvegardes chiffrées S3/R2/B2 et les Restore Drills isolés.

Auto-héberger Supabase vous donne une souveraineté complète sur vos données, des coûts VPS prévisibles et un contrôle direct sur PostgreSQL et ses extensions. Cloner `supabase/supabase` et lancer `docker compose up -d` ne suffit pas en production : il faut remplacer les clés de démonstration, automatiser les certificats TLS, gérer les mises à jour mensuelles et vérifier que vos sauvegardes se restaurent réellement.

Vous trouverez ci-dessous le dimensionnement VPS, les différences avec Docker Compose brut et les étapes de déploiement sur Hetzner, DigitalOcean, Vultr, Linode ou tout serveur Linux.

## Prérequis VPS pour auto-héberger Supabase

Une pile Supabase complète exécute PostgreSQL (avec `pgvector`), Supavisor, Kong API Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions et Supabase Studio. Au repos, l'ensemble consomme environ 1,0 à 1,5 Go de RAM.

| Niveau de charge | Minimum | Recommandé | Coût VPS mensuel estimé | Idéal pour |
| --- | --- | --- | --- | --- |
| **Dev & Staging** | 2 vCPU, 2 Go RAM (+2 Go swap), 40 Go SSD | 2 vCPU, 4 Go RAM, 40 Go NVMe | $4–$12 / mois | Projets personnels, staging, tests |
| **SaaS Production** | 2 vCPU, 4 Go RAM, 80 Go NVMe | 4 vCPU, 8 Go RAM, 160 Go NVMe | $12–$28 / mois | Apps web/mobile en production, Auth & Storage actifs |
| **Postgres intensif / pgvector** | 4 vCPU, 8 Go RAM, 160 Go NVMe | 8 vCPU, 16 Go RAM, 320 Go NVMe | $28–$60 / mois | Recherche vectorielle, Realtime haute concurrence, analytics |

:::tip[Systèmes d'exploitation pris en charge]
Utilisez un serveur propre Ubuntu 22.04 / 24.04 LTS ou Debian 12 avec accès SSH root ou `sudo`. Activez toujours 2 Go de swap sur les instances de 2 Go de RAM pour absorber les téléchargements d'images Docker et les pics `pg_dumpall`.
:::

## Docker Compose manuel vs Auto-hébergement avec Nitrobase

| Aspect opérationnel | `docker compose` manuel | Panneau Nitrobase auto-hébergé |
| --- | --- | --- |
| **Secrets & Clés API** | Risque élevé de laisser les clés de démo de `.env.example` | Chaque secret est généré cryptographiquement et chiffré en AES-256-GCM |
| **Clés ES256 Supabase `v1.26.04+`** | Configuration manuelle JWKS + `overlay-api-keys.yml` | Génère automatiquement `sb_publishable_...`, `sb_secret_...` et `JWT_KEYS` ES256 |
| **HTTPS & Reverse Proxy** | Configuration manuelle Nginx/Caddy/Traefik | Traefik v3 Let's Encrypt automatique ou [Cloudflare Tunnel](/fr/docs/server-networking/cloudflare-tunnel) sans port ouvert |
| **Sauvegardes DB & Storage** | Scripts cron `pg_dump` fragiles oubliant rôles et Vault | `pg_dumpall` cohérent + stockage en archive `.tar.zst` vers S3, Cloudflare R2 ou Backblaze B2 |
| **Vérification des sauvegardes** | Rarement testée avant un incident | [Restore Drills](/fr/docs/backup-recovery/restore-drills) automatisés dans des conteneurs isolés |
| **Migration Supabase Cloud** | Dump manuel, diff de schéma et synchro stockage | [Supabase Cloud Sync](/fr/docs/guides/supabase-cloud-sync) intégré |

## Étape 1 : Installer Nitrobase sur votre VPS

Connectez-vous en SSH à votre serveur Ubuntu ou Debian, téléchargez le script officiel et inspectez-le avant de l'exécuter (ou consultez sa source dans [scripts/install.sh sur GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)) :

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

L'installeur vérifie les prérequis, installe Docker si nécessaire, génère une clé `ENCRYPTION_KEY` et démarre le panneau Nitrobase. Ouvrez ensuite l'URL affichée dans votre terminal pour créer votre compte administrateur.

Si vous préférez ne pas exécuter de script shell sur l'hôte, utilisez l'image Docker officielle (`ghcr.io/aydengroup/nitrobase-installer:latest`) ou suivez la [documentation Quickstart on VPS](/fr/docs/getting-started/quickstart-vps).

## Étape 2 : Connecter et initialiser votre serveur cible

Vous pouvez déployer Supabase sur le même VPS que Nitrobase ou sur plusieurs VPS distants via SSH :

1. Ouvrez **Servers -> Add Server** dans le tableau de bord Nitrobase.
2. Saisissez l'adresse IP, le port SSH et votre clé SSH (vérification de l'empreinte SSH2 TOFU).
3. Cliquez sur **Bootstrap Server** pour configurer Docker CE, les réseaux isolés sous `/etc/nitrobase/apps` et Traefik v3 avec HTTPS Let's Encrypt.

:::note[Aucun port public ouvert ?]
Si votre VPS est derrière un pare-feu strict, activez le mode **Tunnel-Only** avec [Cloudflare Tunnel](/fr/docs/server-networking/cloudflare-tunnel) lors de la configuration du serveur.
:::

## Étape 3 : Déployer toute la pile Supabase en un clic

1. Allez dans **Apps -> Deploy New App** et choisissez **Supabase**.
2. Sélectionnez votre serveur cible et une version mensuelle officielle (ex. `v1.26.04` ou plus récente).
3. Saisissez votre nom de domaine (ex. `supabase.votredomaine.com`) en ayant pointé un enregistrement DNS `A` vers l'IP du VPS.
4. Cliquez sur **Deploy**.

Lors du déploiement, Nitrobase :
- Télécharge les images Docker épinglées de la release officielle `supabase/supabase`.
- Génère des secrets uniques pour `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY` et Studio (zéro valeur de démo).
- Provisionne les clés asymétriques ES256 `JWT_KEYS` / `JWT_JWKS`, `SUPABASE_PUBLISHABLE_KEY` et `SUPABASE_SECRET_KEY` avec `overlay-api-keys.yml` dès `v1.26.04+`.
- Diffuse les journaux de déploiement en temps réel via SSE et valide les health checks avant la mise en ligne.

Les onglets dédiés (Edge Functions, SQL Runner audité, Storage Repair) sont détaillés dans le [guide Self-Hosting Supabase](/fr/docs/guides/supabase-self-hosting).

## Étape 4 : Activer les sauvegardes chiffrées et les Restore Drills

Un simple `pg_dump` ne suffit pas pour Supabase : il omet les rôles Postgres, `pg_cron`, les propriétaires Storage et les secrets Vault. Voir [Pourquoi `pg_dump` seul casse les sauvegardes Supabase](/fr/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).

1. Connectez un bucket compatible S3 (Cloudflare R2, Backblaze B2, AWS S3 ou MinIO) dans **Backups -> Destinations**.
2. Planifiez des sauvegardes quotidiennes (`pg_dumpall` + volumes Storage en `.tar.zst`) dans **Backups** de votre app Supabase.
3. Activez **Automated Restore Drills** afin que Nitrobase restaure périodiquement votre dernière sauvegarde dans un conteneur éphémère isolé et vérifie son intégrité sans toucher à la production. Voir [Automated Restore Drills dans Nitrobase v0.3.0](/fr/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).

## Étape 5 : Migrer un projet existant depuis Supabase Cloud

Avec [Supabase Cloud Sync](/fr/docs/guides/supabase-cloud-sync), lancez un import guidé ponctuel de votre base de données, de vos buckets Storage et de vos Edge Functions vers votre instance auto-hébergée pour tout valider en staging avant la courte bascule DNS et clés API.

## Foire aux questions (FAQ)

### Quelle quantité de RAM faut-il pour auto-héberger Supabase sur un VPS ?
La pile complète consomme 1,0 à 1,5 Go de RAM au repos. Prévoyez au moins 2 Go de RAM + 2 Go de swap pour le développement/staging, et 4 à 8 Go de RAM pour la production.

### L'auto-hébergement de Supabase est-il gratuit ?
Oui. Supabase et Nitrobase peuvent être auto-hébergés gratuitement sur votre propre serveur. Vous ne payez que votre hébergeur VPS (souvent $5–$20/mois chez Hetzner, DigitalOcean ou Vultr) et quelques dollars par mois pour le stockage S3/R2 des sauvegardes.

### Peut-on exécuter plusieurs instances Supabase ou d'autres apps sur le même VPS ?
Oui. Nitrobase isole chaque application dans son propre dossier et réseau Docker derrière Traefik v3, ce qui permet de faire tourner Supabase avec des apps Git/Next.js, Redis, n8n ou PocketBase tant que la RAM suffit.

### Comment Nitrobase gère-t-il les mises à jour Supabase sans casser le fichier `.env` ?
Nitrobase épingle les versions mensuelles officielles de `supabase/supabase`, conserve vos secrets chiffrés lors des mises à jour et applique un rollback piloté par politique si un health check échoue.

### Les agents de code IA peuvent-ils administrer mon VPS Supabase auto-hébergé ?
Oui. Nitrobase intègre un [serveur Model Context Protocol (MCP)](/fr/docs/api-reference/mcp-server) avec permissions RBAC fines permettant à Cursor ou Claude Code d'inspecter les logs et vérifier la santé du serveur sans accès SSH root brut.
