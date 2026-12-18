---
title: "Comment un PaaS auto-hébergé génère des configurations Traefik multi-apps en toute sécurité sans le chaos des labels Docker"
description: "La plupart des configurations Docker sur serveur unique configurent Traefik avec des labels de conteneurs dans docker-compose.yml...."
publishedAt: "2026-12-12"
author: "nitrobase"
category: "engineering"
tags:
  - "traefik"
  - "docker"
  - "devops"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F3wsnyap1eth18ye2c7qm.png"
featured: false
draft: false
---

La plupart des configurations Docker sur serveur unique configurent Traefik avec des labels de conteneurs dans `docker-compose.yml`. Cela fonctionne bien pour deux ou trois applications personnelles.

Dès que vous construisez un PaaS auto-hébergé multi-apps, les labels de conteneurs deviennent un handicap :

- Un fichier Compose fourni par un utilisateur peut déclarer des labels qui entrent en collision avec les noms de routeurs ou de middlewares d'une autre application — voire qui les détournent.
- Ajouter un domaine, activer ou désactiver HTTPS, ou placer un nom d'hôte derrière un Cloudflare Tunnel vous oblige à recréer des conteneurs applicatifs en cours d'exécution juste pour modifier un label.
- Des cas limites subtils — comme rediriger `/` sans casser les API `POST /`, ou échouer de manière sécurisée (fail closed) lorsque les identifiants Basic Auth sont absents — sont pénibles à exprimer proprement dans des chaînes de labels plates.

Dans **Nitrobase**, le routage Traefik n'est jamais piloté par des labels de conteneurs utilisateur. À la place, chaque application dispose de son propre fichier **YAML de fournisseur de fichiers (file-provider)** généré (`app-<appKey>.yml`), construit par un pipeline TypeScript pur et couvert par des tests unitaires dans `src/server/services/templates/route-auth.ts` et `src/server/services/templates/traefik-dynamic.ts`.

Voici comment ce pipeline transforme un manifeste de template et les domaines d'une application en une configuration de routage Traefik isolée.

## Le pipeline de routage en 4 étapes

```text
App domains + template.toml manifest
        |
        v
1. withPathRoutes() + withRootRedirects()   (expand sub-path routes & GET / redirects)
        |
        v
2. withRouteAuth()                          (fail-closed bcrypt Basic Auth per service)
        |
        v
3. servedThroughTunnel()                    (move tunnel hosts off public :80 -> `tunnel`)
        |
        v
4. generateTraefikDynamic()                 (validate & emit isolated `app-<key>.yml`)
```

Chaque étape est une transformation pure sur `RouteInput[]`, ce qui rend chaque cas limite testable sans avoir à démarrer Traefik.

## Étape 1 : Déploiement des routes par chemin et redirections racine `GET` uniquement (`route-auth.ts`)

De nombreuses stacks auto-hébergées exposent plusieurs services internes derrière un même domaine — par exemple, une application principale sur `/` et une console d'administration ou une API sur `/api` ou `/studio`.

`withPathRoutes()` lit `[[domains]].paths` depuis le manifeste du template et déploie chaque route principale en entrées `RouteInput` supplémentaires partageant les mêmes paramètres `host` et `https`, en ciblant le `service` et le `port` de chaque sous-chemin via `Host(\`...\`) && PathPrefix(\`...\`)`.

Avant de déployer les sous-chemins, `withRootRedirects()` attache toute directive `root_redirect` du template (par exemple, rediriger `/` vers `/console`). Dans `generateTraefikDynamic()`, ce routeur de redirection comporte une contrainte critique :

```yaml
rule: "Host(`storage.example.com`) && Path(`/`) && Method(`GET`)"
```

Pourquoi `Method('GET')` avec `permanent: false` ? Parce que des API hébergées sur le même domaine — comme S3 STS — envoient des requêtes `POST /` directement sur le chemin racine. Rediriger toutes les méthodes sur `/` casserait les clients API ; restreindre la redirection à `GET` envoie les navigateurs vers la console tout en laissant les appels API `POST /` intacts.

## Étape 2 : Basic Auth fail-closed et `removeHeader: true`

Les templates peuvent marquer certains services comme protégés par HTTP Basic Auth (`domain.basic_auth`), en référençant les variables d'environnement de l'application pour le nom d'utilisateur et le mot de passe.

`withRouteAuth()` impose trois règles strictes :

