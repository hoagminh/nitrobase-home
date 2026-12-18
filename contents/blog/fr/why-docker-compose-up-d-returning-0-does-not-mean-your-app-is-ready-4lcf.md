---
title: "Pourquoi un code de retour 0 de docker compose up -d ne signifie pas que votre application est prête"
description: "Presque tous les scripts de déploiement sur VPS se terminent de la même façon :    docker compose up -d        Passer en plein écran..."
publishedAt: "2026-11-26"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fhenfx96ib488tqqkp60z.png"
featured: false
draft: false
---

Presque tous les scripts de déploiement sur VPS se terminent de la même façon :

```bash
docker compose up -d
```

Docker se termine avec le code `0`. Votre pipeline CI passe au vert. Trente secondes plus tard, vos alertes de monitoring se déclenchent parce que le conteneur de l'API est bloqué dans une boucle de crash.

`docker compose up -d` vous indique uniquement que Docker a *démarré* les conteneurs. Même l'ajout d'une seule vérification `docker inspect` juste après reste trompeur : un conteneur en boucle de crash alterne entre `restarting` et `running`, si bien qu'un relevé qui tombe par hasard pendant l'unique seconde où il est `running` signale un faux succès.

C'est précisément ce problème qui motive la gestion de la **disponibilité au déploiement et des diagnostics OOM** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Son suivi de disponibilité n'est ni un APM complet ni une suite de traçage distribué. Son rôle est plus ciblé : surveiller une stack Compose multi-conteneurs dans le temps afin qu'un déploiement ne passe au vert que lorsque chaque service reste réellement actif — et lorsqu'il échoue, vous indiquer *pourquoi* au lieu de vous laisser face à un timeout générique.

## Un seul échantillon ne suffit jamais : exigez une fenêtre stable

Lorsque Nitrobase exécute `waitUntilHealthy`, il interroge `docker inspect` toutes les `5s` (`APP_HEALTH_INTERVAL_MS`), en lisant cinq champs par conteneur : le nom du service Compose, `State.Status`, `State.ExitCode`, `RestartCount` et `State.Health.Status`.

Au lieu de déclarer le succès dès le premier relevé vert, `ReadinessTracker` exige que **chaque service** reste prêt avec **zéro nouveau redémarrage** sur au moins **3 échantillons consécutifs** (`APP_READY_STABLE_SAMPLES`) s'étendant sur au moins **20 secondes** (`APP_READY_STABLE_MS`) :

```text
docker compose up -d
        |
        v
Poll docker inspect every 5s (ReadinessTracker)
        |
        +--> Boot phase: all services not up together yet
        |      └─ backstop limit: 3x restartLimit (default: 18)
        |
        +--> All services ready at once -> reset post-boot restart baseline
        |      ├─ any service hits restartLimit (default: 6) -> fail: APP_RESTART_LOOP
        |      ├─ same container unhealthy >= 60s & >= 3 polls -> fail: APP_UNHEALTHY
        |      └─ all ready, 0 new restarts for >= 20s & >= 3 polls -> container ready
        |
        v
Run HTTP health probe (throwaway curl container on proxy network)
        |
        v
Sample docker inspect one final time (catches crashes during probe)
```

Deux petites règles de classification évitent les faux positifs courants sous Compose :

- **Conteneurs ponctuels (`exited` avec le code `0`) :** Les tâches de migration de base de données ou d'initialisation sont conçues pour se terminer proprement ; `exited(0)` est donc classé comme `ready`.
- **Sorties non nulles (`exited` avec un code `!= 0`) :** Un conteneur en cours de redémarrage par Docker peut apparaître brièvement comme `exited` lors d'un relevé. Nitrobase ne le considère en échec pour cause de crash que s'il reste `exited` avec le même code de sortie et le même compteur de redémarrages pendant **deux échantillons consécutifs**.

## Comptage des redémarrages en deux phases : pourquoi les tentatives au démarrage ne sont pas des boucles de crash

Lors du premier démarrage d'une application multi-conteneurs, les services qui dépendent d'une base de données plantent et redémarrent couramment une ou deux fois le temps que Postgres ou MySQL termine son initialisation. De nombreux fichiers Compose officiels s'appuient volontairement sur `restart: unless-stopped` comme boucle de nouvelle tentative.

Si vous comptez chaque redémarrage dès la seconde zéro par rapport à une limite stricte, des applications saines échouent dès leur premier déploiement. Pire encore, vous ne pouvez pas simplement vérifier « ce service individuel a-t-il été vu `running` une fois ? », car un conteneur web qui réessaie *est* brièvement `running` entre deux tentatives de connexion à la base de données échouées.

Nitrobase résout ce problème en divisant le suivi des redémarrages en deux phases :

| Phase | Quand elle s'applique | Seuil d'échec | Pourquoi |
|---|---|---|---|
| **Phase de démarrage** | Avant que *tous* les services ne soient prêts simultanément | `3 × restartLimit` (`18` par défaut) | Autorise les tentatives légitimes liées aux dépendances tout en échouant rapidement plutôt que d'attendre l'expiration complète du timeout de 5 minutes |
| **Phase post-démarrage** | Démarre au premier échantillon où *tous* les services sont prêts en même temps (nouvelle référence `RestartCounter`) | `restartLimit` (`6` par défaut) | Détecte les véritables boucles de crash une fois la stack démarrée ; un nombre inférieur de redémarrages émet tout de même un `job.warning` nommant le service (`api (↻2)`) |

