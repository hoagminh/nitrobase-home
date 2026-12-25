---
title: "跨 GitHub、GitLab、Gitea 与 Forgejo 验证 Git Webhook：避开时序泄露与重放漏洞"
description: "在多个 Git 托管平台之间支持“推送即部署”听起来像是个周末就能写完的小功能：暴露一个 POST……"
publishedAt: "2026-12-03"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "git"
  - "devops"
  - "typescript"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fa5nvu14j6ilj3bekqu7q.png"
featured: false
draft: false
---

在多个 Git 托管平台之间支持“推送即部署”听起来像是个周末就能写完的小功能：暴露 `POST /api/webhooks/:id`，校验一下签名请求头，解析 JSON 请求体，然后触发构建。

但随后，各种边界情况便接踵而至：

- Gitea 和 Forgejo 会在发送自家请求头的同时附带 `X-GitHub-Event`——如果先匹配 GitHub，就会导致 Gitea 的签名校验失败。
- GitLab 压根不用 HMAC 对请求体签名，而是把共享密钥明文放在 `X-Gitlab-Token` 里；如果直接用 `===` 或长度判断去比对，就会通过响应耗时泄露密钥内容和长度。
- 当 Webhook ID 不存在时如果立刻返回 `401`，攻击者就能通过响应延迟枚举出所有有效的 Hook URL。
- 如果没有正确校验投递 ID（delivery ID）和时间戳，平台重试或被截获的请求包就会触发重复构建。

这就是 Nitrobase 中 **Git 推送 Webhook 验证机制**的设计背景（见 `services/git/webhooks.ts` 和 `features/git/webhook.server.ts`）。

Nitrobase 刚刚发布，目前仍处于 **Beta** 阶段。它的 Webhook 管线并不是为了替代完整的 WAF 或 API 网关，作为一个自托管控制平面，它有意保持轻量。它的目标非常明确：干净地验证来自 GitHub、GitLab、Gitea、Forgejo 以及自定义 CI 脚本的推送事件，同时避免时序泄露、重放漏洞和构建风暴。

## 1. 平台匹配顺序至关重要（Gitea 会发送 `X-GitHub-*` 请求头）

各个 Git 托管平台对推送 Webhook 的签名与格式各有差异：

| 平台 | 识别请求头 | 鉴权机制 | 防重放 ID 请求头 |
|---|---|---|---|
| **Gitea / Forgejo** | `X-Gitea-Event` 或 `X-Forgejo-Event` | 请求体的原始十六进制 HMAC-SHA256（`X-Forgejo-Signature` / `X-Gitea-Signature`） | `X-Forgejo-Delivery` / `X-Gitea-Delivery` |
| **GitLab** | `X-Gitlab-Event` | 原始共享密钥（`X-Gitlab-Token`） | `X-Gitlab-Event-UUID` / `Idempotency-Key` |
| **GitHub** | `X-GitHub-Event`（且**不含** Gitea/Forgejo 头） | 请求体的 `sha256=<hex>` HMAC-SHA256（`X-Hub-Signature-256`） | `X-GitHub-Delivery` |
| **通用 HMAC（CI/脚本）** | `X-Nitrobase-Signature` | `sha256=<hex>` = `HMAC-SHA256(secret, "<timestamp>.<body>")` + 时间戳窗口 | `X-Nitrobase-Delivery` |

由于 Gitea 和 Forgejo 出于向后兼容的考虑会同时携带 `X-GitHub-Event`，Nitrobase 会严格按照具体程度从高到低的顺序依次评估平台（`[gitea, gitlab, github, generic]`），并在 `github.matches` 中显式排除 Gitea/Forgejo 请求头。如果没有这个顺序，一个合法的 Forgejo Webhook 就会被路由给 GitHub 校验器，并因为签名缺少 `sha256=` 前缀而被拒绝。

## 2. 不泄露长度的恒定时间比对

Node 的 `crypto.timingSafeEqual(a, b)` 在两个 Buffer 长度不同时会抛出 `RangeError`。常见的规避写法是：

```ts
if (a.length !== b.length) return false; // Leaks expected secret length!
return timingSafeEqual(Buffer.from(a), Buffer.from(b));
```

对于 GitLab 的 `X-Gitlab-Token`（请求头**本身**就是共享密钥）或格式异常的签名头而言，因长度不匹配而提前返回会泄露密钥长度信息。

Nitrobase 的 `safeEqual(a, b)` 会在比对之前，先将**两个**字符串分别哈希为固定 32 字节的 SHA-256 摘要：

```ts
export function safeEqual(a: string, b: string): boolean {
	const left = createHash("sha256").update(a, "utf8").digest();
	const right = createHash("sha256").update(b, "utf8").digest();
	return timingSafeEqual(left, right) && a.length === b.length;
}
```

