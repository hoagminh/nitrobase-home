---
title: "Connexions aux serveurs (SSH & Localhost)"
description: "Comment Nitrobase se connecte aux nœuds VPS distants via SSH2 et gère l'hôte local grâce à nsenter."
---

Nitrobase prend en charge deux modes de connexion aux serveurs — tous deux exécutent exactement les mêmes commandes Docker, Traefik, de sauvegarde et de surveillance via une couche d'exécution unifiée.

## 1. Serveurs distants (SSH2)

Les serveurs Linux distants sont gérés via **SSH2** (bibliothèque `ssh2`) :

- **Authentification :** Clé privée SSH (Ed25519 ou RSA, générée dans Nitrobase ou importée sous **Paramètres → Clés SSH**) ou authentification par mot de passe. Toutes les clés privées, phrases secrètes et mots de passe sont chiffrés au repos avec AES-256-GCM (Format v3).
- **Vérification de la clé d'hôte :** Nitrobase vérifie l'empreinte de la clé d'hôte SSH du serveur (TOFU — Trust On First Use — avec vérification explicite en cas de changement) pour se prémunir contre les attaques MITM.
- **Délais d'expiration et keepalive :** Configurables via `SSH_READY_TIMEOUT_MS` (par défaut `10s`), `SSH_KEEPALIVE_MS` (`10s`), `COMMAND_TIMEOUT_MS` (`10m`) et `TERMINAL_IDLE_TIMEOUT_MS` (`30m`).
- **Aucun agent résident :** Nitrobase exécute les commandes, diffuse les journaux, collecte les métriques et transfère les fichiers via SSH/SFTP sans installer aucun démon en arrière-plan sur votre VPS.

## 2. Serveur Localhost (Mode hôte)

Chaque nouvelle installation de Nitrobase crée automatiquement une entrée serveur **Localhost** représentant la machine sur laquelle le panneau lui-même s'exécute.

- Dans `docker-compose.prod.yml`, `nitrobase_app` s'exécute avec `privileged: true` et `pid: host`.
- Contrôlé par `LOCAL_EXEC_MODE` (par défaut `auto`) :
  - `auto` : Détecte si Nitrobase s'exécute dans un conteneur (`/.dockerenv`, `/run/.containerenv` ou cgroup mountinfo) et utilise `nsenter` dans les espaces de noms du PID 1 pour gérer directement le système d'exploitation hôte et le démon Docker — sans boucle SSH requise.
  - `container` : Utilise toujours `nsenter`.
  - `host` : Exécute les commandes directement sur l'hôte (utilisé lorsque Nitrobase tourne hors Docker, par exemple en développement).

:::note[Docker Desktop sur macOS / Windows]
Lorsque vous exécutez Nitrobase sur Docker Desktop, le serveur *Localhost* fait référence à la machine virtuelle Linux interne de Docker plutôt qu'à votre système d'exploitation hôte macOS ou Windows.
:::
