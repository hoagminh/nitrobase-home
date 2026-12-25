---
title: "我想在 VPS 上用 HTTPS，但不想开放 80 和 443 端口"
description: "在自己的 VPS 上部署应用，最后往往都要走一遍相同的清单：把域名指向服务器……"
publishedAt: "2026-11-11"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "cloudflare"
  - "docker"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7pilbedcqdcaxjmxgy28.png"
featured: false
draft: false
---

在自己的 VPS 上部署应用，最后往往都要走一遍相同的清单：

- 把域名解析指向服务器；
- 开放 `80` 和 `443` 端口；
- 配置反向代理；
- 签发 HTTPS 证书；
- 确认防火墙没有拦截请求。

这些步骤都很常见。但有时候，我根本不想让服务器直接接受任何公网 Web 流量。

也许这台 VPS 躲在 NAT 后面；也许所在网络不允许入站端口；也许我希望请求先经过 Cloudflare Access 鉴权，再触达内部管理后台；又或者我单纯不想让服务器的公网 IP 成为绕过前置防护的第二条通路。

这就是 Nitrobase 引入 **Cloudflare Tunnel 支持** 的初衷。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。这个功能并不是要掩盖网络底层的工作原理，而是把另一条部署路径变得可重复、可标准化：由 VPS 主动向外发起连接，通过私有代理入口路由流量，并在服务器不需要公网 Web 访问时彻底关闭 `80` 和 `443` 端口。

## 改造前后的架构对比

在传统的公网路由模式下，浏览器直接连接到 VPS：

```text
🌍 Browser
    │
    │ HTTPS :443
    ▼
┌──────────────────── VPS ────────────────────┐
│  Public port 443                            │
│       │                                     │
│       ▼                                     │
│    Traefik ───────────────► Application     │
└─────────────────────────────────────────────┘
```

切到纯隧道（tunnel-only）路由后，首跳连接的方向发生了反转：

```text
🌍 Browser
    │
    ▼
☁️ Cloudflare edge
    │
    │ Existing outbound tunnel
    ▼
┌──────────────────── VPS ────────────────────┐
│  cloudflared                                │
│       │ private Docker network              │
│       ▼                                     │
│  Traefik :8081 ──────────► Application      │
│                                             │
│  Public :80 / :443  ✕ closed                │
└─────────────────────────────────────────────┘
```

VPS 不再需要在公网 Web 端口上被动等待新的入站连接。服务器上运行的 `cloudflared` 连接器会主动向 Cloudflare 建立出站连接，外部请求则沿着这条已建立的隧道回传进来。

这就是核心思路。而真正让它在实践中好用的，是私有内网那一跳的细节设计。

## 为什么不直接把隧道指到每个容器？

一个应用往往包含多个服务。Supabase、Appwrite 以及许多 Docker Compose 项目，都不是“一个容器、一个端口”能代表的。

Nitrobase 已经在使用 Traefik 决定哪个域名归属哪个服务。如果在每条隧道主机名里再重写一遍这套路由逻辑，我就得同时维护两套割裂的路由配置。

因此，Nitrobase 为 Traefik 单独开设了一个私有隧道入口。Cloudflare 只需把主机名统一转发到：

```text
http://nitrobase-traefik:8081
```

随后由 Traefik 根据请求的域名匹配对应路由，把流量转发给正确的应用服务。

整条路径变为：

```text
hostname → Cloudflare Tunnel → private Traefik route → application
```

这样一来，公网路径和隧道路径就能共用同一套应用级路由模型，同时完全不在宿主机上暴露隧道入口端口。

## 我最在意的隔离细节

`cloudflared` 容器不需要加入每一个应用的 Docker 网络。

它只加入一条与 Traefik 共享的专用私有网络，再由 Traefik 完成通往目标应用的最后一跳。

| 组件 | 它能访问的范围 |
|---|---|
| Cloudflare edge | 已注册的隧道连接器 |
| `cloudflared` | Traefik 的私有隧道入口 |
| Traefik | 已配置路由的应用 |
| 应用容器 | 仅限分配给该应用的网络 |

这种隔离让连接器只专注做好一件事：把请求送到反向代理，而不会变成一个能直连所有后端服务的超级容器。

## Tunnel-only 模式：把第二扇门彻底关上

Cloudflare Access 可以保护某个主机名，但前提是流量必须经过 Cloudflare。

如果同一个应用依然可以通过 VPS 公网 IP 直接访问，访客就可能直连源站从而绕过那层防护。具体风险取决于域名、代理规则和防火墙配置，但架构上确实存在两扇门：

```text
Door A: Cloudflare → Access policy → Tunnel → Application
Door B: Public VPS IP → Traefik → Application
```

