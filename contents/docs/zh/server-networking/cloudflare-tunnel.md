---
title: Cloudflare Tunnel 集成
description: 通过 Cloudflare Tunnel 和 Traefik 的隔离隧道入口发布应用，无需开放 80 或 443 端口。
---

托管服务器可以通过 [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) 发布应用，而无需对外暴露公网 `80` 和 `443` 端口。Nitrobase 只需要隧道连接器令牌（connector token）——它绝不会调用 Cloudflare API，也不会存储你的 Cloudflare 账号凭据。

## 配置步骤

1. 在 **Cloudflare Zero Trust** 控制台中，进入 **Networks → Tunnels**，创建一个远程托管隧道（`cloudflared`），并复制其连接器令牌。
2. 在 Nitrobase 中，打开 **Server → Settings → Cloudflare Tunnel**：
   - 粘贴连接器令牌（以 `0600` 权限保存在 `/etc/nitrobase/tunnel/cloudflared.env` 中，并加密存储在 PostgreSQL 内）。
   - 启用该隧道。
   - 可选：启用 **Tunnel only** 模式，使 Traefik 不再在宿主机防火墙上绑定公网 `80`/`443` 端口。
3. 在 Cloudflare Zero Trust 中，为每个域名添加一条 **Public Hostname**，指向以下服务地址：
   ```text
   http://nitrobase-traefik:8081
   ```
4. 在 Nitrobase 中，前往应用的 **Domains** 标签页，将该域名标记为 **Via Cloudflare Tunnel**。

## 网络隔离架构

Nitrobase 将隧道流量隔离在专用的私有 Docker 网络（`nitrobase-tunnel`，默认子网 `172.31.254.0/29`）中，该网络**仅**由 `nitrobase-traefik`（绑定到 `172.31.254.2:8081`）和 `nitrobase-cloudflared` 共享：

- 位于 `nitrobase-network` 上的应用容器无法访问隧道入口点。
- 通过隧道路由的域名仅绑定到私有的 `:8081` 入口点，因此任何人都无法通过直接向服务器公网 IP 的 `80`/`443` 端口发送请求来绕过 Cloudflare Access 或 WAF。
- Nitrobase 会探测 `cloudflared` 内部的 `/ready` 指标端点（`CLOUDFLARED_METRICS_PORT`，默认 `20241`），以实时报告隧道连接器的状态。

:::tip[无需开放任何 Web 端口]
启用 **Tunnel only** 模式后，你可以在 VPS 防火墙中完全封禁 `80` 和 `443` 端口——系统仅需允许 `cloudflared` 发起出站连接即可。
:::
