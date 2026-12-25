---
title: "隐私政策"
description: "了解 Nitrobase 官网如何处理访客数据，以及自托管 Nitrobase 软件如何确保您的基础设施数据严格保留在您自己的服务器上。"
lastUpdated: "2026-11-27"
---

## 1. 概述

本隐私政策说明了以下两个部分的数据处理方式：

1. **Nitrobase 官方网站**（`https://nitrobase.app`），包括产品介绍页面、技术文档以及公开安装脚本（`https://nitrobase.app/install.sh`）。
2. **自托管 Nitrobase 软件**（`github.com/AydenGroup/nitrobase`），即您依据 **Functional Source License, Version 1.1, ALv2 Future License（`FSL-1.1-ALv2`）** 下载并运行在您自有服务器上的软件。

由于 Nitrobase 是 **100% 自托管**的控制面板，我们不提供任何收集您服务器凭据、数据库或应用数据的托管版 Nitrobase Cloud 服务。

## 2. 自托管 Nitrobase 软件（您的服务器，您的数据）

当您在自己的 VPS 或本地机器上安装并运行 Nitrobase 时：

- **零遥测、零回传：** Nitrobase **不会**向我们发送任何使用统计、服务器 IP 地址、账户信息、部署日志或崩溃报告。
- **完全本地所有权：** 所有面板用户账户、团队、SSH 密钥、服务器密码、环境变量、数据库记录、监控指标、审计日志与备份归档均严格保存在您自主控制的基础设施上。
- **静态软件加密：** 面板 PostgreSQL 数据库中存储的密钥以及应用备份中的 `env.enc` 均在您的服务器上采用带认证的 **AES-256-GCM** 与 **HKDF-SHA256**（Format `v3:`）加密，密钥源自您自行配置的 `ENCRYPTION_KEY`。便携式面板自备份归档（`.tar.gz.enc`）采用 OpenSSL **AES-256-CBC**（PBKDF2-SHA256，200,000 次迭代）并使用您的 `ENCRYPTION_KEY` 加密。我们绝不会访问您的 `ENCRYPTION_KEY` 或任何加密数据。

### 自托管实例发起的出站连接

您的自托管 Nitrobase 实例仅会直接从您的服务器向您启用或配置的功能所需的第三方服务发起出站网络请求：

- **版本与模板更新检查：** 查询 `RELEASE_REPO`（默认为 GitHub 上的 `AydenGroup/nitrobase`）以及上游模板 GitHub 仓库以检查新版本。您可以在 `.env` 中设置 `UPDATE_CHECK_ENABLED=false` 关闭更新检查，或将 `RELEASE_REPO` / `RELEASE_API_URL` 指向您的私有 Git 服务器。
- **容器镜像仓库：** 从 GHCR（`ghcr.io`）、Docker Hub 或您在应用/模板中声明的镜像仓库拉取 Docker 镜像。
- **TLS 与域名：** 在签发/续期 HTTPS 证书时联系 Let's Encrypt（ACME），以及在使用自动免费域名时使用 `sslip.io`。
- **用户主动配置的集成：** 直接连接您显式配置的备份存储目标（S3、Cloudflare R2、Backblaze B2）、Git 托管平台、Cloudflare Tunnel、通知渠道（SMTP、Discord、Slack、Telegram、Webhooks）或 Cloud Sync 服务商（Supabase Cloud、Appwrite Cloud）。

您所连接的每一项第三方服务均受其各自的隐私政策约束。

## 3. Nitrobase 官网（`https://nitrobase.app`）处理的信息

当您访问 `https://nitrobase.app` 或下载 `https://nitrobase.app/install.sh` 时：

- **标准托管与 CDN 日志：** 我们的网站托管与 CDN 基础设施（Cloudflare）可能会处理标准 HTTP 请求元数据（如 IP 地址、浏览器 User-Agent、请求 URL 与时间戳），用于安全防护、DDoS 缓解与服务稳定性保障。
- **本地偏好设置：** 您的浏览器会存储轻量的本地偏好设置（例如所选语言和深色/浅色主题）。
- **主动沟通信息：** 如果您向 `support@nitrobase.app` 发送邮件，或在网站上提交咨询表单或更新订阅，我们仅将您的联系方式用于回复您的问题或向您发送所请求的产品更新。

## 4. 我们如何使用网站信息

通过 `https://nitrobase.app` 收集的信息仅严格用于：

- 可靠、安全地提供技术文档、网站内容与安装脚本服务。
- 防范滥用、自动化攻击以及针对网站基础设施的未授权干扰。
- 回复您发送的技术支持、安全、授权许可或法律相关咨询。

我们**绝不出售、出租或交易**您的个人信息给任何第三方。

## 5. 数据保留与您的权利

- **自托管数据：** 您在自有服务器上全权控制 Nitrobase 实例内所有数据的保留周期、删除、备份与访问权限。
- **网站通信记录：** 您发送给我们的邮件或咨询仅在解决您的请求或履行法律义务所需期限内保留。
- **您的隐私权利：** 根据您所在司法管辖区的法律（包括 GDPR 与 CCPA），您有权请求访问、更正或删除您通过邮件向我们提供的任何个人联系信息。

## 6. 本政策的变更

我们可能会不时更新本隐私政策，以反映网站变更或法律要求调整。任何更新都将发布在本页面并同步更新 `最后更新` 日期。

## 7. 联系我们

如果您对本隐私政策有任何疑问，或希望行使您的隐私权利，请通过以下方式联系我们：

- **电子邮箱：** support@nitrobase.app
- **GitHub：** https://github.com/AydenGroup/nitrobase
- **官方网站：** https://nitrobase.app
