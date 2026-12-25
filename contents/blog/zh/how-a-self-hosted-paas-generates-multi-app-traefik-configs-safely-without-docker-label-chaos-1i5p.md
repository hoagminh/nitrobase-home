---
title: "自托管 PaaS 如何安全生成多应用 Traefik 配置，告别 Docker Label 混乱"
description: "大多数单机 Docker 部署都会在 docker-compose.yml 里用容器标签来配置 Traefik……"
publishedAt: "2026-12-12"
author: "nitrobase"
category: "engineering"
tags:
  - "traefik"
  - "docker"
  - "devops"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F3wsnyap1eth18ye2c7qm.png"
featured: false
draft: false
---

大多数单机 Docker 部署都会在 `docker-compose.yml` 里用容器标签（labels）来配置 Traefik。自己跑两三个个人应用时，这种方式完全够用。

但一旦你要构建一个多应用自托管 PaaS，容器标签就会变成沉重的负担：

- 用户提供的 Compose 文件可能会声明与其它应用冲突的标签，甚至劫持别人的 router 或 middleware 名称。
- 仅仅是为了绑定一个新域名、开关 HTTPS，或把某个主机名切到 Cloudflare Tunnel 后面，你也不得不重建正在运行的应用容器来更新标签。
- 一些微妙的边界场景（例如重定向 `/` 却不能破坏 `POST /` API，或在缺少 Basic Auth 凭据时默认拒绝放行）很难用扁平的标签字符串清晰表达。

在 Nitrobase 中，Traefik 路由从不由用户容器的标签驱动。每个应用都会获得自己独立的 file-provider YAML 文件（`app-<appKey>.yml`），由位于 `src/server/services/templates/route-auth.ts` 和 `src/server/services/templates/traefik-dynamic.ts` 中的纯 TypeScript 管道生成，并配有完整的单元测试。

这条管道通过四个阶段，将模板清单和应用域名转换为相互隔离的 Traefik 路由配置。

## 四阶段路由生成管道

```text
App domains + template.toml manifest
        |
        v
1. withPathRoutes() + withRootRedirects()   (expand sub-path routes & GET / redirects)
        |
        v
2. withRouteAuth()                          (fail-closed bcrypt Basic Auth per service)
        |
        v
3. servedThroughTunnel()                    (move tunnel hosts off public :80 -> `tunnel`)
        |
        v
4. generateTraefikDynamic()                 (validate & emit isolated `app-<key>.yml`)
```

每个阶段都是对 `RouteInput[]` 的纯函数转换，无需启动 Traefik 即可对各种边界情况进行单元测试。

## 阶段 1：展开路径路由与仅限 `GET` 的根路径重定向（`route-auth.ts`）

许多自托管技术栈会在同一个域名下提供多个内部服务，比如主应用挂在 `/`，管理后台或 API 挂在 `/api` 或 `/studio`。

`withPathRoutes()` 会读取模板清单中的 `[[domains]].paths`，将每条主路由展开为额外的 `RouteInput` 条目，共享相同的 `host` 和 `https` 配置，并通过 `Host(\`...\`) && PathPrefix(\`...\`)` 指向对应子路径的 `service` 和 `port`。

在展开子路径之前，`withRootRedirects()` 会附加模板定义的 `root_redirect`（例如将 `/` 重定向到 `/console`）。在 `generateTraefikDynamic()` 内部，这条重定向 router 带有一个非常关键的约束：

```yaml
rule: "Host(`storage.example.com`) && Path(`/`) && Method(`GET`)"
```

为什么要限定 `Method('GET')` 并设置 `permanent: false`？因为托管在同一域名下的 API（例如 S3 STS）会直接向根路径发送 `POST /` 请求。如果无差别重定向 `/` 上的所有请求方法，API 客户端就会直接崩溃；将重定向限制为 `GET`，既能把浏览器引导至控制台，又能让 `POST /` API 调用不受影响。

## 阶段 2：默认关闭（Fail-Closed）的 Basic Auth 与 `removeHeader: true`

模板可以将特定服务标记为受 HTTP Basic Auth 保护（`domain.basic_auth`），并引用应用环境变量中的用户名和密码。

`withRouteAuth()` 强制执行三条严格规则：