1. **Échec sécurisé / fail closed (`ROUTE_AUTH_MISSING`) :** Si un service exige une Basic Auth dans le manifeste et que la variable de nom d'utilisateur ou de mot de passe est manquante, le pipeline lève une erreur au lieu de router le service sans protection.
2. **Bcrypt à faible coût (`bcryptHasher`) :** Traefik vérifie le hachage bcrypt sur chaque requête HTTP entrante ; le facteur de coût est donc délibérément maintenu bas afin d'éviter que la Basic Auth ne devienne un goulot d'étranglement CPU.
3. **Suppression des identifiants en amont (`removeHeader: true`) :** Dans `generateTraefikDynamic()`, chaque middleware `basicAuth` valide `HTPASSWD_LINE` (format bcrypt `$2a$`/`$2b$`/`$2y$`) et définit `removeHeader: true` afin que l'en-tête Basic Auth du proxy ne soit jamais transmis au conteneur cible (où il pourrait entrer en conflit avec le propre en-tête `Authorization` de l'application).

## Étape 3 : Garder les hôtes Cloudflare Tunnel hors du port public `:80` (`servedThroughTunnel`)

Une erreur courante de reverse-proxy avec Cloudflare Tunnels consiste à faire pointer `cloudflared` vers le point d'entrée public `web` (`:80`) de Traefik et à y servir le nom d'hôte.

Cela crée deux bugs à la fois :

- Quiconque découvre la véritable adresse IP de votre VPS peut envoyer `Host: app.example.com` directement sur `:80` et **contourner complètement Cloudflare Access et le WAF**.
- Si la redirection HTTPS est toujours attachée à `web`, la requête HTTP en clair du tunnel Cloudflare frappe `:80` et se retrouve piégée dans une boucle de redirection infinie.

`servedThroughTunnel()` marque chaque hôte de tunnel avec `{ https: false, tunnel: true }`. Dans `generateTraefikDynamic()`, les routes de tunnel se lient exclusivement au **point d'entrée interne non publié `tunnel`** de Traefik — jamais à `web`, sans `certResolver` ACME et sans middleware de redirection HTTPS.

## Étape 4 : YAML isolé par application (`app-<appKey>.yml`)

Enfin, `generateTraefikDynamic()` transforme la liste de routes validée en un fichier autonome par application (`traefikAppFileName(traefikAppKey(appId))` -> `app-<12-char-id>.yml`) :

- **Zéro collision entre applications :** Chaque nom de routeur, de service et de middleware est préfixé par `app-<appKey>-` (`app-a1b2c3d4e5f6-0`, `app-a1b2c3d4e5f6-0-auth`, `app-a1b2c3d4e5f6-https-redirect`).
- **Validation avant écriture :** Les noms d'hôtes (`assertHostname`), la résolution des conteneurs (`ROUTE_SERVICE_UNKNOWN`), les ports (`1..65535`), les préfixes de chemin (`/^\/[A-Za-z0-9._~\-/]*$/`) et les identités `host + pathPrefix` en double (`ROUTE_DUPLICATE`) sont tous vérifiés avant qu'un seul octet de YAML ne soit écrit.
- **Upstreams par nom de conteneur :** Chaque service pointe directement vers `http://<container>:<port>` sur le réseau proxy partagé, si bien que changer de domaine, activer la Basic Auth ou basculer vers un Cloudflare Tunnel ne réécrit que `app-<appKey>.yml` — Traefik le recharge à chaud sans aucun redémarrage de conteneur.

## Ma checklist pour le routage Traefik multi-apps via file-provider

- [ ] Générer un fichier YAML dynamique isolé par application (`app-<key>.yml`) avec des identifiants de routeur/service/middleware préfixés plutôt que de faire confiance aux labels de conteneurs utilisateur
- [ ] Restreindre les redirections racine à `Path('/') && Method('GET')` afin que les endpoints API `POST /` (comme S3 STS) continuent de fonctionner
- [ ] Échouer de manière sécurisée (fail closed) lorsqu'un service protégé n'a pas d'identifiants Basic Auth, et définir `removeHeader: true` sur les middlewares `basicAuth`
- [ ] Router les noms d'hôtes Cloudflare Tunnel uniquement sur un point d'entrée interne non publié — jamais sur `:80` public — pour éviter le contournement du WAF et les boucles de redirection
- [ ] Modéliser la génération des routes sous forme de fonctions pures (`RouteInput[] -> YAML`) afin que chaque invariant de sécurité soit couvert par des tests unitaires rapides

Sortir le routage Traefik des labels Docker pour l'intégrer dans un pipeline file-provider pur, par application, transforme la configuration du reverse-proxy d'un assemblage fragile de chaînes de caractères en une infrastructure as code déterministe et testable.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
