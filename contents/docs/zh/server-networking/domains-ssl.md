---
title: 域名与 SSL（Traefik v3）
description: 自动配置免费 sslip.io HTTPS 域名、支持 Let's Encrypt 的自定义域名、DNS 检测及证书监控。
---

Nitrobase 使用 **Traefik v3**（`nitrobase-traefik`），并在 `/etc/nitrobase/traefik/dynamic/app-<key>.yml` 下维护扁平化的动态路由文件，使路由变更无需重启代理即可立即生效。

## 免费自动域名（`sslip.io`）

当你部署一个需要路由的应用且未指定自定义域名时，Nitrobase 会自动分配一个免费的 `*.sslip.io` 域名（可通过 `FREE_DOMAIN_PROVIDER` 配置），指向服务器的公网 IP，并自动签发 Let's Encrypt HTTPS 证书。

## 添加自定义域名

1. 在你的 DNS 服务商处创建一条 **A 记录**（或 CNAME 记录），将域名（例如 `app.example.com`）指向服务器的公网 IP 地址。
2. 在 Nitrobase 中打开应用，进入 **Domains** 标签页并添加该域名。
3. Nitrobase 会执行 DNS 检测并写入更新后的 Traefik 动态路由文件，Traefik 随后会自动向 Let's Encrypt 申请 TLS 证书（使用 `ACME_EMAIL`，默认为实例管理员邮箱）。
4. 部署应用或变更路由后，Nitrobase 会在 `DOMAIN_RECHECK_DELAY_MS`（默认 `20s`）后自动重新检查域名可达性与 TLS 状态。

## 多服务与路径路由

模板可以在 `[[domains]]` 中声明多个路由服务及路径前缀：

- **主域名：** 分配给主服务（例如 `app.example.com`）。
- **二级子域名：** 其他服务会获得 `<subdomain>.<domain>`（例如，RustFS 将 S3 API 路由到 `app.example.com`，将控制台路由到 `console.app.example.com`）。
- **基于路径的路由：** 同一主机名下的多个服务可挂载在不同的路径前缀下（采用最长前缀匹配）——例如，Appwrite 将控制台路由到 `/`，API 路由到 `/v1`，Realtime 路由到 `/v1/realtime`。
- **Basic Auth：** 模板可以声明 `basic_auth` 中间件，底层使用 bcrypt 哈希凭据（`0600` 权限文件）。
- **附加域名策略：** 某些应用（例如对鉴权敏感的后端）如果仅支持在主域名上登录，会在尝试为服务添加额外域名时发出警告或拒绝添加。

## 证书过期监控

Nitrobase 每天会扫描所有托管域名的 TLS 证书（`CERT_SCAN_CRON`，默认 `23 6 * * *`）；若证书即将过期（处于 `CERT_EXPIRY_WARNING_DAYS` 范围内，默认 `14` 天），会触发 `cert.expiring` 通知事件；若续期失败，则会触发 `cert.error` 事件。

## 面板域名（为 Nitrobase 启用 HTTPS）

你可以在安装时（使用 `--domain panel.example.com`）或稍后在 **Settings → Instance → Panel domain** 中为 Nitrobase 面板本身配置自定义 HTTPS 域名。启用后，请在 `.env` 中设置 `PANEL_BIND=127.0.0.1:3000`，从而不再在宿主机上直接暴露明文 HTTP 端口。
