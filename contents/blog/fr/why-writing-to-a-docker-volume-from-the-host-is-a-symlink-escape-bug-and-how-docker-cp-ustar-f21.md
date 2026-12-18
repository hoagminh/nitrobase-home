---
title: "Pourquoi écrire dans un volume Docker depuis l'hôte est un bug d'évasion par lien symbolique (et comment docker cp + ustar le corrige)"
description: "Supposons que vous développiez un éditeur d'Edge Functions pour Supabase auto-hébergé. Le conteneur des fonctions..."
publishedAt: "2026-12-10"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "supabase"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F4r9u21tbtq5w0cqht0va.png"
featured: false
draft: false
---

Supposons que vous développiez un éditeur d'Edge Functions pour Supabase auto-hébergé. Le conteneur des fonctions monte `/srv/app/volumes/functions` sur `/home/deno/functions`.

La façon la plus simple de déployer une fonction depuis votre plan de contrôle consiste à vous connecter en SSH à l'hôte et à écrire les fichiers directement dans `/srv/app/volumes/functions/hello/index.ts`.

Ce simple raccourci constitue une **évasion du conteneur vers l'hôte par lien symbolique** classique :

1. Comme le conteneur est propriétaire de `/home/deno/functions`, du code exécuté à l'intérieur du conteneur peut remplacer `hello` par un lien symbolique pointant vers `/etc/cron.d` — ou remplacer `hello/index.ts` par un lien symbolique pointant vers `/root/.ssh/authorized_keys`.
2. À l'intérieur du conteneur, ce lien symbolique ne pointe vers rien de dangereux.
3. La prochaine fois que votre plan de contrôle côté hôte écrira des fichiers dans `/srv/app/volumes/functions/hello/index.ts` en tant que `root`, **le noyau de l'hôte suivra le lien symbolique placé par le conteneur sur le système de fichiers de l'hôte.**

Dans **Nitrobase** (`src/server/services/supabase/edge-functions.ts`), chaque lecture, écriture, renommage et suppression de fichiers d'Edge Functions passe **par le conteneur** (`docker cp` d'une archive tar sur `stdin` et `docker exec` pour `rm`/`mv`), jamais par le chemin du volume sur l'hôte.

Voici comment ce mécanisme fonctionne de bout en bout.

## 1. Envoyer un flux tar `ustar` déterministe via `stdin` vers `docker cp -`

Plutôt que de toucher aux chemins de l'hôte ou de jongler avec des heredocs échappés pour le shell afin de gérer des fichiers binaires (Wasm, images, polices), `buildTar()` construit directement en mémoire une archive POSIX `ustar` minimale :

- **Uniquement des fichiers réguliers (`type '0'`) et des répertoires (`type '5'`)** — jamais de liens symboliques, de nœuds de périphérique ni de tubes nommés (FIFO).
- **Validation préalable stricte des chemins (`assertFunctionFiles`) :** chaque segment doit correspondre à `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/` (aucun dotfile, aucun `..`, chemin POSIX normalisé), le nombre total de fichiers et la taille en octets sont plafonnés, et les collisions fichier/répertoire (comme l'envoi simultané de `utils` et `utils/hash.ts`) sont rejetées d'emblée.
- **Sortie déterministe :** les répertoires sont émis en premier dans l'ordre trié, suivis des fichiers triés, en découpant les chemins longs entre les champs d'en-tête `prefix` (155 octets) et `name` (100 octets) de ustar.

Ce tampon tar est directement redirigé vers `docker cp - <container>:<dir>` via le `stdin` SSH. Tout lien symbolique à l'intérieur du conteneur est résolu uniquement dans l'espace de noms de montage du conteneur — jamais dans celui de l'hôte.

## 2. Préparer dans un répertoire caché, puis permuter atomiquement à l'intérieur du conteneur

Extraire directement par-dessus un dossier de fonction actif laisse des fichiers à moitié écrits sur le disque si le transfert échoue en cours de route — et risque de suivre un dossier cible déjà remplacé par un lien symbolique.

`deployFunctionScript()` extrait l'archive tar dans un dossier de staging caché (`.nitrobase-staging-<id>`) et effectue la permutation à l'intérieur du conteneur :

```sh
set -e
[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" = true ] || {
  echo "Container is not running" >&2
  exit 96
}
docker cp - "$container:$dir"
docker exec "$container" sh -c 'cd "$1" && rm -rf -- "$2" && mv -T -- "$3" "$2"' \
  sh "$dir" "$name" "$staging"
```

Trois petits détails POSIX font ici tout le travail :

- **Les répertoires de staging cachés restent invisibles lors du listage :** `eachFolderScript()` parcourt `for d in ./*/;` (ce qui ignore les dotfiles comme `.nitrobase-staging-*`) et ignore explicitement les liens symboliques avec `[ -d "$n" ] && [ ! -L "$n" ]`.
- **`rm -rf -- "$2"` supprime le lien symbolique lui-même :** si le conteneur a remplacé `$name` par un lien symbolique, `rm -rf` supprime l'entrée du lien symbolique sans le suivre pour effacer sa cible.
- **`mv -T -- "$3" "$2"` évite toute imbrication accidentelle :** sans `-T` (`--no-target-directory`), si `$2` existait encore d'une manière ou d'une autre sous forme de répertoire, `mv` déplacerait le dossier de staging *à l'intérieur* de `$2/$staging` au lieu de remplacer `$2`.

## 3. Lectures tar défensives (`docker cp <c>:<dir>/. -`)

La relecture du code source d'une fonction vers l'éditeur passe par la même frontière du démon Docker :

```sh
docker cp "$container:$dir/$folder/." - | base64
```

Côté plan de contrôle, `parseTarBytes()` analyse le flux de manière défensive :

- Prend en charge les en-têtes de noms longs PAX (`x`) et GNU (`L`) tout en supprimant le préfixe `./`.
- **Ignore silencieusement les liens symboliques, périphériques, FIFO et tout chemin non sûr** (en les consignant dans `skipped[]` au lieu de les lire).
- Applique les plafonds `maxFiles` et `maxBytes` (`FUNCTION_SOURCE_LIMITS`) avant d'allouer des tampons de taille non bornée.

Et lors du listage des dossiers dans des conteneurs minimaux (Alpine/BusyBox face à Debian/Ubuntu), `eachFolderScript()` évite l'option `find -printf` propre à GNU en testant `stat -c %Y "$n" 2>/dev/null || stat -f %m "$n" 2>/dev/null`.

## Ma checklist pour lire/écrire des fichiers dans un volume de conteneur

- Ne jamais lire ni écrire directement depuis l'hôte en tant que `root` dans un bind mount appartenant à un conteneur — un lien symbolique placé par le conteneur transforme cela en évasion vers l'hôte
- Diffuser les écritures sous forme d'archive tar `ustar` sur `stdin` vers `docker cp - <container>:<dir>` (et les lectures via `docker cp <container>:<path>/. -`)
- Rejeter les liens symboliques, les dotfiles, `..` et les collisions de chemins fichier/répertoire avant de construire ou d'accepter une archive tar
- Extraire dans un répertoire de staging caché, puis exécuter `rm -rf -- "$target" && mv -T -- "$staging" "$target"` à l'intérieur du conteneur
- Ignorer les liens symboliques (`[ ! -L "$n" ]`) et les dotfiles lors de l'énumération des dossiers à l'intérieur du conteneur

La règle est simple : si un conteneur non fiable ou semi-fiable peut écrire dans un répertoire, laissez l'espace de noms du conteneur résoudre chaque chemin qu'il contient — jamais le noyau de l'hôte.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
