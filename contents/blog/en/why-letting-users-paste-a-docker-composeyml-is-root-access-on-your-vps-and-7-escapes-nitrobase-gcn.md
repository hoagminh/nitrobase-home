---
title: "Why Letting Users Paste a docker-compose.yml Is Root Access on Your VPS (and 7 Escapes Nitrobase Blocks)"
description: "Every self-hosted PaaS eventually adds a \"paste your own docker-compose.yml\" wizardâ€”and with AI..."
publishedAt: "2026-12-17"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmffh0l0hkjvzldbj0s5e.png"
featured: false
draft: false
---

Every self-hosted PaaS eventually adds a "paste your own `docker-compose.yml`" wizardâ€”and with AI coding agents generating Compose files on the fly, more developers are deploying untrusted or semi-trusted Compose YAML onto shared VPS hosts than ever before.

The problem: **running `docker compose up` on unvalidated YAML is equivalent to handing out root on the host.**

Most naive validators reject `privileged: true` and `/var/run/docker.sock`, then call it a day. That leaves at least **seven** real escape hatches wide open.

In **Nitrobase**, untrusted and template Compose files go through [`src/server/services/templates/compose-policy.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/compose-policy.ts) and [`custom-compose.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/custom-compose.ts) in **two passes**: once on the transformed model (`raw`), and a second time on the output of `docker compose config` (`resolved`) right before `docker compose up`.

Here are the 7 subtle escapes that two-pass policy gate catches.

---

## 1. YAML `<<` merge keys and `${ENV}` smuggling

If you validate a Compose YAML file *before* Docker interpolates variables and expands YAML merge keys, an attacker can smuggle a forbidden setting right past your parser:

- Put `privileged: ${PRIV}` or `volumes: ["${HOST_DIR}:/mnt"]` in YAML, then define `PRIV=true` or `HOST_DIR=/var/run/docker.sock` in `.env`.
- Leave YAML merge keys (`<<`) in the tree that `docker compose` re-applies later.

Nitrobase parses YAML with `{ merge: true, maxAliasCount: 100 }`, explicitly rejects any remaining `<<` keys (`assertNoMergeKeys()`), forbids `${...}` interpolation on security-sensitive scalar fields (`scalar()` + `hasInterpolation()`), and re-runs `assertSafeCompose()` on `docker compose config` (`resolved`) so nothing can change between validation and execution.

---

## 2. Host bind mounts hidden inside `volumes.<name>.driver_opts.device`

Checking `services.*.volumes` for `/etc` or `/var/run/docker.sock` is not enough. Compose also lets a top-level named volume bind directly to an arbitrary host path via `driver_opts`:

```yaml
volumes:
  sneaky:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /etc/nitrobase
```

`assertSafeCompose()` inspects every top-level `volumes.<key>.driver_opts.device` path with the exact same host-path checks used for service bind mounts.

---

## 3. Mounting the app folder itself (or its parent) to steal secrets

Even if you restrict bind mounts to "paths inside the app directory," letting a container mount `appRoot` itselfâ€”or a parent directory like `/etc/nitrobase` or `/`â€”hands the container `.env`, `custom.env`, `database-links.env`, `docker-compose.yml`, and panel ownership markers.

Nitrobase enforces two strict path invariants in `compose-policy.ts`:

```ts
export const RESERVED_APP_ENTRIES = new Set([
  ".env",
  "custom.env",
  "database-links.env",
  "service-env",
  "docker-compose.yml",
  hiddenFileName("instance"),
  hiddenFileName("networks"),
]);
```

- `assertBindableInApp()` rejects mounting `appRoot` itself or any path whose first segment is in `RESERVED_APP_ENTRIES`.
- `assertNotAboveApp()` rejects `/` or any ancestor directory containing `appRoot`â€”**even if** a template allowlist tried to permit it.

---

## 4. `privileged: true` hidden inside `post_start` / `pre_stop` hooks

Modern Docker Compose supports lifecycle hooks (`post_start` and `pre_stop`) that carry their own `privileged` flagâ€”completely separate from `service.privileged`.

```ts
for (const hook of [...listOf(svc.post_start), ...listOf(svc.pre_stop)]) {
  if (isObj(hook) && isTruthy(hook.privileged)) {
    fail("COMPOSE_PRIVILEGED_HOOK", { service: name });
  }
}
```

Nitrobase also uses `isTruthy()` matching YAML 1.1 / Compose semantics (`yes`, `on`, `1`, `"true"`) rather than JavaScript `=== true`.

---

## 5. Build-time escapes: `build.ssh`, `build.entitlements`, `build.privileged`, and `additional_contexts`

A malicious Compose file does not even need a container to startâ€”it can escape during `docker compose build`:

- `build.ssh` forwards host SSH agent sockets into the build container.
- `build.entitlements` and `build.privileged` grant elevated BuildKit capabilities.
- `build.context: https://...` fetches remote build contexts.
- `build.dockerfile` or `build.additional_contexts` can point outside `appRoot` (for example, `../../etc`).

`checkBuild()` blocks `build.ssh`, `build.entitlements`, `build.privileged`, remote URL contexts, non-`default`/`none` `build.network`, and any `dockerfile` or `additional_contexts` path escaping `appRoot`.

---

## 6. Namespace and volume hijacking across sibling containers

Even without host mounts, Compose lets a service attach to another container's namespaces or volumes using `container:<name>`:

- `pid`, `ipc`, `uts`, `userns_mode`, `cgroup`, and `network_mode` are checked by `namespaceTarget()` so a service cannot join `host` or an external `container:<id>` outside its own app.
- `volumes_from` explicitly rejects `container:` references and any service name not declared inside the same Compose file.
- `extends.file` is denied so a Compose file cannot pull in arbitrary YAML files from the host filesystem.

---

## 7. Control-plane spoofing: reserved labels and shared networks

In a multi-app PaaS, Docker labels and networks *are* the control plane:

- **Label spoofing:** If an untrusted service sets the panel's `routed`, `app`, or `instance` ownership labels, monitoring or Traefik could route traffic to it or misattribute ownership. `assertSafeCompose()` rejects any reserved label prefix and verifies exact `app`, `instance`, and `routed` values on every service, plus strips reserved panel labels from top-level networks.
- **Network smuggling:** Shared proxy and database-link networks (`nitrobase_link_*`) are reserved and refused in Compose YAMLâ€”even if allowlisted. Nitrobase attaches containers to shared networks only *after* `up` via `docker network connect`, preventing Compose from registering spoofed service DNS aliases on shared networks.
- **Unrestricted `ports`:** Only ports explicitly approved in `publishedPorts` pass `checkPorts()` (with optional `127.0.0.1` loopback-only binding for SSH-tunneled access).

---

## Takeaway

Sandboxing user-supplied `docker-compose.yml` is a two-layer problem:

1. **Validate twice (`raw` + `docker compose config`):** Never trust pre-interpolation YAML alone.
2. **Deny by default across the entire Compose surface:** Cover `driver_opts.device`, ancestor paths above `appRoot`, lifecycle hooks (`post_start`/`pre_stop`), `build.*` fields, `container:` namespace/volume targets, and control-plane labels/networks.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
