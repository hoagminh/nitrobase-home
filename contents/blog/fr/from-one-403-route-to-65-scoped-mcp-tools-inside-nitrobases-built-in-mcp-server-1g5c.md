---
title: "D'une simple route 403 à 65 outils MCP cloisonnés : au cœur du serveur MCP intégré de Nitrobase"
description: "Lorsque j'ai évoqué MCP pour la première fois dans Nitrobase, l'intégration était minimale : une route proxy protégée vers..."
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "mcp"
  - "ai"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fb3p2kq2qsnh8jehimvaw.png"
featured: false
draft: false
---

Lorsque j'ai évoqué MCP pour la première fois dans **Nitrobase**, l'intégration était minimale : une route proxy protégée vers le point de terminaison MCP de Supabase Studio qui renvoyait `403 Forbidden` par défaut.

Avec **Nitrobase `0.2.0`**, MCP ne se limite plus à une simple route redirigée. Nitrobase embarque désormais son propre **serveur Model Context Protocol intégré sur `/api/mcp`**, exposant **65 outils cloisonnés** pour déployer des applications Git, provisionner et interroger des bases de données autonomes, modifier des variables d'environnement, gérer des domaines, inspecter les logs et exécuter des sauvegardes directement depuis Claude Code, Cursor ou tout client MCP Streamable HTTP.

Plutôt que de maintenir un second backend dédié aux agents IA et sujet aux dérives, l'intégralité du serveur MCP (`src/server/api/mcp.ts`) est générée directement à partir du registre de l'API REST v1 de Nitrobase (`src/server/api/v1.ts`). Voici comment cela fonctionne et comment garder des agents IA efficaces sans leur confier les clés root de vos serveurs.

## 1. Architecture sans dérive : 66 routes REST -> 65 outils MCP

Écrire des wrappers MCP maintenus à la main autour d'une API existante garantit que les règles de validation, les contrôles d'authentification et les formats de réponse finiront par diverger.

Dans Nitrobase, `mcpTools()` dérive mécaniquement chaque outil MCP depuis `apiRoutes` :

