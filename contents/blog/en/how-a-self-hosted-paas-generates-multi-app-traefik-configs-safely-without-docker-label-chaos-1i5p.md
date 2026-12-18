---
title: "How a Self-Hosted PaaS Generates Multi-App Traefik Configs Safely Without Docker Label Chaos"
description: "Most single-server Docker setups configure Traefik with container labels inside docker-compose.yml...."
publishedAt: "2026-12-12"
author: "nitrobase"
category: "engineering"
tags:
  - "traefik"
  - "docker"
  - "devops"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F3wsnyap1eth18ye2c7qm.png"
featured: false
draft: false
---

Most single-server Docker setups configure Traefik with container labels inside `docker-compose.yml`. That works for two or three personal apps.

Once you build a multi-app self-hosted PaaS, container labels become a liability:

- A user-supplied Compose file can declare labels that collide withâ€”or hijackâ€”another app's router or middleware names.
- Adding a domain, toggling HTTPS, or moving a hostname behind a Cloudflare Tunnel forces you to recreate running application containers just to change a label.
- Subtle edge casesâ€”like redirecting `/` without breaking `POST /` APIs, or failing closed when Basic Auth credentials are missingâ€”are painful to express cleanly in flat label strings.

In **Nitrobase**, Traefik routing is never driven by user container labels. Instead, every app gets its own generated **file-provider YAML** (`app-<appKey>.yml`), built by a pure, unit-tested TypeScript pipeline across `src/server/services/templates/route-auth.ts` and `src/server/services/templates/traefik-dynamic.ts`.

Here is how the pipeline transforms a template manifest and an app's domains into isolated Traefik routing config.

## The 4-stage routing pipeline

```text
App domains + template.toml manifest
        |
        v
1. withPathRoutes() + withRootRedirects()   (expand sub-path routes & GET / redirects)
        |
        v
2. withRouteAuth()                          (fail-closed bcrypt Basic Auth per service)
        |
        v
3. servedThroughTunnel()                    (move tunnel hosts off public :80 -> `tunnel`)
        |
        v
4. generateTraefikDynamic()                 (validate & emit isolated `app-<key>.yml`)
```

Each stage is a pure transformation on `RouteInput[]`, making every edge case testable without booting Traefik.

## Stage 1: Expanding path routes and `GET`-only root redirects (`route-auth.ts`)

Many self-hosted stacks serve multiple internal services behind one domainâ€”for example, a main app on `/` and an admin console or API on `/api` or `/studio`.

`withPathRoutes()` reads `[[domains]].paths` from the template manifest and expands each primary route into additional `RouteInput` entries sharing the same `host` and `https` setting, targeting each sub-path's `service` and `port` via `Host(\`...\`) && PathPrefix(\`...\`)`.

Before expanding sub-paths, `withRootRedirects()` attaches any template `root_redirect` (for example, redirecting `/` to `/console`). Inside `generateTraefikDynamic()`, that redirect router carries a critical constraint:

```yaml
rule: "Host(`storage.example.com`) && Path(`/`) && Method(`GET`)"
```

Why `Method('GET')` with `permanent: false`? Because APIs hosted on the same domainâ€”such as S3 STSâ€”send `POST /` requests directly to the root path. Redirecting every method on `/` breaks API clients; restricting the redirect to `GET` sends browsers to the console while leaving `POST /` API calls untouched.

## Stage 2: Fail-closed Basic Auth and `removeHeader: true`

Templates can mark specific services as protected by HTTP Basic Auth (`domain.basic_auth`), referencing the app's env variables for username and password.

`withRouteAuth()` enforces three strict rules:

1. **Fail closed (`ROUTE_AUTH_MISSING`):** If a service requires Basic Auth in the manifest and either the username or password variable is missing, the pipeline throws an error instead of ever routing the service unprotected.
2. **Low-cost bcrypt (`bcryptHasher`):** Traefik verifies the bcrypt hash on every incoming HTTP request, so the cost factor is deliberately kept low to avoid turning Basic Auth into a CPU bottleneck.
3. **Strip credentials upstream (`removeHeader: true`):** In `generateTraefikDynamic()`, every `basicAuth` middleware validates `HTPASSWD_LINE` (`$2a$`/`$2b$`/`$2y$` bcrypt format) and sets `removeHeader: true` so the proxy's Basic Auth header is never leaked down to the upstream container (where it could conflict with the app's own `Authorization` header).

## Stage 3: Keeping Cloudflare Tunnel hosts off public `:80` (`servedThroughTunnel`)

A common reverse-proxy mistake with Cloudflare Tunnels is pointing `cloudflared` at Traefik's public `web` (`:80`) entrypoint and serving the hostname there.

That creates two bugs at once:

- Anyone who discovers your VPS's real IP address can send `Host: app.example.com` directly to `:80` and **bypass Cloudflare Access and WAF completely**.
- If HTTPS redirect is still attached to `web`, Cloudflare's plain-HTTP tunnel request hits `:80` and gets bounced into an infinite redirect loop.

`servedThroughTunnel()` marks every tunnel host with `{ https: false, tunnel: true }`. In `generateTraefikDynamic()`, tunnel routes bind exclusively to Traefik's **unpublished internal `tunnel` entrypoint**â€”never `web`, with no ACME `certResolver` and no HTTPS redirect middleware.

## Stage 4: Isolated per-app YAML (`app-<appKey>.yml`)

Finally, `generateTraefikDynamic()` turns the validated route list into one self-contained file per app (`traefikAppFileName(traefikAppKey(appId))` -> `app-<12-char-id>.yml`):

- **Zero cross-app collisions:** Every router, service, and middleware name is prefixed with `app-<appKey>-` (`app-a1b2c3d4e5f6-0`, `app-a1b2c3d4e5f6-0-auth`, `app-a1b2c3d4e5f6-https-redirect`).
- **Pre-write validation:** Hostnames (`assertHostname`), container lookup (`ROUTE_SERVICE_UNKNOWN`), ports (`1..65535`), path prefixes (`/^\/[A-Za-z0-9._~\-/]*$/`), and duplicate `host + pathPrefix` identities (`ROUTE_DUPLICATE`) are all checked before a single byte of YAML is written.
- **Container-name upstreams:** Each service points directly to `http://<container>:<port>` on the shared proxy network, so changing domains, enabling Basic Auth, or switching to a Cloudflare Tunnel only rewrites `app-<appKey>.yml`â€”Traefik hot-reloads it with zero container restarts.

## My checklist for multi-app Traefik file-provider routing

- [ ] Generate one isolated dynamic YAML file per app (`app-<key>.yml`) with namespaced router/service/middleware IDs instead of trusting user container labels
- [ ] Restrict root redirects to `Path('/') && Method('GET')` so `POST /` API endpoints (like S3 STS) keep working
- [ ] Fail closed when a protected service is missing Basic Auth credentials, and set `removeHeader: true` on `basicAuth` middlewares
- [ ] Route Cloudflare Tunnel hostnames only on an unpublished internal entrypointâ€”never on public `:80`â€”to prevent WAF bypass and redirect loops
- [ ] Model route generation as pure functions (`RouteInput[] -> YAML`) so every security invariant is covered by fast unit tests

Moving Traefik routing out of Docker labels into a pure, per-app file-provider pipeline turns reverse-proxy configuration from fragile string templating into deterministic, testable infrastructure code.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
