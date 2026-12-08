---
title: "Spécification des modèles (template.toml)"
description: "Référence pour créer des modèles du marketplace avec template.toml, des overlays compose, des expressions de variables et des stratégies de sauvegarde."
---

Chaque modèle du marketplace réside dans son propre dossier sous `templates/<id>/` (`<id>` correspondant à `^[a-z0-9-]+$`). L'ajout d'un modèle nécessite uniquement d'ajouter son dossier et une fixture de test hors ligne — aucune modification du code de l'application n'est requise.

```text
templates/<id>/
  template.toml        # Requis : métadonnées, source de version, variables, domaines, santé, sauvegarde, sécurité
  docker-compose.yml   # Optionnel : utilisé lorsque source.path n'est pas défini
  overlay.yml          # Optionnel : fusionné en profondeur sur le fichier compose avant sa transformation par Nitrobase
  logo.svg             # Optionnel : icône du marketplace
```

## Exemple de `template.toml`

```toml
id = "pocketbase"
name = "PocketBase"
description = "A one-file backend: realtime database, auth, file storage and admin dashboard."
category = "backend"
website = "https://pocketbase.io"
docs = "https://pocketbase.io/docs/"
tags = ["database", "auth"]
min_docker_version = "20.10"
notes = "Admin superuser is created on first start."

[source]
repo = "pocketbase/pocketbase"
versions = "releases"           # "releases" | "tags" | "commits" | "branches"
version_prefix = "v"
version_filter = '^v\d+\.\d+\.\d+$'
# Optional for fetching upstream compose files:
# path = "docker"
# compose = "docker-compose.yml"
# env_defaults = ".env.example"
# include = ["docker-compose.yml", { path = "init.sh", min_version = "2.4.0" }]
# min_version = "v0.23.0"

[variables.PB_ADMIN_EMAIL]
value = ""
type = "email"
editable = true
prefill = "account_email"
credential = true
group = "Admin"
description = "Superuser email address."

[variables.PB_ADMIN_PASSWORD]
value = "${password:24}"
type = "string"
min_length = 10
secret = true
credential = true
editable = true
rotatable = true
group = "Admin"
description = "Superuser password."

[[domains]]
service = "pocketbase"
port = 8090
primary = true
https = true
# Optional: subdomain, path_prefix, root_redirect, paths, basic_auth, extra_domains

[[links]]
label = "Admin console"
path = "/_/"

[resources.pocketbase]
memory_mb = 512

[health]
service = "pocketbase"
path = "/api/health"
port = 8090
timeout_seconds = 300

[backup]
paths = ["pb_data"]
stop = true

[updates]
rollback = "redeploy"           # "redeploy" | "restore" | "manual"
```

## Expressions de variables

Les valeurs dans `[variables.<NAME>]` prennent en charge les expressions `${...}` (échappez un `$` littéral avec `$$`). Les variables sont résolues dans l'ordre des dépendances et les valeurs précédentes sont conservées lors d'un redéploiement :

| Expression | Résultat |
| :--- | :--- |
| `${password:N}` | `N` caractères alphanumériques aléatoires |
| `${base64:N}` / `${hex:N}` | `N` octets aléatoires encodés en base64 ou hex (`2N` caractères) |
| `${uuid}` | UUID aléatoire |
| `${jwt:SECRET_VAR:role[:issuer]}` | JWT HS256 (`exp: +10y`) signé avec `SECRET_VAR` |
| `${bcrypt:VAR[:cost]}` | Hachage bcrypt de `VAR` (coût par défaut `10`), régénéré lorsque `VAR` change |
| `${opaque_key:PREFIX:NAMESPACE}` | Clé opaque avec somme de contrôle (utilisée pour les clés Supabase `sb_publishable_` / `sb_secret_`) |
| `${signing_keys:es256[:SECRET_VAR]}` | Tableau JSON d'une paire JWK ES256 (P-256) + JWK symétrique HS256 optionnel |
| `${jwks:KEYS_VAR}` | JWKS de vérification (`{"keys": [...]}`) dépourvu des composants privés |
| `${jwt_es256:KEYS_VAR:role[:issuer]}` | JWT ES256 signé avec la première clé ES256 dans `KEYS_VAR` |
| `${OTHER_VAR}` | Valeur d'une autre variable du modèle |
| `${domain}`, `${url}` | Domaine de l'application et `https://<domain>` |
| `${version}`, `${version_number}` | Référence sélectionnée et référence sans `source.version_prefix` |
| `${app_id}`, `${app_name}`, `${folder}` | Identifiants de l'application |

Les variables prennent également en charge `initial_only = true` (figée après le premier déploiement), `min_version` (définie uniquement à partir d'une version upstream spécifique), `permission` (permission d'équipe supplémentaire requise pour la définir) et `[variables.<NAME>.on_rotate]` (étape SQL post-rotation facultative).

## Overlays, réécritures et sécurité

- **Overlays Compose :** Placez `overlay.yml` dans le dossier du modèle pour fusionner en profondeur des surcharges sur un fichier compose upstream (`null` supprime des clés telles que les services `traefik` upstream). Les overlays conditionnés à une version peuvent être déclarés avec `[[overlays]]` et `min_version`.
- **Ports publiés (`[[ports]]`) :** Ports hôtes opt-in que les propriétaires peuvent activer sous **Paramètres → Ports publiés**.
- **Configuration de sauvegarde (`[backup]`) :** Prend en charge `paths` (montages bind), `volumes` (volumes nommés), `stop` (`true`, `false` ou liste de services), `reset`/`reset_volumes`, `[backup.database]` (`postgres`, `mysql`, `mariadb`, `sqlite` ou stratégie de plugin fournisseur) et `[[backup.hooks]]` (commandes `pre`/`post`).
- **Liste d'autorisation de sécurité (`[security]`) :** Tout est refusé par défaut. Si un modèle nécessite des privilèges supplémentaires (`cap_add`, `host_paths`, `external`, etc.), vous devez les déclarer dans `[security]` avec un champ `reason` obligatoire affiché aux utilisateurs dans le marketplace et l'assistant de déploiement.
- **Localisation :** Rédigez les textes des modèles en anglais simple sans caractères `{` ni `}` ; `bun run i18n:extract` collecte automatiquement les chaînes des modèles dans les catalogues Lingui via `scripts/lingui/template-extractor.ts`.

## Tester les modèles

Chaque modèle nécessite une fixture de test hors ligne sous `src/server/services/templates/__fixtures__/templates/<id>/` (`meta.json` plus `upstream/` ou `spec.json`). Exécutez `bun run test` pour lancer `shipped-templates.test.ts`, qui génère chaque modèle, valide toutes les routes/variables/volumes/politiques et vérifie les snapshots.