Si un conteneur est recréé pendant l'attente et que Docker remet son `RestartCount` à `0`, `RestartCounter` recalcule automatiquement sa référence afin que les deltas ne deviennent jamais négatifs.

## Accorder une période de grâce aux conteneurs lents marqués `unhealthy`

Docker marque un conteneur comme `unhealthy` une fois que son `start_period` additionné de `retries` s'est écoulé. Sur un petit VPS avec des caches à froid ou de lourdes migrations au premier lancement, un service peut brièvement passer à `unhealthy` puis se rétablir dès le healthcheck suivant.

Plutôt que d'échouer dès le premier relevé `unhealthy`, `ReadinessTracker` suit par service une série d'états `unhealthy` liée au compteur de redémarrages actuel du conteneur :

- Un service n'échoue avec `APP_UNHEALTHY` que si la *même* instance de conteneur reste `unhealthy` en continu pendant au moins **60 secondes** (`APP_UNHEALTHY_GRACE_MS`) sur au moins **3 échantillons consécutifs** (`APP_UNHEALTHY_SAMPLES`).
- Si le conteneur redémarre ou se rétablit, sa série d'états `unhealthy` est réinitialisée.
- Les conteneurs `dead` échouent immédiatement.

Une fois la fenêtre de stabilité des conteneurs validée, Nitrobase exécute une sonde HTTP isolée depuis un conteneur `curl` éphémère rattaché au réseau du proxy — puis effectue **un dernier échantillon `docker inspect`** juste après, car une sonde lente peut prendre plusieurs secondes pendant lesquelles un service fragile risque de planter.

## Détecter les OOM kills silencieux sans se faire piéger par des indicateurs obsolètes

Lorsqu'un conteneur atteint sa limite de mémoire, le noyau Linux l'arrête avec `SIGKILL`. Souvent, l'application n'a même pas le temps d'écrire une seule ligne d'erreur dans les logs — vous voyez simplement le code de sortie `137` et une boucle de redémarrage.

Docker expose `State.OOMKilled`, ce qui semble simple jusqu'à ce que vous tombiez dans deux pièges :

1. **`State.OOMKilled` est persistant.** Docker le positionne lors de la *dernière sortie* du conteneur et le conserve à `true` jusqu'à ce que le conteneur s'arrête de nouveau ou soit recréé. Si un conteneur a subi un OOM kill il y a trois jours et échoue aujourd'hui à cause d'une mauvaise modification de configuration, lire naïvement `State.OOMKilled` incrimine la mémoire alors qu'elle n'y est pour rien.
2. **OOM de l'hôte vs OOM du conteneur.** Si `HostConfig.Memory` vaut `0` (aucune limite configurée pour le conteneur), c'est l'*hôte* qui a manqué de RAM — conseiller à l'utilisateur d'« augmenter la limite mémoire du conteneur » est un mauvais conseil.

La commande `composeOomCommand` de Nitrobase inspecte uniquement les labels et l'état des conteneurs (jamais les variables d'environnement ni les secrets) et affiche d'abord **l'horloge propre de l'hôte** :

```text
now<TAB>1795694400
api<TAB>true<TAB>536870912<TAB>2026-11-26T12:00:05.123456789Z
```

`parseOomKills` applique ensuite trois filtres :

- Compare `State.FinishedAt` à `now - withinSeconds` en utilisant **l'horloge propre de l'hôte**, ce qui élimine la dérive d'horloge entre le control plane et le VPS tout en ignorant les anciens OOM kills antérieurs au début du déploiement.
- Ignore tout arrêt où `HostConfig.Memory <= 0` afin que les indications de limite de conteneur n'apparaissent que lorsqu'une limite du conteneur a réellement provoqué l'arrêt.
- Associe les vérifications OOM à des signatures d'erreurs codifiées dans les logs (`FailureHints`) sans jamais copier les logs bruts des conteneurs (qui peuvent contenir des secrets) dans le flux d'événements du job.

## Ce que les vérifications de disponibilité au déploiement ne peuvent toujours pas prouver

La stabilité des conteneurs et une sonde HTTP réussie confirment que vos processus ont démarré proprement et ont répondu aux requêtes sans planter pendant la fenêtre d'attente. Elles ne peuvent pas détecter des fuites mémoire lentes provoquant un OOM trois heures plus tard, des deadlocks dans des workers en arrière-plan sans healthcheck, ni des bugs subtils de données au niveau applicatif. Cela relève du monitoring continu et des tests applicatifs.

## Ma checklist pour une disponibilité fiable des déploiements Compose

- Ne considérez jamais le code de sortie `0` de `docker compose up -d` ni un unique relevé `docker inspect` comme « prêt »
- Exigez une fenêtre de stabilité sur plusieurs échantillons (`running` / `healthy`, zéro nouveau redémarrage) avant de déclarer le succès
- Séparez les tentatives de démarrage liées aux dépendances des boucles de crash post-démarrage afin que les premiers démarrages sains n'échouent pas à tort
- Gérez les conteneurs de migration ponctuels (`exited(0)`) et exigez deux échantillons avant de signaler un échec sur les sorties non nulles
- Rééchantillonnez l'état des conteneurs *après* l'exécution des sondes HTTP
- Filtrez `State.OOMKilled` selon `State.FinishedAt` sur l'horloge propre de l'hôte et vérifiez que `HostConfig.Memory > 0` avant d'incriminer une limite du conteneur

Un code de sortie `0` signifie que Docker a accepté votre requête. Observer dans le temps la stabilité, les redémarrages, les séries d'états de santé et les horodatages OOM vous indique si votre application a réellement survécu au démarrage.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
