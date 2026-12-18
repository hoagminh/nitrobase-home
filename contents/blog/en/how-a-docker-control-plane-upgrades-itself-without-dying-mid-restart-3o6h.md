---
title: "How a Docker Control Plane Upgrades Itself Without Dying Mid-Restart"
description: "If you build a self-hosted control plane that runs inside Docker, users will eventually ask for a..."
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fepqaitinzihiuc2flqip.png"
featured: false
draft: false
---

If you build a self-hosted control plane that runs inside Docker, users will eventually ask for a one-click "Upgrade Panel" button.

The naive implementation looks tempting: run `docker compose pull && docker compose up -d panel` from inside the panel container.

The moment Docker stops the old `panel` container to recreate it on the new image, **the process running the upgrade is killed mid-flight.** Nobody is left alive to check whether the new version actually boots, nobody can roll back if a migration fails, and the upgrade job in your database is frozen in `running` forever.

This is the bootstrap paradox behind **control-plane self-upgrades** in Nitrobase (`services/upgrade/state-machine.ts` and `services/upgrade/updater-script.ts`).

Nitrobase has only recently launched and is still in **Beta**. Rather than bolting on a separate always-on daemon just to update the panel, Nitrobase splits the upgrade lifecycle cleanly across two processes: the panel itself does every reversible preparation step, then hands off the destructive container swap to a short-lived, detached **updater container** that outlives the restart.

## 1. Split the state machine across the restart boundary

The upgrade is modeled as a strict finite state machine with ten phases and an explicit allowed-transition table (`transitions` in `state-machine.ts`):

```text
Panel owns:    preflight -> backup -> pull -> handoff
                                                 |
                                                 v  (detached docker run -d)
Updater owns:                             switching -> health -> succeeded
                                               |          |
                                               +----------+--> rolling_back -> rolled_back | failed
```

Separating ownership along the `handoff` line buys two major guarantees:

1. **Nothing changes before `handoff`.** If `preflight`, database `backup`, or `docker pull` fails, the upgrade terminates cleanly inside the panel before `.env` or any running container is touched.
2. **Every transition is forward-only.** The updater prints structured markers (`@@nitrobase-upgrade <phase>`) to stdout. When whichever panel survives replays the log (`replayPhases`), out-of-order or duplicate markers are ignoredâ€”a marker can never move the upgrade backward or past a terminal phase (`succeeded`, `rolled_back`, `failed`).

## 2. Hand off to a detached updater containerâ€”with zero shell interpolation

When the panel reaches `handoff`, it first runs `updaterClearCommand` to make sure no previous updater container is still running (refusing if one is active, removing a finished one otherwise).

Then it launches a detached helper container (`updaterRunCommand`) with:

- The host Docker socket mounted (`-v /var/run/docker.sock:/var/run/docker.sock`)
- The panel's install directory mounted at the exact same host path (`-v <dir>:<dir> -w <dir>`) so Compose relative paths resolve identically
- Two container labels: `upgrade=<deploymentId>` and `instance=<instanceId>`
- **Zero string interpolation into the shell script:** `UPDATER_SCRIPT` is a static, constant shell script. Every validated parameter (`SB_TARGET`, `SB_PREVIOUS`, `SB_DIR`, `SB_PROJECT`, `SB_SERVICE`, `SB_CONTAINER`, `COMPOSE_FILE`) is passed strictly as `-e KEY=VAL` environment variables after regex validation (`IMAGE_TAG`, `SAFE_NAME`, `HOST_PATH`).

One subtle Docker detail: at launch time, the panel knows its own container *ID*, but `docker compose up -d` recreates the panel with a **new container ID** under the same container *name*. So `updaterRunCommand` passes `SB_CONTAINER=<containerName>` so the updater can keep inspecting the recreated container after the swap.

## 3. Atomic `.env` edits, `--pull never`, and offline rollback

Inside `UPDATER_SCRIPT`, every step is designed to fail safely even if the registry or network disappears mid-upgrade:

1. **Precondition refusal (`exit 2`):** Before mutating anything, the updater verifies `.env` exists and `docker image inspect "$SB_IMAGE_REPO:$SB_TARGET"` succeeds locally. If not, it exits with `UPDATER_EXIT.refused (2)`â€”nothing was touched.
2. **Atomic `.env` rewrite:** It copies `.env` to `.env.before-upgrade` (`cp -p`), edits a temporary `.env.upgrade-tmp`, sets `chmod 600`, and atomically replaces `.env` with `mv -f`.
3. **Offline switch (`--pull never`):** It runs:
   ```sh
   docker compose --project-directory "$SB_DIR" --project-name "$SB_PROJECT" \
     up -d --no-deps --pull never "$SB_SERVICE"
   ```
   Using `--no-deps` avoids bouncing unrelated services, and `--pull never` guarantees neither the upgrade nor a subsequent rollback ever blocks on an external registry.
4. **Image + health verification:** `wait_healthy` polls `docker inspect` until **both** `{{.Config.Image}}` equals `$SB_IMAGE_REPO:$SB_TARGET` **and** `State.Status/Health` equals `running/healthy` (giving entrypoint database migrations time to complete).
5. **Automatic rollback:** If `compose up` fails or the health check times out, the updater dumps the tail of `docker logs` from the failing panel container, rewrites `.env` back to `SB_PREVIOUS`, runs `compose up -d --no-deps --pull never`, and waits for the old container to report `running/healthy` again.

## 4. How the *new* (or *restored*) panel adopts the finished upgrade

Notice that `updaterRunCommand` deliberately omits `--rm`.

When the updater finishes, its stopped container stays behind long enough for whichever panel is now aliveâ€”the new version on success, the restored version on rollback, or the original version if `handoff` refusedâ€”to inspect it via `updaterStateCommand` (`docker inspect` status, exit code, and `upgrade` label):

| Updater exit code | Last replayed phase | Mapped outcome (`outcomeOfUpdater`) | Meaning |
|---|---|---|---|
| `0` | `succeeded` | `succeeded` | New panel image is running and healthy |
| `10` | `rolled_back` | `rolled_back` | Switch or health check failed; previous image is healthy again |
| `2` | not `switching` | `rolled_back` | Precondition refused before anything changed; old version still runs |
| `11` (or other) | any | `failed` | Rollback failed or unexpected crash; `.env.before-upgrade` remains on disk for manual recovery |

The surviving panel replays the `@@nitrobase-upgrade <phase>` markers from `docker logs`, appends the full updater output to the deployment job, finalizes the job status, and removes the stopped updater container.

## What this design does not magically solve

An automated container rollback restores the previous image and `.env`, **not** a destructive database schema migration. If a new release drops a column or alters a table in a way the previous binary cannot read, rolling back the image alone is not enoughâ€”which is why `backup` runs as a mandatory phase *before* `pull` and `handoff`, so the operator still has a pre-upgrade snapshot on disk.

## My checklist for self-upgrading a Dockerized service

- Never run `docker compose up` on your own container from inside the same process
- Keep all reversible steps (`preflight`, `backup`, `pull`) in the main app; hand off only the swap + health check + rollback to a detached helper container
- Pass parameters to the updater via validated environment variables, not shell string interpolation
- Use `--pull never` for both switch and rollback so recovery never depends on registry uptime
- Keep the exited updater container (no `--rm`) with structured phase markers and distinct exit codes so the newly booted app can adopt its logs and final status

Self-upgrading stops being scary the moment the process doing the swap is no longer the process being replaced.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
