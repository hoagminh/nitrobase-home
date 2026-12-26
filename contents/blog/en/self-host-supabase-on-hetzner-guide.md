---
title: "Self-Host Supabase on Hetzner Cloud (2026 Guide): CAX vs. CPX, Cloudflare Tunnel & R2 Backups"
description: "A practical production guide to self-hosting Supabase on Hetzner Cloud with Nitrobase—covering CAX ARM64 vs. CPX x86 sizing, Hetzner Cloud Firewall, Cloudflare Tunnel routing with no public web ports, and off-site Cloudflare R2 backups with isolated Restore Drills."
publishedAt: "2026-12-26"
author: "nitrobase"
category: "tutorial"
tags:
  - "supabase"
  - "hetzner"
  - "self-hosting"
  - "cloudflare-tunnel"
  - "cloudflare-r2"
  - "vps"
coverImage: "/uploads/blog-self-host-supabase-hetzner-cover.jpg"
featured: true
draft: false
---

**TL;DR:** To self-host Supabase on Hetzner Cloud at a flat monthly rate, provision a CAX21 (4 vCPU ARM64, 8 GB RAM) in the EU or a CPX31 (4 vCPU AMD x86, 8 GB RAM) in EU/US/SG running Ubuntu 24.04 LTS. Block inbound ports `80` and `443` in Hetzner Cloud Firewall, deploy a pinned Supabase release (`v1.YY.MM`) via [Nitrobase](/docs/getting-started/quickstart-vps), route Studio and APIs through Cloudflare Tunnel (`Tunnel only` mode), and schedule off-site `.tar.zst` backups to Cloudflare R2 with automated Restore Drills.

Hetzner Cloud is a common pick for self-hosting Supabase because of its NVMe storage, low RAM cost, and 20 TB of bundled traffic on EU nodes. Cheap hardware is only the starting point, though. Running Supabase safely still requires strict SSH and firewall rules, generated cryptographic secrets, off-site backups, and a way to check that those backups actually restore.

## Choosing the Right Hetzner Server: CAX (ARM64) vs. CPX (x86_64)

