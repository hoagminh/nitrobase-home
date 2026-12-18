---
title: "Pourquoi fermer un canal SSH ne tue pas la commande qui s'y exécute"
description: "Lorsque vous construisez un PaaS auto-hébergé, presque tout ce qui est important transite par SSH. Initialisation..."
publishedAt: "2026-11-23"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "ssh"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F77huezqmh11sc4nwygf4.png"
featured: false
draft: false
---

Lorsque vous construisez un PaaS auto-hébergé, presque tout ce qui est important transite par SSH.

Initialiser Docker. Envoyer un fichier Compose. Transférer en continu une archive de sauvegarde. Annuler un build qui a pris trop de temps.

Au début, il est tentant d'encapsuler `ssh2` dans un petit helper :

```ts
conn.exec(command, (err, stream) => {
  // collect stdout and stderr
});
```

Cette abstraction tient jusqu'au jour où un utilisateur clique sur **Annuler** pendant un `docker compose build` lent, qu'une commande reste bloquée dans un conteneur cassé ou qu'une écriture de fichier touche un répertoire lié par un lien symbolique sur l'hôte distant.

Fermer le canal SSH n'arrête pas nécessairement l'arborescence de processus distants.

Ces problèmes ont façonné **l'exécuteur SSH et les scripts de gestion de fichiers** de Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. L'automatisation SSH repose toujours sur des identifiants serveur de confiance et sur le comportement du système d'exploitation ; l'exécuteur s'attache donc à rendre l'annulation, la vérification d'hôte et les écritures de fichiers distants prévisibles plutôt que de prétendre que SSH est un bac à sable.

## OpenSSH ne respecte pas toujours les signaux de canal

Le protocole SSH inclut un message `signal` permettant à un client de demander au serveur d'envoyer `SIGTERM` ou `SIGKILL` à la commande exécutée dans un canal.

En pratique, ce mécanisme présente deux écueils :

1. **OpenSSH refuse les requêtes de signal de canal sur les sessions `root`** (« requires privilege separation ») ou les ignore selon la configuration du serveur et du sous-système.
2. **Fermer le flux client laisse les processus petits-enfants actifs** si un shell a lancé un build, `docker` ou un pipeline de sauvegarde sans coordination de groupe de processus.

Si le panneau affiche « Tâche annulée » alors que `docker build` continue de consommer du CPU et du disque sur le VPS pendant dix minutes supplémentaires, le plan de contrôle et le serveur sont désormais désynchronisés.

## Marquer la commande pour qu'un autre canal puisse retrouver l'arborescence

Nitrobase gère les timeouts distants et l'annulation sous deux angles dans `withRemoteTimeout()` et `SshExecutor` :

```text
Channel 1 (command):
  exec timeout --kill-after=10s 300s sh -c ': nitrobase-job-<tag>; <command>'

Cancel / Timeout fires:
  |
  +--> Channel 2 (signal): pkill -TERM -f nitrobase-job-<tag>
  |       |
  |       +--> grace period expires? --> pkill -KILL -f nitrobase-job-<tag>
  |
  +--> stream.resume() if paused for backpressure
```

Trois petits détails rendent ce mécanisme fiable en pratique :

1. **GNU `timeout` dans le shell :** Encapsuler la commande dans `timeout --kill-after=10s` place la tâche dans un groupe de processus qui envoie proprement un signal aux processus enfants à l'expiration du délai, avec un minuteur local de secours si `timeout` est absent de l'hôte.
2. **Un marqueur `argv` inoffensif (`: nitrobase-job-<tag>;`) :** La commande interne deux-points (`:`) en `sh` POSIX ne fait rien (no-op), mais l'étiquette reste présente dans les arguments du processus `sh -c`. Si un utilisateur interrompt la tâche, Nitrobase ouvre un second canal sur la même connexion SSH et exécute `pkill -TERM -f` (puis `KILL` après un délai de grâce) en ciblant l'étiquette unique de cette exécution.
3. **Déblocage des flux en pause lors de l'annulation :** Lors du transfert en flux de volumineuses sorties binaires comme les sauvegardes, la contre-pression (backpressure) peut mettre le canal SSH en pause (`stream.pause()`). En cas d'annulation, `SshExecutor` appelle `channel.resume()` afin qu'un processus d'écriture distant bloqué ne reste pas figé en attente sur des tampons pleins lorsque `SIGTERM` arrive.

Le shell lui-même reste protégé selon les règles POSIX (`shellQuote`) et les étiquettes de tâches sont strictement validées (`[a-z0-9]{8,32}`) afin que le marqueur ne puisse jamais se développer en une autre commande.

## Écrire des fichiers distants sans suivre les liens symboliques

Le téléversement d'un fichier `.env` ou `compose.yml` via SSH s'écrit souvent ainsi :

```sh
cat > /etc/nitrobase/apps/my-app/compose.yml
```

Cela échoue silencieusement de trois manières :

- Si un répertoire parent ou le fichier cible a été remplacé par un lien symbolique pointant vers `/etc/passwd` ou le répertoire d'une autre application, `cat >` suit le lien symbolique et écrase la cible en dehors de `/etc/nitrobase`.
- Si la connexion SSH coupe en cours de transfert, le fichier cible reste à moitié écrit.
- Les espaces blancs en début ou en fin des fichiers lus sont supprimés si vous appliquez simplement `.trim()` à la sortie standard de la commande.

