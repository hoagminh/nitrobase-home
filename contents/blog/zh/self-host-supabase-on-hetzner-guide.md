---
title: "在 Hetzner Cloud 上自托管 Supabase（2026 实战指南）：CAX vs. CPX、Cloudflare Tunnel 与 R2 备份"
description: "使用 Nitrobase 在 Hetzner Cloud 上自托管 Supabase 的生产指南：涵盖 CAX ARM64 与 CPX x86 选型、Hetzner Cloud Firewall、零开放 Web 端口的 Cloudflare Tunnel 路由，以及结合自动化 Restore Drills 的 Cloudflare R2 异地备份。"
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

**TL;DR：** 若想在 Hetzner Cloud 上以可预测的固定硬件成本自托管 Supabase，建议在欧洲区选择 **CAX21（4 vCPU ARM64，8 GB 内存）** 或在欧洲/美国/新加坡区选择 **CPX31（4 vCPU AMD x86，8 GB 内存）**，系统选用 Ubuntu 24.04 LTS；在 Hetzner Cloud Firewall 中关闭入站端口 `80` 和 `443`；通过 [Nitrobase](/zh/docs/getting-started/quickstart-vps) 部署固定版本的 Supabase（`v1.YY.MM`）；使用 **Cloudflare Tunnel（`Tunnel only` 模式）** 暴露 Studio 与 API；并定时将 `.tar.zst` 备份上传至 **Cloudflare R2**，配合自动化 Restore Drills 持续校验。

凭借出色的 NVMe 磁盘、低廉的内存成本以及欧洲节点附带的 20 TB 流量，Hetzner Cloud 是自托管 Supabase 的常见选择。不过便宜的硬件只是起点：要安全运行 Supabase，你仍然需要严格的 SSH 与防火墙规则、随机生成的密钥、异地备份以及定期的恢复验证。

## 选择合适的 Hetzner 服务器：CAX（ARM64）vs. CPX（x86_64）

