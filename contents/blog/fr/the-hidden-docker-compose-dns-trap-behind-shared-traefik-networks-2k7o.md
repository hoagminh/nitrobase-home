---
title: "Le piège DNS caché de Docker Compose derrière les réseaux Traefik partagés"
description: "Presque tous les tutoriels d'auto-hébergement pour Traefik et Docker Compose montrent le même schéma : créer un..."
publishedAt: "2026-11-27"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "traefik"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fu2bd9ojgyiiawrmtuh9g.png"
featured: false
draft: false
---

Presque tous les tutoriels d'auto-hébergement pour Traefik et Docker Compose présentent le même schéma : créer un réseau externe `proxy`, puis l'ajouter au fichier `docker-compose.yml` de chaque application :

```yaml
services:
  kong:
    image: kong:2.8
    networks:
      - default
      - proxy
```

Cela fonctionne parfaitement pour votre première application. Tout semble même bien se passer pour la deuxième — jusqu'à ce que deux applications distinctes sur le même VPS partagent un nom de service Compose comme `kong`, `web`, `api`, `app` ou `db`.

Ce que la plupart des gens ignorent, c'est que **Docker Compose enregistre le nom court du service comme alias DNS sur *chaque* réseau déclaré dans ce fichier Compose** — pas seulement sur le réseau privé `default` de l'application, mais aussi sur le réseau partagé `proxy`.

Si l'application A et l'application B ont toutes deux un service nommé `kong` rattaché à `proxy` via `docker-compose.yml`, le DNS intégré de Docker associe `kong` sur `proxy` aux *deux* conteneurs. Lorsque le tableau de bord interne de l'application A résout `http://kong:8000`, il peut tomber sur **le conteneur de l'application B** et envoyer la clé `service_role` de l'application A directement vers la passerelle de la mauvaise application.

Nous avons rencontré exactement ce type de collision DNS inter-applications en développant **Nitrobase** — et le résoudre a impliqué de modifier la façon dont les réseaux partagés sont rattachés dans chaque commande du cycle de vie des conteneurs.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Ce modèle ne constitue pas une politique réseau Kubernetes complète ni une isolation par service mesh L7. Son objectif est plus ciblé et pratique pour un seul VPS : garantir que les conteneurs partageant un réseau de reverse-proxy ou de liaison de base de données ne puissent jamais résoudre accidentellement le nom de service d'une autre application.

## Pourquoi `docker network connect` se comporte différemment de Compose

Traefik, la sonde de santé de Nitrobase et les liaisons de base de données n'ont jamais besoin de noms de service nus comme `kong` ou `web` sur un réseau partagé : ils s'adressent aux conteneurs par leur **nom de conteneur** unique (par exemple, `myapp-kong`).

Contrairement à `docker compose`, exécuter simplement :

```bash
docker network connect <shared-network> <container-name>
```

sans `--alias` n'enregistre **que** le nom unique du conteneur et son ID court sur ce réseau. Aucun nom de service nu (`kong`, `db`, `web`) n'est jamais enregistré sur le bridge partagé.

La règle de Nitrobase est donc stricte : **les fichiers `docker-compose.yml` générés ne déclarent jamais le réseau proxy partagé ni les réseaux de liaison de base de données.** À la place, Nitrobase écrit un petit fichier compagnon dans le dossier de l'application (`.nitrobase-networks`, une paire `<container>\t<network>` par ligne, avec blocage de tout montage bind dans un conteneur).

## Éviter la condition de concurrence au démarrage avec `up --no-start` -> `attach` -> `up`

La solution naïve évidente consiste à :

1. Exécuter `docker compose up -d`
2. Exécuter `docker network connect` ensuite

Cela crée immédiatement une condition de concurrence au démarrage. Un conteneur qui a besoin de son réseau de liaison de base de données dès le lancement — ou qui doit être joignable par Traefik dès la seconde zéro — démarre *avant* que `docker network connect` n'ait été exécuté.

À la place, chaque `compose up` dans Nitrobase (`composeLifecycleCommand`) s'exécute en trois étapes :

```text
1. docker compose up --no-start [--force-recreate ...]
        |   Creates/recreates containers without booting them yet
        |   (strips start-only flags: -d, --detach, --wait)
        v
2. attachNetworksScript (.nitrobase-networks)
        |   Verifies container name starts with "<folder>-"
        |   AND label nitrobase.app == <appId> (blocks name squatting)
        |   Skips already-attached pairs -> docker network connect <net> <container>
        v
3. docker compose up -d [without --force-recreate]
            Boots every container ALREADY attached to its shared networks
```

Notez deux garde-fous subtils dans ce flux :

- **`--force-recreate` est retiré avant l'étape 3.** Si vous passiez `--force-recreate` aux deux phases, l'étape 3 recréerait immédiatement les conteneurs une seconde fois — effaçant ainsi les rattachements réseau que vous venez d'appliquer à l'étape 2 !
- **Vérification de propriété avant le rattachement.** Avant d'exécuter `docker network connect`, le script vérifie que le nom du conteneur commence par le préfixe `<folder>-` de l'application *et* que son label Docker `nitrobase.app` correspond à l'ID d'application attendu. Si un autre conteneur squatte un nom prévisible, l'étape de rattachement échoue au lieu de rejoindre silencieusement le mauvais réseau.

