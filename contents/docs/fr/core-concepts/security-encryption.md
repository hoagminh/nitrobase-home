---
title: "Sécurité & Chiffrement"
description: "Chiffrement authentifié AES-256-GCM au repos (Format v3), politique de sécurité Compose, protections SSRF et durcissement de la connexion."
---

La sécurité est intégrée à chaque couche de Nitrobase — du chiffrement authentifié des secrets stockés au sandboxing strict de Docker Compose et à la limitation de débit lors de la connexion.

## Chiffrement des secrets au repos (Format v3)

Toutes les données sensibles stockées dans PostgreSQL — clés privées SSH, mots de passe de serveurs, variables d'environnement des applications, fichiers de secrets de services, identifiants de bases de données, clés des destinations de sauvegarde, jetons de synchronisation cloud et secrets de notification — sont chiffrées au repos avec le **Format v3** :

- **Algorithme :** `AES-256-GCM` (chiffrement authentifié avec vecteur d'initialisation aléatoire de 12 octets et balise d'authentification fixe de 16 octets).
- **Dérivation de clé :** `HKDF-SHA256` dérivant une clé de 32 octets depuis `ENCRYPTION_KEY` avec le sel fixe `nitrobase/secrets-at-rest` et l'info `aes-256-gcm/v3`.
- **Format de charge utile :** `v3:` + `base64(iv[12] || authTag[16] || ciphertext)`.
- **Détection d'altération :** Toute modification, troncature, absence de préfixe ou mauvaise clé provoque immédiatement l'échec de l'authentification GCM.
- **Repli lors de la rotation :** Lors du déchiffrement, si l'authentification GCM échoue avec la clé `ENCRYPTION_KEY` actuelle, Nitrobase essaie automatiquement chaque clé de `ENCRYPTION_KEY_PREVIOUS` (séparées par des virgules, de la plus récente à la plus ancienne) afin que les archives de sauvegarde antérieures à la rotation (`env.enc`) restent restaurables.

:::note[Chiffrement des archives d'auto-sauvegarde]
Alors que les champs de base de données et les fichiers `env.enc` des applications utilisent AES-256-GCM (Format v3), les archives portables d'**auto-sauvegarde (self-backup)** de Nitrobase (`.tar.gz.enc`) sont chiffrées avec OpenSSL `aes-256-cbc -pbkdf2 -md sha256 -iter 200000` à l'aide de `ENCRYPTION_KEY`, afin que vous puissiez les déchiffrer sur n'importe quelle machine avec `openssl` standard.
:::

## Politique de sécurité Docker Compose

Chaque fichier Compose — issu des modèles du marketplace, de dépôts GitHub amont ou d'un Compose personnalisé — est analysé, réécrit et validé à la fois lors du rendu et de nouveau sur le serveur à partir du modèle entièrement interpolé `docker compose config --format json` :

- **Aucune évasion vers l'hôte :** Les montages bind relatifs, `env_file` et contextes de build sont confinés dans `/etc/nitrobase/apps/<folder>`. Le montage bind du dossier de l'application lui-même, de `.env`, `custom.env`, `service-env/` ou `docker-compose.yml` est systématiquement rejeté, et les chemins hôtes sont vérifiés afin de ne pas traverser de liens symboliques.
- **Aucun privilège dangereux par défaut :** `privileged`, `network_mode: host`, `pid/ipc/uts/userns_mode: host`, `cap_add`, `devices`, `security_opt`, les montages du socket Docker, les chemins hôtes en dehors du dossier de l'application ainsi que les volumes/réseaux externes sont rejetés à moins d'être explicitement autorisés dans la section `[security]` d'un modèle (ce qui déclenche un avertissement de confirmation dans l'assistant de déploiement).
- **Toujours bloqué :** les espaces de noms `container:` d'autres applications, `network_mode: bridge`, `device_cgroup_rules`, `cgroup_parent`, `runtime`, `sysctls`, `isolation`, `oom_kill_disable`, `use_api_socket`, `external_links`, `include`, les contextes de build distants et l'interpolation de variables `$` dans les champs liés à la sécurité.
- **Aucune étiquette ni aucun port réservé :** Les étiquettes `traefik.*`, `com.docker.*` et `nitrobase.*` sont supprimées/bloquées, et les `ports` publiés sont supprimés sauf activation explicite via `[[ports]]` dans le modèle (les ports hôtes réservés `22, 80, 443, 2375, 2376, 3000` restant toujours bloqués).

## Masquage des secrets et audit

- **Masquage automatique des secrets :** Les variables d'environnement marquées `secret = true` dans un modèle — ainsi que toute variable dont le nom correspond à `SECRET_ENV_NAME_PATTERN` (`PASS|SECRET|TOKEN|PRIVATE|_KEY$|^KEY$|ENC_KEY|CRYPTO`) ou dont la valeur est une URL contenant des identifiants — sont masquées dans l'interface, les réponses API et les journaux des conteneurs.
- **Piste d'audit :** Chaque action administrative, appel API/MCP et révélation de secret est consigné dans le journal d'audit de l'équipe (conservé 365 jours par défaut, exportable jusqu'à 50 000 lignes).

## Durcissement des comptes et des sessions

- **Mots de passe :** Hachés avec `bcrypt` (`PASSWORD_BCRYPT_COST`, par défaut `12`), 8 caractères minimum.
- **Authentification à deux facteurs (2FA) :** TOTP avec 10 codes de récupération à usage unique (`TWO_FACTOR_RECOVERY_CODES`).
- **Limitation de débit :** Limites intégrées sur les échecs de connexion (`LOGIN_RATE_PER_IP=20`, `LOGIN_RATE_PER_ACCOUNT=8` par tranche de 15 min), les tentatives 2FA (`6` par 15 min), les inscriptions (`10` par 15 min), les requêtes API (`120` par min) et les webhooks (`30` par min).
- **Protection SSRF :** Les webhooks de notification, hôtes SMTP, points de terminaison S3 et connexions de synchronisation cloud bloquent les adresses privées/loopback/link-local ainsi que le HTTP en clair, sauf activation explicite (par exemple l'option `Private network` sur les canaux/S3).
