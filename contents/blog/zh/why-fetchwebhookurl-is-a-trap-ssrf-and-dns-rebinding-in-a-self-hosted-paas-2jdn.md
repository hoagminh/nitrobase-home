---
title: "为什么 fetch(webhookUrl) 是个陷阱：自托管 PaaS 中的 SSRF 与 DNS Rebinding"
description: "一个自托管控制面板迟早都要向用户提供的 URL 发起出站请求……"
publishedAt: "2026-11-21"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "webdev"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0tgxmjyxjejqu194r50u.png"
featured: false
draft: false
---

一个自托管控制面板迟早都要向用户提供的 URL 发起出站请求。

团队会配置 Discord 或自定义 Webhook 来接收告警；有人会填入兼容 S3 的端点来做每晚自动备份；还有用户会粘贴 Git 仓库 URL 或连接云端同步目标。

最简单的实现只需要一行代码：

```ts
await fetch(userProvidedUrl, { method: "POST", body });
```

问题在于这个请求是在哪里执行的。

它运行在管理面板内部，而这台机器通常可以访问 `127.0.0.1`、内部 Docker 网络、私有 VPN 网卡、本地数据库，或者位于 `169.254.169.254` 的云服务商元数据端点。

如果用户提供一个 URL，而面板直接盲目调用 `fetch()`，该用户就可能把控制面板变成一个穿透进服务器内网的代理。

这正是 Nitrobase 引入出站 SSRF 防护与固定 IP（pinned）HTTP 客户端的原因。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。这些防护并不能消除在 VPS 上运行第三方工作负载的所有风险，它们的目标更加聚焦：除非显式开启私有网络访问权限，否则阻止用户提供的出站 URL 触及任何内网地址。

## 为什么字符串检查和 `startsWith("127.")` 一碰就破

做 URL 防护时，人的第一反应往往是写一段快速的字符串判断：

```ts
// Fragile: misses mapped, encoded, and alternate IP representations
if (host === "localhost" || host.startsWith("127.") || host.startsWith("192.168.")) {
  throw new Error("blocked");
}
```

文本匹配完全忽略了操作系统和网络协议栈真正解析 IP 地址的方式。

看看有多少种写法依然可以打到回环地址或链路本地元数据服务：

- 带尾部点号的 `localhost.`，或 `sub.localhost`；
- IPv4 映射的 IPv6 地址，例如 `[::ffff:127.0.0.1]` 或 `[::ffff:169.254.169.254]`；
- SIIT 转换地址，例如 `[::ffff:0:127.0.0.1]`；
- IPv4 兼容的 IPv6 表示法（`[::127.0.0.1]`）；
- 嵌入了 IPv4 比特位的 NAT64（`64:ff9b::/96`）与 6to4（`2002::/16`）编码；
- CGNAT 地址段（`100.64.0.0/10`）、`0.0.0.0/8`（“本网络”），以及 IPv6 唯一本地地址（`fc00::/7`）或链路本地地址（`fe80::/10`）。

Nitrobase 不做文本模式匹配，而是将 IPv4 字符串解析为四个字节，并将 IPv6 字符串（包括 `::` 压缩、末尾嵌入的 IPv4 以及 `%zone` ID）展开为八个 16 位段（hextet）。任何嵌入在过渡格式中的 IPv4 地址也会被提取出来，同样对照受禁 IPv4 CIDR 网段进行校验。

```text
用户主机名字符串
        |
        v
规范化方括号、尾部点号、zone ID
        |
        +--> 解析 IPv4 字节 -----> 校验私有/CGNAT/元数据 CIDR
        |
        +--> 解析 IPv6 hextets ---> 解包 mapped/NAT64/6to4 IPv4 ---> 校验 CIDR
```

通过数值解析地址而非正则匹配字符串，甚至在发起任何 DNS 查询之前，就封死了一整类低门槛绕过手法。

## 只在保存配置时校验 URL 是不够的

即便覆盖了所有字面量 IP 网段，只要输入的是域名，就会存在时间差漏洞：

```text
时刻 0（保存 Webhook）：   evil.example.com  ──DNS──►  93.184.216.34（公网：放行）

时刻 1（发送告警）：       evil.example.com  ──DNS──►  127.0.0.1     （内网：危险！）
```

这就是 DNS Rebinding（DNS 重绑定）。

攻击者控制该域名的权威域名服务器，并设置极短的 TTL。当 Nitrobase 在保存配置时校验 Webhook 或 S3 端点，DNS 返回一个正常的公网 IP；等到后面备份任务或通知触发时，DNS 改而返回 `127.0.0.1` 或 `169.254.169.254`。

轮询 DNS 记录也会带来类似的陷阱：同一个域名配置了两条 A 记录，一条公网、一条内网。如果校验逻辑只检查 `addresses[0]`，真正建连阶段却可能选中 `addresses[1]`。

Nitrobase 分两个阶段处理这一问题：

| 阶段 | 目的 | 检查内容 |
|---|---|---|
| 保存时 | 在 UI 中提供快速反馈 | 拒绝私有字面量 IP、无法解析的主机，以及任何包含私有 IP 的 DNS 响应 |
| 发送 / 建连时 | 防范 TOCTOU 与 DNS Rebinding | 重新执行实时解析，只要*任意*一条记录为私有 IP 即拒绝，并将连接固定到某一个已校验的 IP 上 |

在未开启私有网络访问时，只要某个端点返回了公网与私有混合的 DNS 记录，就会被直接整条拒绝。

## 固定 Socket 连接，以及为什么多运行时让事情更复杂

在应用代码里先解析一次域名，并不会自动阻止 HTTP 客户端在打开 TCP Socket 时再解析第二次：

