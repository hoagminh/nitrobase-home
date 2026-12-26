---
title: "Auto-héberger Supabase sur Hetzner Cloud (Guide 2026) : CAX vs CPX, Cloudflare Tunnel & Backups R2"
description: "Guide pratique pour auto-héberger Supabase sur Hetzner Cloud avec Nitrobase : choix CAX ARM64 vs CPX x86, pare-feu Hetzner Cloud, routage Cloudflare Tunnel sans ports web publics et sauvegardes Cloudflare R2 vérifiées par Restore Drills."
publishedAt: "2026-12-26"
author: "nitrobase"
category: "tutorial"
tags:
  - "supabase"
  - "hetzner"
  - "self-hosting"
  - "cloudflare-tunnel"
  - "cloudflare-r2"
  - "vps"
coverImage: "/uploads/blog-self-host-supabase-hetzner-cover.jpg"
featured: true
draft: false
---

**En bref (TL;DR) :** Pour auto-héberger Supabase sur Hetzner Cloud à coût matériel fixe, déployez un **CAX21 (4 vCPU ARM64, 8 Go RAM)** en Europe ou un **CPX31 (4 vCPU AMD x86, 8 Go RAM)** en EU/US/SG sous Ubuntu 24.04 LTS, bloquez les ports entrants `80` et `443` dans Hetzner Cloud Firewall, déployez une version épinglée de Supabase (`v1.YY.MM`) via [Nitrobase](/fr/docs/getting-started/quickstart-vps), exposez Studio et vos API via **Cloudflare Tunnel (mode `Tunnel only`)** et planifiez des sauvegardes `.tar.zst` vers **Cloudflare R2** vérifiées par des Restore Drills automatisés.

Hetzner Cloud est un choix courant pour auto-héberger Supabase grâce à ses disques NVMe, son coût mémoire bas et ses 20 To de trafic inclus en Europe. Le matériel abordable n'est toutefois qu'un point de départ : un fonctionnement sûr demande aussi des règles SSH et pare-feu strictes, des secrets générés, des sauvegardes hors site et des vérifications régulières de restauration.

## Choisir le bon serveur Hetzner : CAX (ARM64) vs CPX (x86_64)

*Note tarifaire : Les fourchettes ci-dessous sont indicatives (hors TVA). Vérifiez toujours les tarifs, disponibilités et quotas de trafic actuels sur [Hetzner Cloud](https://www.hetzner.com/cloud) avant de provisionner, les régions US et Singapour étant généralement plus chères avec moins de trafic inclus qu'en Europe.*

À titre d'estimation de référence pour une configuration par défaut, une pile Supabase complète consomme généralement environ 1,0 à 1,5 Go de RAM au repos, mais l'usage réel varie selon la version, les services activés et les réglages PostgreSQL (voir le [Supabase Self-Hosting Guide](/fr/docs/guides/supabase-self-hosting)). Les versions actuelles de Nitrobase et les images officielles de Supabase prennent en charge `amd64` et `arm64`, mais vérifiez toujours la compatibilité `linux/arm64` de vos conteneurs ou extensions tiers :

| Forfait Hetzner | Architecture & Région | Caractéristiques | Prix indicatif EU uniquement (US/SG plus élevé) | Usage typique |
| --- | --- | --- | --- | --- |
| **CAX11** | Ampere ARM64 (EU) | 2 vCPU, 4 Go RAM, 40 Go NVMe | ~$4–$5 / mois (EU) | Staging, dev, petits projets |
| **CPX21** | AMD x86_64 (EU / US / SG) | 3 vCPU, 4 Go RAM, 80 Go NVMe | ~$8–$11 / mois (EU) | Petite app en production ou staging US/SG |
| **CAX21** | Ampere ARM64 (EU) | 4 vCPU, 8 Go RAM, 80 Go NVMe | ~$7–$9 / mois (EU) | Bon équilibre RAM/coût en EU pour Supabase + Restore Drills |
| **CPX31** | AMD x86_64 (EU / US / SG) | 4 vCPU, 8 Go RAM, 160 Go NVMe | ~$16–$22 / mois (EU) | Production US/SG ou conteneurs tiers uniquement x86 |
| **CAX31 / CPX41** | ARM64 (EU) / x86 (Tous) | 8 vCPU, 16 Go RAM, 160–240 Go NVMe | ~$14–$35 / mois (EU) | `pgvector` intensif, multi-projets, forte charge Realtime |

:::tip[Compatibilité ARM64 (`CAX`)]
Vérifiez que chaque image Docker et extension Postgres de votre pile dispose d'un build `linux/arm64` avant de choisir `CAX`. Préférez `CPX` (x86_64) pour US/Singapour ou pour des images uniquement `linux/amd64`.
:::

## Architecture de référence : zéro port web ouvert + backups R2 sans frais d'egress

Au lieu d'exposer Traefik sur les ports publics `80` et `443`, associez Hetzner Cloud Firewall à [l'intégration Cloudflare Tunnel de Nitrobase](/fr/docs/server-networking/cloudflare-tunnel) et à [Cloudflare R2](/fr/docs/backup-recovery/destinations) :

