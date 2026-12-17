---
title: Serveur MCP (Agents IA)
description: Connectez des agents de codage IA comme Claude Code et Cursor à Nitrobase via le serveur MCP Streamable HTTP sans état à l'adresse /api/mcp.
---

Nitrobase inclut un serveur **Model Context Protocol (MCP)** intégré à l'adresse `/api/mcp` (transport **Streamable HTTP** sans état, réponses JSON, un seul message JSON-RPC par `POST`), authentifié avec les mêmes jetons API `nbk_...` que l'API REST.

## Connecter Claude Code

```bash
claude mcp add --transport http nitrobase https://panel.example.com/api/mcp \
  --header "Authorization: Bearer nbk_..."
```

## Connecter Cursor ou d'autres clients MCP

Ajoutez le serveur à votre configuration MCP **au niveau utilisateur** (par exemple `~/.cursor/mcp.json`) :

```json
{
  "mcpServers": {
    "nitrobase": {
      "url": "https://panel.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer nbk_..."
      }
    }
  }
}
```

:::caution[Ne jamais commiter de jetons API]
Une configuration JSON MCP contenant un jeton `nbk_...` renferme un secret actif. Conservez-la dans votre configuration au niveau utilisateur (telle que `~/.cursor/mcp.json`) — jamais dans le fichier `.mcp.json` d'un dépôt, et ne la commitez jamais dans Git. `claude mcp add` stocke les identifiants dans votre configuration locale Claude Code.
:::

Dans l'interface Nitrobase, **Settings → API tokens** propose un panneau **Connect an AI agent** avec des extraits prêts à copier pour Claude Code et les clients MCP JSON (préremplis lors de l'affichage unique d'un nouveau jeton).

## Préréglages de jetons recommandés

- **AI agent (read-only) :** Accorde `server.view`, `app.view`, `backup.view`, `monitoring.view` et `database.view`. Expose tous les outils passifs en lecture seule pour les serveurs, applications, domaines, métadonnées Git, bases de données autonomes, modèles, sauvegardes, restore drills et tâches (les sondes/pré-vérifications telles que `preflight_app`, `preflight_git_app`, `inspect_git_repo`, `query_database` et `list_database_users` nécessitent leur permission d'action respective).
- **AI agent (operator) :** Ajoute `app.deploy`, `backup.create`, `backup.drill`, `app.env.edit`, `app.source.manage`, `domain.manage`, `database.manage` et `database.write` — permettant des opérations complètes de cycle de vie pour les applications du marketplace, les applications Git, les variables d'environnement/ports, les domaines, les bases de données autonomes, les sauvegardes et les restore drills sur l'ensemble des 68 outils MCP, tout en gardant `*.reveal` et les permissions d'infrastructure destructrices (`app.delete`, `app.move`, `backup.restore`, `server.manage`) exclues.

## Fonctionnement des outils MCP

- **Générés automatiquement depuis REST :** Chaque route `/api/v1` non-streaming devient un outil MCP en snake_case (`listApps` → `list_apps`, `deployApp` → `deploy_app`, `getJob` → `get_job`).
- **Visibilité restreinte par les permissions :** Un agent ne voit que les outils que son jeton est autorisé à appeler.
- **Annotations de sécurité :** Les outils en lecture seule sont marqués `readOnlyHint: true` ; les outils modificateurs sont marqués `destructiveHint: true` (sauf les outils non destructeurs tels que `backup_app` et `start_backup_drill`), invitant la plupart des clients MCP à demander confirmation avant de les exécuter.
- **Tâches asynchrones :** Les outils qui lancent un travail en arrière-plan renvoient un identifiant de tâche (`deploymentId`) — les agents interrogent `get_job` jusqu'à son achèvement.
- **Audit complet et limitation de débit :** Chaque appel d'outil passe par le même limiteur de débit et le même journal d'audit que les requêtes REST, avec l'étiquette `channel: mcp`.