针对只应保留 Door A 的服务器，Nitrobase 提供了 **Tunnel only** 选项。开启该模式后，Traefik 仅保留私有隧道入口，不再在宿主机上发布 `80` 和 `443` 端口。

```text
Door A: ✅ available
Door B: 🔒 not published
```

比起“加了一条隧道，却把原来的公网入口原封不动留着”，这样做才有实质意义。

## Nitrobase 帮你配置什么——以及它刻意不碰什么

我选择了 connector token 的接入方式，而不是向用户索要广泛的 Cloudflare 账号 API 权限。

整个配置清晰地拆分在两边：

### 在 Cloudflare 侧

1. 创建一个远程托管的隧道（remotely managed tunnel）。
2. 复制它的 connector token。
3. 为应用域名添加一条 Public Hostname。
4. 将其 Service 指向 `http://nitrobase-traefik:8081`。

### 在 Nitrobase 侧

1. 打开 **Server → Settings → Cloudflare Tunnel**。
2. 粘贴 connector token。
3. 启用隧道。
4. 按需勾选 **Tunnel only**。
5. 将应用域名标记为 **Via Cloudflare Tunnel**。

Nitrobase 不会调用 Cloudflare API 去替你创建隧道、修改 DNS 记录或配置 Access 策略。它只负责加密保存 connector token、启动 `cloudflared` 容器，并在 VPS 上配置好私有路由路径。

我很喜欢这种权限边界：token 的能力非常收敛，只能连接这一条隧道，而不是一把能操控整个 Cloudflare 账号的万能 API Key。

## 一个虽小却很关键的状态检查

`cloudflared` 容器处于运行状态，并不代表隧道已经成功连上。

如果 token 被吊销或填错，容器进程依然可能活着，只是在后台不断向 Cloudflare 边缘节点注册失败。这和我之前写过的监控问题如出一辙：**running 不等于 healthy**。

Nitrobase 会检查连接器的就绪端点，并明确展示以下状态：

- connecting；
- connected；
- failing；
- stopped；
- not configured。

这能帮你一眼区分“容器确实在跑”和“边缘节点真的能把流量送进来”。

## 开放公网端口，还是走隧道？

两种方案没有绝对的优劣。

| 问题 | 公网 Traefik 端口 | Cloudflare Tunnel |
|---|---:|---:|
| 是否需要入站 `80/443` | 是 | 否 |
| 不依赖 Cloudflare 能否工作 | 是 | 否 |
| 能否隐藏源站 Web 端口 | 否 | 可以（配合 tunnel-only 模式） |
| 是否引入外部网络依赖 | 否 | 是 |
| 与 Cloudflare Access 契合度 | 可行，但需小心防源站绕过 | 天然契合 |
| 公开网站的最简路径 | 通常是 | 未必 |

对于追求直接可控、尽量少外部依赖的公开网站，通过 Traefik 提供常规 HTTPS 往往依然是更简单的选择。

而对于内部管理后台、NAT 后的 Homelab，或者不希望开放公网入站端口的服务器，隧道方案可以干净利落地解决这个非常具体的问题。

## 切换前的检查清单

在把应用切到 tunnel-only 模式之前，我会逐项确认：

- 隧道状态显示 **Connected**。
- Public Hostname 已正确指向 `http://nitrobase-traefik:8081`。
- 域名已在 Nitrobase 中标记为 **Via Cloudflare Tunnel**。
- 通过公网域名访问应用能够正常响应。
- 所有 Cloudflare Access 策略均按预期生效。
- 仍保留另一条访问 VPS 的途径（通常是 SSH）。
- 只有全部确认无误后，再关闭公网 Web 端口。

顺序非常重要。如果在验证隧道连通之前就先关掉原公网入口，一次网络加固就会瞬间变成一场本可避免的故障。

## 这个功能真正想解决的问题

这个功能并不是为了宣称“隧道一定比公网反向代理更安全”。安全性取决于整体配置，而不取决于是否引入了某个单一组件。

它要解决的是一个更具体的问题：

> 当直接入站 Web 流量不可用或不希望开放时，我该如何从自己的 VPS 发布应用，同时又不必为每个容器额外维护第二套路由？

Nitrobase 以 Cloudflare Tunnel 作为传输通道，以私有 Traefik 入口作为路由边界，并在不再需要公网 Web 路径时用 tunnel-only 模式将其关闭。

它目前仍是 Beta 功能，不同的防火墙、VPS 网络环境、Cloudflare 策略以及应用行为都会暴露出更多需要打磨的边界情况。

但我想要的结果很简单：应用依然运行在我自己掌控的基础设施上，而流量进入它的路径，则严格贴合我真正期望的网络边界。

Nitrobase 源代码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
