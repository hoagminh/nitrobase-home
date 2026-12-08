---
title: "Gestion des serveurs & Bootstrap"
description: "Ajout de nœuds VPS distants ou Localhost, bootstrap guidé avec aperçu des modifications, marqueurs de propriété et limites de ressources."
---

Nitrobase peut gérer aussi bien la machine sur laquelle il s'exécute (*Localhost*) que n'importe quel nombre de serveurs distants **Ubuntu ou Debian** via SSH.

## Ajouter un serveur distant

1. Accédez à **Servers → Add Server**.
2. Saisissez les informations du serveur :
   - **Host IP / Hostname**
   - **SSH Port** (par défaut `22`)
   - **Username** (par défaut `root`)
   - **Authentication :** Sélectionnez une clé SSH (gérée sous **Settings → SSH keys**) ou une authentification par mot de passe.
3. Testez la connexion pour vérifier l'accessibilité SSH et l'empreinte de la clé d'hôte.

## Bootstrap guidé du serveur

Avant de modifier votre serveur, **Bootstrap** inspecte l'hôte et affiche un aperçu explicite de chaque changement qu'il va effectuer :

- **OS et paquets :** Vérifie Ubuntu ou Debian (`/etc/os-release`) et installe les outils de base manquants (`ca-certificates`, `curl`, `wget`, `git`, `jq`, `openssl`).
- **Docker Engine :** Installe `docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin` et `docker-compose-plugin` depuis le dépôt apt officiel de Docker s'ils sont absents, et active le service `docker`.
- **Arborescence de répertoires :** Crée `/etc/nitrobase` (`apps/`, `traefik/dynamic/`, `traefik/acme/`, `logs/`, etc.).
- **Réseau proxy partagé :** Crée le réseau bridge Docker `nitrobase-network`.
- **Traefik v3 :** Démarre le conteneur `nitrobase-traefik` (`traefik:v3.6.25` par défaut) avec routage par fichiers dynamique et prise en charge ACME Let's Encrypt.
- **Vérifications pare-feu et ports :** Vérifie si les ports `80` et `443` sont accessibles/disponibles (ou ignore les vérifications de ports publics lorsque le serveur est configuré pour Cloudflare Tunnel uniquement).
- **Marqueur de propriété :** Étiquette le conteneur Traefik avec `nitrobase.instance=<instanceId>` afin que deux panneaux Nitrobase ne gèrent jamais accidentellement le même serveur en entrant en conflit.

## Limites de ressources du serveur

Sous **Server → Settings → Resource limits**, les administrateurs peuvent exiger des limites de mémoire/CPU sur chaque service déployé sur ce serveur. Lors du contrôle préalable de l'application, Nitrobase avertit lorsque la somme des limites de mémoire ou de CPU configurées sur l'ensemble des applications dépasserait `RESOURCE_OVERCOMMIT_PERCENT` (par défaut `100%`) du matériel du serveur.
