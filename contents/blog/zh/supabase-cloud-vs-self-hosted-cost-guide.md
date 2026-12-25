---
title: "Supabase Cloud vs. 自托管成本指南（2026）：真实负载账单测算与迁移实战"
description: "对 Supabase Cloud（Pro、Team、Compute 附加组件、Egress、PITR）与在 10–48 美元/月 VPS 上自托管 Supabase 的客观成本拆解——涵盖隐性运维成本及基于 Nitrobase Cloud Sync 的安全迁移指南。"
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

**TL;DR：** 如果你只有一个低流量的 MVP 运行在 Supabase Cloud Pro（基础月费 $25，含 $10 计算抵扣额度），算上工程时间，托管方案往往更划算。但一旦加上 Dedicated Compute 附加组件（每个项目 $60–$210+/月）、独立的预发环境、较高的非缓存出站流量（$0.09/GB），或升级到 Team 套餐（$599/月），账单结构就会彻底改变。到了这个阶段，一台由 Nitrobase 管理的 $10–$48/月 VPS（加上约 $2–$10/月的异地 S3 或 R2 备份）就能以固定的硬件成本承载多个生产栈。

大多数对比 Supabase 自托管与云端成本的文章都会掉进两种陷阱之一：要么是宣称*“自托管便宜 90%”*却完全忽略备份、SMTP 和维护时间的推文，要么是轻描淡写、刻意淡化生产环境中按项目计费的计算组件和出站流量涨得有多快的云厂商计算器。

下面我们将逐项拆解四种常见负载的真实账单、自托管依然需要支付的配套成本、单台 VPS 无法替代的能力，以及如何使用 [Nitrobase 的 Supabase Cloud Sync](/docs/guides/supabase-cloud-sync) 从 Supabase Cloud 安全迁移。

## 真实成本对比：Supabase Cloud vs. 自托管 VPS

