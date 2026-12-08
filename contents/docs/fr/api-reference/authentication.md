---
title: Authentification API
description: "Création de jetons API personnels et d'équipe (nbk_...), préréglages de permissions, expiration et limitation de débit pour REST et MCP."
---

Nitrobase expose une API REST à l'échelle de l'équipe sur `/api/v1` et un serveur Model Context Protocol (MCP) sur `/api/mcp`. Les deux utilisent les mêmes jetons API Bearer préfixés par `nbk_`.

## Créer un jeton API

1. Accédez à **Settings → API tokens**.
2. Cliquez sur **Create token** (les jetons personnels agissent selon vos permissions ; les jetons d'équipe nécessitent `tokens.manage`).
3. Choisissez un **Préréglage (Preset)** ou sélectionnez des permissions individuelles, puis définissez une date d'expiration (durée de vie maximale `API_TOKEN_MAX_TTL_DAYS`, par défaut `365` jours) :
   - **Read-only :** Liste les serveurs, applications, tâches, sauvegardes et métriques ; ne modifie rien.
   - **Deployer (CI) :** `app.deploy` (ainsi que les vues implicites) — déploie, redéploie, redémarre des applications et suit les tâches.
   - **Backups operator :** `backup.create` (ainsi que les vues implicites) — déclenche et liste les sauvegardes.
   - **Admin :** Toutes les permissions d'équipe que vous détenez.
   - **AI agent (read-only) :** `server.view`, `app.view`, `backup.view`, `monitoring.view` — tous les outils MCP en lecture seule sauf `preflight_app` (qui nécessite `app.deploy`).
   - **AI agent (operator) :** Permissions d'agent en lecture seule plus `app.deploy` et `backup.create` — lit tout, crée, déploie, démarre, arrête, redémarre et sauvegarde les applications.
4. Copiez le jeton généré (`nbk_...`). Les jetons ne sont affichés qu'**une seule fois** et sont stockés uniquement sous forme de hachage cryptographique.

## Authentifier les requêtes

Envoyez le jeton dans l'en-tête `Authorization` :

```bash
curl -H "Authorization: Bearer nbk_your_token_here" \
  https://panel.example.com/api/v1/apps
```

## Limitation de débit et audit

- **Limitation de débit :** `120` requêtes par minute et par jeton (ou par IP client avant authentification), configurable via `API_RATE_LIMIT` et `API_RATE_WINDOW_MS`. Tout dépassement renvoie le code HTTP `429`.
- **Journal d'audit :** Chaque appel REST et MCP est enregistré dans le journal d'audit de l'équipe (les appels MCP sont marqués `channel: mcp`).
- **Codes de statut :** `401` (jeton manquant, invalide, révoqué ou expiré), `403` (le jeton ne dispose pas de la permission requise), `404` (ressource introuvable dans l'équipe du jeton), `429` (limite de débit atteinte).