- **Un outil par route non-streaming :** 66 routes REST dans `/api/v1` deviennent 65 outils MCP (seuls les endpoints de streaming sont ignorés).
- **Nommage déterministe et fusion de schémas :** les identifiants de route passent du camelCase au snake_case (`listServers` -> `list_servers`), et les schémas Zod `route.params` + `route.body` sont fusionnés en un seul `inputSchema`. Si une route utilise un schéma non-objet ou partage un nom de clé entre `params` et `body`, `mcpTools()` lève une erreur — et la CI l'intercepte avant le merge.
- **Annotations MCP issues de la sémantique HTTP :** les routes `GET` reçoivent par défaut `{ readOnlyHint: true }` ; les routes de mutation reçoivent par défaut `{ readOnlyHint: false, destructiveHint: true, idempotentHint: false }`, sauf surcharge explicite dans la définition de la route.
- **Exécution et piste d'audit partagées :** chaque appel d'outil passe par `authenticateBearer` (en utilisant les mêmes jetons `nbk_...` que `/api/v1`) et `runApiRoute(..., "mcp " + tool.name)`, de sorte que le rate limiting, l'isolation par équipe et les logs d'audit s'appliquent à l'identique entre REST et MCP.
- **Double sortie et guidage des tâches asynchrones :** chaque outil renvoie à la fois un `content` texte JSON formaté et un `structuredContent` (avec `isError: true` en cas d'échec). Les `instructions` au niveau du serveur indiquent à l'agent que les opérations asynchrones (déploiement, redémarrage, sauvegarde, création) renvoient un ID de job à interroger via `get_job`, et qu'il doit demander confirmation à l'utilisateur avant d'appeler des outils qui ne sont pas en lecture seule sur des applications en production.

## 2. Streamable HTTP sans état — et pourquoi le batching JSON-RPC est rejeté

`/api/mcp` exécute `WebStandardStreamableHTTPServerTransport` en mode JSON sans état (`sessionIdGenerator: undefined`, `enableJsonResponse: true`) :

- Chaque requête `POST /api/mcp` crée un serveur léger par requête, restreint au jeton de l'appelant, traite un seul message JSON-RPC et se ferme proprement dans un bloc `finally`.
- `GET` et `DELETE` renvoient `405 Method Not Allowed` (aucune session serveur persistante ni état SSE de longue durée à perdre lors des redémarrages).
- **Les tableaux batch JSON-RPC sont explicitement rejetés (`400 -32600`) :** un `POST` HTTP correspond à un seul message JSON-RPC, ce qui empêche un appelant de faire passer en douce 50 appels d'outils dans une seule requête HTTP soumise au rate limiting (et le batching a été retiré de la spécification MCP dans la version `2025-06-18`).

## 3. Nouveautés de la `0.2.0` : 42 nouveaux outils pour automatiser tout le cycle de vie

Le commit `8b59e40` a enrichi `/api/v1` et `/api/mcp` avec **42 nouvelles opérations** réparties sur quatre workflows principaux :

| Domaine | Nouveaux outils | Exemples |
|---|---|---|
| **Applications Git** | 15 | `inspect_git_repo`, `create_git_deploy_key`, `preflight_git_app`, `create_git_app`, `list_git_releases`, `deploy_git_commit`, `rollback_git_release`, `update_git_build_secrets`, `set_git_webhook`, `rotate_git_webhook` |
| **Bases de données autonomes & liaisons** | 16 | `list_database_engines`, `create_database`, `upgrade_database`, `link_database`, `unlink_database`, `query_database` en lecture seule, `execute_database` en écriture, `create_managed_user`, `grant_database_user`, `drop_database_item` |
| **Env, secrets & ports** | 6 | `update_app_env` (masque les copies secrètes et les URLs d'identifiants via `updateAppEnvForApi`), `rotate_app_variable`, `rerun_app_rotate_hook`, `get_app_service_env`, `update_app_service_env`, `set_app_ports` |
| **Domaines** | 5 | `list_domains`, `add_app_domain` (résout automatiquement le service/port principal s'il est omis), `remove_app_domain`, `set_primary_app_domain`, `check_app_domains` |

Combinés aux routes existantes pour les serveurs, applications, templates, logs, jobs, sauvegardes et monitoring, ces outils permettent désormais à un agent IA d'inspecter un dépôt, d'effectuer les vérifications préalables d'une application Git, de provisionner une instance Postgres, de la lier à l'application, d'attacher un domaine, de déployer un commit et d'interroger `get_job` jusqu'à ce que le déploiement soit sain — le tout via des outils MCP typés.

## 4. Découverte d'outils filtrée par permissions et profils de jetons pour agents IA

La sécurité commence avant même qu'un outil ne soit appelé. Dans `createMcpServer()` :

```ts
for (const tool of toolsOf(routes)) {
  if (!can(actor, tool.route.permission)) continue;
  server.registerTool(tool.name, ...);
}
```

Si un jeton ne possède pas la permission d'une route, **l'outil n'est même pas enregistré dans `tools/list`.** L'agent ne gaspille jamais de fenêtre de contexte sur des outils qu'il ne peut pas exécuter, et ne risque pas de les invoquer par accident.

Dans **Settings -> API tokens**, Nitrobase `0.2.0` propose deux profils dédiés à MCP (`src/config/permissions.ts`) :

- **`AI agent (read-only)` (`agent-read-only`) :** accorde uniquement `server.view`, `app.view`, `database.view`, `backup.view` et `monitoring.view`. Ce profil est volontairement plus restreint que le profil humain `Read-only` : il omet les clés SSH, la composition de l'équipe et les logs d'audit.
- **`AI agent (operator)` (`agent-operator`) :** ajoute `app.deploy`, `app.env.edit`, `app.source.manage`, `domain.manage`, `database.manage`, `database.write` et `backup.create`.

Tout aussi important, **ce que ces deux profils excluent** :

- Aucun `app.env.reveal`, `database.credentials.reveal` ni `ssh_key.reveal` (les agents peuvent modifier ou faire tourner des secrets sans pouvoir extraire des identifiants en clair)
- Aucun `app.delete` ni `server.manage` (impossible d'effacer des applications ou des serveurs de production)
- Aucun `backup.restore` ni `backup.delete` (impossible d'écraser des données en production ou de supprimer des points de restauration)

## 5. Extraits de configuration client en un clic sans fuite d'identifiants dans les URLs

Pour connecter un client IA, Nitrobase génère des extraits prêts à copier (`src/features/tokens/mcp-snippets.ts`) pour :

- **Claude Code :**
  ```sh
  claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
    --header 'Authorization: Bearer <TOKEN>'
  ```
- **Cursor / Claude Code `.mcp.json` :**
  ```json
  {
    "mcpServers": {
      "nitrobase": {
        "type": "http",
        "url": "https://panel.example.com/api/mcp",
        "headers": {
          "Authorization": "Bearer <TOKEN>"
        }
      }
    }
  }
  ```

Deux petits détails de durcissement (`c048b5f`) : `publicBaseUrl()` supprime tout `user:pass@`, chaîne de requête ou fragment avant de construire l'URL du point de terminaison, et les extraits enregistrés sur disque (`fileHoldsToken: true`) affichent un avertissement explicite indiquant que le fichier contient un jeton bearer actif.

## Ma checklist pour ajouter un serveur MCP à une plateforme existante

- [ ] Générer les outils MCP directement depuis votre registre REST/RPC typé afin que les schémas, l'authentification et les logs d'audit ne divergent jamais
- [ ] Filtrer `tools/list` selon les permissions du jeton au lieu d'exposer tous les outils et d'échouer uniquement au moment de l'appel
- [ ] Garder Streamable HTTP sans état et rejeter les tableaux batch JSON-RPC afin que le rate limiting reste en 1:1 avec les requêtes
- [ ] Fournir des profils d'agent IA au moindre privilège permettant de déployer et de faire tourner les secrets tout en bloquant leur affichage en clair et les suppressions destructrices
- [ ] Avertir les utilisateurs dès qu'un extrait de configuration MCP généré stocke un jeton bearer dans un fichier local

Donner à un agent IA 65 outils d'infrastructure n'est viable que lorsque la frontière de permissions est appliquée par le serveur — et non par une simple formule polie dans un prompt système.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
