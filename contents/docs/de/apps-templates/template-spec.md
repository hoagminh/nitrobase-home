---
title: "Vorlagenspezifikation (template.toml)"
description: "Referenz für das Erstellen von Marketplace-Vorlagen mit template.toml, Compose-Overlays, Variablenausdrücken und Backup-Strategien."
---

Jede Marketplace-Vorlage liegt in einem eigenen Ordner unter `templates/<id>/` (`<id>` entspricht `^[a-z0-9-]+$`). Das Hinzufügen einer Vorlage erfordert nur das Hinzufügen ihres Ordners und einer Offline-Test-Fixture – Änderungen am Anwendungscode sind nicht nötig.

```text
templates/<id>/
  template.toml        # Erforderlich: Metadaten, Versionsquelle, Variablen, Domains, Health, Backup, Sicherheit
  docker-compose.yml   # Optional: wird verwendet, wenn source.path nicht gesetzt ist
  overlay.yml          # Optional: wird per Deep-Merge auf die Compose-Datei angewendet, bevor Nitrobase sie transformiert
  logo.svg             # Optional: Marketplace-Icon
```

## Beispiel `template.toml`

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

## Variablenausdrücke

Werte in `[variables.<NAME>]` unterstützen `${...}`-Ausdrücke (maskieren Sie ein literales `$` als `$$`). Variablen werden in Abhängigkeitsreihenfolge aufgelöst und frühere Werte bleiben bei einer erneuten Bereitstellung erhalten:

| Ausdruck | Ergebnis |
| :--- | :--- |
| `${password:N}` | `N` zufällige alphanumerische Zeichen |
| `${base64:N}` / `${hex:N}` | `N` zufällige Bytes, kodiert als Base64 oder Hex (`2N` Zeichen) |
| `${uuid}` | Zufällige UUID |
| `${jwt:SECRET_VAR:role[:issuer]}` | HS256-JWT (`exp: +10y`), signiert mit `SECRET_VAR` |
| `${bcrypt:VAR[:cost]}` | bcrypt-Hash von `VAR` (Standard-Cost `10`), wird neu generiert, wenn sich `VAR` ändert |
| `${opaque_key:PREFIX:NAMESPACE}` | Opaker Schlüssel mit Prüfsumme (verwendet für Supabase-Schlüssel `sb_publishable_` / `sb_secret_`) |
| `${signing_keys:es256[:SECRET_VAR]}` | JSON-Array aus ES256-(P-256)-JWK-Paar + optionalem symmetrischem HS256-JWK |
| `${jwks:KEYS_VAR}` | Verifizierungs-JWKS (`{"keys": [...]}`) ohne private Komponenten |
| `${jwt_es256:KEYS_VAR:role[:issuer]}` | ES256-JWT, signiert mit dem ersten ES256-Schlüssel in `KEYS_VAR` |
| `${OTHER_VAR}` | Wert einer anderen Vorlagenvariable |
| `${domain}`, `${url}` | App-Domain und `https://<domain>` |
| `${version}`, `${version_number}` | Ausgewählte Ref und Ref ohne `source.version_prefix` |
| `${app_id}`, `${app_name}`, `${folder}` | App-Bezeichner |

Variablen unterstützen außerdem `initial_only = true` (nach der ersten Bereitstellung eingefroren), `min_version` (erst ab einem bestimmten Upstream-Release definiert), `permission` (zusätzliche Teamberechtigung zum Setzen erforderlich) und `[variables.<NAME>.on_rotate]` (optionaler SQL-Schritt nach der Rotation).

## Overlays, Rewrites & Sicherheit

- **Compose-Overlays:** Legen Sie `overlay.yml` im Vorlagenordner ab, um Überschreibungen per Deep-Merge auf eine Upstream-Compose-Datei anzuwenden (`null` entfernt Schlüssel wie z. B. Upstream-`traefik`-Dienste). Versionsabhängige Overlays können mit `[[overlays]]` und `min_version` deklariert werden.
- **Veröffentlichte Ports (`[[ports]]`):** Opt-in-Host-Ports, die Eigentümer unter **Einstellungen → Veröffentlichte Ports** aktivieren können.
- **Backup-Konfiguration (`[backup]`):** Unterstützt Bind-`paths`, benannte `volumes`, `stop` (`true`, `false` oder eine Liste von Diensten), `reset`/`reset_volumes`, `[backup.database]` (`postgres`, `mysql`, `mariadb`, `sqlite` oder eine Provider-Plugin-Strategie) sowie `[[backup.hooks]]` (`pre`/`post`-Befehle).
- **Sicherheits-Allowlist (`[security]`):** Alles ist standardmäßig verweigert. Wenn eine Vorlage zusätzliche Berechtigungen benötigt (`cap_add`, `host_paths`, `external` usw.), müssen Sie diese in `[security]` zusammen mit einer erforderlichen `reason`-Angabe deklarieren, die Nutzern im Marketplace und im Bereitstellungsassistenten angezeigt wird.
- **Lokalisierung:** Schreiben Sie Vorlagentexte in einfachem Englisch ohne `{`- oder `}`-Zeichen; `bun run i18n:extract` sammelt Vorlagen-Strings automatisch über `scripts/lingui/template-extractor.ts` in Lingui-Kataloge ein.

## Vorlagen testen

Jede Vorlage benötigt eine Offline-Test-Fixture unter `src/server/services/templates/__fixtures__/templates/<id>/` (`meta.json` plus `upstream/` oder `spec.json`). Führen Sie `bun run test` aus, um `shipped-templates.test.ts` zu starten, das jede Vorlage rendert, alle Routen/Variablen/Volumes/Richtlinien validiert und Snapshots überprüft.
