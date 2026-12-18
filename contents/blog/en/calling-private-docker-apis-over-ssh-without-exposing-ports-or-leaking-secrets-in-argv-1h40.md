---
title: "Calling Private Docker APIs Over SSH Without Exposing Ports or Leaking Secrets in argv"
description: "Suppose your control plane manages a remote VPS over SSH and needs to call an HTTP endpoint inside a..."
publishedAt: "2026-12-09"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F379khyzkistufjum0yw0.png"
featured: false
draft: false
---

Suppose your control plane manages a remote VPS over SSH and needs to call an HTTP endpoint inside a running containerâ€”for example, invoking a Supabase Edge Function from a test console, running an RPC, or bootstrapping an import.

The two obvious approaches both have ugly downsides:

1. **Call the public URL:** Fails when the app has no public domain yet, sits behind Cloudflare Access/WAF, or routes through a firewall that blocks the panel's IP.
2. **Run `curl -H "Authorization: Bearer $SECRET" -d "$BODY" ...` over SSH:** Leaks every API key and payload into the remote host's process list (`ps aux` / `/proc/<pid>/cmdline`), invites shell-quoting bugs, and lets a huge response body blow up memory.

In **Nitrobase** (`src/server/services/gateway.ts`), server-side HTTP calls to an app's gateway never leave the managed host, never expose a public port, and never put a single header, token, or request body into `argv`.

Here is how the throwaway `curl -K -` pattern works.

## 1. Run a throwaway `curl` container on the private Docker network

Instead of publishing internal ports on `0.0.0.0`, `gatewayCommand()` launches an ephemeral container attached directly to the host's private proxy network:

```sh
docker run --rm -i \
  --network <proxy-network> \
  <curl-image> \
  -s -S -i --no-progress-meter \
  --max-time <seconds> \
  -w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n' \
  -K - \
  | head -c <maxResponseBytes + 1>
```

Because the container joins `<proxy-network>`, it reaches `http://<container>:<port><path>` directly over Docker DNSâ€”no TLS detour, no public port, and `--rm` cleans up the container the instant the request finishes.

## 2. Pass URL, headers, and body strictly over `stdin` (`-K -`)

The `-K -` flag tells `curl` to read its configuration file from `stdin` instead of command-line arguments.

`curlConfig()` builds that config purely in memory after strict validation:

```text
url = "http://app-kong:8000/functions/v1/hello?mode=test"
request = "POST"
header = "Authorization: Bearer eyJ..."
header = "Content-Type: application/json"
data-binary = "{\"name\":\"nitrobase\"}"
```

Every part is validated *before* it is serialized:

- **URL parts are never user-supplied hosts:** `gatewayUrl()` validates `container` against `/^[a-z0-9][a-z0-9_.-]*$/`, `port` in `1..65535`, `path` against `/^\/[A-Za-z0-9._~\-/]*$/` (explicitly rejecting `..`), and `query` separately against a percent-encoded allowlist.
- **Header & NUL-byte guards:** Header names must match `/^[A-Za-z0-9-]{1,64}$/`, header values cannot contain `\r` or `\n` (blocking CRLF injection), and `curlConfigString()` rejects `\0` NUL bytes while escaping `\`, `"`, `\n`, `\r`, `\t`, and `\v`.
- **Nothing sensitive in `ps`:** On the remote VPS, `ps aux` only sees `curl ... -K -`. Tokens, cookies, and JSON payloads travel only through the SSH stdin pipe.

## 3. Cap `stdout` with `head -c`â€”and put status + timing on `stderr`

A misbehaving internal endpoint can easily return a 200 MB JSON blob or an infinite stream. Piping `stdout` through `| head -c <maxResponseBytes + 1>` bounds memory and bandwidth cleanly (the `+ 1` byte lets `parseGatewayResponse()` detect `truncated = Buffer.byteLength(stdout, "utf8") > maxResponseBytes` accurately).

There is one catch: if you put `curl`'s `-w` write-out metadata on `stdout`, **`head -c` will chop it off whenever a response is truncated!**

By routing `-w` to `stderr` with a unique marker:

```text
-w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n'
```

`stdout` stays 100% pure HTTP response (`curl -i` headers + body), while `stderr` delivers the exact HTTP status code and total latency even when `stdout` is cut shortâ€”and `gatewayError()` strips the marker line if `curl` itself reports a transport error.

## 4. Don't forget `HTTP/1.1 100 Continue` blocks

When sending a `POST` body with `curl -i`, upstream gateways frequently emit an interim `1xx` header block before the real response:

```http
HTTP/1.1 100 Continue

HTTP/1.1 200 OK
Content-Type: application/json

{"ok":true}
```

A naive parser that splits on the first `\r\n\r\n` mistakes `100 Continue` for the final status and treats the real `200 OK` headers as the body. `parseGatewayResponse()` loops over leading `HTTP/x.y <status>` blocks until `status >= 200 || status < 100`, so interim `1xx` responses are skipped cleanly.

## My checklist for calling private Docker HTTP services over SSH

- Use a throwaway `docker run --rm -i --network <private-net>` container instead of exposing internal service ports
- Pass URL, method, headers, and `data-binary` via `curl -K -` on `stdin` so secrets never appear in `argv` or `ps`
- Validate container name, port, path (no `..`), query, header names/values (no `\r`/`\n`), and NUL bytes before writing the curl config
- Cap `stdout` with `head -c <max + 1>` and emit `-w '%{stderr}<marker>%{http_code} %{time_total}\n'` so truncation never loses status or timing
- Skip leading `1xx` (`100 Continue`) header blocks when parsing `curl -i` output

Running `curl -K -` inside an ephemeral container on the private network turns a messy, secret-leaking SSH one-liner into a bounded, auditable, zero-exposed-port internal gateway call.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
