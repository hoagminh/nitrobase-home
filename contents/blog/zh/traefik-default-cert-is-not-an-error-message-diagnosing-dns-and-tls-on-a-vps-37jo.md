---
title: "TRAEFIK DEFAULT CERT 并不是错误信息：在 VPS 上排查 DNS 与 TLS 故障"
description: "几乎所有在 Traefik 后面自托管过应用的人，都见过同一个浏览器报错画面……"
publishedAt: "2026-11-24"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "selfhosted"
  - "networking"
  - "tls"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fx37p6kqx1rz9k7d621au.png"
featured: false
draft: false
---

几乎所有在 Traefik 后面自托管过应用的人，都见过同一个浏览器报错画面：

```text
Your connection is not private
NET::ERR_CERT_AUTHORITY_INVALID
Issuer: TRAEFIK DEFAULT CERT
```

浏览器只会告诉你证书不受信任，却不会告诉你 Let's Encrypt **为什么**没能签发证书。

可能域名还没有配置 DNS 记录；可能 `A` 记录已经指向了正确的 VPS，但一条被遗忘的 `AAAA` 记录仍然指向旧服务器；可能 `443` 端口被防火墙拦截了；可能域名走的是 Cloudflare Tunnel，根本不需要 `A` 记录；也可能签发出来的只是 Let's Encrypt 的测试环境（staging）CA 证书。

如果界面上只显示一个笼统的红色“HTTPS 失败”徽章，上述所有问题看起来都一模一样。

这正是 Nitrobase 域名与 TLS 诊断功能要解决的问题。

Nitrobase 刚刚发布，目前仍处于 **Beta** 阶段。它的域名检查器注册表（checker registry）并不是为了替代完整的外部可用性监控，也无法替你修改域名注册商后台的 DNS 记录。它的职责更聚焦：探测真实的 DNS 和 TLS 状态，让自托管用户在几秒钟内看清**究竟是哪一层**出了问题，而不是盲目猜测。

## 将 DNS、Tunnel 与 TLS 拆分为独立检查

在 Nitrobase 中，每条域名路由都会经过一个轻量的检查器注册表（`dns`、`tunnel`、`cert`），每个检查器都会声明自己是否适用于当前路由：

| 检查器 | 触发条件 | 验证内容 |
|---|---|---|
| `dns` | 公网 VPS 路由（`!viaTunnel`） | 同时解析 `A`（IPv4）与 `AAAA`（IPv6）记录，并与服务器的公网 IP 比对 |
| `tunnel` | Cloudflare Tunnel 路由（`viaTunnel`） | 上报实时 `cloudflared` 连接器状态，而非期待 VPS 的 `A` 记录 |
| `cert` | 所有启用了 HTTPS 的路由 | 向 `443` 端口发起真实 TLS 握手，并检查对端返回的证书 |

这种 `appliesTo` 拆分避免了非常常见的误报。通过 Cloudflare Tunnel 路由的域名使用的是指向 Cloudflare 边缘节点的 CNAME，永远不会解析到 VPS 的公网 IP。如果对 Tunnel 域名执行标准的 `A` 记录检查，就会一直显示错误的“DNS 不匹配”，因此 Nitrobase 会自动将 `dns` 检查切换为 `tunnel` 检查（`connected`、`connecting`、`failing`、`stopped`）。

## 残留的 `AAAA` 记录陷阱（`dns_partial`）

最隐蔽的 Let's Encrypt 签发失败场景之一，发生在将域名从旧主机迁移到新 VPS 的时候。

你把 `A` 记录改成了新的 IPv4 地址，在笔记本上执行 `ping app.example.com` 也确实看到了新 IP。一切看似正常，但 ACME 证书签发却屡屡失败。

罪魁祸首往往是域名注册商那里遗留的一条旧 `AAAA`（IPv6）记录。只要存在 `AAAA` 记录，Let's Encrypt 就会优先使用 IPv6，结果 HTTP-01 验证请求打到了旧服务器上，而你本地的 IPv4 `ping` 却打在新服务器上。

Nitrobase 会并行解析 IPv4 与 IPv6（`dns.resolve4` 和 `dns.resolve6`），并将返回的**每一个**地址与 VPS 已知的公网 IP 进行比对：

```text
Resolved DNS records vs. VPS public IPs:
  - 0 records returned            -> error:   dns_no_record
  - All records match server IPs  -> ok:      dns_ok
  - Some match, some don't        -> warning: dns_partial  (classic stale AAAA / old IP!)
  - None match server IPs         -> error:   dns_mismatch (shows resolved vs. expected)
```

