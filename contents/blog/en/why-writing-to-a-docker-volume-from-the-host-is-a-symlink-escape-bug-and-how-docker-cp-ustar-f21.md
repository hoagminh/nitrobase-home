---
title: "Why Writing to a Docker Volume From the Host Is a Symlink Escape Bug (and How docker cp + ustar Fixes It)"
description: "Suppose you are building an Edge Functions editor for self-hosted Supabase. The functions container..."
publishedAt: "2026-12-10"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "supabase"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F4r9u21tbtq5w0cqht0va.png"
featured: false
draft: false
---

Suppose you are building an Edge Functions editor for self-hosted Supabase. The functions container mounts `/srv/app/volumes/functions` at `/home/deno/functions`.

The simplest way to deploy a function from your control plane is to SSH into the host and write the files straight into `/srv/app/volumes/functions/hello/index.ts`.

That single shortcut is a classic **container-to-host symlink escape**:

1. Because the container owns `/home/deno/functions`, code running inside the container can replace `hello` with a symlink pointing to `/etc/cron.d`â€”or replace `hello/index.ts` with a symlink pointing to `/root/.ssh/authorized_keys`.
2. Inside the container, that symlink points nowhere dangerous.
3. The next time your host-side control plane writes files into `/srv/app/volumes/functions/hello/index.ts` as `root`, **the host kernel follows the container-planted symlink on the host filesystem.**

In **Nitrobase** (`src/server/services/supabase/edge-functions.ts`), every read, write, rename, and delete of Edge Function files goes **through the container** (`docker cp` of a tar on `stdin` and `docker exec` for `rm`/`mv`), never through the host volume path.

Here is how the pattern works end to end.

## 1. Stream a deterministic `ustar` tar over `stdin` into `docker cp -`

Instead of touching host paths or juggling shell-escaped heredocs for binary files (Wasm, images, fonts), `buildTar()` builds a minimal POSIX `ustar` archive directly in memory:

- **Regular files (`type '0'`) and directories (`type '5'`) only**â€”never symlinks, device nodes, or FIFOs.
- **Strict pre-flight path validation (`assertFunctionFiles`):** Every segment must match `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/` (no dotfiles, no `..`, normalized POSIX path), total file count and byte size are capped, and file-vs-directory collisions (like uploading both `utils` and `utils/hash.ts`) are rejected up front.
- **Deterministic output:** Directories are emitted first in sorted order, followed by sorted files, splitting long paths across ustar's `prefix` (155 bytes) and `name` (100 bytes) header fields.

That tar buffer is piped straight into `docker cp - <container>:<dir>` over SSH `stdin`. Any symlink inside the container resolves only inside the container's own mount namespaceâ€”never the host's.

## 2. Stage into a hidden directory, then swap atomically inside the container

Extracting directly over a live function folder leaves half-written files on disk if the upload fails mid-streamâ€”and can follow an existing symlinked target folder.

`deployFunctionScript()` extracts the tar under a hidden staging folder (`.nitrobase-staging-<id>`) and swaps it inside the container:

```sh
set -e
[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" = true ] || {
  echo "Container is not running" >&2
  exit 96
}
docker cp - "$container:$dir"
docker exec "$container" sh -c 'cd "$1" && rm -rf -- "$2" && mv -T -- "$3" "$2"' \
  sh "$dir" "$name" "$staging"
```

Three small POSIX details do heavy lifting here:

- **Hidden staging directories stay invisible to listings:** `eachFolderScript()` loops `for d in ./*/;` (which skips dotfiles like `.nitrobase-staging-*`) and skips symlinks explicitly with `[ -d "$n" ] && [ ! -L "$n" ]`.
- **`rm -rf -- "$2"` unlinks a planted symlink itself:** If the container replaced `$name` with a symlink, `rm -rf` removes the symlink entry without following it to delete its target.
- **`mv -T -- "$3" "$2"` prevents accidental nesting:** Without `-T` (`--no-target-directory`), if `$2` somehow still existed as a directory, `mv` would move the staging folder *inside* `$2/$staging` instead of replacing `$2`.

## 3. Defensive tar reads (`docker cp <c>:<dir>/. -`)

Reading function source back into the editor uses the same daemon boundary:

```sh
docker cp "$container:$dir/$folder/." - | base64
```

On the control plane, `parseTarBytes()` parses the stream defensively:

- Honors PAX (`x`) and GNU (`L`) long-name headers while stripping leading `./`.
- **Silently skips symlinks, devices, FIFOs, and any unsafe path** (recording them in `skipped[]` instead of reading them).
- Enforces `maxFiles` and `maxBytes` caps (`FUNCTION_SOURCE_LIMITS`) before allocating unbounded buffers.

And when listing folders inside minimal containers (Alpine/BusyBox vs Debian/Ubuntu), `eachFolderScript()` avoids GNU-only `find -printf` by probing `stat -c %Y "$n" 2>/dev/null || stat -f %m "$n" 2>/dev/null`.

## My checklist for reading/writing files inside a container volume

- Never read or write inside a container-owned bind mount directly from the host as `root`â€”a container-planted symlink turns that into a host escape
- Stream writes as a `ustar` tar over `stdin` to `docker cp - <container>:<dir>` (and reads via `docker cp <container>:<path>/. -`)
- Reject symlinks, dotfiles, `..`, and file/directory path collisions before building or accepting a tar archive
- Extract into a hidden staging directory, then `rm -rf -- "$target" && mv -T -- "$staging" "$target"` inside the container
- Skip symlinks (`[ ! -L "$n" ]`) and dotfiles when enumerating folders inside the container

The rule is simple: if an untrusted or semi-trusted container can write to a directory, let the container's own namespace resolve every path inside itâ€”never the host kernel.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