![Architecture VPS Hetzner Cloud avec ports 80/443 bloqués, réseau isolé nitrobase-tunnel, pile Supabase et sauvegardes Cloudflare R2](/uploads/blog-hetzner-tunnel-r2-architecture.jpg)

## Étape 1 : Provisionner le VPS Hetzner et le Cloud Firewall

1. Dans la **Hetzner Cloud Console**, créez un serveur Ubuntu 24.04 LTS (ou Debian 12), associez votre clé publique SSH et activez IPv4.
2. Créez et attachez un Hetzner Cloud Firewall :
   - **Avec Cloudflare Tunnel Only (recommandé) :** Restreignez TCP `22` (SSH) à votre IP d'administration joignable ou au CIDR de sortie de votre bastion/VPN (si vous basculez ensuite SSH sur Tailscale, le trafic passe par l'interface Tailscale et vous pouvez aussi fermer le port public `22`). Laissez TCP `80` et `443` fermés.
   - **Avec Traefik v3 Let's Encrypt en direct :** Autorisez TCP `22` (restreint à votre IP/CIDR admin), TCP `80` et TCP `443`.
   - Laissez le trafic sortant ouvert pour Docker, `cloudflared` et `rclone`.
3. Sur un VPS 4 Go de RAM, ajoutez 2 Go de swap pour absorber les pics lors des pulls d'images et de `pg_dumpall` :

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Étape 2 : Inspecter et installer Nitrobase

