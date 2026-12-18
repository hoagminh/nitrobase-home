---
title: "Pourquoi laisser les utilisateurs coller un docker-compose.yml donne un accès root sur votre VPS (et 7 évasions bloquées par Nitrobase)"
description: "Tout PaaS auto-hébergé finit par ajouter un assistant « collez votre propre docker-compose.yml » — et avec l'IA..."
publishedAt: "2026-12-17"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmffh0l0hkjvzldbj0s5e.png"
featured: false
draft: false
---

Tout PaaS auto-hébergé finit par proposer un assistant « collez votre propre `docker-compose.yml` » — et avec les agents de code IA qui génèrent des fichiers Compose à la volée, plus de développeurs que jamais déploient du YAML Compose non fiable ou semi-fiable sur des hôtes VPS partagés.

Le problème : **exécuter `docker compose up` sur un YAML non validé revient à donner les droits root sur l'hôte.**

La plupart des validateurs naïfs rejettent `privileged: true` et `/var/run/docker.sock`, puis s'arrêtent là. Cela laisse au moins **sept** véritables vecteurs d'évasion grands ouverts.

Dans **Nitrobase**, les fichiers Compose non fiables et issus de templates passent par [`src/server/services/templates/compose-policy.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/compose-policy.ts) et [`custom-compose.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/custom-compose.ts) en **deux passes** : une première fois sur le modèle transformé (`raw`), et une seconde fois sur la sortie de `docker compose config` (`resolved`), juste avant `docker compose up`.

Voici les 7 évasions subtiles interceptées par ce contrôle de sécurité en deux passes.

---

## 1. Clés de fusion YAML `<<` et dissimulation via `${ENV}`

Si vous validez un fichier YAML Compose *avant* que Docker n'interpole les variables et ne développe les clés de fusion YAML, un attaquant peut faire passer une configuration interdite à travers votre parseur :

- Placer `privileged: ${PRIV}` ou `volumes: ["${HOST_DIR}:/mnt"]` dans le YAML, puis définir `PRIV=true` ou `HOST_DIR=/var/run/docker.sock` dans `.env`.
- Laisser des clés de fusion YAML (`<<`) dans l'arbre, que `docker compose` réappliquera plus tard.

Nitrobase parse le YAML avec `{ merge: true, maxAliasCount: 100 }`, rejette explicitement toute clé `<<` restante (`assertNoMergeKeys()`), interdit l'interpolation `${...}` sur les champs scalaires sensibles pour la sécurité (`scalar()` + `hasInterpolation()`), et réexécute `assertSafeCompose()` sur la sortie de `docker compose config` (`resolved`) afin que rien ne puisse changer entre la validation et l'exécution.

---

## 2. Montages bind sur l'hôte cachés dans `volumes.<name>.driver_opts.device`

Vérifier la présence de `/etc` ou `/var/run/docker.sock` dans `services.*.volumes` ne suffit pas. Compose permet également à un volume nommé de premier niveau de se lier directement à un chemin arbitraire de l'hôte via `driver_opts` :

```yaml
volumes:
  sneaky:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /etc/nitrobase
```

`assertSafeCompose()` inspecte chaque chemin `volumes.<key>.driver_opts.device` de premier niveau en appliquant exactement les mêmes vérifications de chemin hôte que pour les montages bind des services.

---

## 3. Monter le dossier de l'application lui-même (ou son parent) pour voler des secrets

Même si vous restreignez les montages bind aux « chemins situés à l'intérieur du répertoire de l'application », laisser un conteneur monter `appRoot` lui-même — ou un répertoire parent comme `/etc/nitrobase` ou `/` — lui donne directement accès à `.env`, `custom.env`, `database-links.env`, `docker-compose.yml` et aux marqueurs de propriété du panneau.

Nitrobase impose deux invariants stricts sur les chemins dans `compose-policy.ts` :

```ts
export const RESERVED_APP_ENTRIES = new Set([
  ".env",
  "custom.env",
  "database-links.env",
  "service-env",
  "docker-compose.yml",
  hiddenFileName("instance"),
  hiddenFileName("networks"),
]);
```

- `assertBindableInApp()` rejette le montage de `appRoot` lui-même ainsi que de tout chemin dont le premier segment figure dans `RESERVED_APP_ENTRIES`.
- `assertNotAboveApp()` rejette `/` ou tout répertoire ancêtre contenant `appRoot` — **même si** une liste d'autorisation de template tentait de le permettre.

