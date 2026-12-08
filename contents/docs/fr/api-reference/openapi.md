---
title: Spécification OpenAPI 3.1
description: Schéma OpenAPI 3.1.0 généré automatiquement à partir du registre de routes Zod de Nitrobase pour la génération de SDK et les clients API.
---

Nitrobase génère automatiquement un document **OpenAPI 3.1.0** directement à partir de son registre de routes API validé par Zod (`src/server/api/v1.ts`) :

```text
GET https://<your-panel>/api/v1/openapi.json
```

## Contenu du schéma

- Tous les chemins `/api/v1`, méthodes HTTP, `operationId` et résumés.
- Définitions exactes JSON Schema pour les paramètres de chemin et les corps de requête convertis depuis Zod (`z.toJSONSchema`).
- Schéma de sécurité d'authentification Bearer (`bearerFormat: "nbk_…"`).
- Métadonnées de permission requise (`x-permission`) sur chaque opération.
- URL du serveur renseignée depuis `APP_URL`.

Vous pouvez importer `/api/v1/openapi.json` dans Postman, Insomnia, Bruno, Scalar ou des générateurs de code comme `openapi-typescript` pour générer des clients API fortement typés.
