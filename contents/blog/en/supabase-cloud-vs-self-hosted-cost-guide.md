---
title: "Supabase Cloud vs. Self-Hosted Cost Guide (2026): Real Workload Math & Migration Playbook"
description: "An honest cost breakdown of Supabase Cloud (Pro, Team, Compute add-ons, Egress, PITR) vs. self-hosting Supabase on a $10–$48/month VPS—including hidden operational costs and a safe migration playbook using Nitrobase Cloud Sync."
publishedAt: "2026-12-22"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "self-hosting"
  - "vps"
  - "cloud-cost"
  - "migration"
  - "postgresql"
coverImage: "/uploads/blog-supabase-cloud-vs-self-hosted-cost-cover.jpg"
featured: true
draft: false
---

**TL;DR:** For a single low-traffic MVP on Supabase Cloud Pro ($25/month base with a $10 compute credit), managed hosting is often the better deal once you count engineering time. The math changes once you add Dedicated Compute add-ons ($60–$210+/month per project), separate staging environments, high uncached egress ($0.09/GB), or the Team tier ($599/month). At that point, a $10–$48/month VPS managed by Nitrobase (plus ~$2–$10/month for off-site S3 or R2 backups) can run multiple production stacks at a flat hardware cost.

Most comparisons of Supabase self-hosted vs. cloud cost fall into one of two traps: tweets claiming *"self-hosting is 90% cheaper"* that ignore backups, SMTP, and maintenance time, or cloud calculators that gloss over how fast per-project Compute add-ons and egress grow in production.

