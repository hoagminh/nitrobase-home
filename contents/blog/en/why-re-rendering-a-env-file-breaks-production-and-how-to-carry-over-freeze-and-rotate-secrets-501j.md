---
title: "Why Re-Rendering a .env File Breaks Production (and How to Carry Over, Freeze, and Rotate Secrets Safely)"
description: "Generating a .env file on the first deploy of a Docker Compose stack is easy. You fill in the domain,..."
publishedAt: "2026-12-08"
author: "nitrobase"
category: "tutorial"
tags:
  - "devops"
  - "docker"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fm89nmtaljihazgkk0ym0.png"
featured: false
draft: false
---

Generating a `.env` file on the first deploy of a Docker Compose stack is easy. You fill in the domain, generate a few random passwords and JWT secrets, write `.env`, and run `docker compose up -d`.

The trouble starts on the **second** deployâ€”when the user changes the domain, updates the template, edits one variable in the UI, or clicks "Reset to default":

- If you re-render the template from scratch, you regenerate `POSTGRES_PASSWORD` or `JWT_SECRET` and immediately break the running database and every signed session.
- If you blindly freeze every variable after the first deploy, changing the domain leaves `SITE_URL`, `API_URL`, and `JWKS` pointing at stale values forever.
- If a user edits a masked `.env` file (`********`), one naive save can overwrite real secrets with literal asterisksâ€”or let a stale browser tab clobber a secret that was just rotated.

This is the state model behind **`src/server/services/apps/env-state.ts`** in **Nitrobase**. Instead of treating `.env` as a flat map of strings, Nitrobase separates every variable into distinct lifecycle rules so re-renders, domain changes, edits, resets, and rotations all behave predictably.

## 1. Carry over generated secretsâ€”recompute derived values

Template variables fall into two basic kinds: **random generators** and **deterministic derivations**.

In `env-state.ts`, `GENERATORS` lists every expression that produces non-reproducible output:

```ts
const GENERATORS = new Set([
  "password", "base64", "hex", "uuid", "jwt",
  "bcrypt", "opaque_key", "signing_keys", "jwt_es256",
]);
```

On every subsequent render, `carryOverValues()` keeps the previous stored value **only** when a variable is generated (or explicitly frozen). Everything elseâ€”like URLs built from `${domain}` or `${url}`, or `jwks`â€”is recomputed cleanly.

Two subtle details here prevent real bugs:

- **`jwks` is intentionally absent from `GENERATORS`:** Because a JWKS JSON document is deterministically derived from the carried-over `signing_keys` (`JWT_KEYS`), leaving it out of `GENERATORS` means it stays stable on normal deploys *and* updates automatically the moment `JWT_KEYS` is rotated.
- **Empty previous values are never carried over (`previous[name] !== ""`):** If an upstream template originally shipped an empty placeholder and a later template update switches that variable to a generator, an empty string is treated as unset so the new secret is generated on upgrade.

## 2. Freeze `initial_only` variables *after* the first `compose up`

Many Docker images (Postgres, Appwrite, Supabase) read certain environment variables **once** during data directory initialization and ignore them forever afterâ€”for example, an initial admin email derived from `${domain}` or an init-time password.

If the user later changes the app's domain and you recompute that `initial_only` variable in `.env`, the UI now displays an admin login that does not actually exist in the database.

Nitrobase tracks `initialised` (the list of `initial_only` variable names present when a deploy first reaches `compose up`):

- **Before the first `compose up` (`initialised === null`):** `frozenInitialValues()` returns an empty set, so the user can still edit or change domains freely before the app boots.
- **After the first `compose up`:** `keepFrozenValues()` refuses any direct edit, removal, or reset of a frozen `initial_only` variable (`ENV_INITIAL_ONLY`). Even if a parent variable changes and triggers a transitive drop, `keepFrozenValues()` restores the frozen value so `.env` always matches what the container initialized with.

## 3. Transitive rotation via reverse dependency graphs

Changing `JWT_SECRET` in a stack like Supabase is uselessâ€”or actively breaks authâ€”if `ANON_KEY` and `SERVICE_ROLE_KEY` keep their old signatures.

`dependentsOf()` parses every template expression (`referencedVariables()`), builds a reverse dependency graph, and walks it transitively with BFS:

```text
JWT_SECRET (rotated)
  â”œâ”€> ANON_KEY (dropped -> re-signed on next render)
  â””â”€> SERVICE_ROLE_KEY (dropped -> re-signed on next render)
```

`rotationDrops()` returns `[name, ...dependentsOf(definitions, [name])]` filtered to exclude frozen `initial_only` values. Those keys are dropped from the stored env so the very next render regenerates the rotated secret and re-derives every downstream token in one atomic pass.

## 4. Safe masked editing, delta saves, and non-destructive resets

Four guardrails protect users when editing `.env` from the UI or API:

| Operation | Function | Safety rule |
|---|---|---|
| **Bulk `.env` paste** | `applyEnvEdit()` | `********` (`SECRET_MASK`) keeps the stored secret; omitting a *template* variable keeps it (cannot delete required template keys); omitting a *custom* variable deletes it |
| **Structured UI editor** | `applyEnvChanges()` | Submits only `{ set, remove }` deltasâ€”untouched keys are never re-submitted, preventing a stale tab from overwriting a newly rotated secret; submitting `********` as a value throws `ENV_VALUE_MASKED` |
| **Reset to template default** | `applyEnvReset()` | Dropping an override on a *generated* variable keeps its current stored value (`keepStored`) instead of silently regenerating a new passwordâ€”explicit **Rotate** is the only path that replaces a secret |
| **Service-scoped secret env** | `editServiceEnv()` | Rejects any variable already defined in the service's Compose `environment:` block (`ENV_TEMPLATE_OWNED`), because Docker Compose `environment:` silently overrides `env_file` |

## My checklist for managing `.env` state across deploys

- Separate non-reproducible generators from deterministic derivations (`${domain}`, `jwks`) so re-renders keep secrets stable while recomputing derived config
- Track `initial_only` variables and freeze them *only* after the first real `compose up`, refusing edits that the running container would ignore
- Walk a reverse dependency graph on edits and rotations so downstream derived keys (like JWTs) re-sign automatically
- Submit `{ set, remove }` deltas from structured editors instead of full `.env` blobs, and never let "Reset override" silently rotate a live secret
- Reject `env_file` keys that collide with Compose `environment:` entries so users are never surprised by silent precedence overrides

A `.env` file is easy to write once. Treating it as a typed dependency graph with carry-over, freeze, and rotation rules is what keeps it safe to write the fiftieth time.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