直接标出 `dns_partial`，并同时展示解析出的完整列表与匹配子集，能把一个折腾半小时的悬案变成十秒钟就能修好的小问题。

## 为什么 TLS 探测刻意使用 `rejectUnauthorized: false`

如果你用标准的 `fetch("https://app.example.com")` 或严格模式的 `tls.connect()` 去测试 HTTPS，只要证书是自签名的或已过期，Node 就会立刻抛出一个笼统的握手错误。你只知道 TLS 失败了，却拿不到证书本身的信息。

Nitrobase 的 `certChecker` 会在 `443` 端口打开一个原始的 `tls.connect()` 套接字，将 SNI（`servername`）设为目标主机名，并启用 `rejectUnauthorized: false`（仅用于只读的证书检查，绝不用于发送业务请求或凭据）：

```text
tls.connect({ host, port: 443, servername, rejectUnauthorized: false })
        |
        v
Read socket.getPeerCertificate() + socket.authorized
        |
        +--> validTo < now                           -> error:   cert_expired
        +--> !authorized && /TRAEFIK DEFAULT CERT/   -> error:   cert_default
        +--> !authorized (other issuer/error)        -> error:   cert_untrusted
        +--> /STAGING|Fake LE/i.test(issuer)         -> warning: cert_staging
        +--> expires within warningDays              -> warning: cert_expiring
        +--> authorized & healthy                    -> ok:      cert_ok
```

把 `cert_default` 和 `cert_untrusted` 区分开来，能省下大量排查时间：

- **`cert_default`（`TRAEFIK DEFAULT CERT`）：** Traefik 在 `443` 端口是可达的，说明你的防火墙和路由配置都没问题，只是 ACME 尚未完成 Let's Encrypt 证书的签发（或验证失败）。
- **`cert_untrusted`：** `443` 端口上有其他服务在应答（例如配错的反向代理、自签名源站证书，或者指向了错误的服务器）。
- **`cert_unreachable`：** TCP/TLS 连接超时或被直接拒绝。请检查 `443` 端口的防火墙规则，或确认 Traefik 是否正在运行。
- **`cert_staging`：** 某些工具下 HTTPS 看似可用，但证书来自 Let's Encrypt 的 staging CA（`Fake LE`），浏览器会拒绝信任。
- **`cert_expiring`：** 证书目前有效，但即将过期；如果自动续期失效，这能为你提供提前预警。

## 买域名之前先测试真实的 HTTPS

有时候，你只是想在一台全新的 VPS 上部署个应用，在不折腾域名注册商的情况下，先端到端验证一遍 HTTPS。

Nitrobase 支持免配置的泛解析 DNS 服务商（支持 IPv4/IPv6 的 `sslip.io` 以及支持 IPv4 的 `nip.io`），可以自动把类似 `203.0.113.10` 的服务器 IP 转换为可解析的域名（`my-app.203-0-113-10.sslip.io`）。再配合一个真实的 ACME 邮箱（`ACME_EMAIL`，若未显式设置则回退到管理员账号邮箱，而不会使用会被 Let's Encrypt 拒绝的 `example.com` 占位域名），你就能在新服务器上立刻测试真实的 TLS 证书。

## 域名诊断仍然看不到的东西

DNS 传播是全球性的，并且会被各地递归解析器缓存。从 Nitrobase 控制平面发起的检查，看到的是**它所用解析器**的视角；你的本地 ISP 或 Let's Encrypt 的多视角验证服务器可能还会缓存旧记录几分钟。

同样，`certChecker` 验证的是 `443` 端口返回的证书，而不是 Traefik 后端的应用容器是否返回 HTTP `200`（那是应用健康检查的职责）。

## VPS 上 HTTPS 无法签发时的排查清单

- [ ] `A` 和 `AAAA` 记录是否**全部**只指向当前这台 VPS（没有残留的旧 IPv6 记录）？
- [ ] 域名是否通过 Cloudflare Tunnel 路由，而不是直接走公网端口？
- [ ] 主机防火墙和云厂商安全组是否放行了 `443` 端口（以及用于 HTTP-01 验证的 `80` 端口）？
- [ ] 返回的是 Traefik 的 `TRAEFIK DEFAULT CERT`（ACME 待签发/失败），还是别的进程在应答？
- [ ] ACME 账号是否配置了真实邮箱，而非占位域名邮箱？
- [ ] 签发出的证书是否来自生产环境的 Let's Encrypt，而非 `Fake LE` staging？
- [ ] 如果 60 天后自动续期坏了，你能否在证书过期**之前**察觉到？

好的诊断工具不会让 TLS 变成魔法。它只是把“你的连接不是私密连接”替换成确切原因，让你一眼知道下一步该打开哪个页面去修。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