Below is the line-item math across four common workloads, the supporting costs you still pay when self-hosting, what a single VPS cannot replace, and how to migrate from Supabase Cloud using [Nitrobase's Supabase Cloud Sync](/docs/guides/supabase-cloud-sync).

## Real-World Cost Comparison: Supabase Cloud vs. Self-Hosted VPS

*Prices are from published list rates as of December 2026 ([Supabase Pricing](https://supabase.com/pricing), [Hetzner Cloud](https://www.hetzner.com/cloud), [DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets)). Supabase Pro ($25/mo) and Team ($599/mo) include one $10/mo organization compute credit, 8 GB database disk per project ($0.125/GB overage), 100 GB file storage ($0.0213/GB overage), and 250 GB uncached egress ($0.09/GB overage). Hetzner EU prices exclude VAT and reflect standard EUR-to-USD ranges; Hetzner US nodes cost more and include less bundled traffic.*

| Workload Profile | Supabase Cloud Monthly Math | Self-Hosted VPS + Nitrobase Monthly Math | Verdict |
| --- | --- | --- | --- |
| **1. Single MVP / Side Project**<br>1 app, 2 GB RAM, 10 GB DB, 20 GB Storage, 100 GB egress | **~$30.25/mo**<br>Pro ($25) + Small compute ($15) − $10 credit + 2 GB disk ($0.25) | **~$12–$26/mo**<br>Hetzner EU CPX21 4 GB (~$10–$11) or DO 4 GB ($24) + R2/B2 backups (~$1–$2) | **Stay on Cloud** unless you plan to host 2+ projects or want full VPS control |
| **2. Growing Production SaaS**<br>1 prod (4 GB Dedicated) + 1 staging (Micro), 40 GB DB, 80 GB Storage, 400 GB uncached egress | **~$102.50/mo** *(~$202.50/mo w/ 7-day PITR)*<br>Pro ($25) + Medium ($60) + Micro ($10) − $10 credit + 32 GB disk ($4) + 150 GB egress ($13.50) | **~$21–$73/mo**<br>Hetzner EU CPX31 8 GB (~$19–$22) or DO 8 GB ($48) + R2/B2 backups (~$2–$5) + SMTP ($0–$20) | **Self-hosting starts paying off**, especially as egress or staging environments grow |
| **3. Multi-Project Agency / Studio**<br>3 prod apps (2× 4 GB + 1× 8 GB), 100 GB DB total, 250 GB Storage, 1 TB uncached egress | **~$325/mo** *(without PITR)*<br>Pro ($25) + 2× Medium ($120) + Large ($110) − $10 credit + 76 GB disk ($9.50) + 150 GB storage ($3.20) + 750 GB egress ($67.50) | **~$60–$75/mo**<br>2× Hetzner EU CPX31 or 1× 16 GB VPS (~$35–$45) + R2/B2 backups (~$5–$10) + SMTP ($20) | **Self-hosting wins on cost.** Flat hardware absorbs multiple stacks and terabytes of transfer |
| **4. Regulated Enterprise / SOC2**<br>SOC2 Type II, SAML SSO, 8 GB Dedicated CPU, 7-day PITR | **~$799+/mo**<br>Team ($599) + Large ($110) − $10 credit + 7-day PITR ($100) | **VPS cost + compliance & SRE overhead**<br>Hardware is ~$25–$65/mo, but audits, SSO, and 24/7 on-call cost far more | **Stay on Supabase Team** unless you already maintain an audited SOC2/ISO infrastructure |

### Where Supabase Cloud Costs Actually Escalate

Three billing items catch teams off guard once an app moves past early traffic:

1. **Per-project Dedicated Compute:** The $10 compute credit covers one shared-CPU Micro instance (1 GB RAM). Moving a production database to a dedicated CPU starts at Medium ($60/month) or Large ($110/month) per project, and adding a staging project bills a second compute instance.
2. **Uncached Egress ($0.09/GB):** Database traffic, API queries, Auth, Edge Functions, and non-cached Storage downloads share a 250 GB uncached quota. Serving 1 TB of uncached API or media traffic adds $67.50/month in overages, whereas most $10–$48/month VPS plans include 4 TB to 20 TB of monthly transfer.
3. **Point-in-Time Recovery (PITR) & Team Tier:** Enabling 7-day PITR adds ~$100/month ($0.137/hour), and moving to the Team plan for SSO/SOC2 raises the base subscription from $25 to $599/month. Compute and PITR add-ons are not capped by the default Pro Spend Cap.

## The Hidden Costs of Self-Hosting Supabase

Comparing a $100 cloud bill to a $12 VPS invoice leaves out the supporting services you still have to pay for. Budget for four additional items when you self-host Supabase:

| Hidden Line Item | Realistic Monthly Cost | Why It Matters |
| --- | --- | --- |
| **Off-site Backup Storage (S3 / R2 / B2)** | **$1–$10/mo** | Backups stored on the same VPS die with the VPS. Cloudflare R2 ($0.015/GB, zero egress) or Backblaze B2 ($0.006/GB) keeps encrypted `.tar.zst` archives off-site. |
| **Transactional Email (SMTP)** | **$0–$20/mo** | Self-hosted GoTrue Auth needs a reliable external SMTP provider (Resend, Postmark, AWS SES) for signup, magic links, and password resets. Do not send Auth mail directly from a VPS IP. |
| **Control Plane & Monitoring Overhead** | **$0 software** (Nitrobase is free to self-host) + RAM headroom | Running Supabase and the control plane on one host requires 4 GB RAM for production headroom (2 GB RAM + 2 GB swap works for staging). |
| **Engineering & Maintenance Time** | **1–3 hours/month** (with automation) | OS security patches, firewall hygiene, reviewing Restore Drill reports, and planning major Postgres upgrades still belong to your team. |

:::note[Why Operational Tooling Changes the Math]
Raw Docker Compose setups often lose on total cost of ownership because engineers spend weekends fixing broken `pg_dump` scripts, accidental `.env` rotations, or expired TLS certificates. General-purpose PaaS panels like Coolify and Dokploy help you deploy applications. Nitrobase focuses on operating self-hosted backends safely: pinned Supabase releases (`v1.YY.MM`), consistent backup orchestration, [Automated Restore Drills](/docs/backup-recovery/restore-drills), and AES-256-GCM secret management keep monthly maintenance low. See the full comparison in [Nitrobase vs. Coolify vs. Dokploy for Self-Hosting Supabase](/blog/nitrobase-vs-coolify-vs-dokploy-supabase).
:::

## What Self-Hosting (and Nitrobase) Does Not Replace

Before migrating off Supabase Cloud, account for the managed guarantees you give up:

- **Continuous WAL-based Point-in-Time Recovery (PITR):** Nitrobase takes consistent quiesced snapshot backups (`pg_dumpall` + Storage volumes + `env.enc` in `.tar.zst`), not continuous per-second WAL archiving. Your RPO (Recovery Point Objective) equals your backup schedule interval.
- **Managed Multi-AZ High Availability:** Nitrobase manages multiple VPS nodes over SSH, but each Supabase stack runs on a single node without automatic multi-region failover.
- **Turnkey Compliance Certifications:** Self-hosting puts SOC2, ISO 27001, and HIPAA audit scope on your organization and VPS provider.
- **Zero-Ops Host Hardening:** You remain responsible for unattended Linux security upgrades, SSH key hygiene, UFW/Cloudflare Tunnel firewalling, and testing disaster recovery onto fresh hardware.

## How to Migrate from Supabase Cloud to Self-Hosted Using Nitrobase Cloud Sync

Once the workload math favors self-hosting, the riskiest step is moving production data without corrupting schemas, losing Storage objects, or firing duplicate `pg_cron` jobs.

Nitrobase includes [Supabase Cloud Sync](/docs/guides/supabase-cloud-sync). Cloud Sync is a guided one-off import/export migration engine, not continuous two-way CDC replication. For a production cutover with minimal downtime, run a dry-run import first to validate your app, then schedule a brief write-freeze maintenance window (typically 5–15 minutes depending on database size) for the final import and client endpoint switch.

![Architecture diagram of Nitrobase Supabase Cloud Sync migration flow from Supabase Cloud to a self-hosted VPS](/uploads/blog-supabase-cloud-sync-migration-flow.jpg)

### Step 1: Provision a VPS and Install Nitrobase Safely

Start with a clean Ubuntu 22.04/24.04 or Debian 12 VPS. Plan for at least 4 GB RAM for production Supabase + Nitrobase, and keep free disk space at or above 2.5× your current Supabase Cloud database and Storage size.

Download and inspect the installer script before running it (or review the versioned source in [scripts/install.sh on GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)):

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

If you prefer not to run a host shell script, deploy using the official Docker installer image (`ghcr.io/aydengroup/nitrobase-installer:latest`) documented in the [VPS Quickstart Guide](/docs/getting-started/quickstart-vps).

### Step 2: Configure Supabase Root CA Certificates (TLS `verify-full`)

Nitrobase refuses unverified database connections during Cloud Sync and connects to Supabase's session pooler with `sslmode=verify-full`. Place Supabase's official root CA certificates (`prod-ca-2021.crt` and `prod-ca-2025.crt` from [`supabase/cli`](https://github.com/supabase/cli)) into `certs/supabase-root-ca.pem`, set `CLOUD_SYNC_SUPABASE_CA_FILE` to your CA bundle path, or paste the PEM directly into the connection form.

### Step 3: Connect Your Supabase Cloud Project

In the Nitrobase dashboard, go to **Settings → Cloud connections → Add connection**, choose **Supabase**, and enter:

- **Project reference:** The 20-character ID from `https://<reference>.supabase.co`.
- **Personal access token:** From Supabase Account → Access tokens (used via the Management API to read project metadata, pooler settings, and Edge Functions).
- **Database password:** From Project Settings → Database.
- **Storage S3 access key ID & secret (optional):** From Project Settings → Storage → S3 access keys. Required to copy Storage bucket objects via parallel `rclone`.
- **Pooler host (optional):** Auto-detected when left blank.

Click **Test connection** to verify Management API, PostgreSQL session pooler (TLS `verify-full`), and Storage S3 access before touching any data.

### Step 4: Run Pre-Flight Checks & Guided Import

Navigate to **Apps → New App → Import from Supabase cloud** (requires `app.sync` permission). Before copying bytes, Nitrobase runs automated pre-flight checks:

- Counts source tables, rows, Storage buckets, and Edge Functions.
- Verifies PostgreSQL major version compatibility.
- Confirms the target VPS has `>= 2.5×` free disk space relative to total source size.

Once pre-flight passes, Nitrobase deploys a pinned official Supabase release (`v1.YY.MM`) with freshly generated cryptographic keys (including ES256 asymmetric keys on `v1.26.04+`) and runs the copy:

1. **Database:** Dumps and restores using a major-matched PostgreSQL client image (including the CVE-2025-8714 `\restrict` security fix), handling schemas, roles, and extensions without the traps detailed in [Why `pg_dump` Alone Breaks Supabase Backups](/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).
2. **Storage objects:** Transfers all bucket files using parallel `rclone` workers.
3. **Edge Functions:** Imports function bundles into your self-hosted stack.
4. **`pg_cron` safety:** Recreates scheduled `pg_cron` jobs in a `paused` state by default (`CLOUD_SYNC_CRON_JOBS=paused`) so legacy webhooks or billing jobs do not fire twice during cutover.

### Step 5: Run the Cutover and Set Up Backups

Follow this checklist to keep downtime to one short maintenance window:

1. **Dry-run first:** Complete Steps 3–4 on a staging domain, point a staging frontend at your new self-hosted `SUPABASE_URL` and keys, and verify Auth, RLS policies, Storage URLs, and Edge Functions.
2. **Brief write-freeze cutover:** Put your production app into read-only or maintenance mode, run the final Cloud Sync import, and update your frontend and backend environment variables (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` / `ANON_KEY`, `SUPABASE_SECRET_KEY` / `SERVICE_ROLE_KEY`) plus external SMTP settings.
3. **Unpause `pg_cron` & verify:** Inspect imported `pg_cron` jobs in Nitrobase's SQL Runner, update any hardcoded URLs, and unpause them.
4. **Enable off-site backups & Restore Drills:** Configure scheduled S3/R2/B2 backups right away and enable [Automated Restore Drills](/docs/backup-recovery/restore-drills) so Nitrobase periodically restores your `.tar.zst` archive into an isolated database-only container and verifies every table row count and Storage volume. See how this works in [An Untested Backup Is Just a Wish](/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).
5. **Keep Cloud as a rollback net:** Leave your Supabase Cloud project intact for 48–72 hours before pausing or deleting it. Nitrobase Cloud Sync also supports **Export** back to an empty Supabase Cloud project if you ever decide to return.

For configuring Traefik v3 HTTPS, Cloudflare Tunnel, and hardened Supabase defaults after import, see [How to Self-Host Supabase on Any VPS in 5 Minutes](/blog/how-to-self-host-supabase-on-vps) and the [Supabase Self-Hosting Docs](/docs/guides/supabase-self-hosting).

## Frequently Asked Questions

### At what monthly bill does self-hosting Supabase start making sense?
For most teams, the crossover sits around $75–$100+/month on Supabase Cloud, usually when you upgrade to a Dedicated Compute add-on (Medium at $60/mo or Large at $110/mo), run separate staging and production projects, or exceed the 250 GB uncached egress quota. Below ~$30–$50/month for a single project, Supabase Cloud Pro is usually more cost-effective once you include engineering time.

### Is Nitrobase's Supabase Cloud Sync zero-downtime continuous replication?
No. Cloud Sync is a guided one-off import/export migration engine, not continuous CDC replication. For production workloads, run a staging dry-run first and schedule a short write-freeze maintenance window for the final snapshot import and DNS/client key cutover.

### What VPS specs do I need to self-host Supabase?
A full self-hosted Supabase stack uses roughly 1–1.5 GB of RAM at rest. For staging or testing, 2 GB RAM + 2 GB swap is the minimum. For production workloads running both Nitrobase and Supabase on the same host, 4 GB RAM (2–4 vCPU, 80 GB+ NVMe) is the recommended baseline.

### Can I move back to Supabase Cloud later if my team outgrows a VPS?
Yes. Nitrobase's Cloud Sync supports both **Import** (Supabase Cloud → self-hosted) and **Export** (self-hosted → an empty Supabase Cloud project), with an option to stop writer services during export for a consistent snapshot.

### Does self-hosting Supabase include automated backups and Point-in-Time Recovery (PITR)?
Self-hosting does not include Supabase Cloud's managed WAL-based PITR out of the box. With Nitrobase, you get scheduled Supabase-aware snapshot backups (`pg_dumpall`, roles, Storage volumes, and encrypted secrets) uploaded to S3, Cloudflare R2, or Backblaze B2, plus Automated Restore Drills that continuously verify your backups restore without errors.
