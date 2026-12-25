---
title: 反向代理与可信请求头
description: 在 Traefik 或 Cloudflare 后方配置 TRUST_PROXY、TRUSTED_PROXY_HOPS、APP_URL 及 HSTS 安全响应头。
---

当 Nitrobase 运行在反向代理之后——例如其自身的 Traefik v3 面板路由、外部代理或 Cloudflare——入站 TCP 连接来自代理服务器而非终端用户。

## 配置 `TRUST_PROXY` 与 `TRUSTED_PROXY_HOPS`

为确保登录限流、API 速率限制、审计日志以及安全告警（`security.new_login`）能够准确记录真实的客户端 IP 地址，请按如下方式配置：

```bash
APP_URL=https://panel.example.com
TRUST_PROXY=true
TRUSTED_PROXY_HOPS=1
```

- **`TRUST_PROXY`（默认 `false`）：** 仅当发往 Nitrobase 的**所有**请求都必须经过可信反向代理时（例如已设置 `PANEL_BIND=127.0.0.1:3000`），才应开启此选项。如果仍允许明文直连访问，客户端就可以伪造 `X-Forwarded-For` 请求头。
- **`TRUSTED_PROXY_HOPS`（默认 `1`，范围 `1–5`）：** 位于 Nitrobase 前方并向 `X-Forwarded-For` 追加地址的可信代理层数。Nitrobase 会从**右侧**起按该层数读取真实 IP，并忽略客户端在更左侧发送的任意内容。
  - 仅位于 Nitrobase 自身 Traefik 面板路由之后：`TRUSTED_PROXY_HOPS=1`。
  - 位于 Cloudflare + Traefik 之后：`TRUSTED_PROXY_HOPS=2`。
- **`APP_URL`：** 设置为面板的公网 `https://` 地址。仅当 `APP_URL` 以 `https://` 开头时，Nitrobase 才会将会话 Cookie 标记为 `Secure`；此外，邀请链接、通知消息中的绝对链接以及 OpenAPI 服务器地址也会使用该值。

## 安全响应头中间件（Traefik）

Nitrobase 在 `/etc/nitrobase/traefik/dynamic/middlewares.yml` 中为所有路由应用维护了一个共享的 `secure-headers` 中间件，其中包括 HTTP 严格传输安全（HSTS）：

- `TRAEFIK_HSTS_SECONDS`（默认 `31536000`，即 1 年）
- `TRAEFIK_HSTS_PRELOAD`（默认 `true`；如果未来某些应用域名可能需要回退到明文 HTTP，请将其设为 `false`，因为浏览器的 HSTS 预加载列表一旦加入便很难撤销）