*Pricing note: The figures below are illustrative ranges (excluding VAT). Always verify current regional pricing, availability, and bundled traffic allowances directly on [Hetzner Cloud](https://www.hetzner.com/cloud) before provisioning, as US and Singapore nodes typically cost more and include less bundled traffic than EU locations.*

As a reference estimate for a default configuration, a full Supabase stack typically uses around 1.0–1.5 GB of RAM at idle, though real usage varies by release, enabled services, and PostgreSQL memory settings (see our [Supabase Self-Hosting Guide](/docs/guides/supabase-self-hosting)). Current Nitrobase releases and official Supabase container images support both `amd64` and `arm64`, though you should always verify `linux/arm64` support for any custom containers or extensions you plan to co-host:

| Hetzner Plan | Architecture & Region | Specs | Illustrative EU-only price (US/SG higher) | Typical Fit |
| --- | --- | --- | --- | --- |
| **CAX11** | Ampere ARM64 (EU) | 2 vCPU, 4 GB RAM, 40 GB NVMe | ~$4–$5 / mo (EU) | Staging, dev environments, light side projects |
| **CPX21** | AMD x86_64 (EU / US / SG) | 3 vCPU, 4 GB RAM, 80 GB NVMe | ~$8–$11 / mo (EU) | Single small production app or US/SG staging |
| **CAX21** | Ampere ARM64 (EU) | 4 vCPU, 8 GB RAM, 80 GB NVMe | ~$7–$9 / mo (EU) | Strong balance of RAM and cost for EU Supabase + Restore Drills |
| **CPX31** | AMD x86_64 (EU / US / SG) | 4 vCPU, 8 GB RAM, 160 GB NVMe | ~$16–$22 / mo (EU) | Production Supabase in US/SG or when custom x86-only containers are needed |
| **CAX31 / CPX41** | ARM64 (EU) / x86 (All) | 8 vCPU, 16 GB RAM, 160–240 GB NVMe | ~$14–$35 / mo (EU) | Heavy `pgvector`, multi-project setups, high-concurrency Realtime |

:::tip[ARM64 (`CAX`) Compatibility Check]
Verify that every container image and Postgres extension in your stack publishes a `linux/arm64` build before choosing `CAX`. Pick `CPX` (x86_64) for US/Singapore regions or when you need `linux/amd64`-only images.
:::

## Reference Architecture: Zero Open Web Ports + R2 Backups with No Egress Fees

Instead of exposing Traefik directly on public ports `80` and `443`, where automated scanners constantly probe your server's IP, you can pair Hetzner Cloud Firewall with Nitrobase's [Cloudflare Tunnel integration](/docs/server-networking/cloudflare-tunnel) and [Cloudflare R2 backup destination](/docs/backup-recovery/destinations):

![Hetzner Cloud VPS architecture with blocked ports 80/443, isolated nitrobase-tunnel network, Supabase stack, and Cloudflare R2 backups](/uploads/blog-hetzner-tunnel-r2-architecture.jpg)

## Step 1: Provision the Hetzner Server & Cloud Firewall

1. In **Hetzner Cloud Console**, create a server running Ubuntu 24.04 LTS (or Debian 12), attach your SSH public key (disable password SSH login), and enable IPv4 (IPv6-only nodes require extra NAT64 setup for Docker Hub and GHCR).
2. Create and attach a Hetzner Cloud Firewall:
   - **Cloudflare Tunnel Only (recommended):** Restrict inbound TCP `22` (SSH) to your actual reachable administrator IP or bastion/VPN egress CIDR (if you later move SSH onto Tailscale, traffic traverses the Tailscale interface rather than public port `22`, allowing you to close public `22` as well). Leave TCP `80` and `443` closed.
   - **Direct Traefik v3 Let's Encrypt HTTPS:** Allow TCP `22` (restricted to your admin IP/CIDR), TCP `80`, and TCP `443`.
   - Leave outbound traffic open so Docker, `cloudflared`, and `rclone` can reach registries, Cloudflare Edge, and R2.
3. On 4 GB RAM instances, add a 2 GB swap file to absorb image pulls and `pg_dumpall` memory spikes:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Step 2: Inspect & Install Nitrobase

Before running any script with `sudo`, download it, review what it installs and modifies (Docker CE, `/opt/nitrobase`, `.env`, and the panel compose stack), and compare it against the versioned release assets on [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) or [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
# Run only after reviewing what the script installs and configures
sudo bash install.sh
```

If you would rather avoid running a host shell script, you can install via the official Docker installer image (`ghcr.io/aydengroup/nitrobase-installer:latest`), as documented in the [VPS Quickstart Guide](/docs/getting-started/quickstart-vps). Both methods create the same `/opt/nitrobase` layout with `0600` `.env` permissions and generate an `ENCRYPTION_KEY` stored on the host; keep a backup copy of that key in a password manager so you can decrypt backups during disaster recovery.

## Step 3: Deploy a Pinned Supabase Stack

1. Open the Nitrobase dashboard, verify your Localhost (or SSH-connected Hetzner) server is healthy, and navigate to **Apps → New App → Supabase**.
2. Select a pinned official `supabase/supabase` monthly release (`v1.YY.MM`).
3. Nitrobase overrides all upstream demo defaults with cryptographically generated secrets (`POSTGRES_PASSWORD`, `JWT_SECRET`, HS256 keys, and on `v1.26.04+`, asymmetric ES256 `JWT_KEYS` / `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY`).

For the full list of provisioned Supabase services, SQL Runner, Edge Functions tab, and Storage Repair tools, see the [Supabase Self-Hosting Guide](/docs/guides/supabase-self-hosting) and [How to Self-Host Supabase on Any VPS in 5 Minutes](/blog/how-to-self-host-supabase-on-vps).

## Step 4: Expose Supabase Without Public Web Ports via Cloudflare Tunnel

Nitrobase isolates tunnel traffic on a dedicated private Docker network (`nitrobase-tunnel`, default `172.31.254.0/29`) shared **only** by `nitrobase-traefik` (`172.31.254.2:8081`) and `nitrobase-cloudflared`:

1. In **Cloudflare Zero Trust → Networks → Tunnels**, create a remotely managed `cloudflared` tunnel and copy its connector token.
2. In Nitrobase, open **Server → Settings → Cloudflare Tunnel**:
   - Paste the connector token (stored in `/etc/nitrobase/tunnel/cloudflared.env` with `0600` permissions and encrypted at rest in PostgreSQL).
   - Enable the tunnel and toggle **Tunnel only** so Traefik does not bind public ports `80`/`443`.
3. In Cloudflare Zero Trust, add Public Hostnames (for example `api.yourdomain.com` and `studio.yourdomain.com`) pointing to:

```text
http://nitrobase-traefik:8081
```

4. In your Supabase app's **Domains** tab inside Nitrobase, attach those hostnames and mark them **Via Cloudflare Tunnel**.

Because tunnel-routed domains bind exclusively to the private `:8081` entrypoint, nobody can bypass Cloudflare WAF or Cloudflare Access by hitting your Hetzner server's public IP directly. We documented the full network isolation design in [I Wanted HTTPS on My VPS Without Opening Ports 80 and 443](/blog/i-wanted-https-on-my-vps-without-opening-ports-80-and-443-30i2).

:::tip[Protect Supabase Studio with Cloudflare Access]
Once `studio.yourdomain.com` is routed via Cloudflare Tunnel, put a **Cloudflare Access** policy (email OTP, GitHub, or Google login) in front of Studio so your database dashboard is never directly exposed to the public internet.
:::

## Step 5: Configure Off-Site Cloudflare R2 Backups & Restore Drills

Hetzner snapshots live inside the same provider account. Pairing Hetzner with Cloudflare R2 gives you cross-provider off-site backups with no R2 egress fees. Downloading archives during Restore Drills still consumes VPS inbound bandwidth, time, and temporary local disk space (by default Nitrobase's drill preflight requires `4×` the archive size plus `1024 MiB` of free disk headroom, per [Automated Restore Drills](/docs/backup-recovery/restore-drills)):

1. In Cloudflare Dashboard, create an R2 bucket (for example `nitrobase-backups`) and generate a scoped R2 API token (Object Read & Write for that bucket only).
2. In Nitrobase, go to **Data → Destinations → Add destination**, choose **Cloudflare R2**, enter your 32-character Account ID, bucket, and keys, and click **Test** (Nitrobase runs a Write → Read → Delete check via its pinned `rclone/rclone:1.71.1` container).
3. On your Supabase app's **Backups** tab:
   - Attach the R2 destination, set a daily cron schedule (e.g. `0 3 * * *`) and retention count (e.g. keep last `14`).
   - Enable **Scheduled Restore Drills** (runs at most once per `BACKUP_DRILL_MIN_INTERVAL_MINUTES`, default 24 hours).

During each backup, Nitrobase stops writer services first while keeping PostgreSQL running, takes a consistent `pg_dumpall`, packages volumes and encrypted `env.enc` into a `.tar.zst` archive with `manifest.json` (SHA-256 per member), and uploads it to R2. During each [Automated Restore Drill](/docs/backup-recovery/restore-drills), Nitrobase downloads the archive from R2, validates SHA-256 checksums, boots an isolated database-only throwaway copy, verifies exact PostgreSQL row counts plus volume file/byte totals, logs an audit report, and deletes the throwaway copy without touching production. *(Note: Restore Drills verify data restoration and integrity; they do not boot Kong, Auth, PostgREST, or Edge Functions for end-to-end HTTP smoke tests.)*

## Trade-Offs & When NOT to Use a Single Hetzner VPS

A single Hetzner VPS managed by Nitrobase has clear limits:

- **Single-node failure domain:** If the Hetzner host experiences hardware maintenance or a datacenter outage, your Supabase stack is down until the node recovers or you restore your R2 backup onto a fresh VPS.
- **Snapshot backups vs. continuous PITR:** Quiesced `.tar.zst` backups give you consistent daily/hourly restore points, not second-by-second WAL-streaming Point-in-Time Recovery.
- **Latency & regional traffic:** Hetzner's lowest prices and 20 TB bundled traffic are in EU datacenters (Germany/Finland). If most of your users are in North America or Asia-Pacific, test latency to Ashburn, Hillsboro, or Singapore first, and factor in the smaller 1–2 TB traffic allowance there.
- **Host maintenance & compliance:** You remain responsible for OS security updates, SSH hardening, external uptime monitoring, and any SOC2/HIPAA compliance requirements. For a full cost-vs-overhead comparison, see [Supabase Cloud vs. Self-Hosted Cost Guide (2026)](/blog/supabase-cloud-vs-self-hosted-cost-guide) and [Nitrobase vs Coolify vs Dokploy](/blog/nitrobase-vs-coolify-vs-dokploy-supabase).

## Frequently Asked Questions

### Is Hetzner CAX (ARM64) or CPX (x86_64) better for Supabase?
In EU regions, CAX21 (4 vCPU ARM64, 8 GB RAM) is often a strong balance of RAM and cost, provided every image and extension in your stack supports `arm64`. Pick CPX31 (x86_64) if you need US/Singapore locations, run `linux/amd64`-only containers, or prefer wider third-party image compatibility.

### How much RAM and disk space do I need on Hetzner for Supabase plus Restore Drills?
A quiet Supabase stack can run on 4 GB RAM (`CAX11` or `CPX21` with 2 GB swap), but 8 GB RAM (`CAX21` or `CPX31`) is a safer production baseline depending on query concurrency and Postgres `shared_buffers`. Also size NVMe storage for your backup size: Restore Drills require at least `4×` the archive size plus `1024 MiB` of free disk headroom by default.

### Why use Cloudflare R2 instead of Hetzner Storage Box for backups?
Both work with Nitrobase (`rclone`), but Cloudflare R2 separates backups onto a second cloud provider and charges $0 egress fees on downloads. Keep in mind that Restore Drills still use VPS bandwidth, time, and temporary disk space when pulling multi-gigabyte archives.

### Can I still use Traefik Let's Encrypt HTTPS instead of Cloudflare Tunnel on Hetzner?
Yes. Cloudflare Tunnel is optional. If you prefer direct connections without proxying through Cloudflare (for example, to avoid Cloudflare's upload size limits on large Storage objects), open ports `80` and `443` in Hetzner Cloud Firewall and let Nitrobase's Traefik v3 provision Let's Encrypt certificates automatically.

### What happens if my Hetzner VPS dies completely?
As long as your app backups are stored off-site on Cloudflare R2 (and you have saved your `ENCRYPTION_KEY` in a password manager), you can provision a fresh Hetzner VPS, install Nitrobase, reconnect R2, and restore your Supabase stack from the latest verified `.tar.zst` archive.