*价格说明：以下区间仅为参考（不含 VAT）。开通前请务必前往 [Hetzner Cloud](https://www.hetzner.com/cloud) 核对当前区域价格、可用性与流量配额——美国和新加坡节点通常价格更高且包含的免费流量少于欧洲节点。*

作为默认配置的参考估算，完整的 Supabase 栈在空闲状态下通常消耗约 1.0–1.5 GB 内存，实际占用取决于版本、启用组件和 PostgreSQL 内存配置（详见 [Supabase 自托管指南](/zh/docs/guides/supabase-self-hosting)）。当前 Nitrobase 版本与 Supabase 官方镜像均支持 `amd64` 和 `arm64`，但同机部署任何第三方镜像或扩展前仍应确认其 `linux/arm64` 支持：

| Hetzner 套餐 | 架构与区域 | 配置 | 仅限欧洲区参考价（美/新区域更高） | 典型适用场景 |
| --- | --- | --- | --- | --- |
| **CAX11** | Ampere ARM64（EU） | 2 vCPU, 4 GB RAM, 40 GB NVMe | ~$4–$5 / 月 (EU) | 测试、Staging、轻量级个人项目 |
| **CPX21** | AMD x86_64（EU / US / SG） | 3 vCPU, 4 GB RAM, 80 GB NVMe | ~$8–$11 / 月 (EU) | 单个小型生产应用或美/新区域测试 |
| **CAX21** | Ampere ARM64（EU） | 4 vCPU, 8 GB RAM, 80 GB NVMe | ~$7–$9 / 月 (EU) | 欧洲区内存与成本平衡较好的生产方案（含 Restore Drills） |
| **CPX31** | AMD x86_64（EU / US / SG） | 4 vCPU, 8 GB RAM, 160 GB NVMe | ~$16–$22 / 月 (EU) | 美/新区域生产环境，或需要运行仅支持 x86 的自定义容器 |
| **CAX31 / CPX41** | ARM64（EU）/ x86（全区） | 8 vCPU, 16 GB RAM, 160–240 GB NVMe | ~$14–$35 / 月 (EU) | 重度 `pgvector`、多项目部署、高并发 Realtime |

:::tip[ARM64（`CAX`）兼容性检查]
选择 `CAX` 前请确认栈内所有镜像与 Postgres 扩展均提供 `linux/arm64` 构建；若需美国/新加坡机房或仅支持 `linux/amd64` 的镜像，请选择 `CPX`（x86_64）。
:::

## 参考架构：零开放 Web 端口 + 无出口费用的 R2 备份

与其将 Traefik 直接暴露在公网 `80`/`443` 端口上，不如将 Hetzner Cloud Firewall 与 Nitrobase 原生的 [Cloudflare Tunnel 集成](/zh/docs/server-networking/cloudflare-tunnel) 及 [Cloudflare R2 备份目标](/zh/docs/backup-recovery/destinations) 结合：

![Hetzner Cloud VPS 架构图：封锁 80/443 端口、隔离的 nitrobase-tunnel 网络、Supabase 栈与 Cloudflare R2 备份](/uploads/blog-hetzner-tunnel-r2-architecture.jpg)

## 第一步：创建 Hetzner 服务器与 Cloud Firewall

1. 在 **Hetzner Cloud Console** 中创建 Ubuntu 24.04 LTS（或 Debian 12）服务器，绑定 SSH 公钥（禁用密码登录）并启用 IPv4。
2. 创建并关联 Hetzner Cloud Firewall：
   - **使用 Cloudflare Tunnel Only（推荐）：** 仅允许来自管理员实际可达来源 IP 或堡垒机/VPN 出口 CIDR 的入站 TCP `22`（SSH）；若后续改走 Tailscale SSH，流量会经由 Tailscale 网卡而非公网 `22` 端口，届时也可关闭公网 `22`。保持 TCP `80` 和 `443` 关闭。
   - **直接使用 Traefik v3 Let's Encrypt HTTPS：** 放行受限的 TCP `22`（管理员 IP/CIDR）以及 TCP `80 / 443`。
   - 保持出站流量放行，以便 Docker、`cloudflared` 和 `rclone` 访问镜像仓库、Cloudflare Edge 与 R2。
3. 在 4 GB 内存实例上建议添加 2 GB swap，以缓冲镜像拉取与 `pg_dumpall` 期间的内存峰值：

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 第二步：审查脚本并安装 Nitrobase

使用 `sudo` 运行任何安装脚本前，请先下载并确认它会安装和修改的内容（Docker CE、`/opt/nitrobase`、`.env` 以及面板 compose 文件），并与 [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) 或 [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh) 核对版本：

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
# 确认脚本安装与配置行为无误后再以 root 权限执行
sudo bash install.sh
```

如果不希望在宿主机直接执行 shell 脚本，也可以使用官方 Docker 安装镜像（`ghcr.io/aydengroup/nitrobase-installer:latest`），详见 [VPS 快速上手文档](/zh/docs/getting-started/quickstart-vps)。

## 第三步：部署固定版本的 Supabase 栈

1. 登录 Nitrobase 控制台，进入 **Apps → New App → Supabase**。
2. 选择一个官方按月发布的固定版本 `supabase/supabase`（`v1.YY.MM`）。
3. Nitrobase 会用加密随机生成的密钥覆盖所有上游演示默认值（包括 `POSTGRES_PASSWORD`、`JWT_SECRET`、HS256 密钥，以及 `v1.26.04+` 的非对称 ES256 密钥）。

更多关于 SQL Runner、Edge Functions 与 Storage Repair 的功能，请参阅 [Supabase 自托管指南](/zh/docs/guides/supabase-self-hosting) 和 [5 分钟在任意 VPS 自托管 Supabase](/zh/blog/how-to-self-host-supabase-on-vps)。

## 第四步：通过 Cloudflare Tunnel 在不开放公网 Web 端口的情况下暴露 Supabase

Nitrobase 将隧道流量隔离在专用私有 Docker 网络（`nitrobase-tunnel`，默认 `172.31.254.0/29`）中，**仅**由 `nitrobase-traefik`（`172.31.254.2:8081`）和 `nitrobase-cloudflared` 共享：

1. 在 **Cloudflare Zero Trust → Networks → Tunnels** 中创建 `cloudflared` 隧道并复制 connector token。
2. 在 Nitrobase 中打开 **Server → Settings → Cloudflare Tunnel**，粘贴 token（以 `0600` 权限保存在 `/etc/nitrobase/tunnel/cloudflared.env` 并在 PostgreSQL 中加密存储），启用隧道并开启 **Tunnel only**。
3. 在 Cloudflare Zero Trust 中为域名（如 `api.yourdomain.com`、`studio.yourdomain.com`）添加 Public Hostname，指向：

```text
http://nitrobase-traefik:8081
```

4. 在 Nitrobase 中该 Supabase 应用的 **Domains** 标签页里绑定域名并勾选 **Via Cloudflare Tunnel**。

完整网络隔离架构见 [无需开放 80/443 端口即可在 VPS 实现 HTTPS](/zh/blog/i-wanted-https-on-my-vps-without-opening-ports-80-and-443-30i2)。

:::tip[用 Cloudflare Access 保护 Supabase Studio]
为 `studio.yourdomain.com` 配置 **Cloudflare Access** 策略（邮箱 OTP、GitHub 或 Google 登录），确保数据库管理面板永不直接暴露在公网。
:::

## 第五步：配置 Cloudflare R2 异地备份与 Restore Drills

Hetzner 快照位于同一服务商账号下。配合 Cloudflare R2 可获得无 R2 出口流量费的跨服务商异地备份——但需注意，Restore Drills 拉取归档校验时仍会占用 VPS 入站带宽、时间与临时本地磁盘空间（默认预检要求至少 `4×` 归档体积加 `1024 MiB` 剩余空间，见 [Automated Restore Drills](/zh/docs/backup-recovery/restore-drills)）：

1. 在 Cloudflare 控制台创建 **R2 Bucket** 及仅限该 Bucket 读写权限的 API Token。
2. 在 Nitrobase 中进入 **Data → Destinations → Add destination**，选择 **Cloudflare R2**，填写 32 位 Account ID、Bucket 与密钥后点击 **Test**（通过 `rclone/rclone:1.71.1` 执行 **Write → Read → Delete** 端到端校验）。
3. 在 Supabase 应用的 **Backups** 标签页中配置每日 Cron（如 `0 3 * * *`）并开启 **Scheduled Restore Drills**。

每次备份时，Nitrobase 会先停止写入服务（保持 PostgreSQL 运行），执行一致性的 `pg_dumpall`，将卷与加密的 `env.enc` 打包为附带 `manifest.json`（每项含 SHA-256）的 `.tar.zst` 归档并上传至 R2。执行 [Automated Restore Drill](/zh/docs/backup-recovery/restore-drills) 时，Nitrobase 从 R2 拉取归档、校验 SHA-256、启动隔离的**纯数据库临时副本**、逐表核对 PostgreSQL 行数以及卷文件数与字节总数、记录审计报告并销毁副本，全程不影响生产环境。*（说明：Restore Drills 验证的是数据恢复与完整性，目前不会启动 Kong、Auth、PostgREST 或 Edge Functions 执行端到端 HTTP 冒烟测试。）*

## 权衡与不适合单台 Hetzner VPS 的场景

- **单节点故障域：** 若该 Hetzner 宿主机发生硬件维护或机房故障，Supabase 将不可用，直至节点恢复或在新的 VPS 上从 R2 恢复。
- **快照备份 vs. 连续 PITR：** 一致性 `.tar.zst` 备份提供按日/按小时的恢复点，而非基于 WAL 流式传输的秒级 Point-in-Time Recovery。
- **区域延迟与流量配额：** 最优价格与 20 TB 流量仅限欧洲机房；美国与新加坡节点包含 1–2 TB 流量。
- **运维与合规责任：** 操作系统安全更新、SSH 加固及 SOC2/HIPAA 合规仍需团队自行负责。详见 [Supabase Cloud 与自托管成本对比指南（2026）](/zh/blog/supabase-cloud-vs-self-hosted-cost-guide) 与 [Nitrobase vs Coolify vs Dokploy](/zh/blog/nitrobase-vs-coolify-vs-dokploy-supabase)。

## 常见问题（FAQ）

### 在 Hetzner 上运行 Supabase 应该选 CAX（ARM64）还是 CPX（x86_64）？
在欧洲区域，**CAX21（4 vCPU ARM64，8 GB 内存）** 性价比最高，因为 Nitrobase 与 Supabase 官方镜像均原生支持 `arm64`。若需要美国/新加坡机房，或需运行仅提供 x86 构建的第三方容器，则选择 **CPX31（x86_64）**。

### 运行 Supabase 加上 Restore Drills 需要多大内存？
虽然低负载测试栈可在 4 GB 内存（`CAX11` / `CPX21` + 2 GB swap）上运行，但生产环境推荐 **8 GB 内存（`CAX21` / `CPX31`）**，以便 PostgreSQL 拥有充足缓存且 Restore Drills 拉起临时 Postgres 容器时不会挤压线上负载。

### 为什么备份推荐 Cloudflare R2 而不是 Hetzner Storage Box？
两者都支持通过 `rclone` 接入 Nitrobase，但 **Cloudflare R2** 可将备份隔离到独立云厂商且 **出口流量费为 $0**，每天自动执行 Restore Drills 下载数 GB 归档也不会产生额外流量费用。

### 在 Hetzner 上可以不用 Cloudflare Tunnel 而直接用 Traefik Let's Encrypt 吗？
可以。如果你希望直连而不经过 Cloudflare 代理（例如避免免费版 Cloudflare 对大文件上传的体积限制），只需在 Hetzner Cloud Firewall 中开放 `80` 和 `443` 端口，Nitrobase 内置的 Traefik v3 会自动签发 Let's Encrypt 证书。

### 如果 Hetzner VPS 彻底宕机怎么办？
只要应用备份已保存在 Cloudflare R2 中，且你已将 `ENCRYPTION_KEY` 妥善保存在密码管理器中，就可以随时新建一台 Hetzner VPS、安装 Nitrobase、重新绑定 R2，并从最新校验通过的 `.tar.zst` 归档完整恢复 Supabase。
