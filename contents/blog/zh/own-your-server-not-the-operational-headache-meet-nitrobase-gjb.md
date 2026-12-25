---
title: "掌控你的服务器，告别运维头疼：认识 Nitrobase"
description: "租一台 VPS 很容易，真正的工作始于如何让上面运行的一切保持稳定可靠。你一开始……"
publishedAt: "2026-11-06"
author: "nitrobase"
category: "announcement"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "webdev"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fpwwzo2fiz85s6qdek77m.png"
featured: false
draft: false
---

租一台 VPS 很容易，真正的工作始于如何让上面运行的一切保持稳定可靠。

你一开始只是跑了一个小应用和一个数据库。很快，你就开始维护 Docker Compose 文件、配置反向代理、续期证书、设置定时备份、盯着磁盘使用率，还要祈祷下一次容器更新不会把生产环境搞挂。

托管平台解决了其中大部分麻烦，但它们同时也掌控了底层基础设施、定价权，有时甚至决定了你数据的存放位置。

如果你既能保留自己的服务器，又能获得接近托管平台的工作流体验呢？

这正是 **Nitrobase** 致力于解决的问题。

## 面向自有基础设施的 PaaS

Nitrobase 是一个运行在你自有基础设施上的 fair-source 平台即服务（PaaS）。它通过 SSH 连接到 Linux VPS，完成服务器初始化，并为你提供用于部署与运维应用的 Web 界面。

基础体验刻意保持简洁：

1. 使用 SSH 密钥连接一台 VPS。
2. 选择应用模板、Git 仓库或 Docker Compose 项目。
3. 点击部署，获得一个 HTTPS 访问端点。

在这三个步骤背后，Nitrobase 接管了重复性的运维工作：Docker 与 Traefik 配置、路由、证书、密钥、健康检查、备份、监控、更新以及恢复工作流。

你依然掌控机器和数据，而 Nitrobase 让运维不再依赖繁琐的手工操作。

## 一键部署完整后端

Nitrobase 内置了常见自托管软件与后端服务的模板，包括：

- Supabase
- Appwrite
- PocketBase
- PostgreSQL、MySQL、MariaDB、MongoDB 与 Valkey
- n8n
- Plausible 与 Umami
- RustFS

这些模板远不只是运行一个容器镜像的快捷方式。它们可以自动生成所需密钥、配置路由、暴露正确的管理界面，并定义应用数据应当如何备份。

你也可以直接从 Git 仓库部署自己的应用。Nitrobase 支持 Dockerfile、Railpack 构建以及静态站点，并可在指定分支变更时自动重新部署。

如果已经有现成的 `docker-compose.yml`？同样可以直接导入使用。

## 无需反复搭建相同的 HTTPS 反向代理

每个新的 VPS 项目似乎都绕不开同一份清单：

- 配置反向代理；
- 创建 DNS 记录；
- 申请证书；
- 将流量转发到正确的容器；
- 六个月后还要努力回忆当初是怎么配的。

Nitrobase 使用 Traefik 负责路由，并提供免费的 `sslip.io` HTTPS 地址以便即时测试。生产应用则可绑定自定义域名并自动签发 Let's Encrypt 证书。

对于不希望直接暴露 80 和 443 端口的部署场景，也原生支持 Cloudflare Tunnel。

最终你得到的是一套可复用的域名工作流，而不是一堆东拼西凑的一次性服务器配置。

## 懂数据库的备份

在数据库正在活跃写入时直接拷贝容器数据卷，并不等于拥有一份可靠的备份。

Nitrobase 支持数据库感知的应用备份。它可以先停止写入服务、创建干净的数据库转储、打包所需的数据卷，并将结果发送至：

- Amazon S3 或兼容对象存储；
- Cloudflare R2；
- Backblaze B2；
- 本地或远程服务器目录。

备份支持定时计划与保留策略，既可以就地恢复，也可以用于还原成一个独立的新应用。

Nitrobase 还能为控制面板自身状态创建加密的自备份，在管理服务器需要重建时提供可靠的恢复路径。

## 更新应当留有退路

更新容器不该逼着你在“放任漏洞”和“冒着停机风险升级”之间二选一。

Nitrobase 可以检查模板、数据库镜像和 Git 分支的可用更新。在应用更新前，它会自动创建备份；部署完成后执行健康检查；如果新版本启动失败，Nitrobase 会自动将应用回滚。

团队还可以将补丁或次版本更新安排在指定的维护窗口内执行。

这并不能消除所有部署风险，但它把更新变成了一个可见、可重复且具备恢复路径的流程。

## 将应用迁移到另一台 VPS

服务器总会有变动。项目可能会超出第一台机器的承载能力，需要更换机房区域，或者迁移到另一家服务商。

Nitrobase 内置了在纳管服务器之间迁移应用的工作流：它先备份应用，在目标服务器上恢复并验证新部署，只有在目标节点确认健康后才会清理源服务器上的副本。

如果迁移失败，Nitrobase 会清理不完整的目标副本，并重新启动源服务器上的原应用。

这让服务器迁移成为一项受控操作，而不是深夜敲下的一连串手动命令。

## 内置监控与告警

成功部署只是运维应用的起点。

Nitrobase 持续追踪服务器与容器的健康状态，包括 CPU、内存、磁盘使用率、重启循环、服务停止以及 OOM（内存溢出）事件。

告警可通过邮件、Telegram、Discord、Slack 或自定义 Webhook 发送，目标是让故障在用户反馈之前就进入你的视野。

## 面向自定义负载的安全护栏

允许导入任意 Compose 文件非常强大，但也伴随着风险。一个特权容器或不受限制的宿主机挂载就可能危及整台服务器。

Nitrobase 会对应用市场模板和用户提交的 Compose 项目执行安全检查：拒绝特权容器、禁止越过应用目录的不安全宿主机挂载，并拦截保留的网络或路由配置。

凭据、SSH 密钥和备份密钥均静态加密存储。面向团队协作，Nitrobase 还提供基于角色的访问控制（RBAC）、双因素认证（2FA）、审计日志以及带作用域的 API 令牌。

## Nitrobase 适合谁？

Nitrobase 面向希望掌控自有基础设施、却不想从零手工搭建一套运维平台的人：

- 在高性价比 VPS 上运行产品的独立开发者；
- 需要掌控基础设施成本或数据驻留位置的初创公司；
- 在多台客户服务器上管理应用的外包团队与代理机构；
- 自托管 Supabase、Appwrite、PocketBase、数据库或内部工具的团队；
- 喜欢自托管、但不想让每次部署都变成编写 Shell 脚本工程的开发者。

它不会假装基础设施不存在。机器依然归你所有，你依然需要理解自己的恢复方案。它的目标是让日常运维变得清晰、可重复且更安全。

## 体验 Nitrobase Beta

Nitrobase 目前支持 AMD64 和 ARM64 架构的 Linux 服务器，控制面板建议配置约 2 GB 内存。

本项目采用 FSL-1.1-ALv2 fair-source 许可协议。你可以将其用于个人项目、公司内部或客户项目，自由使用、修改和自托管，唯独不得用于提供竞争性产品或服务。每个发布版本在两年后将自动转为 Apache License 2.0。

- GitHub：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)

如果 Nitrobase 解决了你在自托管过程中遇到的问题，欢迎试用 Beta 版本、提交 Issue，或在 GitHub 上点一颗 Star。在这个阶段，来自真实 VPS 部署环境的反馈尤为宝贵。
