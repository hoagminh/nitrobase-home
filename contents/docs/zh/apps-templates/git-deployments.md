---
title: Git 仓库部署
description: 使用 Dockerfile、Railpack 或静态站点构建器从 Git 分支构建和部署应用，并支持推送 Webhook 自动部署。
---

直接从任意 Git 仓库（GitHub、GitLab、Gitea/Forgejo 或自建 Git 服务器）部署你的 Web 应用、API 和静态站点，并在代码推送时自动触发构建。

## 支持的构建器

Nitrobase 既可以在向导检查仓库时（**Check repository**）自动识别构建器，也支持你手动指定：

| 构建器 | 默认端口 | 工作原理 |
| :--- | :---: | :--- |
| **Dockerfile** | `3000` | 构建仓库中的 `Dockerfile`，支持自定义 Dockerfile 路径、构建目标（build target）和构建参数（build arguments）。 |
| **Railpack** | `3000` | 使用 [Railpack](https://railpack.com)（`v0.40.1` + BuildKit 前端）自动识别语言与框架（Node、Python、Go、PHP、Ruby、Java、Rust 等），无需 `Dockerfile` 即可构建生产级容器镜像。 |
| **Static site** | `80` | 在构建容器（默认 `node:22-alpine`）中运行构建命令，并使用轻量级静态 Web 服务器（`joseluisq/static-web-server`）托管输出目录。 |

## 从 Git 部署

1. 进入 **Apps → New App → From Git repository**。
2. 输入仓库地址（HTTPS 或 SSH）。对于使用 SSH 的私有仓库，Nitrobase 可以生成专用的 **Deploy Key** 供你添加到 Git 托管平台。
3. 点击 **Check repository** 以检查分支并自动识别构建器。
4. 选择目标 **Branch**、**Builder**、容器暴露端口、环境变量以及可选的自定义域名。
5. 点击 **Deploy**。Nitrobase 会在隔离的一次性容器（`alpine/git`）中克隆该分支，通过每台服务器专属的 BuildKit 构建器（`nitrobase-builder`）构建镜像（支持配置内存/CPU/超时限额，默认 `2048 MB` 内存、`2` 核 CPU、`20 min` 超时），并在健康检查通过后滚动上线新容器。

## 推送 Webhook（Push 自动部署）

每个 Git 应用都可启用 **Push Webhook**（`/api/hooks/git/<hookId>`），兼容 GitHub、GitLab、Gitea/Forgejo 以及通用 HMAC 签名 Webhook：

- **防抖（Debounce）：** 短时间内的连续推送会经过防抖合并（`WEBHOOK_DEBOUNCE_MS`，默认 `10s`），仅针对最新提交执行构建。
- **防重放与限流保护：** 系统会校验 Delivery ID 防止重放攻击（7 天 TTL），并对每个 IP 和 Webhook 实施速率限制（每分钟 `30` 次请求）。
- **构建历史与回滚：** 默认每个应用保留最近 `5` 个成功构建的镜像（`GIT_KEEP_IMAGES`，最高可配置为 `50`），方便快速回滚到先前的提交。
- **缓存清理：** 每次构建完成后自动清理 BuildKit 缓存，使其保持在 `BUILD_CACHE_KEEP_MB`（默认 `4096 MB`）以内。
