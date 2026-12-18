---
title: "Pourquoi Docker transforme silencieusement votre fichier de configuration manquant en répertoire vide"
description: "Presque tous ceux qui utilisent Docker Compose se sont déjà fait piéger par cette séquence exacte au moins..."
publishedAt: "2026-12-02"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "linux"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7jhj5tf8miffclirieby.png"
featured: false
draft: false
---

Presque tous ceux qui utilisent Docker Compose se sont déjà fait piéger au moins une fois par cette séquence exacte :

```yaml
services:
  clickhouse:
    image: clickhouse/clickhouse-server:24
    volumes:
      - ./clickhouse-init.sh:/docker-entrypoint-initdb.d/init.sh
```

Vous oubliez de récupérer ou de copier `clickhouse-init.sh` sur le VPS avant d'exécuter `docker compose up -d`.

Docker ne renvoie **pas** d'erreur « file not found ». À la place, il crée silencieusement un **répertoire vide** sur l'hôte nommé `clickhouse-init.sh` et monte ce répertoire en bind-mount dans le conteneur. Le conteneur entre immédiatement dans une boucle de crash avec une erreur cryptique :

```text
/docker-entrypoint-initdb.d/init.sh: Is a directory
```

Pire encore, une fois que Docker a créé ce répertoire vide sur le disque, votre déploiement *suivant* qui tente d'écrire le vrai fichier `clickhouse-init.sh` à cet emplacement échoue également — jusqu'à ce que vous supprimiez explicitement le répertoire vide au préalable.

Nous avons rencontré exactement cette erreur lors d'une mise à jour upstream d'Appwrite 2.4.0 (`./clickhouse-init.sh` était monté en bind-mount dans le fichier Compose upstream, mais oublié dans la liste de récupération de fichiers du template). Corriger cela proprement dans **Nitrobase** s'est transformé en un petit pipeline de validation des bind-mounts étonnamment subtil.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Son vérificateur de sources de bind-mount n'est pas un sandbox de sécurité complet pour le runtime des conteneurs ; son objectif est plus ciblé : empêcher Docker de transformer silencieusement des fichiers de configuration manquants en répertoires vides, bloquer les évasions de chemin par liens symboliques à l'intérieur des volumes applicatifs, et auto-réparer les répertoires vides obsolètes sans jamais mettre en danger les vraies données.

## 1. Classifier chaque bind-mount dans le dossier de l'application

Tout chemin non écrit dans une liste `volumes:` n'est pas un bug. Un fichier Compose mélange des fichiers de configuration (`./nginx.conf`, `./clickhouse-init.sh`) avec des dossiers de données d'exécution (`./pb_data`, `./volumes/db/data`) qui sont *censés* démarrer vides.

Nitrobase résout chaque source de bind-mount à l'intérieur du répertoire de l'application (`templates/bind-sources.ts`) et la classe dans quatre catégories :