Pour `start` et `restart`, Nitrobase effectue le rattachement *avant* le démarrage (les conteneurs arrêtés conservent leurs rattachements réseau). Pour `create`, il l'effectue juste après.

## Détecter et corriger automatiquement les alias Compose étrangers

Et si une application a été déployée avant l'existence de cette règle, ou si quelqu'un a exécuté manuellement `docker compose up` avec un réseau partagé déclaré dans le YAML ?

La surveillance en arrière-plan de Nitrobase n'inspecte que les conteneurs appartenant à l'instance actuelle du panneau (`nitrobase.instance=<id>` et `nitrobase.app`) et lit les alias de chaque conteneur sur le réseau proxy. Tout alias autre que le nom propre du conteneur et son ID hexadécimal court est classé comme un **alias étranger** (`foreignAliases`).

`planNetworkRepairs` gère alors deux cas d'auto-réparation :

| Condition détectée | Action de réparation | Commande exécutée |
|---|---|---|
| Le conteneur est sur le réseau proxy avec des alias Compose étrangers (`kong`, `<project>-<service>-1`, etc.) | `realias` | `docker network disconnect` suivi immédiatement de `docker network connect` (reconnexion en moins d'une seconde qui supprime tous les alias étrangers) |
| Le conteneur routé (`nitrobase.routed=true`) est absent du réseau proxy | `attach` | `docker network connect` |

Pour éviter une boucle infinie de déconnexion/reconnexion si quelque chose en dehors de Nitrobase continue de rattacher un conteneur avec des alias Compose, `guardNetworkRepairs` ajoute une **protection contre le battement** (*flap guard*) : si le même conteneur nécessite la même réparation pendant plus de `maxAttempts` cycles de surveillance consécutifs, Nitrobase cesse de le reconnecter à chaque cycle et déclenche à la place une alerte `network_flap`.

## Un piège bonus de Docker `inspect` rencontré en chemin

Lors du développement de l'inspecteur réseau, nous sommes tombés sur une subtilité étonnante de la CLI Docker :

```text
{{.ID}}   <-- Go struct field name (stays on typed inspect result)
{{.Id}}   <-- JSON key name (fails typed lookup -> Docker falls back to raw JSON!)
```

Lorsqu'un template `docker inspect --format` utilise `.Id` au lieu de `.ID`, Docker ne parvient pas à évaluer le template sur la structure Go et bascule silencieusement vers une évaluation sur la map JSON brute. Sur les conteneurs *sans* healthcheck, le JSON brut omet complètement `State.Health` — ce qui fait échouer `{{if .State.Health}}` et exclut silencieusement ce conteneur de toute la sortie de `inspect`. S'en tenir strictement aux noms de champs de la structure Go (`.ID`, `.Name`, `.NetworkSettings.Networks`) maintient l'évaluation sur le chemin typé et évite les lignes manquantes.

## Ce que la suppression des alias Compose n'isole toujours pas

Supprimer les alias de noms de service partagés empêche les collisions DNS accidentelles entre applications et le détournement de noms d'hôte sur le même réseau proxy. En revanche, cela ne bloque **pas** le trafic TCP brut d'IP à IP entre deux conteneurs rattachés au même réseau bridge : si l'application A est compromise et scanne activement le sous-réseau du bridge, elle peut toujours atteindre le port d'un autre conteneur sur ce bridge, à moins d'appliquer un pare-feu L3 / une isolation réseau ou d'utiliser des hôtes distincts.

## Ma checklist pour les hôtes multi-applications Traefik + Docker Compose

- [ ] Ne jamais déclarer de réseau `proxy` partagé dans les fichiers `docker-compose.yml` propres à chaque application lorsque plusieurs applications peuvent partager des noms de service (`web`, `api`, `app`, `kong`, `db`)
- [ ] Rattacher uniquement les conteneurs routés via `docker network connect` (sans `--alias`) afin que seuls les noms de conteneur uniques soient résolus sur le réseau partagé
- [ ] Utiliser `up --no-start` -> `attach` -> `up` (avec `--force-recreate` uniquement en phase 1) pour que les conteneurs démarrent avec leurs réseaux déjà connectés
- [ ] Inspecter les conteneurs existants sur votre réseau proxy partagé (`docker inspect --format '{{.Name}} -> {{with index .NetworkSettings.Networks "proxy"}}{{join .Aliases ","}}{{end}}'`) pour repérer quels noms de service courts entrent actuellement en collision
- [ ] Ajouter une protection contre le battement (*flap guard*) si vous exécutez des réparations réseau automatisées, afin qu'une dérive externe déclenche une alerte au lieu de boucler indéfiniment

Les réseaux Docker partagés semblent inoffensifs jusqu'au jour où deux stacks partagent le mot `api` ou `kong`. Rattacher les conteneurs en dehors de Compose ne demande que quelques lignes supplémentaires de logique de cycle de vie et élimine toute une classe de fuites silencieuses entre applications.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
