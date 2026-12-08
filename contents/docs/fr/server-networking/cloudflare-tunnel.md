---
title: Intégration Cloudflare Tunnel
description: "Publiez vos applications sans ouvrir les ports 80 ou 443 grâce à Cloudflare Tunnel et au point d'entrée tunnel isolé de Traefik."
---

Un serveur géré peut publier ses applications via un [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) au lieu d'exposer les ports publics `80` et `443`. Nitrobase n'a besoin que du jeton de connecteur du tunnel — il n'appelle jamais l'API Cloudflare et ne stocke aucun identifiant de compte Cloudflare.

## Étapes de configuration

1. Dans le tableau de bord **Cloudflare Zero Trust**, allez dans **Networks → Tunnels**, créez un tunnel géré à distance (`cloudflared`) et copiez son jeton de connecteur.
2. Dans Nitrobase, ouvrez **Server → Settings → Cloudflare Tunnel** :
   - Collez le jeton de connecteur (stocké dans `/etc/nitrobase/tunnel/cloudflared.env` avec les permissions `0600` et chiffré dans PostgreSQL).
   - Activez le tunnel.
   - Activez éventuellement le mode **Tunnel only** afin que Traefik ne lie pas les ports publics `80`/`443` sur le pare-feu de l'hôte.
3. Dans Cloudflare Zero Trust, ajoutez un **Public Hostname** pour chaque domaine pointant vers le service :
   ```text
   http://nitrobase-traefik:8081
   ```
4. Dans Nitrobase, marquez le domaine comme **Via Cloudflare Tunnel** dans l'onglet **Domains** de l'application.

## Architecture d'isolation réseau

Nitrobase isole le trafic du tunnel sur un réseau Docker privé dédié (`nitrobase-tunnel`, sous-réseau par défaut `172.31.254.0/29`) partagé **uniquement** par `nitrobase-traefik` (lié à `172.31.254.2:8081`) et `nitrobase-cloudflared` :

- Les conteneurs d'applications sur `nitrobase-network` ne peuvent pas atteindre le point d'entrée du tunnel.
- Les domaines routés via le tunnel sont attachés exclusivement au point d'entrée privé `:8081`, de sorte que personne ne puisse contourner Cloudflare Access ou le WAF en envoyant des requêtes directement vers l'IP publique du serveur sur le port `80`/`443`.
- Nitrobase interroge le point de terminaison de métriques interne `/ready` de `cloudflared` (`CLOUDFLARED_METRICS_PORT`, par défaut `20241`) pour afficher l'état en direct du connecteur de tunnel.

:::tip[Aucun port web ouvert]
Avec **Tunnel only** activé, vous pouvez bloquer complètement les ports `80` et `443` dans le pare-feu de votre VPS — seules les connexions sortantes depuis `cloudflared` sont nécessaires.
:::