| Catégorie de source bind | Comment Nitrobase l'identifie | Comportement avant et après `compose up` |
|---|---|---|
| **Fichiers générés (`required`)** | Fichiers écrits directement par le déploiement (`files`) | **Vérification stricte :** doit exister en tant que fichier standard (`[ -f ]`) avant et après `up` (code de sortie `97` : `BIND_FILE_MISSING_EXIT`) |
| **Données d'exécution déclarées** | `data_binds` et `[backup] paths` / `reset` du template | Laissés tels quels comme répertoires gérés par l'application (créés avec `mkdir -p` s'ils sont absents) |
| **Fichiers upstream manquants** | Sources bind non écrites qui existent en tant que fichiers dans le dépôt du template upstream | **Refusé au moment du rendu** (`TEMPLATE_BIND_SOURCE_MISSING`) avant même d'ouvrir une connexion SSH |
| **Autres chemins nommés comme des fichiers (`named`)** | Chemins non écrits et non déclarés dont le nom ressemble à un fichier (`looksLikeFile`) | **Vérification souple :** jamais de `mkdir` ; affiche un avertissement avant `up`, puis **échoue après `up`** si Docker l'a transformé en répertoire vide |

Remarquez pourquoi la **vérification des fichiers upstream** (`assertBindSourcesFetched`) ne se déclenche que lorsque `needsUpstreamListing` renvoie `true` : si chaque source bind non écrite est un dossier sans extension comme `volumes/db/data`, Nitrobase ignore complètement l'appel supplémentaire de listage upstream. Dès que l'une d'elles ressemble à un fichier, il vérifie si le dépôt upstream fournit réellement un fichier à ce chemin afin qu'un manifeste de template cassé soit rejeté au moment du rendu plutôt que de planter sur le VPS de l'utilisateur.

## 2. Pourquoi `.db` et `.sqlite` ne sont délibérément *pas* traités comme des fichiers de configuration

Deviner « ce chemin est-il censé être un fichier ? » à partir de l'extension du nom de fichier est vite source d'erreurs si l'on ratisse trop large (`config/bind-files.ts`) :

- **Inclus (`BIND_FILE_EXTENSIONS` & `BIND_FILE_NAMES`) :** Formats de configuration (`conf`, `cfg`, `cnf`, `ini`, `toml`, `yml`, `yaml`, `json`, `xml`, `properties`, `env`, `exs`, `lua`, `tpl`), scripts de démarrage (`sh`, `bash`, `js`, `mjs`, `cjs`, `ts`, `py`, `rb`, `php`, `sql`), TLS/clés (`pem`, `crt`, `cert`, `key`, `p12`, `pfx`), documents statiques (`html`, `txt`) et fichiers standard sans extension (`Caddyfile`, `Dockerfile`, `htpasswd`, `.htpasswd`).
- **Délibérément exclus :** Extensions de bases de données et d'état d'exécution (`db`, `sqlite`, `sqlite3`, `rdb`, `aof`, `log`, `lock`, `pid`, `sock`, `bin`, `dat`).

Pourquoi exclure `.db` et `.sqlite` ? Parce que les applications créent fréquemment ces fichiers elles-mêmes à l'exécution — et plusieurs images Docker s'attendent en réalité à trouver un *dossier* portant un nom avec un point comme `./data.db/`. Exclure les extensions d'état d'exécution évite les faux avertissements et les déploiements cassés tout en continuant de détecter chaque fichier de configuration ou script d'initialisation manquant.

## 3. Vérifications des liens symboliques en deux passes et auto-réparation uniquement par `rmdir`

La validation des bind-mounts sur le VPS introduit deux cas limites supplémentaires (`apps/commands.ts`) :

```text
1. emptyDirsAtFilesScript (before writing rendered files)
        └─ If target file path is a real, non-symlink empty directory:
           rmdir -- "$p"   (NEVER rm -rf! Non-empty dirs stay intact and fail safely)
        v
2. Write rendered files to app folder
        v
3. bindSourcesCheckScript (before compose up)
        ├─ realpath -m == expected path? (if not -> exit 98: symlink escape!)
        ├─ required file -> must pass [ -f ] (else exit 97)
        ├─ named file    -> never mkdir; warn if missing or empty dir
        ├─ data dir      -> mkdir -p if missing
        └─ realpath -e == expected path? (re-verify no symlink created/followed)
        v
4. docker compose up -d
        v
5. bindSourcesCheckScript (after compose up, after: true)
        └─ Any `named` file that is now an empty dir (Docker created it!) -> exit 97
```

Examinez de près deux détails défensifs dans ce pipeline shell :

- **Défense contre les liens symboliques implantés par un conteneur (`BIND_ESCAPE_EXIT = 98`) :** Comme un conteneur en cours d'exécution peut écrire à l'intérieur d'un répertoire monté en bind-mount, un conteneur compromis pourrait remplacer un composant du chemin par un lien symbolique pointant hors du dossier de l'application (comme `/etc` ou le fichier `.env` d'une autre application). Vérifier `realpath -m` *avant* de toucher au chemin et `realpath -e` *après* garantit que Nitrobase ne suit jamais un lien symbolique hors de `appRoot`.
- **Auto-réparation avec `rmdir`, jamais `rm -rf` (`emptyDirsAtFilesScript`) :** Si un précédent déploiement cassé a laissé Docker créer un répertoire vide là où `clickhouse-init.sh` devrait se trouver, Nitrobase le supprime automatiquement avant d'envoyer le vrai fichier — en utilisant `rmdir` uniquement après avoir confirmé `[ -d ] && [ ! -L ] && realpath -m == path`. Si quoi que ce soit a placé de vrais fichiers dans ce répertoire, `rmdir` refuse de le supprimer et l'envoi échoue explicitement au lieu d'effacer des données.

## Ce que la validation des sources bind ne peut toujours pas détecter

Vérifier qu'un fichier de configuration monté en bind-mount existe en tant que fichier standard confirme que Docker montera un fichier plutôt qu'un répertoire vide. Cela ne permet pas de valider la *syntaxe* à l'intérieur de `nginx.conf` ou `clickhouse-config.xml`, ni d'inspecter des sources bind résolues dynamiquement à partir de variables shell (`$VAR`) avant que Compose ne les développe (bien que `resolvedBindSources` lise les chemins développés depuis `docker compose config --format json` avant `up`).

## Ma check-list pour les fichiers montés en bind-mount dans Docker Compose

- N'exécutez jamais `mkdir -p` aveuglément sur chaque chemin de bind-mount — vous transformeriez vous-même des fichiers de configuration manquants en répertoires
- Vérifiez que les sources bind des fichiers de configuration et scripts générés existent en tant que fichiers standards (`[ -f ]`) avant `docker compose up`
- Excluez les extensions d'état d'exécution (`.db`, `.sqlite`, `.sock`, `.pid`, `.log`) de l'heuristique « doit être un fichier »
- Vérifiez `realpath` avant et après la création/validation des chemins bind afin que les volumes accessibles en écriture par les conteneurs ne puissent pas implanter de liens symboliques hors du répertoire de l'application
- Nettoyez les répertoires vides obsolètes issus de précédents déploiements échoués uniquement avec `rmdir` — jamais `rm -rf`
- Revérifiez les sources bind nommées comme des fichiers *après* `docker compose up` pour détecter tout répertoire vide que Docker aurait silencieusement créé

Le comportement de création automatique de répertoires de Docker est pratique pour les volumes de données et silencieusement destructeur pour les fichiers de configuration. Quelques lignes de classification et de vérifications `realpath` + `rmdir` transforment une boucle de crash cryptique `Is a directory` en une erreur claire avant même que le conteneur ne démarre.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
