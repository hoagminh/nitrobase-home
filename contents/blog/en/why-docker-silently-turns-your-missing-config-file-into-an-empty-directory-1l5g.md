---
title: "Why Docker Silently Turns Your Missing Config File Into an Empty Directory"
description: "Almost everyone who runs Docker Compose has been burned by this exact sequence at least..."
publishedAt: "2026-12-02"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "linux"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7jhj5tf8miffclirieby.png"
featured: false
draft: false
---

Almost everyone who runs Docker Compose has been burned by this exact sequence at least once:

```yaml
services:
  clickhouse:
    image: clickhouse/clickhouse-server:24
    volumes:
      - ./clickhouse-init.sh:/docker-entrypoint-initdb.d/init.sh
```

You forget to fetch or copy `clickhouse-init.sh` onto the VPS before running `docker compose up -d`.

Docker does **not** return a "file not found" error. Instead, it silently creates an **empty directory** on the host named `clickhouse-init.sh` and bind-mounts that directory into the container. The container immediately crash-loops with a cryptic error:

```text
/docker-entrypoint-initdb.d/init.sh: Is a directory
```

Even worse, once Docker creates that empty directory on disk, your *next* deploy trying to write the real `clickhouse-init.sh` file to that path fails tooâ€”until you explicitly remove the empty directory first.

