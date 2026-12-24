---
title: How to Self-Host Supabase on Any VPS in 5 Minutes (Production Guide)
description: A complete production guide to self-hosting Supabase on Ubuntu or Debian VPS (Hetzner, DigitalOcean, Vultr) with automated Docker, Traefik v3 HTTPS, ES256 secrets, and verified backups using Nitrobase.
publishedAt: 2026-12-19
updatedAt: 2026-12-20
author: nitrobase
category: tutorial
tags:
  - supabase
  - self-hosting
  - vps
  - docker
  - traefik
  - postgresql
coverImage: /uploads/nitrobase-self-host-supabase-vps-2026-12-19.png
featured: false
draft: false
---

**TL;DR:** To self-host Supabase on an Ubuntu or Debian VPS without hand-editing `.env` files or debugging Traefik SSL, install [Nitrobase](/docs/getting-started/quickstart-vps), connect your server over SSH, and deploy a pinned official Supabase release (`v1.YY.MM`) in one click. Nitrobase sets up Docker CE, Traefik v3 HTTPS (or Cloudflare Tunnel), cryptographic ES256/HS256 API keys, encrypted S3/R2/B2 backups, and isolated Restore Drills.

Self-hosting Supabase gives you full data sovereignty, flat-rate VPS pricing, and direct control over PostgreSQL extensions and compute. Cloning `supabase/supabase` and running `docker compose up -d` gets containers running, but production still requires replacing demo secrets, wiring TLS certificates, updating monthly releases safely, and verifying that backups restore.

Below are the VPS specs, the operational differences from raw Docker Compose, and the step-by-step setup for Hetzner, DigitalOcean, Vultr, Linode, or any bare-metal Linux server.

## VPS Requirements for Self-Hosting Supabase

A full Supabase stack runs PostgreSQL (with `pgvector`), Supavisor connection pooler, Kong API Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions, and Supabase Studio. At idle, the stack uses roughly 1.0–1.5 GB of RAM.

| Workload Tier | Minimum Spec | Recommended Spec | Typical Monthly VPS Cost | Best For |
| --- | --- | --- | --- | --- |
| **Dev & Staging** | 2 vCPU, 2 GB RAM (+2 GB swap), 40 GB SSD | 2 vCPU, 4 GB RAM, 40 GB NVMe | $4–$12 / mo | Side projects, staging environments, testing |
| **Production SaaS** | 2 vCPU, 4 GB RAM, 80 GB NVMe | 4 vCPU, 8 GB RAM, 160 GB NVMe | $12–$28 / mo | Production web/mobile apps, active Auth & Storage |
| **Heavy Postgres / pgvector** | 4 vCPU, 8 GB RAM, 160 GB NVMe | 8 vCPU, 16 GB RAM, 320 GB NVMe | $28–$60 / mo | Vector search, high-concurrency Realtime, analytics |

:::tip[Supported Operating Systems]
Use a clean Ubuntu 22.04 / 24.04 LTS or Debian 12 server with root or `sudo` SSH access. Enable 2 GB of swap on 2 GB RAM instances to absorb container image pulls and `pg_dumpall` memory spikes.
:::

## Manual Docker Compose vs. Self-Hosting with Nitrobase

Managing Supabase through a dedicated control panel changes six day-2 tasks compared to raw Docker Compose files:

| Operational Concern | Manual `docker compose` | Nitrobase Self-Hosted Control Panel |
| --- | --- | --- |
| **Secrets & API Keys** | Easy to leave upstream `.env.example` demo keys exposed | Every secret is cryptographically generated and stored in an AES-256-GCM encrypted vault |
| **Supabase `v1.26.04+` ES256 Keys** | Manual JWKS + `overlay-api-keys.yml` setup | Automatically generates `sb_publishable_...`, `sb_secret_...`, and ES256 `JWT_KEYS` |
| **HTTPS & Reverse Proxy** | Manual Nginx/Caddy/Traefik config & cert renewal | Automated Traefik v3 Let's Encrypt SSL or zero-open-port [Cloudflare Tunnel](/docs/server-networking/cloudflare-tunnel) |
| **Database & Storage Backups** | Fragile `pg_dump` cron scripts that miss roles, vault, and storage | Consistent `pg_dumpall` + storage `.tar.zst` archives uploaded to S3, Cloudflare R2, or Backblaze B2 |
| **Backup Verification** | Rarely tested until an outage happens | Automated [Restore Drills](/docs/backup-recovery/restore-drills) inside isolated ephemeral containers |
| **Supabase Cloud Migration** | Manual dump, schema diff, and storage sync | Built-in [Supabase Cloud Sync](/docs/guides/supabase-cloud-sync) |

## Step 1: Install Nitrobase on Your VPS

