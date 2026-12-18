---
title: "Comment un plan de contrôle Docker se met à jour sans mourir en plein redémarrage"
description: "Si vous développez un plan de contrôle auto-hébergé exécuté dans Docker, les utilisateurs finiront par réclamer un..."
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fepqaitinzihiuc2flqip.png"
featured: false
draft: false
---

Si vous développez un plan de contrôle auto-hébergé exécuté dans Docker, les utilisateurs finiront par réclamer un bouton « Mettre à jour le panneau » en un clic.

L'implémentation naïve semble tentante : exécuter `docker compose pull && docker compose up -d panel` depuis l'intérieur du conteneur du panneau.

Dès que Docker arrête l'ancien conteneur `panel` pour le recréer à partir de la nouvelle image, **le processus qui exécute la mise à jour est tué en plein vol.** Il ne reste plus personne pour vérifier si la nouvelle version démarre réellement, personne ne peut effectuer de retour arrière si une migration échoue, et la tâche de mise à jour dans votre base de données reste figée à l'état `running` pour toujours.

C'est le paradoxe d'amorçage derrière l'**auto-mise à jour du plan de contrôle** dans Nitrobase (`services/upgrade/state-machine.ts` et `services/upgrade/updater-script.ts`).

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Plutôt que de greffer un démon distinct actif en permanence uniquement pour mettre à jour le panneau, Nitrobase découpe proprement le cycle de vie de la mise à jour entre deux processus : le panneau effectue lui-même toutes les étapes de préparation réversibles, puis passe le relais pour le remplacement destructif du conteneur à un **conteneur de mise à jour** éphémère et détaché qui survit au redémarrage.

## 1. Découper la machine à états de part et d'autre du redémarrage

La mise à jour est modélisée comme une machine à états finis stricte comportant dix phases et une table explicite des transitions autorisées (`transitions` dans `state-machine.ts`) :

```text
Panel owns:    preflight -> backup -> pull -> handoff
                                                 |
                                                 v  (detached docker run -d)
Updater owns:                             switching -> health -> succeeded
                                               |          |
                                               +----------+--> rolling_back -> rolled_back | failed
```

Séparer les responsabilités au niveau de la frontière `handoff` apporte deux garanties majeures :

1. **Rien ne change avant `handoff`.** Si `preflight`, le `backup` de la base de données ou `docker pull` échoue, la mise à jour se termine proprement dans le panneau avant même de toucher au fichier `.env` ou à un quelconque conteneur en cours d'exécution.
2. **Chaque transition va uniquement vers l'avant.** Le programme de mise à jour écrit des marqueurs structurés (`@@nitrobase-upgrade <phase>`) sur stdout. Lorsque l'instance du panneau qui survit rejoue les journaux (`replayPhases`), les marqueurs désordonnés ou en double sont ignorés : un marqueur ne peut jamais faire reculer la mise à jour ni dépasser une phase terminale (`succeeded`, `rolled_back`, `failed`).

## 2. Passer le relais à un conteneur de mise à jour détaché, sans aucune interpolation shell