We hit this exact failure on an upstream Appwrite 2.4.0 update (`./clickhouse-init.sh` was bind-mounted in upstream Compose, but missed by the template's file fetch list). Fixing it cleanly in **Nitrobase** turned into a small, surprisingly subtle bind-mount validation pipeline.

Nitrobase has only recently launched and is still in **Beta**. Its bind-source checker is not a full container runtime security sandbox; its goal is narrower: prevent Docker from silently turning missing config files into empty directories, block symlink path escapes inside app volumes, and self-heal stale empty directories without ever risking real data.

## 1. Classify every bind mount inside the app folder

Not every unwritten path in a `volumes:` list is a bug. A Compose file mixes config files (`./nginx.conf`, `./clickhouse-init.sh`) with runtime data folders (`./pb_data`, `./volumes/db/data`) that are *supposed* to start empty.

Nitrobase resolves every bind source inside the app directory (`templates/bind-sources.ts`) and classifies it into four buckets:

| Bind-source bucket | How Nitrobase identifies it | Behavior before & after `compose up` |
|---|---|---|
| **Rendered files (`required`)** | Files written directly by the deploy (`files`) | **Hard check:** must exist as a regular file (`[ -f ]`) before and after `up` (exits `97`: `BIND_FILE_MISSING_EXIT`) |
| **Declared runtime data** | Template `data_binds` and `[backup] paths` / `reset` | Left alone as app-managed directories (created with `mkdir -p` if missing) |
| **Missing upstream files** | Unwritten bind sources that exist as files in the upstream template repo | **Refused at render time** (`TEMPLATE_BIND_SOURCE_MISSING`) before touching SSH |
| **Other file-named paths (`named`)** | Unwritten, undeclared paths whose name looks like a file (`looksLikeFile`) | **Soft check:** never `mkdir`'d; prints a warning before `up`, then **fails after `up`** if Docker turned it into an empty directory |

Notice why the **upstream file check** (`assertBindSourcesFetched`) only triggers when `needsUpstreamListing` returns `true`: if every unwritten bind source is an extensionless folder like `volumes/db/data`, Nitrobase skips the extra upstream listing call completely. The moment one looks like a file, it verifies whether upstream actually ships a file at that path so a broken template manifest is rejected at render time instead of crashing on the user's VPS.

## 2. Why `.db` and `.sqlite` are deliberately *not* treated as config files

Guessing "is this path supposed to be a file?" by filename extension is easy to get wrong if you over-match (`config/bind-files.ts`):

- **Included (`BIND_FILE_EXTENSIONS` & `BIND_FILE_NAMES`):** Config formats (`conf`, `cfg`, `cnf`, `ini`, `toml`, `yml`, `yaml`, `json`, `xml`, `properties`, `env`, `exs`, `lua`, `tpl`), startup scripts (`sh`, `bash`, `js`, `mjs`, `cjs`, `ts`, `py`, `rb`, `php`, `sql`), TLS/keys (`pem`, `crt`, `cert`, `key`, `p12`, `pfx`), static docs (`html`, `txt`), and extensionless standard files (`Caddyfile`, `Dockerfile`, `htpasswd`, `.htpasswd`).
- **Deliberately excluded:** Runtime database and state extensions (`db`, `sqlite`, `sqlite3`, `rdb`, `aof`, `log`, `lock`, `pid`, `sock`, `bin`, `dat`).

Why exclude `.db` and `.sqlite`? Because applications frequently create those files themselves at runtimeâ€”and several Docker images actually expect a *folder* with a dotted name like `./data.db/`. Excluding runtime state extensions prevents false warnings and broken deploys while still catching every missing config or init script.

## 3. Two-pass symlink checks and `rmdir`-only self-healing

Validating bind mounts on the VPS introduces two extra edge cases (`apps/commands.ts`):

```text
1. emptyDirsAtFilesScript (before writing rendered files)
        â””â”€ If target file path is a real, non-symlink empty directory:
           rmdir -- "$p"   (NEVER rm -rf! Non-empty dirs stay intact and fail safely)
        v
2. Write rendered files to app folder
        v
3. bindSourcesCheckScript (before compose up)
        â”œâ”€ realpath -m == expected path? (if not -> exit 98: symlink escape!)
        â”œâ”€ required file -> must pass [ -f ] (else exit 97)
        â”œâ”€ named file    -> never mkdir; warn if missing or empty dir
        â”œâ”€ data dir      -> mkdir -p if missing
        â””â”€ realpath -e == expected path? (re-verify no symlink created/followed)
        v
4. docker compose up -d
        v
5. bindSourcesCheckScript (after compose up, after: true)
        â””â”€ Any `named` file that is now an empty dir (Docker created it!) -> exit 97
```

Look closely at two defensive details in that shell pipeline:

- **Defending against container-planted symlinks (`BIND_ESCAPE_EXIT = 98`):** Because a running container can write inside a bind-mounted directory, a compromised container could replace a path component with a symlink pointing outside the app folder (such as `/etc` or another app's `.env`). Checking `realpath -m` *before* touching the path and `realpath -e` *after* guarantees Nitrobase never follows a symlink outside `appRoot`.
- **Self-healing with `rmdir`, never `rm -rf` (`emptyDirsAtFilesScript`):** If an earlier broken deploy let Docker create an empty directory where `clickhouse-init.sh` belongs, Nitrobase removes it automatically before uploading the real fileâ€”using `rmdir` only after confirming `[ -d ] && [ ! -L ] && realpath -m == path`. If anything put real files inside that directory, `rmdir` refuses to delete it and the upload fails loudly instead of wiping data.

## What bind-source validation still cannot catch

Checking that a bind-mounted config file exists as a regular file confirms Docker will mount a file rather than an empty directory. It cannot validate the *syntax* inside `nginx.conf` or `clickhouse-config.xml`, nor can it inspect bind sources that resolve dynamically from shell variables (`$VAR`) before Compose expands them (though `resolvedBindSources` reads the expanded paths from `docker compose config --format json` before `up`).

## My checklist for bind-mounted files in Docker Compose

- Never run `mkdir -p` blindly on every bind mount pathâ€”you will turn missing config files into directories yourself
- Verify rendered config/script bind sources exist as regular files (`[ -f ]`) before `docker compose up`
- Exclude runtime state extensions (`.db`, `.sqlite`, `.sock`, `.pid`, `.log`) from "must be a file" heuristics
- Check `realpath` before and after creating/validating bind paths so container-writable volumes cannot plant symlinks outside the app directory
- Clean up stale empty directories from previous failed deploys with `rmdir` onlyâ€”never `rm -rf`
- Re-check file-named bind sources *after* `docker compose up` to catch any empty directory Docker silently created

Docker's auto-directory behavior is convenient for data volumes and silently destructive for config files. A few lines of classification and `realpath` + `rmdir` checks turn a cryptic `Is a directory` crash loop into a clear error before the container ever boots.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