无论攻击者发来的请求头多短或多长，两个输入都会始终走完固定长度的摘要比对流程。

## 3. 消除未知 Webhook URL 的时序预言机

即便签名比对做到了恒定时间，如果无效 URL 提前退出，接口依然可能泄露哪些 Webhook ID 是真实存在的：

```text
POST /api/webhooks/<hookId>
        │
        ├── Rate limit: per-IP bucket (only when IP known) + per-hook bucket
        ├── Body cap: readBody(request, WEBHOOK_MAX_BODY_BYTES) -> 413 if oversized
        │
        ├── Unknown hookId OR unknown provider?
        │     ├─ Run dummy DB lookup (apps.id = NO_APP)
        │     ├─ Run dummy provider.verify() with randomBytes(32) secret
        │     └─ Return 401
        │
        └── Known hookId + bad signature?
              ├─ Fire rejected(...) log ASYNCHRONOUSLY (never await before response!)
              └─ Return identical 401
```

三个小细节守住了这条边界：

1. **不透明的 Hook ID：** `webhookId` 是随机生成的 24 字节 `base64url` 令牌（32 个字符），绝不从 `app.id` 派生；密钥则是 32 字节随机数，并在落盘时加密存储。
2. **未命中时执行对等工作量：** 当 `hookId` 不存在或缺少可识别的平台请求头时，Nitrobase 仍会执行一次数据库查询，并用一个随机 32 字节密钥运行一次真实的 HMAC 校验，然后再返回 `401`。
3. **异步记录拒绝日志：** 当一个**真实存在的** Hook 签名校验失败时，写入拒绝日志的操作采用即发即弃（`void rejected(...)`），因此合法 Hook 签名失败的响应速度与不存在的 Hook 完全一致。

同时留意限流器的细节：Nitrobase 分别维护了 `byIp` 和 `byHook` 两个令牌桶；如果代理请求头没有提供客户端 IP（`ip === null`），它只会应用 `byHook`——绝不会把所有发送方塞进同一个共享的 `"unknown"` IP 桶里，避免某个高频调用方把所有人的配额一起耗尽。

## 4. 防重放、时间戳偏移与构建合并

通过签名校验只证明发送方在**某个时间点**知道密钥。在将 Docker 构建加入队列之前，`handleGitWebhook` 还会检查另外三件事：

- **带签名的时间戳容差（通用 HMAC）：** 时间戳直接拼接进待签名的缓冲区中（`"<timestamp>.<body>"`），并且时间偏移检查（`Math.abs(now / 1000 - timestamp) > toleranceSeconds`）放在签名校验**之后**，防止未签名请求探测服务器时间。
- **双层投递去重：** 每个通过验证的 delivery ID 都会先查内存缓存（`seenDelivery`），并由 Postgres 上基于 `(app_id, provider, delivery_id) WHERE delivery_id IS NOT NULL` 的部分唯一索引兜底。重放或重试的投递会返回 `202 { ok: true, status: "duplicate" }`，不会触发第二次构建。
- **分支/删除过滤与合并：** 非推送事件、标签推送（`!ref.startsWith("refs/heads/")`）、分支删除（`deleted: true` 或全零的 40 位 `after` SHA）以及向非监听分支的推送都会被标记为 `ignored`。当监听分支在短时间内连续收到多次推送时，`enqueueBuild` 会自动合并它们，避免已被覆盖的提交堆积出冗余构建。

## Webhook 验证仍然无法防范的风险

签名和 delivery ID 验证只能确认 Git 托管平台确实发送过某次特定的推送载荷。它们无法验证 GPG 提交签名，无法阻止被盗号的开发者向受监听分支推送恶意代码，也无法防止自定义脚本漏传 `X-Nitrobase-Delivery`（不过通用 HMAC 仍可通过带签名的时间戳窗口限制重放）。

## Git 推送 Webhook 接口检查清单

- 读取原始请求体字节（带严格的字节数上限），并针对原始缓冲区校验 HMAC——绝不要对重新序列化的 JSON 做校验
- 在匹配 GitHub **之前**先检查 Gitea/Forgejo 请求头，避免兼容头导致校验路由错乱
- 通过固定长度的 SHA-256 摘要进行恒定时间密钥与签名比对，杜绝长度泄露
- 对未知 Hook ID 执行对等的数据库查询与 HMAC 运算，并异步记录拒绝日志以消除时序预言机
- 当缺少代理 IP 请求头时，切勿回退到共享的 `"unknown"` IP 限流桶
- 在 Postgres 中对平台投递 ID 做去重（部分唯一索引），并在构建前合并高频连续推送

大多数 Webhook 漏洞在正常路径下完全看不出来。提前处理好请求头怪癖、恒定时间比对、时序对等和重放去重，才能让推送即部署即使暴露在公网上也始终稳如泰山。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