1. **默认关闭（`ROUTE_AUTH_MISSING`）：** 如果清单要求某个服务启用 Basic Auth，但用户名或密码环境变量缺失，管道会直接抛出错误，绝不会把该服务在无保护状态下暴露出去。
2. **低开销 bcrypt（`bcryptHasher`）：** Traefik 会在每个传入的 HTTP 请求上校验 bcrypt 哈希，因此特意保持较低的 cost factor，避免让 Basic Auth 变成 CPU 瓶颈。
3. **向上游剥离凭据（`removeHeader: true`）：** 在 `generateTraefikDynamic()` 中，每个 `basicAuth` 中间件都会校验 `HTPASSWD_LINE`（`$2a$`/`$2b$`/`$2y$` bcrypt 格式）并设置 `removeHeader: true`，确保代理层的 Basic Auth 请求头绝不会泄漏给上游容器（否则可能与应用自身的 `Authorization` 请求头产生冲突）。

## 阶段 3：将 Cloudflare Tunnel 主机名移出公网 `:80`（`servedThroughTunnel`）

使用 Cloudflare Tunnel 搭配反向代理时，一个很常见的错误就是把 `cloudflared` 指向 Traefik 的公网 `web`（`:80`）入口，并直接在该入口上提供该主机名服务。

这会同时引发两个问题：

- 任何发现你 VPS 真实 IP 的人，都可以直接向 `:80` 发送 `Host: app.example.com` 请求，彻底绕过 Cloudflare Access 和 WAF。
- 如果 `web` 入口仍然挂载了 HTTPS 重定向，Cloudflare 发来的明文 HTTP 隧道请求打到 `:80` 后，就会陷入无限重定向循环。

`servedThroughTunnel()` 会将所有隧道主机名标记为 `{ https: false, tunnel: true }`。在 `generateTraefikDynamic()` 中，隧道路由只绑定到 Traefik 未对外暴露的内部 `tunnel` 入口，绝不绑定到 `web`，同时不附加 ACME `certResolver`，也不挂载 HTTPS 重定向中间件。

## 阶段 4：按应用隔离的独立 YAML（`app-<appKey>.yml`）

最后，`generateTraefikDynamic()` 会将校验通过的路由列表输出为每个应用一份的自包含文件（`traefikAppFileName(traefikAppKey(appId))` -> `app-<12-char-id>.yml`）：

- **零跨应用冲突：** 每个 router、service 和 middleware 名称都以 `app-<appKey>-` 为前缀（如 `app-a1b2c3d4e5f6-0`、`app-a1b2c3d4e5f6-0-auth`、`app-a1b2c3d4e5f6-https-redirect`）。
- **写入前全面校验：** 在写入哪怕一个字节的 YAML 之前，系统会先检查主机名（`assertHostname`）、容器查找（`ROUTE_SERVICE_UNKNOWN`）、端口范围（`1..65535`）、路径前缀（`/^\/[A-Za-z0-9._~\-/]*$/`）以及重复的 `host + pathPrefix` 组合（`ROUTE_DUPLICATE`）。
- **基于容器名的上游地址：** 每个 service 都直接指向共享代理网络上的 `http://<container>:<port>`。因此，修改域名、开启 Basic Auth 或切换到 Cloudflare Tunnel 时，只需重写 `app-<appKey>.yml`，Traefik 即可热重载生效，全程零容器重启。

## 多应用 Traefik file-provider 路由检查清单

- [ ] 为每个应用生成一份独立的动态 YAML 文件（`app-<key>.yml`），并对 router/service/middleware ID 做命名空间隔离，而不是轻信用户容器标签
- [ ] 将根路径重定向限制在 `Path('/') && Method('GET')`，确保 `POST /` API 端点（如 S3 STS）正常工作
- [ ] 受保护服务缺少 Basic Auth 凭据时默认拒绝（fail closed），并在 `basicAuth` 中间件上设置 `removeHeader: true`
- [ ] 仅在未公开的内部入口上路由 Cloudflare Tunnel 主机名，绝不挂在公网 `:80` 上，以防 WAF 绕过和重定向循环
- [ ] 将路由生成建模为纯函数（`RouteInput[] -> YAML`），用快速的单元测试覆盖每一条安全不变量

Nitrobase 源代码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
