---
title: Déploiements depuis un dépôt Git
description: Construisez et déployez des applications depuis des branches Git à l'aide des builders Dockerfile, Railpack ou Static site avec webhooks push.
---

Déployez vos propres applications web, API et sites statiques directement depuis n'importe quel dépôt Git (GitHub, GitLab, Gitea/Forgejo ou serveurs Git personnalisés) avec des builds automatiques à chaque push.

## Builders pris en charge

Nitrobase peut détecter automatiquement votre builder lors de l'inspection dans l'assistant (**Vérifier le dépôt**) ou vous laisser choisir explicitement :

| Builder | Port par défaut | Fonctionnement |
| :--- | :---: | :--- |
| **Dockerfile** | `3000` | Construit le `Dockerfile` de votre dépôt avec chemin de Dockerfile, cible de build et arguments de build configurables. |
| **Railpack** | `3000` | Détecte votre langage et framework (Node, Python, Go, PHP, Ruby, Java, Rust, etc.) à l'aide de [Railpack](https://railpack.com) (`v0.40.1` + frontend BuildKit) et construit une image de conteneur de production sans aucun `Dockerfile` requis. |
| **Static site** | `80` | Exécute votre commande de build dans un conteneur de build (`node:22-alpine` par défaut) et sert le dossier de sortie avec un serveur web statique léger (`joseluisq/static-web-server`). |

## Déployer depuis Git

1. Allez dans **Applications → Nouvelle application → Depuis un dépôt Git**.
2. Saisissez l'URL de votre dépôt (HTTPS ou SSH). Pour les dépôts privés via SSH, Nitrobase peut générer une **Deploy Key** dédiée à ajouter à votre hébergeur Git.
3. Cliquez sur **Vérifier le dépôt** pour inspecter les branches et détecter automatiquement le builder.
4. Sélectionnez la **Branche** cible, le **Builder**, le port exposé du conteneur, les variables d'environnement et un domaine personnalisé facultatif.
5. Cliquez sur **Déployer**. Nitrobase clone la branche dans un conteneur jetable isolé (`alpine/git`), construit l'image via un builder BuildKit dédié par serveur (`nitrobase-builder`) avec des limites de mémoire/CPU/délai configurables (par défaut `2048 MB` de RAM, `2` CPU, délai de `20 min`) et déploie le nouveau conteneur avec contrôles de santé.

## Webhooks Push (déploiement automatique au push)

Chaque application Git peut activer un **Webhook Push** (`/api/hooks/git/<hookId>`) prenant en charge GitHub, GitLab, Gitea/Forgejo et les webhooks génériques signés par HMAC :

- **Anti-rebond (Debounce) :** Les pushs rapides sont regroupés (`WEBHOOK_DEBOUNCE_MS`, par défaut `10s`) afin que seul le dernier commit soit construit.
- **Protection contre la relecture et le débit :** Les identifiants de livraison sont vérifiés contre les rejeux (TTL de 7 jours) et limités en débit (`30` requêtes/min par IP et par hook).
- **Historique de build et rollback :** Nitrobase conserve par défaut les `5` dernières images réussies par application (`GIT_KEEP_IMAGES`, configurable jusqu'à `50`) afin que vous puissiez revenir rapidement à un commit précédent.
- **Nettoyage du cache :** Le cache BuildKit est automatiquement nettoyé après chaque build pour rester dans la limite de `BUILD_CACHE_KEEP_MB` (par défaut `4096 MB`).
