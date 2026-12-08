---
title: Installation manuelle avec Docker Compose
description: Installer Nitrobase manuellement à l'aide des artefacts de version ou d'un dépôt Git local avec Docker Compose v2.
---

Si vous souhaitez garder un contrôle total sur vos fichiers compose ou compiler depuis un dépôt local, vous pouvez exécuter Nitrobase directement avec Docker Compose v2.

## Prérequis

- Docker Engine avec Docker Compose v2 (`docker compose`).
- OpenSSL CLI (`openssl`) pour générer des secrets aléatoires.

## Option A : Artefacts de version officiels

Dans un répertoire vide, téléchargez `docker-compose.prod.yml` et `.env.example` depuis la même version sur [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) :

```bash
mkdir nitrobase && cd nitrobase
VERSION=0.2.0
BASE=https://github.com/AydenGroup/nitrobase/releases/download/v$VERSION
curl -fsSL -o compose.yaml "$BASE/docker-compose.prod.yml"
curl -fsSL -o .env "$BASE/env.example"

for key in ENCRYPTION_KEY SESSION_SECRET POSTGRES_PASSWORD; do
  sed -i.bak "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env
done
sed -i.bak "s|^NITROBASE_VERSION=.*|NITROBASE_VERSION=$VERSION|" .env
rm -f .env.bak && chmod 600 .env

# Pour les pré-versions, activer la vérification des mises à jour de pré-version :
case "$VERSION" in *-*) echo "RELEASE_CHANNEL=prerelease" >> .env ;; esac

docker compose up -d
docker compose logs app | grep "Setup token"
```

## Option B : Compiler depuis un dépôt Git local

```bash
git clone https://github.com/AydenGroup/nitrobase.git && cd nitrobase
cp .env.example .env
for key in ENCRYPTION_KEY SESSION_SECRET POSTGRES_PASSWORD; do
  sed -i "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env
done
sed -i 's|^NITROBASE_IMAGE=.*|NITROBASE_IMAGE=nitrobase|; s|^NITROBASE_VERSION=.*|NITROBASE_VERSION=local|' .env
chmod 600 .env

docker compose -f docker-compose.prod.yml -f docker-compose.build.yml up -d --build
```

:::caution[Sauvegardez votre ENCRYPTION_KEY]
Conservez `.env` — en particulier `ENCRYPTION_KEY` — dans un gestionnaire de mots de passe en dehors du serveur. Sans `ENCRYPTION_KEY`, les identifiants enregistrés, les clés SSH et les sauvegardes chiffrées ne peuvent pas être déchiffrés.
:::

## Variables d'environnement principales

Tout paramètre d'exécution défini dans `src/config/server.ts` peut être placé dans `.env` (chargé via `env_file` dans `docker-compose.prod.yml`). Le serveur refuse de démarrer si un secret requis est manquant, comporte moins de 32 caractères ou correspond à une valeur générique connue.

| Variable | Requis | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | **Oui** | Chaîne de connexion PostgreSQL (dans `docker-compose.prod.yml`, construite automatiquement à partir de `POSTGRES_PASSWORD`). |
| `ENCRYPTION_KEY` | **Oui** | Au moins 32 caractères aléatoires. Chiffre tous les secrets au repos (AES-256-GCM + HKDF). |
| `ENCRYPTION_KEY_PREVIOUS` | Non | Clés de chiffrement précédentes séparées par des virgules (la plus récente en premier) conservées après une rotation de clé afin que les anciennes sauvegardes restent restaurables. |
| `SESSION_SECRET` | **Oui** | Au moins 32 caractères aléatoires. Scelle les cookies de session. |
| `POSTGRES_PASSWORD` | **Oui*** | Utilisé par `docker-compose.prod.yml` pour le conteneur `postgres:16-alpine` inclus (utiliser de l'hexadécimal). |
| `NITROBASE_VERSION` | **Oui*** | Étiquette d'image à exécuter (ex. `0.2.0`). Mis à jour automatiquement lors des mises à niveau depuis le panneau. |
| `NITROBASE_IMAGE` | Non | Image du panneau sans étiquette (par défaut `ghcr.io/aydengroup/nitrobase`). |
| `PANEL_BIND` | Non | Adresse et port d'écoute sur l'hôte (par défaut `0.0.0.0:3000`). Définir sur `127.0.0.1:3000` une fois derrière HTTPS. |
| `APP_URL` | Non | URL publique du panneau (ex. `https://panel.example.com`). Les cookies de session ne sont marqués `Secure` que lorsque cette URL commence par `https://`. |
| `TRUST_PROXY` | Non | Définir sur `true` derrière Traefik ou un autre proxy inverse afin que la limitation de débit et les journaux d'audit voient les véritables IP clientes (`TRUSTED_PROXY_HOPS`, par défaut `1`). |
| `ACME_EMAIL` | Non | Adresse e-mail d'enregistrement Let's Encrypt (par défaut l'e-mail de l'administrateur). |
| `GITHUB_TOKEN` | Non | Jeton GitHub optionnel pour augmenter les limites de requêtes API lors du listage des versions de modèles. |
| `SETUP_TOKEN` | Non | Jeton à usage unique (min. 16 caractères) pour l'inscription initiale de l'administrateur ou la restauration au premier démarrage. S'il est omis, Nitrobase en génère un et l'affiche dans les journaux. |
| `RELEASE_CHANNEL` | Non | `stable` (par défaut) ou `prerelease` pour recevoir les notifications de mise à niveau bêta/pré-version. |

\* Requis lors de l'utilisation de `docker-compose.prod.yml`.