Lorsque le panneau atteint `handoff`, il exécute d'abord `updaterClearCommand` pour s'assurer qu'aucun conteneur de mise à jour précédent n'est encore actif (en refusant l'opération si l'un est en cours d'exécution, ou en supprimant un conteneur déjà terminé le cas échéant).

Ensuite, il lance un conteneur auxiliaire détaché (`updaterRunCommand`) avec :

- Le socket Docker de l'hôte monté (`-v /var/run/docker.sock:/var/run/docker.sock`)
- Le répertoire d'installation du panneau monté exactement au même chemin que sur l'hôte (`-v <dir>:<dir> -w <dir>`) afin que les chemins relatifs de Compose soient résolus à l'identique
- Deux labels de conteneur : `upgrade=<deploymentId>` et `instance=<instanceId>`
- **Aucune interpolation de chaîne dans le script shell :** `UPDATER_SCRIPT` est un script shell statique et constant. Chaque paramètre validé (`SB_TARGET`, `SB_PREVIOUS`, `SB_DIR`, `SB_PROJECT`, `SB_SERVICE`, `SB_CONTAINER`, `COMPOSE_FILE`) est transmis strictement sous forme de variables d'environnement `-e KEY=VAL` après validation par expression régulière (`IMAGE_TAG`, `SAFE_NAME`, `HOST_PATH`).

Un détail subtil de Docker : au lancement, le panneau connaît son propre *ID* de conteneur, mais `docker compose up -d` recrée le panneau avec un **nouvel ID de conteneur** sous le même *nom* de conteneur. `updaterRunCommand` transmet donc `SB_CONTAINER=<containerName>` afin que le conteneur de mise à jour puisse continuer à inspecter le conteneur recréé après le basculement.

## 3. Éditions atomiques de `.env`, `--pull never` et retour arrière hors ligne

Dans `UPDATER_SCRIPT`, chaque étape est conçue pour échouer en toute sécurité même si le registre ou le réseau disparaît en pleine mise à jour :

1. **Refus sur précondition (`exit 2`) :** Avant de modifier quoi que ce soit, le programme de mise à jour vérifie que `.env` existe et que `docker image inspect "$SB_IMAGE_REPO:$SB_TARGET"` réussit localement. Sinon, il quitte avec `UPDATER_EXIT.refused (2)` : rien n'a été modifié.
2. **Réécriture atomique de `.env` :** Il copie `.env` vers `.env.before-upgrade` (`cp -p`), édite un fichier temporaire `.env.upgrade-tmp`, applique `chmod 600`, puis remplace `.env` de manière atomique avec `mv -f`.
3. **Basculement hors ligne (`--pull never`) :** Il exécute :
   ```sh
   docker compose --project-directory "$SB_DIR" --project-name "$SB_PROJECT" \
     up -d --no-deps --pull never "$SB_SERVICE"
   ```
   L'option `--no-deps` évite de redémarrer les services non concernés, et `--pull never` garantit que ni la mise à jour ni un éventuel retour arrière ne bloquent sur un registre externe.
4. **Vérification de l'image et de l'état de santé :** `wait_healthy` interroge `docker inspect` en boucle jusqu'à ce qu'**à la fois** `{{.Config.Image}}` soit égal à `$SB_IMAGE_REPO:$SB_TARGET` **et** que `State.Status/Health` soit égal à `running/healthy` (ce qui laisse aux migrations de base de données du point d'entrée le temps de s'achever).
5. **Retour arrière automatique :** Si `compose up` échoue ou si la vérification de santé expire, le programme de mise à jour extrait la fin de `docker logs` du conteneur du panneau défaillant, rétablit `.env` sur `SB_PREVIOUS`, exécute `compose up -d --no-deps --pull never` et attend que l'ancien conteneur signale à nouveau `running/healthy`.

## 4. Comment le *nouveau* panneau (ou celui *restauré*) adopte la mise à jour terminée

Remarquez que `updaterRunCommand` omet délibérément `--rm`.

Lorsque le programme de mise à jour termine, son conteneur arrêté reste présent suffisamment longtemps pour que le panneau désormais actif — la nouvelle version en cas de succès, la version restaurée en cas de retour arrière, ou la version d'origine si `handoff` a refusé — puisse l'inspecter via `updaterStateCommand` (statut `docker inspect`, code de sortie et label `upgrade`) :

| Code de sortie du programme de mise à jour | Dernière phase rejouée | Résultat mappé (`outcomeOfUpdater`) | Signification |
|---|---|---|---|
| `0` | `succeeded` | `succeeded` | La nouvelle image du panneau est en cours d'exécution et saine |
| `10` | `rolled_back` | `rolled_back` | Le basculement ou la vérification de santé a échoué ; l'image précédente est de nouveau saine |
| `2` | autre que `switching` | `rolled_back` | Précondition refusée avant toute modification ; l'ancienne version tourne toujours |
| `11` (ou autre) | toute phase | `failed` | Échec du retour arrière ou plantage inattendu ; `.env.before-upgrade` reste sur le disque pour une récupération manuelle |

Le panneau survivant rejoue les marqueurs `@@nitrobase-upgrade <phase>` depuis `docker logs`, ajoute la sortie complète du programme de mise à jour à la tâche de déploiement, finalise le statut de la tâche et supprime le conteneur arrêté.

## Ce que cette architecture ne résout pas par magie

Un retour arrière automatisé du conteneur restaure l'image précédente et `.env`, **pas** une migration destructive de schéma de base de données. Si une nouvelle version supprime une colonne ou modifie une table d'une manière que l'ancien binaire ne peut pas lire, revenir simplement à l'image précédente ne suffit pas : c'est pourquoi `backup` s'exécute comme une phase obligatoire *avant* `pull` et `handoff`, afin que l'opérateur dispose toujours d'un instantané antérieur à la mise à jour sur le disque.

## Ma check-list pour l'auto-mise à jour d'un service Dockerisé

- Ne jamais exécuter `docker compose up` sur votre propre conteneur depuis l'intérieur du même processus
- Conserver toutes les étapes réversibles (`preflight`, `backup`, `pull`) dans l'application principale ; ne confier que le basculement + la vérification de santé + le retour arrière à un conteneur auxiliaire détaché
- Transmettre les paramètres au programme de mise à jour via des variables d'environnement validées, et non par interpolation de chaînes shell
- Utiliser `--pull never` à la fois pour le basculement et le retour arrière afin que la récupération ne dépende jamais de la disponibilité du registre
- Conserver le conteneur de mise à jour terminé (sans `--rm`) avec des marqueurs de phase structurés et des codes de sortie distincts pour que l'application nouvellement démarrée puisse récupérer ses journaux et son statut final

L'auto-mise à jour cesse d'être effrayante dès l'instant où le processus qui effectue le basculement n'est plus celui qui se fait remplacer.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