SSH into your Ubuntu or Debian server, download the official installer script, and inspect it before running it (or read the versioned source in [scripts/install.sh on GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

The installer checks prerequisites, installs Docker if needed, generates an `ENCRYPTION_KEY`, and starts the Nitrobase control panel. When it finishes, open the dashboard URL printed in your terminal and create your admin account.

If you prefer not to run a host shell script, you can deploy with the official Docker installer image (`ghcr.io/aydengroup/nitrobase-installer:latest`) or follow the manual setup in the [Quickstart on VPS documentation](/docs/getting-started/quickstart-vps).

## Step 2: Connect & Bootstrap Your Target Server

You can deploy Supabase on the same VPS running Nitrobase or connect remote VPS nodes over SSH:

1. Open **Servers -> Add Server** in the Nitrobase dashboard.
2. Enter your VPS IP address, SSH port, and SSH key (Nitrobase verifies the host key via SSH2 TOFU fingerprint).
3. Click **Bootstrap Server** to configure Docker CE, isolated application networks under `/etc/nitrobase/apps`, and Traefik v3 with Let's Encrypt HTTPS.

:::note[Want Zero Open Public Ports?]
If your VPS sits behind a strict firewall or you prefer not to expose ports `80` and `443`, enable **Tunnel-Only mode** using [Cloudflare Tunnel](/docs/server-networking/cloudflare-tunnel) during server setup.
:::

## Step 3: Deploy the Full Supabase Stack in One Click

1. Navigate to **Apps -> Deploy New App** and select **Supabase**.
2. Choose your target server and pick a pinned monthly release (for example, `v1.26.04` or newer).
3. Enter your domain name (e.g., `supabase.yourdomain.com`). Point an `A` record at your VPS IP first so Let's Encrypt can issue TLS certificates immediately.
4. Click **Deploy**.

During deployment, Nitrobase:
- Pulls the pinned upstream `supabase/supabase` release images.
- Generates unique `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, and Studio credentials (zero upstream demo defaults).
- Provisions asymmetric ES256 `JWT_KEYS` / `JWT_JWKS`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` with `overlay-api-keys.yml` on `v1.26.04+`.
- Streams deployment logs over SSE and verifies container health checks before marking the stack live.

Provider-specific tabs (Edge Functions manager, audited SQL Runner, and Storage Repair) are covered in the [Self-Hosting Supabase deep dive](/docs/guides/supabase-self-hosting).

## Step 4: Configure Encrypted Backups & Automated Restore Drills

Running `pg_dump` on a single database is not enough for Supabase because it misses Postgres roles, `pg_cron` jobs, storage ownership, and Vault secrets. See why in [Why `pg_dump` Alone Breaks Supabase Migrations, Roles, Storage Owners, and Vault](/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).

To set up verified backups in Nitrobase:

1. Go to **Backups -> Destinations** and connect an S3-compatible bucket (Cloudflare R2, Backblaze B2, AWS S3, or MinIO).
2. Open your Supabase app -> **Backups**, set a daily schedule, and enable retention pruning. Nitrobase takes a consistent `pg_dumpall` alongside your storage volumes in a compressed `.tar.zst` archive.
3. Turn on **Automated Restore Drills** so Nitrobase periodically boots an isolated ephemeral container, restores your latest backup, runs integrity checks, and alerts you if anything fails without touching your live database. Read how it works in [Automated Restore Drills in Nitrobase v0.3.0](/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).

## Step 5: Moving an Existing Project from Supabase Cloud

If you already run on Supabase Cloud and are hitting compute or egress limits, Nitrobase includes [Supabase Cloud Sync](/docs/guides/supabase-cloud-sync). It performs a guided one-off import of your database, storage buckets, and Edge Functions to your self-hosted instance so you can validate everything in staging before scheduling a brief cutover for DNS and API keys.

## Frequently Asked Questions

### How much RAM do I need to self-host Supabase on a VPS?
A full Supabase stack uses 1.0–1.5 GB of RAM at rest. Use at least 2 GB RAM + 2 GB swap for development or staging, and 4 GB to 8 GB RAM for production workloads.

### Is self-hosted Supabase free?
Yes. Both Supabase and Nitrobase can be self-hosted for free on your own hardware. You only pay your VPS provider (typically $5–$20/month on Hetzner, DigitalOcean, or Vultr) plus a few dollars per month for off-site S3/R2 backups.

### Can I run multiple Supabase instances or other apps on the same VPS?
Yes. Nitrobase isolates each application in its own directory and Docker network behind Traefik v3, so you can run Supabase alongside Next.js/Git apps, Redis, n8n, or PocketBase as long as your VPS has enough RAM.

### How does Nitrobase handle Supabase upgrades without breaking `.env` secrets?
Nitrobase pins official monthly `supabase/supabase` releases and carries over your encrypted vault secrets during upgrades, with policy-driven rollback if a health check fails.

### Can AI coding agents manage my self-hosted Supabase VPS?
Yes. Nitrobase includes a built-in [Model Context Protocol (MCP) server](/docs/api-reference/mcp-server) with scoped RBAC permissions, allowing AI agents like Cursor or Claude Code to inspect logs, check health, and trigger allowed operations without root SSH access.