*价格取自截至 2026 年 12 月的公开标准费率（[Supabase 定价](https://supabase.com/pricing)、[Hetzner Cloud](https://www.hetzner.com/cloud)、[DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets)）。Supabase Pro（$25/月）与 Team（$599/月）包含每月 $10 组织级计算抵扣额度、每项目 8 GB 数据库磁盘（超出 $0.125/GB）、100 GB 文件存储（超出 $0.0213/GB）以及 250 GB 非缓存出站流量（超出 $0.09/GB）。Hetzner 欧洲区价格不含增值税并按常见欧元兑美元汇率换算；Hetzner 美国区节点价格更高且附带流量更少。*

| 负载画像 | Supabase Cloud 月度账单 | 自托管 VPS + Nitrobase 月度账单 | 结论 |
| --- | --- | --- | --- |
| **1. 单个 MVP / 副业项目**<br>1 个应用，2 GB 内存，10 GB 数据库，20 GB Storage，100 GB 出站流量 | **约 $30.25/月**<br>Pro ($25) + Small 计算 ($15) − $10 抵扣 + 2 GB 磁盘 ($0.25) | **约 $12–$26/月**<br>Hetzner EU CPX21 4 GB (约 $10–$11) 或 DO 4 GB ($24) + R2/B2 备份 (约 $1–$2) | **留在 Cloud**，除非你计划托管 2 个以上项目或需要完整的 VPS 控制权 |
| **2. 成长中的生产 SaaS**<br>1 个生产环境（4 GB 独享）+ 1 个预发环境（Micro），40 GB 数据库，80 GB Storage，400 GB 非缓存出站流量 | **约 $102.50/月** *(含 7 天 PITR 约 $202.50/月)*<br>Pro ($25) + Medium ($60) + Micro ($10) − $10 抵扣 + 32 GB 磁盘 ($4) + 150 GB 出站 ($13.50) | **约 $21–$73/月**<br>Hetzner EU CPX31 8 GB (约 $19–$22) 或 DO 8 GB ($48) + R2/B2 备份 (约 $2–$5) + SMTP ($0–$20) | **自托管开始回本**，尤其随着出站流量或预发环境增多优势更明显 |
| **3. 多项目外包团队 / 工作室**<br>3 个生产应用（2× 4 GB + 1× 8 GB），共 100 GB 数据库，250 GB Storage，1 TB 非缓存出站流量 | **约 $325/月** *(不含 PITR)*<br>Pro ($25) + 2× Medium ($120) + Large ($110) − $10 抵扣 + 76 GB 磁盘 ($9.50) + 150 GB 存储 ($3.20) + 750 GB 出站 ($67.50) | **约 $60–$75/月**<br>2× Hetzner EU CPX31 或 1× 16 GB VPS (约 $35–$45) + R2/B2 备份 (约 $5–$10) + SMTP ($20) | **自托管成本大胜。** 固定硬件费用即可吸收多个技术栈和数 TB 流量 |
| **4. 强合规企业 / SOC2**<br>SOC2 Type II、SAML SSO、8 GB 独享 CPU、7 天 PITR | **约 $799+/月**<br>Team ($599) + Large ($110) − $10 抵扣 + 7 天 PITR ($100) | **VPS 费用 + 合规与 SRE 成本**<br>硬件仅约 $25–$65/月，但审计、SSO 与 7×24 轮值成本远高于此 | **留在 Supabase Team**，除非你本就维护着通过审计的 SOC2/ISO 基础设施 |

### Supabase Cloud 账单究竟在哪些地方飙升

一旦应用跨过早期流量阶段，以下三个计费项最容易让团队措手不及：

1. **按项目计费的 Dedicated Compute：** $10 的计算抵扣额度仅够覆盖一个共享 CPU 的 Micro 实例（1 GB 内存）。将生产数据库升级为独享 CPU 起步就是每项目 Medium（$60/月）或 Large（$110/月），而每增加一个预发项目就会多计费一台计算实例。
2. **非缓存出站流量（$0.09/GB）：** 数据库流量、API 查询、Auth、Edge Functions 以及未命中的 Storage 下载共用 250 GB 非缓存额度。产生 1 TB 非缓存 API 或媒体流量就会多出 $67.50/月的超额费用，而大多数 $10–$48/月的 VPS 套餐本身就包含 4 TB 到 20 TB 的月度流量。
3. **时间点恢复（PITR）与 Team 套餐：** 开启 7 天 PITR 需额外支付约 $100/月（$0.137/小时）；为了 SSO/SOC2 升级到 Team 套餐会让基础订阅从 $25/月跃升至 $599/月。此外，Compute 和 PITR 附加组件不受默认 Pro Spend Cap 上限约束。

## 自托管 Supabase 的隐性成本

直接拿 $100 的云账单去对比 $12 的 VPS 账单，会漏掉你依然必须支付的配套服务。自托管 Supabase 时，请为以下四项做好预算：

| 隐性成本项 | 实际月度费用 | 为什么重要 |
| --- | --- | --- |
| **异地备份存储（S3 / R2 / B2）** | **$1–$10/月** | 存在同一台 VPS 上的备份会随 VPS 一起消失。Cloudflare R2（$0.015/GB，零出站费）或 Backblaze B2（$0.006/GB）可将加密的 `.tar.zst` 归档异地保存。 |
| **事务型邮件（SMTP）** | **$0–$20/月** | 自托管 GoTrue Auth 需要可靠的外部 SMTP 服务商（Resend、Postmark、AWS SES）来发送注册验证、Magic Link 和密码重置邮件。切勿直接用 VPS IP 发 Auth 邮件。 |
| **控制平面与监控开销** | **$0 软件费**（Nitrobase 自托管免费）+ 内存余量 | 在同一台主机上同时运行 Supabase 和控制平面，生产环境需要 4 GB 内存以留出余量（预发环境可用 2 GB 内存 + 2 GB Swap）。 |
| **工程与维护时间** | **1–3 小时/月**（借助自动化） | 操作系统安全补丁、防火墙维护、审阅 Restore Drill 报告以及规划 Postgres 大版本升级仍由你的团队负责。 |

:::note[为什么运维工具会改写总成本账本]
裸跑 Docker Compose 往往在总拥有成本（TCO）上吃亏，因为工程师周末常常要花时间修坏掉的 `pg_dump` 脚本、误轮换的 `.env` 或过期的 TLS 证书。Coolify 和 Dokploy 等通用 PaaS 面板擅长部署应用，而 Nitrobase 专注于安全运维自托管后端：锁定官方 Supabase 版本（`v1.YY.MM`）、一致性备份编排、[自动化 Restore Drills](/docs/backup-recovery/restore-drills) 以及 AES-256-GCM 密钥管理，把每月维护开销压到最低。完整对比请参阅[《自托管 Supabase 选型对比：Nitrobase vs Coolify vs Dokploy》](/blog/nitrobase-vs-coolify-vs-dokploy-supabase)。
:::

## 自托管（以及 Nitrobase）不能替代什么

在迁离 Supabase Cloud 之前，请先评估你会放弃哪些托管保障：

- **基于持续 WAL 的时间点恢复（PITR）：** Nitrobase 执行的是一致性静默快照备份（`pg_dumpall` + Storage 数据卷 + `env.enc` 打包为 `.tar.zst`），而非按秒持续归档 WAL。你的 RPO（恢复点目标）等于备份计划间隔。
- **托管多可用区高可用：** Nitrobase 通过 SSH 管理多台 VPS 节点，但每个 Supabase 栈运行在单节点上，不提供自动跨区域故障转移。
- **开箱即用的合规认证：** 自托管意味着 SOC2、ISO 27001 和 HIPAA 的审计范围将落在你的组织与 VPS 服务商身上。
- **零运维宿主机加固：** 你仍需负责 Linux 自动安全更新、SSH 密钥管理、UFW/Cloudflare Tunnel 防火墙策略，以及在全新硬件上定期演练灾备恢复。

## 如何使用 Nitrobase Cloud Sync 从 Supabase Cloud 迁移到自托管

当账单测算明确偏向自托管时，风险最高的一步是在不破坏 Schema、不丢失 Storage 对象、不重复触发 `pg_cron` 任务的前提下迁移生产数据。

Nitrobase 内置了 [Supabase Cloud Sync](/docs/guides/supabase-cloud-sync)。Cloud Sync 是一个引导式的一次性导入/导出迁移引擎，而不是持续双向 CDC 复制。要以最小停机时间完成生产割接，建议先执行一次演练导入验证应用，再安排一个短暂的写入冻结维护窗口（通常 5–15 分钟，视数据库大小而定）完成最终导入与客户端端点切换。

![Nitrobase Supabase Cloud Sync 从 Supabase Cloud 迁移到自托管 VPS 的架构流程图](/uploads/blog-supabase-cloud-sync-migration-flow.jpg)

### 第 1 步：准备 VPS 并安全安装 Nitrobase

准备一台干净的 Ubuntu 22.04/24.04 或 Debian 12 VPS。生产环境运行 Supabase + Nitrobase 建议至少 4 GB 内存，并确保可用磁盘空间大于等于当前 Supabase Cloud 数据库与 Storage 总大小的 2.5 倍。

运行安装脚本前，先下载并审查内容（或在 GitHub 上查看带版本控制的 [scripts/install.sh](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)）：

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

如果你不希望在宿主机运行 Shell 脚本，可以使用 [VPS 快速入门指南](/docs/getting-started/quickstart-vps) 中介绍的官方 Docker 安装器镜像（`ghcr.io/aydengroup/nitrobase-installer:latest`）。

### 第 2 步：配置 Supabase 根 CA 证书（TLS `verify-full`）

Nitrobase 在 Cloud Sync 期间拒绝未经验证的数据库连接，并通过 `sslmode=verify-full` 连接 Supabase 的 Session Pooler。请将 Supabase 官方根 CA 证书（来自 [`supabase/cli`](https://github.com/supabase/cli) 的 `prod-ca-2021.crt` 和 `prod-ca-2025.crt`）放入 `certs/supabase-root-ca.pem`，通过 `CLOUD_SYNC_SUPABASE_CA_FILE` 指定 CA 证书包路径，或直接在连接表单中粘贴 PEM 内容。

### 第 3 步：连接你的 Supabase Cloud 项目

在 Nitrobase 控制台进入 **Settings → Cloud connections → Add connection**，选择 **Supabase**，并填写：

- **Project reference：** `https://<reference>.supabase.co` 中的 20 位项目 ID。
- **Personal access token：** 来自 Supabase Account → Access tokens（通过 Management API 读取项目元数据、Pooler 配置及 Edge Functions）。
- **Database password：** 来自 Project Settings → Database。
- **Storage S3 access key ID & secret（可选）：** 来自 Project Settings → Storage → S3 access keys，用于通过并行 `rclone` 复制 Storage 存储桶对象。
- **Pooler host（可选）：** 留空时自动检测。

点击 **Test connection**，在触碰任何数据之前先验证 Management API、PostgreSQL Session Pooler（TLS `verify-full`）和 Storage S3 的连通性。

### 第 4 步：执行前置检查与引导式导入

进入 **Apps → New App → Import from Supabase cloud**（需要 `app.sync` 权限）。在复制任何字节之前，Nitrobase 会自动执行前置检查：

- 统计源库的数据表、行数、Storage 存储桶和 Edge Functions 数量。
- 校验 PostgreSQL 主版本兼容性。
- 确认目标 VPS 的剩余磁盘空间 `>= 2.5×` 源数据总大小。

前置检查通过后，Nitrobase 会部署一个锁定的官方 Supabase 发布版本（`v1.YY.MM`），生成全新的加密密钥（`v1.26.04+` 起包含 ES256 非对称密钥），并按顺序执行迁移：

1. **数据库：** 使用主版本匹配的 PostgreSQL 客户端镜像执行转储与恢复（包含 CVE-2025-8714 `\restrict` 安全修复），妥善处理 Schema、角色与扩展，规避[《为什么仅靠 `pg_dump` 会让 Supabase 备份失效》](/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k)中提到的各类陷阱。
2. **Storage 对象：** 通过并行 `rclone` Worker 传输所有存储桶文件。
3. **Edge Functions：** 将函数代码包导入你的自托管栈。
4. **`pg_cron` 安全机制：** 默认以 `paused` 状态重建定时 `pg_cron` 任务（`CLOUD_SYNC_CRON_JOBS=paused`），防止割接期间重复触发旧 Webhook 或计费任务。

### 第 5 步：执行割接并配置备份

按以下清单操作，将停机时间压缩到一次短暂的维护窗口内：

1. **先做演练：** 在预发域名上完成第 3–4 步，将预发前端指向新的自托管 `SUPABASE_URL` 和密钥，全面验证 Auth、RLS 策略、Storage URL 以及 Edge Functions。
2. **短暂写入冻结割接：** 将生产应用切换为只读或维护模式，运行最终 Cloud Sync 导入，并更新前后端环境变量（`SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY` / `ANON_KEY`、`SUPABASE_SECRET_KEY` / `SERVICE_ROLE_KEY`）以及外部 SMTP 配置。
3. **恢复 `pg_cron` 并校验：** 在 Nitrobase 的 SQL Runner 中检查导入的 `pg_cron` 任务，更新其中硬编码的 URL，然后取消暂停。
4. **开启异地备份与 Restore Drills：** 立即配置定时 S3/R2/B2 备份，并启用 [自动化 Restore Drills](/docs/backup-recovery/restore-drills)，让 Nitrobase 定期将 `.tar.zst` 归档还原至隔离的纯数据库容器，校验每张表的行数与 Storage 数据卷。原理可参阅[《未经测试的备份只是一厢情愿》](/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8)。
5. **保留 Cloud 作为回滚安全网：** 在暂停或删除 Supabase Cloud 项目之前，建议保留 48–72 小时。如果你日后决定迁回，Nitrobase Cloud Sync 同样支持 **Export（导出）** 回一个空的 Supabase Cloud 项目。

关于导入后配置 Traefik v3 HTTPS、Cloudflare Tunnel 与加固版 Supabase 默认参数，请参阅[《5 分钟在任意 VPS 上自托管 Supabase》](/blog/how-to-self-host-supabase-on-vps)与 [Supabase 自托管文档](/docs/guides/supabase-self-hosting)。

## 常见问题

### 月账单达到多少时，自托管 Supabase 开始划算？
对大多数团队来说，临界点大约在 Supabase Cloud 月账单 $75–$100+ 左右——通常出现在升级 Dedicated Compute 附加组件（Medium $60/月或 Large $110/月）、同时运行预发和生产项目，或超出 250 GB 非缓存出站额度之后。如果单个项目月费低于 $30–$50，算上工程时间，Supabase Cloud Pro 往往更具性价比。

### Nitrobase 的 Supabase Cloud Sync 是零停机持续复制吗？
不是。Cloud Sync 是一个引导式的一次性导入/导出迁移引擎，而非持续 CDC 复制。对于生产负载，请先在预发环境做一次演练导入，再安排一个短暂的写入冻结维护窗口完成最终快照导入与 DNS/客户端密钥切换。

### 自托管 Supabase 需要什么规格的 VPS？
一套完整的自托管 Supabase 栈在空载时约占用 1–1.5 GB 内存。预发或测试环境最低需要 2 GB 内存 + 2 GB Swap；在同一台主机上同时运行 Nitrobase 与 Supabase 的生产环境，建议以 4 GB 内存（2–4 vCPU，80 GB+ NVMe）作为基线。

### 如果以后团队规模超出单台 VPS，还能迁回 Supabase Cloud 吗？
可以。Nitrobase 的 Cloud Sync 同时支持 **Import**（Supabase Cloud → 自托管）和 **Export**（自托管 → 空的 Supabase Cloud 项目），并在导出时提供停止写入服务的选项以确保快照一致性。

### 自托管 Supabase 是否自带自动备份和时间点恢复（PITR）？
自托管默认不包含 Supabase Cloud 托管的基于 WAL 的 PITR。使用 Nitrobase 后，你可以获得推送至 S3、Cloudflare R2 或 Backblaze B2 的定时 Supabase 感知快照备份（`pg_dumpall`、角色、Storage 数据卷与加密密钥），以及持续验证备份能否无错恢复的自动化 Restore Drills。