---

## 4. `privileged: true` dissimulé dans les hooks `post_start` / `pre_stop`

Les versions modernes de Docker Compose prennent en charge des hooks de cycle de vie (`post_start` et `pre_stop`) qui possèdent leur propre indicateur `privileged` — totalement distinct de `service.privileged`.

```ts
for (const hook of [...listOf(svc.post_start), ...listOf(svc.pre_stop)]) {
  if (isObj(hook) && isTruthy(hook.privileged)) {
    fail("COMPOSE_PRIVILEGED_HOOK", { service: name });
  }
}
```

Nitrobase utilise également `isTruthy()`, qui respecte la sémantique YAML 1.1 / Compose (`yes`, `on`, `1`, `"true"`), plutôt qu'un simple `=== true` en JavaScript.

---

## 5. Évasions au moment du build : `build.ssh`, `build.entitlements`, `build.privileged` et `additional_contexts`

Un fichier Compose malveillant n'a même pas besoin qu'un conteneur démarre — il peut s'évader dès l'étape `docker compose build` :

- `build.ssh` transfère les sockets de l'agent SSH de l'hôte dans le conteneur de build.
- `build.entitlements` et `build.privileged` accordent des capacités BuildKit élevées.
- `build.context: https://...` récupère des contextes de build distants.
- `build.dockerfile` ou `build.additional_contexts` peuvent pointer en dehors de `appRoot` (par exemple, `../../etc`).

`checkBuild()` bloque `build.ssh`, `build.entitlements`, `build.privileged`, les contextes via URL distante, tout `build.network` différent de `default` ou `none`, ainsi que tout chemin `dockerfile` ou `additional_contexts` sortant de `appRoot`.

---

## 6. Détournement d'espaces de noms et de volumes entre conteneurs voisins

Même sans montage sur l'hôte, Compose permet à un service de s'attacher aux espaces de noms ou aux volumes d'un autre conteneur via `container:<name>` :

- `pid`, `ipc`, `uts`, `userns_mode`, `cgroup` et `network_mode` sont vérifiés par `namespaceTarget()` afin qu'un service ne puisse pas rejoindre `host` ni un `container:<id>` externe à sa propre application.
- `volumes_from` rejette explicitement les références `container:` ainsi que tout nom de service qui n'est pas déclaré dans le même fichier Compose.
- `extends.file` est refusé afin qu'un fichier Compose ne puisse pas inclure de fichiers YAML arbitraires depuis le système de fichiers de l'hôte.

---

## 7. Usurpation du plan de contrôle : labels réservés et réseaux partagés

Dans un PaaS multi-applications, les labels et réseaux Docker *constituent* le plan de contrôle :

- **Usurpation de labels :** Si un service non fiable définit les labels de propriété `routed`, `app` ou `instance` du panneau, le monitoring ou Traefik pourrait lui router du trafic ou mal attribuer sa propriété. `assertSafeCompose()` rejette tout préfixe de label réservé, vérifie les valeurs exactes de `app`, `instance` et `routed` sur chaque service, et supprime les labels réservés du panneau des réseaux de premier niveau.
- **Dissimulation de réseau :** Les réseaux partagés de proxy et de liaison de bases de données (`nitrobase_link_*`) sont réservés et refusés dans le YAML Compose — même s'ils figurent dans une liste d'autorisation. Nitrobase n'attache les conteneurs aux réseaux partagés qu'*après* le `up` via `docker network connect`, empêchant ainsi Compose d'enregistrer des alias DNS de service usurpés sur les réseaux partagés.
- **`ports` sans restriction :** Seuls les ports explicitement approuvés dans `publishedPorts` passent `checkPorts()` (avec une liaison optionnelle limitée à la boucle locale `127.0.0.1` pour les accès via tunnel SSH).

---

## À retenir

Le cloisonnement d'un `docker-compose.yml` fourni par l'utilisateur est un problème à deux niveaux :

1. **Valider deux fois (`raw` + `docker compose config`) :** Ne faites jamais confiance uniquement au YAML avant interpolation.
2. **Refuser par défaut sur toute la surface Compose :** Couvrez `driver_opts.device`, les chemins ancêtres au-dessus de `appRoot`, les hooks de cycle de vie (`post_start`/`pre_stop`), les champs `build.*`, les cibles d'espaces de noms/volumes `container:` et les labels/réseaux du plan de contrôle.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