```text
朴素的“先检查再 fetch”：
  1. dns.lookup(host)  -> 93.184.216.34（通过！）
  2. fetch(url)        -> 操作系统再次调用 dns.lookup(host) -> 127.0.0.1（被重绑定！）
```

Nitrobase 的出站 HTTP 客户端对受用户输入影响的主机避免使用 `fetch()`，转而采用 `node:http` / `node:https` 并施加三项严格限制：

1. **自定义 `lookup` 回调（`pinnedLookup`）：** 强制 Socket 严格连接到预先校验好的那一个 IP 地址，不再重新查询 DNS。
2. **禁用连接池（`agent: false`）：** 确保每次请求都做一次全新的 Socket 检查，避免配置变更后残留的复用连接继续生效。
3. **在 `connect` 事件上复核对端地址：** TCP 连接刚一建立，立刻检查 `socket.remoteAddress`。

第三项检查源自跨运行时的现实情况：替代性 JavaScript 运行时（例如 Bun 的 Node 兼容层）并不总是以与 Node 完全一致的方式遵守自定义 `lookup` 选项，部分运行时仍会在底层自行执行解析。

在建连瞬间核验实际的 `socket.remoteAddress`，即便底层 Socket 层绕过了 `pinnedLookup`，也能立刻抓到重绑定并在任何 HTTP 数据交换发生之前销毁连接：

```text
resolvePinned(host) -> 93.184.216.34（已校验为公网 IP）
        |
        v
http.request(..., { lookup: pinnedLookup, agent: false })
        |
        v
监听 socket connect -> 校验 socket.remoteAddress
        |
        +-- 匹配公网 IP  --> 发送请求
        +-- 私有 / 为空  --> request.destroy("blocked")
```

## 重定向与明文 HTTP 属于同一道安全边界

如果远端服务器可以返回一个重定向，光在第一跳防住 DNS Rebinding 根本没用：

```http
HTTP/1.1 302 Found
Location: http://169.254.169.254/latest/meta-data/iam/security-credentials/
```

像 `fetch()` 这样的标准 HTTP 客户端默认会自动跟随重定向（`redirect: "follow"`）。除非把每一跳的目标都重新塞回同一套校验流水线，否则每次跳转都会悄悄逃出你的 SSRF 防护。

Nitrobase 将受保护出站请求上的重定向直接视为明确失败，而不是继续追踪：

- **禁止自动重定向：** 使用 `http.request` / `https.request` 意味着 `3xx` 响应会直接返回，并被归类为不可重试的重定向拒绝。
- **默认强制 HTTPS：** 除非用户为内部自托管端点显式开启了私有网络选项，否则明文 `http://` URL 一律拦截。
- **限制响应体读取上限：** 即使是合法的远端服务器，也可能通过持续吐出几 GB 的流式响应耗尽面板内存。Nitrobase 对响应读取设置了字节上限（`maxResponseBytes`）：Webhook 诊断响应体截断在 64 KiB，云端同步下载超限时直接中止。

## Nitrobase 在哪些地方落下了这道边界

SSRF 防护只有在覆盖每一处用户可控的出站入口时才真正有效，而不能只守着 Webhook：

- **通知 Webhook 与聊天渠道：** Discord、Slack、Telegram、自定义签名 Webhook 以及 SMTP 主机。
- **备份目标与 Cloud Sync：** 自定义 S3 兼容端点、Cloudflare R2、Backblaze B2，以及 Appwrite / 外部同步提供方。
- **Git 仓库克隆：** 即使是 Git URL 也会先经由 `resolveGitHost()` 解析主机，拒绝混合公私记录的域名，并拦截仓库 URL 中非标准的凭据走私。

与此同时，自托管 PaaS 往往确实需要访问私有 VLAN 上的内部 MinIO 实例，或通过 VPN 访问本地 Gitea 服务器。

因此 Nitrobase 将 `allowPrivate` 设计为按单个目标显式开启的配置项，而不是全局关掉校验。公网端点始终受保护，有意连接的内部端点则会被清晰地标记为私有网络连接。

## SSRF 防护依然无法防御的场景

出站 HTTP 防护限制的是面板用户能驱使控制面板去请求什么，它并不是一套完整的出站防火墙（Egress Firewall）。

它不会限制部署在受管 VPS 上的任意应用容器在其自身 Docker 网络内对外发起的请求；如果管理员刻意为某个不可信的 Webhook 端点开启了私有网络模式，它也无法让该端点变得安全。宿主机层面的网络隔离依然是真正的外层防线。

## 我的出站 URL 检查清单

在从控制面板或 API 后端请求外部 URL 之前，下面这些条目是我希望逐一确认的：

- [ ] IPv4 映射的 IPv6、NAT64、6to4 与 CGNAT 网段是否通过数值解析而非正则来校验？
- [ ] DNS 返回混合公网与私有 IP 时，校验逻辑是否直接拒绝该域名？
- [ ] 是否在建连时固定了已解析的 IP，而不是在 `fetch()` 内部触发第二次 DNS 查询？
- [ ] Socket 的 `connect` 监听器是否再次核验 `socket.remoteAddress` 不属于私有网段？
- [ ] HTTP `3xx` 重定向是否被直接拦截，而非静默跟随？
- [ ] 公网端点是否拒绝明文 `http://`？
- [ ] 在严格超时控制之外，响应体是否设置了字节上限？
- [ ] 私有网络访问是否按配置项显式开启，而不是作为隐形回退？

一行 `fetch(url)` 把这些检查全部藏在了单次调用背后，而一个固定 IP 的客户端则把它们清清楚楚地摆到了台面上。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
