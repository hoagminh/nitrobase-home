---
title: "服务条款"
description: "Nitrobase 网站使用条款、FSL-1.1-ALv2 软件许可摘要、第三方模板说明与免责声明。"
lastUpdated: "2026-11-27"
---

## 1. 适用范围与协议

本服务条款（以下简称“本条款”）规范您对 **Nitrobase** 官方网站（`https://nitrobase.app`）、技术文档及公开安装脚本（`https://nitrobase.app/install.sh`）的使用。

您对 **Nitrobase 软件**（`github.com/AydenGroup/nitrobase`）的下载、安装、修改、再分发与使用，受 [`LICENSE.md`](https://github.com/AydenGroup/nitrobase/blob/main/LICENSE.md) 中包含的 **Functional Source License, Version 1.1, ALv2 Future License（`FSL-1.1-ALv2`）** 约束。**若本条款与 `LICENSE.md` 就您对 Nitrobase 软件享有的权利存在任何冲突，均以 `LICENSE.md` 为准。**

## 2. 软件许可协议（`FSL-1.1-ALv2`）

Nitrobase 是 **Fair Source** 软件（Copyright © 2026 Jimmy Phong），基于 `FSL-1.1-ALv2` 发布：

- **允许用途（Permitted Purposes）：** 在遵守 `LICENSE.md` 条件的前提下，您可以出于除竞争性用途（Competing Use）以外的任何目的使用、复制、修改、创建衍生作品、自托管和再分发 Nitrobase——包括个人或公司内部使用、非商业教育、非商业研究，以及您使用 Nitrobase 为客户提供的专业服务。
- **禁止竞争性用途（No Competing Use）：** 您**不得**在替代 Nitrobase、替代我们基于 Nitrobase 提供的其他产品或服务，或提供与 Nitrobase 相同或实质相似功能的商业产品或服务中向他人提供 Nitrobase。
- **未来自动转换为 Apache 2.0：** Nitrobase 的每个发行版本在其公开发布满两周年之日起，将自动转为 **Apache License, Version 2.0** 许可。
- **再分发与署名：** 任何再分发的副本、修改版或衍生作品必须包含 `LICENSE.md` 的副本或链接，并保留所有版权声明。
- **专利与商标：** `LICENSE.md` 包含面向允许用途的专利许可（若对本软件提起专利诉讼，该许可将终止）。除为展示许可详情及标明 Nitrobase 为软件来源所必需的情况外，`LICENSE.md` 与本条款均不授予您使用 **Nitrobase** 名称、标志或商标的任何权利。

## 3. 自托管基础设施责任

Nitrobase 是完全运行在您自有或租用基础设施上的自托管软件。您需自行承担以下责任：

- **第三方托管与云服务费用：** 向第三方服务商支付的所有 VPS、带宽、存储（S3/R2/B2）、DNS 及域名费用。
- **密钥与访问控制：** 妥善保管您的 `.env` 文件、`ENCRYPTION_KEY`、`SESSION_SECRET`、`SETUP_TOKEN`、SSH 密钥、`nbk_...` API/MCP Token、团队 RBAC 角色及双因素认证（2FA）。若丢失 `ENCRYPTION_KEY`，已存储的密钥与加密备份将无法解密。
- **备份与灾难恢复：** 配置异地备份、定期演练恢复流程，并在升级生产系统前验证数据库迁移。
- **系统运维与合规：** 维护宿主机操作系统安全更新、防火墙规则，并确保您所托管的应用与数据符合相关法律法规。

## 4. 第三方软件与模板

Nitrobase 协助您部署各类第三方应用、数据库与工具，包括 Supabase、Appwrite、PocketBase、PostgreSQL、MySQL、MariaDB、Valkey、MongoDB、n8n、Plausible、Umami、RustFS、Docker、Traefik、rclone、Railpack 与 Cloudflare Tunnel。

- 每个第三方项目均受其**自身许可协议**约束（例如 Apache 2.0、MIT、PostgreSQL、BSD-3-Clause、GPL-2.0、AGPL、Sustainable Use License，或 MongoDB 的 **SSPL-1.0**——该协议并非 OSI 认证的开源协议）。
- 您有责任自行审阅并遵守您所部署或连接的每一项第三方模板、容器镜像或云服务（如 Supabase Cloud、Appwrite Cloud）的许可协议与服务条款。

## 5. 网站合理使用规范

在使用 `https://nitrobase.app` 及其分发端点（如 `/install.sh`）时，您同意不从事以下行为：

- 违反适用法律法规使用本网站。
- 发起拒绝服务攻击（DDoS）、滥用自动化抓取，或试图破坏、干扰本网站托管基础设施。
- 虚假宣称与 Nitrobase 存在关联，或分发冒充官方 Nitrobase 版本的篡改安装脚本。

本条任何内容均不限制 `FSL-1.1-ALv2`（或满两年转换后的 Apache 2.0）明确授予您针对 Nitrobase 软件的任何权利。

## 6. 知识产权

- **Nitrobase 软件与文档：** 依据 `LICENSE.md` 按 `FSL-1.1-ALv2` 许可授权（Copyright © 2026 Jimmy Phong）。
- **商标与品牌资产：** Nitrobase 名称、标志及品牌资产仍归 Nitrobase 版权所有者独占所有。
- **您的应用与数据：** 您对自身的源代码、数据库、数据结构、文件与部署保留 100% 的所有权和知识产权。

## 7. 免责声明

NITROBASE 网站、技术文档、安装脚本、模板与软件均按**“现状”（"AS IS"）**及**“可用”（"AS AVAILABLE"）**基础提供，不附带任何明示或暗示的担保，包括但不限于适销性、特定用途适用性、所有权、正常运行时间或不侵权的担保。

## 8. 责任限制

在适用法律允许的最大范围内，在任何情况下，NITROBASE、其版权所有者、贡献者或关联方均不对您因本网站或本软件引起或与之相关的任何损害承担责任，包括任何间接、附带、特殊、后果性或惩罚性损害，或数据丢失、利润损失或服务器停机，即使已被告知可能发生此类损害。

## 9. 本条款的变更

我们可能会不时更新本网站服务条款，并在本页面发布修订版本及更新 `最后更新` 日期。任何已发布的 Nitrobase 软件版本的许可协议仍受 `FSL-1.1-ALv2` 条款（包括其不可撤销的两年后自动转为 Apache License 2.0 的条款）约束。

## 10. 联系我们

如果您对本服务条款或 Nitrobase 许可协议有任何疑问，请联系我们：

- **电子邮箱：** support@nitrobase.app
- **GitHub：** https://github.com/AydenGroup/nitrobase
- **官方网站：** https://nitrobase.app
