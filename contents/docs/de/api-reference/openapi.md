---
title: OpenAPI-3.1-Spezifikation
description: Automatisch generiertes OpenAPI-3.1.0-Schema aus der Zod-Routenregistrierung von Nitrobase für SDK-Generierung und API-Clients.
---

Nitrobase generiert automatisch ein **OpenAPI 3.1.0**-Dokument direkt aus seiner Zod-validierten API-Routenregistrierung (`src/server/api/v1.ts`):

```text
GET https://<your-panel>/api/v1/openapi.json
```

## Was das Schema enthält

- Alle `/api/v1`-Pfade, HTTP-Methoden, `operationId`s und Zusammenfassungen.
- Exakte JSON-Schema-Definitionen für Pfadparameter und Request-Bodies, konvertiert aus Zod (`z.toJSONSchema`).
- Bearer-Authentifizierungs-Sicherheitsschema (`bearerFormat: "nbk_…"`).
- Erforderliche Berechtigungs-Metadaten (`x-permission`) für jede Operation.
- Server-URL, befüllt aus `APP_URL`.

Sie können `/api/v1/openapi.json` in Postman, Insomnia, Bruno, Scalar oder Code-Generatoren wie `openapi-typescript` importieren, um stark typisierte API-Clients zu erzeugen.
