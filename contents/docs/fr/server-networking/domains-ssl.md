---
title: "Domaines & SSL (Traefik v3)"
description: "Domaines HTTPS sslip.io gratuits automatiques, domaines personnalisés avec Let's Encrypt, vérifications DNS et surveillance des certificats."
---

Nitrobase utilise **Traefik v3** (`nitrobase-traefik`) avec des fichiers de routage dynamique plats sous `/etc/nitrobase/traefik/dynamic/app-<key>.yml` afin que les modifications de routage s'appliquent immédiatement sans redémarrer le proxy.

## Domaines automatiques gratuits (`sslip.io`)

Lorsque vous déployez une application routée sans spécifier de domaine personnalisé, Nitrobase provisionne automatiquement un domaine gratuit `*.sslip.io` (configurable via `FREE_DOMAIN_PROVIDER`) pointant vers l'IP publique du serveur, accompagné d'un certificat HTTPS Let's Encrypt automatique.

## Ajouter des domaines personnalisés

1. Chez votre fournisseur DNS, créez un **enregistrement A** (ou CNAME) faisant pointer votre domaine (par ex. `app.example.com`) vers l'adresse IP publique de votre serveur.
2. Ouvrez votre application dans Nitrobase, allez dans l'onglet **Domains** et ajoutez le domaine.
3. Nitrobase exécute des vérifications DNS, écrit le fichier de routage dynamique Traefik mis à jour et Traefik demande automatiquement un certificat TLS à Let's Encrypt (`ACME_EMAIL`, par défaut l'adresse e-mail de l'administrateur de l'instance).
4. Après un déploiement ou une modification des routes, Nitrobase revérifie automatiquement l'accessibilité du domaine et l'état TLS après `DOMAIN_RECHECK_DELAY_MS` (par défaut `20s`).

## Routage multi-services et par chemin

Les modèles peuvent déclarer plusieurs services routés et préfixes de chemin dans `[[domains]]` :

- **Domaine principal :** Attribué au service principal (par ex. `app.example.com`).
- **Sous-domaines secondaires :** Les services supplémentaires reçoivent `<subdomain>.<domain>` (par exemple, RustFS route l'API S3 sur `app.example.com` et la console sur `console.app.example.com`).
- **Routage par chemin :** Les services sur le même hôte peuvent être montés sous des préfixes de chemin spécifiques (le préfixe le plus long l'emporte) — par exemple, Appwrite route la console sur `/`, l'API sur `/v1` et le temps réel sur `/v1/realtime`.
- **Authentification basique :** Les modèles peuvent déclarer un middleware `basic_auth` reposant sur des identifiants hachés avec bcrypt (fichier `0600`).
- **Politiques de domaines supplémentaires :** Certaines applications (comme les backends sensibles à l'authentification) avertissent ou refusent les domaines supplémentaires sur un service lorsque la connexion ne fonctionne que sur le domaine principal.

## Surveillance de l'expiration des certificats

Nitrobase analyse quotidiennement le certificat TLS de chaque domaine géré (`CERT_SCAN_CRON`, par défaut `23 6 * * *`) et émet des événements de notification `cert.expiring` (dans la fenêtre `CERT_EXPIRY_WARNING_DAYS`, par défaut `14` jours) ou `cert.error` si un renouvellement échoue.

## Domaine du panneau (HTTPS pour Nitrobase)

Configurez un domaine HTTPS personnalisé pour le panneau Nitrobase lui-même soit lors de l'installation (`--domain panel.example.com`), soit plus tard dans **Settings → Instance → Panel domain**. Une fois activé, définissez `PANEL_BIND=127.0.0.1:3000` dans `.env` afin que le HTTP en clair ne soit plus exposé sur l'hôte.
