---
title: "Communauté & Contribution"
description: "Comment signaler des bogues, proposer des fonctionnalités, contribuer des modèles du marketplace et consulter la licence Nitrobase."
---

Les contributions, signalements de bogues, suggestions de fonctionnalités et nouveaux modèles pour le marketplace sont les bienvenus !

## Moyens de contribuer

- **Dépôt GitHub :** Explorez le code source et les versions sur [github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase).
- **Issues et demandes de fonctionnalités :** Signalez des bogues ou proposez des fonctionnalités sur [GitHub Issues](https://github.com/AydenGroup/nitrobase/issues).
- **Modèles d'applications :** L'ajout d'une nouvelle application auto-hébergée nécessite uniquement d'ajouter un dossier sous `templates/<id>/` contenant `template.toml`, `docker-compose.yml` (ou `source.path` amont), `logo.svg` et un jeu de test hors ligne. Consultez le guide **Template Specification** pour plus de détails.
- **Traductions :** Nitrobase utilise Lingui (actuellement en anglais et en vietnamien). L'ajout d'une nouvelle langue nécessite simplement d'ajouter sa locale et de traduire le catalogue JSON.

## Avant d'ouvrir une Pull Request

1. Suivez [Conventional Commits](https://www.conventionalcommits.org/) pour les messages de commit.
2. Exécutez `bun run typecheck`, `bun run check` et `bun run test`.
3. Si vous avez ajouté ou modifié du texte d'interface ou de modèle, exécutez `bun run i18n:extract`, mettez à jour les traductions et vérifiez avec `bun run i18n:check`.

## Licence

Nitrobase est publié sous la licence **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)** — libre d'utilisation, de modification et d'auto-hébergement pour un usage personnel, en entreprise ou pour des clients (à l'exclusion des services concurrents), avec conversion automatique vers **Apache 2.0** deux ans après chaque version.
