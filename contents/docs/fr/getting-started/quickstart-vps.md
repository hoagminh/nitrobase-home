---
title: Démarrage rapide sur un VPS neuf
description: Installer Nitrobase sur Ubuntu ou Debian avec le script d'installation automatisé ou sur tout système d'exploitation avec l'image d'installation Docker.
---

Nitrobase propose deux méthodes d'installation automatisées qui produisent exactement la même structure (`/opt/nitrobase` avec `.env` et `docker-compose.prod.yml`, projet compose `nitrobase`, conteneur `nitrobase_app`), de sorte que les mises à niveau depuis le panneau fonctionnent de manière identique dans les deux cas.

## Option 1 : Script d'installation (VPS Ubuntu ou Debian)

Connectez-vous à un VPS **Ubuntu ou Debian** neuf (`amd64` ou `arm64`) et exécutez :

```bash
curl -fsSL https://nitrobase.app/install.sh | sudo bash
```

Si `nitrobase.app` est inaccessible, utilisez la copie présente dans le dépôt :

```bash
curl -fsSL https://raw.githubusercontent.com/AydenGroup/nitrobase/main/scripts/install.sh | sudo bash
```

Chaque version GitHub joint également son propre `install.sh` versionné, et tout panneau Nitrobase en cours d'exécution sert sa propre version à l'adresse `https://<panel>/api/install.sh`.

## Option 2 : Image d'installation Docker (Tout OS avec Docker)

Sur n'importe quelle machine équipée de Docker (`amd64` ou `arm64`), exécutez l'image d'installation officielle (`:latest` suit la dernière version stable ; utilisez `:beta` pour suivre les pré-versions) :

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /opt/nitrobase:/opt/nitrobase \
  ghcr.io/aydengroup/nitrobase-installer:latest
```

:::note[Chemins de montage identiques]
Le montage du répertoire d'installation (`-v /opt/nitrobase:/opt/nitrobase`) **doit utiliser exactement le même chemin des deux côtés** afin que Docker résolve le dossier du projet compose sur l'hôte et que les mises à niveau depuis le panneau puissent le monter ultérieurement. Pour un dossier personnalisé, modifiez les deux côtés et passez `--dir` :
`-v /srv/nitrobase:/srv/nitrobase ... --dir /srv/nitrobase`.
:::

Les deux images sont également répliquées sur Docker Hub sous les noms `jimmyphong/nitrobase` et `jimmyphong/nitrobase-installer`, tandis que GHCR (`ghcr.io/aydengroup/nitrobase`) reste la source par défaut.

### Docker Desktop (macOS / Windows)

Sous macOS, `/opt` n'est pas partagé par défaut par Docker Desktop. Installez plutôt sous `$HOME/nitrobase` (sous Windows, exécutez depuis un shell WSL 2) :

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$HOME/nitrobase:$HOME/nitrobase" \
  ghcr.io/aydengroup/nitrobase-installer:latest --dir "$HOME/nitrobase"
```

Notez que sur Docker Desktop, le serveur *Localhost* correspond à la VM Linux de Docker plutôt qu'à votre système d'exploitation hôte.

## Ce que fait l'installateur

L'installateur est **idempotent** — le réexécuter conserve vos secrets et votre base de données intacts :

1. **Vérifications préalables :** Vérifie l'accès root, le système d'exploitation (`ubuntu`/`debian` sur l'hôte), le CPU, la RAM (avertit sous ~1,8 Go), le disque (avertit sous 5 Go, s'arrête sous 2 Go) et les ports. Installe Docker CE depuis le dépôt apt officiel de Docker s'il est absent (demande confirmation d'abord sauf si `--yes` est passé).
2. **Génération des secrets :** Crée `/opt/nitrobase/.env` avec les permissions `0600` contenant `ENCRYPTION_KEY`, `SESSION_SECRET` et `POSTGRES_PASSWORD` générés.
3. **Jeton de configuration à usage unique :** Génère un `SETUP_TOKEN` hexadécimal de 32 caractères et l'affiche dans votre terminal afin que personne d'autre ne puisse réclamer un panneau neuf avant vous.
4. **Canal de publication :** Lors de l'installation d'une pré-version et si `.env` ne contient pas de `RELEASE_CHANNEL`, définit `RELEASE_CHANNEL=prerelease` pour que le panneau propose les pré-versions suivantes.
5. **Démarrage des services :** Télécharge `docker-compose.prod.yml`, démarre `nitrobase_postgres` et `nitrobase_app`, attend que `/api/health` soit sain (jusqu'à 300 s) et affiche les étapes suivantes.

## Options de l'installateur

Passez les options après `sudo bash -s --` (script) ou après le nom de l'image (installateur Docker) :

| Option | Description |
| :--- | :--- |
| `--version <v>` | Version spécifique à installer (ex. `0.2.0`). Réexécutez pour changer de version. |
| `--dir <path>` | Répertoire d'installation (par défaut `/opt/nitrobase`). |
| `--panel-bind <addr:port>` | Adresse d'écoute sur l'hôte (par défaut `0.0.0.0:3000` ; `127.0.0.1:3000` lorsque `--domain` est défini). |
| `--domain <host>` | Servir le panneau en HTTPS via Traefik + Let's Encrypt ; définit `APP_URL` et `TRUST_PROXY=true`. |
| `--repo <owner/name>` | Installer les versions depuis un fork (par défaut `AydenGroup/nitrobase`). Pour Gitea/Forgejo, passez également `--api-url` et `--raw-url`. |
| `--image <name>` / `--compose-url <url>` | Remplacer l'image du panneau ou l'URL du fichier compose. |
| `--yes` | Ne pas demander de confirmation avant d'installer Docker. |
| `--skip-resource-check` | Ignorer les minimums de RAM et de disque sur les petites machines de test. |
| `--uninstall` | Arrêter et supprimer les conteneurs tout en conservant les volumes de données et `.env`. |
| `--uninstall --purge` | Supprimer également les volumes de données et vider le dossier d'installation (nécessite de saisir `purge <dir>`, ou de définir `-e NITROBASE_PURGE_CONFIRM="purge <dir>"` de façon non interactive). |
| `--print-config` / `--help` | Afficher la configuration résolue sans effectuer de modifications, ou afficher l'aide. |

## Ajouter du swap sur un petit VPS

Sur un VPS de 1 à 2 Go de RAM, l'ajout d'un fichier d'échange (swap) de 2 Go évite les arrêts brutaux de conteneurs par manque de mémoire (OOM) :

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Accéder à votre panneau

Une fois l'état sain confirmé, ouvrez `http://<server-ip>:3000` (ou passez d'abord par un tunnel SSH : `ssh -L 3000:localhost:3000 root@<server-ip>`) et passez à la **Configuration initiale**.