Avant d'exécuter tout script avec `sudo`, téléchargez-le, vérifiez ce qu'il installe et modifie (Docker CE, `/opt/nitrobase`, `.env`, pile Compose) et comparez-le aux artefacts versionnés sur [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) ou [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh) :

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
# N'exécutez en root qu'après avoir relu le script
sudo bash install.sh
```

Vous pouvez également déployer sans script shell via l'image Docker d'installation officielle (`ghcr.io/aydengroup/nitrobase-installer:latest`), détaillée dans le [VPS Quickstart Guide](/fr/docs/getting-started/quickstart-vps).

## Étape 3 : Déployer une version épinglée de Supabase

1. Dans l'interface Nitrobase, ouvrez **Apps → New App → Supabase**.
2. Sélectionnez une version mensuelle officielle `supabase/supabase` (`v1.YY.MM`).
3. Nitrobase remplace tous les secrets de démonstration par des clés générées cryptographiquement (`POSTGRES_PASSWORD`, `JWT_SECRET`, clés HS256 et, dès `v1.26.04+`, clés asymétriques ES256).

Consultez le [Supabase Self-Hosting Guide](/fr/docs/guides/supabase-self-hosting) et [How to Self-Host Supabase on Any VPS in 5 Minutes](/fr/blog/how-to-self-host-supabase-on-vps) pour les détails complets.

## Étape 4 : Exposer Supabase sans ports web publics via Cloudflare Tunnel

Nitrobase isole le trafic du tunnel sur un réseau Docker privé dédié (`nitrobase-tunnel`, par défaut `172.31.254.0/29`) partagé **uniquement** par `nitrobase-traefik` (`172.31.254.2:8081`) et `nitrobase-cloudflared` :

1. Dans **Cloudflare Zero Trust → Networks → Tunnels**, créez un tunnel `cloudflared` et copiez son jeton.
2. Dans Nitrobase, ouvrez **Server → Settings → Cloudflare Tunnel**, collez le jeton (stocké dans `/etc/nitrobase/tunnel/cloudflared.env` en `0600` et chiffré en base PostgreSQL) et activez **Tunnel only**.
3. Dans Cloudflare Zero Trust, créez les Public Hostnames (`api.yourdomain.com`, `studio.yourdomain.com`) pointant vers :

```text
http://nitrobase-traefik:8081
```

4. Dans l'onglet **Domains** de votre app Supabase sur Nitrobase, cochez **Via Cloudflare Tunnel**.

Détails de l'isolation réseau : [I Wanted HTTPS on My VPS Without Opening Ports 80 and 443](/fr/blog/i-wanted-https-on-my-vps-without-opening-ports-80-and-443-30i2).

:::tip[Protéger Supabase Studio avec Cloudflare Access]
Ajoutez une politique **Cloudflare Access** (OTP e-mail, GitHub ou Google) devant `studio.yourdomain.com` afin que votre console de base de données ne soit jamais exposée directement.
:::

## Étape 5 : Sauvegardes hors site Cloudflare R2 & Restore Drills automatisés

Les snapshots Hetzner résident dans le même compte fournisseur. Associer Hetzner à Cloudflare R2 offre une sauvegarde externe sans frais d'egress R2 — gardez toutefois à l'esprit que les Restore Drills consomment de la bande passante entrante sur le VPS, du temps et de l'espace disque temporaire (le preflight exige par défaut `4×` la taille de l'archive plus `1024 Mio` d'espace libre, voir [Automated Restore Drills](/fr/docs/backup-recovery/restore-drills)) :

1. Dans Cloudflare, créez un **bucket R2** et un jeton API restreint à ce bucket (Object Read & Write).
2. Dans Nitrobase, allez dans **Data → Destinations → Add destination**, choisissez **Cloudflare R2**, renseignez votre Account ID, le bucket et les clés, puis cliquez sur **Test** (test complet **Write → Read → Delete** via `rclone/rclone:1.71.1`).
3. Dans l'onglet **Backups** de votre app Supabase, configurez un planning quotidien (`0 3 * * *`) et activez **Scheduled Restore Drills**.

Lors de chaque sauvegarde, Nitrobase arrête d'abord les services d'écriture tout en gardant PostgreSQL actif, exécute un `pg_dumpall` cohérent, empaquette volumes et `env.enc` chiffré dans une archive `.tar.zst` avec `manifest.json` (SHA-256) et l'envoie vers R2. Lors de chaque [Automated Restore Drill](/fr/docs/backup-recovery/restore-drills), Nitrobase télécharge l'archive, vérifie les SHA-256, démarre une copie isolée **limitée à la base de données**, compare le nombre exact de lignes PostgreSQL et la taille/nombre de fichiers des volumes, journalise l'audit puis supprime la copie temporaire. *(Note : les Restore Drills vérifient la restauration et l'intégrité des données, sans lancer de tests HTTP bout en bout sur Kong, Auth, PostgREST ou Edge Functions.)*

## Compromis et limites d'un VPS Hetzner unique

- **Domaine de panne unique :** En cas de maintenance matérielle ou de panne du nœud Hetzner, Supabase reste indisponible jusqu'au retour du serveur ou la restauration de l'archive R2 sur un nouveau VPS.
- **Snapshots vs PITR continu :** Les sauvegardes `.tar.zst` cohérentes offrent des points de restauration quotidiens/horaires, non une reprise continue seconde par seconde par streaming WAL.
- **Latence et trafic régional :** Les meilleurs tarifs et les 20 To inclus concernent l'Europe ; les régions US et Singapour incluent 1 à 2 To.
- **Maintenance OS et conformité :** Les mises à jour système, le durcissement SSH et la conformité SOC2/HIPAA restent à votre charge. Voir [Supabase Cloud vs. Self-Hosted Cost Guide (2026)](/fr/blog/supabase-cloud-vs-self-hosted-cost-guide) et [Nitrobase vs Coolify vs Dokploy](/fr/blog/nitrobase-vs-coolify-vs-dokploy-supabase).

## Foire aux questions (FAQ)

### Vaut-il mieux choisir Hetzner CAX (ARM64) ou CPX (x86_64) pour Supabase ?
En Europe, **CAX21 (4 vCPU ARM64, 8 Go RAM)** offre le meilleur rapport performances/prix car Nitrobase et les images Supabase officielles supportent nativement `arm64`. Choisissez **CPX31 (x86_64)** pour les régions US/Singapour ou des conteneurs tiers uniquement x86.

### Quelle quantité de RAM prévoir sur Hetzner pour Supabase + Restore Drills ?
Pour la production, **8 Go de RAM (`CAX21` / `CPX31`)** sont recommandés afin que PostgreSQL dispose de suffisamment de mémoire et que les Restore Drills puissent démarrer un conteneur Postgres temporaire sans perturber les services actifs.

### Pourquoi privilégier Cloudflare R2 plutôt qu'une Hetzner Storage Box ?
Les deux fonctionnent avec `rclone`, mais **Cloudflare R2** stocke vos sauvegardes chez un fournisseur distinct et ne facture **$0 de frais d'egress** lors des téléchargements répétés des Restore Drills.

### Peut-on utiliser Traefik Let's Encrypt directement au lieu de Cloudflare Tunnel ?
Oui. Ouvrez simplement les ports `80` et `443` dans Hetzner Cloud Firewall si vous préférez un accès direct sans proxy Cloudflare (notamment pour éviter les limites de taille d'upload sur de gros fichiers Storage).

### Que se passe-t-il si le VPS Hetzner tombe définitivement en panne ?
Tant que vos sauvegardes sont stockées sur Cloudflare R2 et que votre `ENCRYPTION_KEY` est sauvegardée dans un gestionnaire de mots de passe, vous pouvez provisionner un nouveau VPS Hetzner, installer Nitrobase, reconnecter R2 et restaurer votre pile Supabase depuis la dernière archive `.tar.zst` vérifiée.
