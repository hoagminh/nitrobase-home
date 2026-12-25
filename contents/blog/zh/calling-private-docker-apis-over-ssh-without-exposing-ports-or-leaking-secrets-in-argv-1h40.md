---
title: "通过 SSH 调用私有 Docker API：不暴露端口，也不在 argv 中泄露密钥"
description: "假设你的控制平面通过 SSH 管理一台远程 VPS，需要调用某个运行中容器内部的 HTTP 端点……"
publishedAt: "2026-12-09"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F379khyzkistufjum0yw0.png"
featured: false
draft: false
---

假设你的控制平面通过 SSH 管理一台远程 VPS，需要调用某个运行中容器内部的 HTTP 端点——例如从测试控制台触发 Supabase Edge Function、执行一次 RPC，或启动数据导入。

最直观的两种做法都有明显的硬伤：

1. **调用公网 URL：** 当应用还没有绑定公网域名、位于 Cloudflare Access/WAF 之后，或者防火墙拦截了控制面板的 IP 时，请求就会失败。
2. **通过 SSH 执行 `curl -H "Authorization: Bearer $SECRET" -d "$BODY" ...`：** 会把每个 API 密钥和请求体直接泄露到远程主机的进程列表（`ps aux` / `/proc/<pid>/cmdline`），容易踩进 Shell 引号转义的坑，而且一旦响应体过大，还会直接撑爆内存。

在 **Nitrobase**（`src/server/services/gateway.ts`）中，服务端向应用网关发起的 HTTP 调用永远不会离开托管宿主机，不会暴露任何公网端口，也不会把任何一个请求头、令牌或请求体放进 `argv`。

下面介绍这种基于临时容器与 `curl -K -` 的实现模式。

## 1. 在私有 Docker 网络上运行临时 `curl` 容器

`gatewayCommand()` 不会把内部端口发布到 `0.0.0.0`，而是启动一个直接接入宿主机私有代理网络的临时容器：

```sh
docker run --rm -i \
  --network <proxy-network> \
  <curl-image> \
  -s -S -i --no-progress-meter \
  --max-time <seconds> \
  -w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n' \
  -K - \
  | head -c <maxResponseBytes + 1>
```

由于容器加入了 `<proxy-network>`，它可以经由 Docker DNS 直接访问 `http://<container>:<port><path>`——无需绕道 TLS、无需开放公网端口，而且 `--rm` 会在请求结束的瞬间自动清理容器。

## 2. 严格通过 `stdin`（`-K -`）传递 URL、请求头和请求体

`-K -` 参数会告诉 `curl` 从 `stdin` 读取配置文件，而不是从命令行参数获取。

`curlConfig()` 会在严格校验之后，纯内存构造这份配置：

```text
url = "http://app-kong:8000/functions/v1/hello?mode=test"
request = "POST"
header = "Authorization: Bearer eyJ..."
header = "Content-Type: application/json"
data-binary = "{\"name\":\"nitrobase\"}"
```

每个部分在序列化*之前*都会经过校验：

- **URL 各部分绝不接受用户直接传入主机名：** `gatewayUrl()` 会按 `/^[a-z0-9][a-z0-9_.-]*$/` 校验 `container`，校验 `port` 在 `1..65535` 范围内，按 `/^\/[A-Za-z0-9._~\-/]*$/` 校验 `path`（明确拒绝 `..`），并单独按百分号编码白名单校验 `query`。
- **请求头与 NUL 字节防护：** 请求头名称必须匹配 `/^[A-Za-z0-9-]{1,64}$/`，请求头值不得包含 `\r` 或 `\n`（阻断 CRLF 注入），同时 `curlConfigString()` 会拒绝 `\0` NUL 字节，并对 `\`、`"`、`\n`、`\r`、`\t` 和 `\v` 进行转义。
- **`ps` 中不留任何敏感信息：** 在远程 VPS 上，`ps aux` 只能看到 `curl ... -K -`。令牌、Cookie 和 JSON 负载只会通过 SSH 的 stdin 管道传输。

## 3. 用 `head -c` 限制 `stdout`——把状态码与耗时放到 `stderr`

一个异常的内部端点很容易返回 200 MB 的 JSON 数据块，甚至无限流。将 `stdout` 通过管道交给 `| head -c <maxResponseBytes + 1>` 可以干净地限制内存和带宽（多出的 `+ 1` 字节让 `parseGatewayResponse()` 能够精确判断是否发生截断：`truncated = Buffer.byteLength(stdout, "utf8") > maxResponseBytes`）。

这里有一个容易踩的坑：如果你把 `curl` 的 `-w` 输出元数据写在 `stdout` 上，**一旦响应被截断，`head -c` 就会把它一起切掉！**

通过带唯一标记将 `-w` 重定向到 `stderr`：

```text
-w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n'
```

`stdout` 就能保持 100% 纯粹的 HTTP 响应（`curl -i` 响应头 + 响应体），而即使 `stdout` 被截断，`stderr` 依然能稳定送达精确的 HTTP 状态码和总耗时；如果 `curl` 自身报传输错误，`gatewayError()` 也会剥离该标记行。

## 4. 别忘了 `HTTP/1.1 100 Continue` 响应块

使用 `curl -i` 发送 `POST` 请求体时，上游网关经常会在真正响应之前先返回一个临时的 `1xx` 响应头块：

```http
HTTP/1.1 100 Continue

HTTP/1.1 200 OK
Content-Type: application/json

{"ok":true}
```

如果解析器只是简单按第一个 `\r\n\r\n` 切分，就会把 `100 Continue` 误判为最终状态码，并把真正的 `200 OK` 响应头当成响应体。`parseGatewayResponse()` 会循环跳过开头的 `HTTP/x.y <status>` 响应块，直到 `status >= 200 || status < 100`，从而干净地忽略所有临时 `1xx` 响应。

## 我的通过 SSH 调用私有 Docker HTTP 服务检查清单

- 使用临时的 `docker run --rm -i --network <private-net>` 容器，而不是暴露内部服务端口
- 通过 `stdin` 配合 `curl -K -` 传入 URL、请求方法、请求头和 `data-binary`，确保密钥绝不出现在 `argv` 或 `ps` 中
- 在生成 curl 配置前，严格校验容器名、端口、路径（禁止 `..`）、查询参数、请求头名称/值（禁止 `\r`/`\n`）以及 NUL 字节
- 用 `head -c <max + 1>` 限制 `stdout`，并用 `-w '%{stderr}<marker>%{http_code} %{time_total}\n'` 输出元数据，确保响应截断时不会丢失状态码和耗时
- 解析 `curl -i` 输出时跳过开头的 `1xx`（`100 Continue`）响应头块

在私有网络的临时容器内运行 `curl -K -`，可以把原本杂乱且容易泄露密钥的 SSH 单行命令，变成一次有界、可审计、零端口暴露的内部网关调用。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