Nitrobase téléverse et lit les fichiers gérés via `managedWriteScript()` et `managedReadScript()`, strictement restreints à `/etc/nitrobase/` :

```text
stdin bytes
    |
    v
1. assertManagedPath()        reject "..", relative paths, outside /etc/nitrobase/
    |
    v
2. realpath -m "$dir"         refuse if any parent component is a symlink
    |
    v
3. mkdir -p && realpath -e    re-verify resolved directory still matches
    |
    v
4. mktemp -> cat -> chmod     write safely to a temp file in the same dir
    |
    v
5. mv -fT "$tmp" "$target"    atomic swap; -T replaces target symlink instead of following
```

Regardez attentivement l'étape 5 (`mv -fT`) : sans `-T`, si `$target` se trouve être un lien symbolique vers un répertoire, `mv` déplace le fichier temporaire *à l'intérieur* de ce répertoire au lieu de remplacer le chemin lui-même. Et en lecture, `managedReadScript()` vérifie que `realpath -e` correspond au chemin, contrôle `-f` (fichier régulier) et encode la sortie en `base64` afin que chaque saut de ligne final survive intact au nettoyage de `stdout`.

## La vérification de la clé d'hôte n'est pas `() => true`

De nombreux exemples de clients SSH comportent un raccourci fatal :

```ts
// Silent MITM vulnerability
hostVerifier: () => true
```

Désactiver la vérification des clés d'hôte transforme chaque déploiement automatisé en une connexion non authentifiée, vulnérable aux interceptions de type « man-in-the-middle » — même si le VPS a été reprovisionné proprement avec une toute nouvelle identité que l'administrateur s'attend à vérifier.

Nitrobase utilise le modèle **Trust On First Use (TOFU)** via `openClient()` :

- Lors de la toute première connexion à un nouveau serveur (`expected` absent), `hostVerifier` calcule l'empreinte SHA-256 et la persiste via `onFirstSeen` *avant* de considérer la connexion comme prête.
- Chaque commande, test ou session shell ultérieure compare la clé observée à l'empreinte stockée.
- Si la clé d'un VPS change de manière inattendue, Nitrobase lève une erreur `HostKeyMismatchError` et refuse la connexion au lieu de faire silencieusement confiance à la nouvelle clé.

## Une connexion SSH par tâche, avec un UTF-8 propre et un contrôle de flux

Ouvrir une nouvelle négociation TCP SSH et un nouvel échange de clés pour chaque petit appel `docker inspect` ou `mkdir` ralentit les déploiements et déclenche les limites de débit `MaxStartups` sur OpenSSH.

`SshExecutor` ouvre paresseusement une connexion SSH par tâche, la réutilise entre les canaux (`exec`, `upload`, `readFile`), efface immédiatement la promesse mise en cache lors de l'événement `close` afin que l'étape suivante se reconnecte en cas de coupure, et associe chaque flux à :

- **`StringDecoder("utf8")` :** Empêche les caractères de logs UTF-8 multi-octets d'être scindés en caractères de remplacement aux frontières des paquets TCP.
- **Contrôle de flux explicite (`onFlowControl`) :** Expose les hooks `pause()` et `resume()` aux appelants comme les sauvegardes en flux continu, maintenant une consommation mémoire constante lorsque la destination S3 ou disque est plus lente que l'interface réseau du VPS.

## Ce qu'un exécuteur SSH suppose toujours

Un exécuteur garantit la manière dont Nitrobase envoie les commandes, les annule, écrit des fichiers sous `/etc/nitrobase` et vérifie les clés d'hôte.

Il ne restreint pas quelles commandes sont valides une fois authentifié en tant qu'utilisateur SSH — si un attaquant compromet la base de données du plan de contrôle et la clé de chiffrement, ou possède déjà les droits root sur le VPS, l'épinglage de clé d'hôte et `managedWriteScript` ne peuvent pas empêcher un usage malveillant délibéré. La sécurité à ce niveau repose toujours sur la protection du plan de contrôle et des identifiants du VPS.

## Ma check-list pour exécuter des commandes distantes via SSH

Avant de faire confiance à une couche d'exécution SSH automatisée en production, voici les cas limites que je vérifie :

- Les clés d'hôte sont-elles vérifiées par rapport à une empreinte SHA-256 stockée plutôt que d'accepter n'importe quelle clé ?
- L'annulation d'une tâche termine-t-elle bien les processus petits-enfants sur le VPS au lieu de simplement fermer le socket local ?
- Existe-t-il un timeout de secours directement sur l'hôte distant au cas où la connexion réseau couperait en cours de commande ?
- Les chemins de fichiers distants sont-ils normalisés et vérifiés avec `realpath` pour éviter les évasions par liens symboliques ?
- Les écritures de fichiers distants passent-elles par un fichier temporaire échangé de manière atomique avec `mv -T` ?
- Les longs flux binaires exposent-ils la contre-pression `pause()` / `resume()` afin que les grosses sauvegardes ne saturent pas la mémoire (OOM) du serveur ?
- Les flux de logs UTF-8 sont-ils décodés avec un décodeur à état à travers les frontières des paquets ?

Exécuter `conn.exec("docker compose up -d")` fonctionne dès le premier jour. Gérer les timeouts, les liens symboliques, l'annulation et la protection contre les attaques MITM est ce qui transforme un simple wrapper SSH en véritable logiciel d'infrastructure.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
