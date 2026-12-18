---
title: "Agentless VPS Monitoring in One SSH Command (and 5 Linux /proc Traps)"
description: "When you monitor remote VPSs over SSH without installing a custom agent daemon, the first version..."
publishedAt: "2026-12-07"
author: "nitrobase"
category: "engineering"
tags:
  - "linux"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Foi6w6yx2omu6grhd4sf9.png"
featured: false
draft: false
---

When you monitor remote VPSs over SSH without installing a custom agent daemon, the first version almost always looks like a loop of shell commands: one SSH call for `top`, one for `free`, one for `df`, one for `docker ps`, one for `docker stats`.

That works on one idle server. Across a fleet of servers on a tight polling interval, opening 6 to 8 SSH exec channels per tick adds latency, burns CPU on both sides, and turns partial failures into messy timeout handling.

In **Nitrobase** (`src/server/services/monitoring/commands.ts` and `parsers.ts`), every monitoring tick runs **one single SSH command per server**â€”collecting `/proc` stats, disk usage, container health, OOM flags, proxy-network state, and live container usage in one round-trip, without ever installing an agent or pulling container secrets over the wire.

Here is how the single-command multiplexer works, and five subtle Linux and Docker traps that will silently corrupt your numbers if you parse them naively.

## 1. Multiplexing collectors into one SSH round-trip

`combineCollectorCommands()` wraps each collector in its own isolated subshell preceded by a structured delimiter (`@@nitrobase-collector <id>`):

```sh
printf '\n@@nitrobase-collector %s\n' server
(
  printf '\n@@nitrobase-section %s\n' stat; head -n 1 /proc/stat
  printf '\n@@nitrobase-section %s\n' loadavg; cat /proc/loadavg
  printf '\n@@nitrobase-section %s\n' meminfo; cat /proc/meminfo
  printf '\n@@nitrobase-section %s\n' netdev; cat /proc/net/dev
  printf '\n@@nitrobase-section %s\n' uptime; cat /proc/uptime
  printf '\n@@nitrobase-section %s\n' df; df -kPT
) 2>/dev/null

printf '\n@@nitrobase-collector %s\n' containers
(
  command -v docker >/dev/null 2>&1 || exit 0
  ids=$(docker ps -aq --no-trunc)
  [ -n "$ids" ] || exit 0
  printf '\n@@nitrobase-section %s\n' inspect; docker inspect --format '...' $ids
  printf '\n@@nitrobase-section %s\n' stats; docker stats --no-stream --no-trunc --format '{{json .}}'
) 2>/dev/null
```

Two small details make this resilient in production:

- **Subshell isolation `( ... ) 2>/dev/null`:** If Docker is not installed yet on a fresh VPS (`command -v docker || exit 0`), or there are zero containers (`[ -n "$ids" ] || exit 0`), only that subshell exitsâ€”the host `/proc` metrics still arrive intact in the same SSH response.
- **Two-level marker parsing (`splitCollectorOutput` + `splitSections`):** Every parser is pure and defensiveâ€”unknown lines are skipped and missing fields become `null` instead of throwing and dropping the entire tick.

## 2. Five Linux `/proc`, `df`, and Docker traps that bite naive parsers

Reading `/proc` directly is far cleaner than scraping locale-dependent `top` or `free` output, but raw kernel counters have sharp edges:

### Trap 1: Double-counting `guest` CPU jiffies in `/proc/stat`

The first `cpu ` line of `/proc/stat` has up to 10 numeric fields:

```text
user  nice  system  idle  iowait  irq  softirq  steal  [guest  guest_nice]
```

If you sum all 10 fields for `total`, your CPU percentage is wrong on virtualized hostsâ€”because Linux **already includes `guest` and `guest_nice` inside `user` and `nice`**.

`parseCpuStat()` slices strictly to the first 8 columns (`fields.slice(0, 8)`) and computes `idle = fields[3] + (fields[4] ?? 0)` (`idle + iowait`). Between two ticks, `cpuPercent()` also guards against counter resets after a reboot (`if (total <= 0 || idle < 0) return null`).

### Trap 2: Using `MemFree` instead of `MemAvailable`

Linux aggressively uses free RAM for page cache and buffers. Computing `MemTotal - MemFree` makes a healthy server look like it is sitting at 95% RAM usage.

`parseMeminfo()` computes `MemTotal - MemAvailable` (matching modern `free`), falling back to `MemFree + Buffers + Cached` only if `MemAvailable` is absent on an older kernel.

### Trap 3: Double-counting Docker traffic in `/proc/net/dev`

Every packet entering a container crosses the host NIC (`eth0`/`ens3`) **and** a Docker bridge (`docker0`/`br-*`) **and** a `veth*` pair. Summing every interface in `/proc/net/dev` reports 2x to 3x the real server bandwidth.

`parseNetDev()` filters out `ignorePrefixes` (loopback `lo`, Docker bridges, and `veth*` interfaces) before summing `rx` (column 0) and `tx` (column 8), and `rate()` returns `null` if a counter wraps or resets (`delta < 0`).

### Trap 4: Bind-mount and overlay spam in `df`

On a Docker host, `df -kPT` returns pseudo filesystems (`tmpfs`, `overlay`, `squashfs`), container mounts, and the exact same root block device bind-mounted under multiple paths (like `/etc/hosts` or container volumes).

`parseDf()` drops pseudo filesystems and ignored mount prefixes (`isReportedMount()`), and deduplicates identical underlying filesystemsâ€”keeping only the **shortest mount path** (e.g. `/`) so one full disk does not fire five duplicate alerts.

### Trap 5: Leaking container secrets via `docker inspect`

Running plain `docker inspect $ids` returns the full JSON config of every containerâ€”including `.Config.Env` with every database password, API key, and JWT secret on the serverâ€”on every single monitoring tick.

Instead, `INSPECT_FORMAT` requests **only** tab-separated operational fields:

```text
{{.Name}}  <app-label>  <service-label>  {{.State.Status}}  {{.State.Health.Status}}
{{.RestartCount}}  <compose-project>  {{.State.OOMKilled}}  {{.State.ExitCode}}
```

Container environment variables and secrets never even leave the remote VPS during monitoring.

## My checklist for agentless SSH monitoring

- [ ] Batch all host and container collectors into one SSH command per server per tick using subshells `( ... )` and structured markers
- [ ] Slice `/proc/stat` to the first 8 columns so `guest` / `guest_nice` time is not double-counted
- [ ] Use `MemAvailable` (not `MemFree`) from `/proc/meminfo` and guard all counter deltas against negative wraps/reboots
- [ ] Exclude `lo`, Docker bridges, and `veth*` in `/proc/net/dev`, and deduplicate bind-mounted devices in `df -kPT` to their shortest mount path
- [ ] Use an explicit `docker inspect --format` allowlist so `.Config.Env` secrets never cross the monitoring wire

You do not need a heavy monitoring agent on every VPS just to get reliable CPU, memory, disk, network, and container healthâ€”you just need one well-structured SSH command and parsers that respect how Linux actually reports its counters.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
