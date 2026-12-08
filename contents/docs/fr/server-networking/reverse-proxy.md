---
title: "Reverse Proxy & En-têtes de confiance"
description: "Configuration de TRUST_PROXY, TRUSTED_PROXY_HOPS, APP_URL et des en-têtes de sécurité HSTS derrière Traefik ou Cloudflare."
---

Lorsque Nitrobase s'exécute derrière un reverse proxy — tel que sa propre route de panneau Traefik v3, un proxy externe ou Cloudflare — les connexions TCP entrantes proviennent du proxy plutôt que de l'utilisateur final.

## Configurer `TRUST_PROXY` et `TRUSTED_PROXY_HOPS`

Pour garantir que la limitation de débit de connexion, les limites de débit API, les journaux d'audit et les alertes de sécurité (`security.new_login`) enregistrent la véritable adresse IP du client :

```bash
APP_URL=https://panel.example.com
TRUST_PROXY=true
TRUSTED_PROXY_HOPS=1
```

- **`TRUST_PROXY` (par défaut `false`) :** N'activez cette option que lorsque **chaque** requête vers Nitrobase arrive via un reverse proxy de confiance (par ex. après avoir défini `PANEL_BIND=127.0.0.1:3000`). Si un accès direct en clair reste ouvert, les clients pourraient usurper `X-Forwarded-For`.
- **`TRUSTED_PROXY_HOPS` (par défaut `1`, plage `1–5`) :** Le nombre de proxys de confiance devant Nitrobase qui ajoutent des entrées à `X-Forwarded-For`. Nitrobase lit l'IP à ce nombre d'entrées en partant de la **droite** et ignore tout ce qui se trouve plus à gauche envoyé par le client.
  - Derrière la propre route de panneau Traefik de Nitrobase uniquement : `TRUSTED_PROXY_HOPS=1`.
  - Derrière Cloudflare + Traefik : `TRUSTED_PROXY_HOPS=2`.
- **`APP_URL` :** Définissez l'URL publique `https://` de votre panneau. Nitrobase ne marque les cookies de session comme `Secure` que lorsque `APP_URL` commence par `https://`, et l'utilise pour les liens absolus dans les URL d'invitation, les messages de notification et l'URL du serveur OpenAPI.

## Middleware d'en-têtes de sécurité (Traefik)

Nitrobase gère un middleware partagé `secure-headers` dans `/etc/nitrobase/traefik/dynamic/middlewares.yml` pour les applications routées, incluant HTTP Strict Transport Security (HSTS) :

- `TRAEFIK_HSTS_SECONDS` (par défaut `31536000` — 1 an)
- `TRAEFIK_HSTS_PRELOAD` (par défaut `true` ; définissez sur `false` si des domaines d'applications risquent d'avoir besoin de HTTP en clair à l'avenir, car les listes de préchargement HSTS des navigateurs sont difficiles à annuler)
